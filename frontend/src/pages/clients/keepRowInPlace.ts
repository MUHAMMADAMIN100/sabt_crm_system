import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Строка клиента не прыгает, когда открывается или закрывается карточка
 * (владелец 27.12.2026: «исправь прыжок списка»).
 *
 * На компьютере карточка — панель справа, страница «Клиенты» уступает ей
 * место (отступ справа). Список становится уже, строки переносятся и
 * меняют высоту — та, по которой нажали, уезжала, а следующий клик
 * попадал в соседнего клиента. Перед сменой карточки запоминаем, где на
 * экране стояла строка (`data-lead-id`), а после перестройки, до отрисовки,
 * докручиваем прокрутку на разницу.
 */

export type RowSnapshot = { el: HTMLElement; top: number; scroller: HTMLElement }
type View = { top: number; bottom: number }

/** Ближайший предок с вертикальной прокруткой (в CRM — `<main>`).
 *  `<main>` берём, даже если список пока короче экрана: после переноса
 *  строк он может стать длиннее, и докручивать надо именно его. */
export function scrollParentOf(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY
    if ((oy === 'auto' || oy === 'scroll') && (p.tagName === 'MAIN' || p.scrollHeight > p.clientHeight)) return p
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

function viewOf(scroller: HTMLElement): View {
  if (scroller === document.scrollingElement || scroller === document.documentElement) {
    return { top: 0, bottom: window.innerHeight }
  }
  const r = scroller.getBoundingClientRect()
  return { top: r.top, bottom: r.bottom }
}

/** Опорная строка: нужный клиент, если виден; иначе первая видимая строка.
 *  Спрятанные копии (таблица на компьютере / карточки на телефоне) нулевой
 *  высоты не подходят. */
export function pickAnchor(rows: HTMLElement[], view: View, preferId: string | null): HTMLElement | null {
  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return r.height > 0 && r.bottom > view.top && r.top < view.bottom
  }
  const preferred = preferId ? rows.find(el => el.dataset.leadId === preferId) : undefined
  if (preferred && visible(preferred)) return preferred
  return rows.find(visible) ?? null
}

/** Докрутить так, чтобы строка вернулась туда, где стояла. */
export function restoreRow(s: RowSnapshot): void {
  if (!s.el.isConnected) return
  const delta = s.el.getBoundingClientRect().top - s.top
  if (Math.abs(delta) >= 1) s.scroller.scrollTop += delta
}

/**
 * `capture(preferId)` — вызвать прямо перед сменой открытой карточки
 * (preferId — строка, которую держим: при открытии — новый клиент, при
 * закрытии — тот, что был открыт). Поправка — после перестройки, до
 * отрисовки (useLayoutEffect), поэтому глазом сдвиг не виден.
 */
export function useKeepRowInPlace(rootRef: RefObject<HTMLElement>, openId: string | null) {
  const snap = useRef<RowSnapshot | null>(null)

  const capture = useCallback((preferId: string | null) => {
    snap.current = null
    const root = rootRef.current
    if (!root) return
    const scroller = scrollParentOf(root)
    const rows: HTMLElement[] = []
    root.querySelectorAll<HTMLElement>('[data-lead-id]').forEach(el => rows.push(el))
    const el = pickAnchor(rows, viewOf(scroller), preferId)
    if (el) snap.current = { el, top: el.getBoundingClientRect().top, scroller }
  }, [rootRef])

  useLayoutEffect(() => {
    const s = snap.current
    snap.current = null
    if (s) restoreRow(s)
  }, [openId])

  return capture
}
