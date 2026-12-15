import type { Item, ItemCategory } from '../models/types'

export type CatalogCategoryFilter = ItemCategory | 'all'

/** Фильтрует каталог по названию или описанию с учётом категории; выбор карточки хранится отдельно в контроллере. */
export function filterCatalogItems(
  items: readonly Item[],
  search: string,
  category: CatalogCategoryFilter,
): Item[] {
  const normalizedSearch = search.trim().toLocaleLowerCase('ru-RU')

  return items.filter((item) => {
    const matchesSearch = [item.title, item.description].some((text) =>
      text.toLocaleLowerCase('ru-RU').includes(normalizedSearch),
    )
    const matchesCategory = category === 'all' || item.category === category
    return matchesSearch && matchesCategory
  })
}
