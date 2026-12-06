import type {
  AppliedSettings,
  CaptureMetadata,
  Incident,
  IncidentType,
  Limits,
  RequestedSettings,
  StopReason,
} from '../api/types'
import { createWavBlob, maxFramesFor, type PcmFormat } from './wav'

const REQUESTED: RequestedSettings = {
  channelCount: 1,
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
}

const CHUNK_SECONDS = 0.1
/** Audio sin confirmar (30 s) a partir del cual el hilo de audio se detiene. */
const MAX_PENDING_CHUNKS = 300
const START_TIMEOUT_MS = 5_000
const FLUSH_TIMEOUT_MS = 3_000
const STALL_MS = 3_000
const SILENCE_SECONDS = 5
const DROPOUT_SECONDS = 0.005
const CLOCK_TOLERANCE_SECONDS = 0.5
const MAX_INCIDENTS = 100

export interface CapturedAudio extends PcmFormat {
  blob: Blob
  frames: number
  durationSeconds: number
  capture: CaptureMetadata
}

export interface RecorderCallbacks {
  onProgress(progress: { seconds: number; peak: number }): void
  onIncident(incident: Incident): void
  /** La grabación ha empezado a terminar, por el usuario o por una interrupción. */
  onStopping(): void
  /** Al terminar se llama una sola vez a una de estas dos funciones. */
  onFinished(audio: CapturedAudio): void
  onFailed(error: RecorderError): void
}

export interface Recorder {
  maxSeconds: number
  stop(): void
}

/** Error previsto: su mensaje se puede mostrar al usuario. */
export class RecorderError extends Error {}

type ProcessorMessage =
  | { type: 'chunk'; samples: ArrayBuffer; startFrame: number; frames: number; peak: number; dropoutFrame: number | null }
  | { type: 'end'; reason: 'stopped' | 'limit' | 'overflow'; totalFrames: number }

function describeMicrophoneError(error: unknown): RecorderError {
  const name = error instanceof DOMException ? error.name : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new RecorderError(
        'No hay permiso para usar el micrófono. Permítelo en el navegador y en los ajustes de privacidad del sistema, y vuelve a intentarlo.',
      )
    case 'NotFoundError':
      return new RecorderError('No se ha encontrado ningún micrófono. Conecta uno y vuelve a intentarlo.')
    case 'NotReadableError':
    case 'AbortError':
      return new RecorderError(
        'El sistema no deja abrir el micrófono. Puede que otra aplicación lo esté usando en exclusiva.',
      )
    default:
      return new RecorderError(
        `No se ha podido abrir el micrófono${error instanceof Error ? `: ${error.message}` : '.'}`,
      )
  }
}

async function openMicrophone(): Promise<MediaStream> {
  // El navegador solo expone esta API en HTTPS o en localhost.
  if (!(navigator.mediaDevices as MediaDevices | undefined) || typeof AudioWorkletNode === 'undefined') {
    throw new RecorderError(
      'Este navegador no permite grabar aquí. Usa un navegador actualizado y abre la página en http://localhost:5173.',
    )
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: { ...REQUESTED, channelCount: { ideal: REQUESTED.channelCount } },
    })
  } catch (error) {
    throw describeMicrophoneError(error)
  }
}

function readAppliedSettings(track: MediaStreamTrack): AppliedSettings {
  // `latency` y `voiceIsolation` todavía no están en los tipos de todos los navegadores.
  const settings = track.getSettings() as Record<string, unknown>
  const applied: Record<string, unknown> = {}
  for (const key of ['sampleRate', 'sampleSize', 'channelCount', 'latency']) {
    const value = settings[key]
    if (typeof value === 'number' && (value > 0 || key === 'latency')) applied[key] = value
  }
  for (const key of ['echoCancellation', 'noiseSuppression', 'autoGainControl', 'voiceIsolation']) {
    const value = settings[key]
    if (typeof value === 'boolean' || typeof value === 'string') applied[key] = value
  }
  if (track.label) applied.deviceLabel = track.label.slice(0, 255)
  return applied
}

