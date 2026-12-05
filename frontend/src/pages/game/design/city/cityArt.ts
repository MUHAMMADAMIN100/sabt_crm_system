/**
 * «Игра» · Главный город по макету (04.12.2026): чистые функции рисунка и раскладки.
 * Перенос один в один из biz-design/MainCity.dc.html (компьютер: places(), houseArt(), ringPt,
 * дороги, строители) и MobileCity.dc.html (телефон: камера P(), houseArt телефона, дорожки).
 * Без React — только числа и строки d для <path>.
 *
 * Сцена компьютера — «доска» макета 1016×928, Цитадель в точке (508, 440). В макете 9 домов
 * на своих местах; живых людей может быть меньше или больше — тогда места выбираются из тех же
 * девяти (симметрично), а лишние дома встают вторым кольцом (доска растёт вниз и в стороны).
 * Сцена телефона — камера макета (масштаб 0.6, центр Цитадели в (195, 262)); дома стоят
 * на решётке с шагом макета (330), первые четыре — ровно как в макете.
 */
import { iso } from '@/lib/game/iso'
import type { CityHouse } from '@/types/game'

export type Pt = [number, number]
type P3 = [number, number, number]

export const r1 = (v: number) => Math.round(v * 10) / 10

/** «#RRGGBB» → rgba(r, g, b, a); не цвет — запасной. */
export function alpha(hex: string, a: number, fallback = 'rgba(255,255,255,.06)'): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return fallback
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16)
  return `rgba(${n(1)},${n(3)},${n(5)},${a})`
}

/** Смешать два цвета #RRGGBB (как mix() макета). */
export function mix(a: string, b: string, t: number): string {
  const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
  const A = rgb(a), B = rgb(b)
  return '#' + [0, 1, 2].map((i) => {
    const v = Math.round(A[i] + (B[i] - A[i]) * t).toString(16)
    return v.length < 2 ? '0' + v : v
  }).join('')
}

const isHex6 = (c: string | undefined | null) => /^#[0-9a-fA-F]{6}$/.test(c || '')

// ─────────────────────────── Иконки (линии 24×24, из макета) ───────────────────────────

/** Значок роли на стене дома (ROLE_IC макета компьютера). Подписи должности на карте нет. */
const ROLE_IC = {
  camera: 'M3 8h3l2-3h8l2 3h3v11H3z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
  phone: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z M11 18h2',
  headphones: 'M4 16v-4a8 8 0 0 1 16 0v4 M4 15h3v6H4z M17 15h3v6h-3z',
  briefcase: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18',
  clipboard: 'M9 2h6v4H9z M16 4h2v18H6V4h2 M9 13l2 2 4-4',
  laptop: 'M5 5h14v10H5z M2 19h20',
  brush: 'M14 4l6 6-8 8-6-6z M6 12l-3 9 9-3',
  castle: 'M3 21h18 M5 21V9l3 2V7l4-3 4 3v4l3-2v12 M10 21v-4h4v4',
} as const
export type RoleIcon = keyof typeof ROLE_IC

/** Роль CRM (подпись «Видеограф», «SMM специалист», «Менеджер продаж (СММ)»…) → значок. */
export function roleIcon(roleLabel: string | null | undefined): RoleIcon {
  const r = String(roleLabel || '').toLowerCase()
  if (/основател|founder/.test(r)) return 'castle'
  if (/видео|оператор/.test(r)) return 'camera'
  if (/монтаж/.test(r)) return 'headphones'
  if (/дизайн/.test(r)) return 'brush'
  if (/продаж/.test(r)) return 'briefcase'
  if (/разраб|developer/.test(r)) return 'laptop'
  if (/smm|смм|сторис|таргет/.test(r)) return 'phone'
  return 'clipboard'
}
export const roleIconPath = (roleLabel: string | null | undefined) => ROLE_IC[roleIcon(roleLabel)]

/** Иконки телефона (ICON макета MobileCity). */
export const MICON = {
  castle: 'M4 21V9h3v2h2V9h2v2h2V9h2v2h2V9h3v12z M10 21v-4a2 2 0 0 1 4 0v4',
  gold: 'M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7 M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5',
  brick: 'M3 6h18v12H3z M3 12h18 M9 6v6 M15 12v6',
  crystal: 'M7 3h10l4 6-9 12L3 9z M3 9h18 M10 3 8 9l4 12 4-12-2-6',
  check: 'M5 12.5l4.5 4.5L19 7',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  hourglass: 'M6 3h12 M6 21h12 M7 3c0 5 5 6 5 9s-5 4-5 9 M17 3c0 5-5 6-5 9s5 4 5 9',
  unlock: 'M7 11V8a5 5 0 0 1 9.6-1.9 M5 11h14v10H5z M12 15v2',
  hammer: 'M13 7l4 4 M15.5 4.5l4 4-2.5 2.5-4-4z M13 7 4.4 15.6a1.4 1.4 0 0 0 0 2l2 2a1.4 1.4 0 0 0 2 0L17 11',
  plus: 'M12 5v14 M5 12h14',
  star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0z M8 6H5a3 3 0 0 0 3 4 M16 6h3a3 3 0 0 1-3 4 M12 13v4 M8 20h8 M9.5 17h5',
  up: 'M12 19V5 M5 12l7-7 7 7',
  home: 'M3 11 12 4l9 7 M5 10v10h14V10 M10 20v-5h4v5',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  drop: 'M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z',
  flame: 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.2-3.9 2.4-5 .2 1.8 1 2.9 2.1 3.4C11 9 11 6 12 3z',
  leaf: 'M5 19c0-8 5-14 15-14 0 10-6 15-14 15 M5 19c3-4 6-7 10-9',
  close: 'M6 6l12 12 M18 6 6 18',
} as const

/** Значок роли на табличке телефона (ROLE_IC → ICON макета MobileCity). */
const MROLE = {
  camera: 'M3 8h4l2-3h6l2 3h4v11H3z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
  phone: 'M7 2h10v20H7z M11 18h2',
  headphones: 'M4 14v-2a8 8 0 0 1 16 0v2 M4 14h3v6H4z M17 14h3v6h-3z',
  briefcase: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18',
  clipboard: 'M6 3h12v18H6z M9 8l2 2 4-4 M9 15h6',
  laptop: 'M5 5h14v10H5z M2 19h20',
  brush: 'M14 4l6 6-8 8-4-4z M8 14l-3 3a2 2 0 0 0 0 3a2 2 0 0 0 3 0l3-3',
  castle: MICON.castle,
} as const
export const mobileRoleIconPath = (roleLabel: string | null | undefined) => MROLE[roleIcon(roleLabel)]

/** Иконки «коммуналки» и цвета (UIC / UCOL макета компьютера). */
export const UIC = {
  ai: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
  tg: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',
  shift: 'M5 21V12h6v9 M3 21h18 M7.5 9c0-2 2-2 2-4 M11.5 8.5c0-2 2-2 2-4',
  rest: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15z M5 19l8-8',
} as const
export const UCOL = { ai: '#FBBF24', tg: '#38BDF8', shift: '#FB923C', rest: '#4ADE80' } as const

