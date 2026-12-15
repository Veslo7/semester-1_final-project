import { afterEach, describe, expect, it, vi } from 'vitest'

type Listener = (event: Event) => void

class FakeElement {
  textContent = ''
  readonly attributes = new Map<string, string>()
  readonly listeners = new Map<string, Set<Listener>>()

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  toggleAttribute(name: string, force: boolean): void {
    if (force) {
      this.attributes.set(name, '')
    } else {
      this.attributes.delete(name)
    }
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatchEvent(event: Event): boolean {
    this.listeners.get(event.type)?.forEach((listener) => listener(event))
    return true
  }
}

class FakeButton extends FakeElement {
  click(): void {
    this.dispatchEvent(new Event('click'))
  }
}

class FakeShadowRoot {
  innerHTML = ''
  private readonly elements = new Map<string, FakeElement>([
    ['button', new FakeButton()],
    ['.item-card__category', new FakeElement()],
    ['.item-card__index', new FakeElement()],
    ['.item-card__title', new FakeElement()],
    ['.item-card__description', new FakeElement()],
    ['.item-card__feature-value', new FakeElement()],
    ['.item-card__places', new FakeElement()],
    ['.item-card__action', new FakeElement()],
  ])

  querySelector(selector: string): FakeElement | null {
    return this.elements.get(selector) ?? null
  }
}

class FakeHTMLElement extends FakeElement {
  shadowRoot: FakeShadowRoot | null = null

  attachShadow(): FakeShadowRoot {
    this.shadowRoot = new FakeShadowRoot()
    return this.shadowRoot
  }
}

class FakeCustomEvent<T> extends Event {
  readonly detail: T

  constructor(type: string, init: CustomEventInit<T>) {
    super(type, init)
    this.detail = init.detail as T
  }
}

const registry = new Map<string, CustomElementConstructor>()
const customElementsStub = {
  define(name: string, constructor: CustomElementConstructor): void {
    registry.set(name, constructor)
  },
  get(name: string): CustomElementConstructor | undefined {
    return registry.get(name)
  },
}

const validItem = {
  id: 'item-a',
  title: 'Основы современной хореографии',
  category: 'solo' as const,
  description:
    'Постепенно освоим базовые движения современной хореографии, работу с весом тела и выразительные переходы между комбинациями.',
  feature: 'Спокойный темп',
  capacity: 5,
  remaining: 3,
}

afterEach(() => {
  vi.unstubAllGlobals()
  registry.clear()
  vi.resetModules()
})

describe('DanceItemCard Web Component', () => {
  it('передаёт занятие через публичное свойство и синхронизирует выбор', async () => {
    vi.stubGlobal('HTMLElement', FakeHTMLElement)
    vi.stubGlobal('HTMLButtonElement', FakeButton)
    vi.stubGlobal('CustomEvent', FakeCustomEvent)
    vi.stubGlobal('customElements', customElementsStub)

    const { DanceItemCard } = await import('../src/components/item-card')
    const card = new DanceItemCard()
    const root = card.shadowRoot as unknown as FakeShadowRoot
    const button = root.querySelector('button') as FakeButton
    const title = root.querySelector('.item-card__title')

    card.item = validItem
    card.selected = true
    card.connectedCallback()

    expect(card.item).toEqual(validItem)
    expect(card.selected).toBe(true)
    expect(title?.textContent).toBe(validItem.title)
    expect(button.attributes.get('aria-pressed')).toBe('true')
    expect(root.querySelector('.item-card__action')?.textContent).toBe('Выбрано ✓')

    card.selected = false
    expect(card.selected).toBe(false)
    expect(button.attributes.get('aria-pressed')).toBe('false')
  })

  it('удаляет обработчик при отключении и повторно подключает его без дублирования', async () => {
    vi.stubGlobal('HTMLElement', FakeHTMLElement)
    vi.stubGlobal('HTMLButtonElement', FakeButton)
    vi.stubGlobal('CustomEvent', FakeCustomEvent)
    vi.stubGlobal('customElements', customElementsStub)

    const { DanceItemCard } = await import('../src/components/item-card')
    const card = new DanceItemCard()
    const root = card.shadowRoot as unknown as FakeShadowRoot
    const button = root.querySelector('button') as FakeButton
    const received: CustomEvent<{ itemId: string }>[] = []

    card.item = validItem
    card.addEventListener('defense-select', (event) => {
      received.push(event as CustomEvent<{ itemId: string }>)
    })

    card.connectedCallback()
    card.disconnectedCallback()
    button.click()
    expect(received).toHaveLength(0)

    card.connectedCallback()
    card.connectedCallback()
    button.click()

    expect(received).toHaveLength(1)
    expect(received[0]?.detail).toEqual({ itemId: validItem.id })
    expect(received[0]?.bubbles).toBe(true)
    expect(received[0]?.composed).toBe(true)

    card.disconnectedCallback()
    button.click()
    expect(received).toHaveLength(1)
  })
})
