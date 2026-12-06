import { useEffect, useState } from 'react'
import { Copy, Globe2, Play, Square } from 'lucide-react'
import type { DatabaseWebState } from './types'

export default function DatabaseWebModal({ close, report }: { close: () => void; report: (error: unknown) => void }) {
  const [state, setState] = useState<DatabaseWebState>({ running: false, urls: [] })
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  useEffect(() => { void window.rdm.databaseWebState().then(setState).catch(report) }, [report])
  const change = async (start: boolean) => {
    setBusy(true)
    try { setState(start ? await window.rdm.startDatabaseWeb() : await window.rdm.stopDatabaseWeb()) }
    catch (error) { report(error) }
    finally { setBusy(false) }
  }
  return <div className="overlay" onClick={event => { if (event.target === event.currentTarget) close() }}>
    <section className="modal web-access-modal" role="dialog" aria-modal="true" aria-labelledby="web-access-title" onKeyDown={event => { if (event.key === 'Escape') close() }}>
      <div className="modal-top"><div><div className="eyebrow">REMOTE DATABASE VIEW</div><h2 id="web-access-title">LAN web access</h2><p>Read-only access to the fixture databases from another device.</p></div><button className="icon-button" aria-label="Close web access" autoFocus onClick={close}>×</button></div>
      <div className={`web-access-status ${state.running ? 'running' : ''}`}><Globe2 size={20} /><div><strong>{state.running ? 'Web access is running' : 'Web access is stopped'}</strong><span>{state.running ? 'Open one of these addresses on a device connected to the same network.' : 'Start it only while remote access is needed. RDM Tool must remain open.'}</span></div></div>
      {state.running && <div className="web-access-urls">{state.urls.map(url => <div key={url}><code>{url}</code><button className="button secondary" onClick={() => {
        void navigator.clipboard.writeText(url).then(() => setCopied(url)).catch(report)
      }}><Copy size={13} /> {copied === url ? 'Copied' : 'Copy'}</button></div>)}</div>}
      {!state.running && <p className="muted">The page refreshes automatically and exposes database records and history in read-only mode. No RDM commands, database editing, or CSV export are available remotely.</p>}
      <div className="label-modal-actions"><button className="button secondary" onClick={close}>Close</button><button className={`button ${state.running ? 'secondary' : 'primary'}`} disabled={busy} onClick={() => void change(!state.running)}>{state.running ? <Square size={14} /> : <Play size={14} />}{busy ? 'Working…' : state.running ? 'Stop web access' : 'Start web access'}</button></div>
    </section>
  </div>
}
