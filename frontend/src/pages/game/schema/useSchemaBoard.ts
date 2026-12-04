// «Схема» бизнеса (05.12.2026): правки города без React (этап = здание, стрелка = дорога),
// цифры узла, позиции-вид в localStorage и лёгкий хук доски (двигать, масштаб, щипок).
// Свой хук, а не общий usePanZoom: доске нужен бесконечный холст без «края» и двойной клик
// по пустому месту — «новый этап» (в usePanZoom он приближает).
import { useEffect, useRef, type RefObject } from 'react'
import type { BuildingSource, Town, TownBuilding } from '@/types/game'
import { buildingLook } from '@/lib/game/compute'
import { newBuildingId, num } from '../town/townLib'
import { autoLayout, freeSpot, roomiestSpot, type Pt } from './placement'

export { autoLayout, freeSpot }

// ---- правки города (чистые функции) ----

export interface AddStageOptions {
  /** Все города — чтобы id нового здания не совпал ни с одним (game_task_links). */
  allTowns?: Pick<Town, 'buildings'>[]
  /** Ещё занятые id (например, снесённые на сервере). */
  reserved?: Iterable<string>
  now?: number
  /** Участок на карте города рядом с этим зданием (по умолчанию — с последним). */
  nearId?: string | null
}

/** Новый этап = новое здание города: офис цвета бизнеса, «Новый этап», 10 шт., вручную,
 *  на свободном участке карты (не ближе 150 к другим зданиям и ратуше). */
export function addStage(town: Town, opts: AddStageOptions = {}): { town: Town; id: string } {
  const id = newBuildingId([town, ...(opts.allTowns ?? [])], opts.reserved ?? [], opts.now ?? Date.now())
  const taken: Pt[] = [...town.buildings.map(b => ({ x: b.x, y: b.y })), { x: town.hall.x, y: town.hall.y }]
  const anchor = (opts.nearId && town.buildings.find(b => b.id === opts.nearId)) || town.buildings[town.buildings.length - 1] || null
  const near = anchor ? { x: anchor.x, y: anchor.y } : { x: town.hall.x, y: town.hall.y }
  const at = freeSpot(taken, { near }) ?? roomiestSpot(taken, { near })
  const b: TownBuilding = {
    id, type: 'office', color: town.color, name: 'Новый этап', unit: 'шт.', plan: 10, fact: 0, level: 1,
    x: at.x, y: at.y, source: { type: 'manual' },
  }
  return { id, town: { ...town, buildings: [...town.buildings, b] } }
}

/** Удалить этап — и все его дороги. */
export function removeStage(town: Town, id: string): Town {
  return {
    ...town,
    buildings: town.buildings.filter(b => b.id !== id),
    roads: town.roads.filter(r => r[0] !== id && r[1] !== id),
  }
}

/** Вернуть удалённый этап с его дорогами (дороги — только к существующим этапам). */
export function restoreStage(town: Town, b: TownBuilding, roads: [string, string][]): Town {
  if (town.buildings.some(x => x.id === b.id)) return town
  const ids = new Set([...town.buildings.map(x => x.id), b.id])
  const back = roads.filter(r => ids.has(r[0]) && ids.has(r[1]) && !town.roads.some(q => q[0] === r[0] && q[1] === r[1]))
  return { ...town, buildings: [...town.buildings, b], roads: [...town.roads, ...back] }
}

/** Стрелка from → to. Петля, неизвестный этап или уже есть связь (в любую сторону) — город как был. */
export function connect(town: Town, from: string, to: string): Town {
  if (from === to) return town
  const ids = new Set(town.buildings.map(b => b.id))
  if (!ids.has(from) || !ids.has(to)) return town
  if (town.roads.some(r => (r[0] === from && r[1] === to) || (r[0] === to && r[1] === from))) return town
  return { ...town, roads: [...town.roads, [from, to]] }
}

/** Убрать связь между этапами (в любую сторону). */
export function disconnect(town: Town, from: string, to: string): Town {
  const roads = town.roads.filter(r => !((r[0] === from && r[1] === to) || (r[0] === to && r[1] === from)))
  return roads.length === town.roads.length ? town : { ...town, roads }
}

export function patchStage(town: Town, id: string, fields: Partial<TownBuilding>): Town {
  return { ...town, buildings: town.buildings.map(b => (b.id === id ? { ...b, ...fields } : b)) }
}

