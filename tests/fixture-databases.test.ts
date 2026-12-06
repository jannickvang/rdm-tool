import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { FixtureDatabaseStore } from '../electron/fixture-databases'
import { simulatorData } from '../electron/simulator'

const directories: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

function temporaryDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rdm-databases-'))
  directories.push(directory)
  return directory
}

it('persists creation, activation, rename and deletion as separate databases', () => {
  const directory = temporaryDirectory()
  const publish = vi.fn()
  const store = new FixtureDatabaseStore(directory, publish)
  const first = store.create('Main Venue')
  const activeId = first.activeId!
  store.create('Touring Rack')
  store.rename(activeId, 'Main Venue 2')
  const reloaded = new FixtureDatabaseStore(directory)
  expect(reloaded.snapshot().databases.map(database => database.name)).toEqual(['Main Venue 2', 'Touring Rack'])
  expect(reloaded.snapshot().activeId).toBe(reloaded.snapshot().databases[1].id)
  reloaded.delete(activeId)
  expect(reloaded.snapshot().databases.map(database => database.name)).toEqual(['Touring Rack'])
  expect(fs.existsSync(path.join(directory, `${activeId}.json`))).toBe(false)
  expect(publish).toHaveBeenCalled()
})

it('tracks online state, labels, hours and app runtime without losing offline records', () => {
  let now = 1_700_000_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const directory = temporaryDirectory()
  const fixture = simulatorData().fixtures[0]
  const store = new FixtureDatabaseStore(directory)
  const state = store.create('Production')
  store.enroll(state.activeId!, [fixture])
  now += 60_000
  store.observe([{ ...fixture, deviceHours: 1500, lampHours: 1010, label: 'Front left' }])
  now += 30_000
  store.observe([{ ...fixture, isOnline: false, label: 'Front left' }])
  const tracked = store.snapshot().databases[0].fixtures[0]
  expect(tracked).toMatchObject({ online: false, label: 'Front left', deviceHours: 1500, lampHours: 1010, trackedOnlineMinutes: 1.5 })
  expect(tracked.historyLog.map(entry => entry.message)).toEqual(expect.arrayContaining([
    'Added to database',
    'Came online',
    'Label changed from Front wash L to Front left',
    'Hours snapshot: Device 1500h / Lamp 1010h',
    'Went offline'
  ]))
})

it('exports fixture metadata and its complete history as CSV', () => {
  const directory = temporaryDirectory()
  const fixture = simulatorData().fixtures[0]
  const store = new FixtureDatabaseStore(directory)
  const state = store.create('Venue, "A"')
  store.enroll(state.activeId!, [fixture])
  const csv = store.exportCsv(state.activeId!)
  expect(csv.split('\n')).toHaveLength(3)
  expect(csv).toContain('"Venue, ""A"""')
  expect(csv).toContain(fixture.uid)
  expect(csv).toContain('Added to database')
  expect(csv).toContain('Came online')
})
