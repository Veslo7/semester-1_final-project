import { startApplication } from './runtime.mjs'

try {
  await startApplication()
} catch (error) {
  console.error('Не удалось запустить API-сервер разработки:', error)
  process.exitCode = 1
}
