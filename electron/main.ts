import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { isIP } from 'node:net'
import { Controller, interfaces } from './controller'
import { SacnViewer } from './sacn-viewer'
import { ArtNetViewer } from './artnet-viewer'
import { SacnReceiver } from './sacn-receiver'
import { ArtNetCatalog, SacnCatalog } from './universe-catalog'
import { FixtureDatabaseStore } from './fixture-databases'
import { DatabaseWebServer } from './database-web-server'
import type { UniverseCatalogState, ViewerState } from '../src/types'

let window: BrowserWindow | null = null
let mainReady = false
let pendingNodes = false
let devicesWindow: BrowserWindow | null = null
let databases: FixtureDatabaseStore | undefined
let databaseWeb: DatabaseWebServer | undefined
const databaseWindows = new Set<BrowserWindow>()
const receiver = new SacnReceiver()
const viewers = new Map<number, { window: BrowserWindow; viewer: SacnViewer | ArtNetViewer; catalog: SacnCatalog | ArtNetCatalog }>()
const controller = new Controller(snapshot => {
  databases?.observe(snapshot.fixtures)
  for (const id of ['open-sacn-viewer', 'open-artnet-viewer']) {
    const item = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (item) item.enabled = snapshot.mode === 'network' && snapshot.connected
  }
  for (const session of viewers.values()) {
    session.viewer.connectionChanged(snapshot.mode === 'network' && snapshot.connected, snapshot.interfaceId)
    session.catalog.connectionChanged(snapshot.mode === 'network' && snapshot.connected, snapshot.interfaceId)
    if (!session.window.isDestroyed()) session.window.webContents.send('rdm:snapshot', snapshot)
  }
  for (const databaseWindow of databaseWindows) {
    if (!databaseWindow.isDestroyed()) databaseWindow.webContents.send('rdm:snapshot', snapshot)
  }
  if (devicesWindow && !devicesWindow.isDestroyed()) devicesWindow.webContents.send('rdm:snapshot', snapshot)
  window?.webContents.send('rdm:snapshot', snapshot)
}, (data, ip) => {
  for (const session of viewers.values()) {
    if (session.viewer instanceof ArtNetViewer) session.viewer.receive(data, ip)
    if (session.catalog instanceof ArtNetCatalog) session.catalog.receive(data, ip)
  }
}, fixture => databases?.hasUid(fixture.uid) ?? false)

async function openViewer(protocol: 'sacn' | 'artnet') {
  const viewerWindow = new BrowserWindow({
    width: 1600, height: 1000, minWidth: 1050, minHeight: 650,
    backgroundColor: '#0b0e13', title: protocol === 'sacn' ? 'sACN Viewer' : 'Art-Net Viewer',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  const publish = (state: ViewerState) => { if (!viewerWindow.isDestroyed()) viewerWindow.webContents.send('viewer:state', state) }
  const viewer = protocol === 'sacn' ? new SacnViewer(publish, receiver) : new ArtNetViewer(publish)
  const publishCatalog = (state: UniverseCatalogState) => { if (!viewerWindow.isDestroyed()) viewerWindow.webContents.send('viewer:catalog', state) }
  const catalog = protocol === 'sacn'
    ? new SacnCatalog(entries => publishCatalog({ entries }), error => publishCatalog({ entries: [], error: error.message }), receiver)
    : new ArtNetCatalog(entries => publishCatalog({ entries }))
  const id = viewerWindow.webContents.id
  viewers.set(id, { window: viewerWindow, viewer, catalog })
  viewerWindow.on('closed', () => { viewer.stop(); catalog.stop(); viewers.delete(id) })
  try {
    if (process.env.VITE_DEV_SERVER_URL) {
      const url = new URL(process.env.VITE_DEV_SERVER_URL)
      url.hash = `viewer=${protocol}`
      await viewerWindow.loadURL(url.toString())
    } else await viewerWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: `viewer=${protocol}` })
  } catch (error) {
    viewerWindow.close()
    throw error
  }
}

