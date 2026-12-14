import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

const projectDirectory = fileURLToPath(new URL('../', import.meta.url))
const projectName = `dance-space-smoke-${randomUUID().slice(0, 8)}`

function runCompose(args, extraEnvironment = {}) {
  const result = spawnSync(
    'docker',
    ['compose', '-p', projectName, '-f', 'docker-compose.yml', ...args],
    {
      cwd: projectDirectory,
      env: { ...process.env, ...extraEnvironment },
      encoding: 'utf8',
      stdio: 'inherit',
    },
  )

  if (result.error) {
    throw new Error(`Не удалось запустить Docker Compose: ${result.error.message}`, {
      cause: result.error,
    })
  }

  if (result.status !== 0) {
    throw new Error(
      `Команда docker compose ${args.join(' ')} завершилась с кодом ${result.status}.`,
    )
  }
}

async function getAvailablePort() {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    await new Promise((resolve) => server.close(resolve))
    throw new Error('Не удалось определить свободный локальный порт.')
  }

  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
  return address.port
}

async function waitForResponse(url) {
  let lastError

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return response
      lastError = new Error(`HTTP ${response.status} для ${url}`)
    } catch (error) {
      lastError = error
    }

    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  throw new Error(`Контейнер не стал доступен: ${url}`, { cause: lastError })
}

async function verifyRunningApplication(baseUrl) {
  const pageResponse = await waitForResponse(`${baseUrl}/`)
  assert.match(await pageResponse.text(), /<html/i, 'Сервер должен отдавать собранный index.html.')

  const illustrationResponse = await waitForResponse(`${baseUrl}/dance-illustration.svg`)
  assert.match(
    illustrationResponse.headers.get('content-type') ?? '',
    /image\/svg\+xml/i,
    'Собственный SVG должен работать в production-сборке.',
  )

  const itemsResponse = await waitForResponse(`${baseUrl}/api/items`)
  const items = await itemsResponse.json()
  assert.ok(
    Array.isArray(items) && items.length >= 12,
    'Seed должен содержать не менее 12 занятий.',
  )
  assert.equal(
    items.find((item) => item.id === 'item-a')?.remaining,
    5,
    'Новое хранилище должно инициализироваться из seed.',
  )
}

const port = await getAvailablePort()
const baseUrl = `http://127.0.0.1:${port}`
const composeEnvironment = { APP_PORT: String(port) }
let mainOperationFailed = false

try {
  runCompose(['up', '--build', '--detach'], composeEnvironment)
  await verifyRunningApplication(baseUrl)

  const createResponse = await fetch(`${baseUrl}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      itemId: 'item-a',
      name: 'Проверка Docker',
      email: 'docker-smoke@example.test',
      quantity: 1,
      comment: 'Проверка сохранения named volume после пересоздания контейнера.',
    }),
  })
  assert.equal(createResponse.status, 201, 'API должен создавать заявку в контейнере.')

  runCompose(['down'], composeEnvironment)
  runCompose(['up', '--detach'], composeEnvironment)

  const bookingsResponse = await waitForResponse(`${baseUrl}/api/bookings`)
  const bookings = await bookingsResponse.json()
  assert.equal(bookings.length, 1, 'Заявка должна сохраниться после пересоздания контейнера.')
  assert.equal(bookings[0].status, 'active')

  const persistedItemsResponse = await waitForResponse(`${baseUrl}/api/items`)
  const persistedItems = await persistedItemsResponse.json()
  assert.equal(
    persistedItems.find((item) => item.id === 'item-a')?.remaining,
    4,
    'Остаток мест должен учитывать сохранённое бронирование.',
  )

  console.log(
    'PASS: Docker Compose запускает frontend/API; named volume сохраняет бронирование после пересоздания контейнера.',
  )
} catch (error) {
  mainOperationFailed = true
  throw error
} finally {
  try {
    // Always remove the temporary Compose project and its test-only volume.
    runCompose(['down', '--volumes', '--remove-orphans'], composeEnvironment)
  } catch (cleanupError) {
    console.error('Не удалось очистить тестовый Docker Compose-проект:', cleanupError)

    if (!mainOperationFailed) {
      process.exitCode = 1
    }
  }
}
