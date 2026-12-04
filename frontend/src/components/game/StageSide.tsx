/**
 * «Игра» v3 (05.12.2026, владелец: «справа панель „Выбранный бизнес“ — кнопка скрыть/показать, плавно
 * закрывается/открывается»; «на телефоне в полном экране всё мелко»). Одна панель для всех карт игры.
 *
 *   <StageSide id="world" title="Выбранный бизнес" side="right" width={396} badge={sel.name}>…</StageSide>
 *
 * Сама выбирает вид (useSideMode):
 * - inline  — обычный экран, компьютер: панель в сетке вида, кнопка «скрыть»; скрытая — сначала уходит
 *             (transform + opacity), потом display: none, колонка схлопывается;
 * - overlay — полный экран (и пейзаж телефона, ширина 300): слой поверх карты 12 px от краёв,
 *             карта под ней не перестраивается;
 * - sheet   — телефон в полном экране: нижний лист peek 72 / половина 45dvh / полный, тянется пальцем;
 * - stack   — телефон без полного экрана: просто блок под картой, без кнопки.
 * Скрытая панель (inline, overlay) — плавающая кнопка в углу карты с чипом badge и точкой alert;
 * новое имя в чипе «вспыхивает» один раз. Состояние помнится: localStorage `game:panel:<id>` =
 * open | closed (try/catch). Скрытая панель — inert: Tab в неё не попадает.
 * Движение — только transform и opacity, 240 мс; при prefers-reduced-motion — сразу.
 *
 * Кнопку «скрыть» панель рисует сама в своей шапке; если у содержимого шапка своя (head={false}),
 * оно ставит туда <StageSideToggle /> — слева от заголовка.
 * onInsets — сколько карты закрыто панелью (для usePanZoom insets: «как было» и подводка к объекту).
 */
import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type MutableRefObject, type PointerEvent as RPointerEvent, type ReactNode, type RefObject,
} from 'react'
import { ChevronDown, ChevronUp, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { useStageFull } from './GameStage'
import './stageSide.css'

export type SideMode = 'inline' | 'overlay' | 'sheet' | 'stack'
export type SheetPos = 'peek' | 'half' | 'full'
export interface SideInsets { top: number; right: number; bottom: number; left: number }

/** Высота листа в положении peek (без безопасной зоны снизу). */
export const SHEET_PEEK = 72
const LOW_W = 300

/** Подсказка игры (слой GameTip): заголовок и одна-две строки. */
export const tipAttrs = (t: string, d: string) => ({ 'data-tip-t': t, 'data-tip': d })

function mq(q: string): boolean {
  try { return !!window.matchMedia?.(q)?.matches } catch { return false }
}
/** Медиазапрос с подпиской (jsdom без matchMedia — всегда false). */
export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => (typeof window === 'undefined' ? false : mq(q)))
  useEffect(() => {
    let list: MediaQueryList | null = null
    try { list = window.matchMedia?.(q) ?? null } catch { list = null }
    if (!list) return
    const l = list
    const sync = () => setM(l.matches)
    sync()
    l.addEventListener?.('change', sync)
    return () => l.removeEventListener?.('change', sync)
  }, [q])
  return m
}

/**
 * Как панель выглядит сейчас. force: 'sheet' — всегда лист (вид сам решил, что он телефонный),
 * 'overlay' — всегда слой поверх карты (карточка города на компьютере).
 */
export function useSideMode(force?: 'sheet' | 'overlay'): SideMode {
  const full = useStageFull()
  const phone = useMedia('(max-width: 767px)')
  const low = useMedia('(max-height: 499px)')
  if (force) return force
  if (full) return low ? 'overlay' : phone ? 'sheet' : 'overlay'
  return phone ? 'stack' : 'inline'
}

function readOpen(key: string): boolean | null {
  try {
    const v = localStorage.getItem(key)
    return v === 'open' ? true : v === 'closed' ? false : null
  } catch { return null }
}
function reduced(): boolean { return mq('(prefers-reduced-motion: reduce)') }