async function openArtNetDevices() {
  if (devicesWindow && !devicesWindow.isDestroyed()) {
    if (devicesWindow.isMinimized()) devicesWindow.restore()
    devicesWindow.show()
    devicesWindow.focus()
    return
  }

  const deviceWindow = new BrowserWindow({
    width: 1200, height: 750, minWidth: 850, minHeight: 500,
    backgroundColor: '#0b0e13', title: 'Art-Net Devices',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  devicesWindow = deviceWindow
  deviceWindow.on('closed', () => { if (devicesWindow === deviceWindow) devicesWindow = null })
  try {
    if (process.env.VITE_DEV_SERVER_URL) {
      const url = new URL(process.env.VITE_DEV_SERVER_URL)
      url.hash = 'view=artnet-devices'
      await deviceWindow.loadURL(url.toString())
    } else await deviceWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'view=artnet-devices' })
  } catch (error) {
    if (!deviceWindow.isDestroyed()) deviceWindow.close()
    throw error
  }
}

async function openDatabaseView() {
  const databaseWindow = new BrowserWindow({
    width: 1350, height: 850, minWidth: 850, minHeight: 500,
    backgroundColor: '#0b0e13', title: 'Fixture Logs & Hours',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  databaseWindows.add(databaseWindow)
  databaseWindow.on('closed', () => { databaseWindows.delete(databaseWindow) })
  try {
    if (process.env.VITE_DEV_SERVER_URL) {
      const url = new URL(process.env.VITE_DEV_SERVER_URL)
      url.hash = 'view=fixture-databases'
      await databaseWindow.loadURL(url.toString())
    } else await databaseWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'view=fixture-databases' })
  } catch (error) {
    databaseWindow.close()
    throw error
  }
}

function addViewerMenu() {
  const currentItems = Menu.getApplicationMenu()?.items ?? Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }, { role: 'help' }
  ]).items
  const defaultItems = currentItems.filter(item => item.label !== 'Database' && item.label !== 'Tools')
  const windowItem = defaultItems.find(item => item.role?.toLowerCase() === 'windowmenu' || item.role?.toLowerCase() === 'window' || item.label === 'Window')
  const customWindowIds = new Set(['open-network-nodes', 'open-artnet-devices', 'open-sacn-viewer', 'open-artnet-viewer'])
  const originalWindowItems = windowItem?.submenu?.items.filter(item => !item.id || !customWindowIds.has(item.id)) ?? []
  const snapshot = controller.snapshot()
  const connected = snapshot.mode === 'network' && snapshot.connected
  const open = (protocol: 'sacn' | 'artnet') => {
    void openViewer(protocol).catch(error => {
      console.error('Could not open viewer:', error)
      dialog.showErrorBox('Could not open viewer', error instanceof Error ? error.message : String(error))
    })
  }
  const windowMenu = {
    label: windowItem?.label || 'Window',
    role: windowItem?.role ?? 'windowMenu' as const,
    submenu: Menu.buildFromTemplate(originalWindowItems.length ? originalWindowItems : [{ role: 'minimize' as const }, { role: 'close' as const }])
  }
  const toolsMenu = {
    label: 'Tools',
    submenu: Menu.buildFromTemplate([
      { id: 'open-sacn-viewer', label: 'sACN Viewer', enabled: connected, click: () => open('sacn') },
      { id: 'open-artnet-viewer', label: 'Art-Net Viewer', enabled: connected, click: () => open('artnet') },
      { type: 'separator' as const },
      { id: 'open-artnet-devices', label: 'Art-Net Devices', click: () => {
        void openArtNetDevices().catch(error => {
          console.error('Could not open Art-Net devices:', error)
          dialog.showErrorBox('Could not open Art-Net devices', error instanceof Error ? error.message : String(error))
        })
      } },
      { id: 'open-network-nodes', label: 'Network Nodes', click: showNetworkNodes }
    ])
  }
  const databaseMenu = {
    label: 'Database',
    submenu: Menu.buildFromTemplate([
      ...(databases?.snapshot().databases ?? []).map(database => ({
        type: 'radio' as const,
        label: database.name,
        checked: database.id === databases?.snapshot().activeId,
        id: `activate-fixture-database-${database.id}`,
        click: () => getDatabases().activate(database.id)
      })),
      { type: 'separator' as const },
      { id: 'create-fixture-database', label: 'New Database…', click: showDatabaseCreate },
      { id: 'open-fixture-databases', label: 'Logs & Hours', click: () => {
        void openDatabaseView().catch(error => {
          console.error('Could not open fixture logs:', error)
          dialog.showErrorBox('Could not open fixture logs', error instanceof Error ? error.message : String(error))
        })
      } },
      { id: 'open-database-web-access', label: 'LAN Web Access…', click: showDatabaseWebAccess }
    ])
  }
  const items: unknown[] = []
  for (const item of defaultItems) {
    if (item === windowItem) items.push(windowMenu, toolsMenu, databaseMenu)
    else items.push(item)
  }
  if (!windowItem) items.push(windowMenu, toolsMenu, databaseMenu)
  Menu.setApplicationMenu(Menu.buildFromTemplate(items as MenuItemConstructorOptions[]))
}

