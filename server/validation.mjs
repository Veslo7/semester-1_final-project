const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CREATE_FIELDS = new Set(['itemId', 'name', 'email', 'quantity', 'comment'])
const CANCEL_FIELDS = new Set(['status'])

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function addUnknownFieldErrors(value, allowedFields, errors) {
  for (const field of Object.keys(value)) {
    if (!allowedFields.has(field)) {
      errors.push({ field, message: 'Неизвестное поле.' })
    }
  }
}

export function validateCreateBookingInput(value) {
  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [{ field: '_form', message: 'Ожидается объект с данными бронирования.' }],
    }
  }

  const errors = []
  addUnknownFieldErrors(value, CREATE_FIELDS, errors)

  const itemId = typeof value.itemId === 'string' ? value.itemId.trim() : ''
  if (!itemId) {
    errors.push({ field: 'itemId', message: 'Выберите занятие.' })
  }

  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (name.length < 2 || name.length > 60) {
    errors.push({ field: 'name', message: 'Имя должно содержать от 2 до 60 символов.' })
  }

  const email = typeof value.email === 'string' ? value.email.trim() : ''
  if (email.length > 120 || !EMAIL_PATTERN.test(email)) {
    errors.push({ field: 'email', message: 'Введите корректный адрес электронной почты.' })
  }

  if (
    typeof value.quantity !== 'number' ||
    !Number.isInteger(value.quantity) ||
    value.quantity < 1 ||
    value.quantity > 5
  ) {
    errors.push({
      field: 'quantity',
      message: 'Количество мест должно быть целым числом от 1 до 5.',
    })
  }

  let comment = ''
  if (value.comment !== undefined) {
    if (typeof value.comment !== 'string') {
      errors.push({ field: 'comment', message: 'Комментарий должен быть текстом.' })
    } else {
      comment = value.comment
      if (comment.length > 200) {
        errors.push({ field: 'comment', message: 'Комментарий не должен превышать 200 символов.' })
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    value: {
      itemId,
      name,
      email,
      quantity: value.quantity,
      comment,
    },
  }
}

export function validateCancelBookingInput(value) {
  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [{ field: '_form', message: 'Ожидается JSON-объект.' }],
    }
  }

  const errors = []
  addUnknownFieldErrors(value, CANCEL_FIELDS, errors)

  if (value.status !== 'cancelled') {
    errors.push({ field: 'status', message: 'Допустимое значение статуса: cancelled.' })
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }

  return { ok: true, value: { status: 'cancelled' } }
}
