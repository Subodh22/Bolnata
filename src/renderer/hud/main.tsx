import React from 'react'
import { createRoot } from 'react-dom/client'
import { Hud } from './Hud'
import '../index.css'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <Hud />
    </React.StrictMode>
  )
}
