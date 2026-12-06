import { useState } from 'react'
import { audioUrl } from '../api/client'
import { useRecorderStore } from '../state/recorder-store'
import { Button, Notice } from './ui'

/** Reproduce una prueba guardada, salvo si el sonido podría colarse en una grabación. */
export function AudioPlayer({ id }: { id: string }) {
  const isCapturing = useRecorderStore(({ phase }) =>
    ['starting', 'recording', 'stopping'].includes(phase),
  )
  const [failed, setFailed] = useState(false)

  if (isCapturing) {
    return (
      <p className="text-sm text-muted">
        Podrás escuchar el audio cuando termine la grabación en curso.
      </p>
    )
  }
  if (failed) {
    return (
      <Notice
        tone="danger"
        title="No se ha podido cargar el audio"
        action={<Button onClick={() => setFailed(false)}>Reintentar</Button>}
      >
        Comprueba que el core está arrancado.
      </Notice>
    )
  }
  return (
    <audio
      controls
      preload="metadata"
      // Con CORS, el core puede comprobar el origen de la petición.
      crossOrigin="anonymous"
      src={audioUrl(id)}
      onError={() => setFailed(true)}
      aria-label="Escuchar la prueba"
      className="w-full"
    />
  )
}
