export function calculateRemaining(item, bookings) {
  const reserved = bookings.reduce((total, booking) => {
    if (booking.itemId !== item.id || booking.status !== 'active') {
      return total
    }

    return total + booking.quantity
  }, 0)

  return item.capacity - reserved
}

export function sortBookingsNewestFirst(bookings) {
  return bookings
    .map((booking, index) => ({ booking, index }))
    .sort((left, right) => {
      const timeDifference =
        Date.parse(right.booking.createdAt) - Date.parse(left.booking.createdAt)
      return timeDifference || left.index - right.index
    })
    .map(({ booking }) => booking)
}