export const BRICK_PATHS: { d: string; f: string }[] = [
  { d: 'M2.5 10.5 L12 15 L12 20 L2.5 15.5 Z', f: '#B8481F' },
  { d: 'M12 15 L21.5 10.5 L21.5 15.5 L12 20 Z', f: '#8F3415' },
  { d: 'M2.5 10.5 L12 6 L21.5 10.5 L12 15 Z', f: '#E57A4E' },
]
export const STAR_PATH = 'M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z'
export const CASTLE_PATH = ROLE_IC.castle

// ─────────────────────────── Компьютер: места на доске ───────────────────────────

export const BOARD_W = 1016
export const BOARD_H = 928
export const CX = 508
export const CY = 440
export const RING_RX = 214
export const RING_RY = 107
export const GATE: Pt = [420, 484]
export const GATE_RING: Pt = [357, 516]
/** Вывеска «Своей студии» над Цитаделью (рамка на доске; высота — с запасом на две строки). Пузыри
 *  «чем занят» в офисе её не закрывают (CityOffice), сама она — выше слоя офиса. */
export const CSIGN = { x: 398, y: 54, w: 220, h: 104 } as const
export const STUDIO: Pt = [692, 212]
export const STUDIO_RING: Pt = [581, 339]
export const LAMPS: Pt[] = [[307, 500], [709, 500], [430, 556], [586, 556]]
export const TREES: [number, number, number][] = [[40, 332, 34], [976, 332, 34], [64, 690, 30], [952, 690, 30], [290, 300, 30], [730, 296, 30], [404, 776, 28]]

/** Девять мест домов макета — по часовой: справа сверху, низ, слева сверху (tim … mad). */
export const HOUSE_SLOTS: Pt[] = [[800, 362], [856, 468], [820, 574], [698, 660], [560, 706], [318, 660], [196, 574], [160, 468], [216, 362]]

/** Здание района: рисунок и цвет — как в макете (у районов CRM своих зданий в CityView нет). */
export interface DistrictBuilding { kind: 'library' | 'studio' | 'bank' | 'lab' | 'workshop' | 'post'; color: string; x: number; y: number }
export interface DistrictPlace {
  ring: Pt
  end: Pt
  /** Ромб района: центр, полуширина, полувысота. */
  area: [number, number, number, number]
  sign: Pt
  tint: string
  bs: DistrictBuilding[]
}

/** Три района битвы месяца (места и здания places().districts макета: СММ, Разработка, Namo). */
export const DISTRICTS: DistrictPlace[] = [
  { ring: [385, 352], end: [192, 290], area: [150, 258, 118, 60], sign: [140, 112], tint: '#2DD4BF',
    bs: [{ kind: 'library', color: '#A78BFA', x: 116, y: 254 }, { kind: 'studio', color: '#2DD4BF', x: 194, y: 222 }, { kind: 'bank', color: '#4ADE80', x: 192, y: 290 }] },
  { ring: [631, 352], end: [824, 290], area: [866, 258, 118, 60], sign: [872, 112], tint: '#A78BFA',
    bs: [{ kind: 'lab', color: '#A78BFA', x: 822, y: 222 }, { kind: 'bank', color: '#4ADE80', x: 900, y: 254 }, { kind: 'workshop', color: '#A78BFA', x: 824, y: 290 }] },
  { ring: [508, 547], end: [508, 822], area: [508, 848, 168, 58], sign: [508, 872], tint: '#FB7185',
    bs: [{ kind: 'library', color: '#A78BFA', x: 416, y: 850 }, { kind: 'studio', color: '#2DD4BF', x: 508, y: 822 }, { kind: 'post', color: '#60A5FA', x: 600, y: 850 }] },
]

/** Район со сдвигом вниз (нижний район уезжает, когда домов больше девяти). */
export function shiftDistrict(d: DistrictPlace, dy: number): DistrictPlace {
  if (!dy) return d
  return {
    ...d,
    end: [d.end[0], d.end[1] + dy],
    area: [d.area[0], d.area[1] + dy, d.area[2], d.area[3]],
    sign: [d.sign[0], d.sign[1] + dy],
    bs: d.bs.map((b) => ({ ...b, y: b.y + dy })),
  }
}

/** Точка кольцевой дороги в направлении от центра к (X, Y) — ringPt макета. */
export function ringPt(X: number, Y: number): Pt {
  const dx = X - CX, dy = Y - CY
  const t = 1 / Math.sqrt((dx / RING_RX) * (dx / RING_RX) + (dy / RING_RY) * (dy / RING_RY))
  return [CX + dx * t, CY + dy * t]
}

export interface DeskLayout {
  /** Размер сцены (доски). */
  w: number
  h: number
  /** Сдвиг координат макета вправо (доска шире 1016, когда домов много). */
  ox: number
  /** Нижний район уезжает вниз на dy. */
  dy: number
  /** Полувысота ромба земли (в макете 500). */
  h0: number
  /** Места домов в координатах макета — по порядку слотов. */
  slots: Pt[]
  /** Индекс «среднего» места внизу (туда — ваш дом). */
  front: number
}

/**
 * Раскладка домов. До 9 — места макета: n из девяти, симметрично вокруг нижнего (fir);
 * больше 9 — внешние кольца (rx 350+120r, ry 270+100r) по нижней дуге, мимо дороги к району внизу.
 */
export function deskLayout(n: number): DeskLayout {
  const slots: Pt[] = []
  const inner = Math.min(9, Math.max(0, n))
  if (inner > 0) {
    const step = inner > 1 ? Math.min(2, 8 / (inner - 1)) : 0
    for (let i = 0; i < inner; i++) slots.push(HOUSE_SLOTS[Math.round(4 + (i - (inner - 1) / 2) * step)])
  }
  let rest = Math.max(0, n - 9), ring = 1, ryLast = 0
  while (rest > 0) {
    const rx = 350 + 120 * ring, ry = 270 + 100 * ring, cap = 8 + 2 * ring
    const k = Math.min(rest, cap), right = Math.ceil(k / 2), left = k - right
    const side = (cnt: number, lo: number, hi: number) => {
      for (let i = 0; i < cnt; i++) {
        const a = (lo + (hi - lo) * (i + 0.5) / cnt) * Math.PI / 180
        slots.push([Math.round(CX + rx * Math.cos(a)), Math.round(CY + ry * Math.sin(a))])
      }
    }
    side(right, 14, 78)
    side(left, 102, 166)
    ryLast = ry
    rest -= k
    ring++
  }
  let minX = 0, maxX = BOARD_W
  slots.forEach((p) => { minX = Math.min(minX, p[0] - 60); maxX = Math.max(maxX, p[0] + 60) })
  const ext = Math.max(0, -minX, maxX - BOARD_W)
  const dy = ryLast ? Math.max(0, Math.round(0.978 * ryLast - 255)) : 0
  const front = inner >= 5 ? Math.floor(inner / 2) : Math.max(0, inner - 1)
  return { w: BOARD_W + 2 * ext, h: BOARD_H + dy, ox: ext, dy, h0: 500 + dy + Math.round(ext / 2), slots, front }
}

export interface Placed { h: CityHouse; X: number; Y: number }

/** Дома по местам: порядок сервера, ваш дом — на нижнее «парадное» место первого кольца. */
export function placeHouses(houses: CityHouse[], L: DeskLayout): Placed[] {
  const list = houses.slice(0, L.slots.length)
  const me = list.findIndex((h) => h.isMe)
  if (me >= 0 && me !== L.front && L.front < list.length) {
    const t = list[L.front]; list[L.front] = list[me]; list[me] = t
  }
  return list.map((h, i) => ({ h, X: L.slots[i][0], Y: L.slots[i][1] }))
}

