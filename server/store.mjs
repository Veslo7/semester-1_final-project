import { randomUUID } from 'node:crypto'
import { access, link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { calculateRemaining, sortBookingsNewestFirst } from './domain.mjs'
import { ApiError, StorageError } from './errors.mjs'

const ITEM_CATEGORIES = new Set(['solo', 'partner', 'improvisation'])
const BOOKING_STATUSES = new Set(['active', 'cancelled'])
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ITEM_FIELDS = ['id', 'title', 'category', 'description', 'feature', 'capacity']
const BOOKING_FIELDS = [
  'id',
  'itemId',
  'name',
  'email',
  'quantity',
  'comment',
  'status',
  'createdAt',
]

function hasExactFields(value, fields) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  )
}

function isStoredItem(value) {
  return (
    hasExactFields(value, ITEM_FIELDS) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.title === 'string' &&
    value.title.trim().length >= 3 &&
    value.title.trim().length <= 80 &&
    ITEM_CATEGORIES.has(value.category) &&
    typeof value.description === 'string' &&
    value.description.length >= 40 &&
    value.description.length <= 400 &&
    typeof value.feature === 'string' &&
    value.feature.length >= 1 &&
    value.feature.length <= 80 &&
    Number.isInteger(value.capacity) &&
    value.capacity >= 3 &&
    value.capacity <= 20
  )
}

function isBooking(value) {
  return (
    hasExactFields(value, BOOKING_FIELDS) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.itemId === 'string' &&
    value.itemId.length > 0 &&
    typeof value.name === 'string' &&
    value.name.trim().length >= 2 &&
    value.name.trim().length <= 60 &&
    typeof value.email === 'string' &&
    value.email.length <= 120 &&
    EMAIL_PATTERN.test(value.email) &&
    Number.isInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 5 &&
    typeof value.comment === 'string' &&
    value.comment.length <= 200 &&
    BOOKING_STATUSES.has(value.status) &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    new Date(value.createdAt).toISOString() === value.createdAt
  )
}

function parseDatabase(source, filePath) {
  let parsed

  try {
    parsed = JSON.parse(source)
  } catch (error) {
    throw new StorageError(`Файл данных ${filePath} содержит некорректный JSON.`, { cause: error })
  }

  if (
    !hasExactFields(parsed, ['items', 'bookings']) ||
    !Array.isArray(parsed.items) ||
    !Array.isArray(parsed.bookings) ||
    !parsed.items.every(isStoredItem) ||
    !parsed.bookings.every(isBooking)
  ) {
    throw new StorageError(`Файл данных ${filePath} имеет неверную структуру.`)
  }

  const itemIds = new Set(parsed.items.map((item) => item.id))
  const bookingIds = new Set(parsed.bookings.map((booking) => booking.id))

  if (itemIds.size !== parsed.items.length || bookingIds.size !== parsed.bookings.length) {
    throw new StorageError(`Файл данных ${filePath} содержит повторяющиеся идентификаторы.`)
  }

  if (parsed.bookings.some((booking) => !itemIds.has(booking.itemId))) {
    throw new StorageError(`Файл данных ${filePath} содержит заявку на неизвестное занятие.`)
  }

  for (const item of parsed.items) {
    const remaining = calculateRemaining(item, parsed.bookings)
    if (remaining < 0) {
      throw new StorageError(`Для занятия ${item.id} число активных заявок превышает вместимость.`)
    }
  }

  return parsed
}

function serializeDatabase(database) {
  return `${JSON.stringify(database, null, 2)}\n`
}

export class JsonDataStore {
  constructor({ dataDirectory, seedFile }) {
    this.dataDirectory = dataDirectory
    this.seedFile = seedFile
    this.databaseFile = path.join(dataDirectory, 'database.json')
    this.writeQueue = Promise.resolve()
  }

  runExclusiveWrite(operation) {
    const result = this.writeQueue.then(operation)
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  async initialize() {
    try {
      await mkdir(this.dataDirectory, { recursive: true })
      await access(this.databaseFile)
      await this.readDatabase()
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        if (error instanceof StorageError) {
          throw error
        }
        throw new StorageError('Не удалось подготовить файловое хранилище.', { cause: error })
      }

      const seed = await this.readSeed()
      await this.createDatabaseIfMissing(seed)
      await this.readDatabase()
    }
  }

