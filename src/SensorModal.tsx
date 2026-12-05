import { useEffect, useState } from 'react'
import type { Fixture, SensorReading } from './types'

const units = ['unitless', '°C', 'V DC', 'V AC peak', 'V AC RMS', 'A DC', 'A AC peak', 'A AC RMS', 'Hz', 'Ω', 'W', 'kg', 'm', 'm²', 'm³', 'kg/m³', 'm/s', 'm/s²', 'N', 'J', 'Pa', 's', '°', 'sr', 'cd', 'lm', 'lx', 'IRE', 'byte', 'dB', 'dBV', 'dBW', 'dBm', '%', 'mol/m³', 'RPM', 'byte/s']
const exponents: Record<number, number> = { 0: 0, 1: -1, 2: -2, 3: -3, 4: -6, 5: -9, 6: -12, 7: -15, 8: -18, 9: -21, 10: -24, 17: 1, 18: 2, 19: 3, 20: 6, 21: 9, 22: 12, 23: 15, 24: 18, 25: 21, 26: 24 }

function displayReading(reading: SensorReading): string {
  const exponent = exponents[reading.prefix]
  const unit = units[reading.unit] ?? `unknown unit 0x${reading.unit.toString(16)}`
  return exponent === undefined
    ? `${reading.value} (unknown prefix 0x${reading.prefix.toString(16)}, ${unit})`
    : `${reading.value}${exponent ? ` × 10^${exponent}` : ''} ${unit}`
}

type Result = { number: number; reading?: SensorReading; error?: string }

export default function SensorModal({ fixture, connected, close }: { fixture: Fixture; connected: boolean; close: () => void }) {
  const [results, setResults] = useState<Result[]>([])
  const [loading, setLoading] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let active = true
    setResults([])
    if (!connected || !fixture.isOnline || !fixture.sensorCountKnown || !fixture.sensorCount) { setLoading(false); return }
    setLoading(true)
    void (async () => {
      for (let number = 0; number < fixture.sensorCount && active; number++) {
        try {
          const reading = await window.rdm.readSensor(fixture.id, number)
          if (active) setResults(current => [...current, { number, reading }])
        } catch (error) {
          if (active) setResults(current => [...current, { number, error: error instanceof Error ? error.message : String(error) }])
        }
      }
      if (active) setLoading(false)
    })()
    return () => { active = false }
  }, [fixture.id, fixture.sensorCount, fixture.sensorCountKnown, fixture.isOnline, connected, refresh])
  return <div className="overlay" onClick={event => { if (event.target === event.currentTarget) close() }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="sensor-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <div className="modal-top"><div><div className="eyebrow">RDM</div><h2 id="sensor-title">Fixture sensors</h2><p>{fixture.label || fixture.uid} · {fixture.manufacturer} {fixture.model}</p></div><button className="icon-button" aria-label="Close sensors" autoFocus onClick={close}>×</button></div>
      {!connected || !fixture.isOnline ? <p className="muted">Sensor readings are unavailable while the fixture or connection is offline.</p> : !fixture.sensorCountKnown ? <p className="muted">Sensor support is unknown because fixture details have not been read.</p> : !fixture.sensorCount ? <p className="muted">This fixture does not advertise any sensors.</p> : <>
        <div className="table-scroll nodes-table"><table><thead><tr><th>SENSOR</th><th>VALUE</th><th>STATUS</th></tr></thead><tbody>
          {results.map(result => <tr key={result.number}><td>{result.reading?.name || `Sensor ${result.number}`}</td><td>{result.reading ? displayReading(result.reading) : 'Unavailable'}</td><td>{result.error || 'OK'}</td></tr>)}
        </tbody></table></div>
        {loading && <p className="muted" role="status">Reading sensors… {results.length}/{fixture.sensorCount}</p>}
        <div className="label-modal-actions"><button className="button secondary" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div>
      </>}
    </section>
  </div>
}
