import {
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { CatalogPage } from './pages/CatalogPage'
import { RecordPage } from './pages/RecordPage'
import { RecordingPage } from './pages/RecordingPage'
import { NotFoundPage, RootLayout } from './pages/RootLayout'

// Cada ruta tiene su propia constante: si se definen dentro de `addChildren`,
// TypeScript pierde el tipo de las rutas y de sus parámetros.
const rootRoute = createRootRoute({ component: RootLayout, notFoundComponent: NotFoundPage })

const recordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: RecordPage,
})

const catalogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/catalogo',
  component: CatalogPage,
})

const recordingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/catalogo/$id',
  component: RecordingRoute,
})

function RecordingRoute(): ReactNode {
  const { id } = recordingRoute.useParams()
  return <RecordingPage id={id} />
}

const routeTree = rootRoute.addChildren([recordRoute, catalogRoute, recordingRoute])

export const createAppRouter = (history?: RouterHistory) =>
  createRouter({ routeTree, ...(history && { history }) })

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
