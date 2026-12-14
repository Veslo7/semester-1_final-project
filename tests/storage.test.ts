import { describe, expect, it } from 'vitest'
import {
  BOOKING_DRAFT_STORAGE_KEY,
  clearBookingDraft,
  loadBookingDraft,
  saveBookingDraft,
  type BookingDraft,
} from '../src/storage/draft'
import {
  CATALOG_FILTERS_STORAGE_KEY,
  loadCatalogFilters,
  saveCatalogFilters,
} from '../src/storage/filters'
import type { StorageLike } from '../src/storage/storage-utils'

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }

  seed(key: string, value: string): void {
    this.values.set(key, value)
  }

  entries(): Array<[string, string]> {
    return [...this.values.entries()]
  }
}

const validDraft: BookingDraft = {
  itemId: 'item-a',
  name: 'Анна Смирнова',
  email: 'anna@example.com',
  quantity: ' 2 ',
  comment: '<b>Первое занятие</b>',
}

describe('booking draft storage (localStorage)', () => {
  it('возвращает null, когда черновика ещё нет', () => {
    expect(loadBookingDraft(new MemoryStorage())).toEqual({ ok: true, value: null })
  })

  it('сохраняет и восстанавливает все строковые значения без изменений', () => {
    const storage = new MemoryStorage()

    expect(saveBookingDraft(validDraft, storage)).toEqual({ ok: true })
    expect(loadBookingDraft(storage)).toEqual({ ok: true, value: validDraft })
  })

  it('при очистке удаляет только собственный ключ черновика', () => {
    const storage = new MemoryStorage()
    storage.seed('another-app:private-data', 'keep-me')
    saveBookingDraft(validDraft, storage)

    expect(clearBookingDraft(storage)).toEqual({ ok: true })
    expect(storage.getItem(BOOKING_DRAFT_STORAGE_KEY)).toBeNull()
    expect(storage.getItem('another-app:private-data')).toBe('keep-me')
  })

  it('сообщает о повреждённом JSON и не удаляет исходное значение или чужие ключи', () => {
    const storage = new MemoryStorage()
    storage.seed(BOOKING_DRAFT_STORAGE_KEY, '{broken-json')
    storage.seed('another-app:key', 'untouched')

    const result = loadBookingDraft(storage)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('повреждены')
    }
    expect(storage.getItem(BOOKING_DRAFT_STORAGE_KEY)).toBe('{broken-json')
    expect(storage.getItem('another-app:key')).toBe('untouched')
  })

  it('отклоняет валидный JSON с неправильной структурой', () => {
    const storage = new MemoryStorage()
    storage.seed(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify({ version: 1, name: 7 }))

    const result = loadBookingDraft(storage)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('неизвестный формат')
    }
  })

  it('не скрывает ошибки чтения и записи недоступного хранилища', () => {
    const storage: StorageLike = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    }

    expect(loadBookingDraft(storage)).toMatchObject({ ok: false })
    expect(saveBookingDraft(validDraft, storage)).toMatchObject({ ok: false })
    expect(clearBookingDraft(storage)).toMatchObject({ ok: false })
  })
})

describe('catalog filters storage (sessionStorage)', () => {
  it('сохраняет и восстанавливает поиск вместе с категорией', () => {
    const storage = new MemoryStorage()
    const filters = { search: '  Бачата  ', category: 'partner' as const }

    expect(saveCatalogFilters(filters, storage)).toEqual({ ok: true })
    expect(loadCatalogFilters(storage)).toEqual({ ok: true, value: filters })
  })

  it('возвращает null, если фильтры не были сохранены', () => {
    expect(loadCatalogFilters(new MemoryStorage())).toEqual({ ok: true, value: null })
  })

  it('сообщает о повреждённом JSON, не удаляя посторонние ключи', () => {
    const storage = new MemoryStorage()
    storage.seed(CATALOG_FILTERS_STORAGE_KEY, '{oops')
    storage.seed('another-app:key', 'still-here')

    expect(loadCatalogFilters(storage)).toMatchObject({ ok: false })
    expect(storage.getItem('another-app:key')).toBe('still-here')
    expect(storage.getItem(CATALOG_FILTERS_STORAGE_KEY)).toBe('{oops')
  })

  it('отклоняет неизвестную категорию и неподдерживаемую версию', () => {
    const storage = new MemoryStorage()
    storage.seed(
      CATALOG_FILTERS_STORAGE_KEY,
      JSON.stringify({ version: 1, search: '', category: 'unknown' }),
    )
    expect(loadCatalogFilters(storage)).toMatchObject({ ok: false })

    storage.seed(
      CATALOG_FILTERS_STORAGE_KEY,
      JSON.stringify({ version: 99, search: '', category: 'all' }),
    )
    expect(loadCatalogFilters(storage)).toMatchObject({ ok: false })
  })

  it('возвращает понятную ошибку, если запись запрещена', () => {
    const storage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => undefined,
    }

    expect(saveCatalogFilters({ search: '', category: 'all' }, storage)).toMatchObject({
      ok: false,
    })
  })
})
