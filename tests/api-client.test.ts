import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiClientError,
  cancelBooking,
  createBooking,
  getBookings,
  getItems,
} from '../src/api/client'

const validItem = {
  id: 'item-a',
  title: 'Основы современной хореографии',
  category: 'solo',
  description:
    'Постепенно освоим базовые движения современной хореографии, работу с весом тела и выразительные переходы между комбинациями.',
  feature: 'Спокойный темп',
  capacity: 5,
  remaining: 5,
}

const validBooking = {
  id: 'booking-1',
  itemId: 'item-a',
  name: 'Тестовый пользователь',
  email: 'test@example.com',
  quantity: 2,
  comment: '',
  status: 'active',
  createdAt: '2026-12-13T10:00:00.000Z',
}

const fetchMock = vi.fn<typeof fetch>()

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('API client', () => {
  it('разбирает успешный ответ каталога и проверяет его структуру', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([validItem]))

    await expect(getItems()).resolves.toEqual([validItem])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const requestInit = fetchMock.mock.calls[0]?.[1]
    expect(new Headers(requestInit?.headers).get('Content-Type')).toBeNull()
  })

  it('не превращает HTTP-ошибку сервера в успешный результат', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: 'CAPACITY_EXCEEDED',
            message: 'Недостаточно свободных мест.',
          },
        },
        409,
      ),
    )

    const request = createBooking({
      itemId: 'item-a',
      name: 'Тестовый пользователь',
      email: 'test@example.com',
      quantity: 1,
      comment: '',
    })

    await expect(request).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 409,
      code: 'CAPACITY_EXCEEDED',
      message: 'Недостаточно свободных мест.',
    })
  })

  it('отличает отказ транспорта от HTTP-ответа', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Сеть недоступна'))
    const request = getItems()

    await expect(request).rejects.toBeInstanceOf(ApiClientError)
    await expect(request).rejects.toMatchObject({
      status: 0,
      code: null,
    })
  })

  it('отклоняет успешный HTTP-ответ с некорректными данными', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ ...validItem, remaining: 'пять' }]))

    await expect(getItems()).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 200,
    })
  })

  it('загружает список бронирований и проверяет формат ответа', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([validBooking]))

    await expect(getBookings()).resolves.toEqual([validBooking])
    expect(fetchMock).toHaveBeenCalledWith('/api/bookings', expect.any(Object))
  })

  it('создаёт бронирование JSON-запросом и разбирает ответ сервера', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(validBooking, 201))
    const input = {
      itemId: 'item-a',
      name: 'Тестовый пользователь',
      email: 'test@example.com',
      quantity: 2,
      comment: '',
    }

    await expect(createBooking(input)).resolves.toEqual(validBooking)

    const [url, requestInit] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/api/bookings')
    expect(requestInit?.method).toBe('POST')
    expect(new Headers(requestInit?.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(requestInit?.body))).toEqual(input)
  })

  it('отменяет бронирование PATCH-запросом только со статусом cancelled', async () => {
    const cancelledBooking = { ...validBooking, status: 'cancelled' }
    fetchMock.mockResolvedValueOnce(jsonResponse(cancelledBooking))

    await expect(cancelBooking('booking/one')).resolves.toEqual(cancelledBooking)

    const [url, requestInit] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/api/bookings/booking%2Fone')
    expect(requestInit?.method).toBe('PATCH')
    expect(new Headers(requestInit?.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(requestInit?.body))).toEqual({ status: 'cancelled' })
  })
})