/** Usa la frecuencia del micrófono para que Web Audio no tenga que convertirla. */
function createContext(sampleRate: number | undefined): AudioContext {
  if (sampleRate !== undefined) {
    try {
      return new AudioContext({ sampleRate, latencyHint: 'balanced' })
    } catch {
      // El navegador no admite esa frecuencia: se usa la suya y se registra el cambio.
    }
  }
  return new AudioContext({ latencyHint: 'balanced' })
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new RecorderError(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** Abre el micrófono y se resuelve cuando ya ha llegado el primer bloque de audio. */
export async function startRecorder(
  limits: Limits,
  callbacks: RecorderCallbacks,
): Promise<Recorder> {
  const stream = await openMicrophone()
  let context: AudioContext | undefined
  try {
    const track = stream.getAudioTracks()[0]
    if (!track) throw new RecorderError('El micrófono no ofrece ninguna pista de audio.')
    const applied = readAppliedSettings(track)
    context = createContext(applied.sampleRate)
    await context.audioWorklet.addModule('/capture-processor.js')
    await withTimeout(
      context.resume(),
      START_TIMEOUT_MS,
      'El navegador no ha podido iniciar la captura de audio.',
    )
    return await capture(stream, track, context, applied, limits, callbacks)
  } catch (error) {
    stream.getTracks().forEach((item) => item.stop())
    if (context && context.state !== 'closed') void context.close()
    throw error instanceof RecorderError
      ? error
      : new RecorderError(
          `No se ha podido iniciar la grabación${error instanceof Error ? `: ${error.message}` : '.'}`,
        )
  }
}

function capture(
  stream: MediaStream,
  track: MediaStreamTrack,
  context: AudioContext,
  applied: AppliedSettings,
  limits: Limits,
  callbacks: RecorderCallbacks,
): Promise<Recorder> {
  const deviceChannels = applied.channelCount ?? 1
  const format: PcmFormat = {
    sampleRate: context.sampleRate,
    channels: Math.min(deviceChannels, 2),
  }
  const maxFrames = maxFramesFor(format, limits)

  const chunks: ArrayBuffer[] = []
  const incidents: Incident[] = []
  let frames = 0
  let startedAtMs = 0
  let lastChunkAtMs = 0
  let silentFrames = 0
  let stalled = false
  let stopReason: StopReason | undefined
  let finished = false
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  let watchdog: ReturnType<typeof setInterval> | undefined
  let rejectStart: (error: RecorderError) => void = () => {}

  const source = context.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(context, 'capture-processor', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: format.channels,
    channelCountMode: 'explicit',
    processorOptions: {
      channels: format.channels,
      chunkFrames: Math.round(format.sampleRate * CHUNK_SECONDS),
      maxFrames,
      dropoutFrames: Math.round(format.sampleRate * DROPOUT_SECONDS),
      maxPending: MAX_PENDING_CHUNKS,
    },
  })

  function report(type: IncidentType, detail?: string, atFrame = frames) {
    if (incidents.length >= MAX_INCIDENTS) return
    const incident: Incident = { type, atSeconds: atFrame / format.sampleRate }
    if (detail) incident.detail = detail
    incidents.push(incident)
    callbacks.onIncident(incident)
  }

  function release() {
    clearInterval(watchdog)
    clearTimeout(flushTimer)
    track.onended = track.onmute = track.onunmute = null
    context.onstatechange = null
    node.onprocessorerror = null
    node.port.onmessage = null
    source.disconnect()
    node.disconnect()
    stream.getTracks().forEach((item) => item.stop())
    if (context.state !== 'closed') void context.close()
  }

  function finish(checkClock: boolean) {
    if (finished) return
    finished = true
    const wallClockSeconds = startedAtMs ? (Date.now() - startedAtMs) / 1000 : 0
    const durationSeconds = frames / format.sampleRate
    release()
    const gap = wallClockSeconds - durationSeconds
    if (checkClock && Math.abs(gap) > CLOCK_TOLERANCE_SECONDS) {
      report('clock-gap', `Diferencia con el reloj: ${gap.toFixed(2)} s`)
    }
    if (frames === 0) {
      rejectStart(new RecorderError('El micrófono se ha desconectado antes de empezar a grabar.'))
      return
    }
    let blob: Blob
    try {
      blob = createWavBlob(format, frames, chunks)
    } catch {
      callbacks.onFailed(
        new RecorderError('No se ha podido preparar el audio: puede que falte memoria. La grabación se ha perdido.'),
      )
      return
    }
    callbacks.onFinished({
      ...format,
      blob,
      frames,
      durationSeconds,
      capture: {
        startedAt: new Date(startedAtMs).toISOString(),
        wallClockSeconds,
        capturedFrames: frames,
        stopReason: stopReason ?? 'user',
        requestedSettings: REQUESTED,
        appliedSettings: applied,
        incidents,
        userAgent: navigator.userAgent.slice(0, 512),
      },
    })
  }

  /** Pide al hilo de audio el último bloque y espera a que confirme el final. */
  function requestStop(reason: StopReason) {
    if (finished || stopReason) return
    stopReason = reason
    if (frames > 0) callbacks.onStopping()
    node.port.postMessage({ type: 'stop' })
    flushTimer = setTimeout(() => {
      report('flush-timeout')
      finish(true)
    }, FLUSH_TIMEOUT_MS)
  }

  return new Promise<Recorder>((resolve, reject) => {
    const startTimer = setTimeout(() => {
      finished = true
      release()
      reject(new RecorderError('El micrófono está abierto, pero no llega audio. Vuelve a intentarlo.'))
    }, START_TIMEOUT_MS)
    rejectStart = (error) => {
      clearTimeout(startTimer)
      reject(error)
    }

    function onChunk(message: Extract<ProcessorMessage, { type: 'chunk' }>) {
      const now = Date.now()
      const chunkSeconds = message.frames / format.sampleRate
      if (frames === 0) {
        clearTimeout(startTimer)
        startedAtMs = now - chunkSeconds * 1000
        watchdog = setInterval(() => {
          if (!stalled && !stopReason && Date.now() - lastChunkAtMs > STALL_MS) {
            stalled = true
            report('stalled')
          }
        }, 1_000)
        resolve({ maxSeconds: maxFrames / format.sampleRate, stop: () => requestStop('user') })
        reportFormat()
      }
      if (message.startFrame !== frames) {
        report('missing-frames', `Se esperaba la muestra ${frames} y llegó la ${message.startFrame}`)
      }
      if (message.dropoutFrame !== null) report('dropout', undefined, message.dropoutFrame)
      chunks.push(message.samples)
      frames += message.frames
      lastChunkAtMs = now
      stalled = false
      node.port.postMessage({ type: 'ack' })

      // Un cero exacto y continuo indica que el sistema no entrega señal.
      const threshold = SILENCE_SECONDS * format.sampleRate
      const before = silentFrames
      silentFrames = message.peak === 0 ? silentFrames + message.frames : 0
      if (before < threshold && silentFrames >= threshold) report('silence')

      callbacks.onProgress({ seconds: frames / format.sampleRate, peak: message.peak })
    }

    function reportFormat() {
      if (track.muted) report('muted')
      for (const key of ['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const) {
        const value = applied[key]
        if (value !== undefined && value !== false) report('processing-active', key)
      }
      if (applied.sampleRate !== undefined && applied.sampleRate !== format.sampleRate) {
        report('resampled', `De ${applied.sampleRate} Hz a ${format.sampleRate} Hz`)
      }
      if (deviceChannels > format.channels) {
        report('downmixed', `De ${deviceChannels} a ${format.channels} canales`)
      }
    }

    node.port.onmessage = ({ data }: MessageEvent<ProcessorMessage>) => {
      if (finished) return
      if (data.type === 'chunk') {
        onChunk(data)
        return
      }
      if (data.totalFrames !== frames) {
        report('missing-frames', `Se capturaron ${data.totalFrames} muestras y llegaron ${frames}`)
      }
      if (!stopReason && data.reason !== 'stopped') {
        stopReason = data.reason
        callbacks.onStopping()
      }
      // Tras un bloqueo, el reloj ya no es comparable y el aviso es más concreto.
      finish(stopReason !== 'overflow')
    }
    node.onprocessorerror = () => {
      stopReason ??= 'processor-error'
      finish(true)
    }
    track.onended = () => requestStop('device-ended')
    track.onmute = () => report('muted')
    track.onunmute = () => report('unmuted')
    context.onstatechange = () => {
      if (context.state !== 'running') requestStop('context-interrupted')
    }

    source.connect(node)
    // La salida del nodo es silencio. Conectarla hace que el navegador lo procese.
    node.connect(context.destination)
  })
}
