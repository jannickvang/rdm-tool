import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createSocket: vi.fn() }))
vi.mock('node:dgram', () => ({ default: { createSocket: mocks.createSocket } }))

import { parseSacnDiscovery } from '../electron/sacn'
import { SacnReceiver } from '../electron/sacn-receiver'
import { SacnViewer } from '../electron/sacn-viewer'
import { ArtNetCatalog, SacnCatalog } from '../electron/universe-catalog'

class FakeSocket extends EventEmitter {
  closed = false
  bind = vi.fn((_port: number, _address: string, callback: () => void) => this.once('listening', callback))
  addMembership = vi.fn()
  dropMembership = vi.fn()
  close() { this.closed = true }
  start() { this.emit('listening') }
}

function discovery(page: number, last: number, universes: number[]): Buffer {
  const data = Buffer.alloc(120 + universes.length * 2)
  data.writeUInt16BE(0x10, 0)
  Buffer.from('ASC-E1.17\0\0\0', 'ascii').copy(data, 4)
  for (const offset of [16, 38, 112]) data.writeUInt16BE(0x7000 | (data.length - offset), offset)
  data.writeUInt32BE(8, 18)
  data[37] = 1
  data.writeUInt32BE(2, 40)
  data.write('Lighting desk', 44)
  data.writeUInt32BE(1, 114)
  data[118] = page
  data[119] = last
  universes.forEach((value, index) => data.writeUInt16BE(value, 120 + index * 2))
  return data
}

function artDmx(universe: number, physical: number): Buffer {
  const data = Buffer.alloc(20)
  Buffer.from('Art-Net\0').copy(data)
  data.writeUInt16LE(0x5000, 8)
  data.writeUInt16BE(14, 10)
  data[13] = physical
  data.writeUInt16LE(universe, 14)
  data.writeUInt16BE(2, 16)
  return data
}

afterEach(() => { mocks.createSocket.mockReset(); vi.useRealTimers() })

it('validates sACN discovery framing, page numbers and ordered universe values', () => {
  expect(parseSacnDiscovery(discovery(0, 0, [1, 42]))).toMatchObject({ page: 0, lastPage: 0, source: 'Lighting desk', universes: [1, 42] })
  expect(parseSacnDiscovery(discovery(2, 1, [1]))).toBeUndefined()
  expect(parseSacnDiscovery(discovery(0, 0, [42, 1]))).toBeUndefined()
  expect(parseSacnDiscovery(discovery(0, 0, [0]))).toBeUndefined()
  expect(parseSacnDiscovery(discovery(0, 0, [1]).subarray(0, 121))).toBeUndefined()
})

it('discovers paginated sACN sources on the shared socket and expires old announcements', async () => {
  vi.useFakeTimers()
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const receiver = new SacnReceiver()
  const publish = vi.fn()
  const catalog = new SacnCatalog(publish, vi.fn(), receiver)
  const viewer = new SacnViewer(vi.fn(), receiver)
  const catalogStart = catalog.start('adapter', '192.0.2.10')
  const viewerStart = viewer.start(1, 'adapter', '192.0.2.10')
  socket.start()
  await Promise.all([catalogStart, viewerStart])
  expect(mocks.createSocket).toHaveBeenCalledOnce()
  expect(socket.addMembership).toHaveBeenCalledWith('239.255.250.214', '192.0.2.10')
  socket.emit('message', discovery(0, 1, [1, 2]), { address: '192.0.2.20' })
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([])
  socket.emit('message', discovery(1, 1, [42]), { address: '192.0.2.20' })
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([
    { universe: 1, sources: [{ id: '00000000000000000000000000000001', name: 'Lighting desk', ip: '192.0.2.20', origin: 'advertised' }] },
    { universe: 2, sources: [{ id: '00000000000000000000000000000001', name: 'Lighting desk', ip: '192.0.2.20', origin: 'advertised' }] },
    { universe: 42, sources: [{ id: '00000000000000000000000000000001', name: 'Lighting desk', ip: '192.0.2.20', origin: 'advertised' }] }
  ])
  socket.emit('message', discovery(0, 0, [42]), { address: '192.0.2.20' })
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([{ universe: 42, sources: [{ id: '00000000000000000000000000000001', name: 'Lighting desk', ip: '192.0.2.20', origin: 'advertised' }] }])
  vi.advanceTimersByTime(30000)
  expect(publish).toHaveBeenLastCalledWith([])
  catalog.stop()
  expect(socket.dropMembership).toHaveBeenCalledWith('239.255.250.214', '192.0.2.10')
  expect(socket.closed).toBe(false)
  viewer.stop()
  expect(socket.closed).toBe(true)
})

it('tracks observable Art-Net sources on all universes and expires them', () => {
  vi.useFakeTimers()
  const publish = vi.fn()
  const catalog = new ArtNetCatalog(publish)
  catalog.start('adapter', '192.0.2.10')
  catalog.receive(artDmx(5, 0), '192.0.2.20')
  catalog.receive(artDmx(7, 1), '192.0.2.21')
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([
    { universe: 5, sources: [{ name: 'Physical 0', ip: '192.0.2.20', origin: 'observed' }] },
    { universe: 7, sources: [{ name: 'Physical 1', ip: '192.0.2.21', origin: 'observed' }] }
  ])
  catalog.receive(artDmx(5, 0), '192.0.2.20')
  vi.advanceTimersByTime(2000)
  expect(publish).toHaveBeenLastCalledWith([{ universe: 5, sources: [{ name: 'Physical 0', ip: '192.0.2.20', origin: 'observed' }] }])
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([])
  catalog.stop()
})

it('keeps discovery active for another viewer and reports socket errors', async () => {
  vi.useFakeTimers()
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const receiver = new SacnReceiver()
  const first = new SacnCatalog(vi.fn(), vi.fn(), receiver)
  const publish = vi.fn()
  const fail = vi.fn()
  const second = new SacnCatalog(publish, fail, receiver)
  const starts = [first.start('adapter', '192.0.2.10'), second.start('adapter', '192.0.2.10')]
  socket.start()
  await Promise.all(starts)
  expect(socket.addMembership).toHaveBeenCalledTimes(1)
  first.stop()
  expect(socket.dropMembership).not.toHaveBeenCalled()
  socket.emit('message', discovery(0, 0, [22]), { address: '192.0.2.20' })
  vi.advanceTimersByTime(1000)
  expect(publish).toHaveBeenLastCalledWith([{ universe: 22, sources: [{ id: '00000000000000000000000000000001', name: 'Lighting desk', ip: '192.0.2.20', origin: 'advertised' }] }])
  socket.emit('error', new Error('Socket unavailable'))
  expect(fail).toHaveBeenCalledWith(expect.objectContaining({ message: 'Socket unavailable' }))
  expect(socket.closed).toBe(true)
  log.mockRestore()
})

it('does not join discovery after closing a viewer during socket bind', async () => {
  const socket = new FakeSocket()
  mocks.createSocket.mockReturnValue(socket)
  const catalog = new SacnCatalog(vi.fn(), vi.fn(), new SacnReceiver())
  const start = expect(catalog.start('adapter', '192.0.2.10')).rejects.toThrow('Viewer was closed')
  catalog.stop()
  socket.start()
  await start
  expect(socket.addMembership).not.toHaveBeenCalled()
  expect(socket.closed).toBe(true)
})
