import os from 'node:os'
import { expect, it, vi } from 'vitest'
import { Controller } from '../electron/controller'
import { artPoll, OPCODE } from '../electron/protocol'
import { groupNodes } from '../src/utils'

function reply(bind: number, name: string) {
  const packet = Buffer.alloc(239)
  Buffer.from('Art-Net\0').copy(packet)
  packet.writeUInt16LE(OPCODE.pollReply, 8)
  packet.write(name, 26, 'ascii')
  Buffer.from('001122334455', 'hex').copy(packet, 201)
  packet[211] = bind
  return packet
}

it('polls the selected interface and tracks multi-bind devices without RDM fixtures', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1000)
  const adapter = vi.spyOn(os, 'networkInterfaces').mockReturnValue({
    test: [{ address: '192.0.2.10', netmask: '255.255.255.0', family: 'IPv4', mac: '00:00:00:00:00:01', internal: false, cidr: '192.0.2.10/24' }]
  })
  const controller = new Controller(() => {})
  const send = vi.fn(async (_packet: Buffer, _ip: string) => {})
  try {
    controller['state'] = { mode: 'network', connected: true, interfaceId: 'test|192.0.2.10', nodes: [], fixtures: [] }
    controller['send'] = send
    controller.clearTable()
    await controller.pollArtNet()
    expect(send).toHaveBeenCalledWith(artPoll(), '192.0.2.255')
    controller['receive'](reply(1, 'Node'), '192.0.2.20')
    controller['receive'](reply(2, 'Node'), '192.0.2.20')
    expect(groupNodes(controller.snapshot().nodes)).toHaveLength(1)
    expect(controller.snapshot().nodes).toHaveLength(2)
    expect(controller.snapshot().fixtures).toHaveLength(0)
    expect(send).toHaveBeenCalledTimes(3)
    vi.setSystemTime(121001)
    await controller['pollCycle']()
    expect(controller.snapshot().nodes.every(node => !node.isOnline)).toBe(true)
    controller['receive'](reply(2, 'Updated'), '192.0.2.20')
    expect(controller.snapshot().nodes.find(node => node.bindIndex === 2)).toMatchObject({ shortName: 'Updated', isOnline: true })
  } finally { controller['close'](); adapter.mockRestore(); vi.useRealTimers() }
})

it('rejects device polling when the selected network is unavailable', async () => {
  const controller = new Controller(() => {})
  try {
    await expect(controller.pollArtNet()).rejects.toThrow('connected network adapter')
  } finally { controller['close']() }
})
