import { useEffect, useState } from 'react'
import ViewerModal from './ViewerModal'
import type { Snapshot } from './types'

export default function ViewerPage({ protocol }: { protocol: 'sacn' | 'artnet' }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    const unsubscribe = window.rdm.onSnapshot(state => { if (active) setSnapshot(state) })
    void window.rdm.snapshot().then(state => { if (active) setSnapshot(state) }).catch(error => { if (active) setError(error instanceof Error ? error.message : String(error)) })
    return () => { active = false; unsubscribe() }
  }, [])
  if (error) return <div className="error-banner" role="alert">{error}</div>
  const discovered = [...new Set((snapshot?.nodes ?? []).flatMap(node => node.ports.filter(port => port.protocol === 'artnet' && port.direction !== 'off').map(port => port.net * 256 + port.address)))].sort((a, b) => a - b)
  return <ViewerModal protocol={protocol} discovered={discovered} close={() => window.close()} />
}
