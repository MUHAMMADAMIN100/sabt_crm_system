/**
 * «Игра» (04.12.2026, владелец: «карты должны двигаться и масштабироваться, как в стратегии»):
 * один общий механизм для всех карт игры — главный город, мой город, город бизнеса, карта бизнесов.
 *
 * - Мышь: тянуть зажатой кнопкой — двигать; колесо — приблизить/отдалить к точке под курсором
 *   (0.6–2.5); прокрутка тачпадом без Ctrl — двигает карту; щипок тачпадом (Ctrl + колесо) — масштаб.
 * - Телефон: один палец двигает, два — щипок. Pointer Events; touch-action: none только на карте
 *   (класс g-pz), страница вокруг прокручивается как обычно.
 * - Кнопки «+», «−», «Вернуть как было» (PanZoomControls), двойной клик по пустому месту — приблизить.
 * - Клавиатура (фокус на самой карте): стрелки двигают, «+»/«−» — масштаб, «0» — как было.
 *
 * Клики по зданиям и людям работают как раньше: сдвиг больше 4 px — это перетаскивание, и клик
 * после него гасится. Элементы со своим перетаскиванием (здание в режиме «Выбрать») помечены
 * data-pz-skip — с них карта не двигается. Карту нельзя утащить за край: содержимое всегда
 * перекрывает окно (с запасом 48 px) или, если оно меньше окна, остаётся внутри.
 *
 * Карта запоминает вид: масштаб и центр — в localStorage по ключу карты (storageKey, например
 * 'game:view:town:sabt'); «Вернуть как было» вид сбрасывает. Чтение и запись — в try/catch.
 *
 * Скорость: карта двигается только transform: translate3d + scale на одной обёртке-слое
 * (layerRef); положение — в ref, кадр — через requestAnimationFrame, без setState и без
 * перерисовки React во время жеста. Кнопки и «как было» плавные (240 мс), при
 * prefers-reduced-motion — мгновенно. Без новых зависимостей.
 *
 * v3 (05.12.2026): insets — сколько окна закрыто панелью или листом (StageSide): «как было», «+ / −»
 * и подводка к объекту считают видимую часть, объект не прячется под панелью. fitZoom и fitCenter —
 * свой масштаб и центр «как было» (телефон в полном экране: «заполнить» и центр на выбранном объекте).
 */
import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
import '@/lib/game/motion.css'

export interface PanZoomView { x: number; y: number; z: number }
export interface PanZoomRect { x: number; y: number; w: number; h: number }

export interface PanZoomOptions {
  /** Масштаб относительно «как было» (по умолчанию 0.6–2.5). */
  min?: number
  max?: number
  /** Где лежит содержимое в слое при масштабе 1 (по умолчанию — всё окно карты). */
  bounds?: () => PanZoomRect | null
  /** Каждый нарисованный кадр — только правки DOM (мини-карта, подпись масштаба), без setState. */
  onFrame?: (v: PanZoomView) => void
  /** Ключ localStorage, под которым карта помнит свой вид (без ключа — не помнит). */
  storageKey?: string
  /** Окно карты сейчас на экране (false — формат «Схема»/«Список»: карты нет, слушать нечего).
   *  При возврате окно создаётся заново — хук цепляется к нему и восстанавливает вид. */
  active?: boolean
  /** Сколько окна закрыто панелью (px с каждой стороны): «как было» и центр считаются по видимой части. */
  insets?: () => Partial<PanZoomInsets> | null
  /** Масштаб «как было» (по умолчанию 1). */
  fitZoom?: () => number
  /** Точка слоя (при масштабе 1) в центре «как было»; по умолчанию — середина содержимого. */
  fitCenter?: () => { x: number; y: number } | null
}

export interface PanZoomInsets { top: number; right: number; bottom: number; left: number }

export interface PanZoomApi {
  zoomIn: () => void
  zoomOut: () => void
  /** Вернуть как было: масштаб 1, содержимое по центру. */
  fit: () => void
  /** Показать точку слоя (координаты при масштабе 1) в центре окна. */
  centerOn: (x: number, y: number) => void
  view: () => PanZoomView
}

