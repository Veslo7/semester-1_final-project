/** Минимальный интерфейс Web Storage, который удобно подменять в тестах. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type StorageReadResult<T> =
  | { ok: true; value: T | null }
  | { ok: false; error: string }

export type StorageResolveResult =
  | { ok: true; value: StorageLike }
  | { ok: false; error: string }

export type StorageWriteResult = { ok: true } | { ok: false; error: string }

export type StorageArea = 'localStorage' | 'sessionStorage'

export function resolveStorage(
  providedStorage: StorageLike | undefined,
  area: StorageArea,
): StorageResolveResult {
  if (providedStorage) {
    return { ok: true, value: providedStorage }
  }

  try {
    if (typeof window === 'undefined') {
      return { ok: false, error: `Браузерное хранилище ${area} недоступно в этой среде.` }
    }

    return {
      ok: true,
      value: area === 'localStorage' ? window.localStorage : window.sessionStorage,
    }
  } catch {
    return {
      ok: false,
      error: `Браузер запретил доступ к ${area}. Данные не удалось прочитать или сохранить.`,
    }
  }
}

export function readJson<T>(
  storage: StorageLike,
  key: string,
  isValid: (value: unknown) => value is T,
  description: string,
): StorageReadResult<T> {
  try {
    const rawValue = storage.getItem(key)
    if (rawValue === null) {
      return { ok: true, value: null }
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawValue) as unknown
    } catch {
      return {
        ok: false,
        error: `Сохранённые ${description} повреждены: не удалось прочитать JSON. Текущие данные не удалены.`,
      }
    }

    if (!isValid(parsed)) {
      return {
        ok: false,
        error: `Сохранённые ${description} имеют неизвестный формат. Текущие данные не удалены.`,
      }
    }

    return { ok: true, value: parsed }
  } catch {
    return {
      ok: false,
      error: `Не удалось прочитать ${description} из браузерного хранилища.`,
    }
  }
}

export function writeJson(
  storage: StorageLike,
  key: string,
  value: unknown,
  description: string,
): StorageWriteResult {
  try {
    storage.setItem(key, JSON.stringify(value))
    return { ok: true }
  } catch {
    return {
      ok: false,
      error: `Не удалось сохранить ${description}. Проверь доступность хранилища браузера.`,
    }
  }
}

export function removeStoredValue(
  storage: StorageLike,
  key: string,
  description: string,
): StorageWriteResult {
  try {
    storage.removeItem(key)
    return { ok: true }
  } catch {
    return {
      ok: false,
      error: `Не удалось удалить ${description} из браузерного хранилища.`,
    }
  }
}
