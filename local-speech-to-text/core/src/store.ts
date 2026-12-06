import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Limits } from './config.ts'
import { AppError, hasCode } from './errors.ts'
import {
  AUDIO_FILE,
  METADATA_FILE,
  SCHEMA_VERSION,
  TRANSCRIPT_FILE,
  recordingIdSchema,
  recordingMetadataSchema,
  type NewRecording,
  type RecordingMetadata,
} from './schema.ts'
import { inspectWav } from './wav.ts'

const STALE_STAGING_MS = 60 * 60 * 1000
const PREVIEW_CHARACTERS = 200

export interface StagedAudio {
  dir: string
  bytes: number
  sha256: string
}

export interface CatalogItem extends RecordingMetadata {
  transcriptPreview: string
}

export interface Catalog {
  items: CatalogItem[]
  /** Carpetas que no forman una pareja válida. No se ofrecen como pruebas. */
  invalid: { name: string; reason: string }[]
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function notFound(): AppError {
  return new AppError(404, 'NOT_FOUND', 'La prueba no existe.')
}

async function syncDirectory(dir: string): Promise<void> {
  // Windows no permite sincronizar carpetas.
  if (process.platform === 'win32') return
  const handle = await open(dir, 'r')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/**
 * Catálogo en disco. Cada prueba es una carpeta con el audio, la transcripción y los
 * metadatos. Se prepara entera en `staging/` y se publica con un único `rename`, que es
 * atómico: en `recordings/` nunca aparece una prueba a medias.
 */
export class RecordingStore {
  private readonly recordingsDir: string
  private readonly stagingDir: string
  private readonly limits: Limits

  constructor(dataDir: string, limits: Limits) {
    this.recordingsDir = path.join(dataDir, 'recordings')
    this.stagingDir = path.join(dataDir, 'staging')
    this.limits = limits
  }

  async init(): Promise<void> {
    await mkdir(this.recordingsDir, { recursive: true, mode: 0o700 })
    await mkdir(this.stagingDir, { recursive: true, mode: 0o700 })
    // Restos de un cierre inesperado. Se respetan los recientes por si hay otro proceso.
    for (const name of await readdir(this.stagingDir)) {
      if (!recordingIdSchema.safeParse(name).success) continue
      const dir = path.join(this.stagingDir, name)
      const { mtimeMs } = await stat(dir)
      if (Date.now() - mtimeMs > STALE_STAGING_MS) await rm(dir, { recursive: true, force: true })
    }
  }

  /** Escribe el audio en `staging/`. Quien llama debe llamar después a `discard`. */
  async stageAudio(source: Readable): Promise<StagedAudio> {
    const dir = path.join(this.stagingDir, randomUUID())
    await mkdir(dir, { mode: 0o700 })
    const hash = createHash('sha256')
    let bytes = 0
    const maxBytes = this.limits.maxAudioBytes
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length
        if (bytes > maxBytes) {
          callback(new AppError(413, 'AUDIO_TOO_LARGE', 'El audio supera el tamaño máximo.'))
          return
        }
        hash.update(chunk)
        callback(null, chunk)
      },
    })
    try {
      await pipeline(
        source,
        meter,
        // `flush` sincroniza el archivo con el disco antes de cerrarlo.
        createWriteStream(path.join(dir, AUDIO_FILE), { flags: 'wx', mode: 0o600, flush: true }),
      )
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
    return { dir, bytes, sha256: hash.digest('hex') }
  }

  async discard(staged: StagedAudio): Promise<void> {
    await rm(staged.dir, { recursive: true, force: true })
  }

  /**
   * Publica la pareja. Repetir la misma petición no crea duplicados: si ya se guardó
   * con el mismo contenido, devuelve la prueba existente.
   */
  async commit(
    staged: StagedAudio,
    input: NewRecording,
  ): Promise<{ recording: RecordingMetadata; created: boolean }> {
    const transcript = Buffer.from(input.transcript, 'utf8')
    if (transcript.length > this.limits.maxTranscriptBytes) {
      throw new AppError(413, 'TRANSCRIPT_TOO_LARGE', 'La transcripción supera el tamaño máximo.')
    }

    const audioFile = await open(path.join(staged.dir, AUDIO_FILE), 'r')
    const wav = await inspectWav(audioFile, staged.bytes).finally(() => audioFile.close())
    if (wav.frames !== input.capture.capturedFrames) {
      throw new AppError(
        422,
        'AUDIO_MISMATCH',
        'El audio recibido no tiene todas las muestras capturadas.',
      )
    }
    const durationSeconds = wav.frames / wav.sampleRate
    if (durationSeconds > this.limits.maxDurationSeconds) {
      throw new AppError(413, 'AUDIO_TOO_LONG', 'El audio supera la duración máxima.')
    }

    const recording: RecordingMetadata = {
      schemaVersion: SCHEMA_VERSION,
      id: input.id,
      createdAt: new Date().toISOString(),
      context: input.context,
      transcript: {
        file: TRANSCRIPT_FILE,
        source: 'claude',
        encoding: 'utf-8',
        bytes: transcript.length,
        sha256: sha256(transcript),
      },
      audio: {
        file: AUDIO_FILE,
        container: 'wav',
        codec: 'pcm_f32le',
        sampleRate: wav.sampleRate,
        channels: wav.channels,
        bitsPerSample: 32,
        frames: wav.frames,
        durationSeconds,
        bytes: staged.bytes,
        sha256: staged.sha256,
      },
      capture: input.capture,
    }

    await this.writeSynced(staged.dir, TRANSCRIPT_FILE, transcript)
    await this.writeSynced(
      staged.dir,
      METADATA_FILE,
      Buffer.from(`${JSON.stringify(recording, null, 2)}\n`, 'utf8'),
    )
    await syncDirectory(staged.dir)

    const target = path.join(this.recordingsDir, input.id)
    const existing = await this.findExisting(input.id)
    if (existing) return { recording: this.assertSame(existing, recording), created: false }
    try {
      await rename(staged.dir, target)
    } catch (error) {
      // Otra petición con el mismo id ha terminado antes.
      if (!hasCode(error, 'ENOTEMPTY', 'EEXIST', 'EPERM')) throw error
      const winner = await this.findExisting(input.id)
      if (!winner) throw error
      return { recording: this.assertSame(winner, recording), created: false }
    }
    await syncDirectory(this.recordingsDir)
    return { recording, created: true }
  }

