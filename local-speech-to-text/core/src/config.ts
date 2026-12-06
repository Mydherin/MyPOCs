import path from 'node:path'

export interface Limits {
  /** Duración máxima de una grabación, en segundos. */
  maxDurationSeconds: number
  /** Tamaño máximo del WAV completo, cabecera incluida. */
  maxAudioBytes: number
  /** Tamaño máximo de la transcripción en UTF-8. */
  maxTranscriptBytes: number
}

export interface Config {
  host: string
  port: number
  dataDir: string
  allowedOrigins: string[]
  limits: Limits
}

/**
 * 15 minutos dan margen a las sesiones de 10. 512 MiB admiten 10 minutos incluso
 * en estéreo a 96 kHz y float de 32 bits (lo habitual, mono a 48 kHz, son 115 MB).
 */
export const DEFAULT_LIMITS: Limits = {
  maxDurationSeconds: 15 * 60,
  maxAudioBytes: 512 * 1024 * 1024,
  maxTranscriptBytes: 256 * 1024,
}

const DEFAULT_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173'

/** Raíz de `core/`, tanto si se ejecuta desde `src/` como desde `dist/`. */
const CORE_ROOT = path.resolve(import.meta.dirname, '..')

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.CORE_PORT ?? 4100)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`CORE_PORT no es un puerto válido: ${env.CORE_PORT}`)
  }
  const allowedOrigins = (env.CORE_ALLOWED_ORIGINS ?? DEFAULT_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  for (const origin of allowedOrigins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(`CORE_ALLOWED_ORIGINS contiene un origen no válido: ${origin}`)
    }
  }
  return {
    host: env.CORE_HOST || '127.0.0.1',
    port,
    dataDir: path.resolve(CORE_ROOT, env.CORE_DATA_DIR || 'data'),
    allowedOrigins,
    limits: DEFAULT_LIMITS,
  }
}
