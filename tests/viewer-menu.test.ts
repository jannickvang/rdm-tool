import { expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  type Item = { id?: string; role?: string; label?: string; enabled?: boolean; checked?: boolean; type?: string; click?: () => void; submenu?: TestMenu }
  class TestMenu {
    constructor(public items: Item[]) {}
    getMenuItemById(id: string): Item | undefined {
      for (const item of this.items) {
        if (item.id === id) return item
        const nested = item.submenu?.getMenuItemById(id)
        if (nested) return nested
      }
    }
  }
  const defaultMenu = new TestMenu([
    { role: 'editMenu', label: 'Edit' },
    { role: 'windowMenu', label: 'Window', submenu: new TestMenu([{ role: 'minimize', label: 'Minimize' }]) }
  ])
  return {
    menu: defaultMenu,
    buildFromTemplate: vi.fn((items: Item[]) => new TestMenu(items)),
    windows: [] as { loadFile: ReturnType<typeof vi.fn>; webContents: { send: ReturnType<typeof vi.fn> } }[],
    on: vi.fn(),
    handle: vi.fn(),
    snapshot: { mode: 'simulator', connected: true, fixtures: [], nodes: [] },
    publish: (_state: { mode: string; connected: boolean }) => {},
    errorBox: vi.fn()
  }
})

vi.mock('electron', () => ({
  app: { whenReady: () => Promise.resolve(), on: vi.fn(), getPath: () => '/tmp/rdm-tool-viewer-menu-test' },
  BrowserWindow: class {
    webContents = { id: mocks.windows.length + 1, send: vi.fn(), on: vi.fn() }
    loadFile = vi.fn(async () => {})
    on = vi.fn()
    constructor() { mocks.windows.push(this) }
    isDestroyed() { return false }
    isMinimized() { return false }
    show() {}
    focus() {}
    close() {}
  },
  Menu: {
    getApplicationMenu: () => mocks.menu,
    buildFromTemplate: mocks.buildFromTemplate,
    setApplicationMenu: (menu: typeof mocks.menu) => { mocks.menu = menu }
  },
  dialog: { showErrorBox: mocks.errorBox },
  ipcMain: { handle: mocks.handle, on: mocks.on },
  shell: { openExternal: vi.fn() }
}))

vi.mock('../electron/controller', () => ({
  Controller: class {
    constructor(publish: typeof mocks.publish) { mocks.publish = publish }
    snapshot() { return mocks.snapshot }
  },
  interfaces: () => []
}))

import '../electron/main'

it('preserves the Window menu and opens independent viewers when connected', async () => {
  await vi.waitFor(() => expect(mocks.menu.getMenuItemById('open-sacn-viewer')).toBeDefined())
  const sacn = mocks.menu.getMenuItemById('open-sacn-viewer')!
  const artnet = mocks.menu.getMenuItemById('open-artnet-viewer')!
  const nodes = mocks.menu.getMenuItemById('open-network-nodes')!
  const devices = mocks.menu.getMenuItemById('open-artnet-devices')!
  const databaseLogs = mocks.menu.getMenuItemById('open-fixture-databases')!
  const databaseWeb = mocks.menu.getMenuItemById('open-database-web-access')!
  const databaseCreate = mocks.menu.getMenuItemById('create-fixture-database')!
  expect(sacn.enabled).toBe(false)
  expect(artnet.enabled).toBe(false)
  expect(mocks.menu.items[0].label).toBe('Edit')
  expect(mocks.menu.items[1].submenu?.items.some(item => item.role === 'minimize')).toBe(true)
  expect(mocks.menu.items.map(item => item.label)).toEqual(['Edit', 'Window', 'Tools', 'Database'])
  expect(mocks.menu.items[1].submenu?.items.some(item => item.id === 'open-network-nodes')).toBe(false)
  nodes.click!()
  expect(mocks.windows[0].webContents.send).not.toHaveBeenCalledWith('rdm:open-nodes')
  const ready = mocks.on.mock.calls.find(([channel]) => channel === 'rdm:main-ready')![1]
  ready({ sender: mocks.windows[0].webContents })
  expect(mocks.windows[0].webContents.send).toHaveBeenCalledWith('rdm:open-nodes')
  devices.click!()
  devices.click!()
  databaseLogs.click!()
  expect(mocks.windows).toHaveLength(3)
  expect(mocks.windows[1].loadFile).toHaveBeenCalledWith(expect.any(String), { hash: 'view=artnet-devices' })
  expect(mocks.windows[2].loadFile).toHaveBeenCalledWith(expect.any(String), { hash: 'view=fixture-databases' })
  databaseWeb.click!()
  expect(mocks.windows[0].webContents.send).toHaveBeenCalledWith('rdm:open-database-web')
  databaseCreate.click!()
  expect(mocks.windows[0].webContents.send).toHaveBeenCalledWith('rdm:open-database-create')
  mocks.snapshot = { mode: 'network', connected: true, fixtures: [], nodes: [] }
  mocks.publish(mocks.snapshot)
  expect(sacn.enabled).toBe(true)
  expect(artnet.enabled).toBe(true)
  sacn.click!()
  sacn.click!()
  artnet.click!()
  expect(mocks.windows).toHaveLength(6)
  expect(mocks.windows[3].loadFile).toHaveBeenCalledWith(expect.any(String), { hash: 'viewer=sacn' })
  expect(mocks.windows[4].loadFile).toHaveBeenCalledWith(expect.any(String), { hash: 'viewer=sacn' })
  expect(mocks.windows[5].loadFile).toHaveBeenCalledWith(expect.any(String), { hash: 'viewer=artnet' })
  mocks.publish({ mode: 'network', connected: false })
  expect(sacn.enabled).toBe(false)
  expect(artnet.enabled).toBe(false)
  const stateHandler = mocks.handle.mock.calls.find(([channel]) => channel === 'databases:state')?.[1]
  expect(stateHandler).toBeDefined()
  stateHandler()
  stateHandler()
  expect(mocks.menu.items.filter(item => item.label === 'Database')).toHaveLength(1)
  expect(mocks.menu.items.filter(item => item.label === 'Tools')).toHaveLength(1)
  expect(mocks.menu.getMenuItemById('open-network-nodes')).toBeDefined()
  expect(mocks.menu.items[1].submenu?.items.filter(item => item.id === 'open-network-nodes')).toHaveLength(0)
  expect(mocks.menu.items[2].submenu?.items.filter(item => item.id === 'open-network-nodes')).toHaveLength(1)
  const createHandler = mocks.handle.mock.calls.find(([channel]) => channel === 'databases:create')?.[1]
  const first = await createHandler({}, `Menu Database ${Date.now()}`)
  const second = await createHandler({}, `Tour Database ${Date.now()}`)
  const firstItem = mocks.menu.getMenuItemById(`activate-fixture-database-${first.activeId}`)
  expect(firstItem?.type).toBe('radio')
  expect(firstItem?.checked).toBe(false)
  firstItem?.click!()
  expect(stateHandler().activeId).toBe(first.activeId)
  expect(mocks.menu.getMenuItemById(`activate-fixture-database-${second.activeId}`)?.checked).toBe(false)
})
