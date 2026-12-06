import { afterEach, expect, it } from 'vitest'
import { DatabaseWebServer } from '../electron/database-web-server'

let server: DatabaseWebServer | undefined
afterEach(async () => { await server?.stop(); server = undefined })

it('serves a read-only database webpage and JSON API on the LAN', async () => {
  const data = {
    activeId: 'db-1',
    databases: [{ id: 'db-1', name: 'Main Venue', createdAt: 1, updatedAt: 2, fixtures: [] }]
  }
  server = new DatabaseWebServer(() => data)
  const state = await server.start()
  expect(state.running).toBe(true)
  const port = Number(state.urls[0].match(/:(\d+)\//)?.[1])
  const response = await fetch(`http://127.0.0.1:${port}/api/databases`)
  expect(response.status).toBe(200)
  await expect(response.json()).resolves.toEqual(data)
  const page = await fetch(`http://127.0.0.1:${port}/`)
  expect(page.headers.get('content-type')).toContain('text/html')
  expect(await page.text()).toContain('READ-ONLY NETWORK VIEW')
  const missing = await fetch(`http://127.0.0.1:${port}/api/fixtures`)
  expect(missing.status).toBe(404)
})
