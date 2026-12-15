import { ApiClientError, cancelBooking, createBooking, getBookings, getItems } from '../api/client'
import { validateBookingFormData, type FieldError } from '../domain/validation'
import { filterCatalogItems } from '../domain/catalog'
import { RefreshCoordinator } from './refresh-coordinator'
import { clearBookingDraft, loadBookingDraft, saveBookingDraft } from '../storage/draft'
import { loadCatalogFilters, saveCatalogFilters } from '../storage/filters'
import {
  ITEM_CATEGORY_LABELS,
  ITEM_CATEGORIES,
  type Booking,
  type BookingStatus,
  type Item,
  type ItemCategory,
} from '../models/types'

const CATEGORY_ALL = 'all'

type CategoryFilter = ItemCategory | typeof CATEGORY_ALL
type FeedbackKind = 'info' | 'success' | 'warning' | 'error'
type FormControl = HTMLInputElement | HTMLTextAreaElement

function getBookingStatusLabel(status: BookingStatus): string {
  return status === 'active' ? 'Действует' : 'Отменена'
}

function requireElement<T extends HTMLElement>(
  documentRef: Document,
  id: string,
  elementType: { new (): T },
): T {
  const element = documentRef.getElementById(id)
  if (!(element instanceof elementType)) {
    throw new Error(`Не найден обязательный элемент интерфейса #${id} нужного типа.`)
  }
  return element
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCategoryFilter(value: string): value is CategoryFilter {
  return value === CATEGORY_ALL || ITEM_CATEGORIES.some((category) => category === value)
}

function readSelectedItemId(event: Event): string | null {
  if (!(event instanceof CustomEvent)) {
    return null
  }
  const detail: unknown = event.detail
  if (!isRecord(detail) || typeof detail.itemId !== 'string') {
    return null
  }
  return detail.itemId
}

function createTextElement<K extends keyof HTMLElementTagNameMap>(
  documentRef: Document,
  tagName: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const element = documentRef.createElement(tagName)
  element.className = className
  element.textContent = text
  return element
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError || error instanceof Error) {
    return error.message
  }
  return fallback
}

function formatCreatedAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return 'Дата не указана'
  }

  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export class AppController {
  private readonly itemGrid: HTMLDivElement
  private readonly searchInput: HTMLInputElement
  private readonly categoryFilter: HTMLSelectElement
  private readonly itemsCount: HTMLParagraphElement
  private readonly catalogFeedback: HTMLDivElement
  private readonly storageFeedback: HTMLDivElement
  private readonly catalogError: HTMLDivElement
  private readonly catalogErrorText: HTMLParagraphElement
  private readonly retryButton: HTMLButtonElement
  private readonly emptyState: HTMLDivElement
  private readonly resetFiltersButton: HTMLButtonElement
  private readonly detailsContent: HTMLDivElement

  private readonly bookingForm: HTMLFormElement
  private readonly bookingItemId: HTMLInputElement
  private readonly bookingSelectedItem: HTMLParagraphElement
  private readonly bookingSubmitButton: HTMLButtonElement
  private readonly bookingClearButton: HTMLButtonElement
  private readonly bookingFormFeedback: HTMLDivElement
  private readonly commentCount: HTMLSpanElement
  private readonly bookingFields: Record<string, FormControl>
  private readonly bookingFieldErrors: Record<string, HTMLParagraphElement>

  private readonly bookingList: HTMLDivElement
  private readonly bookingsFeedback: HTMLDivElement
  private readonly bookingsError: HTMLDivElement
  private readonly bookingsErrorText: HTMLParagraphElement
  private readonly retryBookingsButton: HTMLButtonElement
  private readonly refreshDataButton: HTMLButtonElement

  private items: Item[] = []
  private bookings: Booking[] = []
  private searchValue = ''
  private categoryValue: CategoryFilter = CATEGORY_ALL
  private selectedItemId: string | null = null
  private isLoading = false
  private isLoadingBookings = false
  private hasLoaded = false
  private hasLoadedBookings = false
  private isSubmittingBooking = false
  private readonly cancellingBookingIds = new Set<string>()
  private readonly refreshCoordinator = new RefreshCoordinator()

  private readonly handleManualRefresh = (): void => {
    void this.refreshAllData()
  }

  constructor(private readonly documentRef: Document = document) {
    this.itemGrid = requireElement(documentRef, 'item-grid', HTMLDivElement)
    this.searchInput = requireElement(documentRef, 'item-search', HTMLInputElement)
    this.categoryFilter = requireElement(documentRef, 'category-filter', HTMLSelectElement)
    this.itemsCount = requireElement(documentRef, 'items-count', HTMLParagraphElement)
    this.catalogFeedback = requireElement(documentRef, 'catalog-feedback', HTMLDivElement)
    this.storageFeedback = requireElement(documentRef, 'storage-feedback', HTMLDivElement)
    this.catalogError = requireElement(documentRef, 'catalog-error', HTMLDivElement)
    this.catalogErrorText = requireElement(documentRef, 'catalog-error-text', HTMLParagraphElement)
    this.retryButton = requireElement(documentRef, 'retry-load', HTMLButtonElement)
    this.emptyState = requireElement(documentRef, 'catalog-empty', HTMLDivElement)
    this.resetFiltersButton = requireElement(documentRef, 'reset-filters', HTMLButtonElement)
    this.detailsContent = requireElement(documentRef, 'details-content', HTMLDivElement)

    this.bookingForm = requireElement(documentRef, 'booking-form', HTMLFormElement)
    this.bookingItemId = requireElement(documentRef, 'booking-item-id', HTMLInputElement)
    this.bookingSelectedItem = requireElement(
      documentRef,
      'booking-selected-item',
      HTMLParagraphElement,
    )
    this.bookingSubmitButton = requireElement(documentRef, 'booking-submit', HTMLButtonElement)
    this.bookingClearButton = requireElement(documentRef, 'booking-clear', HTMLButtonElement)
    this.bookingFormFeedback = requireElement(documentRef, 'booking-form-feedback', HTMLDivElement)
    this.commentCount = requireElement(documentRef, 'comment-count', HTMLSpanElement)
    this.bookingFields = {
      name: requireElement(documentRef, 'booking-name', HTMLInputElement),
      email: requireElement(documentRef, 'booking-email', HTMLInputElement),
      quantity: requireElement(documentRef, 'booking-quantity', HTMLInputElement),
      comment: requireElement(documentRef, 'booking-comment', HTMLTextAreaElement),
    }
    this.bookingFieldErrors = {
      name: requireElement(documentRef, 'booking-name-error', HTMLParagraphElement),
      email: requireElement(documentRef, 'booking-email-error', HTMLParagraphElement),
      quantity: requireElement(documentRef, 'booking-quantity-error', HTMLParagraphElement),
      comment: requireElement(documentRef, 'booking-comment-error', HTMLParagraphElement),
    }

    this.bookingList = requireElement(documentRef, 'booking-list', HTMLDivElement)
    this.bookingsFeedback = requireElement(documentRef, 'bookings-feedback', HTMLDivElement)
    this.bookingsError = requireElement(documentRef, 'bookings-error', HTMLDivElement)
    this.bookingsErrorText = requireElement(
      documentRef,
      'bookings-error-text',
      HTMLParagraphElement,
    )
    this.retryBookingsButton = requireElement(documentRef, 'retry-bookings', HTMLButtonElement)
    this.refreshDataButton = requireElement(documentRef, 'refresh-data', HTMLButtonElement)

    this.searchInput.addEventListener('input', this.handleSearchInput)
    this.categoryFilter.addEventListener('change', this.handleCategoryChange)
    this.itemGrid.addEventListener('defense-select', this.handleItemSelect)
    this.retryButton.addEventListener('click', this.handleManualRefresh)
    this.retryBookingsButton.addEventListener('click', this.handleManualRefresh)
    this.refreshDataButton.addEventListener('click', this.handleManualRefresh)
    this.resetFiltersButton.addEventListener('click', this.resetFilters)
    this.bookingForm.addEventListener('submit', this.handleBookingSubmit)
    this.bookingForm.addEventListener('input', this.handleFormInput)
    this.bookingClearButton.addEventListener('click', this.clearBookingForm)
  }

  async initialize(): Promise<void> {
    this.restoreBrowserState()
    this.updateCommentCount()
    this.renderBookingSelection()
    await this.refreshAllData()
  }

  private restoreBrowserState(): void {
    const warnings: string[] = []
    const storedFilters = loadCatalogFilters()
    if (storedFilters.ok) {
      if (storedFilters.value) {
        this.searchValue = storedFilters.value.search
        this.categoryValue = storedFilters.value.category
        this.searchInput.value = this.searchValue
        this.categoryFilter.value = this.categoryValue
      }
    } else {
      warnings.push(storedFilters.error)
    }

    const storedDraft = loadBookingDraft()
    if (storedDraft.ok) {
      if (storedDraft.value) {
        this.selectedItemId = storedDraft.value.itemId || null
        this.bookingItemId.value = storedDraft.value.itemId
        this.bookingFields.name.value = storedDraft.value.name
        this.bookingFields.email.value = storedDraft.value.email
        this.bookingFields.quantity.value = storedDraft.value.quantity
        this.bookingFields.comment.value = storedDraft.value.comment
      }
    } else {
      warnings.push(storedDraft.error)
    }

    if (warnings.length > 0) {
      this.showStorageFeedback(warnings)
    }
  }

  private readonly handleSearchInput = (): void => {
    this.searchValue = this.searchInput.value
    this.persistCurrentFilters()
    this.renderCatalog()
    this.renderDetails()
  }

  private readonly handleCategoryChange = (): void => {
    const value = this.categoryFilter.value
    this.categoryValue = isCategoryFilter(value) ? value : CATEGORY_ALL
    this.persistCurrentFilters()
    this.renderCatalog()
    this.renderDetails()
  }

  private readonly handleItemSelect = (event: Event): void => {
    const itemId = readSelectedItemId(event)
    if (!itemId || !this.items.some((item) => item.id === itemId)) {
      return
    }

    this.selectedItemId = itemId
    this.bookingItemId.value = itemId
    this.itemGrid.querySelectorAll('dance-item-card').forEach((card) => {
      card.selected = card.item?.id === itemId
    })
    this.clearFieldErrors()
    this.clearBookingFeedback()
    this.renderDetails()
    this.renderBookingSelection()
    this.persistCurrentDraft()
  }

  private updateCommentCount(): void {
    this.commentCount.textContent = String(this.bookingFields.comment.value.length)
  }

  private readonly handleFormInput = (event: Event): void => {
    if (event.target === this.bookingFields.comment) {
      this.updateCommentCount()
    }
    const target = event.target
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      return
    }
    this.clearFieldError(target.name)
    this.persistCurrentDraft()
  }

  private readonly handleBookingSubmit = async (event: Event): Promise<void> => {
    event.preventDefault()
    if (this.isSubmittingBooking) {
      return
    }

    this.clearFieldErrors()
    this.clearBookingFeedback()

    const validation = validateBookingFormData(new FormData(this.bookingForm))
    if (!validation.ok) {
      this.showValidationErrors(validation.errors)
      return
    }

    const selectedItem = this.items.find((item) => item.id === validation.value.itemId)
    if (!selectedItem) {
      this.showFieldError('itemId', 'Выбранное занятие больше недоступно. Выбери другое занятие.')
      return
    }

    this.isSubmittingBooking = true
    this.bookingSubmitButton.disabled = true
    this.bookingSubmitButton.textContent = 'Отправляем заявку…'
    this.bookingForm.setAttribute('aria-busy', 'true')

    try {
      const createdBooking = await createBooking(validation.value)
      this.bookings = [
        createdBooking,
        ...this.bookings.filter((booking) => booking.id !== createdBooking.id),
      ]
      this.hasLoadedBookings = true
      this.renderBookings()

      // POST уже сохранён: очищаем поля до GET и никогда не повторяем создание автоматически.
      this.bookingForm.reset()
      this.updateCommentCount()
      this.bookingItemId.value = this.selectedItemId ?? ''
      const draftClearResult = clearBookingDraft()
      if (!draftClearResult.ok) {
        this.showStorageFeedback([draftClearResult.error])
      }
      this.clearFieldErrors()
      this.renderBookingSelection()

      const refreshed = await this.refreshAllData(true)
      if (refreshed) {
        this.showBookingFeedback(
          'Заявка сохранена! Количество мест и список бронирований обновлены.',
          'success',
        )
      } else {
        this.showBookingFeedback(
          'Заявка уже сохранена, но обновить данные не удалось. Не отправляй её повторно — нажми «Обновить данные».',
          'warning',
        )
      }
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'CAPACITY_EXCEEDED') {
        this.showFieldError('quantity', error.message)
        this.showBookingFeedback(
          'Свободных мест меньше, чем указано в заявке. Измени количество или выбери другое занятие.',
          'error',
        )
      } else if (error instanceof ApiClientError && error.status === 0) {
        this.showBookingFeedback(
          'Не удалось определить, сохранил ли сервер заявку. Сначала обнови список заявок и только после проверки решай, нужно ли повторять отправку.',
          'warning',
        )
      } else {
        this.showBookingFeedback(
          getErrorMessage(error, 'Не удалось создать заявку. Проверь данные и попробуй ещё раз.'),
          'error',
        )
      }
    } finally {
      this.isSubmittingBooking = false
      this.bookingSubmitButton.disabled = false
      this.bookingSubmitButton.textContent = 'Отправить заявку ↗'
      this.bookingForm.removeAttribute('aria-busy')
    }
  }

  private readonly clearBookingForm = (): void => {
    this.bookingForm.reset()
    this.updateCommentCount()
    const draftClearResult = clearBookingDraft()
    if (!draftClearResult.ok) {
      this.showStorageFeedback([draftClearResult.error])
    }
    this.selectedItemId = null
    this.bookingItemId.value = ''
    this.itemGrid.querySelectorAll('dance-item-card').forEach((card) => {
      card.selected = false
    })
    this.clearFieldErrors()
    this.clearBookingFeedback()
    this.renderDetails()
    this.renderBookingSelection()
  }

  private readonly resetFilters = (): void => {
    this.searchValue = ''
    this.categoryValue = CATEGORY_ALL
    this.searchInput.value = ''
    this.categoryFilter.value = CATEGORY_ALL
    this.persistCurrentFilters()
    this.renderCatalog()
    this.renderDetails()
  }

  private persistCurrentDraft(): void {
    const result = saveBookingDraft({
      itemId: this.selectedItemId ?? '',
      name: this.bookingFields.name.value,
      email: this.bookingFields.email.value,
      quantity: this.bookingFields.quantity.value,
      comment: this.bookingFields.comment.value,
    })
    if (!result.ok) {
      this.showStorageFeedback([result.error])
    }
  }

  private persistCurrentFilters(): void {
    const result = saveCatalogFilters({
      search: this.searchValue,
      category: this.categoryValue,
    })
    if (!result.ok) {
      this.showStorageFeedback([result.error])
    }
  }

  private showStorageFeedback(messages: string[]): void {
    this.storageFeedback.textContent = messages.join(' ')
    this.storageFeedback.hidden = messages.length === 0
  }

  private readonly refreshAllData = (force = false): Promise<boolean> =>
    this.refreshCoordinator.run(() => this.performDataRefresh(), force)

  private async performDataRefresh(): Promise<boolean> {
    this.isLoading = true
    this.isLoadingBookings = true
    this.catalogError.hidden = true
    this.bookingsError.hidden = true
    this.bookingList.setAttribute('aria-busy', 'true')
    this.refreshDataButton.disabled = true
    this.retryButton.disabled = true
    this.retryBookingsButton.disabled = true
    this.renderCatalog()
    this.renderBookings()

    const [itemsResult, bookingsResult] = await Promise.allSettled([getItems(), getBookings()])
    let itemsLoaded = false
    let bookingsLoaded = false

    if (itemsResult.status === 'fulfilled') {
      this.items = itemsResult.value
      this.hasLoaded = true
      itemsLoaded = true
    } else {
      const reason = getErrorMessage(itemsResult.reason, 'неизвестная ошибка').replace(/\.$/, '')
      const message = `Не удалось загрузить каталог: ${reason}. Повторите попытку.`
      this.catalogErrorText.textContent = this.hasLoaded
        ? `${message} Отображаются последние успешно загруженные данные.`
        : message
      this.catalogError.hidden = false
    }

    if (bookingsResult.status === 'fulfilled') {
      this.bookings = bookingsResult.value
      this.hasLoadedBookings = true
      bookingsLoaded = true
    } else {
      const message = getErrorMessage(bookingsResult.reason, 'Не удалось загрузить список заявок.')
      this.bookingsErrorText.textContent = this.hasLoadedBookings
        ? `${message} Отображается последний успешно загруженный список.`
        : message
      this.bookingsError.hidden = false
    }

    this.isLoading = false
    this.isLoadingBookings = false
    this.refreshDataButton.disabled = false
    this.retryButton.disabled = false
    this.retryBookingsButton.disabled = false
    this.bookingList.setAttribute('aria-busy', 'false')
    this.renderCatalog()
    this.renderDetails()
    this.renderBookingSelection()
    this.renderBookings()

    if (itemsLoaded && bookingsLoaded) {
      this.catalogError.hidden = true
      this.bookingsError.hidden = true
      this.clearBookingsFeedback()
      if (
        !this.isSubmittingBooking &&
        !this.bookingFormFeedback.hidden &&
        this.bookingFormFeedback.classList.contains('booking-form__feedback--warning')
      ) {
        this.showBookingFeedback(
          'Данные обновлены. Проверь список заявок перед повторной отправкой.',
          'info',
        )
      }
    } else {
      const failedParts = [
        ...(!itemsLoaded ? ['каталог'] : []),
        ...(!bookingsLoaded ? ['список заявок'] : []),
      ]
      this.showBookingsFeedback(
        `Не удалось полностью обновить данные: ${failedParts.join(' и ')}. Повтори попытку.`,
        'warning',
      )
    }

    return itemsLoaded && bookingsLoaded
  }

  private getVisibleItems(): Item[] {
    return filterCatalogItems(this.items, this.searchValue, this.categoryValue)
  }

  private renderCatalog(): void {
    if (this.isLoading && !this.hasLoaded) {
      this.itemsCount.textContent = 'Загружаем занятия…'
      this.catalogFeedback.textContent = 'Подбираем занятия для тебя.'
      this.catalogFeedback.hidden = false
      this.emptyState.hidden = true
      return
    }

    if (!this.hasLoaded && !this.catalogError.hidden) {
      this.itemsCount.textContent = 'Каталог временно недоступен'
      this.catalogFeedback.hidden = true
      this.emptyState.hidden = true
      this.itemGrid.replaceChildren()
      return
    }

    const visibleItems = this.getVisibleItems()
    const hasItems = this.items.length > 0
    this.itemsCount.textContent = hasItems
      ? `Показано ${visibleItems.length} из ${this.items.length}`
      : 'Занятий пока нет'

    this.catalogFeedback.hidden = !this.isLoading
    if (this.isLoading) {
      this.catalogFeedback.textContent = 'Обновляем каталог…'
    }

    this.itemGrid.replaceChildren()
    visibleItems.forEach((item) => {
      const card = this.documentRef.createElement('dance-item-card')
      card.item = item
      card.selected = item.id === this.selectedItemId
      card.dataset.testid = 'item-card'
      card.setAttribute('role', 'listitem')
      this.itemGrid.append(card)
    })

    const noMatches = hasItems && visibleItems.length === 0
    this.emptyState.hidden = !noMatches

    if (!hasItems && this.hasLoaded) {
      this.catalogFeedback.textContent = 'Каталог пока пуст. Загляни чуть позже.'
      this.catalogFeedback.hidden = false
    }
  }

  private renderDetails(): void {
    const selectedItem = this.items.find((item) => item.id === this.selectedItemId)
    this.detailsContent.replaceChildren()

    if (!this.selectedItemId) {
      const empty = this.documentRef.createElement('div')
      empty.className = 'selection-panel__empty'
      empty.append(createTextElement(this.documentRef, 'span', 'selection-panel__mark', '✳'))
      const copy = this.documentRef.createElement('div')
      copy.append(
        createTextElement(this.documentRef, 'h3', '', 'Пока ничего не выбрано'),
        createTextElement(
          this.documentRef,
          'p',
          '',
          'Нажми «Выбрать занятие» на карточке, чтобы увидеть подробности здесь.',
        ),
      )
      empty.append(copy)
      this.detailsContent.append(empty)
      return
    }

    if (!selectedItem) {
      const warning = createTextElement(
        this.documentRef,
        'p',
        'selection-panel__filtered-note',
        'Выбранное занятие больше не найдено в каталоге. Поля формы сохранены; выбери другое занятие.',
      )
      this.detailsContent.append(warning)
      return
    }

    const panel = this.documentRef.createElement('article')
    panel.className = 'selection-detail'
    const copy = this.documentRef.createElement('div')
    copy.className = 'selection-detail__copy'
    copy.append(
      createTextElement(
        this.documentRef,
        'p',
        'eyebrow',
        ITEM_CATEGORY_LABELS[selectedItem.category],
      ),
      createTextElement(this.documentRef, 'h3', 'selection-detail__title', selectedItem.title),
      createTextElement(
        this.documentRef,
        'p',
        'selection-detail__description',
        selectedItem.description,
      ),
    )

    const facts = this.documentRef.createElement('dl')
    facts.className = 'selection-detail__facts'
    facts.append(
      createTextElement(this.documentRef, 'dt', '', 'Темп занятия'),
      createTextElement(this.documentRef, 'dd', '', selectedItem.feature),
      createTextElement(this.documentRef, 'dt', '', 'Свободные места'),
      createTextElement(
        this.documentRef,
        'dd',
        '',
        `${selectedItem.remaining} из ${selectedItem.capacity}`,
      ),
    )

    const note = createTextElement(
      this.documentRef,
      'p',
      'selection-detail__note',
      selectedItem.remaining > 0
        ? 'Занятие выбрано. Теперь можно оформить бронирование ниже.'
        : 'Свободных мест сейчас нет. Можно выбрать другое занятие.',
    )
    panel.append(copy, facts, note)
    this.detailsContent.append(panel)

    const isVisible = this.getVisibleItems().some((item) => item.id === selectedItem.id)
    if (!isVisible) {
      const filteredNote = createTextElement(
        this.documentRef,
        'p',
        'selection-panel__filtered-note',
        'Выбранное занятие скрыто текущими фильтрами. Сброс фильтров не отменит выбор.',
      )
      this.detailsContent.append(filteredNote)
    }
  }

  private renderBookingSelection(): void {
    const selectedItem = this.items.find((item) => item.id === this.selectedItemId)
    this.bookingItemId.value = this.selectedItemId ?? ''

    if (!this.selectedItemId) {
      this.bookingSelectedItem.textContent = 'Сначала выбери занятие в каталоге.'
      this.bookingSelectedItem.classList.remove('booking-selected__value--warning')
      return
    }

    if (!selectedItem) {
      this.bookingSelectedItem.textContent =
        'Занятие больше недоступно. Выбери другое; остальные поля формы можно сохранить.'
      this.bookingSelectedItem.classList.add('booking-selected__value--warning')
      return
    }

    this.bookingSelectedItem.textContent = `${selectedItem.title} · ${selectedItem.remaining} свободных мест`
    this.bookingSelectedItem.classList.remove('booking-selected__value--warning')
  }

  private renderBookings(): void {
    this.bookingList.replaceChildren()

    if (!this.hasLoadedBookings) {
      const message = this.isLoadingBookings
        ? 'Загружаем список заявок…'
        : 'Список заявок пока недоступен. Попробуй обновить данные.'
      this.bookingList.append(
        createTextElement(this.documentRef, 'p', 'booking-list__message', message),
      )
      return
    }

    if (this.bookings.length === 0) {
      const empty = this.documentRef.createElement('div')
      empty.className = 'booking-list__empty'
      empty.append(createTextElement(this.documentRef, 'span', '', '✳'))
      empty.append(
        createTextElement(
          this.documentRef,
          'p',
          '',
          'Пока нет заявок. Стань первым, кто забронирует место!',
        ),
      )
      this.bookingList.append(empty)
      return
    }

    this.bookings.forEach((booking) => {
      this.bookingList.append(this.createBookingElement(booking))
    })
  }

  private createBookingElement(booking: Booking): HTMLElement {
    const item = this.items.find((candidate) => candidate.id === booking.itemId)
    const entry = this.documentRef.createElement('article')
    entry.className = `booking-entry${booking.status === 'cancelled' ? ' booking-entry--cancelled' : ''}`
    entry.dataset.testid = 'booking-entry'

    const top = this.documentRef.createElement('div')
    top.className = 'booking-entry__top'
    const date = this.documentRef.createElement('time')
    date.className = 'booking-entry__date'
    date.dateTime = booking.createdAt
    date.textContent = formatCreatedAt(booking.createdAt)
    const status = createTextElement(
      this.documentRef,
      'span',
      `booking-status booking-status--${booking.status}`,
      getBookingStatusLabel(booking.status),
    )
    top.append(date, status)

    const title = createTextElement(
      this.documentRef,
      'h3',
      'booking-entry__title',
      item?.title ?? `Занятие ${booking.itemId}`,
    )
    const facts = this.documentRef.createElement('dl')
    facts.className = 'booking-entry__facts'
    facts.append(
      createTextElement(this.documentRef, 'dt', '', 'Участник'),
      createTextElement(this.documentRef, 'dd', '', booking.name),
      createTextElement(this.documentRef, 'dt', '', 'Места'),
      createTextElement(this.documentRef, 'dd', '', String(booking.quantity)),
      createTextElement(this.documentRef, 'dt', '', 'Email'),
      createTextElement(this.documentRef, 'dd', '', booking.email),
    )

    entry.append(top, title, facts)
    if (booking.comment.length > 0) {
      const comment = this.documentRef.createElement('p')
      comment.className = 'booking-entry__comment'
      comment.append(createTextElement(this.documentRef, 'span', '', 'Комментарий: '))
      comment.append(this.documentRef.createTextNode(booking.comment))
      entry.append(comment)
    }

    if (booking.status === 'active') {
      const actions = this.documentRef.createElement('div')
      actions.className = 'booking-entry__actions'
      const cancelButton = createTextElement(
        this.documentRef,
        'button',
        'booking-cancel',
        this.cancellingBookingIds.has(booking.id) ? 'Отменяем…' : 'Отменить заявку',
      )
      cancelButton.type = 'button'
      cancelButton.disabled = this.cancellingBookingIds.has(booking.id)
      cancelButton.dataset.testid = 'cancel-booking'
      cancelButton.setAttribute(
        'aria-label',
        `Отменить заявку на занятие «${item?.title ?? booking.itemId}»`,
      )
      cancelButton.addEventListener('click', () => {
        void this.cancelBookingById(booking.id)
      })
      actions.append(cancelButton)
      entry.append(actions)
    }

    return entry
  }

  private async cancelBookingById(id: string): Promise<void> {
    if (this.cancellingBookingIds.has(id)) {
      return
    }

    this.cancellingBookingIds.add(id)
    this.renderBookings()

    try {
      const cancelledBooking = await cancelBooking(id)
      this.bookings = this.bookings.map((booking) =>
        booking.id === cancelledBooking.id ? cancelledBooking : booking,
      )
      this.renderBookings()

      const refreshed = await this.refreshAllData(true)
      if (refreshed) {
        this.showBookingsFeedback(
          'Заявка отменена. Освободившиеся места снова доступны в каталоге.',
          'success',
        )
      } else {
        this.showBookingsFeedback(
          'Заявка уже отменена, но обновить данные не удалось. Нажми «Обновить данные»; повторно отменять её не нужно.',
          'warning',
        )
      }
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 0) {
        const refreshed = await this.refreshAllData(true)
        this.showBookingsFeedback(
          refreshed
            ? 'Не удалось получить ответ на отмену. Данные обновлены: проверь статус заявки в списке.'
            : 'Не удалось получить ответ на отмену и обновить данные. Не отправляй запрос повторно автоматически — сначала восстанови соединение и обнови список.',
          'warning',
        )
      } else {
        this.showBookingsFeedback(
          getErrorMessage(
            error,
            'Не удалось отменить заявку. Проверь соединение и попробуй ещё раз.',
          ),
          'error',
        )
      }
    } finally {
      this.cancellingBookingIds.delete(id)
      this.renderBookings()
    }
  }

  private showValidationErrors(errors: FieldError[]): void {
    errors.forEach((error) => {
      this.showFieldError(error.field, error.message)
    })

    const formError = errors.find((error) => error.field === '_form')
    if (formError) {
      this.showBookingFeedback(formError.message, 'error')
    }
  }

  private showFieldError(field: string, message: string): void {
    if (field === 'itemId') {
      this.showBookingFeedback(message, 'error')
      return
    }

    const control = this.bookingFields[field]
    const errorElement = this.bookingFieldErrors[field]
    if (!control || !errorElement) {
      this.showBookingFeedback(message, 'error')
      return
    }

    control.setAttribute('aria-invalid', 'true')
    errorElement.textContent = message
    errorElement.hidden = false
  }

  private clearFieldError(field: string): void {
    const control = this.bookingFields[field]
    const errorElement = this.bookingFieldErrors[field]
    if (!control || !errorElement) {
      return
    }

    control.removeAttribute('aria-invalid')
    errorElement.textContent = ''
    errorElement.hidden = true
  }

  private clearFieldErrors(): void {
    Object.keys(this.bookingFields).forEach((field) => this.clearFieldError(field))
  }

  private showBookingFeedback(message: string, kind: FeedbackKind): void {
    this.bookingFormFeedback.className = `booking-form__feedback booking-form__feedback--${kind}`
    this.bookingFormFeedback.textContent = message
    this.bookingFormFeedback.setAttribute('role', kind === 'error' ? 'alert' : 'status')
    this.bookingFormFeedback.hidden = false
  }

  private clearBookingFeedback(): void {
    this.bookingFormFeedback.textContent = ''
    this.bookingFormFeedback.hidden = true
    this.bookingFormFeedback.className = 'booking-form__feedback'
  }

  private showBookingsFeedback(message: string, kind: FeedbackKind): void {
    this.bookingsFeedback.className = `bookings-feedback bookings-feedback--${kind}`
    this.bookingsFeedback.textContent = message
    this.bookingsFeedback.setAttribute('role', kind === 'error' ? 'alert' : 'status')
    this.bookingsFeedback.hidden = false
  }

  private clearBookingsFeedback(): void {
    this.bookingsFeedback.textContent = ''
    this.bookingsFeedback.hidden = true
    this.bookingsFeedback.className = 'bookings-feedback'
  }
}
