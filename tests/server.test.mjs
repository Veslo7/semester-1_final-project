import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHttpServer } from '../server/http.mjs'
import { StorageError } from '../server/errors.mjs'
import { JsonDataStore } from '../server/store.mjs'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const seedFile = path.join(projectRoot, 'data', 'seed.json')

let temporaryDirectory
let dataStore
let server
let baseUrl

async function startTestServer() {
  dataStore = new JsonDataStore({ dataDirectory: temporaryDirectory, seedFile })
  await dataStore.initialize()
  server = createHttpServer({ dataStore })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  baseUrl = `http://127.0.0.1:${address.port}`
}

async function stopTestServer() {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
  server = undefined
}

function bookingInput(itemId, quantity) {
  return {
    itemId,
    name: 'Анна Смирнова',
    email: 'anna@example.com',
    quantity,
    comment: '',
  }
}

async function createBooking(itemId, quantity) {
  return fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bookingInput(itemId, quantity)),
  })
}

beforeEach(async () => {
  temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'dance-space-test-'))
  await startTestServer()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await stopTestServer()
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
})

describe('HTTP API: каталог и бронирования', () => {
  it('инициализирует seed и возвращает актуальные остатки', async () => {
    const itemsResponse = await fetch(`${baseUrl}/api/items`)
    const items = await itemsResponse.json()
    const bookingsResponse = await fetch(`${baseUrl}/api/bookings`)
    const bookings = await bookingsResponse.json()

    expect(itemsResponse.status).toBe(200)
    expect(items).toHaveLength(12)
    expect(new Set(items.map((item) => item.category))).toEqual(
      new Set(['solo', 'partner', 'improvisation']),
    )
    expect(items.find((item) => item.id === 'item-a')).toMatchObject({ capacity: 5, remaining: 5 })
    expect(items.find((item) => item.id === 'item-b')).toMatchObject({ capacity: 8, remaining: 8 })
    expect(bookingsResponse.status).toBe(200)
    expect(bookings).toEqual([])

    const itemResponse = await fetch(`${baseUrl}/api/items/item-a`)
    expect(itemResponse.status).toBe(200)
    expect(await itemResponse.json()).toMatchObject({ id: 'item-a', remaining: 5 })
  })

  it(
    'проходит контрольную последовательность S06 и сохраняет данные после перезапуска',
    async () => {
      const first = await createBooking('item-a', 4)
      const bookingA1 = await first.json()
      expect(first.status).toBe(201)

      const second = await createBooking('item-a', 1)
      const bookingA2 = await second.json()
      expect(second.status).toBe(201)

      const overflow = await createBooking('item-a', 1)
      expect(overflow.status).toBe(409)
      expect(await overflow.json()).toMatchObject({
        error: { code: 'CAPACITY_EXCEEDED' },
      })

      const bookingB = await createBooking('item-b', 3)
      expect(bookingB.status).toBe(201)

      const cancelUrl = `${baseUrl}/api/bookings/${bookingA1.id}`
      const cancelled = await fetch(cancelUrl, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      })
      expect(cancelled.status).toBe(200)
      expect(await cancelled.json()).toMatchObject({ id: bookingA1.id, status: 'cancelled' })

      const cancelAgain = await fetch(cancelUrl, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      })
      expect(cancelAgain.status).toBe(200)
      expect(await cancelAgain.json()).toMatchObject({ id: bookingA1.id, status: 'cancelled' })

      const third = await createBooking('item-a', 2)
      expect(third.status).toBe(201)

      const itemsResponse = await fetch(`${baseUrl}/api/items`)
      const items = await itemsResponse.json()
      expect(items.find((item) => item.id === 'item-a').remaining).toBe(2)
      expect(items.find((item) => item.id === 'item-b').remaining).toBe(5)

      const savedBookings = await (await fetch(`${baseUrl}/api/bookings`)).json()
      expect(savedBookings).toHaveLength(4)
      expect(savedBookings.filter((booking) => booking.status === 'active')).toHaveLength(3)
      expect(savedBookings.filter((booking) => booking.status === 'cancelled')).toHaveLength(1)
      expect(savedBookings.some((booking) => booking.id === bookingA2.id)).toBe(true)

      await stopTestServer()
      await startTestServer()

      const persistedItems = await (await fetch(`${baseUrl}/api/items`)).json()
      const persistedBookings = await (await fetch(`${baseUrl}/api/bookings`)).json()
      expect(persistedItems.find((item) => item.id === 'item-a').remaining).toBe(2)
      expect(persistedItems.find((item) => item.id === 'item-b').remaining).toBe(5)
      expect(persistedBookings).toHaveLength(4)
    },
  )

  it('последовательно обрабатывает конкурирующие POST и не допускает переполнения', async () => {
    const responses = await Promise.all([
      createBooking('item-a', 4),
      createBooking('item-a', 4),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
    const bookings = await (await fetch(`${baseUrl}/api/bookings`)).json()
    const item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
    expect(bookings).toHaveLength(1)
    expect(item.remaining).toBe(1)
  })

  it('возвращает контрактные ошибки JSON, Content-Type, метода и маршрута', async () => {
    const wrongType = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    })
    expect(wrongType.status).toBe(415)
    expect(await wrongType.json()).toMatchObject({ error: { code: 'UNSUPPORTED_MEDIA_TYPE' } })

    const invalidJson = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{broken',
    })
    expect(invalidJson.status).toBe(400)
    expect(await invalidJson.json()).toMatchObject({ error: { code: 'INVALID_JSON' } })

    const invalidType = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(bookingInput('item-a', '2')),
    })
    expect(invalidType.status).toBe(400)
    expect(await invalidType.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })

    const wrongMethod = await fetch(`${baseUrl}/api/items`, { method: 'POST' })
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('GET')

    const unknownRoute = await fetch(`${baseUrl}/api/unknown`)
    expect(unknownRoute.status).toBe(404)
    expect(await unknownRoute.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })

    const before = await (await fetch(`${baseUrl}/api/bookings`)).json()
    expect(before).toHaveLength(0)
  })

  it('возвращает 404 для неизвестного занятия или бронирования', async () => {
    const unknownItem = await fetch(`${baseUrl}/api/items/not-a-real-item`)
    expect(unknownItem.status).toBe(404)

    const unknownBooking = await fetch(`${baseUrl}/api/bookings/not-a-real-booking`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    })
    expect(unknownBooking.status).toBe(404)
  })

  it('не подтверждает создание бронирования, если запись файла завершилась ошибкой', async () => {
    vi.spyOn(dataStore, 'writeDatabase').mockRejectedValue(
      new StorageError('Имитированный отказ записи.'),
    )

    const response = await createBooking('item-a', 1)
    expect(response.status).toBe(500)
    expect(await response.json()).toMatchObject({ error: { code: 'STORAGE_ERROR' } })

    vi.restoreAllMocks()
    const bookings = await (await fetch(`${baseUrl}/api/bookings`)).json()
    expect(bookings).toEqual([])
  })
})

