import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createSocket: vi.fn() }))
vi.mock('node:dgram', () => ({ default: { createSocket: mocks.createSocket } }))

import { SacnViewer } from '../electron/sacn-viewer'
import { SacnReceiver } from '../electron/sacn-receiver'

class FakeSocket extends EventEmitter {
  listening = false
  closed = false
  membership = vi.fn()
  bind = vi.fn((_port: number, _address: string, callback: () => void) => this.once('listening', callback))
  addMembership = this.membership
  dropMembership = vi.fn()
  close() {
    if (!this.listening) throw Object.assign(new Error('Not running'), { code: 'ERR_SOCKET_DGRAM_NOT_RUNNING' })
    this.closed = true
  }
  startListening() { this.listening = true; this.emit('listening') }
}

afterEach(() => { mocks.createSocket.mockReset(); vi.useRealTimers() })

function frame(universe: number, sequence: number, values: number[]): Buffer {
  const data = Buffer.alloc(126 + values.length)
  data.writeUInt16BE(0x10, 0)
  Buffer.from('ASC-E1.17\0\0\0', 'ascii').copy(data, 4)
  for (const offset of [16, 38, 115]) data.writeUInt16BE(0x7000 | (data.length - offset), offset)
  data.writeUInt32BE(4, 18)
  data[37] = 1
  data.writeUInt32BE(2, 40)
  data.write('Desk', 44)
  data[108] = 100
  data[111] = sequence
  data.writeUInt16BE(universe, 113)
  data[117] = 2
  data[118] = 0xa1
  data.writeUInt16BE(1, 121)
  data.writeUInt16BE(values.length + 1, 123)
  Buffer.from(values).copy(data, 126)
  return data
}

it('joins the selected multicast group on the chosen interface and closes on disconnect', async () => {
  vi.useFakeTimers()
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const publish = vi.fn()
  const viewer = new SacnViewer(publish)
  const start = viewer.start(1002, 'adapter', '192.0.2.10')
  expect(socket.bind).toHaveBeenCalledWith(5568, '0.0.0.0', expect.any(Function))
  socket.startListening()
  await start
  expect(socket.membership).toHaveBeenCalledWith('239.255.3.234', '192.0.2.10')
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ status: 'waiting', universe: 1002 }))
  viewer.connectionChanged(false, 'adapter')
  expect(socket.closed).toBe(true)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }))
})

it('cancels a pending bind and closes the socket if it starts listening late', async () => {
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const viewer = new SacnViewer(vi.fn())
  const result = expect(viewer.start(1, 'adapter', '192.0.2.10')).rejects.toThrow('Viewer was closed')
  viewer.stop()
  await result
  socket.startListening()
  await vi.waitFor(() => expect(socket.closed).toBe(true))
  expect(socket.membership).not.toHaveBeenCalled()
})

it('shares one socket across universes and viewers without interrupting remaining subscribers', async () => {
  vi.useFakeTimers()
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const receiver = new SacnReceiver()
  const outputs = [vi.fn(), vi.fn(), vi.fn()]
  const viewers = outputs.map(publish => new SacnViewer(publish, receiver))
  const starts = [viewers[0].start(1, 'adapter', '192.0.2.10'), viewers[1].start(1, 'adapter', '192.0.2.10'), viewers[2].start(2, 'adapter', '192.0.2.10')]
  socket.startListening()
  await Promise.all(starts)
  expect(mocks.createSocket).toHaveBeenCalledOnce()
  expect(socket.membership).toHaveBeenCalledTimes(2)
  socket.emit('message', frame(1, 1, [10]), { address: '192.0.2.1' })
  socket.emit('message', frame(2, 1, [20]), { address: '192.0.2.2' })
  vi.advanceTimersByTime(100)
  expect(outputs[0]).toHaveBeenLastCalledWith(expect.objectContaining({ universe: 1, values: [10] }))
  expect(outputs[1]).toHaveBeenLastCalledWith(expect.objectContaining({ universe: 1, values: [10] }))
  expect(outputs[2]).toHaveBeenLastCalledWith(expect.objectContaining({ universe: 2, values: [20] }))
  viewers[0].stop()
  expect(socket.dropMembership).not.toHaveBeenCalled()
  socket.emit('message', frame(1, 2, [30]), { address: '192.0.2.1' })
  vi.advanceTimersByTime(100)
  expect(outputs[1]).toHaveBeenLastCalledWith(expect.objectContaining({ values: [30] }))
  viewers[1].stop()
  expect(socket.dropMembership).toHaveBeenCalledWith('239.255.0.1', '192.0.2.10')
  expect(socket.closed).toBe(false)
  viewers[2].stop()
  expect(socket.closed).toBe(true)
})

