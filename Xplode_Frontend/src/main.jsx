import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { BrowserRouter } from 'react-router-dom'
import { SearchProvider } from './lib/SearchContext.jsx'
import SmoothScroll from './components/SmoothScroll.jsx'
import { applyTheme, readTheme, watchTheme } from './utils/theme.js'
import { applyPreferences, readPreferences } from './utils/preferences.js'
import './light-theme.generated.css'
import './light-theme.css'

applyTheme(readTheme())
applyPreferences(readPreferences())
watchTheme(() => {})

document.addEventListener('dragstart', (event) => {
  if (event.target instanceof Element && event.target.closest('img, svg image')) {
    event.preventDefault()
  }
})

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <SearchProvider>
      <App />
      <SmoothScroll />
    </SearchProvider>
  </BrowserRouter>
)