describe('JSON-хранилище', () => {
  it('не перезаписывает существующий файл при повторной инициализации', async () => {
    await createBooking('item-a', 1)
    const originalDatabase = await readFile(path.join(temporaryDirectory, 'database.json'), 'utf8')

    const secondStore = new JsonDataStore({ dataDirectory: temporaryDirectory, seedFile })
    await secondStore.initialize()

    const currentDatabase = await readFile(path.join(temporaryDirectory, 'database.json'), 'utf8')
    expect(currentDatabase).toBe(originalDatabase)
  })

  it('не заменяет повреждённый существующий файл seed-данными', async () => {
    const databasePath = path.join(temporaryDirectory, 'database.json')
    await writeFile(databasePath, '{invalid json', 'utf8')

    const corruptedBefore = await readFile(databasePath, 'utf8')
    const secondStore = new JsonDataStore({ dataDirectory: temporaryDirectory, seedFile })

    await expect(secondStore.initialize()).rejects.toBeInstanceOf(StorageError)
    expect(await readFile(databasePath, 'utf8')).toBe(corruptedBefore)
  })

  it('сбрасывает каталог и очищает бронирования только через явный seed', async () => {
    await createBooking('item-a', 2)
    await stopTestServer()
    await dataStore.resetFromSeed()

    const items = await dataStore.getItems()
    const bookings = await dataStore.getBookings()
    expect(bookings).toEqual([])
    expect(items.find((item) => item.id === 'item-a').remaining).toBe(5)
  })
})
