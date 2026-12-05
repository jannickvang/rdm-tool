import { expect, it } from 'vitest'
import { simulatorData } from '../electron/simulator'
import { artNetUniverses, nodePorts } from '../src/utils'
import type { Port } from '../src/types'

it('counts unique Art-Net input and output addresses, including zero and offline bindings, without fixtures', () => {
  const data = simulatorData()
  data.fixtures = []
  const port = (index: number, address: number, direction: Port['direction'], protocol: Port['protocol'] = 'artnet'): Port =>
    ({ index, localIndex: index, bindIndex: 1, net: 0, address, direction, protocol })
  data.nodes[0].ports = [port(1, 0, 'input'), port(2, 0x65, 'output'), port(3, 5, 'output', 'sacn'), port(4, 6, 'off'), port(5, 7, 'unknown', 'unknown')]
  data.nodes[1].ports = [port(1, 0x65, 'output'), port(2, 9, 'input')]
  data.nodes[1].isOnline = false
  expect(artNetUniverses(data)).toEqual([0, 9, 0x65])
  data.nodes[1].ports[1].address = 10
  expect(artNetUniverses(data)).toEqual([0, 10, 0x65])
  data.nodes[1].ports[1].activity = 'disabled'
  expect(artNetUniverses(data)).toEqual([0, 0x65])
})

it('uses Luminex active output mappings and does not invent an address for unknown sources', () => {
  const data = simulatorData()
  data.nodes = [data.nodes[0]]
  const ip = data.nodes[0].ip
  data.nodes[0].ports = [
    { index: 1, localIndex: 1, bindIndex: 1, net: 0, address: 4, direction: 'output', protocol: 'artnet' },
    { index: 2, localIndex: 2, bindIndex: 1, net: 0, address: 5, direction: 'input', protocol: 'artnet' }
  ]
  const luminex = { [ip]: { errors: [], ports: [
    { index: 1, direction: 'output' as const, protocol: 'unknown' as const, rdm: true },
    { index: 2, direction: 'input' as const, protocol: 'unknown' as const, rdm: false },
    { index: 3, direction: 'output' as const, protocol: 'artnet' as const, universe: 0x365, rdm: false },
    { index: 4, direction: 'output' as const, protocol: 'sacn' as const, universe: 12, rdm: false }
  ] } }
  expect(artNetUniverses({ nodes: data.nodes, luminex })).toEqual([5, 0x365])
  expect(nodePorts(data.nodes, luminex)[0].port.protocol).toBe('unknown')
  expect(nodePorts(data.nodes, luminex)[2].bindingKnown).toBe(false)
  data.nodes.push({ ...data.nodes[0], bindIndex: 2, ports: [{ ...data.nodes[0].ports[1], index: 1, bindIndex: 2, localIndex: 1 }] })
  expect(nodePorts(data.nodes, luminex)[0].bindingKnown).toBe(false)
})
