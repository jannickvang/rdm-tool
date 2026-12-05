import { expect, it } from 'vitest'
import { parseSacn, SacnSources } from '../electron/sacn'

function packet(cid: number, sequence: number, priority: number, values: number[], options = 0): Buffer {
  const data = Buffer.alloc(126 + values.length)
  data.writeUInt16BE(0x10, 0)
  Buffer.from('ASC-E1.17\0\0\0', 'ascii').copy(data, 4)
  for (const offset of [16, 38, 115]) data.writeUInt16BE(0x7000 | (data.length - offset), offset)
  data.writeUInt32BE(4, 18)
  data[37] = cid
  data.writeUInt32BE(2, 40)
  data.write(`Source ${cid}`, 44)
  data[108] = priority
  data[111] = sequence
  data[112] = options
  data.writeUInt16BE(1002, 113)
  data[117] = 2
  data[118] = 0xa1
  data.writeUInt16BE(1, 121)
  data.writeUInt16BE(values.length + 1, 123)
  Buffer.from(values).copy(data, 126)
  return data
}

it('validates sACN packet framing, universe and DMX data', () => {
  const input = packet(1, 255, 100, [12, 255])
  expect(parseSacn(input)).toMatchObject({ universe: 1002, sequence: 255, priority: 100, source: 'Source 1', values: [12, 255] })
  expect(parseSacn(input.subarray(0, -1))).toBeUndefined()
  input[118] = 0
  expect(parseSacn(input)).toBeUndefined()
  expect(parseSacn(packet(1, 0, 100, [1], 0x80))?.preview).toBe(true)
  const synced = packet(1, 0, 100, [1])
  synced.writeUInt16BE(2, 109)
  expect(parseSacn(synced)?.synchronized).toBe(true)
})

it('merges highest-priority sources, expires streams and handles termination and sequence wrap', () => {
  const sources = new SacnSources()
  const receive = (id: number, sequence: number, priority: number, values: number[], time: number, options = 0) => sources.update(parseSacn(packet(id, sequence, priority, values, options))!, `192.0.2.${id}`, time)
  receive(1, 255, 100, [10, 90], 0)
  receive(2, 1, 100, [50, 20], 100)
  receive(3, 1, 90, [255], 200)
  expect(sources.current(200)).toMatchObject({ priority: 100, values: [50, 90] })
  receive(1, 0, 100, [80, 10], 300)
  receive(1, 255, 100, [255, 255], 400)
  expect(sources.current(400)?.values).toEqual([80, 20])
  receive(1, 1, 100, [0], 500, 0x40)
  expect(sources.current(500)?.values).toEqual([50, 20])
  expect(sources.current(2700)).toBeUndefined()
})

it('lists all sources while excluding preview and synchronized streams from the HTP output', () => {
  const sources = new SacnSources()
  for (const [id, priority, options] of [[1, 100, 0], [2, 100, 0], [3, 90, 0], [4, 200, 0x80], [5, 200, 0]] as const) {
    const data = packet(id, 1, priority, [id * 10], options)
    if (id === 5) data.writeUInt16BE(1, 109)
    sources.update(parseSacn(data)!, `192.0.2.${id}`, 0)
  }
  const current = sources.current(1)!
  expect(current.values).toEqual([20])
  expect(current.priority).toBe(100)
  expect(current.details.map(source => [source.name, source.ip, source.winner, source.preview, source.synchronized])).toEqual([
    ['Source 1', '192.0.2.1', true, false, false],
    ['Source 2', '192.0.2.2', true, false, false],
    ['Source 3', '192.0.2.3', false, false, false],
    ['Source 4', '192.0.2.4', false, true, false],
    ['Source 5', '192.0.2.5', false, false, true]
  ])
  expect(sources.current(2500)).toBeUndefined()
})
