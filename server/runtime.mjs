import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHttpServer, assertStaticDirectoryExists } from './http.mjs'
import { JsonDataStore } from './store.mjs'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function createDataStore() {
  const dataDirectory = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(projectRoot, '.runtime')

  return new JsonDataStore({
    dataDirectory,
    seedFile: path.join(projectRoot, 'data', 'seed.json'),
  })
}

export async function startApplication({ staticFiles = false } = {}) {
  const dataStore = createDataStore()
  await dataStore.initialize()

  const staticDirectory = staticFiles ? path.join(projectRoot, 'dist') : null
  if (staticDirectory) {
    await assertStaticDirectoryExists(staticDirectory)
  }

  const server = createHttpServer({ dataStore, staticDirectory })
  const port = Number(process.env.PORT ?? (staticFiles ? 3000 : 3001))
  const host = process.env.HOST ?? '0.0.0.0'

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 0 до 65535.')
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })

  const address = server.address()
  const actualPort = address && typeof address === 'object' ? address.port : port
  console.log(`Dance Space server listening at http://${host}:${actualPort}`)
  console.log(`Data file: ${path.join(dataStore.dataDirectory, 'database.json')}`)

  const shutdown = () => {
    server.close((error) => {
      if (error) {
        console.error('Ошибка при остановке сервера:', error)
        process.exitCode = 1
      }
    })
  }

  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)

  return server
}
