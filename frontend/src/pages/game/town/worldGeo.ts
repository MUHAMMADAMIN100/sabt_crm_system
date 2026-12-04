// «Карта бизнесов» (04.12.2026): геометрия островов — перенос проекции макета
// World.dc.html (одна изометрия с масштабом 0.6 для всех островов, холст 900×820).
// Столица — первый бренд-агентство (WeBrand): районы-плато для двух его бизнесов
// и площадь с Цитаделью; остальные бизнесы — острова на заранее выбранных местах.
import type { Town } from '@/types/game'

// Холст шире макета (900×820): у вывесок островов теперь движение, внимание
// основателя, люди с энергией и веха (поправка владельца 04.12.2026) — им нужно место.
export const WORLD_CANVAS_W = 1000
export const WORLD_CANVAS_H = 800

export type Pt = [number, number]
const A = 0.384, Bk = 0.192
export const r1 = (v: number) => Math.round(v * 10) / 10
export const pts = (list: Pt[]) => list.map(p => `${r1(p[0])},${r1(p[1])}`).join(' ')
export const line = (list: Pt[]) => 'M ' + list.map(p => `${r1(p[0])} ${r1(p[1])}`).join(' L ')
const down = (list: Pt[], dy: number): Pt[] => list.map(p => [p[0], p[1] + dy])

/** Проекция острова с началом O: (u, v, высота z) → точка холста. */
export type Proj = (u: number, v: number, z?: number) => Pt
export const mkProj = (O: Pt): Proj => (u, v, z = 0) => [O[0] + (u - v) * A, O[1] + (u + v) * Bk - z]

/** Восьмиугольник со срезанными углами c (верх острова, плато района). */
export function oct(P: Proj, u0: number, v0: number, u1: number, v1: number, c: number, z = 0): Pt[] {
  return ([[u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c]] as Pt[])
    .map(q => P(q[0], q[1], z))
}

/** Обрывы под передними краями острова (левый и правый). */
export function cliffs(P: Proj, u0: number, v0: number, u1: number, v1: number, c: number, z: number, depth: number) {
  const wl: Pt[] = [P(u0 + c, v1, z), P(u1 - c, v1, z)]
  const wr: Pt[] = [P(u1 - c, v1, z), P(u1, v1 - c, z), P(u1, v0 + c, z)]
  return { l: pts(wl.concat(down(wl, depth).reverse())), r: pts(wr.concat(down(wr, depth).reverse())) }
}

/** Коробка (стена, башня Цитадели): верх, левый и правый бок. */
export function box(P: Proj, u0: number, v0: number, u1: number, v1: number, z0: number, h: number) {
  return {
    top: pts([P(u0, v0, z0 + h), P(u1, v0, z0 + h), P(u1, v1, z0 + h), P(u0, v1, z0 + h)]),
    left: pts([P(u0, v1, z0), P(u1, v1, z0), P(u1, v1, z0 + h), P(u0, v1, z0 + h)]),
    right: pts([P(u1, v0, z0), P(u1, v1, z0), P(u1, v1, z0 + h), P(u1, v0, z0 + h)]),
  }
}

/** Точка внутри многоугольника (луч вправо). */
export function inPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export interface IsleLayout {
  key: string
  townIds: string[]
  O: Pt
  U: number
  V: number
  c: number
  cliff: number
  bsize: number
  capital: boolean
  /** Номер места острова (ISLE_SPOTS), у столицы -1 — по нему ставится вывеска. */
  spot: number
  /** Места зданий (u, v) для каждого бизнеса острова, змейкой — как дороги в seed(). */
  slots: Record<string, Pt[]>
  P: Proj
  top: Pt[]
  center: Pt
}

const SNAKE9: Pt[] = [[50, 50], [150, 50], [250, 50], [250, 150], [150, 150], [50, 150], [50, 250], [150, 250], [250, 250]]
const SNAKE4: Pt[] = [[50, 50], [150, 50], [150, 150], [50, 150]]
/** Места островов на холсте — как Namo, Sabt, Samad в макете, дальше — запасные. */
const ISLE_SPOTS: Pt[] = [[170, 160], [215, 640], [790, 650], [880, 70], [60, 470]]
/** Где вывеска острова на этом месте (left/top или left/bottom холста). */
export const SIGN_SPOTS: { left: number; top?: number; bottom?: number }[] = [
  { left: 300, top: 24 }, { left: 345, top: 596 }, { left: 762, bottom: 168 }, { left: 762, top: 4 }, { left: 8, bottom: 8 },
]

