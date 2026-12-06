import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, truncate, utimes, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecordingMetadata } from '../src/schema.ts'
import { RecordingStore, type Catalog } from '../src/store.ts'
import { ORIGIN, makeForm, makeMetadata, makeWav, save, startServer, type TestServer } from './helpers.ts'

let server: TestServer

beforeEach(async () => {
  server = await startServer()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await server.close()
})

const recordingDir = (id: string) => path.join(server.dataDir, 'recordings', id)
const listRecordings = () => readdir(path.join(server.dataDir, 'recordings'))
const listStaging = () => readdir(path.join(server.dataDir, 'staging'))
const getJson = async (route: string) => (await fetch(server.url + route)).json()

async function expectNothingStored() {
  expect(await listRecordings()).toEqual([])
  expect(await listStaging()).toEqual([])
}

describe('guardado de la pareja', () => {
  it('conserva el audio byte a byte y describe su formato real', async () => {
    const wav = makeWav({ frames: 44_100, sampleRate: 44_100, channels: 2 })
    const metadata = makeMetadata({}, 44_100)
    const response = await save(server, metadata, wav)
    expect(response.status).toBe(201)

    const saved = (await response.json()) as RecordingMetadata
    expect(saved.audio).toMatchObject({
      codec: 'pcm_f32le',
      sampleRate: 44_100,
      channels: 2,
      frames: 44_100,
      durationSeconds: 1,
      bytes: wav.length,
      sha256: createHash('sha256').update(wav).digest('hex'),
    })
    expect((await readFile(path.join(recordingDir(metadata.id), 'audio.wav'))).equals(wav)).toBe(true)

    const download = await fetch(`${server.url}/api/v1/recordings/${metadata.id}/audio`)
    expect(download.headers.get('content-type')).toBe('audio/wav')
    expect(Buffer.from(await download.arrayBuffer()).equals(wav)).toBe(true)
    expect((await readdir(recordingDir(metadata.id))).sort()).toEqual([
      'audio.wav',
      'metadata.json',
      'transcript.txt',
    ])
    expect(await listStaging()).toEqual([])
  })

  it('sirve fragmentos del audio para poder avanzar en el reproductor', async () => {
    const wav = makeWav()
    const metadata = makeMetadata()
    await save(server, metadata, wav)
    const response = await fetch(`${server.url}/api/v1/recordings/${metadata.id}/audio`, {
      headers: { Range: 'bytes=100-199' },
    })
    expect(response.status).toBe(206)
    expect(Buffer.from(await response.arrayBuffer()).equals(wav.subarray(100, 200))).toBe(true)
  })

  it.each([
    ['espacios y saltos de línea', '  Hola,\n\n\tmundo.  \n'],
    ['saltos de Windows y retornos sueltos', 'uno\r\ndos\rtres\n\r'],
    ['Unicode sin normalizar, BOM y emojis', '﻿café café 👩‍💻​ "pull request"'],
    ['caracteres con significado en JSON y multipart', '\\n "x" \u0000  \r\n--boundary\r\n{}'],
  ])('conserva exactamente el texto: %s', async (_name, transcript) => {
    const metadata = makeMetadata({ transcript })
    expect((await save(server, metadata)).status).toBe(201)

    const file = await readFile(path.join(recordingDir(metadata.id), 'transcript.txt'))
    expect(file.equals(Buffer.from(transcript, 'utf8'))).toBe(true)
    expect(await getJson(`/api/v1/recordings/${metadata.id}`)).toMatchObject({
      transcriptText: transcript,
    })
  })

  it('acepta que no se conozcan el proyecto ni la rama', async () => {
    const metadata = makeMetadata({ context: { project: null, gitBranch: null } })
    expect((await save(server, metadata)).status).toBe(201)
    expect(await getJson(`/api/v1/recordings/${metadata.id}`)).toMatchObject({
      context: { project: null, gitBranch: null },
    })
  })

  it('al reintentar no duplica la prueba, aunque lleguen varias peticiones a la vez', async () => {
    const metadata = makeMetadata()
    const responses = await Promise.all(Array.from({ length: 5 }, () => save(server, metadata)))
    const statuses = responses.map((response) => response.status).sort()
    expect(statuses).toEqual([200, 200, 200, 200, 201])
    expect(await listRecordings()).toEqual([metadata.id])
    expect(await listStaging()).toEqual([])
  })

  it('no sobrescribe una prueba si el mismo id llega con otro contenido', async () => {
    const metadata = makeMetadata()
    await save(server, metadata)
    const response = await save(server, { ...metadata, transcript: 'Otro texto' })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'ID_CONFLICT' })
    expect(await getJson(`/api/v1/recordings/${metadata.id}`)).toMatchObject({
      transcriptText: metadata.transcript,
    })
  })
})

