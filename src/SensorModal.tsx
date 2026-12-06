import { useEffect, useState } from 'react'
import type { CustomPidReading, Fixture, SensorReading } from './types'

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

function parsePid(value: string): number {
  if (!/^0x[0-9a-f]{1,4}$/i.test(value.trim())) throw new Error('Enter a manufacturer PID in hexadecimal, for example 0x8001')
  const pid = Number.parseInt(value.trim(), 16)
  if (pid < 0x8000 || pid > 0xffdf) throw new Error('Manufacturer-specific PIDs must be between 0x8000 and 0xFFDF')
  return pid
}

function parsePidData(value: string): number[] {
  const tokens = value.trim() ? value.trim().split(/[\s,:-]+/) : []
  if (tokens.some(token => !/^(?:0x)?[0-9a-f]+$/i.test(token))) throw new Error('Enter parameter bytes as pairs of hexadecimal digits, for example 00 2A FF')
  const hex = tokens.map(token => token.replace(/^0x/i, '')).join('')
  if (hex.length % 2) throw new Error('Enter parameter bytes as pairs of hexadecimal digits, for example 00 2A FF')
  const data = hex.match(/../g)?.map(byte => Number.parseInt(byte, 16)) ?? []
  if (data.length > 231) throw new Error('RDM GET data cannot exceed 231 bytes')
  return data
}

function hex(data: number[]) {
  return data.map(byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ')
}

function ascii(data: number[]) {
  return data.map(byte => byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.').join('')
}

export default function SensorModal({ fixture, connected, network, close }: { fixture: Fixture; connected: boolean; network: boolean; close: () => void }) {
  const [results, setResults] = useState<Result[]>([])
  const [loading, setLoading] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [customPid, setCustomPid] = useState('0x8000')
  const [customData, setCustomData] = useState('')
  const [customReading, setCustomReading] = useState<CustomPidReading>()
  const [customError, setCustomError] = useState('')
  const [customLoading, setCustomLoading] = useState(false)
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
  const readCustomPid = async () => {
    setCustomError('')
    setCustomReading(undefined)
    try {
      const pid = parsePid(customPid)
      const data = parsePidData(customData)
      setCustomLoading(true)
      setCustomReading(await window.rdm.readCustomPid(fixture.id, pid, data))
    } catch (error) {
      setCustomError(error instanceof Error ? error.message : String(error))
    } finally {
      setCustomLoading(false)
    }
  }
  return <div className="overlay" onClick={event => { if (event.target === event.currentTarget) close() }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="sensor-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <div className="modal-top"><div><div className="eyebrow">RDM</div><h2 id="sensor-title">Fixture sensors</h2><p>{fixture.label || fixture.uid} · {fixture.manufacturer} {fixture.model}</p></div><button className="icon-button" aria-label="Close sensors" autoFocus onClick={close}>×</button></div>
      {!connected || !fixture.isOnline ? <p className="muted">Sensor readings are unavailable while the fixture or connection is offline.</p> : !fixture.sensorCountKnown ? <p className="muted">Sensor support is unknown because fixture details have not been read.</p> : !fixture.sensorCount ? <p className="muted">This fixture does not advertise any standard sensors.</p> : <>
        <div className="table-scroll nodes-table"><table><thead><tr><th>SENSOR</th><th>VALUE</th><th>STATUS</th></tr></thead><tbody>
          {results.map(result => <tr key={result.number}><td>{result.reading?.name || `Sensor ${result.number}`}</td><td>{result.reading ? displayReading(result.reading) : 'Unavailable'}</td><td>{result.error || 'OK'}</td></tr>)}
        </tbody></table></div>
        {loading && <p className="muted" role="status">Reading sensors… {results.length}/{fixture.sensorCount}</p>}
        <div className="label-modal-actions"><button className="button secondary" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div>
      </>}
      {connected && fixture.isOnline && <div className="custom-pid-reader">
        <div className="eyebrow">MANUFACTURER-SPECIFIC SENSOR</div>
        <h3>Read a custom RDM PID</h3>
        <p className="muted">For fixtures that expose custom sensor data through a manufacturer PID. Parameter bytes are sent unchanged in a GET request.</p>
        {!network ? <p className="muted">Custom PID reads are unavailable in simulator mode.</p> : <>
          <div className="custom-pid-fields">
            <label className="field-label">PID<input className="field full mono" aria-label="Manufacturer PID" value={customPid} onChange={event => setCustomPid(event.target.value)} /></label>
            <label className="field-label">GET parameter bytes (hex)<input className="field full mono" aria-label="Custom PID parameter bytes" placeholder="e.g. 00 2A FF" value={customData} onChange={event => setCustomData(event.target.value)} /></label>
          </div>
          {customError && <p className="inline-error" role="alert">{customError}</p>}
          {customReading && <div className="custom-pid-result" role="status"><span>PID 0x{customReading.pid.toString(16).toUpperCase()}</span><strong>{customReading.data.length ? hex(customReading.data) : 'No response data'}</strong>{customReading.data.length > 0 && <small>ASCII: {ascii(customReading.data)}</small>}</div>}
          <div className="label-modal-actions"><button className="button primary" disabled={customLoading} onClick={readCustomPid}>{customLoading ? 'Reading…' : 'Read custom PID'}</button></div>
        </>}
      </div>}
    </section>
  </div>
}
