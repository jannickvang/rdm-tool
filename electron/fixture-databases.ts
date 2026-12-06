import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Fixture, FixtureDatabase, FixtureDatabaseState, FixtureLogEntry, TrackedFixture } from '../src/types'

const META_FILE = 'metadata.json'
const DATABASE_SUFFIX = '.json'

function clone<T>(value: T): T {
  return structuredClone(value)
}

function timestamped(message: string, type: FixtureLogEntry['type']): FixtureLogEntry {
  return { timestamp: Date.now(), message, type }
}

function safeName(value: string): string {
  const name = value.trim()
  if (!name) throw new Error('Database name is required')
  if (name.length > 64) throw new Error('Database name must be at most 64 characters')
  return name
}

function csv(value: string | number | undefined): string {
  const text = String(value ?? '')
  return `"${text.replace(/"/g, '""')}"`
}

export class FixtureDatabaseStore {
  private state: FixtureDatabaseState = { databases: [] }
  private lastRuntimeUpdate = new Map<string, number>()

  constructor(private directory: string, private publish: (state: FixtureDatabaseState) => void = () => {}) {
    this.load()
  }

  snapshot(): FixtureDatabaseState {
    return clone(this.state)
  }

  hasUid(uid: string): boolean {
    return this.state.databases.some(database => database.fixtures.some(fixture => fixture.uid === uid))
  }

  activeUidSet(): Set<string> {
    const active = this.state.databases.find(database => database.id === this.state.activeId)
    return new Set(active?.fixtures.map(fixture => fixture.uid))
  }

  observe(fixtures: Fixture[]): void {
    const now = Date.now()
    const live = new Map(fixtures.map(fixture => [fixture.uid, fixture]))
    let changed = false
    for (const database of this.state.databases) {
      for (const tracked of database.fixtures) {
        const fixture = live.get(tracked.uid)
        const key = `${database.id}:${tracked.uid}`
        const runtimeAt = this.lastRuntimeUpdate.get(key) ?? now
        if (tracked.online) {
          const elapsed = Math.max(0, now - runtimeAt)
          const previousMinute = Math.floor(tracked.trackedOnlineMinutes)
          tracked.trackedOnlineMinutes += elapsed / 60_000
          if (Math.floor(tracked.trackedOnlineMinutes) > previousMinute) changed = true
        }
        this.lastRuntimeUpdate.set(key, now)
        if (!fixture) {
          if (tracked.online) {
            tracked.online = false
            tracked.historyLog.push(timestamped('Went offline', 'offline'))
            changed = true
          }
          continue
        }
        const previousOnline = tracked.online
        tracked.online = fixture.isOnline
        if (previousOnline !== fixture.isOnline) {
          tracked.historyLog.push(timestamped(fixture.isOnline ? 'Came online' : 'Went offline', fixture.isOnline ? 'online' : 'offline'))
          changed = true
        }
        if (fixture.label !== tracked.label) {
          tracked.historyLog.push(timestamped(`Label changed from ${tracked.label || '(empty)'} to ${fixture.label || '(empty)'}`, 'label'))
          tracked.label = fixture.label
          changed = true
        }
        if (fixture.manufacturer !== tracked.manufacturer || fixture.model !== tracked.model) {
          tracked.manufacturer = fixture.manufacturer
          tracked.model = fixture.model
          changed = true
        }
        if (fixture.isOnline) {
          tracked.lastSeen = fixture.lastSeen || now
          if (fixture.deviceHours !== undefined && fixture.deviceHours > (tracked.deviceHours ?? -1)) {
            tracked.deviceHours = fixture.deviceHours
            changed = true
          }
          if (fixture.lampHours !== undefined && fixture.lampHours > (tracked.lampHours ?? -1)) {
            tracked.lampHours = fixture.lampHours
            changed = true
          }
          if ((fixture.deviceHoursSupported !== tracked.deviceHoursSupported) || (fixture.lampHoursSupported !== tracked.lampHoursSupported)) {
            tracked.deviceHoursSupported = fixture.deviceHoursSupported
            tracked.lampHoursSupported = fixture.lampHoursSupported
            changed = true
          }
          const snapshot = `Hours snapshot: Device ${tracked.deviceHours === undefined ? 'unsupported' : `${tracked.deviceHours}h`} / Lamp ${tracked.lampHours === undefined ? 'unsupported' : `${tracked.lampHours}h`}`
          const previous = tracked.historyLog[tracked.historyLog.length - 1]
          if (previous?.message !== snapshot && (fixture.deviceHours !== undefined || fixture.lampHours !== undefined)) {
            tracked.historyLog.push(timestamped(snapshot, 'hours'))
            changed = true
          }
        }
        if (changed) database.updatedAt = now
      }
    }
    if (changed) this.persist()
  }

  create(name: string): FixtureDatabaseState {
    const databaseName = this.uniqueName(safeName(name))
    const now = Date.now()
    const database: FixtureDatabase = { id: randomUUID(), name: databaseName, createdAt: now, updatedAt: now, fixtures: [] }
    this.state.databases.push(database)
    this.state.activeId = database.id
    this.persist()
    return this.snapshot()
  }

  rename(id: string, name: string): FixtureDatabaseState {
    const database = this.database(id)
    const databaseName = safeName(name)
    if (this.state.databases.some(item => item.id !== id && item.name.toLocaleLowerCase() === databaseName.toLocaleLowerCase())) throw new Error('A database with this name already exists')
    database.name = databaseName
    database.updatedAt = Date.now()
    this.persist()
    return this.snapshot()
  }

