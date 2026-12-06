import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'

describe('configuración', () => {
  it('por defecto solo escucha en localhost y acepta la SPA local', () => {
    expect(loadConfig({})).toMatchObject({
      host: '127.0.0.1',
      port: 4100,
      allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    })
    expect(loadConfig({}).dataDir).toMatch(/core[\\/]data$/)
  })

  it('rechaza puertos y orígenes no válidos', () => {
    expect(() => loadConfig({ CORE_PORT: 'abc' })).toThrow('CORE_PORT')
    expect(() => loadConfig({ CORE_ALLOWED_ORIGINS: '*' })).toThrow('CORE_ALLOWED_ORIGINS')
    expect(() => loadConfig({ CORE_ALLOWED_ORIGINS: 'http://localhost:5173/' })).toThrow()
  })
})
