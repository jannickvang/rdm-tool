import type { Fixture, NodeInfo, Port, Snapshot } from './types'
export const universe = (p: Port) => `${p.net}:${p.address >> 4}:${p.address & 15}`
export const universeValue = (p: Port) => p.protocol === 'sacn' ? (p.sacnUniverse === undefined ? 'Unknown' : `U${p.sacnUniverse}`) : p.protocol === 'unknown' ? 'Unknown' : p.artnetUniverse === undefined ? universe(p) : `${p.artnetUniverse >> 8}:${p.artnetUniverse >> 4 & 15}:${p.artnetUniverse & 15}`
export const universeProtocol = (p: Port) => p.protocol === 'sacn' ? 'sACN' : p.protocol === 'unknown' ? 'Unknown' : 'Art-Net'
export const universeNumber = (p: Port) => p.protocol === 'sacn' ? p.sacnUniverse ?? Number.POSITIVE_INFINITY : p.protocol === 'unknown' ? Number.POSITIVE_INFINITY : p.artnetUniverse ?? p.net * 256 + p.address
export const portLabel = (p: Port) => `Port ${p.index <= 26 ? String.fromCharCode(64 + p.index) : p.index}`
export function groupNodes(nodes: NodeInfo[]): NodeInfo[][] {
  const groups: NodeInfo[][] = []
  for (const node of [...nodes].sort((a, b) => a.bindIndex - b.bindIndex)) {
    const group = groups.find(items => items.some(item => node.mac && item.mac ? node.mac === item.mac : node.ip === item.ip) && !items.some(item => item.ip === node.ip && item.mac && node.mac && item.mac !== node.mac))
    if (group) group.push(node)
    else groups.push([node])
  }
  return groups
}
export function nodePorts(group: NodeInfo[], luminex: Snapshot['luminex']): { port: Port; ip: string; online: boolean; bindingKnown: boolean }[] {
  const result: { port: Port; ip: string; online: boolean; bindingKnown: boolean }[] = []
  for (const ip of new Set(group.map(node => node.ip))) {
    const nodes = group.filter(node => node.ip === ip)
    const advertised = nodes.flatMap(node => node.ports.map(port => ({ port, ip, online: node.isOnline, bindingKnown: true })))
    const apiPorts = luminex?.[ip]?.ports
    if (!apiPorts?.length) { result.push(...advertised); continue }
    for (const api of apiPorts) {
      const candidates = advertised.filter(item => item.port.index === api.index)
      const bindings = new Set(candidates.map(item => `${item.port.bindIndex}/${item.port.localIndex}`))
      const match = bindings.size === 1 ? candidates.find(item => item.port.direction === api.direction) ?? candidates[0] : undefined
      const input = api.direction === 'input' && api.protocol === 'unknown' && match?.port.direction === 'input' ? match.port : undefined
      const address = api.protocol === 'artnet' ? api.universe : undefined
      const protocol = input ? input.protocol ?? 'unknown' : api.protocol === 'artnet' && address === undefined ? 'unknown' : api.protocol
      result.push({
        port: {
          index: api.index, localIndex: match?.port.localIndex ?? api.index, bindIndex: match?.port.bindIndex ?? 0,
          net: input?.net ?? (address === undefined ? 0 : address >> 8),
          address: input?.address ?? (address === undefined ? 0 : address & 255),
          direction: api.direction, protocol,
          activity: match?.port.direction === api.direction ? match.port.activity : undefined,
          artnetUniverse: input ? undefined : address, sacnUniverse: api.protocol === 'sacn' ? api.universe : undefined
        },
        ip, online: match?.online ?? nodes.some(node => node.isOnline), bindingKnown: !!match
      })
    }
  }
  return result
}

export function artNetUniverses(snapshot: Pick<Snapshot, 'nodes' | 'luminex'>): number[] {
  const values = groupNodes(snapshot.nodes).flatMap(group => nodePorts(group, snapshot.luminex))
    .map(({ port }) => port.direction !== 'off' && port.direction !== 'unknown' && port.activity !== 'disabled' && (port.protocol === 'artnet' || port.protocol === undefined) ? universeNumber(port) : Number.POSITIVE_INFINITY)
    .filter(Number.isFinite)
  return [...new Set(values)].sort((a, b) => a - b)
}
export function conflicts(fixtures: Fixture[]): Set<string> {
  const result = new Set<string>()
  for (let i = 0; i < fixtures.length; i++) for (let j = i + 1; j < fixtures.length; j++) {
    const a = fixtures[i], b = fixtures[j]
    const aUniverse = universeNumber(a.port), bUniverse = universeNumber(b.port)
    if (universeProtocol(a.port) !== universeProtocol(b.port) || !Number.isFinite(aUniverse) || aUniverse !== bUniverse || !a.address || !b.address || !a.footprint || !b.footprint) continue
    if (a.address <= b.address + b.footprint - 1 && b.address <= a.address + a.footprint - 1) { result.add(a.id); result.add(b.id) }
  }
  return result
}
