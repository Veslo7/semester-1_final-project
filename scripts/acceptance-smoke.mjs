import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHttpServer } from '../server/http.mjs'
import { StorageError } from '../server/errors.mjs'
import { JsonDataStore } from '../server/store.mjs'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const seedFile = path.join(projectRoot, 'data', 'seed.json')

async function startServer(dataDirectory) {
  const dataStore = new JsonDataStore({ dataDirectory, seedFile })
  await dataStore.initialize()

  const server = createHttpServer({ dataStore })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Не удалось определить порт тестового HTTP-сервера.')
  }

  return { dataStore, server, baseUrl: `http://127.0.0.1:${address.port}` }
}

async function stopServer(server) {
  if (!server.listening) return
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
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

async function postBooking(baseUrl, body, contentType = 'application/json') {
  return fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function verifySeedAndApiContract(baseUrl) {
  const itemsResponse = await fetch(`${baseUrl}/api/items`)
  const items = await itemsResponse.json()
  const bookings = await (await fetch(`${baseUrl}/api/bookings`)).json()

  assert.equal(itemsResponse.status, 200)
  assert.ok(items.length >= 12, 'seed должен содержать не менее 12 занятий')
  assert.deepEqual(
    new Set(items.map((item) => item.category)),
    new Set(['solo', 'partner', 'improvisation']),
  )
  assert.deepEqual(
    items.find((item) => item.id === 'item-a') && {
      capacity: items.find((item) => item.id === 'item-a').capacity,
      remaining: items.find((item) => item.id === 'item-a').remaining,
    },
    { capacity: 5, remaining: 5 },
  )
  assert.deepEqual(
    items.find((item) => item.id === 'item-b') && {
      capacity: items.find((item) => item.id === 'item-b').capacity,
      remaining: items.find((item) => item.id === 'item-b').remaining,
    },
    { capacity: 8, remaining: 8 },
  )
  assert.deepEqual(bookings, [])

  let response = await postBooking(baseUrl, '{}', 'text/plain')
  assert.equal(response.status, 415)
  assert.equal((await response.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE')

  response = await postBooking(baseUrl, '{broken-json')
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_JSON')

  for (const quantity of ['2', 0, 2.5, 4, 6]) {
    response = await postBooking(baseUrl, bookingInput('item-a', quantity))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error.code, 'VALIDATION_ERROR')
  }

  response = await postBooking(baseUrl, { ...bookingInput('item-a', 1), unexpected: true })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'VALIDATION_ERROR')

  response = await postBooking(baseUrl, bookingInput('unknown-item', 1))
  assert.equal(response.status, 404)
  assert.equal((await response.json()).error.code, 'NOT_FOUND')

  response = await fetch(`${baseUrl}/api/bookings/not-a-real-booking`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'active' }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'VALIDATION_ERROR')

  response = await fetch(`${baseUrl}/api/items`, { method: 'POST' })
  assert.equal(response.status, 405)

  response = await fetch(`${baseUrl}/api/bookings`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), [])
}

