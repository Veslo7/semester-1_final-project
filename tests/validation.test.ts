import { describe, expect, it } from 'vitest'
import { validateBookingFormData, validateCreateBookingInput } from '../src/domain/validation'

const validInput = {
  itemId: 'item-a',
  name: 'Анна Смирнова',
  email: 'anna@example.com',
  quantity: 2,
}

describe('validateCreateBookingInput', () => {
  it('принимает корректные данные и нормализует имя и email', () => {
    const result = validateCreateBookingInput({
      ...validInput,
      name: '  Анна Смирнова  ',
      email: '  anna@example.com  ',
    })

    expect(result).toEqual({
      ok: true,
      value: {
        ...validInput,
        name: 'Анна Смирнова',
        email: 'anna@example.com',
        comment: '',
      },
    })
  })

  it('сохраняет комментарий как обычный текст без trim', () => {
    const result = validateCreateBookingInput({
      ...validInput,
      comment: ' <b>пример</b> ',
    })

    expect(result).toMatchObject({
      ok: true,
      value: { comment: ' <b>пример</b> ' },
    })
  })

  it('отклоняет пустое имя и некорректный email', () => {
    const result = validateCreateBookingInput({ ...validInput, name: '   ', email: 'wrong-email' })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.map((error) => error.field)).toEqual(['name', 'email'])
    }
  })

  it.each([0, 2.5, 6, '2', null])('отклоняет недопустимое количество %s', (quantity) => {
    const result = validateCreateBookingInput({ ...validInput, quantity })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((error) => error.field === 'quantity')).toBe(true)
    }
  })

  it('отклоняет неизвестные поля', () => {
    const result = validateCreateBookingInput({ ...validInput, admin: true })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors).toContainEqual({ field: 'admin', message: 'Неизвестное поле.' })
    }
  })

  it('отклоняет отсутствующее обязательное значение itemId', () => {
    const withoutItemId: Record<string, unknown> = { ...validInput }
    delete withoutItemId.itemId
    const result = validateCreateBookingInput(withoutItemId)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((error) => error.field === 'itemId')).toBe(true)
    }
  })

  it('отклоняет значения, которые не являются объектом', () => {
    expect(validateCreateBookingInput(null).ok).toBe(false)
    expect(validateCreateBookingInput([]).ok).toBe(false)
  })
})

describe('validateBookingFormData', () => {
  it('преобразует строковое количество после trim', () => {
    const formData = new FormData()
    formData.set('itemId', 'item-a')
    formData.set('name', 'Анна Смирнова')
    formData.set('email', 'anna@example.com')
    formData.set('quantity', ' 2 ')

    const result = validateBookingFormData(formData)

    expect(result).toMatchObject({ ok: true, value: { quantity: 2, comment: '' } })
  })

  it('не превращает пустое количество в ноль', () => {
    const formData = new FormData()
    formData.set('itemId', 'item-a')
    formData.set('name', 'Анна Смирнова')
    formData.set('email', 'anna@example.com')
    formData.set('quantity', '   ')

    const result = validateBookingFormData(formData)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((error) => error.field === 'quantity')).toBe(true)
    }
  })

  it.each(['1', '5', ' 2 '])(
    'принимает разрешённое строковое значение количества "%s"',
    (quantity) => {
      const formData = new FormData()
      formData.set('itemId', 'item-a')
      formData.set('name', 'Анна Смирнова')
      formData.set('email', 'anna@example.com')
      formData.set('quantity', quantity)

      expect(validateBookingFormData(formData)).toMatchObject({
        ok: true,
        value: { quantity: Number(quantity.trim()) },
      })
    },
  )
})