/** Атрибут: с этого элемента карта не начинает двигаться (у него своё перетаскивание). */
export const PZ_SKIP = 'data-pz-skip'

const SLOP = 4
const SLACK = 48
const STEP = 1.35
const KEY_PAN = 64
const EASE = 'transform .24s cubic-bezier(.16,1,.3,1)'

/** Сохранённый вид: точка слоя в центре окна и масштаб — не зависит от размера окна. */
interface SavedView { cx: number; cy: number; z: number }
function readView(key: string | undefined): SavedView | null {
  if (!key) return null
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null') as Partial<SavedView> | null
    return v && Number.isFinite(v.cx) && Number.isFinite(v.cy) && Number.isFinite(v.z) ? { cx: v.cx!, cy: v.cy!, z: v.z! } : null
  } catch { return null }
}
function writeView(key: string | undefined, v: SavedView | null): void {
  if (!key) return
  try {
    if (v) localStorage.setItem(key, JSON.stringify({ cx: Math.round(v.cx), cy: Math.round(v.cy), z: Math.round(v.z * 1000) / 1000 }))
    else localStorage.removeItem(key)
  } catch { /* приватный режим или нет места — просто не запоминаем */ }
}

function reducedMotion(): boolean {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches } catch { return false }
}

/** Ось: содержимое [b0, b1] (уже в масштабе) в окне длиной v — допустимый сдвиг t. */
function clampAxis(t: number, b0: number, b1: number, v: number): number {
  if (!(v > 0)) return t
  const big = b1 - b0 + 2 * SLACK >= v
  const lo = big ? v - SLACK - b1 : -b0
  const hi = big ? SLACK - b0 : v - b1
  return lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, t))
}

