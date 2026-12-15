import { ITEM_CATEGORY_LABELS, type Item } from '../models/types'

const CARD_STYLES = `
  :host {
    display: block;
    min-width: 0;
    height: 100%;
  }

  .item-card {
    display: flex;
    width: 100%;
    min-height: 100%;
    flex-direction: column;
    padding: 1.35rem;
    border: 1px solid #e8e1db;
    border-radius: 1.2rem;
    background: #fffdfa;
    color: #282333;
    text-align: left;
    cursor: pointer;
    transition: border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease;
  }

  .item-card:hover {
    border-color: #b98bc0;
    box-shadow: 0 14px 34px rgb(46 31 54 / 9%);
    transform: translateY(-3px);
  }

  .item-card:focus-visible {
    outline: 3px solid #8e5c9b;
    outline-offset: 3px;
  }

  :host([selected]) .item-card {
    border-color: #8e5c9b;
    box-shadow: 0 0 0 2px rgb(142 92 155 / 13%);
  }

  .item-card__top,
  .item-card__bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .item-card__category {
    color: #81558b;
    font-size: 0.7rem;
    font-weight: 750;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .item-card__index {
    color: #a49ba5;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .item-card__title {
    margin: 1.5rem 0 0.65rem;
    font-size: 1.25rem;
    font-weight: 720;
    line-height: 1.2;
  }

  .item-card__description {
    display: -webkit-box;
    overflow: hidden;
    margin: 0 0 1.5rem;
    color: #756d78;
    font-size: 0.9rem;
    line-height: 1.55;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
  }

  .item-card__feature {
    margin-top: auto;
    padding: 0.75rem 0;
    border-top: 1px solid #eee8e2;
  }

  .item-card__feature-label {
    display: block;
    margin-bottom: 0.2rem;
    color: #9a909b;
    font-size: 0.68rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .item-card__feature-value {
    color: #423649;
    font-size: 0.88rem;
    font-weight: 650;
  }

  .item-card__bottom {
    margin-top: 0.75rem;
  }

  .item-card__places {
    color: #756d78;
    font-size: 0.78rem;
  }

  .item-card__action {
    color: #8e5c9b;
    font-size: 0.82rem;
    font-weight: 750;
  }

  .item-card__action[hidden] {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .item-card {
      transition: none;
    }
  }
`

const CARD_TEMPLATE = `
  <style>${CARD_STYLES}</style>
  <button class="item-card" type="button" aria-pressed="false">
    <span class="item-card__top">
      <span class="item-card__category"></span>
      <span class="item-card__index"></span>
    </span>
    <span class="item-card__title"></span>
    <span class="item-card__description"></span>
    <span class="item-card__feature">
      <span class="item-card__feature-label">Темп занятия</span>
      <span class="item-card__feature-value"></span>
    </span>
    <span class="item-card__bottom">
      <span class="item-card__places"></span>
      <span class="item-card__action">Выбрать занятие ↗</span>
    </span>
  </button>
`

export class DanceItemCard extends HTMLElement {
  private readonly cardButton: HTMLButtonElement
  private currentItem: Item | null = null

  constructor() {
    super()
    const shadowRoot = this.attachShadow({ mode: 'open' })
    shadowRoot.innerHTML = CARD_TEMPLATE

    const button = shadowRoot.querySelector('button')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Не удалось создать кнопку карточки занятия.')
    }
    this.cardButton = button
  }

  connectedCallback(): void {
    this.cardButton.addEventListener('click', this.handleSelect)
    this.render()
  }

  disconnectedCallback(): void {
    this.cardButton.removeEventListener('click', this.handleSelect)
  }

  /** Передаёт карточке актуальное занятие из API. */
  set item(item: Item) {
    this.currentItem = item
    this.render()
  }

  get item(): Item | null {
    return this.currentItem
  }

  /** Отмечает карточку как выбранную, не раскрывая Shadow DOM наружу. */
  set selected(selected: boolean) {
    this.toggleAttribute('selected', Boolean(selected))
    this.updateSelectionState()
  }

  get selected(): boolean {
    return this.hasAttribute('selected')
  }

  private readonly handleSelect = (): void => {
    if (!this.currentItem) {
      return
    }

    this.dispatchEvent(
      new CustomEvent<{ itemId: string }>('defense-select', {
        bubbles: true,
        composed: true,
        detail: { itemId: this.currentItem.id },
      }),
    )
  }

  private render(): void {
    const item = this.currentItem
    if (!item) {
      return
    }

    const category = this.shadowRoot?.querySelector('.item-card__category')
    const index = this.shadowRoot?.querySelector('.item-card__index')
    const title = this.shadowRoot?.querySelector('.item-card__title')
    const description = this.shadowRoot?.querySelector('.item-card__description')
    const feature = this.shadowRoot?.querySelector('.item-card__feature-value')
    const places = this.shadowRoot?.querySelector('.item-card__places')

    if (category) category.textContent = ITEM_CATEGORY_LABELS[item.category]
    if (index) index.textContent = item.id.toUpperCase()
    if (title) title.textContent = item.title
    if (description) description.textContent = item.description
    if (feature) feature.textContent = item.feature
    if (places) places.textContent = `Свободно: ${item.remaining} из ${item.capacity}`

    this.cardButton.setAttribute('aria-label', `Выбрать занятие «${item.title}»`)
    this.updateSelectionState()
  }

  /** Синхронизирует визуальное состояние карточки и доступное состояние кнопки. */
  private updateSelectionState(): void {
    const selected = this.selected
    this.cardButton.setAttribute('aria-pressed', String(selected))

    const action = this.shadowRoot?.querySelector('.item-card__action')
    if (action) {
      action.textContent = selected ? 'Выбрано ✓' : 'Выбрать занятие ↗'
    }
  }
}

if (!customElements.get('dance-item-card')) {
  customElements.define('dance-item-card', DanceItemCard)
}

declare global {
  interface HTMLElementTagNameMap {
    'dance-item-card': DanceItemCard
  }
}
