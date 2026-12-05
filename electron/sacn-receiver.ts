import dgram from 'node:dgram'
import { parseSacn, parseSacnDiscovery, type SacnDiscoveryPacket, type SacnPacket } from './sacn'

interface Subscriber {
  receive: (packet: SacnPacket, ip: string) => void
  fail: (error: Error) => void
}
interface DiscoverySubscriber {
  receive: (packet: SacnDiscoveryPacket, ip: string) => void
  fail: (error: Error) => void
}

export class SacnReceiver {
  private socket?: dgram.Socket
  private binding?: Promise<void>
  private address = ''
  private pending = 0
  private groups = new Map<number, Set<Subscriber>>()
  private discovery = new Set<DiscoverySubscriber>()

  private close() {
    const socket = this.socket
    this.socket = undefined
    this.binding = undefined
    this.address = ''
    this.groups.clear()
    this.discovery.clear()
    if (socket) {
      try { socket.close() } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING') throw error
        socket.once('listening', () => socket.close())
      }
    }
  }
  private closeIfIdle() {
    if (!this.pending && !this.groups.size && !this.discovery.size) this.close()
  }
  private async bind(address: string) {
    if (this.socket) {
      if (this.address !== address) throw new Error('sACN receiver is still using another network adapter')
      return this.binding
    }
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    this.socket = socket
    this.address = address
    socket.on('message', (data, remote) => {
      if (socket !== this.socket) return
      const packet = parseSacn(data)
      if (packet) for (const subscriber of this.groups.get(packet.universe) ?? []) subscriber.receive(packet, remote.address)
      else {
        const discovery = parseSacnDiscovery(data)
        if (discovery) for (const subscriber of this.discovery) subscriber.receive(discovery, remote.address)
      }
    })
    socket.on('error', error => {
      if (socket !== this.socket) return
      console.error('[sACN viewer]', error)
      const failures = [...this.groups.values()].flatMap(group => [...group].map(subscriber => subscriber.fail))
        .concat([...this.discovery].map(subscriber => subscriber.fail))
      this.close()
      for (const fail of failures) fail(error)
    })
    this.binding = new Promise<void>((resolve, reject) => {
      const fail = (error: Error) => reject(error)
      socket.once('error', fail)
      socket.bind(5568, '0.0.0.0', () => { socket.off('error', fail); resolve() })
    })
    return this.binding
  }

  async subscribe(universe: number, address: string, subscriber: Subscriber, active: () => boolean): Promise<() => void> {
    this.pending++
    try {
      await this.bind(address)
      if (!active()) throw new Error('Viewer was closed')
      const socket = this.socket
      if (!socket || this.address !== address) throw new Error('sACN receiver stopped while connecting')
      let group = this.groups.get(universe)
      if (!group) {
        socket.addMembership(`239.255.${universe >> 8}.${universe & 255}`, address)
        group = new Set()
        this.groups.set(universe, group)
      }
      group.add(subscriber)
      return () => {
        if (!group.delete(subscriber)) return
        if (!group.size && this.socket === socket) {
          this.groups.delete(universe)
          try { socket.dropMembership(`239.255.${universe >> 8}.${universe & 255}`, address) }
          catch (error) { console.error('[sACN viewer] Failed to leave multicast group:', error) }
        }
        this.closeIfIdle()
      }
    } finally { this.pending--; this.closeIfIdle() }
  }

  async subscribeDiscovery(address: string, subscriber: DiscoverySubscriber, active: () => boolean): Promise<() => void> {
    this.pending++
    try {
      await this.bind(address)
      if (!active()) throw new Error('Viewer was closed')
      const socket = this.socket
      if (!socket || this.address !== address) throw new Error('sACN receiver stopped while connecting')
      if (!this.discovery.size) socket.addMembership('239.255.250.214', address)
      this.discovery.add(subscriber)
      return () => {
        if (!this.discovery.delete(subscriber)) return
        if (!this.discovery.size && this.socket === socket) {
          try { socket.dropMembership('239.255.250.214', address) }
          catch (error) { console.error('[sACN viewer] Failed to leave discovery group:', error) }
        }
        this.closeIfIdle()
      }
    } finally { this.pending--; this.closeIfIdle() }
  }
}