/** Сетка земли и ромб — как geo.ground/geo.grid макета (H0 — полувысота). */
export function deskGround(h0: number): { ground: string; grid: string } {
  const S2 = h0 / 0.32 / 2
  const IM = (x: number, y: number): Pt => [CX + (x - y) * 0.64, CY + (x + y) * 0.32]
  let grid = ''
  const k = Math.ceil(S2 / 88)
  for (let gk = -k; gk <= k; gk++) {
    const g = gk * 88, a0 = IM(g, -S2), a1 = IM(g, S2), b0 = IM(-S2, g), b1 = IM(S2, g)
    grid += 'M' + r1(a0[0]) + ' ' + r1(a0[1]) + ' L' + r1(a1[0]) + ' ' + r1(a1[1]) + ' M' + r1(b0[0]) + ' ' + r1(b0[1]) + ' L' + r1(b1[0]) + ' ' + r1(b1[1]) + ' '
  }
  const P2 = (a: Pt) => r1(a[0]) + ',' + r1(a[1])
  const ground = ([[CX, CY - h0], [CX + 2 * h0, CY], [CX, CY + h0], [CX - 2 * h0, CY]] as Pt[]).map(P2).join(' ')
  return { ground, grid }
}

/** Ромб (dia макета). */
export const dia = (cx: number, cy: number, hw: number, hh: number) =>
  'M' + (cx - hw) + ' ' + cy + ' L' + cx + ' ' + (cy - hh) + ' L' + (cx + hw) + ' ' + cy + ' L' + cx + ' ' + (cy + hh) + ' Z'

const seg = (a: Pt, b: Pt) => 'M' + r1(a[0]) + ' ' + r1(a[1]) + ' L' + r1(b[0]) + ' ' + r1(b[1]) + ' '

/** Дороги: кольцо, к воротам, к каждому дому, к районам (geo.roads макета). */
export function deskRoads(placed: Placed[], districts: DistrictPlace[]): string {
  let roads = 'M' + (CX - RING_RX) + ' ' + CY + ' A' + RING_RX + ' ' + RING_RY + ' 0 1 0 ' + (CX + RING_RX) + ' ' + CY +
    ' A' + RING_RX + ' ' + RING_RY + ' 0 1 0 ' + (CX - RING_RX) + ' ' + CY + ' '
  roads += seg(GATE_RING, GATE)
  placed.forEach((p) => { roads += seg([p.X, p.Y + 6], ringPt(p.X, p.Y + 6)) })
  districts.forEach((d) => { roads += seg(d.ring, d.end) })
  return roads
}

// ─────────────────────────── Компьютер: домик с «коммуналкой» ───────────────────────────

export interface HouseArtOpts {
  roof: string
  /** Свет = ИИ-помощник. */
  light: boolean
  /** Вода в колодце = Telegram. */
  water: boolean
  /** Сад цветёт = без переработок. */
  garden: boolean
  /** В отпуске — ставни. */
  away: boolean
  night: boolean
}

export type HouseLayer = 'pad' | 'wallR' | 'wallL' | 'door' | 'win' | 'shut' | 'roofB' | 'chL' | 'chR' | 'chT' | 'roofF' | 'ridge'
  | 'wellBody' | 'wellTop' | 'wellIn' | 'wellPost' | 'wellRoof' | 'soil' | 'bush' | 'bloom' | 'bloom2' | 'stem'

/** houseArt(o) макета: домик 96×80, свет/вода/сад/ставни; пустой слой — ''. */
export function houseArt(o: HouseArtOpts): { d: Record<HouseLayer, string>; c: Record<string, string>; haloOp: number } {
  const N = o.night
  const J = (p: number, q: number, z = 0): Pt => [48 + (p - q), 60 + (p + q) * 0.5 - z]
  const pt = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
  const JP = (list: P3[]) => 'M' + list.map((a) => pt(J(a[0], a[1], a[2]))).join(' L') + ' Z'
  const A0 = 13, H = 17, RZ = 30, O2 = 15
  const roof = isHex6(o.roof) ? o.roof : '#60A5FA'
  const winsL = JP([[1, A0, 5], [7, A0, 5], [7, A0, 11], [1, A0, 11]]), winsR = JP([[A0, -10, 3], [A0, -5, 3], [A0, -5, 9], [A0, -10, 9]])
  const d: Record<HouseLayer, string> = {
    pad: JP([[-24, -24, 0], [24, -24, 0], [24, 24, 0], [-24, 24, 0]]),
    wallR: JP([[A0, -A0, 0], [A0, A0, 0], [A0, A0, H], [A0, 0, RZ - 1], [A0, -A0, H]]),
    wallL: JP([[-A0, A0, 0], [A0, A0, 0], [A0, A0, H], [-A0, A0, H]]),
    door: JP([[-9, A0, 0], [-4, A0, 0], [-4, A0, 10], [-9, A0, 10]]),
    win: winsL + ' ' + winsR,
    shut: o.away ? 'M' + pt(J(4, A0, 5)) + ' L' + pt(J(4, A0, 11)) + ' M' + pt(J(A0, -6, 5)) + ' L' + pt(J(A0, -6, 11)) : '',
    roofB: JP([[-O2, 0, RZ], [O2, 0, RZ], [O2, -O2, H - 1], [-O2, -O2, H - 1]]),
    chL: JP([[4, -6, 20], [8, -6, 20], [8, -6, 34], [4, -6, 34]]),
    chR: JP([[8, -10, 20], [8, -6, 20], [8, -6, 34], [8, -10, 34]]),
    chT: JP([[4, -10, 34], [8, -10, 34], [8, -6, 34], [4, -6, 34]]),
    roofF: JP([[-O2, O2, H - 1], [O2, O2, H - 1], [O2, 0, RZ], [-O2, 0, RZ]]),
    ridge: 'M' + pt(J(-O2, 0, RZ)) + ' L' + pt(J(O2, 0, RZ)),
    wellBody: 'M6 64 V69 A7 3.4 0 0 0 20 69 V64 Z',
    wellTop: 'M6 64 A7 3.4 0 1 0 20 64 A7 3.4 0 1 0 6 64 Z',
    wellIn: 'M8.2 64.1 A4.8 2.2 0 1 0 17.8 64.1 A4.8 2.2 0 1 0 8.2 64.1 Z',
    wellPost: 'M7 64 V51.5 M19 64 V51.5 M13 50 V58',
    wellRoof: 'M4.5 52.5 L13 46.5 L21.5 52.5 Z',
    soil: 'M72 72 L84 66 L96 72 L84 78 Z',
    bush: 'M73.6 71 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0 Z M82.6 66.4 a3.8 3.8 0 1 0 7.6 0 a3.8 3.8 0 1 0 -7.6 0 Z M85.4 74.2 a3.4 3.4 0 1 0 6.8 0 a3.4 3.4 0 1 0 -6.8 0 Z',
    bloom: o.garden ? 'M76.4 68.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M87.4 73 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 Z' : '',
    bloom2: o.garden ? 'M85.2 64.6 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 Z M79.6 72.6 a1.1 1.1 0 1 0 2.2 0 a1.1 1.1 0 1 0 -2.2 0 Z' : '',
    stem: o.garden ? '' : 'M76 75 l-1.6 -4 M86.4 70 l1.8 -3.4 M88.6 77 l1.4 -3',
  }
  const c: Record<string, string> = {
    wallL: N ? '#D9D1C2' : '#F2ECE1', wallR: N ? '#A99F8D' : '#CFC6B6', door: '#5A3E2B',
    win: o.away ? '#7A5A3A' : o.light ? '#FCD34D' : (N ? '#2A3140' : '#8FA3B8'), shut: '#4A3626',
    roofF: roof, roofB: mix(roof, '#000000', 0.32), ridge: mix(roof, '#FFFFFF', 0.35),
    chL: '#8A6A55', chR: '#6E5242', chT: '#A07E66',
    stone: N ? '#A3A9B2' : '#C3C8CE', stoneD: N ? '#7A808A' : '#9AA0A8',
    wellIn: o.water ? '#5CC3F0' : '#6B5440',
    soil: N ? '#3A2E24' : '#8A6A4A',
    bush: o.garden ? (N ? '#2F8A40' : '#4CAF5A') : (N ? '#6E6440' : '#A89868'),
    bloom: '#F9A8D4', bloom2: '#FDE68A', stem: N ? '#8C7B4F' : '#7A6A40',
  }
  return { d, c, haloOp: o.light && !o.away ? (N ? 0.32 : 0.2) : 0 }
}