export function usePanZoom(
  viewportRef: RefObject<HTMLElement>,
  layerRef: RefObject<HTMLElement>,
  opts: PanZoomOptions = {},
): PanZoomApi {
  const optsRef = useRef(opts)
  optsRef.current = opts
  const active = opts.active !== false

  const core = useMemo(() => {
    const S = { x: 0, y: 0, z: 1, vw: 0, vh: 0, raf: 0, animT: 0, saveT: 0, touched: false }
    const size = () => {
      const el = viewportRef.current
      return { w: el?.clientWidth ?? 0, h: el?.clientHeight ?? 0 }
    }
    const box = (): PanZoomRect => {
      const s = size()
      return optsRef.current.bounds?.() ?? { x: 0, y: 0, w: s.w, h: s.h }
    }
    /** Видимая часть окна (без панелей): левый верхний угол и размер. */
    const visible = () => {
      const s = size(), i = optsRef.current.insets?.() ?? null
      const l = Math.max(0, i?.left ?? 0), r = Math.max(0, i?.right ?? 0), t = Math.max(0, i?.top ?? 0), b = Math.max(0, i?.bottom ?? 0)
      // панель шире окна (узкий экран) — считаем всё окно
      const w = s.w - l - r > 120 ? s.w - l - r : s.w, h = s.h - t - b > 120 ? s.h - t - b : s.h
      return { x: w === s.w ? 0 : l, y: h === s.h ? 0 : t, w, h }
    }
    const clampZ = (z: number) => {
      const min = optsRef.current.min ?? 0.6, max = optsRef.current.max ?? 2.5
      return Math.min(max, Math.max(min, Number.isFinite(z) ? z : 1))
    }
    /** Точка слоя в центре окна — её и масштаб помним. */
    const centerPoint = (): SavedView => ({ cx: (S.vw / 2 - S.x) / S.z, cy: (S.vh / 2 - S.y) / S.z, z: S.z })
    const paint = () => {
      S.raf = 0
      const el = layerRef.current
      if (el) el.style.transform = `translate3d(${Math.round(S.x * 10) / 10}px, ${Math.round(S.y * 10) / 10}px, 0) scale(${Math.round(S.z * 1000) / 1000})`
      optsRef.current.onFrame?.({ x: S.x, y: S.y, z: S.z })
      // Вид меняли руками — запомнить (не чаще раза в 0,4 с, после жеста).
      if (S.touched && optsRef.current.storageKey) {
        window.clearTimeout(S.saveT)
        S.saveT = window.setTimeout(() => { if (S.touched) writeView(optsRef.current.storageKey, centerPoint()) }, 400)
      }
    }
    const schedule = () => {
      if (!S.raf) S.raf = requestAnimationFrame(paint)
    }
    const stopAnim = () => {
      window.clearTimeout(S.animT)
      const el = layerRef.current
      if (el && el.style.transition) el.style.transition = ''
    }
    /** Поставить вид (с проверкой границ); animate — плавно (кнопки, «как было», клавиши). */
    const set = (x: number, y: number, z: number, animate = false) => {
      const s = size(), B = box(), nz = clampZ(z)
      S.vw = s.w
      S.vh = s.h
      S.z = nz
      S.x = clampAxis(x, B.x * nz, (B.x + B.w) * nz, s.w)
      S.y = clampAxis(y, B.y * nz, (B.y + B.h) * nz, s.h)
      const el = layerRef.current
      if (animate && el && !reducedMotion()) {
        el.style.transition = EASE
        window.clearTimeout(S.animT)
        S.animT = window.setTimeout(() => { if (layerRef.current) layerRef.current.style.transition = '' }, 260)
      } else {
        stopAnim()
      }
      schedule()
    }
    /** Масштаб к точке окна (px, py): точка под курсором остаётся на месте. */
    const zoomAt = (px: number, py: number, z: number, animate = false) => {
      const nz = clampZ(z)
      const cx = (px - S.x) / S.z, cy = (py - S.y) / S.z
      set(px - cx * nz, py - cy * nz, nz, animate)
    }
    const fit = (animate = false) => {
      const B = box(), V = visible()
      const z = clampZ(optsRef.current.fitZoom?.() ?? 1)
      const c = optsRef.current.fitCenter?.() ?? { x: B.x + B.w / 2, y: B.y + B.h / 2 }
      S.touched = false
      window.clearTimeout(S.saveT)
      set(V.x + V.w / 2 - c.x * z, V.y + V.h / 2 - c.y * z, z, animate)
    }
    /** Сохранённый вид карты (по ключу) или «как было». */
    const restore = () => {
      const v = readView(optsRef.current.storageKey)
      if (!v) { fit(false); return }
      const s = size(), z = clampZ(v.z)
      S.touched = true
      set(s.w / 2 - v.cx * z, s.h / 2 - v.cy * z, z)
    }
    /** Окно поменяло размер: тронутый вид держит ту же точку в центре, нетронутый — заново по центру. */
    const resized = () => {
      if (!S.touched) { fit(false); return }
      const c = centerPoint(), s = size()
      set(s.w / 2 - c.cx * S.z, s.h / 2 - c.cy * S.z, S.z)
    }
    const zoomCenter = (k: number) => {
      const V = visible()
      S.touched = true
      zoomAt(V.x + V.w / 2, V.y + V.h / 2, S.z * k, true)
    }
    const api: PanZoomApi = {
      zoomIn: () => zoomCenter(STEP),
      zoomOut: () => zoomCenter(1 / STEP),
      fit: () => { writeView(optsRef.current.storageKey, null); fit(true) },
      centerOn: (x, y) => {
        const V = visible()
        S.touched = true
        set(V.x + V.w / 2 - x * S.z, V.y + V.h / 2 - y * S.z, S.z, true)
      },
      view: () => ({ x: S.x, y: S.y, z: S.z }),
    }
    return { S, api, set, zoomAt, stopAnim, clampZ, restore, resized }
  }, [viewportRef, layerRef])

  useEffect(() => {
    const el = viewportRef.current
    if (!el || !active) return
    // долгий тап по карте не открывает меню iOS (подсказки — по долгому тапу)
    el.style.setProperty('-webkit-touch-callout', 'none')
    const { S, api, set, zoomAt, stopAnim, clampZ, resized } = core
    const ptrs = new Map<number, { x: number; y: number }>()
    type Pinch = { d0: number; mx: number; my: number; z0: number; tx: number; ty: number }
    let g: { sx: number; sy: number; tx: number; ty: number; moved: boolean; pinch: Pinch | null } | null = null
    let suppress = false
    let supT = 0

    const local = (cx: number, cy: number): [number, number] => {
      const r = el.getBoundingClientRect()
      return [cx - r.left, cy - r.top]
    }
    const capture = (id: number) => { try { el.setPointerCapture(id) } catch { /* jsdom, старые браузеры */ } }
    /** Начать жест заново по текущим пальцам (после касания второго или отпускания одного). */
    const begin = (moved: boolean) => {
      const pts = Array.from(ptrs.values())
      if (pts.length >= 2) {
        const [a, b] = pts
        const [mx, my] = local((a.x + b.x) / 2, (a.y + b.y) / 2)
        g = { sx: 0, sy: 0, tx: S.x, ty: S.y, moved: true, pinch: { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx, my, z0: S.z, tx: S.x, ty: S.y } }
      } else if (pts.length === 1) {
        g = { sx: pts[0].x, sy: pts[0].y, tx: S.x, ty: S.y, moved, pinch: null }
      } else {
        g = null
      }
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const t = e.target as Element | null
      if (t && typeof t.closest === 'function' && t.closest(`[${PZ_SKIP}]`)) return
      suppress = false
      stopAnim()
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
      begin(false)
      if (ptrs.size >= 2) {
        ptrs.forEach((_, id) => capture(id))
        el.classList.add('g-pz-drag')
      }
    }
    const onMove = (e: PointerEvent) => {
      const p = ptrs.get(e.pointerId)
      if (!p || !g) return
      p.x = e.clientX
      p.y = e.clientY
      if (g.pinch && ptrs.size >= 2) {
        const [a, b] = Array.from(ptrs.values())
        const P = g.pinch
        const z = clampZ(P.z0 * Math.hypot(a.x - b.x, a.y - b.y) / P.d0)
        const [mx, my] = local((a.x + b.x) / 2, (a.y + b.y) / 2)
        const cx = (P.mx - P.tx) / P.z0, cy = (P.my - P.ty) / P.z0
        set(mx - cx * z, my - cy * z, z)
        return
      }
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy
      if (!g.moved) {
        if (Math.hypot(dx, dy) <= SLOP) return
        g.moved = true
        capture(e.pointerId)
        el.classList.add('g-pz-drag')
      }
      set(g.tx + dx, g.ty + dy, S.z)
    }
    const onUp = (e: PointerEvent) => {
      if (!ptrs.has(e.pointerId)) return
      ptrs.delete(e.pointerId)
      const moved = !!g?.moved
      try { if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId) } catch { /* нет захвата */ }
      if (ptrs.size > 0) { begin(true); return }
      g = null
      el.classList.remove('g-pz-drag')
      if (moved) {
        S.touched = true
        // клик после перетаскивания не должен открыть дом или здание
        suppress = true
        window.clearTimeout(supT)
        supT = window.setTimeout(() => { suppress = false }, 400)
      }
    }
    const onClick = (e: MouseEvent) => {
      if (!suppress) return
      suppress = false
      e.stopPropagation()
      e.preventDefault()
    }
    const onWheel = (e: WheelEvent) => {
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
      const dx = e.deltaX * k, dy = e.deltaY * k
      if (!dx && !dy) return
      e.preventDefault()
      stopAnim()
      S.touched = true
      const [px, py] = local(e.clientX, e.clientY)
      // Колесо мыши — крупные шаги по вертикали; тачпад — мелкие и часто с горизонталью.
      const wheel = e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 40)
      if (e.ctrlKey) zoomAt(px, py, S.z * Math.exp(-dy * 0.01))
      else if (wheel) zoomAt(px, py, S.z * Math.exp(-dy * 0.0015))
      else set(S.x - dx, S.y - dy, S.z)
    }
    const onDbl = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (t && t !== el && typeof t.closest === 'function' && t.closest(`button, a, input, select, textarea, [${PZ_SKIP}]`)) return
      const [px, py] = local(e.clientX, e.clientY)
      S.touched = true
      zoomAt(px, py, S.z * 1.6, true)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== el || e.altKey || e.ctrlKey || e.metaKey) return
      const cx = el.clientWidth / 2, cy = el.clientHeight / 2
      switch (e.key) {
        case 'ArrowLeft': set(S.x + KEY_PAN, S.y, S.z, true); break
        case 'ArrowRight': set(S.x - KEY_PAN, S.y, S.z, true); break
        case 'ArrowUp': set(S.x, S.y + KEY_PAN, S.z, true); break
        case 'ArrowDown': set(S.x, S.y - KEY_PAN, S.z, true); break
        case '+': case '=': zoomAt(cx, cy, S.z * STEP, true); break
        case '-': case '_': zoomAt(cx, cy, S.z / STEP, true); break
        case '0': api.fit(); return void e.preventDefault()
        default: return
      }
      S.touched = true
      e.preventDefault()
    }

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('click', onClick, true)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('dblclick', onDbl)
    el.addEventListener('keydown', onKey)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resized)
      ro.observe(el)
    }
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('click', onClick, true)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('dblclick', onDbl)
      el.removeEventListener('keydown', onKey)
      ro?.disconnect()
      window.clearTimeout(supT)
      window.clearTimeout(S.animT)
      if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0 }
    }
  }, [core, viewportRef, active])

  // Первый вид — сохранённый для этой карты или «как было»; другая карта (ключ) — свой вид.
  const key = opts.storageKey
  useEffect(() => {
    if (!active) return
    core.restore()
    const S = core.S
    return () => {
      // уходя, дописать последний вид сразу (таймер записи мог не успеть)
      window.clearTimeout(S.saveT)
      if (S.touched) writeView(key, { cx: (S.vw / 2 - S.x) / S.z, cy: (S.vh / 2 - S.y) / S.z, z: S.z })
    }
  }, [core, key, active])

  return core.api
}

