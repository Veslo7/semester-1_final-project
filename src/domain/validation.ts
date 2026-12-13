import type { CreateBookingInput } from '../models/types'

export interface FieldError {
  field: string
  message: string
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: FieldError[] }

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ALLOWED_BOOKING_FIELDS = new Set(['itemId', 'name', 'email', 'quantity', 'comment'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(errors: FieldError[]): ValidationResult<CreateBookingInput> {
  return { ok: false, errors }
}

export function validateCreateBookingInput(value: unknown): ValidationResult<CreateBookingInput> {
  if (!isRecord(value)) {
    return invalid([{ field: '_form', message: 'Ожидается объект с данными бронирования.' }])
  }

  const errors: FieldError[] = []

  for (const field of Object.keys(value)) {
    if (!ALLOWED_BOOKING_FIELDS.has(field)) {
      errors.push({ field, message: 'Неизвестное поле.' })
    }
  }

  const rawItemId = value.itemId
  const itemId = typeof rawItemId === 'string' ? rawItemId.trim() : ''
  if (!itemId) {
    errors.push({ field: 'itemId', message: 'Выберите занятие.' })
  }

  const rawName = value.name
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (name.length < 2 || name.length > 60) {
    errors.push({ field: 'name', message: 'Имя должно содержать от 2 до 60 символов.' })
  }

  const rawEmail = value.email
  const email = typeof rawEmail === 'string' ? rawEmail.trim() : ''
  if (email.length > 120 || !EMAIL_PATTERN.test(email)) {
    errors.push({ field: 'email', message: 'Введите корректный адрес электронной почты.' })
  }

  const quantity = value.quantity
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
    errors.push({
      field: 'quantity',
      message: 'Количество мест должно быть целым числом от 1 до 5.',
    })
  }

  const rawComment = value.comment
  let comment = ''
  if (rawComment !== undefined) {
    if (typeof rawComment !== 'string') {
      errors.push({ field: 'comment', message: 'Комментарий должен быть текстом.' })
    } else {
      comment = rawComment
      if (comment.length > 200) {
        errors.push({ field: 'comment', message: 'Комментарий не должен превышать 200 символов.' })
      }
    }
  }

  if (errors.length > 0) {
    return invalid(errors)
  }

  if (typeof quantity !== 'number') {
    return invalid([{ field: 'quantity', message: 'Некорректное количество мест.' }])
  }

  return {
    ok: true,
    value: { itemId, name, email, quantity, comment },
  }
}

export function validateBookingFormData(formData: FormData): ValidationResult<CreateBookingInput> {
  const rawQuantity = formData.get('quantity')
  let quantity: number = Number.NaN

  if (typeof rawQuantity === 'string') {
    const normalizedQuantity = rawQuantity.trim()
    if (/^\d+$/.test(normalizedQuantity)) {
      quantity = Number(normalizedQuantity)
    }
  }

  const rawComment = formData.get('comment')
  const input: Record<string, unknown> = {
    itemId: formData.get('itemId'),
    name: formData.get('name'),
    email: formData.get('email'),
    quantity,
  }

  if (rawComment !== null) {
    input.comment = rawComment
  }

  return validateCreateBookingInput(input)
}
