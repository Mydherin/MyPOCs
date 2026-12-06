import { readFileSync } from 'node:fs'
import path from 'node:path'
import { vi } from 'vitest'

interface Processor {
  port: FakePort
  process(inputs: Float32Array[][]): boolean
}

class FakePort {
  peer!: FakePort
  onmessage: ((event: { data: unknown }) => void) | null = null
  postMessage(data: unknown) {
    this.peer.onmessage?.({ data })
  }
}

function createPorts(): [FakePort, FakePort] {
  const [page, worklet] = [new FakePort(), new FakePort()]
  page.peer = worklet
  worklet.peer = page
  return [page, worklet]
}

type ProcessorClass = new (options: unknown) => Processor

/** Carga el archivo real del AudioWorklet con sus variables globales simuladas. */
function loadProcessor(nextPort: () => FakePort): ProcessorClass {
  const file = path.resolve(import.meta.dirname, '../public/capture-processor.js')
  let registered: ProcessorClass | undefined
  class AudioWorkletProcessor {
    port = nextPort()
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
  new Function('AudioWorkletProcessor', 'registerProcessor', readFileSync(file, 'utf8'))(
    AudioWorkletProcessor,
    (_name: string, processor: ProcessorClass) => {
      registered = processor
    },
  )
  if (!registered) throw new Error('No se ha registrado el procesador')
  return registered
}

/**
 * Simula el micrófono y Web Audio, pero ejecuta el AudioWorklet real. `feed` hace de
 * hilo de audio y le entrega bloques de 128 muestras.
 */
export function installFakeAudio(settings: MediaTrackSettings = {}) {
  const track = {
    label: 'Micrófono sintético',
    muted: false,
    onended: null as (() => void) | null,
    onmute: null as (() => void) | null,
    onunmute: null as (() => void) | null,
    stop: vi.fn(),
    getSettings: () => ({
      sampleRate: 48_000,
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      deviceId: 'no-debe-guardarse',
      ...settings,
    }),
  }
  const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<unknown>>(() =>
    Promise.resolve({ getAudioTracks: () => [track], getTracks: () => [track] }),
  )
  const state = {
    context: undefined as FakeAudioContext | undefined,
    processor: undefined as Processor | undefined,
    pagePort: undefined as FakePort | undefined,
  }

  class FakeAudioContext {
    sampleRate: number
    state = 'suspended'
    onstatechange: (() => void) | null = null
    audioWorklet = { addModule: () => Promise.resolve() }
    destination = {}
    constructor(options: AudioContextOptions) {
      this.sampleRate = options.sampleRate ?? 48_000
      state.context = this
    }
    resume() {
      this.state = 'running'
      return Promise.resolve()
    }
    close() {
      this.state = 'closed'
      return Promise.resolve()
    }
    createMediaStreamSource() {
      return { connect: vi.fn(), disconnect: vi.fn() }
    }
  }

  class FakeAudioWorkletNode {
    port: FakePort
    onprocessorerror = null
    connect = vi.fn()
    disconnect = vi.fn()
    constructor(_context: unknown, _name: string, options: unknown) {
      const [page, worklet] = createPorts()
      this.port = page
      state.pagePort = page
      const ProcessorImpl = loadProcessor(() => worklet)
      state.processor = new ProcessorImpl(options)
    }
  }

  vi.stubGlobal('AudioContext', FakeAudioContext)
  vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode)
  vi.stubGlobal('navigator', {
    userAgent: 'test',
    mediaDevices: { getUserMedia },
  })

  return {
    track,
    getUserMedia,
    get context() {
      if (!state.context) throw new Error('No hay contexto')
      return state.context
    },
    get pagePort() {
      if (!state.pagePort) throw new Error('No hay puerto')
      return state.pagePort
    },
    isReady: () => state.processor !== undefined,
    /** Entrega las muestras, con un array por canal. Devuelve si el procesador sigue activo. */
    feed(...channels: Float32Array[]): boolean {
      const length = channels[0]?.length ?? 0
      let active = true
      for (let offset = 0; offset < length && active; offset += 128) {
        active =
          state.processor?.process([
            channels.map((channel) => channel.subarray(offset, offset + 128)),
          ]) ?? false
      }
      return active
    },
  }
}

/** Señal con un valor distinto en cada muestra, para detectar pérdidas o cambios de orden. */
export function ramp(frames: number, offset = 0): Float32Array {
  return Float32Array.from({ length: frames }, (_value, index) => (index + 1 + offset) / 2 ** 22)
}
