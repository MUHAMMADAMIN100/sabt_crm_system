/**
 * «Бизнесы» — экран мира по макету World.dc.html (04.12.2026). Модель экрана: геометрия островов,
 * мостов и парома, места зданий и людей, тексты карточек. Чистые функции, без React —
 * сцена (WorldScene), верхняя полоса, панель и мобильный список берут одни и те же данные.
 *
 * Проекция одна для всех островов (iso() макета с масштабом 0.6):
 *   (u, v, z) → X = O.x + (u − v)·0.384, Y = O.y + (u + v)·0.192 − z.
 * Сцена — 900×820, как .w-world в макете. Расчёт «через сколько улучшится» — lib/game/compute.ts.
 *
 * Что поменяли против макета (решения владельца):
 *  - ярлыков «нет людей» над зданиями нет: пустое здание тёмное, в карточке — «нет людей: N из M зданий»;
 *  - под человечком только имя, без должности; статус по «Сменам» — точка у человечка;
 *  - «Место для нового бизнеса» не рисуем: создавать бизнесы в CRM пока нельзя;
 *  - люди без задач на зданиях стоят у своего бизнеса (команда бизнеса), а не исчезают.
 */
import type { CitadelView, CityView, WarItem, WorldView } from '@/types/game'
import { buildingLook, compute, type BuildingCalc, type ComputeResult, type TownCalc, type WorkerCalc } from '@/lib/game/compute'
import { PRESENCE_META } from '@/components/game/PresenceDot'

export const SCENE_W = 900
export const SCENE_H = 820
/** Выбор «столица целиком» (а не её район). Его же получает onOpenTown — это «Главный город». */
export const CAPITAL_ID = 'capital'
/** Человечек на карте: высота 26, ширина 20 (как NSZ в макете). */
export const NPC_SIZE = 26
export const NPC_W = 20

export type Pt = [number, number]
export type Proj = (u: number, v: number, z?: number) => Pt
export type Member = WorldView['team'][number]
export type Presence = Member['presence']
type TownData = WorldView['towns'][number]

export interface Person extends WorkerCalc {
  gender: 'm' | 'f'
  presence: Presence
  statusText: string | null
  /** Только имя («Далер»). */
  short: string
}

// ───────── мелочи ─────────

const A = 0.384, BK = 0.192
export const r1 = (v: number) => Math.round(v * 10) / 10
export const pts = (list: Pt[]) => list.map(p => r1(p[0]) + ',' + r1(p[1])).join(' ')
export const line = (list: Pt[]) => 'M ' + list.map(p => r1(p[0]) + ' ' + r1(p[1])).join(' L ')
const down = (list: Pt[], dy: number): Pt[] => list.map(p => [p[0], p[1] + dy] as Pt)
export const mkP = (O: Pt): Proj => (u, v, z = 0) => [O[0] + (u - v) * A, O[1] + (u + v) * BK - z]
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Восьмиугольник со срезанными углами (верх острова, плато района). */
export function oct(P: Proj, u0: number, v0: number, u1: number, v1: number, c: number, z = 0): Pt[] {
  return ([[u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c]] as Pt[])
    .map(q => P(q[0], q[1], z))
}

/** Обрывы под передними краями (левый и правый). */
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

export interface HitBox { x: number; y: number; w: number; h: number; clip: string }
/** Кнопка по форме многоугольника: габариты и clip-path в процентах (bounds() макета). */
export function hitBox(poly: Pt[], extra = 0): HitBox {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(...xs) - x || 1, h = Math.max(...ys) - y + extra || 1
  return { x: r1(x), y: r1(y), w: r1(w), h: r1(h), clip: poly.map(p => `${r1((p[0] - x) / w * 100)}% ${r1((p[1] - y) / h * 100)}%`).join(', ') }
}

