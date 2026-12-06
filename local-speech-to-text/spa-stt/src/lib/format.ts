import type { AppliedSettings, Incident, IncidentType, StopReason } from '../api/types'

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
export const formatDate = (iso: string): string => dateFormat.format(new Date(iso))

const sizeFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 })
export const formatMegabytes = (bytes: number): string => `${sizeFormat.format(bytes / 1e6)} MB`

const rateFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })
export function formatAudio({ sampleRate, channels }: { sampleRate: number; channels: number }) {
  return `${rateFormat.format(sampleRate / 1000)} kHz · ${channels === 1 ? 'mono' : 'estéreo'} · float de 32 bits`
}

const INCIDENTS: Record<IncidentType, string> = {
  'processing-active': 'El navegador no ha desactivado uno de los filtros de audio.',
  resampled: 'El navegador ha cambiado la frecuencia de muestreo del micrófono.',
  downmixed: 'El navegador ha mezclado varios canales del micrófono.',
  muted: 'El sistema ha silenciado el micrófono.',
  unmuted: 'El micrófono vuelve a tener señal.',
  silence: 'El micrófono lleva 5 segundos sin enviar señal. Comprueba si está silenciado.',
  dropout:
    'La señal se ha cortado de golpe durante unos milisegundos. Escucha ese momento de la grabación.',
  stalled: 'Ha dejado de llegar audio del micrófono.',
  'missing-frames': 'Falta parte del audio.',
  'clock-gap':
    'La duración del audio no coincide con el tiempo transcurrido: puede faltar una parte.',
  'flush-timeout': 'El navegador no ha confirmado el final: puede faltar el último instante.',
}

export const describeIncident = ({ type }: Incident): string =>
  INCIDENTS[type] ?? 'Se ha producido una incidencia.'

const INTERRUPTIONS: Record<Exclude<StopReason, 'user'>, string> = {
  limit: 'La grabación ha llegado al límite y se ha detenido. Se conserva todo lo grabado hasta ese momento.',
  overflow:
    'La página ha dejado de responder y la grabación se ha detenido para no perder audio. Se conserva lo grabado hasta ese momento.',
  'device-ended':
    'El micrófono se ha desconectado o ha perdido el permiso. Se conserva lo grabado hasta ese momento.',
  'context-interrupted':
    'El sistema o el navegador ha interrumpido la captura. Se conserva lo grabado hasta ese momento.',
  'processor-error':
    'Ha fallado la captura de audio y puede faltar el último instante. Se conserva lo grabado hasta ese momento.',
}

export const describeInterruption = (reason: StopReason): string | null =>
  reason === 'user' ? null : INTERRUPTIONS[reason]

const FILTERS = [
  ['echoCancellation', 'Cancelación de eco'],
  ['noiseSuppression', 'Reducción de ruido'],
  ['autoGainControl', 'Ganancia automática'],
] as const

export function describeFilters(settings: AppliedSettings): { label: string; value: string }[] {
  return FILTERS.map(([key, label]) => {
    const value = settings[key]
    if (value === undefined) return { label, value: 'El navegador no lo indica' }
    if (value === false) return { label, value: 'Desactivada' }
    return { label, value: value === true ? 'Activada' : `Activada (${value})` }
  })
}