const SideCtx = createContext<ReactNode>(null)
/** Кнопка «скрыть панель» для своей шапки содержимого (вне StageSide и в листе — ничего). */
export function StageSideToggle() {
  return <>{useContext(SideCtx)}</>
}

export interface StageSideProps {
  /** Ключ запоминания: game:panel:<id>. */
  id: string
  /** Название панели: шапка, подсказки, aria. */
  title: string
  side?: 'right' | 'left' | 'bottom'
  /** Ширина слоя поверх карты (overlay). */
  width?: number
  /** Чип на плавающей кнопке скрытой панели и строка листа в peek (например, «WeBrand»). */
  badge?: string | null
  /** Точка на плавающей кнопке: внутри есть тревога (просрочка). */
  alert?: boolean
  /** Шапку (кнопка + заголовок) рисует StageSide; false — у содержимого своя, с <StageSideToggle />. */
  head?: boolean
  /** Строка листа в положении peek (без неё — title и badge). */
  peek?: ReactNode
  /** Сразу после содержимого — только в листе (например, карточки бизнесов списком). */
  sheetExtra?: ReactNode
  force?: 'sheet' | 'overlay'
  /** Открыта по умолчанию (нет сохранённого выбора). Без него: overlay — на ширине ≥ 1280, иначе — да. */
  defaultOpen?: boolean
  /** Сколько карты закрыто панелью сейчас. */
  onInsets?: (ins: SideInsets) => void
  /** Смена положения листа (телефон). */
  onSheet?: (pos: SheetPos) => void
  /** Класс корня (раскладка вида: grid-area, позиция карточки). */
  className?: string
  style?: CSSProperties
  /** Позиция плавающей кнопки, если угол по умолчанию занят. */
  fabStyle?: CSSProperties
  children: ReactNode
}

