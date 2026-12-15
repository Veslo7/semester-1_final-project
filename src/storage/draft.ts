import {
  readJson,
  removeStoredValue,
  resolveStorage,
  writeJson,
  type StorageLike,
  type StorageReadResult,
  type StorageWriteResult,
} from './storage-utils'

export const BOOKING_DRAFT_STORAGE_KEY = 'dance-space:booking-draft:defense'

/** Значения хранятся строками, чтобы восстановить ровно тот ввод, который сделал пользователь. */
export interface BookingDraft {
  itemId: string
  name: string
  email: string
  quantity: string
  comment: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBookingDraft(value: unknown): value is BookingDraft & { version: 1 } {
  if (!isRecord(value)) {
    return false
  }

  const record = value
  return (
    record.version === 1 &&
    typeof record.itemId === 'string' &&
    record.itemId.length <= 128 &&
    typeof record.name === 'string' &&
    record.name.length <= 60 &&
    typeof record.email === 'string' &&
    record.email.length <= 120 &&
    typeof record.quantity === 'string' &&
    record.quantity.length <= 16 &&
    typeof record.comment === 'string' &&
    record.comment.length <= 200
  )
}

function toStoredDraft(draft: BookingDraft): Record<string, unknown> {
  return { version: 1, ...draft }
}

export function loadBookingDraft(providedStorage?: StorageLike): StorageReadResult<BookingDraft> {
  const storageResult = resolveStorage(providedStorage, 'localStorage')
  if (!storageResult.ok) {
    return storageResult
  }

  const result = readJson<BookingDraft & { version: 1 }>(
    storageResult.value,
    BOOKING_DRAFT_STORAGE_KEY,
    isBookingDraft,
    'черновик формы',
  )
  if (!result.ok || !result.value) {
    return result
  }

  return {
    ok: true,
    value: {
      itemId: result.value.itemId,
      name: result.value.name,
      email: result.value.email,
      quantity: result.value.quantity,
      comment: result.value.comment,
    },
  }
}

export function saveBookingDraft(
  draft: BookingDraft,
  providedStorage?: StorageLike,
): StorageWriteResult {
  const storageResult = resolveStorage(providedStorage, 'localStorage')
  if (!storageResult.ok) {
    return storageResult
  }

  if (!isBookingDraft({ version: 1, ...draft })) {
    return {
      ok: false,
      error: 'Черновик не сохранён: значения формы имеют неподдерживаемый формат.',
    }
  }

  return writeJson(
    storageResult.value,
    BOOKING_DRAFT_STORAGE_KEY,
    toStoredDraft(draft),
    'черновик формы',
  )
}

export function clearBookingDraft(providedStorage?: StorageLike): StorageWriteResult {
  const storageResult = resolveStorage(providedStorage, 'localStorage')
  if (!storageResult.ok) {
    return storageResult
  }

  return removeStoredValue(storageResult.value, BOOKING_DRAFT_STORAGE_KEY, 'черновик формы')
}
