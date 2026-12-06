import { Link, Outlet, useLocation } from '@tanstack/react-router'
import { useEffect } from 'react'
import { formatDuration } from '../lib/format'
import { useRecorderStore } from '../state/recorder-store'

const APP_TITLE = 'Pruebas de voz'

const linkClass =
  'rounded-lg px-3 py-2 font-medium text-muted hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink'

/** El navegador avisa antes de cerrar o recargar si hay una grabación sin guardar. */
function useUnsavedWarning() {
  const hasUnsavedWork = useRecorderStore(({ phase }) => phase !== 'idle')
  useEffect(() => {
    if (!hasUnsavedWork) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedWork])
}

/** El título de la pestaña muestra el estado aunque el usuario esté en otra ventana. */
function useStatusTitle() {
  const title = useRecorderStore(({ phase, seconds, incidents, draft }) => {
    if (phase === 'recording') {
      return `${incidents.length > 0 ? '⚠ ' : ''}● ${formatDuration(seconds)} · Grabando`
    }
    if (phase !== 'review') return APP_TITLE
    return draft?.audio.capture.stopReason === 'user'
      ? `Sin guardar · ${APP_TITLE}`
      : `⚠ Grabación detenida · ${APP_TITLE}`
  })
  useEffect(() => {
    document.title = title
  }, [title])
}

function SessionBanner() {
  const phase = useRecorderStore((state) => state.phase)
  const seconds = useRecorderStore((state) => Math.floor(state.seconds))
  const isRecordPage = useLocation({ select: ({ pathname }) => pathname === '/' })
  if (isRecordPage || phase === 'idle') return null
  return (
    <div className="bg-rec text-rec-ink">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <p>
          {phase === 'review' ? (
            'Tienes una grabación sin guardar'
          ) : (
            <>
              Grabación en curso ·{' '}
              <span className="font-mono tabular-nums">{formatDuration(seconds)}</span>
            </>
          )}
        </p>
        <Link to="/" className="font-semibold underline underline-offset-4 outline-current!">
          Volver a la grabación
        </Link>
      </div>
    </div>
  )
}

export function RootLayout() {
  useUnsavedWarning()
  useStatusTitle()
  return (
    <>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
      >
        Ir al contenido
      </a>
      <SessionBanner />
      <header className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <p className="flex items-center gap-2.5 font-semibold">
          <img src="/favicon.svg" alt="" className="size-8" />
          {APP_TITLE}
        </p>
        <nav aria-label="Principal" className="flex gap-1">
          <Link to="/" className={linkClass}>
            Grabar
          </Link>
          <Link to="/catalogo" className={linkClass}>
            Catálogo
          </Link>
        </nav>
      </header>
      <main id="contenido" tabIndex={-1} className="mx-auto max-w-3xl px-4 pt-4 pb-16 outline-none sm:px-6">
        <Outlet />
      </main>
    </>
  )
}

export function NotFoundPage() {
  return (
    <>
      <h1 className="mb-3 text-3xl font-semibold tracking-tight">Esta página no existe</h1>
      <Link to="/" className="font-medium text-accent underline underline-offset-4">
        Ir a la grabadora
      </Link>
    </>
  )
}
