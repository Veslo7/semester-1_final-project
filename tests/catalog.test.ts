import { describe, expect, it } from 'vitest'
import { filterCatalogItems } from '../src/domain/catalog'
import type { Item } from '../src/models/types'

const items: Item[] = [
  {
    id: 'item-solo',
    title: 'Основы современной хореографии',
    category: 'solo',
    description:
      'Знакомство с базовыми движениями современной хореографии и развитием пластики тела.',
    feature: 'Спокойный темп',
    capacity: 5,
    remaining: 5,
  },
  {
    id: 'item-partner',
    title: 'Бачата для начинающих',
    category: 'partner',
    description: 'Освоение базовых шагов бачаты, ведения и взаимодействия в паре под музыку.',
    feature: 'Умеренный темп',
    capacity: 8,
    remaining: 8,
  },
  {
    id: 'item-improvisation',
    title: 'Свободная танцевальная импровизация',
    category: 'improvisation',
    description:
      'Практика свободного движения, музыкальности и поиска собственного пластического языка.',
    feature: 'Переменный темп',
    capacity: 6,
    remaining: 6,
  },
]

describe('filterCatalogItems', () => {
  it('ищет по описанию с учётом категории', () => {
    expect(filterCatalogItems(items, '  ВЕДЕНИЯ  ', 'partner')).toEqual([items[1]])
    expect(filterCatalogItems(items, '  ВЕДЕНИЯ  ', 'solo')).toEqual([])
  })

  it('игнорирует регистр и пробелы по краям поискового запроса', () => {
    expect(filterCatalogItems(items, '  БАЧАТА  ', 'all').map((item) => item.id)).toEqual([
      'item-partner',
    ])
  })

  it('фильтрует по категории без поискового запроса', () => {
    expect(filterCatalogItems(items, '  ', 'solo').map((item) => item.id)).toEqual(['item-solo'])
  })

  it('одновременно применяет поиск и категорию', () => {
    expect(filterCatalogItems(items, '  для  ', 'partner').map((item) => item.id)).toEqual([
      'item-partner',
    ])
    expect(filterCatalogItems(items, '  для  ', 'solo')).toEqual([])
  })

  it('возвращает пустой результат, если совпадений нет', () => {
    expect(filterCatalogItems(items, 'несуществующее занятие', 'all')).toEqual([])
  })

  it('не изменяет исходный массив', () => {
    const originalItems = structuredClone(items)

    filterCatalogItems(items, 'танец', 'all')

    expect(items).toEqual(originalItems)
  })
})
