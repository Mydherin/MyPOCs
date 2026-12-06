import type { Catalog, Limits, NewRecording, Recording, RecordingDetail } from './types'

const CORE_URL = (
  (import.meta.env.VITE_CORE_URL as string | undefined) ?? 'http://127.0.0.1:4100'
).replace(/\/+$/, '')

const READ_TIMEOUT_MS = 15_000
const SAVE_TIMEOUT_MS = 120_000

export class ApiError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

async function request<T>(path: string, timeoutMs: number, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${CORE_URL}/api/v1${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.ok) return (await response.json()) as T
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('TIMEOUT', 'El core tarda demasiado en responder.')
    }
    throw new ApiError(
      'UNREACHABLE',
      `No se puede conectar con el core en ${CORE_URL}. Comprueba que está arrancado.`,
    )
  }
  const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string }
  throw new ApiError(
    body.code ?? 'HTTP_ERROR',
    body.message ?? `El core ha respondido con un error ${response.status}.`,
  )
}

export function getLimits(): Promise<Limits> {
  return request<{ limits: Limits }>('/config', READ_TIMEOUT_MS).then(({ limits }) => limits)
}

export function getCatalog(): Promise<Catalog> {
  return request('/recordings', READ_TIMEOUT_MS)
}

export function getRecording(id: string): Promise<RecordingDetail> {
  return request(`/recordings/${encodeURIComponent(id)}`, READ_TIMEOUT_MS)
}

export function audioUrl(id: string): string {
  return `${CORE_URL}/api/v1/recordings/${encodeURIComponent(id)}/audio`
}

/**
 * Guarda el audio y el texto en una sola petición. El texto va dentro del JSON porque
 * un campo de formulario cambiaría sus saltos de línea a CRLF.
 */
export function saveRecording(metadata: NewRecording, audio: Blob): Promise<Recording> {
  const body = new FormData()
  body.append('metadata', JSON.stringify(metadata))
  body.append('audio', audio, 'audio.wav')
  return request('/recordings', SAVE_TIMEOUT_MS, { method: 'POST', body })
}
