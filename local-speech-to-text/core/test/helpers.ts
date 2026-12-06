import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.ts'
import { DEFAULT_LIMITS, type Config, type Limits } from '../src/config.ts'
import type { NewRecording } from '../src/schema.ts'

export const ORIGIN = 'http://localhost:5173'

export interface TestServer {
  app: FastifyInstance
  url: string
  port: number
  dataDir: string
  config: Config
  close(): Promise<void>
}

/** Arranca un core real en un puerto libre y con una carpeta temporal. */
export async function startServer(limits: Partial<Limits> = {}): Promise<TestServer> {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'core-test-'))
  const config: Config = {
    host: '127.0.0.1',
    port: 0,
    dataDir,
    allowedOrigins: [ORIGIN],
    limits: { ...DEFAULT_LIMITS, ...limits },
  }
  const app = await buildApp(config)
  const url = await app.listen({ host: config.host, port: 0 })
  return {
    app,
    url,
    port: Number(new URL(url).port),
    dataDir,
    config,
    close: async () => {
      await app.close()
      await rm(dataDir, { recursive: true, force: true })
    },
  }
}

/** WAV float de 32 bits con una señal sintética. */
export function makeWav({ frames = 4800, sampleRate = 48_000, channels = 1 } = {}): Buffer {
  const dataBytes = frames * channels * 4
  const wav = Buffer.alloc(58 + dataBytes)
  wav.write('RIFF', 0, 'latin1')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8, 'latin1')
  wav.writeUInt32LE(18, 16)
  wav.writeUInt16LE(3, 20)
  wav.writeUInt16LE(channels, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * channels * 4, 28)
  wav.writeUInt16LE(channels * 4, 32)
  wav.writeUInt16LE(32, 34)
  wav.writeUInt16LE(0, 36)
  wav.write('fact', 38, 'latin1')
  wav.writeUInt32LE(4, 42)
  wav.writeUInt32LE(frames, 46)
  wav.write('data', 50, 'latin1')
  wav.writeUInt32LE(dataBytes, 54)
  for (let i = 0; i < frames * channels; i++) wav.writeFloatLE(Math.sin(i / 7) / 3, 58 + i * 4)
  return wav
}

export function makeMetadata(overrides: Partial<NewRecording> = {}, frames = 4800): NewRecording {
  return {
    id: crypto.randomUUID(),
    transcript: 'Crea una single page application.',
    context: { project: 'MyPOCs', gitBranch: 'main' },
    capture: {
      startedAt: '2026-12-01T10:00:00.000Z',
      wallClockSeconds: 0.1,
      capturedFrames: frames,
      stopReason: 'user',
      requestedSettings: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      appliedSettings: { sampleRate: 48_000, echoCancellation: false },
      incidents: [],
      userAgent: 'test',
    },
    ...overrides,
  }
}

export function makeForm(metadata: unknown, wav: Buffer | null): FormData {
  const form = new FormData()
  form.append('metadata', JSON.stringify(metadata))
  if (wav) form.append('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'audio.wav')
  return form
}

export function save(
  server: TestServer,
  metadata: unknown,
  wav: Buffer | null = makeWav(),
): Promise<Response> {
  return fetch(`${server.url}/api/v1/recordings`, {
    method: 'POST',
    headers: { Origin: ORIGIN },
    body: makeForm(metadata, wav),
  })
}