/**
 * Раскладка карты: столица (два первых бизнеса бренда-агентства — районы СММ и
 * Разработка) и острова для остальных бизнесов. Зданий больше мест — лишние
 * на карте не рисуются (в сводке справа они есть).
 */
export function layoutWorld(towns: Pick<Town, 'id' | 'kind' | 'brand' | 'buildings'>[]): { isles: IsleLayout[]; capitalBrand: string | null } {
  const agency = towns.filter(t => t.kind === 'agency')
  const capitalBrand = agency[0]?.brand || null
  const capitalTowns = capitalBrand ? agency.filter(t => t.brand === capitalBrand).slice(0, 2) : []
  const isles: IsleLayout[] = []
  if (capitalTowns.length) {
    const O: Pt = [500, 300], P = mkProj(O)
    const slots: Record<string, Pt[]> = {}
    slots[capitalTowns[0].id] = [[45, 405], [130, 405], [215, 405], [215, 490], [130, 490], [45, 490], [45, 575], [130, 575], [215, 575]]
    if (capitalTowns[1]) slots[capitalTowns[1].id] = [[450, 45], [450, 130], [450, 215], [545, 215], [545, 130], [545, 45]]
    isles.push({
      key: 'capital', townIds: capitalTowns.map(t => t.id), O, U: 640, V: 640, c: 50, cliff: 16, bsize: 52, capital: true, spot: -1,
      slots, P, top: oct(P, 0, 0, 640, 640, 50), center: P(320, 320),
    })
  }
  const rest = towns.filter(t => !capitalTowns.includes(t))
  rest.slice(0, ISLE_SPOTS.length).forEach((t, i) => {
    const n = t.buildings.length
    const [U, V] = n <= 4 ? [200, 200] : n <= 6 ? [300, 200] : [300, 300]
    const slots = n <= 4 ? SNAKE4 : U === 300 && V === 200 ? SNAKE9.slice(0, 6) : SNAKE9
    const O = ISLE_SPOTS[i], P = mkProj(O)
    isles.push({
      key: t.id, townIds: [t.id], O, U, V, c: 30, cliff: 12, bsize: n <= 4 ? 44 : 46, capital: false, spot: i,
      slots: { [t.id]: slots }, P, top: oct(P, 0, 0, U, V, 30), center: P(U / 2, V / 2),
    })
  })
  return { isles, capitalBrand }
}

/** Мост между островами: от края одного до края другого по прямой между центрами. */
export function bridgeBetween(a: IsleLayout, b: IsleLayout): { a: Pt; b: Pt } {
  const N = 120
  const at = (t: number): Pt => [a.center[0] + (b.center[0] - a.center[0]) * t, a.center[1] + (b.center[1] - a.center[1]) * t]
  let ta = 0, tb = 1
  for (let i = 0; i <= N; i++) { const t = i / N; if (inPoly(at(t), a.top)) ta = t }
  for (let i = N; i >= 0; i--) { const t = i / N; if (inPoly(at(t), b.top)) tb = t }
  // заходим на остров на пару пикселей, чтобы настил лёг на берег
  return { a: at(Math.max(0, ta - 0.01)), b: at(Math.min(1, tb + 0.01)) }
}

/** Настил моста: тень, доски, перила и сваи (как bridgeOf в макете). */
export function bridgeShape(a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L
  const off = (p: Pt, k: number): Pt => [p[0] + nx * k, p[1] + ny * k]
  let piers = ''
  ;[0.3, 0.5, 0.7].forEach(t => {
    const p: Pt = [a[0] + dx * t, a[1] + dy * t]
    piers += `M ${r1(p[0] - 4)} ${r1(p[1] + 3)} L ${r1(p[0] - 4)} ${r1(p[1] + 12)} M ${r1(p[0] + 4)} ${r1(p[1] + 3)} L ${r1(p[0] + 4)} ${r1(p[1] + 12)} `
  })
  return {
    d: line([a, b]),
    shadow: line([[a[0], a[1] + 7], [b[0], b[1] + 7]]),
    rails: line([off(a, 6), off(b, 6)]) + ' ' + line([off(a, -6), off(b, -6)]),
    piers,
    mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Pt,
  }
}
