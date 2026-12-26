import { describe, expect, it } from 'vitest'
import { pickAnchor, restoreRow } from './keepRowInPlace'

// Строка с заданным положением на экране (в jsdom раскладки нет —
// подставляем getBoundingClientRect сами).
function row(id: string, top: number, height = 40): HTMLElement {
  const el = document.createElement('div')
  el.dataset.leadId = id
  el.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
  return el
}

const view = { top: 60, bottom: 800 }

describe('pickAnchor — какую строку держать на месте', () => {
  it('нужного клиента, если он виден', () => {
    const rows = [row('a', 100), row('b', 140), row('c', 180)]
    expect(pickAnchor(rows, view, 'b')?.dataset.leadId).toBe('b')
  })

  it('нужный клиент ушёл за край — первую видимую строку', () => {
    const rows = [row('a', -200), row('b', 100), row('c', 140)]
    expect(pickAnchor(rows, view, 'a')?.dataset.leadId).toBe('b')
  })

  it('спрятанные копии нулевой высоты пропускаем', () => {
    const rows = [row('a', 0, 0), row('a', 120)]
    expect(pickAnchor(rows, view, 'a')).toBe(rows[1])
  })

  it('видимых строк нет — ничего', () => {
    expect(pickAnchor([row('a', 900)], view, 'a')).toBeNull()
  })
})

describe('restoreRow — строка возвращается туда, где стояла', () => {
  it('строка уехала вниз на 120 — прокрутка на 120 дальше', () => {
    const el = row('a', 420)
    document.body.appendChild(el)
    // jsdom не хранит scrollTop у элементов — берём простой объект.
    const scroller = { scrollTop: 300 } as unknown as HTMLElement
    restoreRow({ el, top: 300, scroller })
    expect(scroller.scrollTop).toBe(420)
    el.remove()
  })

  it('строку убрали из списка — прокрутку не трогаем', () => {
    const el = row('a', 420)
    const scroller = { scrollTop: 300 } as unknown as HTMLElement
    restoreRow({ el, top: 300, scroller })
    expect(scroller.scrollTop).toBe(300)
  })
})
