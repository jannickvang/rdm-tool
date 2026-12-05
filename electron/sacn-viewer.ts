import { SacnSources } from './sacn'
import { SacnReceiver } from './sacn-receiver'
import { FlickerFinder } from './flicker'
import type { ViewerState } from '../src/types'

export class SacnViewer {
  private unsubscribe?: () => void
  private timer?: NodeJS.Timeout
  private generation = 0
  private adapter = ''
  private cancelStart?: () => void
  private flicker = new FlickerFinder()
  private state?: ViewerState
  private lastPublished = ''
  constructor(private publish: (state: ViewerState) => void, private receiver = new SacnReceiver()) {}

  stop() {
    this.generation++
    this.cancelStart?.()
    this.cancelStart = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.adapter = ''
    this.state = undefined
    this.lastPublished = ''
    this.flicker.stop()
  }
  setFlicker(enabled: boolean) {
    if (enabled) {
      if (this.state?.status !== 'live') throw new Error('Wait for live DMX data before starting Flicker Finder')
      this.flicker.start(this.state.values)
    } else this.flicker.stop()
    if (this.state) {
      this.state = { ...this.state, flicker: this.flicker.state() }
      this.lastPublished = JSON.stringify(this.state)
      this.publish(this.state)
    }
  }
  connectionChanged(connected: boolean, interfaceId: string) {
    if (this.adapter && (!connected || interfaceId !== this.adapter)) {
      const universe = this.state?.universe ?? 0
      this.stop()
      this.publish({ protocol: 'sacn', universe, status: 'error', values: [], sources: [], error: 'Network connection changed. Reopen the viewer.' })
    }
  }
  async start(universe: number, interfaceId: string, address: string) {
    if (!Number.isInteger(universe) || universe < 1 || universe > 63999) throw new Error('sACN universe must be between 1 and 63999')
    this.stop()
    const generation = this.generation
    this.adapter = interfaceId
    const sources = new SacnSources()
    let hasReceived = false
    const update = () => {
      const current = sources.current(Date.now())
      const status = current?.priority !== undefined ? 'live' : hasReceived && !current ? 'stale' : 'waiting'
      if (status !== 'live' && this.state?.status === 'live') this.flicker.stop()
      if (status === 'live') this.flicker.update(current?.values ?? [])
      this.state = { protocol: 'sacn', universe, status, values: current?.values ?? [], sources: current?.sources ?? [], sacnSources: current?.details ?? [], priority: current?.priority, flicker: this.flicker.state() }
    }
    const subscription = this.receiver.subscribe(universe, address, {
      receive: (packet, ip) => { if (generation === this.generation) { sources.update(packet, ip, Date.now()); hasReceived = true; update() } },
      fail: error => {
        if (generation !== this.generation) return
        this.stop()
        this.publish({ protocol: 'sacn', universe, status: 'error', values: [], sources: [], error: error.message })
      }
    }, () => generation === this.generation)
    void subscription.then(unsubscribe => { if (generation !== this.generation) unsubscribe() }, () => {})
    try {
      this.unsubscribe = await Promise.race([subscription, new Promise<never>((_, reject) => {
        this.cancelStart = () => reject(new Error('Viewer was closed'))
      })])
      if (generation !== this.generation) { this.unsubscribe(); this.unsubscribe = undefined; throw new Error('Viewer was closed') }
      this.cancelStart = undefined
    } catch (error) {
      if (generation === this.generation) this.stop()
      throw error
    }
    update()
    this.publish(this.state!)
    this.lastPublished = JSON.stringify(this.state)
    this.timer = setInterval(() => {
      update()
      const signature = JSON.stringify(this.state)
      if (signature !== this.lastPublished) { this.publish(this.state!); this.lastPublished = signature }
    }, 100)
  }
}
