import { useEffect, useState } from 'react'
import DatabaseModal from './DatabaseModal'
import type { FixtureDatabaseState, Snapshot } from './types'

const initial: Snapshot = { mode: 'simulator', connected: false, interfaceId: '', nodes: [], fixtures: [] }

export default function DatabasePage() {
  const [snapshot, setSnapshot] = useState(initial)
  const [databases, setDatabases] = useState<FixtureDatabaseState>({ databases: [] })
  useEffect(() => {
    const stopSnapshot = window.rdm.onSnapshot(setSnapshot)
    const stopDatabases = window.rdm.onDatabaseState(setDatabases)
    void window.rdm.snapshot().then(setSnapshot)
    void window.rdm.databaseState().then(setDatabases)
    return () => { stopSnapshot(); stopDatabases() }
  }, [])
  return <DatabaseModal state={databases} fixtures={snapshot.fixtures} fixtureIdsToEnroll={[]} update={setDatabases} close={() => window.close()} standalone />
}
