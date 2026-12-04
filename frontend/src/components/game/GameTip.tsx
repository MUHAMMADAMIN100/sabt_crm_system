// «Игра» v3 (владелец 05.12.2026, п.1): одна подсказка «что это и как работает» на всю игру.
//
// Почему не title: нативная подсказка браузера появляется через секунду, на SVG часто молчит,
// на телефоне и с клавиатуры её не видно. Этот слой слушает document и показывает стилизованную
// подсказку для любого элемента игры с data-tip (или старым title):
//   - мышь — через 150 мс (сразу, если подсказка только что была видна), уходит через 100 мс,
//     от колеса и нажатия (начала перетаскивания карты);
//   - фокус с клавиатуры (не от нажатия) — сразу; Esc скрывает (полный экран не закрывается);
//   - палец — долгий тап 450 мс (сдвиг < 8 px), клик после него гасится; тап по «?»
//     ([data-tip-toggle], gameUi → Hint) переключает. Закрывается следующим тапом или через 5 с.
// Цель ищется через closest — работает и на <g>/<path> внутри SVG. Нативный title на время
// наведения переносится в data-tip-native (без двойной подсказки) и потом возвращается.
// Слой ставится один раз (autoInstallGameTips из gameUi) и работает только на /game/*.
// Положение — transform, пересчёт в rAF, пока подсказка открыта (карта двигается и масштабируется).
// Где есть popover API — верхний слой браузера (поверх полного экрана и окна объекта).
import type { ReactNode } from 'react'
import { tip, type TipArg } from '@/lib/game/tips'
import './gameTip.css'

const SEL = '[data-tip],[data-tip-native],[title]'
const TOGGLE = '[data-tip-toggle]'
const ID = 'g-tip'
export const TIP_TIMING = { show: 150, warm: 600, hide: 100, long: 450, slop: 8, touch: 5000 } as const
const GAP = 10
const EDGE = 8

type Mode = 'hover' | 'focus' | 'touch' | 'pin'

export interface GameTipOptions {
  /** Работать на любой странице (для тестов). По умолчанию — только на /game/*. */
  everywhere?: boolean
}

let uninstallCur: (() => void) | null = null
let users = 0
let autoDone = false

/** Поставить слой подсказок (повторный вызов не ставит второй). Возвращает «снять». */
export function installGameTips(opts: GameTipOptions = {}): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => undefined
  users++
  if (!uninstallCur) uninstallCur = mount(opts)
  let done = false
  return () => {
    if (done) return
    done = true
    users = Math.max(0, users - 1)
    if (users === 0 && uninstallCur) {
      uninstallCur()
      uninstallCur = null
    }
  }
}

/** Один слой на всё приложение — зовут модули страниц игры (gameUi). В тестах не ставится сам. */
export function autoInstallGameTips(): void {
  if (autoDone || typeof window === 'undefined') return
  if (import.meta.env?.MODE === 'test') return
  autoDone = true
  installGameTips()
}

/** Слово-термин с подсказкой: пунктир снизу, фокус с клавиатуры. */
export function Term({ k, children, className }: { k: TipArg; children: ReactNode; className?: string }) {
  return (
    <span tabIndex={0} className={['g-term', className].filter(Boolean).join(' ')} {...tip(k)}>
      {children}
    </span>
  )
}