/** Подпись окна карты для скринридера и подсказка, как ей управлять. */
export const PZ_HINT = 'Тяните — двигать, колесо или два пальца — масштаб; с клавиатуры: стрелки, плюс и минус'

/** Подсказка игры (слой GameTip): заголовок и строка. */
const tipOf = (t: string, d: string) => ({ 'data-tip-t': t, 'data-tip': d })
const PZ_TIP = 'Колесо или два пальца — тоже масштаб.'

/** Кнопки в углу карты: «+», «−», «Вернуть как было». */
export function PanZoomControls({ api, className, style }: { api: PanZoomApi; className?: string; style?: CSSProperties }) {
  const btn = 'flex h-11 w-11 items-center justify-center text-surface-100 hover:bg-white/10 lg:h-9 lg:w-9 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-400'
  return (
    <div data-pz-skip="" role="group" aria-label="Масштаб карты" style={style}
      className={['absolute bottom-2 right-2 z-10 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-surface-900/90 shadow-[0_8px_20px_rgba(0,0,0,.35)]', className].filter(Boolean).join(' ')}>
      <button type="button" onClick={api.zoomIn} aria-label="Приблизить" {...tipOf('Ближе', PZ_TIP)} className={btn}><Plus size={18} aria-hidden="true" /></button>
      <button type="button" onClick={api.zoomOut} aria-label="Отдалить" {...tipOf('Дальше', PZ_TIP)} className={`${btn} border-t border-white/10`}><Minus size={18} aria-hidden="true" /></button>
      <button type="button" onClick={api.fit} aria-label="Вернуть как было" {...tipOf('Как было', 'Вся карта в окне. Клавиша 0 — тоже.')} className={`${btn} border-t border-white/10`}><Maximize2 size={16} aria-hidden="true" /></button>
    </div>
  )
}
