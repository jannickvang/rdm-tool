import { contextBridge, ipcRenderer } from 'electron'
import type { FixtureDatabaseState, Snapshot, UniverseCatalogState, ViewerState } from '../src/types'

contextBridge.exposeInMainWorld('rdm', {
  interfaces: () => ipcRenderer.invoke('rdm:interfaces'),
  snapshot: () => ipcRenderer.invoke('rdm:snapshot'),
  openNodeWeb: (ip: string) => ipcRenderer.invoke('rdm:open-node-web', ip),
  connect: (mode: string, id: string) => ipcRenderer.invoke('rdm:connect', mode, id),
  discover: (force: boolean) => ipcRenderer.invoke('rdm:discover', force),
  pollNow: () => ipcRenderer.invoke('rdm:poll-now'),
  pollArtNet: () => ipcRenderer.invoke('rdm:poll-artnet'),
  openArtNetDevices: () => ipcRenderer.invoke('rdm:open-artnet-devices'),
  setIdentify: (id: string, value: boolean) => ipcRenderer.invoke('rdm:identify', id, value),
  setAddress: (id: string, value: number) => ipcRenderer.invoke('rdm:address', id, value),
  setPersonality: (id: string, value: number) => ipcRenderer.invoke('rdm:personality', id, value),
  setLabel: (id: string, value: string) => ipcRenderer.invoke('rdm:label', id, value),
  readSensor: (id: string, number: number) => ipcRenderer.invoke('rdm:sensor', id, number),
  readCustomPid: (id: string, pid: number, data: number[]) => ipcRenderer.invoke('rdm:custom-pid', id, pid, data),
  databaseState: () => ipcRenderer.invoke('databases:state'),
  createDatabase: (name: string) => ipcRenderer.invoke('databases:create', name),
  renameDatabase: (id: string, name: string) => ipcRenderer.invoke('databases:rename', id, name),
  deleteDatabase: (id: string) => ipcRenderer.invoke('databases:delete', id),
  activateDatabase: (id?: string) => ipcRenderer.invoke('databases:activate', id),
  enrollFixtures: (databaseId: string, ids: string[]) => ipcRenderer.invoke('databases:enroll', databaseId, ids),
  removeFixtures: (databaseId: string, uids: string[]) => ipcRenderer.invoke('databases:remove', databaseId, uids),
  exportDatabase: (id: string) => ipcRenderer.invoke('databases:export', id),
  openDatabaseView: () => ipcRenderer.invoke('databases:open-window'),
  databaseWebState: () => ipcRenderer.invoke('databases:web-state'),
  startDatabaseWeb: () => ipcRenderer.invoke('databases:web-start'),
  stopDatabaseWeb: () => ipcRenderer.invoke('databases:web-stop'),
  onDatabaseState: (callback: (state: FixtureDatabaseState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: FixtureDatabaseState) => callback(state)
    ipcRenderer.on('databases:state', listener)
    return () => ipcRenderer.removeListener('databases:state', listener)
  },
  onOpenDatabaseWeb: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('rdm:open-database-web', listener)
    return () => ipcRenderer.removeListener('rdm:open-database-web', listener)
  },
  onOpenDatabaseCreate: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('rdm:open-database-create', listener)
    return () => ipcRenderer.removeListener('rdm:open-database-create', listener)
  },
  openViewer: (protocol: 'sacn' | 'artnet') => ipcRenderer.invoke('viewer:open', protocol),
  setFlicker: (enabled: boolean) => ipcRenderer.invoke('viewer:flicker', enabled),
  startSacnViewer: (universe: number) => ipcRenderer.invoke('viewer:sacn-start', universe),
  stopSacnViewer: () => ipcRenderer.invoke('viewer:sacn-stop'),
  startArtNetViewer: (universe: number) => ipcRenderer.invoke('viewer:artnet-start', universe),
  stopArtNetViewer: () => ipcRenderer.invoke('viewer:artnet-stop'),
  onViewer: (callback: (state: ViewerState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: ViewerState) => callback(state)
    ipcRenderer.on('viewer:state', listener)
    return () => ipcRenderer.removeListener('viewer:state', listener)
  },
  startUniverseCatalog: () => ipcRenderer.invoke('viewer:catalog-start'),
  stopUniverseCatalog: () => ipcRenderer.invoke('viewer:catalog-stop'),
  onUniverseCatalog: (callback: (state: UniverseCatalogState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: UniverseCatalogState) => callback(state)
    ipcRenderer.on('viewer:catalog', listener)
    return () => ipcRenderer.removeListener('viewer:catalog', listener)
  },
  onOpenNodes: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('rdm:open-nodes', listener)
    ipcRenderer.send('rdm:main-ready')
    return () => ipcRenderer.removeListener('rdm:open-nodes', listener)
  },
  clearTable: () => ipcRenderer.invoke('rdm:clear'),
  simulateOnline: (id: string, online: boolean) => ipcRenderer.invoke('rdm:simulate-online', id, online),
  simulateAddress: (id: string, address: number) => ipcRenderer.invoke('rdm:simulate-address', id, address),
  onSnapshot: (callback: (snapshot: Snapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => callback(snapshot)
    ipcRenderer.on('rdm:snapshot', listener)
    return () => ipcRenderer.removeListener('rdm:snapshot', listener)
  }
})