function mount(opts: GameTipOptions): () => void {
  const doc = document
  const win = window
  const now = () => Date.now()
  const rafFn: (cb: () => void) => number = typeof win.requestAnimationFrame === 'function'
    ? cb => win.requestAnimationFrame(cb)
    : cb => win.setTimeout(cb, 16)
  const cafFn: (id: number) => void = typeof win.cancelAnimationFrame === 'function'
    ? id => win.cancelAnimationFrame(id)
    : id => win.clearTimeout(id)

  let box: HTMLDivElement | null = null
  let tEl: HTMLParagraphElement | null = null
  let xEl: HTMLParagraphElement | null = null
  let native = false

  let cur: Element | null = null
  let mode: Mode | null = null
  let pending: Element | null = null
  let stashed: Element | null = null
  let describedPrev: string | null = null
  let showT = 0
  let hideT = 0
  let longT = 0
  let autoT = 0
  let raf = 0
  let lastHide = -Infinity
  let lastRect = ''
  let press: { id: number; x: number; y: number } | null = null
  let eatClickUntil = 0
  let lastDownAt = -Infinity

  const inScope = () => {
    if (opts.everywhere) return true
    try { return win.location.pathname.startsWith('/game') } catch { return false }
  }

  const textOf = (el: Element) =>
    (el.getAttribute('data-tip') || el.getAttribute('data-tip-native') || el.getAttribute('title') || '').trim()

  const find = (node: EventTarget | null): Element | null => {
    if (!(node instanceof Element)) return null
    if (box && box.contains(node)) return null
    const el = node.closest(SEL)
    if (!el || el === doc.documentElement || el === doc.body) return null
    if (el.closest('[data-tip-off]')) return null
    return textOf(el) ? el : null
  }

  // ---- нативный title: на время наведения — в data-tip-native ----
  const unstash = () => {
    const el = stashed
    stashed = null
    if (!el) return
    const n = el.getAttribute('data-tip-native')
    el.removeAttribute('data-tip-native')
    if (n != null && !el.hasAttribute('title')) el.setAttribute('title', n)
  }
  const stash = (el: Element) => {
    if (stashed === el) return
    unstash()
    const t = el.getAttribute('title')
    if (t != null) {
      el.setAttribute('data-tip-native', t)
      el.removeAttribute('title')
      stashed = el
    } else if (el.hasAttribute('data-tip-native')) {
      stashed = el
    }
  }

  const ensureBox = (): HTMLDivElement => {
    if (box) return box
    const b = doc.createElement('div')
    b.id = ID
    b.className = 'g-tip'
    b.setAttribute('role', 'tooltip')
    const inner = doc.createElement('div')
    inner.className = 'g-tip-inner'
    const body = doc.createElement('div')
    body.className = 'g-tip-box'
    tEl = doc.createElement('p')
    tEl.className = 'g-tip-t'
    xEl = doc.createElement('p')
    xEl.className = 'g-tip-x'
    const arrow = doc.createElement('span')
    arrow.className = 'g-tip-arrow'
    arrow.setAttribute('aria-hidden', 'true')
    body.append(tEl, xEl)
    inner.append(body, arrow)
    b.append(inner)
    native = typeof (b as HTMLElement & { showPopover?: unknown }).showPopover === 'function'
    if (native) b.setAttribute('popover', 'manual')
    else b.hidden = true
    box = b
    return b
  }

  const isOpen = () => {
    if (!box) return false
    if (!native) return !box.hidden
    try { return box.matches(':popover-open') } catch { return false }
  }

  const detach = () => {
    if (!cur) return
    if (describedPrev) cur.setAttribute('aria-describedby', describedPrev)
    else cur.removeAttribute('aria-describedby')
    describedPrev = null
    if (stashed === cur) unstash()
  }

  const place = () => {
    if (!cur || !box) return
    if (!cur.isConnected) { hide(); return }
    const r = cur.getBoundingClientRect()
    const vw = win.innerWidth || doc.documentElement.clientWidth || 0
    const vh = win.innerHeight || doc.documentElement.clientHeight || 0
    // цель уехала за экран (карту утащили) — подсказку убираем
    if (vh > 0 && vw > 0 && (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw)) { hide(); return }
    const key = `${r.left}|${r.top}|${r.width}|${r.height}|${vw}|${vh}`
    if (key === lastRect) return
    lastRect = key
    const w = box.offsetWidth
    const h = box.offsetHeight
    const cx = r.left + r.width / 2
    const x = Math.round(Math.max(EDGE, Math.min(cx - w / 2, vw - w - EDGE)))
    let side: 'top' | 'bottom' = 'top'
    let y = Math.round(r.top - h - GAP)
    if (y < EDGE) {
      side = 'bottom'
      y = Math.round(Math.min(r.bottom + GAP, Math.max(EDGE, vh - h - EDGE)))
    }
    box.style.transform = `translate3d(${x}px, ${y}px, 0)`
    box.style.setProperty('--g-tip-ax', `${Math.round(Math.max(12, Math.min(w - 12, cx - x)))}px`)
    box.setAttribute('data-side', side)
  }

  const tick = () => {
    raf = 0
    if (!cur) return
    place()
    if (cur) raf = rafFn(tick)
  }

  function hide() {
    win.clearTimeout(showT)
    win.clearTimeout(hideT)
    win.clearTimeout(autoT)
    if (raf) { cafFn(raf); raf = 0 }
    if (pending && pending !== cur && stashed === pending) unstash()
    pending = null
    if (cur) {
      detach()
      lastHide = now()
    }
    unstash()
    cur = null
    mode = null
    lastRect = ''
    if (box) {
      if (native) { try { box.hidePopover() } catch { /* уже закрыта */ } } else box.hidden = true
      box.removeAttribute('data-side')
      box.removeAttribute('data-mode')
    }
  }

  function show(el: Element, m: Mode) {
    win.clearTimeout(showT)
    win.clearTimeout(hideT)
    win.clearTimeout(autoT)
    pending = null
    const text = el.isConnected ? textOf(el) : ''
    if (!text) { hide(); return }
    const warm = !!cur && isOpen()
    if (cur && cur !== el) detach()
    stash(el)
    const b = ensureBox()
    if (tEl) tEl.textContent = el.getAttribute('data-tip-t') || ''
    if (xEl) xEl.textContent = text
    b.setAttribute('data-mode', m)
    if (warm) b.removeAttribute('data-anim')
    else b.setAttribute('data-anim', '')
    // хозяин: верхний слой (popover) — из body; без него — полноэкранный элемент, иначе его не видно
    const host = native ? doc.body : (doc.fullscreenElement ?? doc.body)
    if (b.parentNode !== host) {
      if (native && isOpen()) { try { b.hidePopover() } catch { /* закрыта */ } }
      host.appendChild(b)
    }
    if (native) {
      if (!isOpen()) { try { b.showPopover() } catch { /* нет поддержки */ } }
    } else b.hidden = false
    if (cur !== el) {
      const prev = el.getAttribute('aria-describedby')
      describedPrev = prev
      el.setAttribute('aria-describedby', prev ? `${prev} ${ID}` : ID)
    }
    cur = el
    mode = m
    lastRect = ''
    place()
    if (cur && !raf) raf = rafFn(tick)
  }

  const cancelPending = () => {
    win.clearTimeout(showT)
    if (pending && stashed === pending && pending !== cur) unstash()
    pending = null
  }
  const cancelPress = () => {
    win.clearTimeout(longT)
    longT = 0
    press = null
  }

  // ---- мышь ----
  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.buttons || mode === 'touch' || mode === 'pin') return
    if (!inScope()) return
    const el = find(e.target)
    if (!el) return
    if (el === cur) { win.clearTimeout(hideT); return }
    if (el === pending) return
    if ((cur && isOpen()) || now() - lastHide < TIP_TIMING.warm) { show(el, 'hover'); return }
    cancelPending()
    pending = el
    stash(el)
    showT = win.setTimeout(() => { if (pending === el) show(el, 'hover') }, TIP_TIMING.show)
  }
  const onOut = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    const from = e.target instanceof Node ? e.target : null
    const rel = e.relatedTarget instanceof Node ? e.relatedTarget : null
    if (pending && from && pending.contains(from) && !(rel && pending.contains(rel))) cancelPending()
    if (cur && mode === 'hover' && from && cur.contains(from) && !(rel && cur.contains(rel))) {
      win.clearTimeout(hideT)
      hideT = win.setTimeout(hide, TIP_TIMING.hide)
    }
  }

  // ---- нажатие: мышь гасит подсказку (перетаскивание карты), палец — долгий тап ----
  const onDown = (e: PointerEvent) => {
    lastDownAt = now()
    eatClickUntil = 0 // новое нажатие — новый жест: гасить можно только клик самого долгого тапа
    const tgt = e.target instanceof Node ? e.target : null
    const toggle = tgt instanceof Element ? tgt.closest(TOGGLE) : null
    cancelPending()
    if (cur && !(toggle && toggle === cur)) hide()
    if (e.pointerType === 'mouse' || !inScope()) return
    const el = find(tgt)
    if (!el) return
    cancelPress()
    press = { id: e.pointerId, x: e.clientX, y: e.clientY }
    longT = win.setTimeout(() => {
      longT = 0
      press = null
      show(el, 'touch')
      eatClickUntil = now() + 1500
      try { navigator.vibrate?.(10) } catch { /* нет вибро */ }
      autoT = win.setTimeout(hide, TIP_TIMING.touch)
    }, TIP_TIMING.long)
  }
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TIP_TIMING.slop) cancelPress()
  }
  const onUp = (e: PointerEvent) => {
    if (press && e.pointerId === press.id) cancelPress()
  }
  const onClick = (e: MouseEvent) => {
    if (eatClickUntil) {
      const eat = now() < eatClickUntil
      eatClickUntil = 0
      if (eat) { e.preventDefault(); e.stopPropagation(); return }
    }
    if (!inScope()) return
    const toggle = e.target instanceof Element ? e.target.closest(TOGGLE) : null
    if (!toggle || !textOf(toggle)) return
    e.preventDefault()
    if (cur === toggle && mode === 'pin') hide()
    else show(toggle, 'pin')
  }
  const onCtx = (e: Event) => {
    if (longT || (cur && mode === 'touch')) e.preventDefault()
  }

  // ---- клавиатура ----
  const onFocusIn = (e: FocusEvent) => {
    if (!inScope()) return
    const el = e.target instanceof Element ? e.target : null
    if (!el || (box && box.contains(el)) || !el.matches(SEL) || !textOf(el)) return
    // фокус от нажатия мышью или пальцем — не клавиатура (так же решает :focus-visible у кнопок)
    if (now() - lastDownAt < 600) return
    show(el, 'focus')
  }
  const onFocusOut = (e: FocusEvent) => {
    if (cur && e.target === cur && (mode === 'focus' || mode === 'pin')) hide()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !cur) return
    hide()
    e.preventDefault() // GameStage не выходит из полного экрана: он смотрит defaultPrevented
  }
  const onWheel = () => {
    cancelPending()
    if (cur && mode !== 'pin') hide()
  }
  const onAway = () => { cancelPress(); hide() }
  const onVis = () => { if (doc.visibilityState === 'hidden') onAway() }

  const cap = { capture: true } as const
  const capPassive = { capture: true, passive: true } as const
  doc.addEventListener('pointerover', onOver, cap)
  doc.addEventListener('pointerout', onOut, cap)
  doc.addEventListener('pointerdown', onDown, cap)
  doc.addEventListener('pointermove', onMove, capPassive)
  doc.addEventListener('pointerup', onUp, cap)
  doc.addEventListener('pointercancel', onUp, cap)
  doc.addEventListener('click', onClick, cap)
  doc.addEventListener('contextmenu', onCtx, cap)
  doc.addEventListener('focusin', onFocusIn)
  doc.addEventListener('focusout', onFocusOut)
  doc.addEventListener('keydown', onKey, cap)
  doc.addEventListener('wheel', onWheel, capPassive)
  doc.addEventListener('fullscreenchange', onAway)
  doc.addEventListener('visibilitychange', onVis)
  win.addEventListener('blur', onAway)

  return () => {
    hide()
    cancelPress()
    doc.removeEventListener('pointerover', onOver, cap)
    doc.removeEventListener('pointerout', onOut, cap)
    doc.removeEventListener('pointerdown', onDown, cap)
    doc.removeEventListener('pointermove', onMove, capPassive)
    doc.removeEventListener('pointerup', onUp, cap)
    doc.removeEventListener('pointercancel', onUp, cap)
    doc.removeEventListener('click', onClick, cap)
    doc.removeEventListener('contextmenu', onCtx, cap)
    doc.removeEventListener('focusin', onFocusIn)
    doc.removeEventListener('focusout', onFocusOut)
    doc.removeEventListener('keydown', onKey, cap)
    doc.removeEventListener('wheel', onWheel, capPassive)
    doc.removeEventListener('fullscreenchange', onAway)
    doc.removeEventListener('visibilitychange', onVis)
    win.removeEventListener('blur', onAway)
    box?.remove()
    box = null
  }
}
