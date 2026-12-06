import { z } from 'zod'

export const SCHEMA_VERSION = 1

export const AUDIO_FILE = 'audio.wav'
export const TRANSCRIPT_FILE = 'transcript.txt'
export const METADATA_FILE = 'metadata.json'

/** Solo UUID en minúsculas: también impide usar el identificador para salir de la carpeta. */
export const recordingIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)

const contextValueSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !/\p{Cc}/u.test(value) && value.isWellFormed(), 'Contiene caracteres no válidos')
  .nullable()

const processingSchema = z.union([z.boolean(), z.string().max(64)])

/** Ajustes que el navegador declara haber aplicado. Los ausentes no los ha informado. */
const appliedSettingsSchema = z.strictObject({
  deviceLabel: z.string().max(255).optional(),
  sampleRate: z.number().positive().optional(),
  sampleSize: z.number().positive().optional(),
  channelCount: z.number().positive().optional(),
  latency: z.number().nonnegative().optional(),
  echoCancellation: processingSchema.optional(),
  noiseSuppression: processingSchema.optional(),
  autoGainControl: processingSchema.optional(),
  voiceIsolation: processingSchema.optional(),
})

const incidentSchema = z.strictObject({
  type: z.string().regex(/^[a-z-]{1,40}$/),
  /** Momento del audio, en segundos, en que se detectó. */
  atSeconds: z.number().nonnegative(),
  detail: z.string().max(500).optional(),
})

const captureSchema = z.strictObject({
  startedAt: z.iso.datetime(),
  /** Tiempo real entre el primer y el último bloque; sirve para detectar huecos. */
  wallClockSeconds: z.number().nonnegative(),
  /** Muestras por canal que contó el navegador; deben coincidir con las del WAV. */
  capturedFrames: z.int().positive(),
  stopReason: z.enum(['user', 'limit', 'overflow', 'device-ended', 'context-interrupted', 'processor-error']),
  requestedSettings: z.strictObject({
    channelCount: z.int().positive(),
    echoCancellation: z.boolean(),
    noiseSuppression: z.boolean(),
    autoGainControl: z.boolean(),
  }),
  appliedSettings: appliedSettingsSchema,
  incidents: z.array(incidentSchema).max(100),
  userAgent: z.string().max(512),
})

const contextSchema = z.strictObject({
  project: contextValueSchema,
  gitBranch: contextValueSchema,
})

/** Campo `metadata` de la petición de guardado. */
export const newRecordingSchema = z.strictObject({
  id: recordingIdSchema,
  transcript: z
    .string()
    .refine((text) => text.trim() !== '', 'La transcripción está vacía')
    .refine((text) => text.isWellFormed(), 'La transcripción contiene Unicode no válido'),
  context: contextSchema,
  capture: captureSchema,
})

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/)

/** Contenido de `metadata.json`. */
export const recordingMetadataSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: recordingIdSchema,
  createdAt: z.iso.datetime(),
  context: contextSchema,
  transcript: z.strictObject({
    file: z.literal(TRANSCRIPT_FILE),
    source: z.literal('claude'),
    encoding: z.literal('utf-8'),
    bytes: z.int().positive(),
    sha256: sha256Schema,
  }),
  audio: z.strictObject({
    file: z.literal(AUDIO_FILE),
    container: z.literal('wav'),
    codec: z.literal('pcm_f32le'),
    sampleRate: z.int().positive(),
    channels: z.int().positive(),
    bitsPerSample: z.literal(32),
    frames: z.int().positive(),
    durationSeconds: z.number().positive(),
    bytes: z.int().positive(),
    sha256: sha256Schema,
  }),
  capture: captureSchema,
})

export type NewRecording = z.infer<typeof newRecordingSchema>
export type RecordingMetadata = z.infer<typeof recordingMetadataSchema>