/** Мир с заменённым городом (нет такого — добавить в конец). */
export function replaceTown(towns: Town[], town: Town): Town[] {
  let hit = false
  const out = towns.map(t => { if (t.id !== town.id) return t; hit = true; return town })
  return hit ? out : [...out, town]
}

/** Города без jobs (как черновик TownPage): в PUT /game/world задачи не отправляются. */
export function stripJobs(towns: (Town & { jobs?: unknown })[]): Town[] {
  return towns.map(t => {
    if (!('jobs' in t)) return t
    const { jobs: _jobs, ...rest } = t
    return rest as Town
  })
}

/** Черновик снят раньше: «сделано» у этапов из CRM берём свежее с сервера. */
export function mergeFacts(draft: Town, server: Town): Town {
  const fresh = new Map(server.buildings.map(b => [b.id, b]))
  let changed = false
  const buildings = draft.buildings.map(b => {
    const s = fresh.get(b.id)
    if (!s || b.source.type === 'manual' || s.fact === b.fact) return b
    changed = true
    return { ...b, fact: s.fact }
  })
  return changed ? { ...draft, buildings } : draft
}

/** Деньги в игре не считаются (v3): такие единицы сервер отклоняет. */
export function isMoneyUnit(u: string): boolean {
  return /^(с\.?|сом\.?|сомон[иа]?|\$|usd|руб\.?|р\.|₽|долл?\.?|tjs)$/i.test(u.trim())
}

// ---- цифры узла ----

export type StageState = 'done' | 'going' | 'behind' | 'idle'

export const STATE_LABEL: Record<StageState, string> = {
  done: 'Готово',
  going: 'Идёт',
  behind: 'Отстаёт',
  idle: 'Не начато',
}

export interface StageView {
  state: StageState
  /** 0–100. */
  pct: number
  /** Дом-продукт: «ур. N» вместо «сделано / план». */
  byLevel: boolean
  level: number
  fact: number
  plan: number
  /** Подсказка: почему такой цвет. */
  tip: string
}

/** Доля прошедшего месяца (0–1). */
export function monthShare(now: Date): number {
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  return Math.min(1, Math.max(0, (now.getDate() - 1 + now.getHours() / 24) / days))
}

/**
 * Состояние этапа: готово (сделано ≥ план) / не начато (0) / отстаёт (доля плана меньше доли
 * прошедшего месяца больше чем на 15 п.п.) / идёт. Дом-продукт: уровень как в городе
 * (buildingLook), готово — 5-й уровень.
 */
export function stageView(b: Pick<TownBuilding, 'fact' | 'plan' | 'level' | 'mode'>, fromZero: boolean, now = new Date()): StageView {
  const fact = Math.max(0, num(b.fact)), plan = Math.max(0, num(b.plan))
  if (b.mode === 'level') {
    const look = buildingLook({ fact, plan, level: num(b.level), mode: 'level' }, fromZero)
    const level = look.empty ? 0 : look.level
    const state: StageState = level >= 5 ? 'done' : level <= 0 ? 'idle' : 'going'
    return { state, pct: Math.round(level / 5 * 100), byLevel: true, level, fact, plan, tip: `${STATE_LABEL[state]}: уровень ${level} из 5` }
  }
  const pct = plan > 0 ? Math.min(100, Math.round(fact / plan * 100)) : fact > 0 ? 100 : 0
  const m = monthShare(now)
  const state: StageState = plan > 0 && fact >= plan ? 'done'
    : fact <= 0 ? 'idle'
      : plan > 0 && fact / plan < m - 0.15 ? 'behind' : 'going'
  const tip = state === 'behind' ? `Отстаёт: сделано ${pct}%, а месяц прошёл на ${Math.round(m * 100)}%`
    : state === 'going' ? `Идёт: сделано ${pct}%, месяц прошёл на ${Math.round(m * 100)}%`
      : state === 'done' ? 'Готово: план месяца выполнен' : 'Не начато: пока 0'
  return { state, pct, byLevel: false, level: 0, fact, plan, tip }
}