// ─────────────────────────── Ходоки: путь в точки для transform ───────────────────────────

/** Дуга кольца от угла a0 к a1 (градусы, по параметру эллипса), точки через ~6°. */
function ringArc(a0: number, a1: number): Pt[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 6))
  const out: Pt[] = []
  for (let i = 1; i <= n; i++) {
    const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180
    out.push([CX + RING_RX * Math.cos(a), CY + RING_RY * Math.sin(a)])
  }
  return out
}
const angleOf = (p: Pt) => Math.atan2((p[1] - CY) / RING_RY, (p[0] - CX) / RING_RX) * 180 / Math.PI

/**
 * Путь строителя «от района по кольцу к воротам и обратно» (walkers макета) — точками.
 * from — откуда пришёл (конец дороги района) или null (сразу с кольца); onRing — где вошёл на кольцо.
 */
export function builderPath(from: Pt | null, onRing: Pt, clockwise: boolean): Pt[] {
  let a0 = angleOf(onRing), a1 = angleOf(GATE_RING)
  if (clockwise) { while (a1 < a0) a1 += 360 } else { while (a1 > a0) a1 -= 360 }
  const there: Pt[] = [...(from ? [from] : []), onRing, ...ringArc(a0, a1), GATE]
  const back = there.slice(0, -1).reverse()
  return [...there, ...back]
}

/**
 * @keyframes для ходока: transform translate по точкам, проценты — по длине пути
 * (скорость постоянная, как offset-path макета, но без offset-distance — только transform).
 */
export function walkKeyframes(name: string, pts: Pt[], ax: number, ay: number): string {
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5)
  if (p.length < 2) return ''
  const L = [0]
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  const tot = L[L.length - 1] || 1
  return '@keyframes ' + name + '{' + p.map((q, i) =>
    (Math.round(L[i] / tot * 10000) / 100) + '%{transform:translate(' + r1(q[0] - ax) + 'px,' + r1(q[1] - ay) + 'px)}').join('') + '}'
}

/** Точка на пути по доле длины 0…1 — где стоит ходок, когда движения нет. */
export function pointAt(pts: Pt[], f: number): Pt {
  if (pts.length < 2) return pts[0] || [0, 0]
  const L = [0]
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const t = Math.max(0, Math.min(1, f)) * L[L.length - 1]
  for (let i = 1; i < pts.length; i++) {
    if (L[i] >= t) {
      const k = L[i] === L[i - 1] ? 0 : (t - L[i - 1]) / (L[i] - L[i - 1])
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]
    }
  }
  return pts[pts.length - 1]
}

/** Длина ломаной. */
export function pathLen(pts: Pt[]): number {
  let s = 0
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return s
}

/** Число 0…2³¹ из строки (сид по userId: у каждого свой ритм прогулок). */
export function seedOf(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) % 2147483647
}

/**
 * Петля «работает за столом → прошёлся → вернулся» (v3, 05.12.2026, п.7): раз в period секунд
 * человечек идёт по точкам pts (стол → … → цель), стоит там dwell секунд и возвращается.
 * Три @keyframes с одним ритмом: путь (transform), «идёт» и «стоит» (opacity двух рисунков —
 * ноги шагают только в пути). Правила анимации — внутри prefers-reduced-motion: no-preference,
 * без них человечек просто сидит за столом. delay — отрицательная фаза (сид).
 */
export function strollCss(name: string, pts: Pt[], ax: number, ay: number, period: number, delay: number, speed = 34, dwell = 1.6): string {
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.5)
  if (p.length < 2 || period <= 1) return ''
  const L = [0]
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]))
  const len = L[L.length - 1]
  const full = 2 * len / speed + dwell
  const k = Math.min(1, (period * 0.6) / full)
  const s = period - full * k
  const T = (t: number) => Math.max(0, Math.min(100, Math.round(t / period * 10000) / 100))
  const tr = (q: Pt) => '{transform:translate(' + r1(q[0] - ax) + 'px,' + r1(q[1] - ay) + 'px)}'
  const out = s + (len / speed) * k, back = out + dwell * k
  const fr: string[] = ['0%' + tr(p[0]), T(s) + '%' + tr(p[0])]
  for (let i = 1; i < p.length; i++) fr.push(T(s + (L[i] / speed) * k) + '%' + tr(p[i]))
  fr.push(T(back) + '%' + tr(p[p.length - 1]))
  for (let i = p.length - 2; i >= 0; i--) fr.push(T(back + ((len - L[i]) / speed) * k) + '%' + tr(p[i]))
  const E = (v: number) => (Math.round(v * 100) / 100 + 0.02).toFixed(2)
  const on = (a: number, b: number) => '0%,' + T(s) + '%{opacity:' + b + '}' + E(T(s)) + '%,' + T(out) + '%{opacity:' + a + '}' +
    E(T(out)) + '%,' + T(back) + '%{opacity:' + b + '}' + E(T(back)) + '%,99.97%{opacity:' + a + '}100%{opacity:' + b + '}'
  const run = (n: string) => '.' + n + '{animation:' + n + ' ' + period + 's linear ' + delay + 's infinite}'
  return '@keyframes ' + name + '{' + fr.join('') + '}' +
    '@keyframes ' + name + '-w{' + on(1, 0) + '}@keyframes ' + name + '-s{' + on(0, 1) + '}' +
    '@media (prefers-reduced-motion:no-preference){' + run(name) + run(name + '-w') + run(name + '-s') + '}'
}

/** Разовая прогулка по точкам (приход на смену / уход домой) за dur секунд; без движения — сразу на месте. */
export function tripCss(name: string, pts: Pt[], ax: number, ay: number, dur: number): string {
  const kf = walkKeyframes(name, pts, ax, ay)
  if (!kf) return ''
  return kf + '@media (prefers-reduced-motion:no-preference){.' + name + '{animation:' + name + ' ' + dur + 's linear 1 both}}'
}