const ZERO: SideInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export default function StageSide(props: StageSideProps) {
  const { id, title, side = 'right', width = 396, badge, alert, head = true, force, className, style, children } = props
  const mode = useSideMode(force)
  const low = useMedia('(max-height: 499px)')
  const key = `game:panel:${id}`
  const wide = useMedia('(min-width: 1280px)')
  const [stored, setStored] = useState<boolean | null>(() => readOpen(key))
  useEffect(() => { setStored(readOpen(key)) }, [key])
  const open = stored ?? props.defaultOpen ?? (mode === 'overlay' ? wide : true)
  const setOpen = useCallback((v: boolean) => {
    setStored(v)
    try { localStorage.setItem(key, v ? 'open' : 'closed') } catch { /* приватный режим — не помним */ }
  }, [key])

  const uid = useId()
  const pid = `g-side-${id}-${uid.replace(/:/g, '')}`
  const ref = useRef<HTMLElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const focusAfter = useRef<'fab' | 'panel' | null>(null)

  // inline: после ухода (240 мс) — display: none, колонка вида схлопывается
  const [gone, setGone] = useState(!open)
  useEffect(() => {
    if (open) { setGone(false); return }
    if (reduced()) { setGone(true); return }
    const t = window.setTimeout(() => setGone(true), 240)
    return () => window.clearTimeout(t)
  }, [open])

  // скрытая панель — inert (атрибут: тип React 18 его не знает)
  const hidden = !open && (mode === 'inline' || mode === 'overlay')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (hidden) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
  }, [hidden, mode])

  // фокус: закрыли кнопкой внутри — на плавающую кнопку; открыли — на панель
  useEffect(() => {
    const f = focusAfter.current
    focusAfter.current = null
    if (f === 'fab') fabRef.current?.focus()
    else if (f === 'panel') ref.current?.focus()
  }, [open])

  // ── лист (телефон) ──
  const [pos, setPos] = useState<SheetPos>('peek')
  const onSheet = useRef(props.onSheet)
  onSheet.current = props.onSheet
  useEffect(() => { onSheet.current?.(pos) }, [pos])

  // ── сколько карты закрыто ──
  const onInsets = useRef(props.onInsets)
  onInsets.current = props.onInsets
  useLayoutEffect(() => {
    const report = onInsets.current
    if (!report) return
    let ins = ZERO
    if (mode === 'overlay' && open) {
      const w = (low ? Math.min(width, LOW_W) : width) + 12
      if (side === 'right') ins = { ...ZERO, right: w }
      else if (side === 'left') ins = { ...ZERO, left: w }
    } else if (mode === 'sheet') {
      const el = ref.current
      const sb = el ? parseFloat(getComputedStyle(el).paddingBottom) || 0 : 0
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800
      ins = { ...ZERO, bottom: pos === 'peek' ? SHEET_PEEK + sb : pos === 'half' ? Math.round(vh * 0.45) : Math.round(vh * 0.9) }
    }
    report(ins)
  }, [mode, open, pos, side, width, low])

  const close = () => { focusAfter.current = 'fab'; setOpen(false) }
  const show = () => { focusAfter.current = 'panel'; setOpen(true) }

  const IconClose = side === 'left' ? PanelLeftClose : side === 'bottom' ? ChevronDown : PanelRightClose
  const IconOpen = side === 'left' ? PanelLeftOpen : side === 'bottom' ? ChevronUp : PanelRightOpen
  const toggle = mode === 'inline' || mode === 'overlay' ? (
    <button type="button" className="g-side-btn" onClick={close} aria-expanded="true" aria-controls={pid}
      aria-label={`Скрыть панель «${title}»`} {...tipAttrs('Скрыть панель', `«${title}»`)}>
      <IconClose size={18} aria-hidden="true" />
    </button>
  ) : null

  if (mode === 'stack') {
    return <aside id={pid} className={className} style={style} aria-label={title}>{children}</aside>
  }

  if (mode === 'sheet') {
    return (
      <Sheet sheetRef={ref} pid={pid} title={title} badge={badge} pos={pos} setPos={setPos} peek={props.peek}
        className={className} style={style}>
        {children}
        {props.sheetExtra}
      </Sheet>
    )
  }

  const lowW = mode === 'overlay' && low ? Math.min(width, LOW_W) : width
  const panelCls = [
    'g-side', `g-side--${mode}`, `g-side--${side}`,
    open ? 'is-open' : 'is-closed',
    mode === 'inline' && gone && !open ? 'is-gone' : '',
    head ? 'has-head' : '',
    className,
  ].filter(Boolean).join(' ')

  return (
    <>
      <section ref={ref} id={pid} tabIndex={-1} aria-label={title} data-side-state={open ? 'open' : 'closed'}
        className={panelCls} style={{ ...style, ['--g-side-w' as string]: `${lowW}px` }}>
        {head && (
          <div className="g-side-head">
            {toggle}
            <h2 className="g-side-title">{title}</h2>
          </div>
        )}
        <SideCtx.Provider value={head ? null : toggle}>
          {head ? <div className="g-side-body">{children}</div> : children}
        </SideCtx.Provider>
      </section>
      {!open && (
        <button ref={fabRef} type="button" className={`g-side-fab g-side-fab--${side}`} style={props.fabStyle}
          onClick={show} aria-expanded="false" aria-controls={pid}
          aria-label={`Показать панель «${title}»${badge ? `: ${badge}` : ''}${alert ? ', есть просрочка' : ''}`}
          {...tipAttrs('Показать панель', `«${title}»`)}>
          <IconOpen size={18} aria-hidden="true" />
          {badge && <span key={badge} className="g-side-chip">{badge}</span>}
          {alert && <i className="g-side-dot" aria-hidden="true" />}
        </button>
      )}
    </>
  )
}