/** '#2DD4BF' → 'rgba(45,212,191,a)'; не цвет — нейтральный серый. */
export function rgba(hex: string, a: number): string {
  let s = String(hex || '').trim()
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s)
  if (m3) s = '#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3]
  if (!/^#[0-9a-f]{6}$/i.test(s)) return `rgba(148,163,184,${a})`
  const n = parseInt(s.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m = Math.abs(n) % 10, h = Math.abs(n) % 100
  if (m === 1 && h !== 11) return one
  if (m >= 2 && m <= 4 && (h < 12 || h > 14)) return few
  return many
}

export const firstName = (n: string) => String(n || '').trim().split(/\s+/)[0] || n
/** «12 300» — тысячи через пробел. */
export const fmtN = (v: number) => String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

/** id здания для onPick: «townId:buildingId» (id зданий уникальны только внутри бизнеса). */
export const buildingKey = (townId: string, buildingId: string) => townId + ':' + buildingId
export function parseBuildingKey(key: string): { townId: string; buildingId: string } {
  const i = key.indexOf(':')
  return i < 0 ? { townId: key, buildingId: '' } : { townId: key.slice(0, i), buildingId: key.slice(i + 1) }
}

export const KIND_TEXT: Record<TownData['kind'], string> = { agency: 'агентство', marketplace: 'маркетплейс', startup: 'стартап' }

// ───────── раскладка островов ─────────

export interface Isle {
  /** CAPITAL_ID у столицы, id бизнеса у острова. */
  key: string
  capital: boolean
  /** Место острова 0 (слева сверху, Namo), 1 (слева снизу, Sabt), 2 (справа снизу, Samad); у столицы −1. */
  spot: number
  townIds: string[]
  O: Pt
  U: number
  V: number
  c: number
  cliff: number
  bsize: number
  slots: Record<string, Pt[]>
  P: Proj
}

// места зданий (u, v) — змейкой, как дороги в seed() макета
const CAP_SLOTS: Pt[][] = [
  [[45, 405], [130, 405], [215, 405], [215, 490], [130, 490], [45, 490], [45, 575], [130, 575], [215, 575]],
  [[450, 45], [450, 130], [450, 215], [545, 215], [545, 130], [545, 45]],
]
const SL6: Pt[] = [[50, 50], [150, 50], [250, 50], [250, 150], [150, 150], [50, 150]]
/** Четыре здания на острове 300×200 — квадратом посередине, без пустого края. */
const SL4W: Pt[] = [[100, 50], [200, 50], [200, 150], [100, 150]]
const SL4: Pt[] = [[50, 50], [150, 50], [150, 150], [50, 150]]

/** Острова макета: Namo, Sabt, Samad. Больше трёх — на карте не помещаются (в CRM их нет). */
function islandDef(spot: number, n: number): Omit<Isle, 'key' | 'capital' | 'spot' | 'townIds' | 'slots' | 'P'> & { slots: Pt[] } {
  if (spot === 0) return { O: [150, 165], U: 300, V: 200, c: 30, cliff: 12, bsize: 46, slots: n <= 4 ? SL4W : SL6 }
  if (spot === 1) return { O: [215, 575], U: 300, V: 200, c: 30, cliff: 12, bsize: 46, slots: n <= 4 ? SL4W : SL6 }
  // Samad: 200×200, а если зданий больше четырёх — 300×200 чуть выше (карточка внизу и подпись моста не задеты)
  return n <= 4
    ? { O: [690, 590], U: 200, V: 200, c: 30, cliff: 12, bsize: 44, slots: SL4 }
    : { O: [672, 575], U: 300, V: 200, c: 30, cliff: 12, bsize: 44, slots: SL6 }
}
export const ISLAND_SPOTS = 3

export function layoutIsles(towns: TownData[]): { isles: Isle[]; capital: Isle | null; capitalBrand: string | null } {
  const agency = towns.filter(t => t.kind === 'agency')
  const capitalBrand = agency[0]?.brand || agency[0]?.name || null
  const capTowns = agency[0] ? agency.filter(t => (t.brand || t.name) === capitalBrand).slice(0, 2) : []
  const isles: Isle[] = []
  let capital: Isle | null = null
  if (capTowns.length) {
    const slots: Record<string, Pt[]> = {}
    capTowns.forEach((t, i) => { slots[t.id] = CAP_SLOTS[i] })
    capital = {
      key: CAPITAL_ID, capital: true, spot: -1, townIds: capTowns.map(t => t.id),
      O: [450, 268], U: 640, V: 640, c: 50, cliff: 16, bsize: 52, slots, P: mkP([450, 268]),
    }
    isles.push(capital)
  }
  towns.filter(t => !capTowns.includes(t)).slice(0, ISLAND_SPOTS).forEach((t, spot) => {
    const d = islandDef(spot, t.buildings.length)
    isles.push({ key: t.id, capital: false, spot, townIds: [t.id], O: d.O, U: d.U, V: d.V, c: d.c, cliff: d.cliff, bsize: d.bsize, slots: { [t.id]: d.slots }, P: mkP(d.O) })
  })
  return { isles, capital, capitalBrand }
}

// ───────── сцена ─────────

export interface BuildingSprite {
  t: 'b'
  key: string
  townId: string
  /** Что выбрать при нажатии: район столицы или остров. */
  selectId: string
  x: BuildingCalc
  left: number
  top: number
  size: number
  depth: number
  smoke: boolean
  /** Бизнес строится с нуля (не агентство): результата нет — только участок. */
  empty: boolean
  /** Уровень рисунка (buildingLook). */
  level: number
  aria: string
}
export interface NpcSprite {
  t: 'p'
  id: string
  person: Person
  left: number
  top: number
  depth: number
  op: number
  act: boolean
  delay: string
  aria: string
}
export interface CastleSprite { t: 'c'; depth: number }
export type Sprite = BuildingSprite | NpcSprite | CastleSprite

export interface DistrictZone {
  townId: string
  color: string
  top: string
  wallL: string
  wallR: string
  ring: string
  hit: HitBox
  aria: string
}

export interface IsleView {
  isle: Isle
  key: string
  name: string
  /** Цвет кольца выбора: у столицы золото, у острова — цвет бизнеса. */
  color: string
  top: string
  wallL: string
  wallR: string
  shore: string
  fill: string
  top0: string
  glow: { cx: number; cy: number; rx: number; ry: number; op: number }
  zones: DistrictZone[]
  plaza: string | null
  roads: string
  roadW: number
  trees: { sh: string; tr: string; lo: string; hi: string } | null
  lamps: { posts: string; bulbs: string; halos: { x: number; y: number; r: number }[] } | null
  ring: string
  hit: HitBox
  aria: string
  sprites: Sprite[]
}

export interface CastlePart { pl: string; pr: string; pt: string; solid: boolean; marks: string | null; found: boolean }
export interface CastleView {
  parts: CastlePart[]
  /** Леса и кран — пока Цитадель не достроена. */
  scaffold: string | null
  mast: string | null
  jib: string | null
  pole: string
  flag: string
  mastTop: Pt
}

export interface NameLabel { id: string; x: number; y: number; text: string; op: number; free: string | null; fy: number }
export interface TimerChip { key: string; x: number; y: number; text: string; title: string }
export interface WalkerView { id: string; person: Person; points: Pt[]; dur: number; delay: number; boat: boolean; op: number }
export interface BridgeView { key: string; d: string; shadow: string; rails: string; piers: string; op: number }
export interface CaptionView { key: string; x: number; y: number; w: number; head: string; rows: { id: string; name: string; text: string; note: string | null }[] }
export interface FerryView { route: string; docks: string; op: number }

export interface PathView {
  pips: { key: string; bg: string; border: string; glow: string; lineW: number; line: string }[]
  steps: { name: string; done: boolean; now: boolean }[]
  now: string
  /** «3 из 6». */
  step: string
  aria: string
}

export interface CapitalSignData {
  id: string
  x: number; y: number; w: number
  name: string
  color: string
  sub: string
  aria: string
  cit: { title: string; level: number; buildText: string; buildPct: number; buildAria: string; etaText: string } | null
}
export interface DistrictSignData {
  id: string
  x: number; y: number; w: number
  name: string
  color: string
  level: number
  late: number
  next: string | null
  aria: string
}
export interface IslandSignData {
  id: string
  x: number; y: number; w: number
  name: string
  color: string
  kindText: string
  stage: string
  sub: string
  path: PathView | null
  idle: number
  total: number
  late: number
  aria: string
}

export interface SceneLayout {
  isles: IsleView[]
  castle: CastleView | null
  bridges: BridgeView[]
  ferry: FerryView | null
  walkers: WalkerView[]
  labels: NameLabel[]
  timers: TimerChip[]
  captions: CaptionView[]
  sea: { wave1: string; wave2: string }
  leader: { d: string; dot: string } | null
  signs: { capital: CapitalSignData | null; districts: DistrictSignData[]; islands: IslandSignData[] }
}

export interface WorldModel {
  calc: ComputeResult
  towns: TownCalc[]
  byTown: Map<string, TownCalc>
  people: Person[]
  byPerson: Map<string, Person>
  /** Команда бизнеса: портфель сервера → town.team → люди с задачами. */
  teamIds: Map<string, string[]>
  capital: Isle | null
  capitalBrand: string | null
  /** id бизнеса → остров, где он нарисован. */
  isleOf: Map<string, Isle>
  /** «СММ» у района, «Namo» у острова. */
  label: (townId: string) => string
  citadel: CitadelView | null
  /** Стройка следующего уровня — по самому медленному ресурсу. */
  buildPct: number
  city: CityView | null
  war: WarItem[]
  startupPath: string[]
  scene: SceneLayout
}

/** Путь стартапа (Идея → … → Рост). «Запуск» у маркетплейса — это «Пилоты», как в макете. */
export function pathOf(t: TownData, startupPath: string[]): PathView | null {
  if (t.kind === 'agency' || !startupPath.length) return null
  const nowName = t.stage === 'Запуск' ? 'Пилоты' : t.stage
  const nowI = Math.max(0, startupPath.indexOf(nowName))
  const list = startupPath.map((name, k) => ({ name, done: k < nowI, now: k === nowI }))
  return {
    pips: list.map((p, k) => ({
      key: p.name,
      bg: p.done ? t.color : p.now ? 'var(--panel)' : 'transparent',
      border: p.done || p.now ? t.color : 'var(--edge)',
      glow: p.now ? `0 0 0 3px ${rgba(t.color, 0.3)}, 0 0 10px ${rgba(t.color, 0.6)}` : 'none',
      lineW: k < list.length - 1 ? 9 : 0,
      line: p.done ? t.color : 'var(--edge)',
    })),
    steps: list,
    now: list[nowI].name,
    step: `${nowI + 1} из ${list.length}`,
    aria: 'Путь: ' + list.map(p => p.name + (p.done ? ' — пройдено' : p.now ? ' — сейчас' : '')).join(', '),
  }
}

/** Цитадель на площади столицы (castle макета): что построено — камень, что впереди — пунктир. */
function castleOf(Pc: Proj, level: number, buildPct: number): CastleView {
  const WH = 34, CZ = 10, TW = 60, KH = 80
  const lv = clamp(Math.trunc(Number(level)) || 1, 1, 5)
  const bp = clamp(Number(buildPct) || 0, 0, 100) / 100
  const parts: CastlePart[] = []
  const add = (b: ReturnType<typeof box>, solid: boolean, marks: string | null = null, found = false) =>
    parts.push({ pl: b.left, pr: b.right, pt: b.top, solid, marks, found })
  // фундамент (ур. 2); на ур. 1 — растёт
  let fm = ''
  ;[0.33, 0.66].forEach(f => { fm += line([Pc(248, 392, CZ * f), Pc(392, 392, CZ * f), Pc(392, 248, CZ * f)]) + ' ' })
  if (lv >= 2) add(box(Pc, 248, 248, 392, 392, 0, CZ), true, fm, true)
  else {
    add(box(Pc, 248, 248, 392, 392, 0, Math.max(2, Math.round(CZ * bp))), true, null, true)
    add(box(Pc, 248, 248, 392, 392, 0, CZ), false)
  }
  // стены — ур. 3, башни — ур. 4, донжон — ур. 5. Строится следующий уровень: камень до bp, дальше пунктир.
  const piece = (u0: number, v0: number, u1: number, v1: number, H: number, need: number) => {
    if (lv >= need) add(box(Pc, u0, v0, u1, v1, CZ, H), true)
    else if (lv === need - 1) {
      add(box(Pc, u0, v0, u1, v1, CZ, Math.max(5, Math.round(H * bp))), true)
      add(box(Pc, u0, v0, u1, v1, CZ, H), false)
    } else add(box(Pc, u0, v0, u1, v1, CZ, H), false)
  }
  piece(244, 244, 272, 272, TW, 4)
  piece(252, 272, 266, 368, WH, 3)
  piece(272, 252, 368, 266, WH, 3)
  piece(244, 368, 272, 396, TW, 4)
  piece(368, 244, 396, 272, TW, 4)
  piece(298, 298, 342, 342, KH, 5)
  piece(374, 272, 388, 368, WH, 3)
  piece(272, 374, 368, 388, WH, 3)
  piece(368, 368, 396, 396, TW, 4)
  // леса у передних стен, кран и флаг клана
  let scaffold = ''
  ;[282, 306, 330, 354].forEach(u => { scaffold += line([Pc(u, 395, CZ), Pc(u, 395, CZ + WH + 4)]) + ' ' + line([Pc(395, u, CZ), Pc(395, u, CZ + WH + 4)]) + ' ' })
  ;[CZ + WH * 0.5, CZ + WH + 2].forEach(z => { scaffold += line([Pc(276, 395, z), Pc(366, 395, z)]) + ' ' + line([Pc(395, 276, z), Pc(395, 366, z)]) + ' ' })
  const mb = Pc(306, 290, CZ), mt = Pc(306, 290, CZ + 92)
  const mast = line([mb, mt]) + ` M ${r1(mt[0] - 3)} ${r1(mt[1] + 10)} L ${r1(mt[0] + 3)} ${r1(mt[1] + 22)}` +
    ` M ${r1(mt[0] + 3)} ${r1(mt[1] + 10)} L ${r1(mt[0] - 3)} ${r1(mt[1] + 22)}`
  const jib = `M ${r1(mt[0])} ${r1(mt[1])} L ${r1(mt[0] + 46)} ${r1(mt[1] - 4)} L ${r1(mt[0] + 5)} ${r1(mt[1] - 8)} Z` +
    ` M ${r1(mt[0] + 16)} ${r1(mt[1] - 5.4)} L ${r1(mt[0] + 18)} ${r1(mt[1] - 1.6)}` +
    ` M ${r1(mt[0] + 30)} ${r1(mt[1] - 5)} L ${r1(mt[0] + 31)} ${r1(mt[1] - 2.7)}`
  const fb = Pc(250, 390, CZ), ft0: Pt = [fb[0], fb[1] - 56]
  const flag = `M ${r1(ft0[0] + 0.8)} ${r1(ft0[1] + 1)} L ${r1(ft0[0] + 21)} ${r1(ft0[1] + 1)} L ${r1(ft0[0] + 16)} ${r1(ft0[1] + 6.5)}` +
    ` L ${r1(ft0[0] + 21)} ${r1(ft0[1] + 12)} L ${r1(ft0[0] + 0.8)} ${r1(ft0[1] + 12)} Z`
  const building = lv < 5
  return {
    parts, scaffold: building ? scaffold : null, mast: building ? mast : null, jib: building ? jib : null,
    pole: line([fb, ft0]), flag, mastTop: mt,
  }
}

/** Настил моста: сваи, тень, доски, перила (bridgeOf макета). */
function bridgeShape(a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L
  const off = (p: Pt, k: number): Pt => [p[0] + nx * k, p[1] + ny * k]
  let piers = ''
  ;[0.3, 0.5, 0.7].forEach(t => {
    const p: Pt = [a[0] + dx * t, a[1] + dy * t]
    piers += `M ${r1(p[0] - 4)} ${r1(p[1] + 3)} L ${r1(p[0] - 4)} ${r1(p[1] + 12)} M ${r1(p[0] + 4)} ${r1(p[1] + 3)} L ${r1(p[0] + 4)} ${r1(p[1] + 12)} `
  })
  return { d: line([a, b]), shadow: line([[a[0], a[1] + 7], [b[0], b[1] + 7]]), rails: line([off(a, 6), off(b, 6)]) + ' ' + line([off(a, -6), off(b, -6)]), piers }
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
/** Сдвинуть a к b на k пикселей. */
const inward = (a: Pt, b: Pt, k: number): Pt => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return lerp(a, b, Math.min(0.45, k / L))
}
const cubic = (p0: Pt, c1: Pt, c2: Pt, p1: Pt, t: number): Pt => {
  const m = 1 - t
  return [
    m * m * m * p0[0] + 3 * m * m * t * c1[0] + 3 * m * t * t * c2[0] + t * t * t * p1[0],
    m * m * m * p0[1] + 3 * m * m * t * c1[1] + 3 * m * t * t * c2[1] + t * t * t * p1[1],
  ]
}

/** Карточки по краям карты — места из макета. */
const CAP_SIGN = { x: 330, y: 58, w: 260 }
const DISTRICT_SIGNS = [{ x: 20, y: 432, w: 156 }, { x: 692, y: 300, w: 198 }]
const ISLAND_SIGNS = [{ x: 16, y: 12, w: 300 }, { x: 48, y: 696, w: 272 }, { x: 590, y: 696, w: 290 }]
const CAPTION_SPOTS = [{ x: 16, y: 276, w: 176 }, { x: 410, y: 548, w: 198 }, { x: 726, y: 400, w: 160 }]

/** Людей одного места не больше стольких (дальше — тесно). */
const STAND_MAX = 8
const PIER_MAX = 3

export function buildWorld(data: WorldView, city: CityView | null, now?: Date): WorldModel {
  const calc = compute(data.team ?? [], data.towns ?? [], { now })
  const towns = calc.towns
  const byTown = new Map(towns.map(T => [T.t.id, T]))
  const mem = new Map((data.team ?? []).map(m => [m.id, m]))
  const people: Person[] = calc.workers.map(w => {
    const m = mem.get(w.id)
    return { ...w, gender: m?.gender === 'f' ? 'f' : 'm', presence: m?.presence ?? 'away', statusText: m?.statusText ?? null, short: firstName(w.name) }
  })
  const byPerson = new Map(people.map(p => [p.id, p]))
  const port = new Map((data.portfolio ?? []).map(p => [p.townId, p]))
  const teamIds = new Map<string, string[]>()
  towns.forEach(T => {
    let ids = port.get(T.t.id)?.team?.map(x => x.userId) ?? []
    if (!ids.length) ids = T.t.team ?? []
    if (!ids.length) ids = Array.from(new Set((T.t.jobs ?? []).map(j => j.npc)))
    teamIds.set(T.t.id, Array.from(new Set(ids)).filter(id => byPerson.has(id)))
  })
  const { isles, capital, capitalBrand } = layoutIsles(data.towns ?? [])
  const isleOf = new Map<string, Isle>()
  isles.forEach(I => I.townIds.forEach(id => isleOf.set(id, I)))
  const capIds = capital?.townIds ?? []
  const label = (id: string) => {
    const T = byTown.get(id)
    if (!T) return id
    if (capIds.includes(id)) {
      const pre = T.t.brand ? T.t.brand + ' · ' : ''
      return pre && T.t.name.startsWith(pre) ? T.t.name.slice(pre.length) : T.t.name
    }
    return T.t.brand || T.t.name
  }
  const worksIn = (p: Person, tid: string) => p.towns.some(z => z.id === tid) || (teamIds.get(tid) ?? []).includes(p.id)
  const away = (p: Person) => p.presence === 'away' || p.presence === 'off'
  const word = (p: Person) => (PRESENCE_META[p.presence] ?? PRESENCE_META.away).word

  const citadel = city?.citadel ?? null
  const reqPct = (citadel?.req ?? []).map(q => Number(q.pct) || 0)
  const buildPct = reqPct.length ? Math.min(100, Math.round(Math.min(...reqPct))) : 100

  // ── места зданий ──
  const pos = new Map<string, { u: number; v: number; X: number; Y: number; I: Isle; size: number }>()
  isles.forEach(I => I.townIds.forEach(tid => {
    const T = byTown.get(tid)
    if (!T) return
    const slots = I.slots[tid] ?? []
    T.buildings.forEach((x, bi) => {
      const s = slots[bi]
      if (!s) return
      const p = I.P(s[0], s[1])
      pos.set(buildingKey(tid, x.b.id), { u: s[0], v: s[1], X: p[0], Y: p[1], I, size: I.bsize })
    })
  }))

  // ── кто где: идущие по мостам → у здания своей задачи → у своего бизнеса → на пристани ──
  const placed = new Set<string>()
  const Pc = capital?.P ?? null
  type LinkDef = { spot: number; ferry: boolean; a: Pt; b: (I: Isle) => Pt; dur: number; delay: number }
  const LINKS: LinkDef[] = Pc ? [
    { spot: 0, ferry: false, a: Pc(4, 448), b: I => I.P(I.U - 30, I.V - 15), dur: 17, delay: -2 },
    { spot: 1, ferry: false, a: Pc(420, 636), b: I => I.P(I.U - 70, 4), dur: 19, delay: -4 },
    { spot: 2, ferry: true, a: Pc(640, 215), b: I => I.P(4, I.V / 2), dur: 26, delay: -8 },
  ] : []
  const walkers: WalkerView[] = []
  const bridges: BridgeView[] = []
  const captions: CaptionView[] = []
  let ferry: FerryView | null = null
  const partsOf = (p: Person, extra: string[]) => {
    const parts = p.towns.map(z => `${label(z.id)} ${z.text}`)
    extra.forEach(tid => { if (!p.towns.some(z => z.id === tid)) parts.push(label(tid)) })
    return parts.join(', ')
  }
  const noteOf = (p: Person) => p.presence === 'vacation' ? (p.statusText || 'в отпуске') : p.presence === 'off' ? 'выходной' : null
  LINKS.forEach(L => {
    const I = isles.find(x => !x.capital && x.spot === L.spot)
    if (!I) return
    const tid = I.townIds[0]
    const list = people.filter(p => worksIn(p, tid) && capIds.some(c => worksIn(p, c)))
    const b = L.b(I)
    const op = list.length ? 1 : 0.35
    if (!L.ferry) {
      bridges.push({ key: 'br-' + tid, ...bridgeShape(L.a, b), op })
    } else {
      const fa = L.a, fz = b
      const fc1: Pt = [fa[0] + 86, fa[1] + 40], fc2: Pt = [fz[0] + 52, fz[1] - 46]
      const dock = (p: Pt) => `M ${r1(p[0] - 7)} ${r1(p[1])} L ${r1(p[0])} ${r1(p[1] - 3.5)} L ${r1(p[0] + 7)} ${r1(p[1])} L ${r1(p[0])} ${r1(p[1] + 3.5)} Z `
      ferry = {
        route: `M ${r1(fa[0])} ${r1(fa[1])} C ${r1(fc1[0])} ${r1(fc1[1])}, ${r1(fc2[0])} ${r1(fc2[1])}, ${r1(fz[0])} ${r1(fz[1])}`,
        docks: dock([fa[0] + 4, fa[1] + 6]) + dock([fz[0] + 2, fz[1] - 6]),
        op,
      }
    }
    if (list.length) {
      const sp = CAPTION_SPOTS[L.spot]
      captions.push({
        key: 'cap-' + tid, x: sp.x, y: sp.y, w: sp.w, head: (L.ferry ? 'Паром в ' : 'Мост в ') + label(tid),
        rows: list.slice(0, 4).map(p => ({ id: p.id, name: p.short, text: partsOf(p, [tid]), note: noteOf(p) })),
      })
    }
    const wk = list.find(p => p.presence !== 'vacation' && !placed.has(p.id))
    if (!wk) return
    placed.add(wk.id)
    let path: Pt[]
    if (!L.ferry) {
      // путь начинается посреди моста: при «меньше движения» человек стоит на мосту и не закрывает подписи
      const a = inward(L.a, b, 5), z = inward(b, L.a, 5), mid = lerp(a, z, 0.5)
      path = [mid, z, a, mid]
    } else {
      const fa = L.a, fz = b
      const bA: Pt = [fa[0] + 8, fa[1] + 10], bZ: Pt = [fz[0] + 4, fz[1] - 10]
      const fc1: Pt = [fa[0] + 86, fa[1] + 40], fc2: Pt = [fz[0] + 52, fz[1] - 46]
      const at = (t: number) => cubic(bA, fc1, fc2, bZ, t)
      const N = 8
      path = []
      for (let i = 0; i <= N; i++) path.push(at(0.5 + 0.5 * i / N))
      for (let i = N - 1; i >= 0; i--) path.push(at(i / N))
      for (let i = 1; i <= N; i++) path.push(at(0.5 * i / N))
    }
    walkers.push({ id: wk.id, person: wk, points: path, dur: L.dur, delay: L.delay, boat: L.ferry, op: away(wk) ? 0.55 : 1 })
  })
  // улица столицы: человек сразу в двух районах
  if (Pc && capIds.length > 1) {
    const wk = people.find(p => !placed.has(p.id) && p.presence !== 'vacation' && worksIn(p, capIds[0]) && worksIn(p, capIds[1]))
    if (wk) {
      placed.add(wk.id)
      const rA = Pc(130, 532), rB = Pc(490, 532), rC = Pc(490, 232)
      walkers.push({ id: wk.id, person: wk, points: [rC, rB, rA, rB, rC], dur: 30, delay: -11, boat: false, op: away(wk) ? 0.55 : 1 })
    }
  }
  // пристань столицы — здесь ждут свободные (мостик без перил)
  if (Pc) bridges.push({ key: 'pier', ...bridgeShape(Pc(632, 480), Pc(706, 480)), rails: 'M0 0', op: 1 })

  // ── здания, люди и подписи по островам ──
  const spritesBy = new Map<string, Sprite[]>(isles.map(I => [I.key, [] as Sprite[]]))
  const labels: NameLabel[] = []
  const timers: TimerChip[] = []
  const smokeAt = new Set<string>()
  people.forEach(p => { const j0 = p.jobs[0]; if (j0 && p.presence === 'working') smokeAt.add(buildingKey(j0.townId, j0.job.b)) })

  isles.forEach(I => I.townIds.forEach(tid => {
    const T = byTown.get(tid)
    if (!T) return
    T.buildings.forEach(x => {
      const k = buildingKey(tid, x.b.id)
      const ps = pos.get(k)
      if (!ps) return
      const size = ps.size
      const look = buildingLook(x.b, T.t.kind !== 'agency')
      spritesBy.get(I.key)!.push({
        t: 'b', key: k, townId: tid, selectId: tid, x, size, depth: ps.u + ps.v,
        left: r1(ps.X - size / 2), top: r1(ps.Y - size * 0.8), smoke: !look.empty && smokeAt.has(k),
        empty: look.empty, level: look.level,
        aria: `${label(tid)} — ${x.b.name}: ${look.empty ? 'пустой участок' : x.etaText}${x.lateN ? ', просрочено ' + x.lateN : ''}`,
      })
      if (!I.capital && T.next && T.next.id === x.b.id) {
        timers.push({ key: k, x: r1(ps.X), y: r1(ps.Y - size * 0.8 - 24), text: T.next.text, title: `${x.b.name} улучшится через ${T.next.text}, ${T.next.day}` })
      }
    })
  }))

  let delayN = 0
  const addNpc = (I: Isle, p: Person, u: number, v: number, aria: string, act: boolean, free: string | null = null) => {
    const f = I.P(u, v)
    const op = away(p) ? 0.55 : 1
    placed.add(p.id)
    spritesBy.get(I.key)!.push({
      t: 'p', id: p.id, person: p, depth: u + v, left: r1(f[0] - NPC_W / 2), top: r1(f[1] - NPC_SIZE), op, act,
      delay: (delayN++ * 0.37).toFixed(2) + 's', aria,
    })
    labels.push({ id: p.id, x: r1(f[0]), y: r1(f[1] + 2), text: p.short, op: away(p) ? 0.8 : 1, free, fy: r1(f[1] - NPC_SIZE - 21) })
  }
  // у здания своей текущей задачи (кроме идущих и тех, кто в отпуске)
  const standCount = new Map<string, number>()
  people.forEach(p => {
    if (placed.has(p.id) || p.presence === 'vacation') return
    const j0 = p.jobs[0]
    if (!j0) return
    const k = buildingKey(j0.townId, j0.job.b)
    const ps = pos.get(k)
    if (!ps) return
    const n = standCount.get(k) ?? 0
    standCount.set(k, n + 1)
    addNpc(ps.I, p, ps.u + 6 + n * 22, ps.v + 42,
      `${p.name} — ${word(p)}: ${j0.job.title}, готово через ${j0.finishText} (${j0.finishDay})`,
      p.presence === 'working')
  })
  // у своего бизнеса: команда без задач на зданиях (у столицы — на улице у района, у острова — на площади)
  const atTown = new Map<string, Person[]>()
  people.forEach(p => {
    if (placed.has(p.id) || p.presence === 'vacation') return
    const tids = [p.jobs[0]?.townId, ...towns.map(T => T.t.id).filter(id => (teamIds.get(id) ?? []).includes(p.id))]
      .filter((id): id is string => !!id && isleOf.has(id))
    const tid = tids.find(id => (atTown.get(id)?.length ?? 0) < STAND_MAX)
    if (!tid) return
    atTown.set(tid, [...(atTown.get(tid) ?? []), p])
    placed.add(p.id)
  })
  atTown.forEach((list, tid) => {
    const I = isleOf.get(tid)
    if (!I) return
    list.forEach((p, i) => {
      let u: number, v: number
      if (I.capital) {
        // первый район — на главной улице правее него, второй — на улице вдоль площади
        if (I.townIds.indexOf(tid) === 0) { u = 270 + i * 22; v = 540 } else { u = 496; v = 300 + i * 22 }
      } else {
        // остров — по центру, рядами по четыре
        const row = Math.floor(i / 4), col = i % 4, inRow = Math.min(4, list.length - row * 4)
        u = I.U / 2 - (inRow - 1) * 11 + col * 22
        v = I.V / 2 + 4 + row * 24
      }
      addNpc(I, p, u, v, `${p.name} — ${word(p)}: команда ${label(tid)}, задач на зданиях нет`, false)
    })
  })
  // свободные — на пристани столицы, очередью; над первым один ярлык на всех
  if (capital) {
    const pier = people.filter(p => !placed.has(p.id) && p.presence !== 'vacation' && p.free).slice(0, PIER_MAX)
    pier.forEach((p, k) => {
      const fw = p.gender === 'f' ? 'свободна' : 'свободен'
      const tag = k > 0 ? null : pier.length > 1 ? `свободны ${pier.length}` : fw
      addNpc(capital, p, 702 - k * 30, 480, `${p.name} — ${word(p)}, ${fw}: отправьте туда, где нет людей`, false, tag)
      // на пристани — поверх всего острова; ближний к краю (k = 0) — впереди
      const last = spritesBy.get(CAPITAL_ID)!
      last[last.length - 1].depth = 9999 + pier.length - k
    })
  }

  // подписи с именами не наезжают друг на друга: нижнюю чуть ниже
  const lw = (n: NameLabel) => 12 + n.text.length * 7.4
  labels.sort((a, b) => a.y - b.y)
  labels.forEach((n, k) => {
    for (let q = 0; q < k; q++) {
      const m = labels[q]
      if (Math.abs(n.x - m.x) < (lw(n) + lw(m)) / 2 && n.y < m.y + 19 && n.y > m.y - 19) n.y = r1(m.y + 19)
    }
  })

  // ── острова ──
  const castle = capital ? castleOf(capital.P, citadel?.level ?? 1, buildPct) : null
  const views: IsleView[] = isles.map(I => {
    const P = I.P
    const Ts = I.townIds.map(id => byTown.get(id)).filter((x): x is TownCalc => !!x)
    const T0 = Ts[0]
    const startup = !I.capital && T0?.t.kind === 'startup'
    const top = oct(P, 0, 0, I.U, I.V, I.c, 0)
    const cl = cliffs(P, 0, 0, I.U, I.V, I.c, 0, I.cliff)
    // дороги: Г-образно между местами зданий по дорогам бизнеса
    let roads = ''
    Ts.forEach(T => (T.t.roads ?? []).forEach(rd => {
      const a = pos.get(buildingKey(T.t.id, rd[0])), b = pos.get(buildingKey(T.t.id, rd[1]))
      if (!a || !b) return
      const z = I.capital ? 4 : 0
      roads += line([P(a.u, a.v, z), P(b.u, a.v, z), P(b.u, b.v, z)]) + ' '
    }))
    const zones: DistrictZone[] = []
    let plaza: string | null = null
    let trees: IsleView['trees'] = null
    let lamps: IsleView['lamps'] = null
    if (I.capital) {
      // главная улица, выходы к мостам, пристани и парому
      roads += line([P(130, 532), P(490, 532), P(490, 215)]) + ' ' + line([P(420, 532), P(420, 636)]) + ' ' +
        line([P(490, 480), P(636, 480)]) + ' ' + line([P(545, 215), P(636, 215)]) + ' ' + line([P(45, 448), P(4, 448)]) + ' '
      const ZONES: [number, number, number, number][] = [[12, 372, 248, 608], [417, 12, 578, 248]]
      I.townIds.forEach((tid, i) => {
        const T = byTown.get(tid)
        if (!T) return
        const [u0, v0, u1, v1] = ZONES[i]
        const dtop = oct(P, u0, v0, u1, v1, 18, 4), dcl = cliffs(P, u0, v0, u1, v1, 18, 4, 4)
        zones.push({
          townId: tid, color: T.t.color, top: pts(dtop), wallL: dcl.l, wallR: dcl.r, ring: pts(dtop), hit: hitBox(dtop, 4),
          aria: `Район ${label(tid)}: уровень ${T.level}, план ${T.planPct}%${T.late ? ', просрочено ' + T.late : ''}. Выбрать, двойной щелчок — войти`,
        })
      })
      plaza = pts(oct(P, 226, 226, 414, 414, 10, 0))
      const tr = { sh: '', tr: '', lo: '', hi: '' }
      ;([[60, 70], [150, 36], [36, 160], [128, 124], [205, 92], [86, 232], [178, 186], [600, 300], [612, 96], [560, 610], [606, 560]] as Pt[]).forEach(q => {
        const [X, Y] = P(q[0], q[1])
        tr.sh += `M ${r1(X - 8)} ${r1(Y)} a8 3 0 1 0 16 0 a8 3 0 1 0 -16 0 `
        tr.tr += `M ${r1(X)} ${r1(Y)} L ${r1(X)} ${r1(Y - 6)} `
        tr.lo += `M ${r1(X - 7)} ${r1(Y - 11)} a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0 `
        tr.hi += `M ${r1(X - 6)} ${r1(Y - 13)} a4.5 4.5 0 1 0 9 0 a4.5 4.5 0 1 0 -9 0 `
      })
      trees = tr
      let posts = '', bulbs = ''
      const halos: { x: number; y: number; r: number }[] = []
      ;([[250, 516], [506, 548], [506, 330]] as Pt[]).forEach(q => {
        const b0 = P(q[0], q[1]), t0: Pt = [b0[0], b0[1] - 18]
        posts += line([b0, t0]) + ' '
        bulbs += `M ${r1(t0[0] - 2.2)} ${r1(t0[1])} a2.2 2.2 0 1 0 4.4 0 a2.2 2.2 0 1 0 -4.4 0 `
        halos.push({ x: r1(t0[0]), y: r1(t0[1]), r: 11 })
      })
      lamps = { posts, bulbs, halos }
    }
    const ctr = P(I.U / 2, I.V / 2)
    const wPx = (I.U + I.V) * A
    const name = I.capital ? (capitalBrand ?? 'Столица') : (T0?.t.brand || T0?.t.name || I.key)
    let late = 0
    Ts.forEach(T => { late += T.late })
    const sprites = spritesBy.get(I.key) ?? []
    if (I.capital) sprites.push({ t: 'c', depth: 640 })
    // дальнее раньше; при равной глубине — в порядке добавления (sort устойчивый)
    sprites.sort((a, b) => a.depth - b.depth)
    return {
      isle: I, key: I.key, name,
      color: I.capital ? '#FBBF24' : (T0?.t.color ?? '#94A3B8'),
      top: pts(top), wallL: cl.l, wallR: cl.r,
      shore: pts(down(oct(P, -26, -26, I.U + 26, I.V + 26, I.c + 16, 0), 5)),
      fill: startup ? 'url(#gw-gnd-dim)' : 'url(#gw-gnd)',
      top0: line([P(0, I.V - I.c), P(0, I.c), P(I.c, 0), P(I.U - I.c, 0), P(I.U, I.c)]),
      glow: { cx: r1(ctr[0]), cy: r1(ctr[1]), rx: r1(wPx * 0.4), ry: r1(wPx * 0.2), op: I.capital ? 0.2 : startup ? 0 : 0.08 },
      zones, plaza, roads: roads || 'M0 0', roadW: I.capital ? 7 : 6, trees, lamps,
      ring: pts(oct(P, -18, -18, I.U + 18, I.V + 18, I.c + 12, 0)),
      hit: hitBox(top, I.cliff),
      aria: `${name}${I.capital ? ', столица' : T0?.t.stage ? ', ' + T0.t.stage : ''}${late ? ', просрочено ' + late : ''}. Выбрать, двойной щелчок — войти`,
      sprites,
    }
  })

  // ── волны вокруг островов ──
  let wave1 = '', wave2 = ''
  isles.forEach(I => {
    ;[[14, 0], [26, 1]].forEach(q => {
      const m = q[0], ring2 = down(oct(I.P, -m, -m, I.U + m, I.V + m, I.c + m * 0.6, 0), 6)
      const d = line(ring2.concat([ring2[0]])) + ' '
      if (q[1]) wave2 += d; else wave1 += d
    })
  })

  // ── карточки ──
  let capSign: CapitalSignData | null = null
  const districts: DistrictSignData[] = []
  if (capital) {
    const T0 = byTown.get(capIds[0])
    const sub0 = (T0?.t.sub || '').split(':')[0].trim()
    let cit: CapitalSignData['cit'] = null
    if (citadel) {
      const bn = citadel.bottleneck ? citadel.req.find(q => q.name === citadel.bottleneck) : null
      cit = {
        title: citadel.title || 'Своя студия', level: citadel.level,
        buildText: citadel.nextLevel ? `строим ур. ${citadel.nextLevel}${citadel.nextName ? ' «' + citadel.nextName + '»' : ''}` : 'все уровни построены',
        buildPct,
        buildAria: citadel.nextLevel ? `Стройка ур. ${citadel.nextLevel}: ${buildPct}% по самому медленному ресурсу` : 'Цитадель построена',
        etaText: bn ? `${bn.etaText}, узкое место — ${bn.name.toLowerCase()}` : citadel.nextLevel ? 'можно улучшать' : 'все уровни построены',
      }
    }
    capSign = {
      id: CAPITAL_ID, ...CAP_SIGN, name: capitalBrand ?? 'Столица', color: T0?.t.color ?? '#FBBF24',
      sub: sub0 ? `${sub0}, вся команда` : 'Основной бизнес, вся команда',
      aria: `${capitalBrand ?? 'Столица'}, столица${citadel ? `. Цитадель «${citadel.title}», уровень ${citadel.level}${citadel.nextLevel ? `, стройка уровня ${citadel.nextLevel} — ${buildPct}%` : ''}` : ''}. Выбрать`,
      cit,
    }
    capIds.forEach((tid, i) => {
      const T = byTown.get(tid)
      if (!T) return
      const sp = DISTRICT_SIGNS[i]
      districts.push({
        id: tid, ...sp, name: label(tid), color: T.t.color, level: T.level, late: T.late,
        next: T.next ? `${T.next.name} ${T.next.text}` : null,
        aria: `Район ${label(tid)}, уровень ${T.level}${T.late ? ', просрочено ' + T.late : ''}${T.next ? `, ближайшее улучшение: ${T.next.name} через ${T.next.text}` : ''}. Выбрать`,
      })
    })
  }
  const islandSigns: IslandSignData[] = []
  isles.filter(I => !I.capital).forEach(I => {
    const T = byTown.get(I.townIds[0])
    if (!T) return
    const sp = ISLAND_SIGNS[I.spot]
    const t = T.t
    const total = T.buildings.length
    islandSigns.push({
      id: t.id, ...sp, name: t.brand || t.name, color: t.color, kindText: KIND_TEXT[t.kind] ?? '', stage: t.stage, sub: t.sub,
      path: pathOf(t, data.startupPath ?? []), idle: T.idle, total, late: T.late,
      aria: `${t.brand || t.name}, ${KIND_TEXT[t.kind] ?? ''}${t.stage ? ', стадия ' + t.stage : ''}${T.idle ? `, без людей ${T.idle} из ${total} ${plural(total, 'здания', 'зданий', 'зданий')}` : ''}. Выбрать`,
    })
  })

  const leader = castle
    ? { d: `M 450 ${CAP_SIGN.y + 172} L 450 ${r1(castle.mastTop[1] - 12)}`, dot: `M 447.6 ${r1(castle.mastTop[1] - 12)} a2.4 2.4 0 1 0 4.8 0 a2.4 2.4 0 1 0 -4.8 0` }
    : null

  return {
    calc, towns, byTown, people, byPerson, teamIds, capital, capitalBrand, isleOf, label,
    citadel, buildPct, city, war: city?.war ?? [], startupPath: data.startupPath ?? [],
    scene: {
      isles: views, castle, bridges, ferry, walkers, labels, timers, captions,
      sea: { wave1: wave1 || 'M0 0', wave2: wave2 || 'M0 0' }, leader,
      signs: { capital: capSign, districts, islands: islandSigns },
    },
  }
}

/** Выбор на карте: столица целиком, её район или остров. */
export interface WorldSelection {
  /** CAPITAL_ID или id бизнеса-острова: чьё кольцо и чья карточка подсвечены. */
  brand: string | null
  /** Выбранный район столицы. */
  district: string | null
}

/** selectedTownId страницы → выбор на карте. Пусто или неизвестно — столица (как в макете). */
export function normalizeSelection(model: WorldModel, id: string | null | undefined): WorldSelection {
  const capIds = model.capital?.townIds ?? []
  if (id && capIds.includes(id)) return { brand: CAPITAL_ID, district: id }
  if (id && id !== CAPITAL_ID && model.byTown.has(id)) return { brand: id, district: null }
  if (model.capital) return { brand: CAPITAL_ID, district: null }
  return { brand: model.towns[0]?.t.id ?? null, district: null }
}
