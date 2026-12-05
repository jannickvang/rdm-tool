import { useEffect, useState } from 'react'
import ViewerModal from './ViewerModal'
import type { Snapshot, UniverseEntry } from './types'
import { groupNodes, nodePorts, universeNumber } from './utils'

export default function ViewerPage({ protocol }: { protocol: 'sacn' | 'artnet' }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let received = false
    const unsubscribe = window.rdm.onSnapshot(state => { received = true; if (active) setSnapshot(state) })
    void window.rdm.snapshot().then(state => { if (active && !received) setSnapshot(state) }).catch(error => { if (active) setError(error instanceof Error ? error.message : String(error)) })
    return () => { active = false; unsubscribe() }
  }, [])
  if (error) return <div className="error-banner" role="alert">{error}</div>
  const entries = new Map<number, UniverseEntry>()
  for (const group of groupNodes(snapshot?.nodes ?? [])) {
    for (const { port, ip, online } of nodePorts(group, snapshot?.luminex)) {
      if (port.direction === 'off' || port.direction === 'unknown' || port.activity === 'disabled') continue
      if (protocol === 'sacn' ? port.protocol !== 'sacn' : port.protocol !== 'artnet' && port.protocol !== undefined) continue
      const number = universeNumber(port)
      if (!Number.isFinite(number)) continue
      const entry = entries.get(number) ?? { universe: number, sources: [] }
      if (port.direction === 'input' && online && snapshot?.connected) {
        const node = group.find(item => item.ip === ip && item.bindIndex === port.bindIndex) ?? group.find(item => item.ip === ip) ?? group[0]
        entry.sources.push({ name: node.shortName || node.longName || node.ip, ip: node.ip, origin: 'configured' })
      }
      entries.set(number, entry)
    }
  }
  const discovered = [...entries.values()].sort((a, b) => a.universe - b.universe)
  const sourceNames = Object.fromEntries((snapshot?.nodes ?? []).map(node => [node.ip, node.shortName || node.longName || node.ip]))
  return <ViewerModal protocol={protocol} discovered={discovered} sourceNames={sourceNames} close={() => window.close()} />
}
