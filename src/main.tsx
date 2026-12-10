import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import Root from './Root'
import { trackAppHeight } from './viewport'
import './styles.css'

registerSW({ immediate: true })
trackAppHeight()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
