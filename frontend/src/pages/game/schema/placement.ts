// «Схема» бизнеса — геометрия без React (05.12.2026, владелец: «нажал схему — на весь экран,
// перетаскивать, соединять, делать; схема и город связаны»).
//  - freeSpot — свободный участок на карте города (1264×740) для нового этапа: не ближе MIN_GAP
//    к другим зданиям и ратуше, целиком в пределах карты, ближе всего к заданной точке.
//  - autoLayout — начальная раскладка схемы: слои по дорогам слева направо (как поток работ).
//  - fillPositions — сохранённые позиции + авто для новых узлов, без наложений.
// Позиции схемы — это вид (localStorage), а не данные города.
import type { TownBuilding } from '@/types/game'
import { BSIZE, WORLD_H, WORLD_W } from '../town/townLib'

export interface Pt { x: number; y: number }

/** Карточка узла на доске (px при масштабе 1). */
export const NODE_W = 216
export const NODE_H = 116
/** Шаг слоёв авто-раскладки: колонка и строка. */
export const COL = 296
export const ROW = 156
/** Сколько узлов без дорог в одной колонке. */
const LOOSE_ROWS = 4
/** Минимальное расстояние между зданиями на карте города (по левым верхним углам). */
export const MIN_GAP = 150

export interface SpotOptions {
  /** Ближе всего к этой точке (по умолчанию — центр карты). */
  near?: Pt | null
  w?: number
  h?: number
  /** Размер здания: участок целиком в [0, w − size] × [0, h − size]. */
  size?: number
  gap?: number
  step?: number
}

function candidates(o: SpotOptions): { pts: Pt[]; near: Pt } {
  const w = o.w ?? WORLD_W, h = o.h ?? WORLD_H, size = o.size ?? BSIZE, step = Math.max(4, o.step ?? 8)
  const maxX = w - size, maxY = h - size
  const near = o.near ?? { x: maxX / 2, y: maxY / 2 }
  const pts: Pt[] = []
  for (let y = 0; y <= maxY; y += step) for (let x = 0; x <= maxX; x += step) pts.push({ x, y })
  return { pts, near }
}

const d2 = (a: Pt, b: Pt) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

/** Свободный участок: не ближе gap (150) ко всем taken, в пределах карты; ближайший к near. null — места нет. */
export function freeSpot(taken: Pt[], opts: SpotOptions = {}): Pt | null {
  const gap = opts.gap ?? MIN_GAP
  const { pts, near } = candidates(opts)
  let best: Pt | null = null, bestD = Infinity
  for (const p of pts) {
    if (taken.some(t => d2(p, t) < gap * gap)) continue
    const d = d2(p, near)
    if (d < bestD) { best = p; bestD = d }
  }
  return best
}

/** Запасной вариант, когда карта забита: участок, самый далёкий от соседей. */
export function roomiestSpot(taken: Pt[], opts: SpotOptions = {}): Pt {
  const { pts, near } = candidates({ ...opts, step: opts.step ?? 16 })
  if (!taken.length) return pts.length ? pts.reduce((a, b) => (d2(b, near) < d2(a, near) ? b : a)) : { x: 0, y: 0 }
  let best = pts[0] ?? { x: 0, y: 0 }, bestD = -1
  for (const p of pts) {
    const d = Math.min(...taken.map(t => d2(p, t)))
    if (d > bestD) { best = p; bestD = d }
  }
  return best
}

/** Дороги без мусора: только между известными узлами, без петель и повторов. */
export function cleanRoads(ids: Set<string>, roads: [string, string][]): [string, string][] {
  const seen = new Set<string>()
  const out: [string, string][] = []
  roads.forEach(([a, b]) => {
    if (a === b || !ids.has(a) || !ids.has(b) || seen.has(a + '>' + b)) return
    seen.add(a + '>' + b)
    out.push([a, b])
  })
  return out
}

/**
 * Начальная раскладка: слой узла = длина самого длинного пути к нему по дорогам (слева направо).
 * Циклы разрываются: когда узлов без входящих не осталось, берётся узел с наименьшим числом
 * входящих. Внутри слоя — по среднему месту предшественников (меньше пересечений), при равенстве —
 * как на карте города (сверху вниз). Узлы без дорог — отдельными колонками справа по 4.
 * Координаты — левый верхний угол карточки; слой по вертикали центрирован на y = 0.
 */
