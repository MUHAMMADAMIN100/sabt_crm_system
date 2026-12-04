/**
 * «Игра» (04.12.2026): изометрия карты бизнеса — перенос из макета Town.dc.html
 * (iso/unIso, земля с сеткой, Г-образные дороги, кварталы). Чистые функции, без React.
 *
 * Координаты земли: x — вправо-вниз, y — влево-вниз, 0…TOWN_W × 0…TOWN_H.
 * Экран («доска» BOARD_W × BOARD_H): X = (x − y)·0.64 + 514, Y = (x + y)·0.32 + 130.
 * У здания (x, y) — левый верхний угол картинки BUILDING_SIZE×BUILDING_SIZE, центр — +66.
 */
import type { Town, TownBuilding } from '@/types/game'

/** Размер земли города в координатах земли (как в макете). */
export const TOWN_W = 1264
export const TOWN_H = 740
/** Размер «доски» на экране, на которой рисуется земля. */
export const BOARD_W = 1380
export const BOARD_H = 860
/** Картинка здания на карте города — 132×132, центр участка — +66. */
export const BUILDING_SIZE = 132
export const BUILDING_HALF = 66
/** Шаг сетки земли. */
export const GRID_STEP = 88
/** Толщина «плиты» земли по краю (вид сбоку). */
export const SLAB_DEPTH = 16

export interface IsoPoint {
  X: number
  Y: number
}

export interface GroundPoint {
  x: number
  y: number
}

/** Земля → экран. Округление до пикселя — как в макете (дороги и кварталы без дрожания). */
export function iso(x: number, y: number): IsoPoint {
  return { X: Math.round((x - y) * 0.64 + 514), Y: Math.round((x + y) * 0.32 + 130) }
}

/** Экран → земля (обратная к iso, без округления): куда кликнули/перетащили. */
export function unIso(X: number, Y: number): GroundPoint {
  return {
    x: ((X - 514) / 0.64 + (Y - 130) / 0.32) / 2,
    y: ((Y - 130) / 0.32 - (X - 514) / 0.64) / 2,
  }
}

const P2 = (p: IsoPoint) => `${p.X},${p.Y}`
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export interface GroundGeometry {
  /** points для <polygon>: ромб земли. */
  ground: string
  /** points для <polygon>: левая и правая «плиты» под краем земли. */
  slabL: string
  slabR: string
  /** d для <path>: линии сетки через каждые GRID_STEP. */
  grid: string
}

/** Ромб земли, плиты по краю и сетка — как geo.ground/slabL/slabR/grid в макете. */
export function groundGeometry(W = TOWN_W, HH = TOWN_H): GroundGeometry {
  const C0 = iso(0, 0), C1 = iso(W, 0), C2 = iso(W, HH), C3 = iso(0, HH), SL = SLAB_DEPTH
  let grid = ''
  for (let gx = GRID_STEP; gx < W; gx += GRID_STEP) {
    grid += 'M ' + P2(iso(gx, 0)).replace(',', ' ') + ' L ' + P2(iso(gx, HH)).replace(',', ' ') + ' '
  }
  for (let gy = GRID_STEP; gy < HH; gy += GRID_STEP) {
    grid += 'M ' + P2(iso(0, gy)).replace(',', ' ') + ' L ' + P2(iso(W, gy)).replace(',', ' ') + ' '
  }
  return {
    ground: [C0, C1, C2, C3].map(P2).join(' '),
    slabL: [C3, C2, { X: C2.X, Y: C2.Y + SL }, { X: C3.X, Y: C3.Y + SL }].map(P2).join(' '),
    slabR: [C2, C1, { X: C1.X, Y: C1.Y + SL }, { X: C2.X, Y: C2.Y + SL }].map(P2).join(' '),
    grid: grid || 'M0 0',
  }
}

/** Отрезок дороги на земле [x0, y0, x1, y1] — для «рядом с дорогой» (пруд, фонари). */
export type RoadSegment = [number, number, number, number]

/**
 * Г-образная дорога между зданиями a → b (их левые верхние углы, как в TownBuilding):
 * от центра a по оси x до x центра b, потом по оси y до центра b.
 */
export function roadPath(a: GroundPoint, b: GroundPoint): string {
  const ax = a.x + BUILDING_HALF, ay = a.y + BUILDING_HALF
  const ex = b.x + BUILDING_HALF, ey = b.y + BUILDING_HALF
  const p1 = iso(ax, ay), p2 = iso(ex, ay), p3 = iso(ex, ey)
  return 'M ' + p1.X + ' ' + p1.Y + ' L ' + p2.X + ' ' + p2.Y + ' L ' + p3.X + ' ' + p3.Y + ' '
}

/** Два плеча дороги a → b в координатах земли. */
export function roadSegments(a: GroundPoint, b: GroundPoint): RoadSegment[] {
  const ax = a.x + BUILDING_HALF, ay = a.y + BUILDING_HALF
  const ex = b.x + BUILDING_HALF, ey = b.y + BUILDING_HALF
  return [[ax, ay, ex, ay], [ex, ay, ex, ey]]
}

/** Все дороги города одной строкой d (дорога к несуществующему зданию пропускается). */
export function townRoads(town: Pick<Town, 'buildings' | 'roads'>): { d: string; segs: RoadSegment[] } {
  const byB: Record<string, TownBuilding> = {}
  town.buildings.forEach((b) => { byB[b.id] = b })
  let d = ''
  const segs: RoadSegment[] = []
  town.roads.forEach((r) => {
    const A = byB[r[0]], B = byB[r[1]]
    if (!A || !B) return
    d += roadPath(A, B)
    segs.push(...roadSegments(A, B))
  })
  return { d: d || 'M0 0', segs }
}