  async getItems() {
    const database = await this.readDatabase()
    return database.items.map((item) => ({
      ...item,
      remaining: calculateRemaining(item, database.bookings),
    }))
  }

  async getItem(id) {
    const items = await this.getItems()
    return items.find((item) => item.id === id) ?? null
  }

  async getBookings() {
    const database = await this.readDatabase()
    return sortBookingsNewestFirst(database.bookings)
  }

  createBooking(input) {
    return this.runExclusiveWrite(async () => {
      const database = await this.readDatabase()
      const item = database.items.find((candidate) => candidate.id === input.itemId)

      if (!item) {
        throw new ApiError(404, 'NOT_FOUND', 'Выбранное занятие не найдено.')
      }

      const remaining = calculateRemaining(item, database.bookings)
      if (input.quantity > remaining) {
        throw new ApiError(409, 'CAPACITY_EXCEEDED', 'На занятии недостаточно свободных мест.')
      }

      const booking = {
        id: randomUUID(),
        itemId: input.itemId,
        name: input.name,
        email: input.email,
        quantity: input.quantity,
        comment: input.comment,
        status: 'active',
        createdAt: new Date().toISOString(),
      }

      const nextDatabase = {
        ...database,
        bookings: [...database.bookings, booking],
      }

      await this.writeDatabase(nextDatabase)
      return booking
    })
  }

  cancelBooking(id) {
    return this.runExclusiveWrite(async () => {
      const database = await this.readDatabase()
      const bookingIndex = database.bookings.findIndex((booking) => booking.id === id)

      if (bookingIndex === -1) {
        throw new ApiError(404, 'NOT_FOUND', 'Бронирование не найдено.')
      }

      const currentBooking = database.bookings[bookingIndex]
      if (currentBooking.status === 'cancelled') {
        return currentBooking
      }

      const cancelledBooking = { ...currentBooking, status: 'cancelled' }
      const nextBookings = [...database.bookings]
      nextBookings[bookingIndex] = cancelledBooking

      await this.writeDatabase({ ...database, bookings: nextBookings })
      return cancelledBooking
    })
  }

  resetFromSeed() {
    return this.runExclusiveWrite(async () => {
      try {
        await mkdir(this.dataDirectory, { recursive: true })
        const seed = await this.readSeed()
        await this.writeDatabase(seed)
      } catch (error) {
        if (error instanceof StorageError) {
          throw error
        }
        throw new StorageError('Не удалось переинициализировать данные.', { cause: error })
      }
    })
  }

  async readDatabase() {
    let source

    try {
      source = await readFile(this.databaseFile, 'utf8')
    } catch (error) {
      throw new StorageError('Не удалось прочитать файл данных.', { cause: error })
    }

    return parseDatabase(source, this.databaseFile)
  }

  async readSeed() {
    let source

    try {
      source = await readFile(this.seedFile, 'utf8')
    } catch (error) {
      throw new StorageError('Не удалось прочитать seed-файл.', { cause: error })
    }

    return parseDatabase(source, this.seedFile)
  }

  async createDatabaseIfMissing(seed) {
    const temporaryFile = `${this.databaseFile}.${process.pid}.${randomUUID()}.tmp`

    try {
      await writeFile(temporaryFile, serializeDatabase(seed), { flag: 'wx' })
      try {
        await link(temporaryFile, this.databaseFile)
      } catch (error) {
        if (error?.code !== 'EEXIST') {
          throw error
        }
      }
    } catch (error) {
      throw new StorageError('Не удалось создать рабочий файл данных из seed.', { cause: error })
    } finally {
      await rm(temporaryFile, { force: true }).catch(() => undefined)
    }
  }

  async writeDatabase(database) {
    const temporaryFile = `${this.databaseFile}.${process.pid}.${randomUUID()}.tmp`

    try {
      await writeFile(temporaryFile, serializeDatabase(database), { flag: 'wx' })
      await rename(temporaryFile, this.databaseFile)
    } catch (error) {
      await rm(temporaryFile, { force: true }).catch(() => undefined)
      throw new StorageError('Не удалось сохранить файл данных.', { cause: error })
    }
  }
}
