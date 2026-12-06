// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { simulatorData } from '../electron/simulator'
import ViewerPage from '../src/ViewerPage'
import type { Bridge } from '../src/types'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

it('lists configured universes without presenting output nodes as senders', async () => {
  const data = simulatorData()
  data.nodes = [data.nodes[0]]
  data.nodes[0].shortName = 'Input node'
  data.nodes[0].ports = [
    { index: 1, localIndex: 1, bindIndex: 1, net: 1, address: 2, protocol: 'artnet', direction: 'input' },
    { index: 2, localIndex: 2, bindIndex: 1, net: 1, address: 3, protocol: 'artnet', direction: 'output' }
  ]
  let update!: Parameters<Bridge['onSnapshot']>[0]
  window.rdm = {
    interfaces: vi.fn(), snapshot: vi.fn(async () => ({ mode: 'network' as const, connected: true, interfaceId: 'test', ...data })),
    onSnapshot: vi.fn(callback => { update = callback; return () => {} }),
    pollArtNet: vi.fn(), openArtNetDevices: vi.fn(), openNodeWeb: vi.fn(), onOpenNodes: vi.fn(),
    connect: vi.fn(), discover: vi.fn(), pollNow: vi.fn(), setIdentify: vi.fn(), setAddress: vi.fn(),
    setPersonality: vi.fn(), setLabel: vi.fn(), readSensor: vi.fn(), readCustomPid: vi.fn(), databaseState: vi.fn(async () => ({ databases: [] })), createDatabase: vi.fn(async () => ({ databases: [] })), renameDatabase: vi.fn(async () => ({ databases: [] })), deleteDatabase: vi.fn(async () => ({ databases: [] })), activateDatabase: vi.fn(async () => ({ databases: [] })), enrollFixtures: vi.fn(async () => ({ databases: [] })), removeFixtures: vi.fn(async () => ({ databases: [] })), exportDatabase: vi.fn(async () => undefined), openDatabaseView: vi.fn(async () => {}), databaseWebState: vi.fn(async () => ({ running: false, urls: [] })), startDatabaseWeb: vi.fn(async () => ({ running: true, urls: ["http://127.0.0.1:8799/"] })), stopDatabaseWeb: vi.fn(async () => ({ running: false, urls: [] })), onDatabaseState: vi.fn(() => () => {}), onOpenDatabaseWeb: vi.fn(() => () => {}), onOpenDatabaseCreate: vi.fn(() => () => {}), startSacnViewer: vi.fn(), stopSacnViewer: vi.fn(),
    startArtNetViewer: vi.fn(), stopArtNetViewer: vi.fn(async () => {}), onViewer: vi.fn(() => () => {}),
    startUniverseCatalog: vi.fn(async () => {}), stopUniverseCatalog: vi.fn(async () => {}), onUniverseCatalog: vi.fn(() => () => {}),
    openViewer: vi.fn(), setFlicker: vi.fn(), clearTable: vi.fn(), simulateOnline: vi.fn(), simulateAddress: vi.fn()
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<ViewerPage protocol="artnet" />))
    const groups = container.querySelectorAll('.viewer-sidebar details')
    expect(groups).toHaveLength(2)
    expect(groups[0].textContent).toContain('1:0:2')
    expect(groups[0].textContent).toContain('Input node')
    expect(groups[0].textContent).toContain('Configured input')
    expect(groups[1].textContent).toContain('1:0:3')
    expect(groups[1].textContent).toContain('No sender observed')
    data.nodes[0].ports[0].activity = 'disabled'
    await act(async () => update({ mode: 'network', connected: true, interfaceId: 'test', ...data }))
    expect(container.querySelectorAll('.viewer-sidebar details')).toHaveLength(1)
  } finally { await act(async () => root.unmount()); container.remove() }
})
