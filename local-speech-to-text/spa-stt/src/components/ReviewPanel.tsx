import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useSaveDraft } from '../api/queries'
import { describeFilters, formatAudio, formatDuration, formatMegabytes } from '../lib/format'
import { useRecorderStore, type Draft } from '../state/recorder-store'
import { IncidentList } from './IncidentList'
import { TranscriptField } from './TranscriptField'
import { Button, Facts, Notice } from './ui'

export function ReviewPanel({ draft }: { draft: Draft }) {
  const transcript = useRecorderStore((state) => state.transcript)
  const project = useRecorderStore((state) => state.project)
  const gitBranch = useRecorderStore((state) => state.gitBranch)
  const setTranscript = useRecorderStore((state) => state.setTranscript)
  const setProject = useRecorderStore((state) => state.setProject)
  const setGitBranch = useRecorderStore((state) => state.setGitBranch)
  const discard = useRecorderStore((state) => state.discard)
  const saveAsNew = useRecorderStore((state) => state.saveAsNew)
  const { save, isSaving, error } = useSaveDraft(draft.id)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => heading.current?.focus(), [])

  const { audio } = draft
  const { appliedSettings, incidents, stopReason } = audio.capture
  const isEmpty = transcript.trim() === ''
  const isConflict = error instanceof ApiError && error.code === 'ID_CONFLICT'

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!isSaving && !isEmpty) save()
  }

  return (
    <div className="space-y-4">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
        Revisa y guarda la prueba
      </h2>
      <IncidentList incidents={incidents} stopReason={stopReason} />

      <section aria-label="Audio grabado" className="card space-y-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-mono text-2xl font-semibold tabular-nums">
            {formatDuration(audio.durationSeconds)}
          </p>
          <p className="text-sm text-muted">
            {formatAudio(audio)} · {formatMegabytes(audio.blob.size)}
          </p>
        </div>
        <audio controls src={draft.url} aria-label="Escuchar la grabación" className="w-full" />
        <details>
          <summary className="text-sm font-medium text-accent">Ajustes del micrófono</summary>
          <div className="mt-3">
            <Facts
              items={[
                {
                  label: 'Micrófono',
                  value: appliedSettings.deviceLabel ?? 'El navegador no lo indica',
                },
                ...describeFilters(appliedSettings),
              ]}
            />
          </div>
        </details>
      </section>

      <form onSubmit={handleSubmit} className="card space-y-5 p-5">
        <TranscriptField value={transcript} onChange={setTranscript} disabled={isSaving} />
        <fieldset disabled={isSaving}>
          <legend className="font-semibold">Dónde has dictado</legend>
          <p className="mt-1 mb-3 text-sm text-muted">
            Claude Code usa estos datos como pistas. Si no los conoces, déjalos en blanco.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Proyecto (opcional)
              <input
                className="field mt-1.5"
                value={project}
                onChange={(event) => setProject(event.target.value)}
                maxLength={255}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="block text-sm font-medium">
              Rama de Git (opcional)
              <input
                className="field mt-1.5 font-mono"
                value={gitBranch}
                onChange={(event) => setGitBranch(event.target.value)}
                maxLength={255}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
              />
            </label>
          </div>
        </fieldset>

        {error && (
          <Notice
            tone="danger"
            title="No se ha podido guardar la prueba"
            action={
              isConflict && <Button onClick={saveAsNew}>Convertir en una prueba nueva</Button>
            }
          >
            {error.message}{' '}
            {isConflict
              ? 'Compruébalo en el catálogo. Si quieres guardar también esta versión, conviértela en una prueba nueva y vuelve a guardar.'
              : 'La grabación sigue aquí mientras no cierres ni recargues la página. Puedes volver a intentarlo.'}
          </Notice>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
          <Button
            type="submit"
            variant="primary"
            className="w-full sm:w-auto"
            disabled={isSaving || isEmpty || isConflict}
          >
            {isSaving ? 'Guardando…' : error && !isConflict ? 'Reintentar' : 'Guardar prueba'}
          </Button>
          {confirmingDiscard ? (
            <div role="group" aria-label="Confirmar descarte" className="flex flex-wrap gap-2">
              <Button variant="quiet" onClick={discard} disabled={isSaving}>
                Sí, descartar la grabación
              </Button>
              <Button autoFocus onClick={() => setConfirmingDiscard(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button
              variant="quiet"
              onClick={() => setConfirmingDiscard(true)}
              disabled={isSaving}
            >
              Descartar
            </Button>
          )}
          {isEmpty && <p className="text-sm text-muted">Pega la transcripción para poder guardar.</p>}
        </div>
      </form>
    </div>
  )
}