// ─────────────────────────── Офис (v3, 05.12.2026, п.7–8) ───────────────────────────
// Все, кто на смене, работают в офисе: здание слева от Цитадели — напротив участка «Студия»
// («слева наш офис сейчас, справа своя студия в будущем»), перед ним терраса с двумя длинными
// столами (до 10 мест), справа от входа — кофе-точка (перерыв), в левом проходе — круглый стол
// «переговорной». Изометрия своя: (p, q) земли относительно центра здания, как сетка доски:
// p — вправо-вниз (к Цитадели), q — влево-вниз (к зрителю), z — высота в px.

export const OFFICE: Pt = [308, 196]
export const oiso = (p: number, q: number, z = 0): Pt => [r1(OFFICE[0] + (p - q) * 0.64), r1(OFFICE[1] + (p + q) * 0.32 - z)]

export const OFFICE_BOX = { p0: -46, p1: 46, q0: -56, q1: 56, h: 48 } as const
export const OFFICE_TERRACE = { p0: 52, p1: 128, q0: -110, q1: 110 } as const
/** Длинные столы: [0] — задний ряд (A), [1] — передний (B); по q от −TABLE_Q до TABLE_Q. */
export const OFFICE_TABLES = [{ p0: 70, p1: 80 }, { p0: 106, p1: 116 }] as const
export const TABLE_Q = 82
/** Места (p, q): сначала передний ряд от середины к краям, потом задний; row — 0 задний, 1 передний. */
export const OFFICE_SEATS: { p: number; q: number; row: 0 | 1 }[] = ([1, 0] as const).flatMap((row) =>
  [0, 34, -34, 68, -68].map((q) => ({ p: row ? 98 : 62, q, row })))
/** Уровень пузыря над местом (0…2): соседи по экрану — на разной высоте. */
export const SEAT_LEVEL = [2, 1, 0, 0, 1]
export const OFFICE_COFFEE: [number, number] = [58, -100]
export const BREAK_SPOTS: [number, number][] = [[68, -94], [80, -102], [92, -94], [68, -106], [104, -102], [92, -108]]
export const OFFICE_MEET: [number, number] = [92, 96]
export const MEET_SPOTS: [number, number][] = [[80, 96], [104, 96], [92, 86], [92, 106], [116, 92], [70, 94]]
export const OFFICE_DOOR: [number, number] = [48, -18]
/** Угол террасы у дороги и точка кольца, куда выходит дорога офиса. */
export const OFFICE_GATE: Pt = oiso(126, 108)
export const OFFICE_RING: Pt = (() => {
  const k = (OFFICE_GATE[0] - CX) / RING_RX
  return [OFFICE_GATE[0], r1(CY - RING_RY * Math.sqrt(Math.max(0, 1 - k * k)))] as Pt
})()
/** «На выезде» (съёмка) — машина за кольцом у ворот. */
export const FIELD: Pt = [306, 556]
export const FIELD_SPOTS: Pt[] = [[282, 568], [332, 570], [306, 584]]
/** Слой офиса на доске: выше Цитадели (её круглая кнопка заходит на террасу), рисунки не пересекаются. */
export const OFFICE_Z = 460

/** Дорога офиса (к кольцу) — добавляется к дорогам доски. */
export const officeRoad = () => seg(OFFICE_GATE, OFFICE_RING)

/** Путь внутри офиса от угла террасы к месту: в проход, по своему ряду; к кофе — вдоль переднего края. */
function officeInside(p: number, q: number): Pt[] {
  if (q <= -TABLE_Q) return [oiso(122, TABLE_Q + 12), oiso(122, q), oiso(p, q)]
  if (q >= TABLE_Q) return [oiso(p, q)]
  return [oiso(p, TABLE_Q + 14), oiso(p, q)]
}

/** Дуга кольца между двумя его точками — короткой стороной. */
function ringBetween(a: Pt, b: Pt): Pt[] {
  const a0 = angleOf(a)
  let d = angleOf(b) - a0
  while (d > 180) d -= 360
  while (d < -180) d += 360
  return ringArc(a0, a0 + d)
}

/** Приход на смену: от дома к кольцу, по кольцу к дороге офиса, по ней — к месту (p, q). */
export function officeTrip(home: Pt, p: number, q: number): Pt[] {
  const hr = ringPt(home[0], home[1])
  return [home, hr, ...ringBetween(hr, OFFICE_RING), OFFICE_RING, OFFICE_GATE, ...officeInside(p, q)]
}

/**
 * Прогулка от стола: задний ряд — по проходу у стены к двери офиса, передний — по проходу между
 * столами к кофе-точке (и обратно). Проход — за спинами сидящих своего ряда (их рисунок не перекрывает).
 */
export function strollPath(p: number, q: number, row: 0 | 1): Pt[] {
  return row === 0
    ? [oiso(p, q), oiso(54, q), oiso(54, OFFICE_DOOR[1]), oiso(OFFICE_DOOR[0], OFFICE_DOOR[1])]
    : [oiso(p, q), oiso(89, q), oiso(89, -TABLE_Q - 12), oiso(72, -TABLE_Q - 16)]
}

const polyD = (pts: Pt[]) => 'M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join(' L') + ' Z'
/** Грани коробки офиса: верх, левая (q1 — к зрителю влево) и правая (p1 — вправо). */
export function obox(p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) {
  return {
    top: polyD([oiso(p0, q0, z1), oiso(p1, q0, z1), oiso(p1, q1, z1), oiso(p0, q1, z1)]),
    left: polyD([oiso(p0, q1, z0), oiso(p1, q1, z0), oiso(p1, q1, z1), oiso(p0, q1, z1)]),
    right: polyD([oiso(p1, q0, z0), oiso(p1, q1, z0), oiso(p1, q1, z1), oiso(p1, q0, z1)]),
  }
}

export interface OfficeArt {
  /** Рамка svg (координаты доски). */
  box: { x: number; y: number; w: number; h: number }
  pad: string; tiles: string; shadow: string
  wallL: string; wallR: string; roof: string; roofIn: string; ac: { top: string; left: string; right: string }
  winL: string; mull: string; door: string; coffee: { top: string; left: string; right: string }; cup: Pt
  c: Record<'pad' | 'tile' | 'wallL' | 'glass' | 'glassLit' | 'roof' | 'roofIn' | 'win' | 'winLit' | 'mull' | 'door' | 'acT' | 'acL' | 'acR' | 'cofT' | 'cofL' | 'cofR', string>
}

