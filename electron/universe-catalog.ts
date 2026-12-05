import { parseArtDmx } from './protocol'
import { SacnReceiver } from './sacn-receiver'
import type { SacnDiscoveryPacket } from './sacn'
import type { UniverseEntry } from '../src/types'

export class ArtNetCatalog {
  private sources = new Map<string, { universe: number; ip: string; physical: number; lastSeen: number }>()
  private timer?: NodeJS.Timeout
  private adapter = ''
  private lastPublished = ''
  constructor(private publish: (entries: UniverseEntry[]) => void) {}
  start(interfaceId: string, _address: string) {
    this.stop()
    this.adapter = interfaceId
    this.publish([])
    this.timer = setInterval(() => {
      const now = Date.now()
      for (const [key, source] of this.sources) if (now - source.lastSeen >= 3000) this.sources.delete(key)
      const grouped = new Map<number, UniverseEntry>()
      for (const source of this.sources.values()) {
        const entry = grouped.get(source.universe) ?? { universe: source.universe, sources: [] }
        entry.sources.push({ name: `Physical ${source.physical}`, ip: source.ip, origin: 'observed' })
        grouped.set(source.universe, entry)
      }
      const entries = [...grouped.values()].sort((a, b) => a.universe - b.universe)
      const signature = JSON.stringify(entries)
      if (signature !== this.lastPublished) { this.lastPublished = signature; this.publish(entries) }
    }, 1000)
  }
  receive(data: Buffer, ip: string) {
    if (!this.adapter) return
    const packet = parseArtDmx(data)
    if (packet) this.sources.set(`${packet.universe}/${ip}/${packet.physical}`, { universe: packet.universe, ip, physical: packet.physical, lastSeen: Date.now() })
  }
  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.adapter = ''
    this.sources.clear()
    this.lastPublished = ''
  }
  connectionChanged(connected: boolean, interfaceId: string) {
    if (this.adapter && (!connected || interfaceId !== this.adapter)) { this.stop(); this.publish([]) }
  }
}

interface DiscoverySource {
  name: string
  ip: string
  universes: number[]
  lastSeen: number
  updatedAt: number
  pending?: { lastPage: number; pages: Map<number, number[]> }
}

export class SacnCatalog {
  private sources = new Map<string, DiscoverySource>()
  private unsubscribe?: () => void
  private timer?: NodeJS.Timeout
  private generation = 0
  private adapter = ''
  private lastPublished = ''
  constructor(private publish: (entries: UniverseEntry[]) => void, private fail: (error: Error) => void, private receiver: SacnReceiver) {}
  private receive(packet: SacnDiscoveryPacket, ip: string) {
    let source = this.sources.get(packet.cid)
    if (!source) {
      source = { name: packet.source, ip, universes: [], lastSeen: 0, updatedAt: Date.now() }
      this.sources.set(packet.cid, source)
    }
    source.updatedAt = Date.now()
    if (packet.page === 0) source.pending = { lastPage: packet.lastPage, pages: new Map() }
    const pending = source.pending
    if (!pending || pending.lastPage !== packet.lastPage) return
    pending.pages.set(packet.page, packet.universes)
    if (pending.pages.size !== pending.lastPage + 1) return
    const universes = [...pending.pages.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, values]) => values)
    if (universes.some((value, index) => index > 0 && value <= universes[index - 1])) { source.pending = undefined; return }
    source.name = packet.source
    source.ip = ip
    source.universes = universes
    source.lastSeen = Date.now()
    source.pending = undefined
  }
  async start(interfaceId: string, address: string) {
    this.stop()
    const generation = this.generation
    this.adapter = interfaceId
    try {
      const unsubscribe = await this.receiver.subscribeDiscovery(address, {
        receive: (packet, ip) => { if (generation === this.generation) this.receive(packet, ip) },
        fail: error => { if (generation === this.generation) { this.stop(); this.fail(error) } }
      }, () => generation === this.generation)
      if (generation !== this.generation) { unsubscribe(); throw new Error('Viewer was closed') }
      this.unsubscribe = unsubscribe
      this.publish([])
      this.timer = setInterval(() => {
        const now = Date.now()
        for (const [cid, source] of this.sources) if (now - (source.universes.length ? source.lastSeen : source.updatedAt) >= 30000) this.sources.delete(cid)
        const grouped = new Map<number, UniverseEntry>()
        for (const [cid, source] of this.sources) for (const universe of source.universes) {
          const entry = grouped.get(universe) ?? { universe, sources: [] }
          entry.sources.push({ id: cid, name: source.name, ip: source.ip, origin: 'advertised' })
          grouped.set(universe, entry)
        }
        const entries = [...grouped.values()].sort((a, b) => a.universe - b.universe)
        const signature = JSON.stringify(entries)
        if (signature !== this.lastPublished) { this.lastPublished = signature; this.publish(entries) }
      }, 1000)
    } catch (error) {
      if (generation === this.generation) this.stop()
      throw error
    }
  }
  stop() {
    this.generation++
    this.unsubscribe?.()
    this.unsubscribe = undefined
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.adapter = ''
    this.sources.clear()
    this.lastPublished = ''
  }
  connectionChanged(connected: boolean, interfaceId: string) {
    if (this.adapter && (!connected || interfaceId !== this.adapter)) { this.stop(); this.publish([]) }
  }
}
