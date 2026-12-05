export interface SacnPacket {
  universe: number
  cid: string
  source: string
  priority: number
  sequence: number
  terminated: boolean
  preview: boolean
  synchronized: boolean
  values: number[]
}

export interface SacnDiscoveryPacket {
  cid: string
  source: string
  page: number
  lastPage: number
  universes: number[]
}

export function parseSacnDiscovery(data: Buffer): SacnDiscoveryPacket | undefined {
  if (data.length < 120 || data.length > 1144 || (data.length - 120) % 2 !== 0 ||
      data.readUInt16BE(0) !== 0x10 || data.readUInt16BE(2) !== 0 ||
      !data.subarray(4, 16).equals(Buffer.from('ASC-E1.17\0\0\0', 'ascii'))) return
  const validLength = (offset: number) => (data.readUInt16BE(offset) & 0xf000) === 0x7000 && (data.readUInt16BE(offset) & 0x0fff) === data.length - offset
  if (!validLength(16) || !validLength(38) || !validLength(112) ||
      data.readUInt32BE(18) !== 8 || data.readUInt32BE(40) !== 2 ||
      data.readUInt32BE(108) !== 0 || data.readUInt32BE(114) !== 1 || data[118] > data[119]) return
  const universes: number[] = []
  for (let offset = 120; offset < data.length; offset += 2) {
    const universe = data.readUInt16BE(offset)
    if (universe < 1 || universe > 63999 || (universes.length && universe <= universes[universes.length - 1])) return
    universes.push(universe)
  }
  return {
    cid: data.subarray(22, 38).toString('hex'),
    source: data.subarray(44, 108).toString('utf8').replace(/\0.*$/s, '').trim() || 'Unnamed source',
    page: data[118], lastPage: data[119], universes
  }
}

export function parseSacn(data: Buffer): SacnPacket | undefined {
  if (data.length < 126 || data.readUInt16BE(0) !== 0x10 || data.readUInt16BE(2) !== 0 || !data.subarray(4, 16).equals(Buffer.from('ASC-E1.17\0\0\0', 'ascii'))) return
  const pduLength = (offset: number) => (data.readUInt16BE(offset) & 0xf000) === 0x7000 && (data.readUInt16BE(offset) & 0x0fff) === data.length - offset
  if (!pduLength(16) || !pduLength(38) || !pduLength(115) || data.readUInt32BE(18) !== 4 || data.readUInt32BE(40) !== 2) return
  const count = data.readUInt16BE(123)
  const universe = data.readUInt16BE(113)
  if (universe < 1 || universe > 63999 || data[108] > 200) return
  if (data[117] !== 2 || data[118] !== 0xa1 || data.readUInt16BE(119) !== 0 || data.readUInt16BE(121) !== 1 || count < 1 || count > 513 || data.length !== 125 + count || data[125] !== 0) return
  return {
    universe, cid: data.subarray(22, 38).toString('hex'),
    source: data.subarray(44, 108).toString('utf8').replace(/\0.*$/s, '').trim() || 'Unnamed source',
    priority: data[108], sequence: data[111], terminated: (data[112] & 0x40) !== 0,
    preview: (data[112] & 0x80) !== 0, synchronized: data.readUInt16BE(109) !== 0,
    values: [...data.subarray(126)]
  }
}

export class SacnSources {
  private sources = new Map<string, SacnPacket & { lastSeen: number; ip: string }>()
  update(packet: SacnPacket, ip: string, now: number): void {
    const previous = this.sources.get(packet.cid)
    if (previous && now - previous.lastSeen < 2500) {
      const difference = (packet.sequence - previous.sequence + 256) % 256
      if (difference === 0 || difference > 128) return
    }
    if (packet.terminated) this.sources.delete(packet.cid)
    else this.sources.set(packet.cid, { ...packet, lastSeen: now, ip })
  }
  current(now: number) {
    for (const [cid, source] of this.sources) if (now - source.lastSeen >= 2500) this.sources.delete(cid)
    const sources = [...this.sources.values()]
    if (!sources.length) return undefined
    const eligible = sources.filter(source => !source.preview && !source.synchronized)
    const priority = eligible.length ? Math.max(...eligible.map(source => source.priority)) : undefined
    const active = eligible.filter(source => source.priority === priority)
    const length = active.length ? Math.max(...active.map(source => source.values.length)) : 0
    return {
      priority,
      sources: active.map(source => `${source.source} (${source.ip})`),
      details: sources.map(source => ({ cid: source.cid, name: source.source, ip: source.ip, priority: source.priority, preview: source.preview, synchronized: source.synchronized, winner: active.includes(source) })),
      values: Array.from({ length }, (_, index) => Math.max(...active.map(source => source.values[index] ?? 0)))
    }
  }
}
