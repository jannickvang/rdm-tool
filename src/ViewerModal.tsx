import { useEffect, useState } from 'react'
import type { UniverseEntry, ViewerState } from './types'

export default function ViewerModal({ protocol, discovered, sourceNames = {}, close }: { protocol: 'sacn' | 'artnet'; discovered: UniverseEntry[]; sourceNames?: Record<string, string>; close: () => void }) {
  const isSacn = protocol === 'sacn'
  const [universe, setUniverse] = useState(isSacn ? '1' : '0')
  const [state, setState] = useState<ViewerState | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [catalog, setCatalog] = useState<UniverseEntry[]>([])
  const [catalogError, setCatalogError] = useState('')
  useEffect(() => {
    let active = true
    const unsubscribe = window.rdm.onViewer(next => { if (active && next.protocol === protocol) setState(next) })
    const unsubscribeCatalog = window.rdm.onUniverseCatalog(next => { if (active) { setCatalog(next.entries); setCatalogError(next.error || '') } })
    void window.rdm.startUniverseCatalog().catch(error => { if (active) setCatalogError(error instanceof Error ? error.message : String(error)) })
    return () => {
      active = false
      unsubscribe()
      unsubscribeCatalog()
      void window.rdm.stopUniverseCatalog().catch(error => console.error('Could not stop universe discovery:', error))
      const stop = isSacn ? window.rdm.stopSacnViewer() : window.rdm.stopArtNetViewer()
      void stop.catch(error => console.error('Could not stop network viewer:', error))
    }
  }, [protocol, isSacn])
  const start = (selected?: number) => {
    const number = selected ?? Number(universe)
    if (starting) return
    if ((selected === undefined && !universe.trim()) || !Number.isInteger(number) || number < (isSacn ? 1 : 0) || number > (isSacn ? 63999 : 32767)) { setError(isSacn ? 'Enter a universe from 1 to 63999.' : 'Enter a Port-Address from 0 to 32767.'); return }
    setUniverse(String(number))
    setError('')
    setState(null)
    setStarting(true)
    const request = isSacn ? window.rdm.startSacnViewer(number) : window.rdm.startArtNetViewer(number)
    void request.catch(error => setError(error instanceof Error ? error.message : String(error))).finally(() => setStarting(false))
  }
  const toggleFlicker = (enabled: boolean) => {
    setError('')
    void window.rdm.setFlicker(enabled).catch(error => setError(error instanceof Error ? error.message : String(error)))
  }
  const entries = new Map<number, UniverseEntry>()
  for (const item of [...discovered, ...catalog]) {
    const entry = entries.get(item.universe) ?? { universe: item.universe, sources: [] }
    for (const source of item.sources) {
      let existing = source.id ? entry.sources.findIndex(other => other.id === source.id) : -1
      if (existing < 0) existing = entry.sources.findIndex(other => !other.id && other.name === source.name && other.ip === source.ip)
      if (existing < 0) entry.sources.push(source)
      else if (entry.sources[existing].origin === 'configured' && source.origin !== 'configured' || source.id && !entry.sources[existing].id) entry.sources[existing] = source
    }
    entries.set(item.universe, entry)
  }
  if (state?.status === 'live') {
    const entry = entries.get(state.universe) ?? { universe: state.universe, sources: [] }
    for (const source of state.sacnSources ?? []) {
      const observed = { id: source.cid, name: source.name, ip: source.ip, origin: 'observed' as const, priority: source.priority, winner: source.winner }
      let existing = entry.sources.findIndex(item => item.id === source.cid)
      if (existing < 0) existing = entry.sources.findIndex(item => !item.id && item.name === source.name && item.ip === source.ip)
      if (existing < 0) entry.sources.push(observed)
      else entry.sources[existing] = observed
    }
    entries.set(state.universe, entry)
  }
  const formatUniverse = (number: number) => isSacn ? `U${number}` : `${number >> 8}:${number >> 4 & 15}:${number & 15}`
  return <main className="viewer-page" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
    <div className="viewer-layout">
    <aside className="viewer-sidebar" aria-label="Discovered universes">
      <h3>Universes</h3>
      <p className="muted">Double-click a universe to listen.</p>
      {catalogError && <p className="inline-error" role="alert">Universe discovery: {catalogError}</p>}
      {[...entries.values()].sort((a, b) => a.universe - b.universe).map(entry => <details key={entry.universe}>
        <summary onDoubleClick={event => { event.preventDefault(); start(entry.universe) }}>{formatUniverse(entry.universe)} <span className="muted">({entry.sources.length})</span></summary>
        <button className="button secondary" disabled={starting} onClick={() => start(entry.universe)}>Listen to {formatUniverse(entry.universe)}</button>
        {entry.sources.length ? <ul>{entry.sources.map((source, index) => <li key={`${source.ip}/${source.name}/${source.origin}/${index}`}><strong>{!isSacn && source.origin === 'observed' && sourceNames[source.ip] ? `${sourceNames[source.ip]} · ${source.name}` : source.name}</strong><br />{source.ip} · {source.origin === 'observed' ? 'Observed' : source.origin === 'advertised' ? 'Advertised' : 'Configured input'}{source.priority !== undefined ? ` · priority ${source.priority}${source.winner ? ' · winning priority' : ''}` : ''}</li>)}</ul> : <p className="muted">No sender observed.</p>}
      </details>)}
      {!entries.size && <p className="muted">No universes discovered yet.</p>}
    </aside>
    <section className="viewer-window" aria-labelledby="viewer-title">
      <div className="modal-top"><div><div className="eyebrow">READ-ONLY NETWORK MONITOR</div><h2 id="viewer-title">{isSacn ? 'sACN' : 'Art-Net'} Viewer</h2><p>{isSacn ? 'Highest-priority sources are merged using highest takes precedence. Preview and synchronized sources are listed but excluded from output.' : 'Displays the latest source sending ArtDmx to this interface.'}</p></div><button className="icon-button" aria-label={`Close ${isSacn ? 'sACN' : 'Art-Net'} viewer`} autoFocus onClick={close}>×</button></div>
      <div className="viewer-controls"><label>{isSacn ? 'Universe' : 'Port-Address (0–32767)'} <input className="field" type="number" min={isSacn ? 1 : 0} max={isSacn ? 63999 : 32767} value={universe} onChange={event => setUniverse(event.target.value)} /></label><button className="button secondary" disabled={starting} onClick={() => start()}>{starting ? 'Starting…' : 'Listen'}</button></div>
      {(error || state?.error) && <div className="inline-error" role="alert">{error || state?.error}</div>}
      {state && !state.error && <p role="status" className="muted">{state.status === 'live' ? `Live · ${isSacn ? `U${state.universe} · priority ${state.priority}` : `${state.universe >> 8}:${(state.universe >> 4) & 15}:${state.universe & 15}`} · ${state.sources.join(', ')}` : state.status === 'stale' ? 'Stream lost' : 'Waiting for data'}</p>}
      {isSacn && !!state?.sacnSources?.length && <div className="viewer-sources table-scroll"><table><thead><tr><th>SOURCE</th><th>IP ADDRESS</th><th>PRIORITY</th><th>STATUS</th></tr></thead><tbody>{state.sacnSources.map(source => <tr key={source.cid}><td title={`CID ${source.cid}`}>{source.name}</td><td>{source.ip}</td><td>{source.priority}</td><td>{source.preview ? 'Preview (not output)' : source.synchronized ? 'Synchronized (unsupported)' : source.winner ? 'Winning priority · HTP' : 'Lower priority'}</td></tr>)}</tbody></table></div>}
      <div className="viewer-controls"><button className="button secondary" disabled={state?.status !== 'live'} onClick={() => toggleFlicker(!state?.flicker)}>{state?.flicker ? 'Stop Flicker Finder' : 'Start Flicker Finder'}</button>{state?.flicker && <><button className="button secondary" onClick={() => toggleFlicker(true)}>Reset snapshot</button><span className="viewer-legend">Blue: higher · Green: lower · Red: returned to snapshot</span></>}</div>
      {state?.status === 'live' && <div className="viewer-grid">{state.values.map((value, index) => <div key={index} className={state.flicker?.[index] ? `flicker-${state.flicker[index]}` : undefined} aria-label={`Channel ${index + 1}: ${value}${state.flicker?.[index] && state.flicker[index] !== 'unchanged' ? `, ${state.flicker[index]}` : ''}`}><span>{index + 1}</span><strong>{value}</strong></div>)}</div>}
    </section>
    </div>
  </main>
}