export function autoLayout(buildings: Pick<TownBuilding, 'id' | 'x' | 'y'>[], roads: [string, string][]): Record<string, Pt> {
  const ids = new Set(buildings.map(b => b.id))
  const edges = cleanRoads(ids, roads)
  const city = new Map(buildings.map(b => [b.id, b]))
  const preds = new Map<string, string[]>(buildings.map(b => [b.id, []]))
  const succs = new Map<string, string[]>(buildings.map(b => [b.id, []]))
  edges.forEach(([a, b]) => { succs.get(a)!.push(b); preds.get(b)!.push(a) })
  const linked = buildings.filter(b => preds.get(b.id)!.length || succs.get(b.id)!.length)
  const loose = buildings.filter(b => !preds.get(b.id)!.length && !succs.get(b.id)!.length)
  const byCity = (a: string, b: string) => (city.get(a)!.y - city.get(b)!.y) || (city.get(a)!.x - city.get(b)!.x)

  // ---- слои (Kahn с разрывом циклов) ----
  const layer = new Map<string, number>()
  const indeg = new Map(linked.map(b => [b.id, preds.get(b.id)!.length]))
  const done = new Set<string>()
  let queue = linked.filter(b => indeg.get(b.id) === 0).map(b => b.id).sort(byCity)
  while (done.size < linked.length) {
    if (!queue.length) {
      const rest = linked.map(b => b.id).filter(id => !done.has(id))
      rest.sort((a, b) => (indeg.get(a)! - indeg.get(b)!) || (city.get(a)!.x - city.get(b)!.x) || byCity(a, b))
      queue = [rest[0]]
    }
    const id = queue.shift()!
    if (done.has(id)) continue
    done.add(id)
    const l = Math.max(0, ...preds.get(id)!.filter(p => done.has(p) && p !== id).map(p => (layer.get(p) ?? 0) + 1))
    layer.set(id, l)
    succs.get(id)!.forEach(s => {
      if (done.has(s)) return
      indeg.set(s, indeg.get(s)! - 1)
      if (indeg.get(s) === 0) queue.push(s)
    })
  }

  // ---- порядок в слое ----
  const cols: string[][] = []
  linked.forEach(b => { const l = layer.get(b.id)!; (cols[l] ||= []).push(b.id) })
  for (let i = 0; i < cols.length; i++) cols[i] = (cols[i] || []).sort(byCity)
  const place = new Map<string, number>()
  cols.forEach(c => c.forEach((id, i) => place.set(id, i)))
  for (let l = 1; l < cols.length; l++) {
    const bary = (id: string) => {
      const ps = preds.get(id)!.filter(p => (layer.get(p) ?? -1) < l)
      return ps.length ? ps.reduce((s, p) => s + (place.get(p) ?? 0), 0) / ps.length : place.get(id) ?? 0
    }
    const bv = new Map(cols[l].map(id => [id, bary(id)]))
    cols[l].sort((a, b) => (bv.get(a)! - bv.get(b)!) || byCity(a, b))
    cols[l].forEach((id, i) => place.set(id, i))
  }

  const out: Record<string, Pt> = {}
  cols.forEach((c, l) => c.forEach((id, i) => { out[id] = { x: l * COL, y: Math.round((i - (c.length - 1) / 2) * ROW) } }))
  const start = cols.length
  loose.map(b => b.id).sort(byCity).forEach((id, i) => {
    const col = Math.floor(i / LOOSE_ROWS), row = i % LOOSE_ROWS
    const inCol = Math.min(LOOSE_ROWS, loose.length - col * LOOSE_ROWS)
    out[id] = { x: (start + col) * COL, y: Math.round((row - (inCol - 1) / 2) * ROW) }
  })
  return out
}

/** Карточки a и b (левые верхние углы) накладываются (с зазором pad)? */
export function overlapsNode(a: Pt, b: Pt, pad = 16): boolean {
  return Math.abs(a.x - b.x) < NODE_W + pad && Math.abs(a.y - b.y) < NODE_H + pad
}

/**
 * Позиции для узлов ids: сохранённая (если есть) или авто. Авто-позиция, налезающая на уже
 * поставленные узлы, сдвигается вниз по строкам до свободного места.
 */
export function fillPositions(ids: string[], saved: Record<string, Pt>, auto: Record<string, Pt>): Record<string, Pt> {
  const out: Record<string, Pt> = {}
  const placed: Pt[] = []
  ids.forEach(id => { const p = saved[id]; if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { out[id] = { x: p.x, y: p.y }; placed.push(out[id]) } })
  ids.forEach(id => {
    if (out[id]) return
    const a = auto[id] ?? { x: 0, y: 0 }
    let p = { x: a.x, y: a.y }
    for (let k = 1; k < 200 && placed.some(q => overlapsNode(p, q)); k++) p = { x: a.x, y: a.y + k * (NODE_H + 24) }
    out[id] = p
    placed.push(p)
  })
  return out
}

/** Узел под точкой доски (последний сверху), кроме skip. */
export function nodeAt(pos: Record<string, Pt>, p: Pt, skip?: string | null): string | null {
  let hit: string | null = null
  Object.keys(pos).forEach(id => {
    if (id === skip) return
    const q = pos[id]
    if (p.x >= q.x && p.x <= q.x + NODE_W && p.y >= q.y && p.y <= q.y + NODE_H) hit = id
  })
  return hit
}

/** Свободное место на доске рядом с точкой (левый верхний угол): вниз, потом вправо. */
export function freeBoardSpot(pos: Record<string, Pt>, at: Pt): Pt {
  const all = Object.values(pos)
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 12; r++) {
      const p = { x: Math.round(at.x + c * (NODE_W + 32)), y: Math.round(at.y + r * (NODE_H + 24)) }
      if (!all.some(q => overlapsNode(p, q))) return p
    }
  }
  return { x: Math.round(at.x), y: Math.round(at.y) }
}

/** Рамка всех узлов (для «вписать в экран»). null — узлов нет. */
export function boundsOf(pos: Record<string, Pt>): { x: number; y: number; w: number; h: number } | null {
  const ps = Object.values(pos)
  if (!ps.length) return null
  const x0 = Math.min(...ps.map(p => p.x)), y0 = Math.min(...ps.map(p => p.y))
  const x1 = Math.max(...ps.map(p => p.x + NODE_W)), y1 = Math.max(...ps.map(p => p.y + NODE_H))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
