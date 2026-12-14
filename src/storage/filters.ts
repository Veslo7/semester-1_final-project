import { ITEM_CATEGORIES, type ItemCategory } from '../models/types'
import {
  readJson,
  resolveStorage,
  writeJson,
  type StorageLike,
  type StorageReadResult,
  type StorageWriteResult,
} from './storage-utils'

export const CATALOG_FILTERS_STORAGE_KEY = 'dance-space:catalog-filters'

export type StoredCategoryFilter = ItemCategory | 'all'

export interface CatalogFilters {
  search: string
  category: StoredCategoryFilter
}

function isStoredCategoryFilter(value: unknown): value is StoredCategoryFilter {
  return value === 'all' || ITEM_CATEGORIES.some((category) => category === value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCatalogFilters(value: unknown): value is CatalogFilters & { version: 1 } {
  if (!isRecord(value)) {
    return false
  }

  const record = value
  return (
    record.version === 1 &&
    typeof record.search === 'string' &&
    record.search.length <= 200 &&
    isStoredCategoryFilter(record.category)
  )
}

export function loadCatalogFilters(
  providedStorage?: StorageLike,
): StorageReadResult<CatalogFilters> {
  const storageResult = resolveStorage(providedStorage, 'sessionStorage')
  if (!storageResult.ok) {
    return storageResult
  }

  const result = readJson<CatalogFilters & { version: 1 }>(
    storageResult.value,
    CATALOG_FILTERS_STORAGE_KEY,
    isCatalogFilters,
    'фильтры каталога',
  )
  if (!result.ok || !result.value) {
    return result
  }

  return {
    ok: true,
    value: { search: result.value.search, category: result.value.category },
  }
}

export function saveCatalogFilters(
  filters: CatalogFilters,
  providedStorage?: StorageLike,
): StorageWriteResult {
  const storageResult = resolveStorage(providedStorage, 'sessionStorage')
  if (!storageResult.ok) {
    return storageResult
  }

  if (filters.search.length > 200 || !isStoredCategoryFilter(filters.category)) {
    return { ok: false, error: 'Фильтры не сохранены: значения имеют неподдерживаемый формат.' }
  }

  return writeJson(
    storageResult.value,
    CATALOG_FILTERS_STORAGE_KEY,
    { version: 1, ...filters },
    'фильтры каталога',
  )
}
