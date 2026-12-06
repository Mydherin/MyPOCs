import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { recordingQuery } from '../api/queries'
import type { RecordingDetail } from '../api/types'
import { AudioPlayer } from '../components/AudioPlayer'
import { IncidentList } from '../components/IncidentList'
import { Button, Facts, Loading, Notice } from '../components/ui'
import {
  describeFilters,
  formatAudio,
  formatDate,
  formatDuration,
  formatMegabytes,
} from '../lib/format'

export function RecordingPage({ id }: { id: string }) {
  const recording = useQuery(recordingQuery(id))
  return (
    <>
      <Link to="/catalogo" className="font-medium text-accent underline underline-offset-4">
        Volver al catálogo
      </Link>
      <h1 className="mt-3 mb-6 text-3xl font-semibold tracking-tight">Prueba guardada</h1>
      {recording.isPending && <Loading>Cargando la prueba…</Loading>}
      {recording.isError && (
        <Notice
          tone="danger"
          title="No se ha podido cargar la prueba"
          action={
            <Button onClick={() => void recording.refetch()} disabled={recording.isFetching}>
              Reintentar
            </Button>
          }
        >
          {recording.error.message}
        </Notice>
      )}
      {recording.data && <Detail recording={recording.data} />}
    </>
  )
}

function Detail({ recording }: { recording: RecordingDetail }) {
  const { audio, capture, context } = recording
  return (
    <div className="space-y-4">
      <IncidentList incidents={capture.incidents} stopReason={capture.stopReason} />
      <section aria-label="Audio" className="card space-y-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-mono text-2xl font-semibold tabular-nums">
            {formatDuration(audio.durationSeconds)}
          </p>
          <p className="text-sm text-muted">{formatDate(recording.createdAt)}</p>
        </div>
        <AudioPlayer key={recording.id} id={recording.id} />
      </section>
      <section aria-labelledby="transcript-title" className="card p-5">
        <h2 id="transcript-title" className="mb-3 font-semibold">
          Transcripción de Claude
        </h2>
        <p translate="no" className="leading-relaxed whitespace-pre-wrap wrap-anywhere">
          {recording.transcriptText}
        </p>
      </section>
      <section aria-labelledby="details-title" className="card p-5">
        <h2 id="details-title" className="mb-3 font-semibold">
          Detalles
        </h2>
        <Facts
          items={[
            { label: 'Proyecto', value: context.project ?? 'Sin indicar' },
            { label: 'Rama de Git', value: context.gitBranch ?? 'Sin indicar' },
            { label: 'Audio', value: `${formatAudio(audio)} · ${formatMegabytes(audio.bytes)}` },
            {
              label: 'Micrófono',
              value: capture.appliedSettings.deviceLabel ?? 'El navegador no lo indica',
            },
            ...describeFilters(capture.appliedSettings),
            {
              label: 'Identificador',
              value: <span className="font-mono text-xs">{recording.id}</span>,
            },
          ]}
        />
      </section>
    </div>
  )
}