  async list(): Promise<Catalog> {
    const catalog: Catalog = { items: [], invalid: [] }
    const entries = await readdir(this.recordingsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      try {
        if (!entry.isDirectory()) throw new Error('No es una carpeta')
        const { recording, transcript } = await this.get(entry.name)
        catalog.items.push({
          ...recording,
          transcriptPreview: Array.from(transcript.slice(0, PREVIEW_CHARACTERS * 2))
            .slice(0, PREVIEW_CHARACTERS)
            .join(''),
        })
      } catch (error) {
        catalog.invalid.push({
          name: entry.name,
          reason: error instanceof Error ? error.message : 'Error desconocido',
        })
      }
    }
    catalog.items.sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    )
    return catalog
  }

  /** Lee una prueba y comprueba que está completa. No recalcula el hash del audio. */
  async get(id: string): Promise<{ recording: RecordingMetadata; transcript: string }> {
    if (!recordingIdSchema.safeParse(id).success) throw notFound()
    const dir = path.join(this.recordingsDir, id)
    try {
      await stat(dir)
    } catch (error) {
      if (hasCode(error, 'ENOENT')) throw notFound()
      throw error
    }

    const corrupt = (reason: string) =>
      new AppError(500, 'CORRUPT_RECORDING', `La prueba está dañada: ${reason}.`)
    let recording: RecordingMetadata
    let transcript: Buffer
    let audioBytes: number
    try {
      recording = recordingMetadataSchema.parse(
        JSON.parse(await readFile(path.join(dir, METADATA_FILE), 'utf8')),
      )
      transcript = await readFile(path.join(dir, TRANSCRIPT_FILE))
      audioBytes = (await stat(path.join(dir, AUDIO_FILE))).size
    } catch (error) {
      if (hasCode(error, 'EMFILE', 'ENFILE', 'EACCES', 'EIO')) throw error
      throw corrupt('faltan archivos o los metadatos no son válidos')
    }
    if (recording.id !== id) throw corrupt('el identificador no coincide con la carpeta')
    if (sha256(transcript) !== recording.transcript.sha256) throw corrupt('la transcripción ha cambiado')
    if (audioBytes !== recording.audio.bytes) throw corrupt('el tamaño del audio ha cambiado')
    return { recording, transcript: transcript.toString('utf8') }
  }

  /** Carpeta de una prueba válida, para servir su audio. */
  async directoryOf(id: string): Promise<string> {
    await this.get(id)
    return path.join(this.recordingsDir, id)
  }

  /** Recalcula también el hash del audio. */
  async verifyAudio(recording: RecordingMetadata): Promise<boolean> {
    const hash = createHash('sha256')
    await pipeline(
      createReadStream(path.join(this.recordingsDir, recording.id, AUDIO_FILE)),
      hash,
    )
    return hash.digest('hex') === recording.audio.sha256
  }

  private async findExisting(id: string): Promise<RecordingMetadata | undefined> {
    try {
      return (await this.get(id)).recording
    } catch (error) {
      if (error instanceof AppError && error.code === 'NOT_FOUND') return undefined
      throw error
    }
  }

  private assertSame(existing: RecordingMetadata, retry: RecordingMetadata): RecordingMetadata {
    const same =
      existing.audio.sha256 === retry.audio.sha256 &&
      existing.transcript.sha256 === retry.transcript.sha256 &&
      existing.context.project === retry.context.project &&
      existing.context.gitBranch === retry.context.gitBranch
    if (!same) {
      throw new AppError(409, 'ID_CONFLICT', 'Esta prueba ya se guardó con otro contenido.')
    }
    return existing
  }

  private async writeSynced(dir: string, name: string, data: Buffer): Promise<void> {
    const file = await open(path.join(dir, name), 'wx', 0o600)
    try {
      await file.writeFile(data)
      await file.sync()
    } finally {
      await file.close()
    }
  }
}
