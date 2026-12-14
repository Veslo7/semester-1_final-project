import type { Booking, StoredItem } from '../models/types'

export function calculateRemaining(
  item: Pick<StoredItem, 'id' | 'capacity'>,
  bookings: readonly Booking[],
): number {
  const reserved = bookings.reduce((total, booking) => {
    if (booking.itemId !== item.id || booking.status !== 'active') {
      return total
    }

    return total + booking.quantity
  }, 0)

  return item.capacity - reserved
}

export function isQuantityAvailable(quantity: unknown, remaining: number): quantity is number {
  return (
    typeof quantity === 'number' &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= 5 &&
    Number.isInteger(remaining) &&
    remaining >= 0 &&
    quantity <= remaining
  )
}
