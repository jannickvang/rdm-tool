import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import ViewerPage from './ViewerPage'
import './style.css'

const viewer = new URLSearchParams(window.location.hash.slice(1)).get('viewer')
createRoot(document.getElementById('root')!).render(viewer === 'sacn' || viewer === 'artnet' ? <ViewerPage protocol={viewer} /> : <App />)