const SOURCE_TEXT: Record<BuildingSource['type'], string> = {
  manual: 'вручную',
  tasks_done: 'закрытые задачи этапа',
  won_deals: 'выигранные сделки',
  new_leads: 'новые заявки',
  revenue: 'выручка (устарело)',
  content_published: 'публикации СММ',
  casting_base: 'анкеты в базе кастинга',
  paid_clients: 'клиенты с оплатой за месяц',
}

/** «Цифра из CRM: новые заявки · СММ». manual → null. */
export function crmSourceTip(s: BuildingSource): string | null {
  if (s.type === 'manual') return null
  const dir = s.direction === 'smm' ? ' · СММ' : s.direction === 'development' ? ' · Разработка' : ''
  return `Цифра из CRM: ${SOURCE_TEXT[s.type] ?? s.type}${dir}`
}

// ---- позиции-вид ----

export const positionsKey = (townId: string) => `game:schema:${townId}`

export function readPositions(townId: string): Record<string, Pt> {
  try {
    const raw = JSON.parse(localStorage.getItem(positionsKey(townId)) || 'null') as Record<string, Pt> | null
    if (!raw || typeof raw !== 'object') return {}
    const out: Record<string, Pt> = {}
    Object.keys(raw).forEach(id => {
      const p = raw[id]
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = { x: p.x, y: p.y }
    })
    return out
  } catch { return {} }
}

export function writePositions(townId: string, pos: Record<string, Pt> | null): void {
  try {
    if (!pos || !Object.keys(pos).length) localStorage.removeItem(positionsKey(townId))
    else {
      const out: Record<string, Pt> = {}
      Object.keys(pos).forEach(id => { out[id] = { x: Math.round(pos[id].x), y: Math.round(pos[id].y) } })
      localStorage.setItem(positionsKey(townId), JSON.stringify(out))
    }
  } catch { /* приватный режим или нет места — просто не запоминаем */ }
}

// ---- доска: двигать, масштаб, щипок ----

export interface BoardView { x: number; y: number; z: number }
export const Z_MIN = 0.25
export const Z_MAX = 2.5
const clampZ = (z: number) => Math.min(Z_MAX, Math.max(Z_MIN, z))
const SLOP = 5
const TAP2_MS = 320

export interface BoardApi {
  view: () => BoardView
  /** Точка экрана → точка доски (масштаб 1). */
  toBoard: (clientX: number, clientY: number) => Pt
  set: (v: BoardView) => void
  panBy: (dx: number, dy: number) => void
  /** Масштаб в factor раз к точке окна (по умолчанию — к центру). */
  zoomBy: (factor: number, at?: Pt) => void
  /** Вписать рамку доски в окно. */
  fit: (r: { x: number; y: number; w: number; h: number } | null, maxZ?: number) => void
  /** Показать точку доски в центре окна. */
  centerOn: (p: Pt) => void
  /** Нарисовать сейчас (после правки позиций или выбора), без ожидания кадра. */
  flush: () => void
}

/**
 * Хук доски: состояние вида — в ref, кадр — через requestAnimationFrame (apply правит DOM сам,
 * без setState). Пустое место: тянуть — двигать, колесо / Ctrl+колесо тачпада — масштаб к курсору,
 * прокрутка тачпадом вбок — двигать, два пальца — щипок. Касание пустого места — onTap, двойное —
 * onDoubleTap. С элементов с [data-board-skip] доска не двигается (узлы, кнопки, панель).
 */
