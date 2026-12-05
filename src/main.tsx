import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import ViewerPage from './ViewerPage'
import ArtNetDevicesPage from './ArtNetDevicesPage'
import './style.css'

const params = new URLSearchParams(window.location.hash.slice(1))
const viewer = params.get('viewer')
createRoot(document.getElementById('root')!).render(params.get('view') === 'artnet-devices' ? <ArtNetDevicesPage /> : viewer === 'sacn' || viewer === 'artnet' ? <ViewerPage protocol={viewer} /> : <App />)
