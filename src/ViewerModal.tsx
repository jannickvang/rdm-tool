import { useEffect, useState } from 'react'
import type { ViewerState } from './types'

export default function ViewerModal({ protocol, discovered, close }: { protocol: 'sacn' | 'artnet'; discovered: number[]; close: () => void }) {
  const isSacn = protocol === 'sacn'
  const [universe, setUniverse] = useState(isSacn ? '1' : '0')
  const [state, setState] = useState<ViewerState | null>(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    let active = true
    const unsubscribe = window.rdm.onViewer(next => { if (active && next.protocol === protocol) setState(next) })
    return () => {
      active = false
      unsubscribe()
      const stop = isSacn ? window.rdm.stopSacnViewer() : window.rdm.stopArtNetViewer()
      void stop.catch(error => console.error('Could not stop network viewer:', error))
    }
  }, [protocol, isSacn])
  const start = () => {
    const number = Number(universe)
    if (!universe.trim() || !Number.isInteger(number) || number < (isSacn ? 1 : 0) || number > (isSacn ? 63999 : 32767)) { setError(isSacn ? 'Enter a universe from 1 to 63999.' : 'Enter a Port-Address from 0 to 32767.'); return }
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
  return <main className="viewer-page">
    <section className="viewer-window" aria-labelledby="viewer-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <div className="modal-top"><div><div className="eyebrow">READ-ONLY NETWORK MONITOR</div><h2 id="viewer-title">{isSacn ? 'sACN' : 'Art-Net'} Viewer</h2><p>{isSacn ? 'Highest-priority sources are merged using highest takes precedence. Preview and synchronized sources are listed but excluded from output.' : 'Displays the latest source sending ArtDmx to this interface.'}</p></div><button className="icon-button" aria-label={`Close ${isSacn ? 'sACN' : 'Art-Net'} viewer`} autoFocus onClick={close}>×</button></div>
      <div className="viewer-controls"><label>{isSacn ? 'Universe' : 'Port-Address (0–32767)'} <input className="field" type="number" min={isSacn ? 1 : 0} max={isSacn ? 63999 : 32767} value={universe} onChange={event => setUniverse(event.target.value)} /></label>{!isSacn && discovered.length > 0 && <label>Discovered <select className="field" value="" onChange={event => setUniverse(event.target.value)}><option value="" disabled>Choose universe</option>{discovered.map(value => <option key={value} value={value}>{value >> 8}:{(value >> 4) & 15}:{value & 15} ({value})</option>)}</select></label>}<button className="button secondary" disabled={starting} onClick={start}>{starting ? 'Starting…' : 'Listen'}</button></div>
      {(error || state?.error) && <div className="inline-error" role="alert">{error || state?.error}</div>}
      {state && !state.error && <p role="status" className="muted">{state.status === 'live' ? `Live · ${isSacn ? `U${state.universe} · priority ${state.priority}` : `${state.universe >> 8}:${(state.universe >> 4) & 15}:${state.universe & 15}`} · ${state.sources.join(', ')}` : state.status === 'stale' ? 'Stream lost' : 'Waiting for data'}</p>}
      {isSacn && !!state?.sacnSources?.length && <div className="viewer-sources table-scroll"><table><thead><tr><th>SOURCE</th><th>IP ADDRESS</th><th>PRIORITY</th><th>STATUS</th></tr></thead><tbody>{state.sacnSources.map(source => <tr key={source.cid}><td title={`CID ${source.cid}`}>{source.name}</td><td>{source.ip}</td><td>{source.priority}</td><td>{source.preview ? 'Preview (not output)' : source.synchronized ? 'Synchronized (unsupported)' : source.winner ? 'Winning priority · HTP' : 'Lower priority'}</td></tr>)}</tbody></table></div>}
      <div className="viewer-controls"><button className="button secondary" disabled={state?.status !== 'live'} onClick={() => toggleFlicker(!state?.flicker)}>{state?.flicker ? 'Stop Flicker Finder' : 'Start Flicker Finder'}</button>{state?.flicker && <><button className="button secondary" onClick={() => toggleFlicker(true)}>Reset snapshot</button><span className="viewer-legend">Blue: higher · Green: lower · Red: returned to snapshot</span></>}</div>
      {state?.status === 'live' && <div className="viewer-grid">{state.values.map((value, index) => <div key={index} className={state.flicker?.[index] ? `flicker-${state.flicker[index]}` : undefined} aria-label={`Channel ${index + 1}: ${value}${state.flicker?.[index] && state.flicker[index] !== 'unchanged' ? `, ${state.flicker[index]}` : ''}`}><span>{index + 1}</span><strong>{value}</strong></div>)}</div>}
    </section>
  </main>
}
