import { useEffect, useState } from 'react'
import type { Snapshot } from './types'
import { groupNodes, nodePorts, portLabel, universeValue } from './utils'

export default function ArtNetDevicesPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [polling, setPolling] = useState(false)
  useEffect(() => {
    let active = true
    let received = false
    const unsubscribe = window.rdm.onSnapshot(state => { received = true; if (active) setSnapshot(state) })
    void window.rdm.snapshot().then(state => { if (active && !received) setSnapshot(state) }).catch(error => { if (active) setError(error instanceof Error ? error.message : String(error)) })
    return () => { active = false; unsubscribe() }
  }, [])
  const poll = () => {
    setError('')
    setPolling(true)
    void window.rdm.pollArtNet().catch(error => setError(error instanceof Error ? error.message : String(error))).finally(() => setPolling(false))
  }
  const groups = groupNodes(snapshot?.nodes ?? []).sort((a, b) => (a[0].shortName || a[0].longName || a[0].ip).localeCompare(b[0].shortName || b[0].longName || b[0].ip, undefined, { numeric: true }))
  const connected = snapshot?.mode === 'network' && snapshot.connected
  return <main className="viewer-page">
    <div className="modal-top"><div><div className="eyebrow">ART-NET DISCOVERY</div><h2>Art-Net Devices</h2><p>ArtPoll devices on the selected interface, including devices without RDM fixtures.</p></div><button className="icon-button" aria-label="Close Art-Net devices" onClick={() => window.close()}>×</button></div>
    <div className="viewer-controls"><button className="button secondary" disabled={!connected || polling} onClick={poll}>{polling ? 'Polling…' : 'Poll devices now'}</button><span className="muted">{snapshot?.mode === 'simulator' ? 'Simulator data' : connected ? `${groups.length} devices found` : 'Network connection unavailable'}</span></div>
    {error && <div className="inline-error" role="alert">{error}</div>}
    <div className="table-scroll nodes-table"><table><thead><tr><th>NAME</th><th>IP / MAC</th><th>TYPE / BINDINGS</th><th>PORTS / ART-NET ADDRESSES</th><th>STATUS / LAST SEEN</th></tr></thead><tbody>
      {groups.map(group => {
        const node = group[0]
        const mac = group.find(item => item.mac)?.mac
        const ips = [...new Set(group.map(item => item.ip))]
        const online = snapshot?.connected && group.some(item => item.isOnline)
        const lastSeen = Math.max(...group.map(item => item.lastSeen))
        const ports = nodePorts(group, snapshot?.luminex)
        return <tr key={`${mac || node.ip}/${node.ip}`}>
          <td>{node.shortName || node.longName || node.ip}<div className="muted">{node.longName && node.longName !== node.shortName ? node.longName : ''}</div></td>
          <td>{ips.join(', ')}<div className="muted">{mac || 'MAC unavailable'}</div></td>
          <td>{node.style === undefined ? 'Type unknown' : `Style ${node.style}`} · {group.length} {group.length === 1 ? 'binding' : 'bindings'}</td>
          <td>{ports.length ? ports.map(({ port, online, bindingKnown }, index) => {
            const label = port.direction === 'off' ? 'Off / Unassigned' : port.direction === 'unknown' ? 'Direction unknown' : port.protocol === 'sacn' ? 'sACN (not Art-Net)' : port.protocol === 'unknown' ? 'Universe unknown' : `Art-Net ${port.direction === 'input' ? 'In' : 'Out'} · ${universeValue(port)}`
            const status = !snapshot?.connected ? 'Status unavailable' : !online ? 'Offline' : port.activity === 'disabled' ? 'Disabled' : port.activity === 'active' ? 'Data active' : port.activity === 'idle' ? 'No data' : 'Online'
            return <div key={`${port.bindIndex}/${port.localIndex}/${port.direction}/${index}`}>{bindingKnown ? `Bind ${port.bindIndex}` : 'Binding unknown'} · {portLabel({ ...port, index: port.localIndex })} · {label} · {status}</div>
          }) : 'No DMX ports advertised'}</td>
          <td>{snapshot?.connected ? <><span className={`status-dot ${online ? 'online' : 'offline'}`} /> {online ? 'Online' : 'Offline'}</> : 'Status unavailable'}<div className="muted">{lastSeen ? new Date(lastSeen).toLocaleString() : 'Never'}</div></td>
        </tr>
      })}
    </tbody></table>{snapshot && !groups.length && <div className="empty">No Art-Net devices discovered.</div>}</div>
  </main>
}
