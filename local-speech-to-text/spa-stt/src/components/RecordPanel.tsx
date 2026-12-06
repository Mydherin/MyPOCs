import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { limitsQuery } from '../api/queries'
import { formatDuration } from '../lib/format'
import { useRecorderStore, type Phase } from '../state/recorder-store'
import { IncidentList } from './IncidentList'
import { LevelMeter } from './LevelMeter'
import { Button, Notice } from './ui'

const STATUS: Record<Exclude<Phase, 'review'>, string> = {
  idle: 'Listo para grabar',
  starting: 'Esperando el micrófono. Si el navegador te pide permiso, acéptalo.',
  recording: 'Grabando. Ya puedes dictar a Claude en la otra ventana.',
  stopping: 'Terminando la grabación…',
}

const WARNING_SECONDS = 60

export function RecordPanel({ phase }: { phase: Exclude<Phase, 'review'> }) {
  const limits = useQuery(limitsQuery)
  const error = useRecorderStore((state) => state.error)
  const seconds = useRecorderStore((state) => state.seconds)
  const maxSeconds = useRecorderStore((state) => state.maxSeconds)
  const levels = useRecorderStore((state) => state.levels)
  const incidents = useRecorderStore((state) => state.incidents)
  const lastSavedId = useRecorderStore((state) => state.lastSavedId)
  const start = useRecorderStore((state) => state.start)
  const stop = useRecorderStore((state) => state.stop)

  const isRecording = phase === 'recording' || phase === 'stopping'
  const limit = isRecording ? maxSeconds : limits.data?.maxDurationSeconds
  const nearLimit = isRecording && maxSeconds > 0 && maxSeconds - seconds <= WARNING_SECONDS

  return (
    <div className="space-y-4">
      {lastSavedId && (
        <Notice
          tone="success"
          title="Prueba guardada"
          action={
            <Link
              to="/catalogo/$id"
              params={{ id: lastSavedId }}
              className="font-semibold text-accent underline underline-offset-4"
            >
              Ver la prueba
            </Link>
          }
        >
          Ya puedes hacer otra grabación.
        </Notice>
      )}
      {error && (
        <Notice tone="danger" title="No se ha podido grabar">
          {error}
        </Notice>
      )}
      {limits.isError && (
        <Notice
          tone="danger"
          title="El core no está disponible"
          action={
            <Button onClick={() => void limits.refetch()} disabled={limits.isFetching}>
              Reintentar
            </Button>
          }
        >
          {limits.error.message} Hasta entonces no se puede empezar a grabar.
        </Notice>
      )}

      <section aria-label="Grabadora" className="card p-5 sm:p-8">
        <p role="status" className="flex items-center gap-2.5 font-medium">
          <span
            aria-hidden="true"
            className={`size-2.5 shrink-0 rounded-full ${
              isRecording ? 'bg-rec motion-safe:animate-pulse' : 'bg-line'
            }`}
          />
          {phase === 'idle' && !limits.data
            ? limits.isFetching
              ? 'Conectando con el core…'
              : 'Sin conexión con el core'
            : STATUS[phase]}
        </p>

        <div className="my-6 grid items-center gap-6 sm:my-8 sm:grid-cols-[auto_1fr] sm:gap-10">
          <div>
            <p role="timer" className="font-mono text-6xl font-semibold tabular-nums sm:text-7xl">
              {formatDuration(seconds)}
            </p>
            {limit !== undefined && (
              <p className="mt-1 text-sm text-muted">Máximo: {formatDuration(limit)}</p>
            )}
          </div>
          <LevelMeter levels={levels} active={isRecording} />
        </div>

        {isRecording ? (
          <Button
            variant="record"
            className="w-full sm:w-auto"
            onClick={stop}
            disabled={phase === 'stopping'}
          >
            <span aria-hidden="true" className="size-3 rounded-xs bg-current" />
            Detener grabación
          </Button>
        ) : (
          <Button
            variant="record"
            className="w-full sm:w-auto"
            onClick={() => limits.data && void start(limits.data)}
            disabled={phase === 'starting' || !limits.data}
          >
            <span aria-hidden="true" className="size-3 rounded-full bg-current" />
            Empezar a grabar
          </Button>
        )}
      </section>

      {nearLimit && (
        <Notice tone="warning" title="Queda menos de un minuto">
          La grabación se detendrá sola al llegar al límite. El audio se conservará.
        </Notice>
      )}
      {isRecording && <IncidentList incidents={incidents} />}

      {phase === 'idle' && (
        <section aria-labelledby="steps" className="px-1 pt-4">
          <h2 id="steps" className="font-semibold">
            Cómo grabar una prueba
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted marker:font-semibold marker:text-accent">
            <li>Empieza a grabar y espera a que el estado cambie a «Grabando».</li>
            <li>Cambia de ventana y dicta a Claude sin cerrar esta página.</li>
            <li>Copia la transcripción tal como aparece, sin corregirla.</li>
            <li>Vuelve aquí, detén la grabación, pega el texto y guarda la prueba.</li>
          </ol>
          <p className="mt-4 text-sm text-muted">
            Esta aplicación guarda los datos solo en tu equipo, pero Claude envía a Anthropic el
            audio que le dictas. No dictes información sensible.
          </p>
        </section>
      )}
    </div>
  )
}
