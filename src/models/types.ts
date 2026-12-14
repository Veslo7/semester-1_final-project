export const ITEM_CATEGORIES = ['solo', 'partner', 'improvisation'] as const

export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  solo: 'Сольные',
  partner: 'Парные',
  improvisation: 'Импровизация',
}

export interface Item {
  id: string
  title: string
  category: ItemCategory
  description: string
  feature: string
  capacity: number
  remaining: number
}

export type StoredItem = Omit<Item, 'remaining'>

export const BOOKING_STATUSES = ['active', 'cancelled'] as const

export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export interface CreateBookingInput {
  itemId: string
  name: string
  email: string
  quantity: number
  comment: string
}

export interface Booking extends CreateBookingInput {
  id: string
  status: BookingStatus
  createdAt: string
}

export type ApiErrorCode =
  | 'INVALID_JSON'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CAPACITY_EXCEEDED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'STORAGE_ERROR'
  | 'INTERNAL_ERROR'

export interface ApiErrorPayload {
  error: {
    code: ApiErrorCode
    message: string
  }
}
