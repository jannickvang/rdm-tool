// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { simulatorData } from '../electron/simulator'
import ArtNetDevicesPage from '../src/ArtNetDevicesPage'
import type { Bridge } from '../src/types'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('groups bindings independently of fixtures and updates status and polling errors', async () => {
  const data = simulatorData()
  data.fixtures = []
  data.nodes = [{ ...data.nodes[0], mac: '00:11:22:33:44:55', bindIndex: 1 }, { ...data.nodes[0], mac: '00:11:22:33:44:55', bindIndex: 2 }]
  data.nodes[0].ports = [
    { index: 1, localIndex: 1, bindIndex: 1, direction: 'output', protocol: 'artnet', net: 3, address: 0x65, activity: 'active' },
    { index: 2, localIndex: 2, bindIndex: 1, direction: 'off', protocol: 'unknown', net: 0, address: 0 }
  ]
  data.nodes[1].ports = [{ index: 3, localIndex: 1, bindIndex: 2, direction: 'input', protocol: 'artnet', net: 0, address: 0, activity: 'disabled' }]
  let update!: Parameters<Bridge['onSnapshot']>[0]
  window.rdm = {
    interfaces: vi.fn(), snapshot: vi.fn(async () => ({ mode: 'network' as const, connected: true, interfaceId: 'test', ...data })),
    onSnapshot: vi.fn(callback => { update = callback; return () => {} }),
    pollArtNet: vi.fn(async () => { throw new Error('Poll failed') }), openArtNetDevices: vi.fn(), openNodeWeb: vi.fn(),
    onOpenNodes: vi.fn(() => () => {}), startUniverseCatalog: vi.fn(async () => {}), stopUniverseCatalog: vi.fn(async () => {}), onUniverseCatalog: vi.fn(() => () => {}), connect: vi.fn(), discover: vi.fn(), pollNow: vi.fn(), setIdentify: vi.fn(),
    setAddress: vi.fn(), setPersonality: vi.fn(), setLabel: vi.fn(), readSensor: vi.fn(), readCustomPid: vi.fn(), databaseState: vi.fn(async () => ({ databases: [] })), createDatabase: vi.fn(async () => ({ databases: [] })), renameDatabase: vi.fn(async () => ({ databases: [] })), deleteDatabase: vi.fn(async () => ({ databases: [] })), activateDatabase: vi.fn(async () => ({ databases: [] })), enrollFixtures: vi.fn(async () => ({ databases: [] })), removeFixtures: vi.fn(async () => ({ databases: [] })), exportDatabase: vi.fn(async () => undefined), openDatabaseView: vi.fn(async () => {}), databaseWebState: vi.fn(async () => ({ running: false, urls: [] })), startDatabaseWeb: vi.fn(async () => ({ running: true, urls: ["http://127.0.0.1:8799/"] })), stopDatabaseWeb: vi.fn(async () => ({ running: false, urls: [] })), onDatabaseState: vi.fn(() => () => {}), onOpenDatabaseWeb: vi.fn(() => () => {}), onOpenDatabaseCreate: vi.fn(() => () => {}), startSacnViewer: vi.fn(),
    stopSacnViewer: vi.fn(), startArtNetViewer: vi.fn(), stopArtNetViewer: vi.fn(), onViewer: vi.fn(),
    openViewer: vi.fn(), setFlicker: vi.fn(), clearTable: vi.fn(), simulateOnline: vi.fn(), simulateAddress: vi.fn()
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<ArtNetDevicesPage />))
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(container.textContent).toContain('2 bindings')
    expect(container.textContent).toContain('Online')
    expect(container.textContent).toContain('Bind 1 · Port A · Art-Net Out · 3:6:5 · Data active')
    expect(container.textContent).toContain('Bind 2 · Port A · Art-Net In · 0:0:0 · Disabled')
    expect(container.textContent).toContain('Off / Unassigned')
    await act(async () => container.querySelector<HTMLButtonElement>('.viewer-controls button')!.click())
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Poll failed')
    data.nodes.forEach(node => { node.isOnline = false })
    data.nodes[1].ports[0].address = 4
    await act(async () => update({ mode: 'network', connected: true, interfaceId: 'test', ...data }))
    expect(container.textContent).toContain('Offline')
    expect(container.textContent).toContain('Art-Net In · 0:0:4 · Offline')
    await act(async () => update({ mode: 'network', connected: false, interfaceId: 'test', ...data }))
    expect(container.textContent).toContain('Status unavailable')
    expect(container.querySelector<HTMLButtonElement>('.viewer-controls button')!.disabled).toBe(true)
  } finally { await act(async () => root.unmount()); container.remove() }
})