export function useBoardView(
  vpRef: RefObject<HTMLElement>,
  apply: (v: BoardView) => void,
  handlers: { onTap?: (p: Pt) => void; onDoubleTap?: (p: Pt) => void } = {},
): BoardApi {
  const v = useRef<BoardView>({ x: 0, y: 0, z: 1 })
  const raf = useRef(0)
  const applyRef = useRef(apply)
  applyRef.current = apply
  const hRef = useRef(handlers)
  hRef.current = handlers

  const api = useRef<BoardApi | null>(null)
  if (!api.current) {
    const schedule = () => {
      if (raf.current) return
      raf.current = requestAnimationFrame(() => { raf.current = 0; applyRef.current(v.current) })
    }
    const size = () => ({ w: vpRef.current?.clientWidth ?? 0, h: vpRef.current?.clientHeight ?? 0 })
    const set = (n: BoardView) => {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y) || !Number.isFinite(n.z)) return
      v.current = { x: n.x, y: n.y, z: clampZ(n.z) }
      schedule()
    }
    api.current = {
      view: () => v.current,
      toBoard: (cx, cy) => {
        const r = vpRef.current?.getBoundingClientRect()
        const o = v.current
        return { x: (cx - (r?.left ?? 0) - o.x) / o.z, y: (cy - (r?.top ?? 0) - o.y) / o.z }
      },
      set,
      panBy: (dx, dy) => set({ ...v.current, x: v.current.x + dx, y: v.current.y + dy }),
      zoomBy: (factor, at) => {
        const s = size(), o = v.current
        const p = at ?? { x: s.w / 2, y: s.h / 2 }
        const z = clampZ(o.z * factor), k = z / o.z
        set({ x: p.x - (p.x - o.x) * k, y: p.y - (p.y - o.y) * k, z })
      },
      fit: (r, maxZ = 1.1) => {
        const s = size()
        if (!s.w || !s.h) return
        if (!r) { set({ x: s.w / 2, y: s.h / 2, z: 1 }); return }
        const pad = Math.min(64, s.w * 0.08)
        const z = clampZ(Math.min(maxZ, (s.w - pad * 2) / Math.max(1, r.w), (s.h - pad * 2) / Math.max(1, r.h)))
        set({ x: s.w / 2 - (r.x + r.w / 2) * z, y: s.h / 2 - (r.y + r.h / 2) * z, z })
      },
      centerOn: p => {
        const s = size(), o = v.current
        set({ ...o, x: s.w / 2 - p.x * o.z, y: s.h / 2 - p.y * o.z })
      },
      flush: () => applyRef.current(v.current),
    }
  }

  useEffect(() => {
    const el = vpRef.current
    if (!el) return
    const A = api.current!
    const pts = new Map<number, Pt>()
    let pan: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null
    let pinch: { d: number; z: number; mx: number; my: number; vx: number; vy: number } | null = null
    let last = { t: 0, x: 0, y: 0 }
    const skip = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-board-skip]')
    const local = (cx: number, cy: number) => { const r = el.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top } }
    const startPinch = () => {
      const [a, b] = Array.from(pts.values())
      const m = local((a.x + b.x) / 2, (a.y + b.y) / 2)
      pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z: v.current.z, mx: m.x, my: m.y, vx: v.current.x, vy: v.current.y }
      pan = null
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
      if (skip(e.target)) return
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
      try { el.setPointerCapture(e.pointerId) } catch { /* старый браузер — без захвата */ }
      if (pts.size === 1) pan = { x: e.clientX, y: e.clientY, vx: v.current.x, vy: v.current.y, moved: false }
      else if (pts.size === 2) startPinch()
    }
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pinch && pts.size >= 2) {
        const [a, b] = Array.from(pts.values())
        const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
        const m = local((a.x + b.x) / 2, (a.y + b.y) / 2)
        const z = clampZ(pinch.z * d / pinch.d), k = z / pinch.z
        A.set({ x: m.x - (pinch.mx - pinch.vx) * k, y: m.y - (pinch.my - pinch.vy) * k, z })
        return
      }
      if (!pan) return
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y
      if (!pan.moved && Math.hypot(dx, dy) < SLOP) return
      pan.moved = true
      el.classList.add('sb-grabbing')
      A.set({ ...v.current, x: pan.vx + dx, y: pan.vy + dy })
    }
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return
      pts.delete(e.pointerId)
      el.classList.remove('sb-grabbing')
      if (pinch) { if (pts.size < 2) pinch = null; pan = null; return }
      if (pan && !pan.moved && e.type === 'pointerup') {
        const p = A.toBoard(e.clientX, e.clientY)
        const now = performance.now()
        if (now - last.t < TAP2_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24) {
          last = { t: 0, x: 0, y: 0 }
          hRef.current.onDoubleTap?.(p)
        } else {
          last = { t: now, x: e.clientX, y: e.clientY }
          hRef.current.onTap?.(p)
        }
      }
      pan = null
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      const dx = e.deltaX * k, dy = e.deltaY * k
      // тачпад: прокрутка вбок / двумя пальцами без Ctrl — двигать; колесо мыши и щипок — масштаб
      if (!e.ctrlKey && Math.abs(dx) > 0.5) { A.panBy(-dx, -dy); return }
      A.zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022)), local(e.clientX, e.clientY))
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0 }
    }
  }, [vpRef])

  return api.current
}
