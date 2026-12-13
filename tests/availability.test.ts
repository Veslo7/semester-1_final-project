import { describe, expect, it } from 'vitest'
import { calculateRemaining, isQuantityAvailable } from '../src/domain/availability'
import type { Booking, StoredItem } from '../src/models/types'

const itemA: StoredItem = {
  id: 'item-a',
  title: 'Основы современной хореографии',
  category: 'solo',
  description:
    'Знакомство с базовыми движениями современной хореографии и развитием пластики тела.',
  feature: 'Спокойный темп',
  capacity: 5,
}

function makeBooking(
  id: string,
  itemId: string,
  quantity: number,
  status: Booking['status'] = 'active',
): Booking {
  return {
    id,
    itemId,
    name: 'Тестовый участник',
    email: 'test@example.com',
    quantity,
    comment: '',
    status,
    createdAt: '2026-12-13T10:00:00.000Z',
  }
}

describe('calculateRemaining', () => {
  it('возвращает полную вместимость, если бронирований нет', () => {
    expect(calculateRemaining(itemA, [])).toBe(5)
  })

  it('вычитает все активные бронирования выбранного занятия', () => {
    const bookings = [
      makeBooking('booking-1', 'item-a', 2),
      makeBooking('booking-2', 'item-a', 1),
    ]

    expect(calculateRemaining(itemA, bookings)).toBe(2)
  })

  it('не учитывает отменённые бронирования', () => {
    const bookings = [makeBooking('booking-1', 'item-a', 2, 'cancelled')]

    expect(calculateRemaining(itemA, bookings)).toBe(5)
  })

  it('не учитывает бронирования другого itemId', () => {
    const bookings = [makeBooking('booking-1', 'item-b', 3)]

    expect(calculateRemaining(itemA, bookings)).toBe(5)
  })

  it('суммирует несколько активных бронирований только выбранного занятия', () => {
    const bookings = [
      makeBooking('booking-1', 'item-a', 1),
      makeBooking('booking-2', 'item-a', 2),
      makeBooking('booking-3', 'item-b', 3),
      makeBooking('booking-4', 'item-a', 1, 'cancelled'),
    ]

    expect(calculateRemaining(itemA, bookings)).toBe(2)
  })

  it('не изменяет исходный массив бронирований', () => {
    const bookings = [makeBooking('booking-1', 'item-a', 2)]
    const originalBookings = structuredClone(bookings)

    calculateRemaining(itemA, bookings)

    expect(bookings).toEqual(originalBookings)
  })
})

describe('isQuantityAvailable', () => {
  it.each([1, 2, 3, 4, 5])(
    'разрешает корректное количество %i при достаточном остатке',
    (quantity) => {
      expect(isQuantityAvailable(quantity, 5)).toBe(true)
    },
  )

  it.each([0, -1, 1.5, 6, '2', null, undefined])(
    'отклоняет некорректное количество %s',
    (quantity) => {
      expect(isQuantityAvailable(quantity, 5)).toBe(false)
    },
  )

  it('разрешает забронировать ровно оставшееся количество мест', () => {
    expect(isQuantityAvailable(3, 3)).toBe(true)
  })

  it('отклоняет количество, превышающее остаток', () => {
    expect(isQuantityAvailable(4, 3)).toBe(false)
  })

  it('не разрешает бронирование при нулевом остатке', () => {
    expect(isQuantityAvailable(1, 0)).toBe(false)
  })
})
