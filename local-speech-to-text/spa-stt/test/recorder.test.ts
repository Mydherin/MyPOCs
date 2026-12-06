import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Limits } from '../src/api/types'
import { startRecorder, type CapturedAudio } from '../src/audio/recorder'
import { WAV_HEADER_BYTES, createWavHeader, maxFramesFor } from '../src/audio/wav'
import { installFakeAudio, ramp } from './fake-audio'

const LIMITS: Limits = {
  maxDurationSeconds: 900,
  maxAudioBytes: 512 * 1024 * 1024,
  maxTranscriptBytes: 1000,
}

const START = new Date('2026-12-01T10:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ now: START })
})
afterEach(() => {
  vi.useRealTimers()
})

function createCallbacks() {
  return {
    onProgress: vi.fn(),
    onIncident: vi.fn(),
    onStopping: vi.fn(),
    onFinished: vi.fn<(audio: CapturedAudio) => void>(),
    onFailed: vi.fn(),
  }
}

/** Arranca la grabación con los primeros 100 ms de una señal. */
async function record(options: {
  settings?: MediaTrackSettings
  limits?: Partial<Limits>
  first: Float32Array[]
}) {
  const audio = installFakeAudio(options.settings)
  const callbacks = createCallbacks()
  const starting = startRecorder({ ...LIMITS, ...options.limits }, callbacks)
  await vi.waitFor(() => expect(audio.isReady()).toBe(true))
  audio.feed(...options.first)
  const recorder = await starting
  return { audio, callbacks, recorder }
}

function finishedAudio(callbacks: ReturnType<typeof createCallbacks>): CapturedAudio {
  expect(callbacks.onFinished).toHaveBeenCalledOnce()
  const audio = callbacks.onFinished.mock.calls[0]?.[0]
  if (!audio) throw new Error('No hay audio')
  return audio
}

async function readSamples(audio: CapturedAudio): Promise<Float32Array> {
  vi.useRealTimers()
  const reader = new FileReader()
  const loaded = new Promise((resolve) => reader.addEventListener('load', resolve))
  reader.readAsArrayBuffer(audio.blob)
  await loaded
  const bytes = new Uint8Array(reader.result as ArrayBuffer)
  return new Float32Array(Uint8Array.from(bytes.subarray(WAV_HEADER_BYTES)).buffer)
}

const incidentTypes = (audio: CapturedAudio) => audio.capture.incidents.map(({ type }) => type)

describe('WAV', () => {
  it('escribe la cabecera con el formato real', () => {
    const header = createWavHeader({ sampleRate: 44_100, channels: 2 }, 10)
    const view = new DataView(header.buffer)
    const text = (start: number) => String.fromCharCode(...header.subarray(start, start + 4))
    expect([text(0), text(8), text(12), text(38), text(50)]).toEqual([
      'RIFF', 'WAVE', 'fmt ', 'fact', 'data',
    ])
    expect(view.getUint32(4, true)).toBe(50 + 80)
    expect(view.getUint16(20, true)).toBe(3)
    expect(view.getUint16(22, true)).toBe(2)
    expect(view.getUint32(24, true)).toBe(44_100)
    expect(view.getUint32(46, true)).toBe(10)
    expect(view.getUint32(54, true)).toBe(80)
  })

  it('aplica el límite más estricto y permite 10 minutos en formatos exigentes', () => {
    expect(maxFramesFor({ sampleRate: 48_000, channels: 1 }, LIMITS)).toBe(900 * 48_000)
    expect(maxFramesFor({ sampleRate: 96_000, channels: 2 }, LIMITS)).toBeGreaterThan(600 * 96_000)
    expect(
      maxFramesFor({ sampleRate: 48_000, channels: 1 }, { ...LIMITS, maxAudioBytes: 58 + 403 }),
    ).toBe(100)
  })
})

