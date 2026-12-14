import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert, Button, Container } from 'react-bootstrap'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Catch les erreurs de rendu non gérées : sans lui, React démonte toute
 * l'arborescence et l'utilisateur ne voit plus que le fond de page.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Erreur React non gérée :', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error) {
      // Filet de sécurité DERNIÈRE recours : ce composant enveloppe le
      // TranslationProvider (main.tsx), il ne peut donc pas utiliser les hooks
      // de traduction — les libellés restent en langue source (anglais).
      return (
        <Container className="mt-5">
          <Alert variant="danger">
            <Alert.Heading>Oops, something went wrong</Alert.Heading>
            <p className="mb-3">{this.state.error.message}</p>
            <Button variant="outline-light" onClick={() => window.location.reload()}>
              Reload the page
            </Button>
          </Alert>
        </Container>
      )
    }
    return this.props.children
  }
}