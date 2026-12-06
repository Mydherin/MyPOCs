import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { catalogQuery } from '../api/queries'
import type { Catalog } from '../api/types'
import { Button, Loading, Notice } from '../components/ui'
import { formatDate, formatDuration } from '../lib/format'

export function CatalogPage() {
  const catalog = useQuery(catalogQuery)
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Catálogo</h1>
        <Button onClick={() => void catalog.refetch()} disabled={catalog.isFetching}>
          {catalog.isFetching ? 'Actualizando…' : 'Actualizar'}
        </Button>
      </div>
      <div className="space-y-4">
        {catalog.isError && (
          <Notice tone="danger" title="No se ha podido cargar el catálogo">
            {catalog.error.message}
          </Notice>
        )}
        {catalog.isPending && <Loading>Cargando el catálogo…</Loading>}
        {catalog.data && <CatalogContent catalog={catalog.data} />}
      </div>
    </>
  )
}

function CatalogContent({ catalog: { items, invalid } }: { catalog: Catalog }) {
  return (
    <>
      {invalid.length > 0 && (
        <Notice tone="warning" title="Hay pruebas dañadas que no se incluyen en el catálogo">
          <ul className="space-y-1">
            {invalid.map(({ name, reason }) => (
              <li key={name}>
                <span className="font-mono">{name}</span>: {reason}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {items.length === 0 ? (
        <div className="card px-5 py-12 text-center">
          <p className="text-lg font-semibold">Todavía no hay pruebas</p>
          <p className="mt-1 mb-5 text-muted">Las que guardes aparecerán aquí.</p>
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 py-2 font-semibold text-accent-ink"
          >
            Grabar la primera
          </Link>
        </div>
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {items.map((item) => {
            const warnings = item.capture.incidents.length > 0 || item.capture.stopReason !== 'user'
            return (
              <li key={item.id}>
                <Link
                  to="/catalogo/$id"
                  params={{ id: item.id }}
                  className="grid gap-x-5 gap-y-1 px-5 py-4 -outline-offset-4 hover:bg-sunken sm:grid-cols-[4rem_1fr]"
                >
                  <span className="font-mono text-lg font-semibold tabular-nums">
                    {formatDuration(item.audio.durationSeconds)}
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 wrap-anywhere" translate="no">
                      {item.transcriptPreview}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
                      <span>{formatDate(item.createdAt)}</span>
                      {item.context.project && (
                        <span className="wrap-anywhere">{item.context.project}</span>
                      )}
                      {item.context.gitBranch && (
                        <span className="font-mono wrap-anywhere">{item.context.gitBranch}</span>
                      )}
                      {warnings && <span className="font-medium text-warn">Con avisos</span>}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
