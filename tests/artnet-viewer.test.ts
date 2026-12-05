import { afterEach, expect, it, vi } from 'vitest'
import { ArtNetViewer } from '../electron/artnet-viewer'
import { parseArtDmx } from '../electron/protocol'
import type { ViewerState } from '../src/types'

function frame(address: number, sequence: number, values: number[], physical = 0): Buffer {
  const packet = Buffer.alloc(18 + values.length)
  packet.write('Art-Net\0', 0, 'ascii')
  packet.writeUInt16LE(0x5000, 8)
  packet.writeUInt16BE(14, 10)
  packet[12] = sequence
  packet[13] = physical
  packet[14] = address & 255
  packet[15] = address >> 8
  packet.writeUInt16BE(values.length, 16)
  Buffer.from(values).copy(packet, 18)
  return packet
}

afterEach(() => vi.useRealTimers())

it('parses ArtDmx and rejects invalid lengths and protocol headers', () => {
  const packet = frame(0x365, 3, [0, 255])
  expect(parseArtDmx(packet)).toEqual({ universe: 0x365, sequence: 3, physical: 0, values: [0, 255] })
  expect(parseArtDmx(packet.subarray(0, -1))).toBeUndefined()
  packet[10] = 0
  packet[11] = 13
  expect(parseArtDmx(packet)).toBeUndefined()
  expect(parseArtDmx(frame(1, 0, [1]))).toBeUndefined()
})

it('tracks the latest source, ignores old packets and clears stale values', () => {
  vi.useFakeTimers()
  const states: ViewerState[] = []
  const viewer = new ArtNetViewer(state => states.push(state))
  viewer.start(0x365, 'adapter')
  viewer.receive(frame(0x366, 1, [1, 2]), '192.0.2.1')
  viewer.receive(frame(0x365, 255, [1, 2]), '192.0.2.1')
  viewer.receive(frame(0x365, 1, [3, 4]), '192.0.2.1')
  viewer.receive(frame(0x365, 255, [9, 9]), '192.0.2.1')
  vi.advanceTimersByTime(100)
  expect(states.at(-1)).toMatchObject({ status: 'live', values: [3, 4], sources: ['192.0.2.1 / physical 0'] })
  viewer.receive(frame(0x365, 0, [5, 6]), '192.0.2.2')
  vi.advanceTimersByTime(100)
  expect(states.at(-1)).toMatchObject({ values: [5, 6], sources: ['192.0.2.2 / physical 0'] })
  vi.advanceTimersByTime(3000)
  expect(states.at(-1)).toMatchObject({ status: 'stale', values: [] })
  viewer.connectionChanged(false, 'adapter')
  expect(states.at(-1)).toMatchObject({ status: 'error' })
  viewer.stop()
})

it('tracks flicker between display updates and resets when the stream expires', () => {
  vi.useFakeTimers()
  const publish = vi.fn()
  const viewer = new ArtNetViewer(publish)
  viewer.start(1, 'adapter')
  viewer.receive(frame(1, 1, [10, 20]), '192.0.2.1')
  viewer.setFlicker(true)
  viewer.receive(frame(1, 2, [11, 19]), '192.0.2.1')
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['higher', 'lower'] }))
  viewer.receive(frame(1, 3, [10, 20]), '192.0.2.1')
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['returned', 'returned'] }))
  viewer.setFlicker(true)
  viewer.receive(frame(1, 4, [11, 19]), '192.0.2.1')
  viewer.receive(frame(1, 5, [10, 20]), '192.0.2.1')
  vi.advanceTimersByTime(100)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ flicker: ['returned', 'returned'] }))
  vi.advanceTimersByTime(3000)
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'stale' }))
  expect(publish.mock.lastCall?.[0].flicker).toBeUndefined()
  viewer.stop()
})