describe('fallos durante el guardado', () => {
  it('no publica nada si el cliente se desconecta a mitad del audio', async () => {
    const request = new Request('http://x/', { method: 'POST', body: makeForm(makeMetadata(), makeWav()) })
    const body = Buffer.from(await request.arrayBuffer())
    const socket = net.connect(server.port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(
      `POST /api/v1/recordings HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: ${ORIGIN}\r\n` +
        `Content-Type: ${request.headers.get('content-type')}\r\nContent-Length: ${body.length}\r\n\r\n`,
    )
    socket.write(body.subarray(0, body.length / 2))
    await vi.waitFor(async () => expect(await listStaging()).toHaveLength(1))
    socket.destroy()
    await vi.waitFor(expectNothingStored)
  })

  it('no publica nada si falla la escritura y permite reintentar', async () => {
    const metadata = makeMetadata()
    const diskFull = Object.assign(new Error('sin espacio'), { code: 'ENOSPC' })
    vi.spyOn(
      RecordingStore.prototype as unknown as { writeSynced: () => Promise<void> },
      'writeSynced',
    ).mockRejectedValueOnce(diskFull)

    const failed = await save(server, metadata)
    expect(failed.status).toBe(507)
    expect(await failed.json()).toMatchObject({ code: 'DISK_FULL' })
    await expectNothingStored()

    expect((await save(server, metadata)).status).toBe(201)
    expect(await listRecordings()).toEqual([metadata.id])
  })

  it('al arrancar borra los restos antiguos, pero no los recientes', async () => {
    const stale = path.join(server.dataDir, 'staging', crypto.randomUUID())
    const recent = path.join(server.dataDir, 'staging', crypto.randomUUID())
    await mkdir(stale)
    await mkdir(recent)
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    await utimes(stale, old, old)
    await new RecordingStore(server.dataDir, server.config.limits).init()
    expect(await listStaging()).toEqual([path.basename(recent)])
  })
})

describe('validación', () => {
  it.each([
    ['id con una ruta', { id: '../../fuera' }],
    ['transcripción vacía', { transcript: ' \n ' }],
    ['Unicode no válido', { transcript: 'a\uD800' }],
    ['rama con caracteres de control', { context: { project: null, gitBranch: 'a\nb' } }],
    ['campos desconocidos', { reference: 'texto corregido' }],
  ])('rechaza %s', async (_name, overrides) => {
    const response = await save(server, { ...makeMetadata(), ...overrides })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'INVALID_METADATA' })
    await expectNothingStored()
  })

  const broken = (change: (wav: Buffer) => Buffer | void) => {
    const wav = makeWav()
    return change(wav) ?? wav
  }
  it.each([
    ['no es un WAV', Buffer.from('esto no es audio')],
    ['está truncado', makeWav().subarray(0, 1000)],
    ['tiene bytes de más', Buffer.concat([makeWav(), Buffer.alloc(4)])],
    ['es PCM de 16 bits', broken((wav) => void wav.writeUInt16LE(1, 20))],
    ['no tiene muestras', makeWav({ frames: 0 })],
  ])('rechaza el audio si %s', async (_name, wav) => {
    const response = await save(server, makeMetadata(), wav)
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'INVALID_AUDIO' })
    await expectNothingStored()
  })

  it('rechaza el audio si faltan muestras respecto a las capturadas', async () => {
    const response = await save(server, makeMetadata({}, 4801), makeWav({ frames: 4800 }))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ code: 'AUDIO_MISMATCH' })
    await expectNothingStored()
  })

  it('rechaza peticiones sin audio, sin metadatos o en otro orden', async () => {
    expect((await save(server, makeMetadata(), null)).status).toBe(400)

    const form = new FormData()
    form.append('audio', new Blob([new Uint8Array(makeWav())]), 'audio.wav')
    form.append('metadata', JSON.stringify(makeMetadata()))
    const response = await fetch(`${server.url}/api/v1/recordings`, { method: 'POST', body: form })
    expect(response.status).toBe(400)
    await expectNothingStored()
  })

  it('aplica los límites de tamaño, duración y texto', async () => {
    await server.close()
    server = await startServer({
      maxAudioBytes: 100_000,
      maxDurationSeconds: 0.2,
      maxTranscriptBytes: 10,
    })
    const short = { transcript: 'hola' }

    const large = await save(server, makeMetadata(short, 48_000), makeWav({ frames: 48_000 }))
    expect([large.status, await large.json()]).toMatchObject([413, { code: 'AUDIO_TOO_LARGE' }])

    const long = await save(server, makeMetadata(short, 9601), makeWav({ frames: 9601 }))
    expect([long.status, await long.json()]).toMatchObject([413, { code: 'AUDIO_TOO_LONG' }])

    // Seis caracteres, pero doce bytes.
    const text = await save(server, makeMetadata({ transcript: 'ññññññ' }))
    expect([text.status, await text.json()]).toMatchObject([413, { code: 'TRANSCRIPT_TOO_LARGE' }])

    await expectNothingStored()
    const exact = await save(server, makeMetadata(short, 9600), makeWav({ frames: 9600 }))
    expect(exact.status).toBe(201)
  })

  it('admite 10 minutos de audio mono a 48 kHz', { timeout: 60_000 }, async () => {
    const frames = 10 * 60 * 48_000
    const wav = Buffer.alloc(58 + frames * 4)
    makeWav({ frames: 0 }).copy(wav)
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.writeUInt32LE(frames, 46)
    wav.writeUInt32LE(frames * 4, 54)
    const response = await save(server, makeMetadata({}, frames), wav)
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ audio: { durationSeconds: 600 } })
  })
})