function showDatabaseWebAccess() {
  if (!window) createWindow()
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  window.webContents.send('rdm:open-database-web')
}

function showDatabaseCreate() {
  if (!window) createWindow()
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  window.webContents.send('rdm:open-database-create')
}

function showNetworkNodes() {
  if (!window) createWindow()
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (mainReady) window.webContents.send('rdm:open-nodes')
  else pendingNodes = true
}

function createWindow() {
  mainReady = false
  window = new BrowserWindow({
    width: 1500, height: 900, minWidth: 1050, minHeight: 650,
    backgroundColor: '#0b0e13',
    title: 'RDM Tool',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.webContents.on('did-start-loading', () => { mainReady = false })
  if (process.env.VITE_DEV_SERVER_URL) void window.loadURL(process.env.VITE_DEV_SERVER_URL)
  else void window.loadFile(path.join(__dirname, '../dist/index.html'))
  window.on('closed', () => { window = null; mainReady = false; pendingNodes = false })
}

ipcMain.on('rdm:main-ready', event => {
  if (!window || event.sender !== window.webContents) return
  mainReady = true
  if (pendingNodes) { pendingNodes = false; window.webContents.send('rdm:open-nodes') }
})
ipcMain.handle('rdm:interfaces', () => interfaces())
ipcMain.handle('rdm:snapshot', () => controller.snapshot())
ipcMain.handle('rdm:open-node-web', (_, ip: unknown) => {
  if (typeof ip !== 'string' || isIP(ip) !== 4 || !controller.snapshot().nodes.some(node => node.ip === ip)) throw new Error('Invalid or unknown node IP address')
  return shell.openExternal(`http://${ip}/`)
})
ipcMain.handle('rdm:connect', (_, mode: 'simulator' | 'network', id: string) => {
  if ((mode !== 'simulator' && mode !== 'network') || typeof id !== 'string') throw new Error('Invalid connection settings')
  return controller.connect(mode, id)
})
ipcMain.handle('rdm:discover', (_, force: boolean) => {
  if (typeof force !== 'boolean') throw new Error('Invalid discovery command')
  return controller.discover(force)
})
ipcMain.handle('rdm:poll-now', () => controller.pollNow())
ipcMain.handle('rdm:poll-artnet', event => {
  if (event.sender !== window?.webContents && event.sender !== devicesWindow?.webContents) throw new Error('Invalid Art-Net discovery request')
  return controller.pollArtNet()
})
ipcMain.handle('rdm:open-artnet-devices', event => {
  if (event.sender !== window?.webContents) throw new Error('Invalid Art-Net devices request')
  return openArtNetDevices()
})
ipcMain.handle('rdm:identify', (_, id: string, value: boolean) => {
  if (typeof id !== 'string' || typeof value !== 'boolean') throw new Error('Invalid identify command')
  return controller.setIdentify(id, value)
})
ipcMain.handle('rdm:address', (_, id: string, value: number) => controller.setAddress(id, value))
ipcMain.handle('rdm:personality', (_, id: string, value: number) => controller.setPersonality(id, value))
ipcMain.handle('rdm:label', (_, id: string, value: string) => {
  if (typeof id !== 'string' || typeof value !== 'string') throw new Error('Invalid label')
  return controller.setLabel(id, value)
})
ipcMain.handle('rdm:sensor', (_, id: unknown, number: unknown) => {
  if (typeof id !== 'string' || typeof number !== 'number') throw new Error('Invalid sensor request')
  return controller.readSensor(id, number)
})
ipcMain.handle('rdm:custom-pid', (_, id: unknown, pid: unknown, data: unknown) => {
  if (typeof id !== 'string' || typeof pid !== 'number' || !Array.isArray(data)) throw new Error('Invalid custom PID request')
  return controller.readCustomPid(id, pid, data)
})
ipcMain.handle('databases:state', () => {
  const state = getDatabases().snapshot()
  addViewerMenu()
  return state
})
ipcMain.handle('databases:open-window', event => {
  if (event.sender !== window?.webContents) throw new Error('Invalid database window request')
  return openDatabaseView()
})
ipcMain.handle('databases:web-state', () => getDatabaseWeb().state())
ipcMain.handle('databases:web-start', () => getDatabaseWeb().start())
ipcMain.handle('databases:web-stop', () => getDatabaseWeb().stop())
ipcMain.handle('databases:create', (_, name: unknown) => {
  if (typeof name !== 'string') throw new Error('Invalid database name')
  return getDatabases().create(name)
})
ipcMain.handle('databases:rename', (_, id: unknown, name: unknown) => {
  if (typeof id !== 'string' || typeof name !== 'string') throw new Error('Invalid database rename request')
  return getDatabases().rename(id, name)
})
ipcMain.handle('databases:delete', (_, id: unknown) => {
  if (typeof id !== 'string') throw new Error('Invalid database delete request')
  return getDatabases().delete(id)
})
ipcMain.handle('databases:activate', (_, id: unknown) => {
  if (id !== undefined && id !== null && typeof id !== 'string') throw new Error('Invalid active database')
  return getDatabases().activate(typeof id === 'string' ? id : undefined)
})
ipcMain.handle('databases:enroll', (_, databaseId: unknown, fixtureIds: unknown) => {
  if (typeof databaseId !== 'string' || !Array.isArray(fixtureIds) || fixtureIds.some(id => typeof id !== 'string')) throw new Error('Invalid fixture enrollment')
  const fixtures = controller.snapshot().fixtures.filter(fixture => fixtureIds.includes(fixture.id))
  if (fixtures.length !== fixtureIds.length) throw new Error('One or more fixtures are no longer available')
  return getDatabases().enroll(databaseId, fixtures)
})
ipcMain.handle('databases:remove', (_, databaseId: unknown, uids: unknown) => {
  if (typeof databaseId !== 'string' || !Array.isArray(uids) || uids.some(uid => typeof uid !== 'string')) throw new Error('Invalid fixture removal')
  return getDatabases().remove(databaseId, uids)
})
ipcMain.handle('databases:export', async (_, id: unknown) => {
  if (typeof id !== 'string') throw new Error('Invalid database export request')
  const store = getDatabases()
  const database = store.snapshot().databases.find(item => item.id === id)
  if (!database) throw new Error('Fixture database not found')
  const options = {
    title: 'Export fixture database',
    defaultPath: `${database.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')}.csv`,
    filters: [{ name: 'CSV files', extensions: ['csv'] }]
  }
  const selected = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
  if (selected.canceled || !selected.filePath) return undefined
  await fs.promises.writeFile(selected.filePath, store.exportCsv(id), 'utf8')
  return selected.filePath
})
ipcMain.handle('viewer:open', (event, protocol: unknown) => {
  if (!window || event.sender !== window.webContents || (protocol !== 'sacn' && protocol !== 'artnet')) throw new Error('Invalid viewer request')
  return openViewer(protocol)
})
ipcMain.handle('viewer:catalog-start', event => {
  const session = viewers.get(event.sender.id)
  if (!session) throw new Error('Invalid viewer')
  const state = controller.snapshot()
  const adapter = interfaces().find(item => item.id === state.interfaceId)
  if (state.mode !== 'network' || !state.connected || !adapter) throw new Error('Select a connected network adapter first')
  return session.catalog.start(adapter.id, adapter.address)
})
ipcMain.handle('viewer:catalog-stop', event => {
  const session = viewers.get(event.sender.id)
  if (!session) throw new Error('Invalid viewer')
  session.catalog.stop()
})
ipcMain.handle('viewer:sacn-start', (event, universe: unknown) => {
  if (typeof universe !== 'number') throw new Error('Invalid sACN universe')
  const session = viewers.get(event.sender.id)
  if (!session || !(session.viewer instanceof SacnViewer)) throw new Error('Invalid sACN viewer')
  const state = controller.snapshot()
  const adapter = interfaces().find(item => item.id === state.interfaceId)
  if (state.mode !== 'network' || !state.connected || !adapter) throw new Error('Select a connected network adapter first')
  return session.viewer.start(universe, adapter.id, adapter.address)
})
ipcMain.handle('viewer:sacn-stop', event => {
  const session = viewers.get(event.sender.id)
  if (!session || !(session.viewer instanceof SacnViewer)) throw new Error('Invalid sACN viewer')
  session.viewer.stop()
})
ipcMain.handle('viewer:artnet-start', (event, universe: unknown) => {
  if (typeof universe !== 'number') throw new Error('Invalid Art-Net Port-Address')
  const session = viewers.get(event.sender.id)
  if (!session || !(session.viewer instanceof ArtNetViewer)) throw new Error('Invalid Art-Net viewer')
  const state = controller.snapshot()
  if (state.mode !== 'network' || !state.connected) throw new Error('Select a connected network adapter first')
  session.viewer.start(universe, state.interfaceId)
})
ipcMain.handle('viewer:artnet-stop', event => {
  const session = viewers.get(event.sender.id)
  if (!session || !(session.viewer instanceof ArtNetViewer)) throw new Error('Invalid Art-Net viewer')
  session.viewer.stop()
})
ipcMain.handle('viewer:flicker', (event, enabled: unknown) => {
  const session = viewers.get(event.sender.id)
  if (!session || typeof enabled !== 'boolean') throw new Error('Invalid Flicker Finder request')
  session.viewer.setFlicker(enabled)
})
ipcMain.handle('rdm:clear', () => controller.clearTable())
ipcMain.handle('rdm:simulate-online', (_, id: string, online: boolean) => {
  if (typeof id !== 'string' || typeof online !== 'boolean') throw new Error('Invalid simulator command')
  return controller.simulateOnline(id, online)
})
ipcMain.handle('rdm:simulate-address', (_, id: string, address: number) => {
  if (typeof id !== 'string') throw new Error('Invalid simulator command')
  return controller.simulateAddress(id, address)
})

app.whenReady().then(() => {
  createWindow()
  addViewerMenu()
  app.on('activate', () => { if (!window) createWindow() })
})
app.on('before-quit', () => { void databaseWeb?.stop() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

function getDatabases(): FixtureDatabaseStore {
  if (!databases) {
    databases = new FixtureDatabaseStore(path.join(app.getPath('userData'), 'databases'), state => {
      window?.webContents.send('databases:state', state)
      for (const databaseWindow of databaseWindows) {
        if (!databaseWindow.isDestroyed()) databaseWindow.webContents.send('databases:state', state)
      }
      addViewerMenu()
    })
    databases.observe(controller.snapshot().fixtures)
  }
  return databases
}

function getDatabaseWeb(): DatabaseWebServer {
  databaseWeb ??= new DatabaseWebServer(() => getDatabases().snapshot())
  return databaseWeb
}
