/** Comprueba todo el catálogo, incluidos los hashes de los audios. */
import { loadConfig } from './config.ts'
import { RecordingStore } from './store.ts'

const config = loadConfig()
const store = new RecordingStore(config.dataDir, config.limits)
await store.init()
const { items, invalid } = await store.list()

const problems = invalid.map(({ name, reason }) => `${name}: ${reason}`)
for (const item of items) {
  if (!(await store.verifyAudio(item))) problems.push(`${item.id}: el audio ha cambiado`)
}

console.log(`${config.dataDir}: ${items.length + invalid.length} pruebas, ${problems.length} con problemas`)
for (const problem of problems) console.error(`- ${problem}`)
if (problems.length > 0) process.exitCode = 1
