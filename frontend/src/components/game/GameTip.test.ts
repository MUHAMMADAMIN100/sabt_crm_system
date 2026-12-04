// Слой подсказок игры (GameTip, владелец 05.12.2026, п.1): мышь — через 150 мс и не раньше, фокус —
// сразу, Esc — скрыть (полный экран не трогаем), долгий тап — показать и погасить клик, SVG-цели,
// нативный title возвращается после ухода указателя.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TIP_TIMING, installGameTips } from './GameTip'

type PInit = { pointerType?: string; pointerId?: number; clientX?: number; clientY?: number; relatedTarget?: EventTarget | null; buttons?: number }

/** PointerEvent в jsdom есть не везде — собираем из MouseEvent с нужными полями. */
function pe(type: string, init: PInit = {}): MouseEvent {
  const e = new MouseEvent(type, {
    bubbles: true, cancelable: true, composed: true,
    clientX: init.clientX ?? 0, clientY: init.clientY ?? 0, relatedTarget: init.relatedTarget ?? null, buttons: init.buttons ?? 0,
  })
  Object.defineProperty(e, 'pointerType', { value: init.pointerType ?? 'mouse' })
  Object.defineProperty(e, 'pointerId', { value: init.pointerId ?? 1 })
  return e
}

const tipEl = () => document.querySelector<HTMLElement>('[role="tooltip"]')
const shown = () => {
  const t = tipEl()
  return !!t && !t.hidden
}

let off: () => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  off = installGameTips({ everywhere: true })
})
afterEach(() => {
  off()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('GameTip', () => {
  it('мышь: подсказка через 150 мс и не раньше, с заголовком и текстом', () => {
    document.body.innerHTML = '<button id="b" data-tip-t="Сундук дня" data-tip="Закройте все задачи дня.">x</button>'
    const b = document.getElementById('b')!
    b.dispatchEvent(pe('pointerover'))
    vi.advanceTimersByTime(TIP_TIMING.show - 10)
    expect(shown()).toBe(false)
    vi.advanceTimersByTime(20)
    expect(shown()).toBe(true)
    expect(tipEl()!.textContent).toContain('Сундук дня')
    expect(tipEl()!.textContent).toContain('Закройте все задачи дня.')
    expect(b.getAttribute('aria-describedby')).toBe(tipEl()!.id)
  })

  it('фокус с клавиатуры — сразу; Esc скрывает и помечает событие (GameStage не выходит из полного экрана)', () => {
    document.body.innerHTML = '<button id="b" data-tip="Серия дней">x</button>'
    const b = document.getElementById('b') as HTMLButtonElement
    b.focus()
    expect(shown()).toBe(true)
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    b.dispatchEvent(esc)
    expect(esc.defaultPrevented).toBe(true)
    expect(shown()).toBe(false)
    expect(b.hasAttribute('aria-describedby')).toBe(false)
  })

  it('долгий тап 450 мс показывает подсказку и гасит клик', () => {
    document.body.innerHTML = '<button id="b" data-tip="Кирпич — задача в срок">x</button>'
    const b = document.getElementById('b')!
    const onClick = vi.fn()
    b.addEventListener('click', onClick)
    b.dispatchEvent(pe('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 }))
    vi.advanceTimersByTime(TIP_TIMING.long - 10)
    expect(shown()).toBe(false)
    vi.advanceTimersByTime(20)
    expect(shown()).toBe(true)
    b.dispatchEvent(pe('pointerup', { pointerType: 'touch' }))
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(onClick).not.toHaveBeenCalled()
    // следующий тап в любом месте закрывает
    document.body.dispatchEvent(pe('pointerdown', { pointerType: 'touch', pointerId: 2 }))
    expect(shown()).toBe(false)
  })

  it('палец сдвинулся больше чем на 8 px — это не долгий тап', () => {
    document.body.innerHTML = '<button id="b" data-tip="Энергия">x</button>'
    const b = document.getElementById('b')!
    b.dispatchEvent(pe('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 }))
    b.dispatchEvent(pe('pointermove', { pointerType: 'touch', clientX: 30, clientY: 10 }))
    vi.advanceTimersByTime(TIP_TIMING.long + 50)
    expect(shown()).toBe(false)
  })

  it('работает на <path data-tip> внутри <svg>', () => {
    document.body.innerHTML = '<svg><g><path id="p" data-tip-t="Офис" data-tip="Здесь работают все, кто на смене." d="M0 0h10v10z"/></g></svg>'
    const p = document.getElementById('p')!
    p.dispatchEvent(pe('pointerover'))
    vi.advanceTimersByTime(TIP_TIMING.show + 10)
    expect(shown()).toBe(true)
    expect(tipEl()!.textContent).toContain('Офис')
  })

  it('нативный title на время наведения снимается и после ухода указателя возвращается', () => {
    document.body.innerHTML = '<div><span id="s" title="Строители: задачи в работе">x</span><i id="o">o</i></div>'
    const s = document.getElementById('s')!
    const o = document.getElementById('o')!
    s.dispatchEvent(pe('pointerover'))
    expect(s.hasAttribute('title')).toBe(false)
    vi.advanceTimersByTime(TIP_TIMING.show + 10)
    expect(tipEl()!.textContent).toContain('Строители: задачи в работе')
    s.dispatchEvent(pe('pointerout', { relatedTarget: o }))
    vi.advanceTimersByTime(TIP_TIMING.hide + 10)
    expect(shown()).toBe(false)
    expect(s.getAttribute('title')).toBe('Строители: задачи в работе')
  })

  it('значок «?» ([data-tip-toggle]) — тап переключает подсказку', () => {
    document.body.innerHTML = '<button id="h" data-tip-toggle="" data-tip="Ресурсы клана">?</button>'
    const h = document.getElementById('h')!
    h.dispatchEvent(pe('pointerdown', { pointerType: 'touch' }))
    h.dispatchEvent(pe('pointerup', { pointerType: 'touch' }))
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(shown()).toBe(true)
    h.dispatchEvent(pe('pointerdown', { pointerType: 'touch' }))
    h.dispatchEvent(pe('pointerup', { pointerType: 'touch' }))
    h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(shown()).toBe(false)
  })
})
