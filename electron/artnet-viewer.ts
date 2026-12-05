import { parseArtDmx } from './protocol'
import { FlickerFinder } from './flicker'
import type { ViewerState } from '../src/types'

export class ArtNetViewer {
  private universe?: number
  private adapter = ''
  private timer?: NodeJS.Timeout
  private lastSeen = 0
  private lastSource = ''
  private sequences = new Map<string, { sequence: number; lastSeen: number }>()
  private state?: ViewerState
  private dirty = false
  private flicker = new FlickerFinder()
  constructor(private publish: (state: ViewerState) => void) {}

  start(universe: number, interfaceId: string) {
    if (!Number.isInteger(universe) || universe < 0 || universe > 32767) throw new Error('Art-Net Port-Address must be between 0 and 32767')
    this.stop()
    this.universe = universe
    this.adapter = interfaceId
    this.state = { protocol: 'artnet', universe, status: 'waiting', values: [], sources: [] }
    this.publish(this.state)
    this.timer = setInterval(() => {
      if (!this.state) return
      if (this.state.status === 'live' && Date.now() - this.lastSeen >= 3000) {
        this.flicker.stop()
        this.state = { protocol: 'artnet', universe, status: 'stale', values: [], sources: [] }
        this.dirty = true
      }
      if (this.dirty) { this.publish(this.state); this.dirty = false }
    }, 100)
  }
  receive(data: Buffer, ip: string) {
    if (this.universe === undefined) return
    const packet = parseArtDmx(data)
    if (!packet || packet.universe !== this.universe) return
    const now = Date.now()
    const source = `${ip} / physical ${packet.physical}`
    for (const [key, seen] of this.sequences) if (now - seen.lastSeen >= 3000) this.sequences.delete(key)
    const previous = this.sequences.get(source)
    if (packet.sequence && previous?.sequence) {
      const difference = (packet.sequence - previous.sequence + 256) % 256
      if (difference === 0 || difference > 128) return
    }
    this.sequences.set(source, { sequence: packet.sequence, lastSeen: now })
    this.lastSeen = now
    this.lastSource = source
    this.flicker.update(packet.values)
    this.state = { protocol: 'artnet', universe: this.universe, status: 'live', values: packet.values, sources: [this.lastSource], flicker: this.flicker.state() }
    this.dirty = true
  }
  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.universe = undefined
    this.adapter = ''
    this.lastSeen = 0
    this.lastSource = ''
    this.sequences.clear()
    this.state = undefined
    this.dirty = false
    this.flicker.stop()
  }
  setFlicker(enabled: boolean) {
    if (enabled) {
      if (this.state?.status !== 'live') throw new Error('Wait for live DMX data before starting Flicker Finder')
      this.flicker.start(this.state.values)
    } else this.flicker.stop()
    if (this.state) { this.state = { ...this.state, flicker: this.flicker.state() }; this.publish(this.state) }
  }
  connectionChanged(connected: boolean, interfaceId: string) {
    if (this.universe !== undefined && (!connected || interfaceId !== this.adapter)) {
      const universe = this.universe
      this.stop()
      this.publish({ protocol: 'artnet', universe, status: 'error', values: [], sources: [], error: 'Network connection changed. Reopen the viewer.' })
    }
  }
}