describe('acceso', () => {
  function rawGet(headers: http.OutgoingHttpHeaders): Promise<number | undefined> {
    return new Promise((resolve, reject) => {
      http
        .get({ port: server.port, host: '127.0.0.1', path: '/api/v1/recordings', headers }, (res) => {
          res.resume()
          resolve(res.statusCode)
        })
        .on('error', reject)
    })
  }

  it('solo acepta los orígenes y hosts permitidos', async () => {
    expect(await rawGet({ Origin: ORIGIN })).toBe(200)
    expect(await rawGet({})).toBe(200)
    expect(await rawGet({ Origin: 'https://example.com' })).toBe(403)
    expect(await rawGet({ Origin: 'null' })).toBe(403)
    expect(await rawGet({ Host: 'evil.example.com' })).toBe(403)
  })

  it('no guarda nada que llegue desde otro origen', async () => {
    const response = await fetch(`${server.url}/api/v1/recordings`, {
      method: 'POST',
      headers: { Origin: 'https://example.com' },
      body: makeForm(makeMetadata(), makeWav()),
    })
    expect(response.status).toBe(403)
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
    await delay(50)
    await expectNothingStored()
  })

  it.each(['..%2F..%2Fetc', '%2e%2e', 'no-existe', crypto.randomUUID()])(
    'no encuentra el id %s',
    async (id) => {
      expect((await fetch(`${server.url}/api/v1/recordings/${id}`)).status).toBe(404)
      expect((await fetch(`${server.url}/api/v1/recordings/${id}/audio`)).status).toBe(404)
    },
  )
})

describe('catálogo', () => {
  it('está vacío al empezar y ordena las pruebas de más nueva a más antigua', async () => {
    expect(await getJson('/api/v1/recordings')).toEqual({ items: [], invalid: [] })
    const first = makeMetadata({ transcript: 'Primera' })
    const second = makeMetadata({ transcript: 'Segunda' })
    await save(server, first)
    await delay(5)
    await save(server, second)
    const catalog = (await getJson('/api/v1/recordings')) as Catalog
    expect(catalog.items.map((item) => item.transcriptPreview)).toEqual(['Segunda', 'Primera'])
  })

  it('separa las parejas incompletas o modificadas de las válidas', async () => {
    const ids = Array.from({ length: 4 }, () => crypto.randomUUID())
    const [valid = '', noAudio = '', cutAudio = '', editedText = ''] = ids
    for (const id of ids) expect((await save(server, makeMetadata({ id }))).status).toBe(201)
    await rm(path.join(recordingDir(noAudio), 'audio.wav'))
    await truncate(path.join(recordingDir(cutAudio), 'audio.wav'), 500)
    await writeFile(path.join(recordingDir(editedText), 'transcript.txt'), 'Texto corregido')

    const catalog = (await getJson('/api/v1/recordings')) as Catalog
    expect(catalog.items.map((item) => item.id)).toEqual([valid])
    expect(catalog.invalid.map((item) => item.name).sort()).toEqual(
      [noAudio, cutAudio, editedText].sort(),
    )
    expect((await fetch(`${server.url}/api/v1/recordings/${noAudio}/audio`)).status).toBe(500)
  })

  it('detecta cambios en el audio que no alteran su tamaño', async () => {
    const metadata = makeMetadata()
    const saved = (await (await save(server, metadata)).json()) as RecordingMetadata
    const store = new RecordingStore(server.dataDir, server.config.limits)
    expect(await store.verifyAudio(saved)).toBe(true)

    const file = path.join(recordingDir(metadata.id), 'audio.wav')
    const wav = await readFile(file)
    wav.writeFloatLE(0.9, 1058)
    await writeFile(file, wav)
    expect((await stat(file)).size).toBe(saved.audio.bytes)
    expect(await store.verifyAudio(saved)).toBe(false)
  })
})