async function verifyCapacityAndPersistence(context, dataDirectory) {
  const { baseUrl, server } = context

  const firstResponse = await postBooking(baseUrl, bookingInput('item-a', 3))
  assert.equal(firstResponse.status, 201)
  const firstBooking = await firstResponse.json()
  let item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
  assert.equal(item.remaining, 2)

  const secondResponse = await postBooking(baseUrl, bookingInput('item-a', 2))
  assert.equal(secondResponse.status, 201)
  const secondBooking = await secondResponse.json()
  item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
  assert.equal(item.remaining, 0)

  const overflowResponse = await postBooking(baseUrl, bookingInput('item-a', 1))
  assert.equal(overflowResponse.status, 409)
  assert.equal((await overflowResponse.json()).error.code, 'CAPACITY_EXCEEDED')
  item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
  assert.equal(item.remaining, 0)
  assert.equal((await (await fetch(`${baseUrl}/api/bookings`)).json()).length, 2)

  const otherItemResponse = await postBooking(baseUrl, bookingInput('item-b', 3))
  assert.equal(otherItemResponse.status, 201)
  const otherItemBooking = await otherItemResponse.json()
  item = await (await fetch(`${baseUrl}/api/items/item-b`)).json()
  assert.equal(item.remaining, 5)

  const cancelUrl = `${baseUrl}/api/bookings/${firstBooking.id}`
  const cancellationBody = JSON.stringify({ status: 'cancelled' })
  const cancelledResponse = await fetch(cancelUrl, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: cancellationBody,
  })
  assert.equal(cancelledResponse.status, 200)
  assert.equal((await cancelledResponse.json()).status, 'cancelled')
  item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
  assert.equal(item.remaining, 3)

  const repeatedCancellation = await fetch(cancelUrl, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: cancellationBody,
  })
  assert.equal(repeatedCancellation.status, 200)
  assert.equal((await repeatedCancellation.json()).status, 'cancelled')
  item = await (await fetch(`${baseUrl}/api/items/item-a`)).json()
  assert.equal(item.remaining, 3)

  const thirdResponse = await postBooking(baseUrl, bookingInput('item-a', 1))
  assert.equal(thirdResponse.status, 201)
  const thirdBooking = await thirdResponse.json()

  const items = await (await fetch(`${baseUrl}/api/items`)).json()
  const bookings = await (await fetch(`${baseUrl}/api/bookings`)).json()
  assert.equal(bookings.length, 4)
  assert.equal(bookings.filter((booking) => booking.status === 'active').length, 3)
  assert.equal(bookings.filter((booking) => booking.status === 'cancelled').length, 1)
  assert.equal(items.find((item) => item.id === 'item-a').remaining, 2)
  assert.equal(items.find((item) => item.id === 'item-b').remaining, 5)

  const expectedIds = [firstBooking.id, secondBooking.id, otherItemBooking.id, thirdBooking.id]
  assert.ok(expectedIds.every((id) => bookings.some((booking) => booking.id === id)))

  await stopServer(server)
  const restartedContext = await startServer(dataDirectory)
  const restartedBookings = await (await fetch(`${restartedContext.baseUrl}/api/bookings`)).json()
  const restartedItems = await (await fetch(`${restartedContext.baseUrl}/api/items`)).json()
  assert.equal(restartedBookings.length, 4)
  assert.equal(restartedItems.find((item) => item.id === 'item-a').remaining, 2)
  assert.equal(restartedItems.find((item) => item.id === 'item-b').remaining, 5)

  const markupLikeComment = '<b>пример</b>'
  const commentResponse = await postBooking(restartedContext.baseUrl, {
    ...bookingInput('item-c', 1),
    comment: markupLikeComment,
  })
  assert.equal(commentResponse.status, 201)
  assert.equal((await commentResponse.json()).comment, markupLikeComment)

  return restartedContext
}

async function verifyStorageFailures(rootDirectory) {
  const context = await startServer(path.join(rootDirectory, 'storage-errors'))
  const originalRead = context.dataStore.readDatabase.bind(context.dataStore)
  context.dataStore.readDatabase = async () => {
    throw new StorageError('Имитированный отказ чтения.')
  }

  let response = await fetch(`${context.baseUrl}/api/items`)
  assert.equal(response.status, 500)
  assert.equal((await response.json()).error.code, 'STORAGE_ERROR')
  context.dataStore.readDatabase = originalRead

  const originalWrite = context.dataStore.writeDatabase.bind(context.dataStore)
  context.dataStore.writeDatabase = async () => {
    throw new StorageError('Имитированный отказ записи.')
  }
  response = await postBooking(context.baseUrl, bookingInput('item-a', 1))
  assert.equal(response.status, 500)
  assert.equal((await response.json()).error.code, 'STORAGE_ERROR')
  context.dataStore.writeDatabase = originalWrite

  assert.deepEqual(await (await fetch(`${context.baseUrl}/api/bookings`)).json(), [])
  await stopServer(context.server)

  const corruptDirectory = path.join(rootDirectory, 'corrupt-storage')
  const corruptStore = new JsonDataStore({ dataDirectory: corruptDirectory, seedFile })
  await mkdir(corruptDirectory, { recursive: true })
  const databaseFile = path.join(corruptDirectory, 'database.json')
  const damagedContent = '{invalid-existing-database'
  await writeFile(databaseFile, damagedContent, 'utf8')

  await assert.rejects(() => corruptStore.initialize(), StorageError)
  assert.equal(await readFile(databaseFile, 'utf8'), damagedContent)
}

const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'dance-space-acceptance-'))
let activeServer
try {
  const dataDirectory = path.join(temporaryRoot, 'main-data')
  activeServer = await startServer(dataDirectory)
  await verifySeedAndApiContract(activeServer.baseUrl)
  activeServer = await verifyCapacityAndPersistence(activeServer, dataDirectory)
  await verifyStorageFailures(temporaryRoot)
  console.log(
    'PASS: S01, S06, S10 и S12; S13 API comment round-trip — HTTP API, лимиты, повторная отмена, перезапуск, ошибки JSON-хранилища.',
  )
} finally {
  if (activeServer) await stopServer(activeServer.server)
  await rm(temporaryRoot, { recursive: true, force: true })
}
