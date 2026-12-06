export interface NetworkInterface {
  id: string
  name: string
  address: string
  broadcast: string
}

export interface Port {
  index: number
  localIndex: number
  bindIndex: number
  net: number
  address: number
  direction?: 'output' | 'input' | 'off' | 'unknown'
  protocol?: 'artnet' | 'sacn' | 'unknown'
  activity?: 'disabled' | 'active' | 'idle'
  sacnUniverse?: number
  artnetUniverse?: number
}

export interface LuminexPort {
  index: number
  direction: 'output' | 'input' | 'off' | 'unknown'
  protocol: 'artnet' | 'sacn' | 'unknown'
  universe?: number
  rdmUniverse?: number
  rdm: boolean
  uids?: string[]
}

export interface NodeInfo {
  ip: string
  shortName: string
  longName: string
  manufacturerCode: number
  oemCode?: number
  style?: number
  mac?: string
  bindIndex: number
  ports: Port[]
  lastSeen: number
  isOnline: boolean
  luminexError?: string
}

export interface Personality {
  number: number
  name: string
  footprint: number
}

export interface SensorReading {
  number: number
  name: string
  unit: number
  prefix: number
  value: number
}

export interface CustomPidReading {
  pid: number
  data: number[]
}

export type FlickerState = 'unchanged' | 'higher' | 'lower' | 'returned'

export interface SacnSource {
  cid: string
  name: string
  ip: string
  priority: number
  winner: boolean
  preview: boolean
  synchronized: boolean
}

export interface UniverseSource {
  id?: string
  name: string
  ip: string
  origin: 'observed' | 'advertised' | 'configured'
  priority?: number
  winner?: boolean
}

export interface UniverseEntry {
  universe: number
  sources: UniverseSource[]
}
export interface UniverseCatalogState {
  entries: UniverseEntry[]
  error?: string
}

export interface ViewerState {
  protocol: 'sacn' | 'artnet'
  universe: number
  status: 'waiting' | 'live' | 'stale' | 'error'
  values: number[]
  sources: string[]
  sacnSources?: SacnSource[]
  flicker?: FlickerState[]
  priority?: number
  error?: string
}

export interface Fixture {
  id: string
  uid: string
  nodeIp: string
  nodeName: string
  port: Port
  manufacturer: string
  model: string
  label: string
  address: number
  footprint: number
  personality: number
  personalities: Personality[]
  modesComplete?: boolean
  sensorCount: number
  sensorCountKnown?: boolean
  identify: boolean
  identifyUncertain?: boolean
  lastSeen: number
  isOnline: boolean
  patchStatus: 'initial' | 'local' | 'external'
  deviceHours?: number
  lampHours?: number
  deviceHoursSupported?: boolean
  lampHoursSupported?: boolean
  simulatedOnline?: boolean
  error?: string
  reachabilityError?: string
  rdmAvailable?: boolean
}

export interface FixtureLogEntry {
  timestamp: number
  message: string
  type: 'added' | 'online' | 'offline' | 'hours' | 'label' | 'removed'
}

export interface TrackedFixture {
  uid: string
  label: string
  manufacturer: string
  model: string
  deviceHours?: number
  lampHours?: number
  deviceHoursSupported?: boolean
  lampHoursSupported?: boolean
  trackedOnlineMinutes: number
  firstSeen: number
  lastSeen: number
  online: boolean
  historyLog: FixtureLogEntry[]
}

export interface FixtureDatabase {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  fixtures: TrackedFixture[]
}

export interface FixtureDatabaseState {
  activeId?: string
  databases: FixtureDatabase[]
}

export interface DatabaseWebState {
  running: boolean
  urls: string[]
}

export interface Snapshot {
  mode: 'simulator' | 'network'
  connected: boolean
  interfaceId: string
  nodes: NodeInfo[]
  fixtures: Fixture[]
  luminex?: Record<string, { ports: LuminexPort[]; errors: string[] }>
  pollError?: string
  polling?: boolean
}

export interface Bridge {
  interfaces(): Promise<NetworkInterface[]>
  snapshot(): Promise<Snapshot>
  openNodeWeb(ip: string): Promise<void>
  connect(mode: 'simulator' | 'network', interfaceId: string): Promise<void>
  discover(force: boolean): Promise<void>
  pollNow(): Promise<void>
  pollArtNet(): Promise<void>
  openArtNetDevices(): Promise<void>
  setIdentify(id: string, value: boolean): Promise<void>
  setAddress(id: string, address: number): Promise<void>
  setPersonality(id: string, personality: number): Promise<void>
  setLabel(id: string, label: string): Promise<void>
  readSensor(id: string, number: number): Promise<SensorReading>
  readCustomPid(id: string, pid: number, data: number[]): Promise<CustomPidReading>
  databaseState(): Promise<FixtureDatabaseState>
  createDatabase(name: string): Promise<FixtureDatabaseState>
  renameDatabase(id: string, name: string): Promise<FixtureDatabaseState>
  deleteDatabase(id: string): Promise<FixtureDatabaseState>
  activateDatabase(id: string | undefined): Promise<FixtureDatabaseState>
  enrollFixtures(databaseId: string, ids: string[]): Promise<FixtureDatabaseState>
  removeFixtures(databaseId: string, uids: string[]): Promise<FixtureDatabaseState>
  exportDatabase(id: string): Promise<string | undefined>
  openDatabaseView(): Promise<void>
  databaseWebState(): Promise<DatabaseWebState>
  startDatabaseWeb(): Promise<DatabaseWebState>
  stopDatabaseWeb(): Promise<DatabaseWebState>
  onDatabaseState(callback: (state: FixtureDatabaseState) => void): () => void
  onOpenDatabaseWeb(callback: () => void): () => void
  onOpenDatabaseCreate(callback: () => void): () => void
  startSacnViewer(universe: number): Promise<void>
  stopSacnViewer(): Promise<void>
  startArtNetViewer(universe: number): Promise<void>
  stopArtNetViewer(): Promise<void>
  onViewer(callback: (state: ViewerState) => void): () => void
  startUniverseCatalog(): Promise<void>
  stopUniverseCatalog(): Promise<void>
  onUniverseCatalog(callback: (state: UniverseCatalogState) => void): () => void
  onOpenNodes(callback: () => void): () => void
  openViewer(protocol: 'sacn' | 'artnet'): Promise<void>
  setFlicker(enabled: boolean): Promise<void>
  clearTable(): Promise<void>
  simulateOnline(id: string, online: boolean): Promise<void>
  simulateAddress(id: string, address: number): Promise<void>
  onSnapshot(callback: (snapshot: Snapshot) => void): () => void
}

declare global {
  interface Window { rdm: Bridge }
}
