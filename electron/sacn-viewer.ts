import dgram from 'node:dgram'
import { parseSacn, SacnSources } from './sacn'
import type { ViewerState } from '../src/types'

export class SacnViewer {
  private socket?: dgram.Socket
  private timer?: NodeJS.Timeout
  private generation = 0
  private adapter = ''
  private cancelStart?: () => void
  constructor(private publish: (state: ViewerState) => void) {}

  stop() {
    this.generation++
    this.cancelStart?.()
    this.cancelStart = undefined
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    const socket = this.socket
    this.socket = undefined
    this.adapter = ''
    if (socket) {
      try { socket.close() } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING') throw error
        socket.once('listening', () => socket.close())
      }
    }
  }

  connectionChanged(connected: boolean, interfaceId: string) {
    if (this.socket && (!connected || interfaceId !== this.adapter)) {
      this.stop()
      this.publish({ protocol: 'sacn', universe: 0, status: 'error', values: [], sources: [], error: 'Network connection changed. Reopen the viewer.' })
    }
  }

  async start(universe: number, interfaceId: string, address: string) {
    if (!Number.isInteger(universe) || universe < 1 || universe > 63999) throw new Error('sACN universe must be between 1 and 63999')
    this.stop()
    const generation = this.generation
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    const sources = new SacnSources()
    this.socket = socket
    this.adapter = interfaceId
    let hasReceived = false
    socket.on('message', (data, remote) => {
      if (this.socket !== socket) return
      const packet = parseSacn(data)
      if (!packet || packet.universe !== universe) return
      sources.update(packet, remote.address, Date.now())
      hasReceived = true
    })
    socket.on('error', error => {
      if (this.socket !== socket) return
      console.error('[sACN viewer]', error)
      this.stop()
      this.publish({ protocol: 'sacn', universe, status: 'error', values: [], sources: [], error: error.message })
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const fail = (error: Error) => { this.cancelStart = undefined; reject(error) }
        this.cancelStart = () => { socket.off('error', fail); reject(new Error('Viewer was closed')) }
        socket.once('error', fail)
        socket.bind(5568, '0.0.0.0', () => { socket.off('error', fail); if (generation === this.generation) this.cancelStart = undefined; resolve() })
      })
      if (generation !== this.generation) throw new Error('Viewer was closed')
      socket.addMembership(`239.255.${universe >> 8}.${universe & 255}`, address)
    } catch (error) {
      if (generation === this.generation) this.stop()
      throw error
    }
    this.publish({ protocol: 'sacn', universe, status: 'waiting', values: [], sources: [] })
    let lastState = ''
    this.timer = setInterval(() => {
      const current = sources.current(Date.now())
      const status = current ? 'live' : hasReceived ? 'stale' : 'waiting'
      const state: ViewerState = { protocol: 'sacn', universe, status, values: current?.values ?? [], sources: current?.sources ?? [], priority: current?.priority }
      const signature = JSON.stringify(state)
      if (signature !== lastState) {
        this.publish(state)
        lastState = signature
      }
    }, 100)
  }
}