/** Здание офиса и терраса (без столов — они рисуются слоями между рядами людей). */
export function officeArt(night: boolean): OfficeArt {
  const B = OFFICE_BOX, T = OFFICE_TERRACE
  const b = obox(B.p0, B.p1, B.q0, B.q1, 0, B.h)
  const inset = obox(B.p0 + 5, B.p1 - 5, B.q0 + 5, B.q1 - 5, 0, B.h)
  const tiles: string[] = []
  for (let q = T.q0 + 24; q < T.q1; q += 24) tiles.push(seg(oiso(T.p0, q), oiso(T.p1, q)))
  for (let p = T.p0 + 19; p < T.p1; p += 19) tiles.push(seg(oiso(p, T.q0), oiso(p, T.q1)))
  const win: string[] = []
  ;[[8, 20], [28, 40]].forEach(([z0, z1]) => {
    for (let p = B.p0 + 8; p + 12 <= B.p1 - 6; p += 16) {
      win.push(polyD([oiso(p, B.q1, z0), oiso(p + 12, B.q1, z0), oiso(p + 12, B.q1, z1), oiso(p, B.q1, z1)]))
    }
  })
  const mull: string[] = [seg(oiso(B.p1, B.q0, 24), oiso(B.p1, B.q1, 24))]
  for (let q = B.q0 + 14; q < B.q1; q += 14) if (q < -28 || q > -8) mull.push(seg(oiso(B.p1, q, 0), oiso(B.p1, q, B.h)))
  const door = polyD([oiso(B.p1, -28, 0), oiso(B.p1, -8, 0), oiso(B.p1, -8, 21), oiso(B.p1, -28, 21)])
  const cof = obox(OFFICE_COFFEE[0] - 4, OFFICE_COFFEE[0] + 4, OFFICE_COFFEE[1] - 5, OFFICE_COFFEE[1] + 5, 0, 15)
  const c0 = oiso(T.p0, T.q0), c1 = oiso(T.p1, T.q0), c2 = oiso(T.p1, T.q1), c3 = oiso(T.p0, T.q1)
  const x0 = oiso(B.p0, B.q1)[0] - 6, x1 = c1[0] + 6, y0 = oiso(B.p0, B.q0, B.h + 12)[1], y1 = c2[1] + 8
  const sh = oiso(0, 0)
  return {
    box: { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) },
    pad: polyD([c0, c1, c2, c3]), tiles: tiles.join(''),
    shadow: `M${r1(sh[0] - 70)} ${r1(sh[1] + 6)} a70 30 0 1 0 140 0 a70 30 0 1 0 -140 0 Z`,
    wallL: b.left, wallR: b.right, roof: b.top, roofIn: inset.top,
    ac: obox(-30, -14, -40, -24, B.h, B.h + 8),
    winL: win.join(' '), mull: mull.join(''), door, coffee: cof,
    cup: oiso(OFFICE_COFFEE[0], OFFICE_COFFEE[1], 19),
    c: night
      ? { pad: '#2A3240', tile: 'rgba(255,255,255,.05)', wallL: '#3A4658', glass: '#22324A', glassLit: '#5E7FA8', roof: '#4B5568', roofIn: '#3A4352',
        win: '#1E2836', winLit: '#FCD34D', mull: 'rgba(205,220,240,.55)', door: '#1A2230', acT: '#8F9AAA', acL: '#6B7585', acR: '#596271',
        cofT: '#E5E7EB', cofL: '#B91C1C', cofR: '#7F1D1D' }
      : { pad: '#E8E1D3', tile: 'rgba(60,50,30,.10)', wallL: '#D5DCE5', glass: '#9FB7CF', glassLit: '#CFE3F5', roof: '#8E99A8', roofIn: '#A7B0BD',
        win: '#8597AC', winLit: '#FDE68A', mull: 'rgba(255,255,255,.75)', door: '#4B5568', acT: '#F3F4F6', acL: '#C9CED6', acR: '#AEB5BF',
        cofT: '#F3F4F6', cofL: '#DC2626', cofR: '#991B1B' },
  }
}

/** Длинный стол ряда: грани и ноутбуки на занятых местах (p, q места → ноутбук на столе перед ним). */
export function officeTable(row: 0 | 1) {
  const t = OFFICE_TABLES[row]
  const top = obox(t.p0, t.p1, -TABLE_Q, TABLE_Q, 0, 9)
  return { ...top, laptop: (q: number) => {
    const base = obox(t.p0 + 1, t.p0 + 6, q - 6, q + 6, 9, 10)
    const scr = polyD([oiso(t.p0 + 6, q - 6, 10), oiso(t.p0 + 6, q + 6, 10), oiso(t.p0 + 6, q + 6, 19), oiso(t.p0 + 6, q - 6, 19)])
    return { base: base.top, scr, glow: oiso(t.p0 + 4, q, 14) }
  } }
}

/** Круглый стол переговорной (эллипс верха, ножка). */
export function officeMeetTable(): { top: string; leg: string } {
  const c = oiso(OFFICE_MEET[0], OFFICE_MEET[1], 10), f = oiso(OFFICE_MEET[0], OFFICE_MEET[1])
  const rx = 13, ry = 6.5
  return {
    top: `M${r1(c[0] - rx)} ${c[1]} a${rx} ${ry} 0 1 0 ${2 * rx} 0 a${rx} ${ry} 0 1 0 ${-2 * rx} 0 Z`,
    leg: `M${r1(f[0] - 1.5)} ${f[1]} L${r1(f[0] - 1.5)} ${c[1]} L${r1(f[0] + 1.5)} ${c[1]} L${r1(f[0] + 1.5)} ${f[1]} Z`,
  }
}

/** Значки «чем занят» (вид работы) — линии 24×24. */
export const KIND_IC: Record<string, string> = {
  edit: ROLE_IC.headphones, design: ROLE_IC.brush, smm: ROLE_IC.phone, shoot: ROLE_IC.camera,
  sales: ROLE_IC.briefcase, dev: ROLE_IC.laptop, pm: ROLE_IC.clipboard, tasks: 'M5 12.5l4.5 4.5L19 7',
  meeting: 'M8 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6z M16 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6z M2.5 20c0-3 2.4-5 5.5-5s5.5 2 5.5 5 M10.5 20c0-3 2.4-5 5.5-5s5.5 2 5.5 5',
  coffee: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 10h1.5a2.5 2.5 0 0 1 0 5H16 M8.5 3.5v2.5 M12.5 3.5v2.5',
  field: 'M2 7h12v9H2z M14 10h4l3 3v3h-7z M6.5 19.5a1.8 1.8 0 1 0 0-.01 M17 19.5a1.8 1.8 0 1 0 0-.01',
}

// ─────────────────────────── Телефон: камера и решётка домов ───────────────────────────

/** Масштаб камеры телефона и центр Цитадели на экране макета (390×446). */
export const M_S = 0.6
export const M_CX = 195
export const M_CY = 262
const CAM_X = 514 - M_CX / M_S
const CAM_Y = 450 - M_CY / M_S
/** Шаг решётки домов (от центра Цитадели до дома, единицы земли). */
const M_STEP = 330

/** Место дома телефона: клетка решётки (a, b), (1,0) — как ваш дом в макете. */
function mSlot(a: number, b: number): Pt {
  if (a === -1 && b === 0) return [140, 500]
  if (a === 0 && b === -1) return [500, 140]
  return [500 + M_STEP * a, 500 + M_STEP * b]
}

export interface MobileLayout {
  /** Запас земли за краем макета (0…1000 → −E…1000+E). */
  E: number
  /** Сдвиг экранных координат макета внутри сцены. */
  ox: number
  oy: number
  w: number
  h: number
  /** Проекция земли (x, y, высота z) → точка сцены. */
  P: (x: number, y: number) => { x: number; y: number }
  Z: (x: number, y: number, z: number) => Pt
  slots: Pt[]
  /** Клетки решётки (a, b) — для дорожек. */
  cells: Pt[]
}

/**
 * Решётка телефона: экран (195 + 127(a−b), 262 + 63(a+b)) — дома не налезают друг на друга.
 * Первые четыре — места макета (ваш дом справа снизу, остальные — Нигина, Далер, Шахзод);
 * дальше — ближайшие к середине экрана клетки (верх над Цитаделью — нет: там её табличка).
 */
