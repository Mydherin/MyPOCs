/** Contrato HTTP del core. Debe coincidir con `core/src/schema.ts`. */

export interface Limits {
  maxDurationSeconds: number
  maxAudioBytes: number
  maxTranscriptBytes: number
}

export type StopReason =
  | 'user'
  | 'limit'
  | 'overflow'
  | 'device-ended'
  | 'context-interrupted'
  | 'processor-error'

export type IncidentType =
  | 'processing-active'
  | 'resampled'
  | 'downmixed'
  | 'muted'
  | 'unmuted'
  | 'silence'
  | 'dropout'
  | 'stalled'
  | 'missing-frames'
  | 'clock-gap'
  | 'flush-timeout'

export interface Incident {
  type: IncidentType
  atSeconds: number
  detail?: string
}

export interface RequestedSettings {
  channelCount: number
  echoCancellation: boolean
  noiseSuppression: boolean
  autoGainControl: boolean
}

export interface AppliedSettings {
  deviceLabel?: string
  sampleRate?: number
  sampleSize?: number
  channelCount?: number
  latency?: number
  echoCancellation?: boolean | string
  noiseSuppression?: boolean | string
  autoGainControl?: boolean | string
  voiceIsolation?: boolean | string
}

export interface CaptureMetadata {
  startedAt: string
  wallClockSeconds: number
  capturedFrames: number
  stopReason: StopReason
  requestedSettings: RequestedSettings
  appliedSettings: AppliedSettings
  incidents: Incident[]
  userAgent: string
}

export interface RecordingContext {
  project: string | null
  gitBranch: string | null
}

export interface NewRecording {
  id: string
  transcript: string
  context: RecordingContext
  capture: CaptureMetadata
}

export interface Recording {
  schemaVersion: 1
  id: string
  createdAt: string
  context: RecordingContext
  transcript: {
    file: string
    source: 'claude'
    encoding: 'utf-8'
    bytes: number
    sha256: string
  }
  audio: {
    file: string
    container: 'wav'
    codec: 'pcm_f32le'
    sampleRate: number
    channels: number
    bitsPerSample: 32
    frames: number
    durationSeconds: number
    bytes: number
    sha256: string
  }
  capture: CaptureMetadata
}

export interface Catalog {
  items: (Recording & { transcriptPreview: string })[]
  invalid: { name: string; reason: string }[]
}

export type RecordingDetail = Recording & { transcriptText: string }