  delete(id: string): FixtureDatabaseState {
    const database = this.database(id)
    const file = this.databasePath(database.id)
    if (fs.existsSync(file)) fs.unlinkSync(file)
    this.state.databases = this.state.databases.filter(item => item.id !== id)
    if (this.state.activeId === id) this.state.activeId = this.state.databases[0]?.id
    for (const fixture of database.fixtures) {
      this.lastRuntimeUpdate.delete(`${id}:${fixture.uid}`)
    }
    this.writeMetadata()
    this.emit()
    return this.snapshot()
  }

  activate(id?: string): FixtureDatabaseState {
    if (id !== undefined) this.database(id)
    this.state.activeId = id
    this.writeMetadata()
    this.emit()
    return this.snapshot()
  }

  enroll(databaseId: string, fixtures: Fixture[]): FixtureDatabaseState {
    const database = this.database(databaseId)
    const now = Date.now()
    for (const fixture of fixtures) {
      if (database.fixtures.some(item => item.uid === fixture.uid)) continue
      database.fixtures.push({
        uid: fixture.uid,
        label: fixture.label,
        manufacturer: fixture.manufacturer,
        model: fixture.model,
        deviceHours: fixture.deviceHours,
        lampHours: fixture.lampHours,
        deviceHoursSupported: fixture.deviceHoursSupported,
        lampHoursSupported: fixture.lampHoursSupported,
        trackedOnlineMinutes: 0,
        firstSeen: fixture.lastSeen || now,
        lastSeen: fixture.lastSeen || now,
        online: fixture.isOnline,
        historyLog: [
          timestamped('Added to database', 'added'),
          ...(fixture.isOnline ? [timestamped('Came online', 'online')] : [])
        ]
      })
      this.lastRuntimeUpdate.set(`${database.id}:${fixture.uid}`, now)
    }
    database.updatedAt = now
    this.persist()
    return this.snapshot()
  }

  remove(databaseId: string, uids: string[]): FixtureDatabaseState {
    const database = this.database(databaseId)
    const selected = new Set(uids)
    database.fixtures = database.fixtures.filter(fixture => !selected.has(fixture.uid))
    for (const uid of selected) {
      this.lastRuntimeUpdate.delete(`${database.id}:${uid}`)
    }
    database.updatedAt = Date.now()
    this.persist()
    return this.snapshot()
  }

  exportCsv(id: string): string {
    const database = this.database(id)
    const headers = ['Timestamp', 'Database', 'UID', 'Label', 'Manufacturer', 'Model', 'Online', 'Device Hours', 'Lamp Hours', 'Tracked Online Minutes', 'First Seen', 'Last Seen', 'Event']
    const rows = database.fixtures.flatMap(fixture => {
      const history = fixture.historyLog.length ? fixture.historyLog : [timestamped('No history entries', 'added')]
      return history.map(entry => [
        new Date(entry.timestamp).toISOString(), database.name, fixture.uid, fixture.label, fixture.manufacturer, fixture.model,
        fixture.online ? 'Yes' : 'No', fixture.deviceHours, fixture.lampHours, fixture.trackedOnlineMinutes.toFixed(2),
        new Date(fixture.firstSeen).toISOString(), new Date(fixture.lastSeen).toISOString(), entry.message
      ].map(csv).join(','))
    })
    return [headers.map(csv).join(','), ...rows].join('\n')
  }

  private database(id: string): FixtureDatabase {
    const database = this.state.databases.find(item => item.id === id)
    if (!database) throw new Error('Fixture database not found')
    return database
  }

  private uniqueName(requested: string): string {
    let name = requested
    let suffix = 2
    const exists = (candidate: string) => this.state.databases.some(database => database.name.toLocaleLowerCase() === candidate.toLocaleLowerCase())
    while (exists(name)) name = `${requested} (${suffix++})`
    return name
  }

  private databasePath(id: string): string {
    return path.join(this.directory, `${id}${DATABASE_SUFFIX}`)
  }

  private load(): void {
    fs.mkdirSync(this.directory, { recursive: true })
    const metadataPath = path.join(this.directory, META_FILE)
    let activeId: string | undefined
    if (fs.existsSync(metadataPath)) {
      try {
        const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as { activeId?: string }
        activeId = metadata.activeId
      } catch (error) { console.warn(`[Fixture database] Could not read metadata: ${String(error)}`) }
    }
    for (const file of fs.readdirSync(this.directory).filter(name => name.endsWith(DATABASE_SUFFIX) && name !== META_FILE)) {
      try {
        const database = JSON.parse(fs.readFileSync(path.join(this.directory, file), 'utf8')) as FixtureDatabase
        if (!database.id || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(database.id) || !database.name || !Array.isArray(database.fixtures)) throw new Error('Invalid database file')
        this.state.databases.push(database)
      } catch (error) { console.warn(`[Fixture database] Could not load ${file}: ${String(error)}`) }
    }
    this.state.databases.sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    this.state.activeId = this.state.databases.some(database => database.id === activeId) ? activeId : this.state.databases[0]?.id
  }

  private persist(): void {
    for (const database of this.state.databases) {
      const file = this.databasePath(database.id)
      const temporary = `${file}.tmp`
      fs.writeFileSync(temporary, `${JSON.stringify(database, null, 2)}\n`)
      fs.renameSync(temporary, file)
    }
    this.writeMetadata()
    this.emit()
  }

  private writeMetadata(): void {
    const file = path.join(this.directory, META_FILE)
    const temporary = `${file}.tmp`
    fs.writeFileSync(temporary, `${JSON.stringify({ activeId: this.state.activeId }, null, 2)}\n`)
    fs.renameSync(temporary, file)
  }

  private emit(): void {
    this.publish(this.snapshot())
  }
}