export function mobileLayout(n: number): MobileLayout {
  const order: Pt[] = [[1, 0], [-1, 0], [0, -1], [0, 1]]
  if (n > 4) {
    const rest: { c: Pt; s: number }[] = []
    for (let a = -4; a <= 4; a++) {
      for (let b = -4; b <= 4; b++) {
        if (order.some((o) => o[0] === a && o[1] === b)) continue
        if ((a === 0 && b === 0) || a + b <= -2) continue
        const sx = 127 * (a - b), sy = 63 * (a + b) + 40
        rest.push({ c: [a, b], s: (sx / 127) * (sx / 127) + (sy / 63) * (sy / 63) * 0.6 })
      }
    }
    rest.sort((p, q) => p.s - q.s || q.c[0] - p.c[0])
    rest.slice(0, n - 4).forEach((r) => order.push(r.c))
  }
  const cells = order.slice(0, Math.max(0, n))
  const slots = cells.map((c) => mSlot(c[0], c[1]))
  let E = 0
  slots.forEach((s) => { E = Math.max(E, s[0] + 120 - 1000, s[1] + 120 - 1000, 120 - s[0], 120 - s[1]) })
  E = Math.ceil(E / 10) * 10
  const raw = (x: number, y: number) => { const p = iso(x, y); return { x: r1((p.X - CAM_X) * M_S), y: r1((p.Y - CAM_Y) * M_S) } }
  const left = raw(-E, 1000 + E).x, right = raw(1000 + E, -E).x
  const top = Math.min(raw(-E, -E).y, 70), bottom = raw(1000 + E, 1000 + E).y + 12
  const ox = Math.max(0, -left), oy = Math.max(0, 4 - top)
  const P = (x: number, y: number) => { const p = raw(x, y); return { x: r1(p.x + ox), y: r1(p.y + oy) } }
  const Z = (x: number, y: number, z: number): Pt => { const p = P(x, y); return [p.x, r1(p.y - z)] }
  return { E, ox, oy, w: Math.ceil(right + ox), h: Math.ceil(bottom + oy), P, Z, slots, cells }
}

/** Дорожка от дома к кольцу Цитадели (квадрат 345…655): сначала по x, потом по y — в точках земли. */
export function mobileRoute(h: Pt): Pt[] {
  const cl = (v: number) => Math.max(345, Math.min(655, v))
  const tx = cl(h[0]), ty = cl(h[1])
  const pts: Pt[] = [h]
  if (tx !== h[0]) pts.push([tx, h[1]])
  if (ty !== h[1]) pts.push([tx, ty])
  return pts
}

/**
 * Офис телефона (v3): на следующей свободной клетке решётки (после домов). Здание в глубине участка,
 * впереди — 6 мест (2 ряда по 3), сбоку — кофе-точка. Всё в точках сцены (через L.Z / L.P).
 */
export function mobileOfficeArt(L: MobileLayout, g: Pt, night: boolean) {
  const [gx, gy] = g
  const face = (pts: [number, number, number][]) => 'M' + pts.map(([x, y, z]) => { const p = L.Z(x, y, z); return p[0] + ' ' + p[1] }).join(' L') + ' Z'
  const x0 = gx - 62, x1 = gx - 16, y0 = gy - 56, y1 = gy + 56, H = 30
  const winL: string[] = []
  for (let x = x0 + 6; x + 8 <= x1 - 4; x += 13) winL.push(face([[x, y1, 7], [x + 8, y1, 7], [x + 8, y1, 15], [x, y1, 15]]), face([[x, y1, 19], [x + 8, y1, 19], [x + 8, y1, 26], [x, y1, 26]]))
  const seats: Pt[] = [[gx + 22, gy], [gx + 22, gy + 50], [gx + 22, gy - 50], [gx + 58, gy], [gx + 58, gy + 50], [gx + 58, gy - 50]]
  return {
    pad: face([[gx - 62, gy - 62, 0], [gx + 62, gy - 62, 0], [gx + 62, gy + 62, 0], [gx - 62, gy + 62, 0]]),
    wallL: face([[x0, y1, 0], [x1, y1, 0], [x1, y1, H], [x0, y1, H]]),
    wallR: face([[x1, y0, 0], [x1, y1, 0], [x1, y1, H], [x1, y0, H]]),
    roof: face([[x0, y0, H], [x1, y0, H], [x1, y1, H], [x0, y1, H]]),
    door: face([[x1, gy - 30, 0], [x1, gy - 14, 0], [x1, gy - 14, 15], [x1, gy - 30, 15]]),
    winL: winL.join(' '),
    /** Ноги людей на местах (точки сцены). */
    seats: seats.map((s) => { const p = L.P(s[0], s[1]); return [p.x, p.y] as Pt }),
    coffee: (() => { const p = L.P(gx - 6, gy - 62); return [p.x, p.y] as Pt })(),
    sign: L.Z(x1, gy - 22, H + 22),
    c: night
      ? { pad: '#2A3240', wallL: '#3A4658', glass: '#22324A', glassLit: '#5E7FA8', roof: '#4B5568', win: '#1E2836', winLit: '#FCD34D', door: '#1A2230' }
      : { pad: '#E8E1D3', wallL: '#D5DCE5', glass: '#9FB7CF', glassLit: '#CFE3F5', roof: '#8E99A8', win: '#8597AC', winLit: '#FDE68A', door: '#4B5568' },
  }
}

export interface MobileHouseOpts { floors: number; roof: string; light: boolean; water: boolean; heat: boolean; garden: boolean; night: boolean }
export type MobileHouseLayer = 'wL' | 'wR' | 'door' | 'win' | 'roofA' | 'roofB' | 'chL' | 'chR' | 'chT' | 'smoke' | 'soil' | 'dry' | 'stem'
  | 'bush' | 'bushH' | 'flA' | 'flB' | 'wTop' | 'wIn' | 'wHi' | 'crack' | 'wBand' | 'wPost' | 'wRoof'

const ellS = (cx: number, cy: number, rx: number, ry: number) =>
  'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'

