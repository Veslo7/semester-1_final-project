import { createReadStream } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { ApiError, StorageError, notFound } from './errors.mjs'
import { validateCancelBookingInput, validateCreateBookingInput } from './validation.mjs'

const JSON_CONTENT_TYPE = /^\s*application\/json(?:\s*;|$)/i
const MAX_BODY_BYTES = 16 * 1024
const MIME_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
])

function sendJson(response, status, payload, headers = {}) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...headers,
  })
  response.end(body)
}

function sendError(response, error) {
  if (error instanceof ApiError) {
    sendJson(
      response,
      error.status,
      { error: { code: error.code, message: error.message } },
      error.headers,
    )
    return
  }

  if (error instanceof StorageError) {
    sendJson(response, 500, {
      error: {
        code: 'STORAGE_ERROR',
        message: 'Не удалось прочитать или сохранить данные. Повторите попытку позднее.',
      },
    })
    return
  }

  console.error('Необработанная ошибка HTTP-сервера:', error)
  sendJson(response, 500, {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Внутренняя ошибка сервера.',
    },
  })
}

function getRoute(pathname) {
  if (pathname === '/api/items') {
    return { type: 'items', methods: ['GET'] }
  }

  if (pathname === '/api/bookings') {
    return { type: 'bookings', methods: ['GET', 'POST'] }
  }

  const itemMatch = pathname.match(/^\/api\/items\/([^/]+)$/)
  if (itemMatch) {
    return { type: 'item', id: decodePathSegment(itemMatch[1]), methods: ['GET'] }
  }

  const bookingMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/)
  if (bookingMatch) {
    return { type: 'booking', id: decodePathSegment(bookingMatch[1]), methods: ['PATCH'] }
  }

  return null
}

function decodePathSegment(segment) {
  try {
    return decodeURIComponent(segment)
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Некорректный идентификатор в URL.')
  }
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Размер JSON-запроса превышает допустимый предел.',
      )
    }
    chunks.push(chunk)
  }

  const source = Buffer.concat(chunks).toString('utf8')

  try {
    return JSON.parse(source)
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Тело запроса должно содержать корректный JSON.')
  }
}

async function readRequestBody(request) {
  const contentType = request.headers['content-type']
  if (typeof contentType !== 'string' || !JSON_CONTENT_TYPE.test(contentType)) {
    throw new ApiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Для этого запроса требуется Content-Type: application/json.',
    )
  }

  return readJsonBody(request)
}

async function handleApiRequest(request, response, dataStore, pathname) {
  const route = getRoute(pathname)
  if (!route) {
    throw notFound('API-маршрут не найден.')
  }

  if (!route.methods.includes(request.method ?? '')) {
    throw new ApiError(
      405,
      'METHOD_NOT_ALLOWED',
      'Этот HTTP-метод не поддерживается для указанного маршрута.',
      { allow: route.methods.join(', ') },
    )
  }

  if (route.type === 'items') {
    sendJson(response, 200, await dataStore.getItems())
    return
  }

  if (route.type === 'item') {
    const item = await dataStore.getItem(route.id)
    if (!item) {
      throw notFound('Занятие не найдено.')
    }
    sendJson(response, 200, item)
    return
  }

  if (route.type === 'bookings' && request.method === 'GET') {
    sendJson(response, 200, await dataStore.getBookings())
    return
  }

  if (route.type === 'bookings' && request.method === 'POST') {
    const body = await readRequestBody(request)
    const validation = validateCreateBookingInput(body)

    if (!validation.ok) {
      throw new ApiError(400, 'VALIDATION_ERROR', validation.errors[0].message)
    }

    const booking = await dataStore.createBooking(validation.value)
    sendJson(response, 201, booking)
    return
  }

  if (route.type === 'booking' && request.method === 'PATCH') {
    const body = await readRequestBody(request)
    const validation = validateCancelBookingInput(body)

    if (!validation.ok) {
      throw new ApiError(400, 'VALIDATION_ERROR', validation.errors[0].message)
    }

    const booking = await dataStore.cancelBooking(route.id)
    sendJson(response, 200, booking)
    return
  }

  throw notFound('API-маршрут не найден.')
}

async function serveStatic(request, response, staticDirectory, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendJson(
      response,
      405,
      {
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Поддерживаются только GET и HEAD.' },
      },
      { allow: 'GET, HEAD' },
    )
    return
  }

  let decodedPath
  try {
    decodedPath = decodeURIComponent(pathname)
  } catch {
    sendJson(response, 400, {
      error: { code: 'VALIDATION_ERROR', message: 'Некорректный путь.' },
    })
    return
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.slice(1)
  const candidate = path.resolve(staticDirectory, relativePath)
  const rootPrefix = `${path.resolve(staticDirectory)}${path.sep}`

  if (candidate !== path.resolve(staticDirectory) && !candidate.startsWith(rootPrefix)) {
    sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Файл не найден.' } })
    return
  }

  let filePath = candidate
  let fileInfo

  try {
    fileInfo = await stat(filePath)
    if (!fileInfo.isFile()) {
      throw new Error('Путь не является файлом.')
    }
  } catch {
    if (path.extname(decodedPath)) {
      sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Файл не найден.' } })
      return
    }

    filePath = path.join(staticDirectory, 'index.html')
    try {
      fileInfo = await stat(filePath)
    } catch (error) {
      throw new StorageError('Не удалось прочитать собранный frontend.', { cause: error })
    }
  }

  const contentType =
    MIME_TYPES.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream'
  response.writeHead(200, {
    'content-type': contentType,
    'content-length': fileInfo.size,
    'cache-control':
      path.basename(filePath) === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  })

  if (request.method === 'HEAD') {
    response.end()
    return
  }

  const stream = createReadStream(filePath)
  stream.on('error', (error) => {
    if (!response.headersSent) {
      sendError(response, new StorageError('Не удалось прочитать файл frontend.', { cause: error }))
    } else {
      response.destroy(error)
    }
  })
  stream.pipe(response)
}

export function createHttpServer({ dataStore, staticDirectory = null }) {
  return http.createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url ?? '/', 'http://localhost')
      const pathname = requestUrl.pathname

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        await handleApiRequest(request, response, dataStore, pathname)
        return
      }

      if (staticDirectory) {
        await serveStatic(request, response, staticDirectory, pathname)
        return
      }

      throw notFound('Маршрут не найден.')
    } catch (error) {
      sendError(response, error)
    }
  })
}

export async function assertStaticDirectoryExists(directory) {
  try {
    await access(directory)
  } catch (error) {
    throw new StorageError(
      `Каталог сборки ${directory} не найден. Сначала выполните npm run build.`,
      {
        cause: error,
      },
    )
  }
}