describe('captura', () => {
  it('conserva todas las muestras, incluido el último bloque incompleto', async () => {
    const signal = ramp(48_000 + 128 * 3)
    const { audio, callbacks, recorder } = await record({ first: [signal.subarray(0, 4864)] })
    audio.feed(signal.subarray(4864))
    vi.setSystemTime(START.getTime() + 908)
    recorder.stop()

    const result = finishedAudio(callbacks)
    expect(result).toMatchObject({ sampleRate: 48_000, channels: 1, frames: signal.length })
    expect(result.capture).toMatchObject({ stopReason: 'user', capturedFrames: signal.length })
    expect(incidentTypes(result)).toEqual([])
    expect(await readSamples(result)).toEqual(signal)
    expect(audio.track.stop).toHaveBeenCalled()
    expect(audio.context.state).toBe('closed')
  })

  it('usa la frecuencia del micrófono y entrelaza los canales sin mezclarlos', async () => {
    const left = ramp(4480)
    const right = ramp(4480, 10_000)
    const { callbacks, recorder } = await record({
      settings: { sampleRate: 44_100, channelCount: 2 },
      first: [left, right],
    })
    recorder.stop()
    const result = finishedAudio(callbacks)
    expect(result).toMatchObject({ sampleRate: 44_100, channels: 2, frames: 4480 })
    const samples = await readSamples(result)
    expect(samples.filter((_value, index) => index % 2 === 0)).toEqual(left)
    expect(samples.filter((_value, index) => index % 2 === 1)).toEqual(right)
  })

  it('pide desactivar los filtros y guarda los ajustes aplicados', async () => {
    const { audio, callbacks, recorder } = await record({
      settings: { noiseSuppression: true },
      first: [ramp(4864)],
    })
    expect(audio.getUserMedia.mock.calls[0]?.[0]).toMatchObject({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    recorder.stop()
    const result = finishedAudio(callbacks)
    expect(result.capture.appliedSettings).toEqual({
      deviceLabel: 'Micrófono sintético',
      sampleRate: 48_000,
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: false,
    })
    expect(result.capture.incidents).toMatchObject([
      { type: 'processing-active', detail: 'noiseSuppression' },
    ])
  })

  it('se detiene justo en el límite y conserva el audio', async () => {
    const signal = ramp(12_800)
    const { audio, callbacks } = await record({
      limits: { maxDurationSeconds: 0.25 },
      first: [signal],
    })
    expect(audio.feed(ramp(128))).toBe(false)
    const result = finishedAudio(callbacks)
    expect(result.capture.stopReason).toBe('limit')
    expect(result.frames).toBe(12_000)
    expect(await readSamples(result)).toEqual(signal.subarray(0, 12_000))
  })

  it('si la página deja de responder, se detiene sin perder audio ni acumular sin límite', async () => {
    const { audio, callbacks } = await record({ first: [ramp(4864)] })
    // Retiene los mensajes, como haría una página bloqueada.
    const deliver = audio.pagePort.onmessage
    const held: { data: unknown }[] = []
    audio.pagePort.onmessage = (event) => held.push(event)

    const signal = ramp(48_000 * 40, 4864)
    expect(audio.feed(signal)).toBe(false)
    expect(held.length).toBe(301) // 300 bloques y el aviso del final

    held.forEach((event) => deliver?.(event))
    const result = finishedAudio(callbacks)
    expect(result.capture.stopReason).toBe('overflow')
    expect(incidentTypes(result)).not.toContain('missing-frames')
    const samples = await readSamples(result)
    expect(samples.length).toBe(301 * 4800)
    expect(samples).toEqual(ramp(301 * 4800))
  })

  it('avisa y conserva lo grabado si se pierde el micrófono o se interrumpe el audio', async () => {
    const lost = await record({ first: [ramp(4864)] })
    lost.audio.track.onended?.()
    expect(lost.callbacks.onStopping).toHaveBeenCalledOnce()
    expect(finishedAudio(lost.callbacks)).toMatchObject({
      frames: 4864,
      capture: { stopReason: 'device-ended' },
    })

    const interrupted = await record({ first: [ramp(4864)] })
    interrupted.audio.context.state = 'suspended'
    interrupted.audio.context.onstatechange?.()
    expect(finishedAudio(interrupted.callbacks).capture.stopReason).toBe('context-interrupted')
  })

  it('avisa si no hay señal, si deja de llegar audio y si falta tiempo', async () => {
    const { audio, callbacks, recorder } = await record({ first: [new Float32Array(48_000 * 6)] })
    expect(callbacks.onIncident).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'silence' }),
    )
    audio.track.onmute?.()
    await vi.advanceTimersByTimeAsync(10_000)
    recorder.stop()
    expect(incidentTypes(finishedAudio(callbacks))).toEqual([
      'silence',
      'muted',
      'stalled',
      'clock-gap',
    ])
  })

  it('avisa de un corte de 10 ms, aunque quede repartido entre dos bloques', async () => {
    const signal = ramp(14_464, 100_000)
    signal.fill(0, 9_500, 9_980)
    const { callbacks, recorder } = await record({ first: [signal] })
    recorder.stop()
    expect(finishedAudio(callbacks).capture.incidents).toEqual([
      { type: 'dropout', atSeconds: 9_500 / 48_000 },
    ])
  })

  it('no confunde con un corte un silencio, una atenuación o unos pocos ceros', async () => {
    const quiet = new Float32Array(9_600).fill(0.0001).fill(0, 4_800)
    const fade = Float32Array.from({ length: 9_600 }, (_value, index) =>
      Math.max(0, 0.5 * (1 - index / 4_800)),
    )
    const fewZeros = ramp(9_600, 100_000).fill(0, 5_000, 5_200)
    const { audio, callbacks, recorder } = await record({ first: [new Float32Array(9_600)] })
    audio.feed(quiet)
    audio.feed(fade)
    audio.feed(fewZeros)
    vi.setSystemTime(START.getTime() + 600)
    recorder.stop()
    expect(incidentTypes(finishedAudio(callbacks))).toEqual([])
  })

  it('avisa si falta un bloque', async () => {
    const { audio, callbacks, recorder } = await record({ first: [ramp(4864)] })
    const deliver = audio.pagePort.onmessage
    audio.pagePort.onmessage = null
    audio.feed(ramp(4864))
    audio.pagePort.onmessage = deliver
    audio.feed(ramp(4864))
    recorder.stop()
    expect(incidentTypes(finishedAudio(callbacks))).toContain('missing-frames')
  })

  it('conserva el audio recibido si el hilo de audio no confirma el final', async () => {
    const { audio, callbacks, recorder } = await record({ first: [ramp(4864)] })
    audio.pagePort.peer.onmessage = null
    recorder.stop()
    expect(callbacks.onFinished).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(3_000)
    const result = finishedAudio(callbacks)
    expect(result.frames).toBe(4800)
    expect(incidentTypes(result)).toContain('flush-timeout')
  })
})

