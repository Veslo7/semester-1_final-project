export class ApiError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.headers = headers
  }
}

export class StorageError extends Error {
  constructor(message, options = {}) {
    super(message, options)
    this.name = 'StorageError'
  }
}

export function notFound(message = 'Запрашиваемый объект не найден.') {
  return new ApiError(404, 'NOT_FOUND', message)
}
