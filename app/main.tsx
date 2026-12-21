import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import './globals.css'
import './workbench.css'
import './references.css'
import Page from './page'

createRoot(document.getElementById('root')!).render(<Page />)