describe('errores al empezar', () => {
  it.each([
    ['NotAllowedError', 'No hay permiso'],
    ['NotFoundError', 'No se ha encontrado ningún micrófono'],
    ['NotReadableError', 'no deja abrir el micrófono'],
  ])('explica el error %s', async (name, message) => {
    const audio = installFakeAudio()
    audio.getUserMedia.mockRejectedValue(new DOMException('x', name))
    await expect(startRecorder(LIMITS, createCallbacks())).rejects.toThrow(message)
  })

  it('explica que el navegador no permite grabar', async () => {
    vi.stubGlobal('navigator', { userAgent: 'test' })
    await expect(startRecorder(LIMITS, createCallbacks())).rejects.toThrow('no permite grabar')
  })

  it('libera el micrófono si no llega audio o se desconecta antes de empezar', async () => {
    const silent = installFakeAudio()
    const starting = startRecorder(LIMITS, createCallbacks())
    const rejected = expect(starting).rejects.toThrow('no llega audio')
    await vi.waitFor(() => expect(silent.isReady()).toBe(true))
    await vi.advanceTimersByTimeAsync(5_000)
    await rejected
    expect(silent.track.stop).toHaveBeenCalled()

    const lost = installFakeAudio()
    const second = startRecorder(LIMITS, createCallbacks())
    const secondRejected = expect(second).rejects.toThrow('se ha desconectado')
    await vi.waitFor(() => expect(lost.isReady()).toBe(true))
    lost.track.onended?.()
    await secondRejected
  })
})
