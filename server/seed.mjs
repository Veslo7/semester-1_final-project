import { createDataStore } from './runtime.mjs'

try {
  const dataStore = createDataStore()
  await dataStore.resetFromSeed()
  console.log('Учебный каталог восстановлен, список бронирований очищен.')
  console.log(`Data file: ${dataStore.databaseFile}`)
} catch (error) {
  console.error('Не удалось выполнить seed:', error)
  process.exitCode = 1
}
