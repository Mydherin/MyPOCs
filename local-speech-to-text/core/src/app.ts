import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import type { Config } from './config.ts'
import { AppError, hasCode } from './errors.ts'
import { AUDIO_FILE, newRecordingSchema, type NewRecording } from './schema.ts'
import { RecordingStore, type StagedAudio } from './store.ts'

const MULTIPART_OVERHEAD_BYTES = 64 * 1024

function parseMetadata(value: unknown): NewRecording {
  let json: unknown = value
  if (typeof value === 'string') {
    try {
      json = JSON.parse(value)
    } catch {
      throw new AppError(400, 'INVALID_METADATA', 'El campo «metadata» no es un JSON válido.')
    }
  }
  const result = newRecordingSchema.safeParse(json)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new AppError(
      400,
      'INVALID_METADATA',
      `Datos no válidos en «${issue?.path.join('.') || 'metadata'}»: ${issue?.message ?? ''}`,
    )
  }
  return result.data
}

function hostnameOf(host: string | undefined): string | undefined {
  const url = `http://${host ?? ''}`
  return URL.canParse(url) ? new URL(url).hostname : undefined
}

function urlHostname(host: string): string {
  return host.includes(':') ? `[${host}]` : host
}

export async function buildApp(
  config: Config,
  options: { logger?: boolean } = {},
): Promise<FastifyInstance> {
  const { limits, allowedOrigins } = config
  const store = new RecordingStore(config.dataDir, limits)
  await store.init()

  // El JSON puede ocupar hasta seis veces el texto, por los escapes \uXXXX.
  const maxMetadataBytes = limits.maxTranscriptBytes * 6 + MULTIPART_OVERHEAD_BYTES
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: limits.maxAudioBytes + maxMetadataBytes + MULTIPART_OVERHEAD_BYTES,
  })

  // Comprobar Host evita el DNS rebinding. Comprobar Origin rechaza la petición antes de
  // procesarla: CORS, por sí solo, solo impide leer la respuesta.
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', urlHostname(config.host)])
  app.addHook('onRequest', async (request, reply) => {
    void reply.header('Cross-Origin-Resource-Policy', 'same-origin')
    void reply.header('X-Content-Type-Options', 'nosniff')
    void reply.header('Cache-Control', 'no-store')
    const hostname = hostnameOf(request.headers.host)
    if (!hostname || !allowedHosts.has(hostname)) {
      throw new AppError(403, 'HOST_NOT_ALLOWED', 'Host no permitido.')
    }
    const { origin } = request.headers
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Origen no permitido.')
    }
  })

  await app.register(cors, { origin: allowedOrigins, methods: ['GET', 'HEAD', 'POST'] })
  await app.register(multipart, {
    throwFileSizeLimit: true,
    limits: {
      fields: 1,
      files: 1,
      parts: 2,
      fieldSize: maxMetadataBytes,
      fileSize: limits.maxAudioBytes,
    },
  })
  await app.register(fastifyStatic, { root: config.dataDir, serve: false })

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ code: error.code, message: error.message })
    }
    if (hasCode(error, 'ENOSPC', 'EDQUOT')) {
      return reply
        .code(507)
        .send({ code: 'DISK_FULL', message: 'No queda espacio en el disco para guardar la prueba.' })
    }
    if (hasCode(error, 'FST_REQ_FILE_TOO_LARGE', 'FST_ERR_CTP_BODY_TOO_LARGE')) {
      return reply
        .code(413)
        .send({ code: 'AUDIO_TOO_LARGE', message: 'El audio supera el tamaño máximo.' })
    }
    const status =
      error instanceof Error && 'statusCode' in error ? Number(error.statusCode) : 500
    if (status >= 400 && status < 500) {
      return reply
        .code(status)
        .send({ code: 'INVALID_REQUEST', message: 'La petición no es válida.' })
    }
    request.log.error(error)
    return reply
      .code(500)
      .send({ code: 'INTERNAL_ERROR', message: 'Se ha producido un error interno en el core.' })
  })
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ code: 'NOT_FOUND', message: 'La ruta no existe.' }),
  )

  async function receive(
    request: FastifyRequest,
    onStaged: (audio: StagedAudio) => void,
  ): Promise<{ metadata: NewRecording; audio: StagedAudio }> {
    let metadata: NewRecording | undefined
    let audio: StagedAudio | undefined
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        // Se exigen primero los metadatos para no escribir audio de peticiones no válidas.
        if (part.fieldname !== 'audio' || !metadata || audio) {
          throw new AppError(
            400,
            'INVALID_REQUEST',
            'Se esperaba «metadata» y, después, un único «audio».',
          )
        }
        audio = await store.stageAudio(part.file)
        onStaged(audio)
        if (part.file.truncated) {
          throw new AppError(413, 'AUDIO_TOO_LARGE', 'El audio supera el tamaño máximo.')
        }
      } else {
        if (part.fieldname !== 'metadata' || part.valueTruncated) {
          throw new AppError(400, 'INVALID_METADATA', 'El campo «metadata» no es válido.')
        }
        metadata = parseMetadata(part.value)
      }
    }
    if (!metadata || !audio) {
      throw new AppError(400, 'INVALID_REQUEST', 'Faltan los metadatos o el audio.')
    }
    return { metadata, audio }
  }

  app.get('/api/v1/config', () => ({ limits }))

  app.get('/api/v1/recordings', () => store.list())

  app.get<{ Params: { id: string } }>('/api/v1/recordings/:id', async (request) => {
    const { recording, transcript } = await store.get(request.params.id)
    return { ...recording, transcriptText: transcript }
  })

  app.get<{ Params: { id: string } }>('/api/v1/recordings/:id/audio', async (request, reply) => {
    const dir = await store.directoryOf(request.params.id)
    return reply.type('audio/wav').sendFile(AUDIO_FILE, dir, { cacheControl: false })
  })

  app.post('/api/v1/recordings', async (request, reply) => {
    let staged: StagedAudio | undefined
    let result: Awaited<ReturnType<RecordingStore['commit']>>
    try {
      const { metadata, audio } = await receive(request, (value) => {
        staged = value
      })
      result = await store.commit(audio, metadata)
    } finally {
      // Si se publicó, la carpeta ya no está en `staging/` y esto no hace nada.
      if (staged) await store.discard(staged)
    }
    return reply.code(result.created ? 201 : 200).send(result.recording)
  })

  return app
}
