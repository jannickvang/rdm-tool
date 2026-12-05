import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createSocket: vi.fn() }))
vi.mock('node:dgram', () => ({ default: { createSocket: mocks.createSocket } }))

import { SacnViewer } from '../electron/sacn-viewer'

class FakeSocket extends EventEmitter {
  listening = false
  closed = false
  membership = vi.fn()
  bind = vi.fn((_port: number, _address: string, callback: () => void) => this.once('listening', callback))
  addMembership = this.membership
  close() {
    if (!this.listening) throw Object.assign(new Error('Not running'), { code: 'ERR_SOCKET_DGRAM_NOT_RUNNING' })
    this.closed = true
  }
  startListening() { this.listening = true; this.emit('listening') }
}

afterEach(() => { mocks.createSocket.mockReset(); vi.useRealTimers() })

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
  expect(socket.closed).toBe(true)
  expect(socket.membership).not.toHaveBeenCalled()
})
