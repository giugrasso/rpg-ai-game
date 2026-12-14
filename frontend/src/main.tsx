import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import './App.css'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { TranslationProvider } from './i18n/TranslationContext'

const root = document.getElementById('root')

if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <TranslationProvider>
          <App />
        </TranslationProvider>
      </ErrorBoundary>
    </StrictMode>
  )
}
