import { useEffect, useMemo, useState } from 'react'
import { Database, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { Fixture, FixtureDatabaseState } from './types'

function formatTime(value: number): string {
  return value ? new Date(value).toLocaleString() : 'Never'
}

export default function DatabaseModal({ state, fixtures, fixtureIdsToEnroll, update, close, standalone = false }: { state: FixtureDatabaseState; fixtures: Fixture[]; fixtureIdsToEnroll: string[]; update: (state: FixtureDatabaseState) => void; close: () => void; standalone?: boolean }) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const [newName, setNewName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [rename, setRename] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const database = state.databases.find(item => item.id === state.activeId)
  const live = useMemo(() => new Map(fixtures.map(fixture => [fixture.uid, fixture])), [fixtures])
  const rows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return (database?.fixtures ?? []).filter(fixture => [fixture.uid, fixture.label, fixture.manufacturer, fixture.model].some(value => value.toLocaleLowerCase().includes(term)))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }))
  }, [database, query])
  useEffect(() => {
    setExpanded(undefined)
    setRename(database?.name ?? '')
    setRenaming(false)
  }, [database?.id, database?.name])
  const action = async (operation: () => Promise<FixtureDatabaseState | string | undefined>) => {
    setBusy(true)
    setError('')
    try {
      const result = await operation()
      if (result && typeof result !== 'string') update(result)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  const create = async () => {
    setBusy(true)
    setError('')
    try {
      let result = await window.rdm.createDatabase(newName)
      const active = result.activeId
      if (active && fixtureIdsToEnroll.length) result = await window.rdm.enrollFixtures(active, fixtureIdsToEnroll)
      update(result)
      setNewName('')
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  return <div className={`overlay database-overlay ${standalone ? 'database-standalone' : ''}`} onClick={event => { if (!standalone && event.target === event.currentTarget) close() }}>
    <section className="modal database-modal" role="dialog" aria-modal="true" aria-labelledby="database-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <div className="modal-top"><div><div className="eyebrow">FIXTURE LOG & OPERATING HOURS</div><h2 id="database-title">Database logs & hours</h2><p>Persistent fixture history, runtime and RDM hour counters.</p></div><button className="icon-button" aria-label="Close logs and hours" autoFocus onClick={close}>×</button></div>
      <div className="database-toolbar">
        <label className="database-select"><Database size={15} /><span>Database</span><select aria-label="Log database" value={state.activeId ?? ''} onChange={event => void action(() => window.rdm.activateDatabase(event.target.value || undefined))}><option value="">No active database</option>{state.databases.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        {database && <>
          <button className="button secondary" disabled={busy} onClick={() => setRenaming(true)}><Pencil size={14} /> Rename</button>
          <button className="button secondary" disabled={busy} onClick={() => void action(() => window.rdm.exportDatabase(database.id))}><Download size={14} /> Export CSV</button>
          <button className="button ghost" disabled={busy} onClick={() => {
            if (window.confirm(`Delete “${database.name}” and all of its fixture logs? This cannot be undone.`)) void action(() => window.rdm.deleteDatabase(database.id))
          }}><Trash2 size={14} /> Delete</button>
        </>}
      </div>
      {renaming && database && <form className="database-inline-form" onSubmit={event => { event.preventDefault(); void action(() => window.rdm.renameDatabase(database.id, rename)); setRenaming(false) }}>
        <input className="field" aria-label="Database rename" value={rename} onChange={event => setRename(event.target.value)} autoFocus />
        <button className="button primary" disabled={busy || !rename.trim()}>Save</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => setRenaming(false)}>Cancel</button>
      </form>}
      <form className="database-create" onSubmit={event => { event.preventDefault(); void create() }}>
        <Plus size={15} /><input className="field" aria-label="New database name" placeholder="New database name" value={newName} maxLength={64} onChange={event => setNewName(event.target.value)} />
        <button className="button primary" disabled={busy || !newName.trim()}>{fixtureIdsToEnroll.length ? `Create & add ${fixtureIdsToEnroll.length} fixture(s)` : 'Create database'}</button>
      </form>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {!database ? <div className="empty database-empty"><Database size={28} /><strong>No active database</strong><span>Create a database to start tracking fixtures and their hours.</span></div> : <>
        <div className="database-summary"><span><strong>{database.fixtures.length}</strong> tracked fixtures</span><span><strong>{database.fixtures.filter(fixture => live.get(fixture.uid)?.isOnline).length}</strong> currently online</span><span>Updated {formatTime(database.updatedAt)}</span></div>
        <div className="search database-search"><Search size={15} /><input placeholder="Search label, UID, manufacturer or model..." value={query} onChange={event => setQuery(event.target.value)} /></div>
        <div className="table-scroll database-table"><table><thead><tr><th>ONLINE STATUS</th><th>LABEL</th><th>RDM UID</th><th>MANUFACTURER / MODEL</th><th>LAMP BURN HOURS</th><th>DEVICE HOURS</th><th>LAST SEEN</th></tr></thead><tbody>
          {rows.map(fixture => <FixtureRows key={fixture.uid} fixture={fixture} online={Boolean(live.get(fixture.uid)?.isOnline)} expanded={expanded === fixture.uid} expand={() => setExpanded(expanded === fixture.uid ? undefined : fixture.uid)} />)}
        </tbody></table>{!rows.length && <div className="empty database-empty"><Search size={24} /><strong>{database.fixtures.length ? 'No matching fixtures' : 'No fixtures enrolled yet'}</strong><span>{database.fixtures.length ? 'Try another search.' : 'Right-click fixtures in the main table and add them to this database.'}</span></div>}</div>
      </>}
    </section>
  </div>
}

function FixtureRows({ fixture, online, expanded, expand }: { fixture: FixtureDatabaseState['databases'][number]['fixtures'][number]; online: boolean; expanded: boolean; expand: () => void }) {
  return <>
    <tr className={expanded ? 'selected' : ''} tabIndex={0} onClick={expand} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); expand() } }}>
      <td><span className={`status-dot ${online ? 'online' : 'offline'}`} />{online ? 'Online' : 'Offline / stored'}</td>
      <td>{fixture.label || <span className="muted">No label</span>}</td>
      <td className="mono">{fixture.uid}</td>
      <td>{fixture.manufacturer || 'Unknown'}<small className="database-model">{fixture.model || 'Unknown model'}</small></td>
      <td>{fixture.lampHours === undefined ? <span className="muted">{fixture.lampHoursSupported === false ? 'Unsupported' : 'Not read yet'}</span> : `${fixture.lampHours.toLocaleString()} h`}</td>
      <td>{fixture.deviceHours === undefined ? <span className="muted">{fixture.deviceHoursSupported === false ? `${Math.round(fixture.trackedOnlineMinutes)} min tracked` : 'Not read yet'}</span> : <>{fixture.deviceHours.toLocaleString()} h{fixture.trackedOnlineMinutes >= 1 && <small className="database-model">+ {Math.round(fixture.trackedOnlineMinutes)} min tracked</small>}</>}</td>
      <td>{formatTime(fixture.lastSeen)}</td>
    </tr>
    {expanded && <tr className="database-timeline-row"><td colSpan={7}><div className="database-timeline"><h3>Event timeline</h3>{[...fixture.historyLog].sort((a, b) => a.timestamp - b.timestamp).map((entry, index) => <div className="database-event" key={`${entry.timestamp}-${index}`}><span className={`database-event-dot ${entry.type}`} /><time>{formatTime(entry.timestamp)}</time><p>{entry.message}</p></div>)}</div></td></tr>}
  </>
}
