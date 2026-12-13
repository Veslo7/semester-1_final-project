import type {
  ApiErrorCode,
  ApiErrorPayload,
  Booking,
  BookingStatus,
  CreateBookingInput,
  Item,
  ItemCategory,
} from '../models/types'

export class ApiClientError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | null

  constructor(message: string, status: number, code: ApiErrorCode | null = null) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
  }
}

type JsonParser<T> = (value: unknown) => T

const ITEM_CATEGORIES: readonly ItemCategory[] = ['solo', 'partner', 'improvisation']
const BOOKING_STATUSES = ['active', 'cancelled'] as const
const API_ERROR_CODES: readonly ApiErrorCode[] = [
  'INVALID_JSON',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CAPACITY_EXCEEDED',
  'UNSUPPORTED_MEDIA_TYPE',
  'STORAGE_ERROR',
  'INTERNAL_ERROR',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isItemCategory(value: unknown): value is ItemCategory {
  return typeof value === 'string' && ITEM_CATEGORIES.some((category) => category === value)
}

function isBookingStatus(value: unknown): value is BookingStatus {
  return typeof value === 'string' && BOOKING_STATUSES.some((status) => status === value)
}

function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && API_ERROR_CODES.some((code) => code === value)
}

function parseItem(value: unknown): Item {
  if (!isRecord(value)) {
    throw new Error('Сервер вернул занятие в неизвестном формате.')
  }

  const { id, title, category, description, feature, capacity, remaining } = value
  if (
    !isString(id) ||
    id.trim().length === 0 ||
    !isString(title) ||
    title.trim().length < 3 ||
    title.trim().length > 80 ||
    !isItemCategory(category) ||
    !isString(description) ||
    description.trim().length < 40 ||
    description.trim().length > 400 ||
    !isString(feature) ||
    feature.trim().length < 1 ||
    feature.trim().length > 80 ||
    typeof capacity !== 'number' ||
    !Number.isInteger(capacity) ||
    capacity < 3 ||
    capacity > 20 ||
    typeof remaining !== 'number' ||
    !Number.isInteger(remaining) ||
    remaining < 0 ||
    remaining > capacity
  ) {
    throw new Error('Сервер вернул занятие с некорректными полями.')
  }

  return { id, title, category, description, feature, capacity, remaining }
}

function parseBooking(value: unknown): Booking {
  if (!isRecord(value)) {
    throw new Error('Сервер вернул заявку в неизвестном формате.')
  }

  const { id, itemId, name, email, quantity, comment, status, createdAt } = value
  if (
    !isString(id) ||
    !isString(itemId) ||
    !isString(name) ||
    name.trim().length < 2 ||
    name.trim().length > 60 ||
    !isString(email) ||
    email.trim().length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 5 ||
    !isString(comment) ||
    comment.length > 200 ||
    !isBookingStatus(status) ||
    !isString(createdAt) ||
    Number.isNaN(Date.parse(createdAt))
  ) {
    throw new Error('Сервер вернул заявку с некорректными полями.')
  }

  return { id, itemId, name, email, quantity, comment, status, createdAt }
}

function parseItems(value: unknown): Item[] {
  if (!Array.isArray(value)) {
    throw new Error('Сервер вернул каталог в неизвестном формате.')
  }
  return value.map(parseItem)
}

function parseBookings(value: unknown): Booking[] {
  if (!Array.isArray(value)) {
    throw new Error('Сервер вернул список заявок в неизвестном формате.')
  }
  return value.map(parseBooking)
}

function parseErrorPayload(value: unknown): ApiErrorPayload | null {
  if (!isRecord(value) || !isRecord(value.error)) {
    return null
  }

  const { code, message } = value.error
  if (!isApiErrorCode(code) || !isString(message)) {
    return null
  }

  return { error: { code, message } }
}

async function requestJson<T>(
  path: string,
  parser: JsonParser<T>,
  init: RequestInit = {},
): Promise<T> {
  let response: Response
  try {
    const headers = new Headers(init.headers)
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    response = await fetch(path, { ...init, headers })
  } catch {
    throw new ApiClientError(
      'Не удалось связаться с сервером. Проверь подключение и попробуй ещё раз.',
      0,
    )
  }

  let payload: unknown
  try {
    payload = (await response.json()) as unknown
  } catch {
    throw new ApiClientError('Сервер вернул ответ, который не удалось прочитать.', response.status)
  }

  if (!response.ok) {
    const errorPayload = parseErrorPayload(payload)
    throw new ApiClientError(
      errorPayload?.error.message ?? 'Не удалось выполнить запрос.',
      response.status,
      errorPayload?.error.code ?? null,
    )
  }

  try {
    return parser(payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Неизвестный формат ответа сервера.'
    throw new ApiClientError(message, response.status)
  }
}

export function getItems(): Promise<Item[]> {
  return requestJson('/api/items', parseItems)
}

export function getItem(id: string): Promise<Item> {
  return requestJson(`/api/items/${encodeURIComponent(id)}`, parseItem)
}

export function getBookings(): Promise<Booking[]> {
  return requestJson('/api/bookings', parseBookings)
}

export function createBooking(input: CreateBookingInput): Promise<Booking> {
  return requestJson('/api/bookings', parseBooking, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function cancelBooking(id: string): Promise<Booking> {
  return requestJson(`/api/bookings/${encodeURIComponent(id)}`, parseBooking, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'cancelled' }),
  })
}