it('detects changes between UI updates and clears the snapshot on stream loss', async () => {
  vi.useFakeTimers()
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const publish = vi.fn()
  const viewer = new SacnViewer(publish)
  const start = viewer.start(1, 'adapter', '192.0.2.10')
  socket.startListening()
  await start
  socket.emit('message', frame(1, 1, [10, 20]), { address: '192.0.2.1' })
  viewer.setFlicker(true)
  socket.emit('message', frame(1, 2, [11, 19]), { address: '192.0.2.1' })
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['higher', 'lower'] }))
  socket.emit('message', frame(1, 3, [10, 20]), { address: '192.0.2.1' })
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['returned', 'returned'] }))
  viewer.setFlicker(true)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['unchanged', 'unchanged'] }))
  socket.emit('message', frame(1, 4, [11, 19]), { address: '192.0.2.1' })
  socket.emit('message', frame(1, 5, [10, 20]), { address: '192.0.2.1' })
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['returned', 'returned'] }))
  vi.advanceTimersByTime(2500)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'stale', flicker: undefined }))
  viewer.stop()
})

it('allows another viewer to complete a shared bind after one cancels', async () => {
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const receiver = new SacnReceiver()
  const first = new SacnViewer(vi.fn(), receiver)
  const second = new SacnViewer(vi.fn(), receiver)
  const cancelled = expect(first.start(1, 'adapter', '192.0.2.10')).rejects.toThrow('Viewer was closed')
  const started = second.start(2, 'adapter', '192.0.2.10')
  first.stop()
  await cancelled
  socket.startListening()
  await started
  expect(socket.membership).toHaveBeenCalledTimes(1)
  expect(socket.membership).toHaveBeenCalledWith('239.255.0.2', '192.0.2.10')
  expect(socket.closed).toBe(false)
  second.stop()
  expect(socket.closed).toBe(true)
})

it('releases the old interface when the connection changes', async () => {
  const firstSocket = new FakeSocket()
  const secondSocket = new FakeSocket()
  mocks.createSocket.mockReturnValueOnce(firstSocket).mockReturnValueOnce(secondSocket)
  const publish = vi.fn()
  const viewer = new SacnViewer(publish)
  const first = viewer.start(1, 'old', '192.0.2.10')
  firstSocket.startListening()
  await first
  viewer.connectionChanged(true, 'new')
  expect(firstSocket.closed).toBe(true)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error' }))
  const second = viewer.start(1, 'new', '192.0.2.11')
  secondSocket.startListening()
  await second
  expect(secondSocket.membership).toHaveBeenCalledWith('239.255.0.1', '192.0.2.11')
  viewer.stop()
})

it('notifies all viewers when the shared socket fails', async () => {
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const receiver = new SacnReceiver()
  const outputs = [vi.fn(), vi.fn()]
  const viewers = outputs.map(publish => new SacnViewer(publish, receiver))
  const starts = viewers.map(viewer => viewer.start(1, 'adapter', '192.0.2.10'))
  socket.startListening()
  await Promise.all(starts)
  socket.emit('error', new Error('Socket failure'))
  for (const output of outputs) expect(output).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'error', error: 'Socket failure' }))
  expect(socket.closed).toBe(true)
  log.mockRestore()
})