/** Нижний лист: три положения, тянется пальцем (transform за пальцем, отпускание — с учётом скорости). */
function Sheet({ sheetRef, pid, title, badge, pos, setPos, peek, className, style, children }: {
  sheetRef: RefObject<HTMLElement>
  pid: string
  title: string
  badge?: string | null
  pos: SheetPos
  setPos: (p: SheetPos) => void
  peek?: ReactNode
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const drag = useRef<{ id: number; y0: number; base: number; y: number; t: number; v: number; moved: boolean } | null>(null)
  const swallow = useRef(false)

  const snaps = useCallback((): Record<SheetPos, number> => {
    const el = sheetRef.current
    const H = el?.offsetHeight ?? 0
    const sb = el ? parseFloat(getComputedStyle(el).paddingBottom) || 0 : 0
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const peekY = Math.max(0, H - SHEET_PEEK - sb)
    return { full: 0, half: Math.min(peekY, Math.max(0, H - Math.round(vh * 0.45))), peek: peekY }
  }, [sheetRef])

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const el = sheetRef.current
    if (!el) return
    drag.current = { id: e.pointerId, y0: e.clientY, base: snaps()[pos], y: e.clientY, t: performance.now(), v: 0, moved: false }
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = sheetRef.current
    if (!d || d.id !== e.pointerId || !el) return
    const dy = e.clientY - d.y0
    if (!d.moved) {
      if (Math.abs(dy) < 6) return
      d.moved = true
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* jsdom */ }
      el.classList.add('is-dragging')
    }
    const now = performance.now(), dt = Math.max(1, now - d.t)
    d.v = 0.7 * d.v + 0.3 * ((e.clientY - d.y) / dt)
    d.y = e.clientY
    d.t = now
    const S = snaps()
    const y = Math.min(S.peek + 24, Math.max(0, d.base + dy))
    el.style.transform = `translateY(${Math.round(y)}px)`
  }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = sheetRef.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    try { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* нет захвата */ }
    if (!d.moved || !el) return
    swallow.current = true
    window.setTimeout(() => { swallow.current = false }, 350)
    const S = snaps()
    const y = Math.min(S.peek, Math.max(0, d.base + (e.clientY - d.y0)))
    // бросок: куда лист долетит за 200 мс с той же скоростью
    const aim = y + d.v * 200
    const order: SheetPos[] = ['full', 'half', 'peek']
    let best: SheetPos = pos, bd = Infinity
    order.forEach(p => { const dd = Math.abs(S[p] - aim); if (dd < bd) { bd = dd; best = p } })
    el.classList.remove('is-dragging')
    el.style.transform = ''
    setPos(best)
  }

  const onGrip = () => {
    if (swallow.current) return
    setPos(pos === 'peek' ? 'half' : 'peek')
  }
  const onPeek = () => {
    if (swallow.current) return
    if (pos === 'peek') setPos('half')
  }

  // Обёртка-обрезка: опущенный лист (translateY вниз) не растягивает прокрутку сцены —
  // иначе колесо или фокус в листе уводят карту вверх за экран.
  return (
    <div className="g-sheet-clip">
    <section ref={sheetRef} id={pid} aria-label={title} data-pos={pos}
      className={['g-sheet', className].filter(Boolean).join(' ')} style={style}>
      <div className="g-sheet-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <button type="button" className="g-sheet-grip" onClick={onGrip} aria-expanded={pos !== 'peek'} aria-controls={pid}
          aria-label={pos === 'peek' ? `Поднять панель «${title}»` : `Опустить панель «${title}»`}
          {...tipAttrs(pos === 'peek' ? 'Поднять' : 'Опустить', 'Тяните ручку вверх или вниз.')}>
          <span className="g-sheet-bar" aria-hidden="true" />
        </button>
        <div className="g-sheet-peek" onClick={onPeek}>
          {peek ?? (
            <span className="g-sheet-peek-row">
              <b>{badge || title}</b>
              {badge && <span className="g-sheet-peek-sub">{title}</span>}
            </span>
          )}
        </div>
      </div>
      <div className="g-sheet-body">{children}</div>
    </section>
    </div>
  )
}

/** Для видов: держать последние отступы панели в ref (usePanZoom читает их в insets). */
export function useInsetsRef(): [MutableRefObject<SideInsets>, (i: SideInsets) => void] {
  const r = useRef<SideInsets>(ZERO)
  const set = useMemo(() => (i: SideInsets) => { r.current = i }, [])
  return [r, set]
}
