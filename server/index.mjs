import { startApplication } from './runtime.mjs'

try {
  await startApplication({ staticFiles: true })
} catch (error) {
  console.error('Не удалось запустить приложение:', error)
  process.exitCode = 1
}
