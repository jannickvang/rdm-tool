import http from 'node:http'
import os from 'node:os'
import type { DatabaseWebState, FixtureDatabaseState } from '../src/types'

const PORT = 8799

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RDM Tool — Fixture Logs & Hours</title>
<style>
:root{font-family:Inter,system-ui,sans-serif;color:#e8ebf1;background:#0a0d12;color-scheme:dark}*{box-sizing:border-box}body{margin:0}main{max-width:1500px;margin:auto;padding:28px}.top{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:22px}.eyebrow{color:#a4b2f6;font:600 10px ui-monospace,monospace;letter-spacing:1px}.top h1{margin:7px 0 4px;font-size:30px}.muted{color:#8994a4;font-size:12px}.controls{display:flex;gap:12px;align-items:center;margin-bottom:16px}select,input{background:#141922;color:#e8ebf1;border:1px solid #3a4250;border-radius:6px;padding:10px;font:inherit}input{min-width:320px}table{width:100%;border-collapse:collapse;background:#10141a;border:1px solid #303642}th{background:#191e26;color:#8994a4;text-align:left;font:600 10px ui-monospace,monospace;padding:12px 10px}td{border-top:1px solid #252b35;padding:12px 10px;font-size:12px;white-space:nowrap}tbody tr{cursor:pointer}tbody tr:hover{background:#171d26}.dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#d97777;margin-right:7px}.dot.on{background:#74d7ad;box-shadow:0 0 8px #74d7ad60}.mono{font-family:ui-monospace,monospace;color:#abb5c5}.timeline td{white-space:normal;background:#0c1016}.event{display:grid;grid-template-columns:160px 1fr;gap:12px;padding:7px 0;color:#b9c1ce}.event time{font:10px ui-monospace,monospace;color:#7f8a9b}.empty{padding:50px;text-align:center;border:1px solid #303642;color:#8994a4}.error{padding:12px;border:1px solid #754147;background:#3b2528;color:#ffb6b8;border-radius:6px;margin-bottom:15px}
@media(max-width:900px){main{padding:16px}.controls,.top{align-items:stretch;flex-direction:column}.controls input{min-width:0;width:100%}.table{overflow:auto}}
</style></head><body><main><header class="top"><div><div class="eyebrow">RDM TOOL · READ-ONLY NETWORK VIEW</div><h1>Fixture Logs & Hours</h1><div class="muted" id="updated">Connecting…</div></div><div class="muted">Auto-refreshes every 5 seconds</div></header><div class="error" id="error" hidden></div><div class="controls"><select id="database" aria-label="Database"></select><input id="search" placeholder="Search label, UID, manufacturer or model…" aria-label="Search fixtures"></div><div class="table"><table><thead><tr><th>ONLINE STATUS</th><th>LABEL</th><th>RDM UID</th><th>MANUFACTURER / MODEL</th><th>LAMP BURN HOURS</th><th>DEVICE HOURS</th><th>LAST SEEN</th></tr></thead><tbody id="rows"></tbody></table></div></main>
<script>
const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));let state={databases:[]},expanded;
function render(){const select=$('database'),value=select.value||state.activeId||'';select.innerHTML='<option value="">No active database</option>'+state.databases.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.name)+'</option>').join('');select.value=state.databases.some(d=>d.id===value)?value:(state.activeId||'');const db=state.databases.find(d=>d.id===select.value),q=$('search').value.toLowerCase();const fixtures=(db?.fixtures||[]).filter(f=>[f.label,f.uid,f.manufacturer,f.model].some(v=>String(v||'').toLowerCase().includes(q)));$('rows').innerHTML=fixtures.length?fixtures.map(f=>'<tr data-uid="'+esc(f.uid)+'"><td><span class="dot '+(f.online?'on':'')+'"></span>'+(f.online?'Online':'Offline / stored')+'</td><td>'+esc(f.label||'No label')+'</td><td class="mono">'+esc(f.uid)+'</td><td>'+esc(f.manufacturer||'Unknown')+'<div class="muted">'+esc(f.model||'Unknown model')+'</div></td><td>'+(f.lampHours==null?(f.lampHoursSupported===false?'Unsupported':'Not read yet'):Number(f.lampHours).toLocaleString()+' h')+'</td><td>'+(f.deviceHours==null?(f.deviceHoursSupported===false?Math.round(f.trackedOnlineMinutes)+' min tracked':'Not read yet'):Number(f.deviceHours).toLocaleString()+' h')+'</td><td>'+ (f.lastSeen?esc(new Date(f.lastSeen).toLocaleString()):'Never')+'</td></tr>'+(expanded===f.uid?'<tr class="timeline"><td colspan="7">'+[...f.historyLog].sort((a,b)=>a.timestamp-b.timestamp).map(e=>'<div class="event"><time>'+esc(new Date(e.timestamp).toLocaleString())+'</time><span>'+esc(e.message)+'</span></div>').join('')+'</td></tr>':'' )).join(''):'<tr><td colspan="7" class="empty">'+(db?'No fixtures found':'Create a database in RDM Tool first')+'</td></tr>';document.querySelectorAll('[data-uid]').forEach(row=>row.onclick=()=>{expanded=expanded===row.dataset.uid?undefined:row.dataset.uid;render()})}
async function load(){try{const response=await fetch('/api/databases',{cache:'no-store'});if(!response.ok)throw new Error('HTTP '+response.status);state=await response.json();$('updated').textContent='Last updated '+new Date().toLocaleString();$('error').hidden=true;render()}catch(error){$('error').textContent='Could not connect to RDM Tool: '+error.message;$('error').hidden=false}}$('database').onchange=render;$('search').oninput=render;load();setInterval(load,5000)
</script></body></html>`

export class DatabaseWebServer {
  private server?: http.Server
  private port = PORT

  constructor(private readState: () => FixtureDatabaseState) {}

  async start(): Promise<DatabaseWebState> {
    if (this.server) return this.state()
    for (let attempt = 0; attempt < 10; attempt++) {
      const port = PORT + attempt
      try {
        const server = http.createServer((request, response) => this.handle(request, response))
        await new Promise<void>((resolve, reject) => {
          const onError = (error: NodeJS.ErrnoException) => { server.off('listening', onListening); reject(error) }
          const onListening = () => { server.off('error', onError); resolve() }
          server.once('error', onError)
          server.once('listening', onListening)
          server.listen(port, '0.0.0.0')
        })
        this.server = server
        this.port = port
        return this.state()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      }
    }
    throw new Error(`Could not find an available web port from ${PORT} to ${PORT + 9}`)
  }

  async stop(): Promise<DatabaseWebState> {
    const server = this.server
    this.server = undefined
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    return this.state()
  }

  state(): DatabaseWebState {
    if (!this.server) return { running: false, urls: [] }
    const urls = Object.values(os.networkInterfaces()).flatMap(entries => entries ?? [])
      .filter(entry => entry.family === 'IPv4' && !entry.internal)
      .map(entry => `http://${entry.address}:${this.port}/`)
    return { running: true, urls }
  }

  private handle(request: http.IncomingMessage, response: http.ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (request.method === 'GET' && url.pathname === '/api/databases') {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify(this.readState()))
      return
    }
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      response.end(page)
      return
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Not found')
  }
}