/** Расстояние от точки земли до отрезка дороги. */
export function segDist(x: number, y: number, s: RoadSegment): number {
  const cx = clamp(x, Math.min(s[0], s[2]), Math.max(s[0], s[2]))
  const cy = clamp(y, Math.min(s[1], s[3]), Math.max(s[1], s[3]))
  return Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy))
}

/** Точка ближе d к любой дороге? */
export function nearRoad(x: number, y: number, d: number, segs: RoadSegment[]): boolean {
  for (let i = 0; i < segs.length; i++) if (segDist(x, y, segs[i]) < d) return true
  return false
}

export interface DistrictArea {
  name: string
  /** Номер квартала 0…3 — цвет заливки (DISTRICT_FILLS). */
  index: number
  /** d для <path>: ромб квартала на экране. */
  path: string
  /** Углы на экране: [x0y0, x1y0, x1y1, x0y1]. */
  corners: IsoPoint[]
  /** Здания квартала (по ближайшей точке-подписи из town.districts). */
  buildingIds: string[]
  /**
   * Места для вывески квартала по порядку предпочтения (как в макете: левый нижний угол,
   * середина левого края, середина нижнего, …). Страница берёт первое, где вывеска
   * ничего не закрывает; без проверки — первое.
   */
  signCandidates: IsoPoint[]
}

/**
 * Кварталы города: каждое здание относится к ближайшей точке-подписи района
 * (town.districts: [название, x, y]); квартал — прямоугольник земли вокруг своих
 * зданий с запасом 26, без зданий — 160×100 от точки подписи. Не больше 4 цветов.
 */
export function townDistricts(town: Pick<Town, 'buildings' | 'districts'>, W = TOWN_W, HH = TOWN_H): DistrictArea[] {
  const dzs = town.districts.map((d) => ({ name: d[0], lx: d[1], ly: d[2], members: [] as TownBuilding[] }))
  town.buildings.forEach((b) => {
    const cx = b.x + BUILDING_HALF, cy = b.y + BUILDING_HALF
    let bi = -1, bd = 1e9
    dzs.forEach((d, i) => {
      const dd = Math.sqrt((cx - d.lx) * (cx - d.lx) + (cy - d.ly) * (cy - d.ly))
      if (dd < bd) { bd = dd; bi = i }
    })
    if (bi >= 0) dzs[bi].members.push(b)
  })
  return dzs.map((d, i) => {
    let x0 = d.lx, y0 = d.ly, x1 = d.lx + 160, y1 = d.ly + 100
    if (d.members.length) {
      x0 = 1e9; y0 = 1e9; x1 = -1e9; y1 = -1e9
      d.members.forEach((b) => {
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y)
        x1 = Math.max(x1, b.x + BUILDING_SIZE); y1 = Math.max(y1, b.y + BUILDING_SIZE)
      })
      x0 = Math.min(x0, d.lx); y0 = Math.min(y0, d.ly)
      x0 -= 26; y0 -= 26; x1 += 26; y1 += 26
    }
    x0 = clamp(x0, 6, W - 6); x1 = clamp(x1, 6, W - 6); y0 = clamp(y0, 6, HH - 6); y1 = clamp(y1, 6, HH - 6)
    const q = [iso(x0, y0), iso(x1, y0), iso(x1, y1), iso(x0, y1)]
    return {
      name: d.name,
      index: i,
      path: 'M ' + q.map((p) => p.X + ' ' + p.Y).join(' L ') + ' Z',
      corners: q,
      buildingIds: d.members.map((b) => b.id),
      signCandidates: [q[3], iso(x0, (y0 + y1) / 2), iso((x0 + x1) / 2, y1), q[0], q[2], iso(x1, (y0 + y1) / 2), iso((x0 + x1) / 2, y0), q[1]],
    }
  })
}

/** Цвета земли (тёмная тема — night; светлая — для превью при night=false). Из макета Town. */
export const GROUND_COLORS = {
  night: {
    ground: '#18202B', ground2: '#1C2533', tile: 'rgba(255,255,255,.035)', road: '#2B3342', roadLine: '#4B5568',
    curb: '#222A37', slabL: '#0F151E', slabR: '#0C1219', water: '#121A26', waterRim: '#243044',
    dzLine: 'rgba(255,255,255,.10)', sign: 'rgba(37,43,53,.95)',
    dz: ['rgba(96,165,250,.06)', 'rgba(45,212,191,.06)', 'rgba(74,222,128,.055)', 'rgba(251,191,36,.05)'],
  },
  day: {
    ground: '#DDE7D3', ground2: '#D3DFC8', tile: 'rgba(0,0,0,.04)', road: '#C7CDD5', roadLine: '#FFFFFF',
    curb: '#EEF2E8', slabL: '#C3D1B5', slabR: '#AFC0A0', water: '#CFE3F0', waterRim: '#B9D3E4',
    dzLine: 'rgba(30,66,99,.2)', sign: 'rgba(255,255,255,.95)',
    dz: ['rgba(59,130,246,.07)', 'rgba(20,184,166,.07)', 'rgba(34,197,94,.07)', 'rgba(245,158,11,.07)'],
  },
} as const