/** houseArt телефона (viewBox 120, та же изометрия, что Building): труба с дымом, сад, колодец. */
export function mobileHouseArt(o: MobileHouseOpts): { d: Record<MobileHouseLayer, string>; c: Record<string, string>; haloOp: number } {
  const N = o.night
  const roof = isHex6(o.roof) ? o.roof : '#60A5FA'
  const I = (p: number, q: number, z = 0): Pt => [60 + p - q, 74 + (p + q) / 2 - z]
  const pt2 = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
  const poly = (pts: Pt[]) => 'M' + pts.map(pt2).join(' L') + ' Z'
  const IP = (list: P3[]) => poly(list.map((a) => I(a[0], a[1], a[2])))
  const wl = (q: number, pa: number, pb: number, za: number, zb: number) => IP([[pa, q, za], [pb, q, za], [pb, q, zb], [pa, q, zb]])
  const wr = (p: number, qa: number, qb: number, za: number, zb: number) => IP([[p, qa, za], [p, qb, za], [p, qb, zb], [p, qa, zb]])
  const D: Partial<Record<MobileHouseLayer, string>> = {}
  const ad = (k: MobileHouseLayer, s: string) => { D[k] = D[k] ? D[k] + ' ' + s : s }
  const P0 = 6, P1 = 28, Q0 = 6, Q1 = 24, qm = 15, fl = Math.max(1, o.floors), H = 17 + 11 * (fl - 1), rh = 11, ov = 1.6
  ad('wL', wl(Q1, P0, P1, 0, H))
  ad('wR', IP([[P1, Q0, 0], [P1, Q1, 0], [P1, Q1, H], [P1, qm, H + rh], [P1, Q0, H]]))
  ad('door', wl(Q1, P0 + 3, P0 + 7.5, 0, 11))
  const win: string[] = []
  win.push(wl(Q1, P0 + 11, P0 + 15, 4.5, 10.5)); win.push(wl(Q1, P0 + 17.5, P0 + 21, 4.5, 10.5))
  win.push(wr(P1, Q0 + 3, Q0 + 7, 4.5, 10.5)); win.push(wr(P1, Q0 + 10.5, Q0 + 14.5, 4.5, 10.5))
  for (let f = 1; f < fl; f++) {
    const z0 = 17 + 11 * (f - 1) + 2.5
    ;([[P0 + 3, P0 + 7], [P0 + 11, P0 + 15], [P0 + 17.5, P0 + 21]] as Pt[]).forEach((c) => { win.push(wl(Q1, c[0], c[1], z0, z0 + 6)) })
    ;([[Q0 + 3, Q0 + 7], [Q0 + 10.5, Q0 + 14.5]] as Pt[]).forEach((c) => { win.push(wr(P1, c[0], c[1], z0, z0 + 6)) })
  }
  win.push(wr(P1, qm - 1.6, qm + 1.6, H + 2, H + 5.5))
  D.win = win.join(' ')
  ad('roofA', IP([[P0 - ov, Q1 + ov, H - 1], [P1 + ov, Q1 + ov, H - 1], [P1 + ov, qm, H + rh], [P0 - ov, qm, H + rh]]))
  ad('roofB', IP([[P1 + ov, Q1 + ov, H - 1], [P1 + ov, qm, H + rh], [P1 + ov, Q0 - ov, H - 1], [P1 + ov, Q0 - ov, H - 2.6], [P1 + ov, qm, H + rh - 1.6], [P1 + ov, Q1 + ov, H - 2.6]]))
  // труба на переднем скате; дым — если смена открыта (тепло)
  const zr = (q: number) => H - 1 + (rh + 1) * (Q1 + ov - q) / (Q1 + ov - qm)
  const ca = P0 + 4, cbb = P0 + 8, cq0 = qm + 1.5, cq1 = qm + 4.5, ct = H + rh + 3.5
  ad('chL', IP([[ca, cq1, zr(cq1)], [cbb, cq1, zr(cq1)], [cbb, cq1, ct], [ca, cq1, ct]]))
  ad('chR', IP([[cbb, cq0, zr(cq0)], [cbb, cq1, zr(cq1)], [cbb, cq1, ct], [cbb, cq0, ct]]))
  ad('chT', IP([[ca, cq0, ct], [cbb, cq0, ct], [cbb, cq1, ct], [ca, cq1, ct]]))
  const tp = I((ca + cbb) / 2, (cq0 + cq1) / 2, ct)
  if (o.heat) D.smoke = ellS(tp[0] + 0.5, tp[1] - 3.5, 2.8, 2.5)
  // сад: цветёт без переработок, жухлый при переработках
  ad('soil', IP([[3, 31, 0], [21, 31, 0], [21, 41, 0], [3, 41, 0]]))
  ;([[6.5, 34.5], [12, 34], [17.5, 34.5], [9, 38.5], [15, 38.5]] as Pt[]).forEach((b, i) => {
    if (o.garden) {
      const c = I(b[0], b[1], 2.6)
      ad('bush', ellS(c[0], c[1], 3.3, 2.7)); ad('bushH', ellS(c[0] - 0.8, c[1] - 0.9, 1.6, 1.2))
      ad(i % 2 ? 'flB' : 'flA', ellS(c[0] + 1.3, c[1] - 1.5, 0.9, 0.9))
    } else {
      const c2 = I(b[0], b[1], 0.8)
      ad('dry', ellS(c2[0], c2[1], 2.8, 1.3))
      ad('stem', 'M' + r1(c2[0] - 1.2) + ' ' + r1(c2[1]) + ' q0.4 -3 2.4 -3.2 M' + r1(c2[0] + 0.6) + ' ' + r1(c2[1]) + ' q0.6 -2 2 -1.6')
    }
  })
  // колодец: вода — Telegram привязан, сухой — нет
  const wc = I(37, 33, 0), wx = wc[0], wy = wc[1] - 1
  ad('wTop', ellS(wx, wy, 6, 3))
  ad('wIn', ellS(wx, wy - 0.2, 4.3, 2))
  if (o.water) ad('wHi', ellS(wx - 1.2, wy - 0.8, 1.4, 0.5))
  else ad('crack', 'M' + r1(wx - 2.6) + ' ' + r1(wy - 0.3) + ' l1.6 .7 l1.4 -.8 l1.6 .6')
  ad('wBand', 'M' + r1(wx - 6) + ' ' + r1(wy) + ' a6 3 0 0 0 12 0 v2.4 a6 3 0 0 1 -12 0 Z')
  ad('wPost', 'M' + r1(wx - 5.2) + ' ' + r1(wy) + ' V' + r1(wy - 10) + ' M' + r1(wx + 5.2) + ' ' + r1(wy) + ' V' + r1(wy - 10))
  ad('wRoof', poly([[wx - 7.2, wy - 9.2], [wx, wy - 13.8], [wx + 7.2, wy - 9.2], [wx, wy - 7.6]]))
  const keys: MobileHouseLayer[] = ['wL', 'wR', 'door', 'win', 'roofA', 'roofB', 'chL', 'chR', 'chT', 'smoke', 'soil', 'dry', 'stem', 'bush', 'bushH', 'flA', 'flB', 'wTop', 'wIn', 'wHi', 'crack', 'wBand', 'wPost', 'wRoof']
  const d = {} as Record<MobileHouseLayer, string>
  keys.forEach((k) => { d[k] = D[k] || '' })
  const c: Record<string, string> = {
    wL: N ? '#C9C1B2' : '#EFE7D8', wR: N ? '#A89E8B' : '#D9CFBC',
    roofA: roof, roofB: mix(roof, '#000000', 0.3), door: mix(roof, '#1E2430', 0.58),
    win: o.light ? '#FCD34D' : (N ? '#2A3140' : '#8FA3B8'),
    chL: N ? '#A8573B' : '#C0674A', chR: N ? '#84432D' : '#9E5238', chT: '#3A2A22', smoke: N ? '#C9D1DC' : '#AEB7C3',
    soil: N ? '#4A3A2E' : '#8F6F52', dry: N ? '#7C6B48' : '#A8956A', stem: N ? '#8C7A4E' : '#7C6B48',
    bush: N ? '#3E9D63' : '#4CA86E', bushH: N ? '#6CCB8F' : '#86D3A2',
    wTop: N ? '#9C9486' : '#CFC6B6', wBand: N ? '#7A7367' : '#AEA38F',
    wIn: o.water ? (N ? '#5CC3F0' : '#38BDF8') : (N ? '#3B3027' : '#9C7B5B'), wRoof: mix(roof, '#000000', 0.2),
  }
  return { d, c, haloOp: o.light ? (N ? 0.34 : 0.22) : 0 }
}
