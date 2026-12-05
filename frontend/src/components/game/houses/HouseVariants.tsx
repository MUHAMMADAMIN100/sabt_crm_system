/**
 * «Игра» (05.12.2026): разные дома людей — «у них дома разные должны быть, а не одного формата».
 *
 * 9 стилей × 5 стадий в изометрии макета (2:1, как BuildingArt / ProjectHouse / UtilityHouse):
 *   1 — фундамент (плита, колышки, стройматериалы), 2 — стены (леса, проёмы без стёкол),
 *   3 — крыша (стёкла, труба, лестница), 4 — готов (двери, детали стиля), 5 — улучшен (флаг, гирлянда, свечение).
 *
 * viewBox 96×96, «ноги» дома (центр участка) в точке (48, 76). Флаг и «z z z» у башенки могут
 * выходить за верх — у <svg> overflow: visible.
 * lit — свет в окнах, smoke — дым из трубы, sleeping — окна тёмные и «z z z» над домом
 * (все три — со стадии 3: у дома есть крыша).
 * Тень — отдельный эллипс, без CSS-фильтров; градиенты — с id из useId; анимации — только
 * transform/opacity (houses.css), при prefers-reduced-motion стоят.
 */
import { memo, useId, useMemo } from 'react'
import './houses.css'

export type HouseStyle = 'cottage' | 'cube' | 'tower' | 'studio' | 'loft' | 'yurt' | 'balcony' | 'rooftop' | 'aframe'
export type HouseStage = 1 | 2 | 3 | 4 | 5

/** Стили домов с русскими названиями — для магазина за монеты и подсказок. */
export const HOUSE_STYLES: ReadonlyArray<{ id: HouseStyle; name: string; hint: string }> = [
  { id: 'cottage', name: 'Домик с черепицей', hint: 'Двускатная крыша, труба, ставни' },
  { id: 'cube', name: 'Современный куб', hint: 'Плоская крыша и панорамные окна' },
  { id: 'tower', name: 'Башенка', hint: 'Каменная башня в три этажа с пристройкой' },
  { id: 'studio', name: 'Студия с вывеской', hint: 'Витрина, полосатый навес, вывеска на крыше' },
  { id: 'loft', name: 'Лофт', hint: 'Кирпич, заводские окна, крыша-пила' },
  { id: 'yurt', name: 'Юрта', hint: 'Круглый войлочный дом с орнаментом' },
  { id: 'balcony', name: 'Двухэтажный с балконом', hint: 'Два этажа, балкон с перилами' },
  { id: 'rooftop', name: 'Дом с садом на крыше', hint: 'Зелёная крыша, кусты и дерево' },
  { id: 'aframe', name: 'Домик-шалаш', hint: 'Крыша до земли и треугольное окно' },
]

export const HOUSE_STAGE_NAMES: Record<HouseStage, string> = { 1: 'Фундамент', 2: 'Стены', 3: 'Крыша', 4: 'Готов', 5: 'Улучшен' }

const IDS = HOUSE_STYLES.map((s) => s.id)

// FNV-1a + перемешивание (fmix32): соседние id вида user-1 / user-2 дают разные стили.
function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16
  return h >>> 0
}

// Роль слегка «подталкивает» к своему стилю (двойной вес), но не делает всех одинаковыми.
const ROLE_STYLE: [string[], HouseStyle][] = [
  [['smm', 'смм', 'market', 'маркет', 'target', 'таргет'], 'studio'],
  [['design', 'дизайн', 'editor', 'монтаж', 'montag', 'video', 'видео', 'photo', 'фото'], 'loft'],
  [['sales', 'продаж', 'manager', 'менеджер', 'account'], 'balcony'],
  [['develop', 'разработ', 'program', 'программ'], 'cube'],
  [['ceo', 'owner', 'founder', 'основат', 'director', 'директор', 'руковод', 'admin'], 'tower'],
]

/** Детерминированный стиль дома по id человека: у каждого свой, при каждом заходе тот же. */
export function houseStyleFor(userId: string, role?: string): HouseStyle {
  const r = (role || '').toLowerCase()
  const fav = r ? ROLE_STYLE.find(([keys]) => keys.some((k) => r.includes(k)))?.[1] : undefined
  const pool: HouseStyle[] = fav ? [...IDS, fav] : IDS
  return pool[hash32(String(userId ?? '')) % pool.length]
}

/**
 * Стадия дома человека от его уровня — одна для «Моего города» и главного города:
 * ур. 1 — фундамент, 2 — стены, 3–4 — крыша, 5–9 — готов, 10+ — улучшен.
 */
export function houseStageForLevel(level: number): HouseStage {
  const l = Number.isFinite(level) ? level : 1
  // 05.12: сезон начался с нуля — у всех ур. 1; дом сразу стоит в своём стиле (с крышей, светом и «z z z»),
  // а не серым фундаментом, иначе город — поле одинаковых плит. Растёт: ур. 3 — готов, ур. 7 — улучшен.
  return l >= 7 ? 5 : l >= 3 ? 4 : 3
}

/** Стадия стройки проекта (ProjectHouse) → стадия HouseVariant. */
export function houseStageFrom(stage: 'pit' | 'foundation' | 'walls' | 'roof' | 'done', upgraded = false): HouseStage {
  if (stage === 'done') return upgraded ? 5 : 4
  return stage === 'roof' ? 3 : stage === 'walls' ? 2 : 1
}

// ───────────── геометрия: изометрия 2:1, «ноги» в (48, 76); p — вправо-вниз, q — влево-вниз, z — вверх ─────────────
type Pt = [number, number]
type P3 = [number, number, number]
const r1 = (v: number) => Math.round(v * 10) / 10
const J = (p: number, q: number, z = 0): Pt => [48 + p - q, 76 + (p + q) / 2 - z]
const pt = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
const JP = (l: P3[]) => 'M' + l.map((a) => pt(J(a[0], a[1], a[2]))).join(' L') + ' Z'
const seg = (a: P3, b: P3) => 'M' + pt(J(a[0], a[1], a[2])) + ' L' + pt(J(b[0], b[1], b[2])) + ' '
const box = (p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) => ({
  L: JP([[p0, q1, z0], [p1, q1, z0], [p1, q1, z1], [p0, q1, z1]]),
  R: JP([[p1, q0, z0], [p1, q1, z0], [p1, q1, z1], [p1, q0, z1]]),
  T: JP([[p0, q0, z1], [p1, q0, z1], [p1, q1, z1], [p0, q1, z1]]),
})
/** Прямоугольник на левой (видимой) стене q = const. */
const onL = (q: number, pa: number, pb: number, za: number, zb: number) => JP([[pa, q, za], [pb, q, za], [pb, q, zb], [pa, q, zb]])
/** Прямоугольник на правой стене p = const. */
const onR = (p: number, qa: number, qb: number, za: number, zb: number) => JP([[p, qa, za], [p, qb, za], [p, qb, zb], [p, qa, zb]])
const ell = (cx: number, cy: number, rx: number, ry: number) =>
  'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'
const gridL = (q: number, pa: number, pb: number, za: number, zb: number, nx: number, ny: number) => {
  let d = ''
  for (let i = 1; i < nx; i++) { const p = pa + (pb - pa) * i / nx; d += seg([p, q, za], [p, q, zb]) }
  for (let j = 1; j < ny; j++) { const z = za + (zb - za) * j / ny; d += seg([pa, q, z], [pb, q, z]) }
  return d
}
const gridR = (p: number, qa: number, qb: number, za: number, zb: number, nx: number, ny: number) => {
  let d = ''
  for (let i = 1; i < nx; i++) { const q = qa + (qb - qa) * i / nx; d += seg([p, q, za], [p, q, zb]) }
  for (let j = 1; j < ny; j++) { const z = za + (zb - za) * j / ny; d += seg([p, qa, z], [p, qb, z]) }
  return d
}

// ───────────── цвета: палитра макета (cityArt.houseArt, BuildingArt, ProjectHouse) ─────────────
const hex = (c: unknown): string | null => {
  if (typeof c !== 'string') return null
  let s = c.trim()
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s)
  if (m3) s = '#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3]
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : null
}
const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a: string, b: string, t: number) => {
  const A = rgb(a), B = rgb(b)
  return '#' + [0, 1, 2].map((i) => Math.max(0, Math.min(255, Math.round(A[i] + (B[i] - A[i]) * t))).toString(16).padStart(2, '0')).join('').toUpperCase()
}
const WIN_ON = '#FCD34D'

function palette(N: boolean, color: string, on: boolean) {
  const wallR = N ? '#A99F8D' : '#CFC6B6', stoneL = N ? '#A3A9B2' : '#C3C8CE', bush = N ? '#2F8A40' : '#4CAF5A'
  return {
    wallL: N ? '#D9D1C2' : '#F2ECE1', wallR, inner: mix(wallR, '#000000', 0.45),
    stoneL, stoneR: N ? '#7A808A' : '#9AA0A8', stoneT: mix(stoneL, '#FFFFFF', 0.25),
    door: '#5A3E2B', wood: '#7A5A3A', woodT: '#A07E66',
    win: on ? WIN_ON : N ? '#2A3140' : '#8FA3B8', hole: N ? '#16120E' : '#6B5440',
    roof: color, roofD: mix(color, '#000000', 0.32), roofL: mix(color, '#FFFFFF', 0.35),
    chL: '#8A6A55', chR: '#6E5242', chT: '#A07E66', chO: N ? '#262B35' : '#3A3F4A',
    brickL: N ? '#A0614B' : '#C97B5D', brickR: N ? '#7E4A3A' : '#A9604A', brickT: N ? '#B8735B' : '#DB9274',
    ink: '#2A3344', metal: N ? '#4B5563' : '#94A3B8', metalD: N ? '#374151' : '#6B7280', metalT: N ? '#6B7280' : '#CBD5E1',
    bush, bushD: mix(bush, '#000000', 0.22), bushL: mix(bush, '#FFFFFF', 0.18), soil: N ? '#3A2E24' : '#8A6A4A',
    bloom: '#F9A8D4', bloom2: '#FDE68A', gold: '#FBBF24', scaf: N ? '#B08A55' : '#9A6B35',
    plot: N ? '#2E2820' : '#D8C6A2', plotEdge: N ? '#6B5A42' : '#A88E62', lot: N ? '#253244' : '#C9D6BC',
    smoke: N ? '#C9D3DE' : '#9AA5B3', zzz: N ? '#E2E8F0' : '#475569', paper: N ? '#ECE7DD' : '#FFFDF7',
  }
}
type Pal = ReturnType<typeof palette>

/** Слой рисунка: путь, заливка ('@glass' — градиент стекла), обводка, прозрачность, класс анимации. */
export interface HouseShape { d: string; f?: string; s?: string; w?: number; o?: number; cls?: string; dash?: string }
interface Ctx { st: number; P: Pal; on: boolean; N: boolean }
interface Res { smoke: Pt | null; top: Pt; flag: Pt; eave: Pt[] }

function kit(x: Ctx) {
  const sh: HouseShape[] = []
  const add = (d: string, f: string, more?: Partial<HouseShape>) => { if (d) sh.push({ d, f, ...more }) }
  const line = (d: string, s: string, w = 1, more?: Partial<HouseShape>) => { if (d) sh.push({ d, s, w, ...more }) }
  /** Окна: на стадии 2 — пустые проёмы, дальше стекло; свет — с ореолом и мерцанием. */
  const win = (d: string, glass = false) => {
    if (x.st <= 2) return add(d, x.P.hole)
    if (x.on) line(d, WIN_ON, 3.5, { o: x.N ? 0.3 : 0.18 })
    add(d, x.on ? WIN_ON : glass ? '@glass' : x.P.win, { cls: x.on && x.st >= 4 ? 'hv-win' : undefined })
  }
  return { sh, add, line, win }
}
type Kit = ReturnType<typeof kit>

function chimney(k: Kit, p0: number, p1: number, q0: number, q1: number, top: number, zs: (p: number, q: number) => number, c: [string, string, string, string]): Pt {
  k.add(JP([[p0, q1, zs(p0, q1)], [p1, q1, zs(p1, q1)], [p1, q1, top], [p0, q1, top]]), c[0])
  k.add(JP([[p1, q0, zs(p1, q0)], [p1, q1, zs(p1, q1)], [p1, q1, top], [p1, q0, top]]), c[1])
  k.add(JP([[p0, q0, top], [p1, q0, top], [p1, q1, top], [p0, q1, top]]), c[2])
  const m = Math.min(0.8, (p1 - p0) / 4)
  k.add(JP([[p0 + m, q0 + m, top], [p1 - m, q0 + m, top], [p1 - m, q1 - m, top], [p0 + m, q1 - m, top]]), c[3])
  const s = J((p0 + p1) / 2, (q0 + q1) / 2, top)
  return [s[0], s[1] - 1.5]
}
const brickC = (P: Pal): [string, string, string, string] => [P.chL, P.chR, P.chT, P.chO]
const metalC = (P: Pal): [string, string, string, string] => [P.metal, P.metalD, P.metalT, P.chO]

function openBox(k: Kit, x: Ctx, p0: number, p1: number, q0: number, q1: number, H: number, L: string, R: string) {
  const b = box(p0, p1, q0, q1, 2, H), m = 1.6
  // открытый верх: светлый торец стен и тёмная «яма» внутри — видно, что крыши ещё нет
  k.add(b.T, mix(L, '#FFFFFF', 0.12)); k.add(box(p0 + m, p1 - m, q0 + m, q1 - m, 2, H).T, x.P.inner)
  k.add(b.L, L); k.add(b.R, R)
}
function scaffold(k: Kit, x: Ctx, p0: number, p1: number, q0: number, q1: number, h: number) {
  const c: [number, number][] = [[p0 - 2, q1 + 2], [p1 + 2, q1 + 2], [p1 + 2, q0 - 2]]
  let d = ''
  c.forEach(([p, q]) => { d += seg([p, q, 0], [p, q, h + 3]) })
  for (let z = 8; z <= h; z += 8) d += 'M' + pt(J(c[0][0], c[0][1], z)) + ' L' + pt(J(c[1][0], c[1][1], z)) + ' L' + pt(J(c[2][0], c[2][1], z)) + ' '
  k.line(d, x.P.scaf, 1.3)
}
/** Лестница у левой стены (q) — «крышу кроют». */
function ladder(k: Kit, x: Ctx, p: number, q: number, z: number) {
  const foot = q + 5
  let d = seg([p, foot, 0], [p, q, z]) + seg([p + 2.5, foot, 0], [p + 2.5, q, z])
  for (let t = 0.15; t < 1; t += 0.2) { const qq = foot + (q - foot) * t, zz = z * t; d += seg([p, qq, zz], [p + 2.5, qq, zz]) }
  k.line(d, x.P.scaf, 1)
}
const flatTop = (H: number): Res => ({ smoke: null, top: J(0, 0, H), flag: J(0, 0, H), eave: [] })

// ───────────── стили (стадии 2–5; фундамент рисует houseVariantArt) ─────────────
type Builder = (k: Kit, x: Ctx) => Res

const cottage: Builder = (k, x) => {
  const { P, st } = x, A = 13, H = 19, RZ = 32, O = 15
  const winL = onL(A, 1, 7, 7, 13), winR = onR(A, 9, 4, 7, 13) + ' ' + onR(A, -5, -10, 7, 13), door = onL(A, -9, -4, 2, 12)
  if (st === 2) {
    openBox(k, x, -A, A, -A, A, H, P.wallL, P.wallR)
    k.win(winL + ' ' + winR); k.add(door, P.hole)
    scaffold(k, x, -A, A, -A, A, H)
    return flatTop(H)
  }
  k.add(JP([[A, -A, 2], [A, A, 2], [A, A, H], [A, 0, RZ - 1], [A, -A, H]]), P.wallR)
  k.add(onL(A, -A, A, 2, H), P.wallL)
  k.add(door, P.door)
  k.win(winL + ' ' + winR + ' ' + onR(A, 2, -2, 22, 26))
  if (st >= 4) {
    k.line(seg([0, A, 7], [0, A, 13]) + seg([8, A, 7], [8, A, 13]), P.roofD, 1.4)
    const fb = box(1, 7, A, A + 1.6, 5.2, 6.8)
    k.add(fb.L, P.wood); k.add(fb.T, P.bush)
    k.add(ell(J(2.5, A + 1, 7.6)[0], J(2.5, A + 1, 7.6)[1], 1.1, 0.9) + ' ' + ell(J(5.5, A + 1, 7.6)[0], J(5.5, A + 1, 7.6)[1], 1.1, 0.9), P.bloom)
  }
  k.add(JP([[-O, 0, RZ], [O, 0, RZ], [O, -O, H - 1], [-O, -O, H - 1]]), P.roofD)
  const smoke = chimney(k, 4, 8, -10, -6, RZ + 4, () => H, brickC(P))
  k.add(JP([[-O, O, H - 1], [O, O, H - 1], [O, 0, RZ], [-O, 0, RZ]]), P.roof)
  let tiles = ''
  for (const t of [0.34, 0.67]) { const q = O * (1 - t), z = H - 1 + (RZ - H + 1) * t; tiles += seg([-O, q, z], [O, q, z]) }
  k.line(tiles, P.roofD, 0.8, { o: 0.8 })
  k.line(seg([-O, 0, RZ], [O, 0, RZ]), P.roofL, 1.4)
  if (st === 3) ladder(k, x, -11, A, H)
  return { smoke, top: J(0, 0, RZ), flag: J(-O + 1, 0, RZ), eave: [J(-O, O, H - 1), J(O, O, H - 1), J(O, 0, RZ), J(O, -O, H - 1)] }
}

const cube: Builder = (k, x) => {
  const { P, st } = x, A = 13, H = 28, E = 14.5
  const glassL = onL(A, -7, 11, 5, 25), glassR = onR(A, 10, -10, 16, 25) + ' ' + onR(A, -2, -10, 5, 13), door = onR(A, 8, 3, 2, 13)
  if (st === 2) {
    openBox(k, x, -A, A, -A, A, H, P.wallL, P.wallR)
    k.win(glassL + ' ' + glassR); k.add(door, P.hole)
    scaffold(k, x, -A, A, -A, A, H)
    return flatTop(H)
  }
  const b = box(-A, A, -A, A, 2, H)
  k.add(b.L, P.wallL); k.add(b.R, P.wallR)
  k.add(onL(A, -A, -A + 3.5, 2, H), P.roof)
  k.win(glassL + ' ' + glassR, true)
  k.line(seg([2, A, 5], [2, A, 25]) + seg([-7, A, 15], [11, A, 15]) + seg([A, 0, 16], [A, 0, 25]), P.ink, 0.8, { o: 0.7 })
  if (!x.on) k.add(JP([[-4, A, 7], [-1, A, 7], [5, A, 23], [2, A, 23]]), '#FFFFFF', { o: 0.14 })
  k.add(door, st >= 4 ? P.roofD : P.door)
  const r = box(-E, E, -E, E, H, H + 2)
  k.add(r.L, P.metal); k.add(r.R, P.metalD); k.add(r.T, P.metalT)
  const smoke = chimney(k, -9, -7, -9, -7, H + 7, () => H + 2, metalC(P))
  if (st >= 4) {
    const dk = box(-12, 12, A + 0.5, A + 4.5, 0, 1.3)
    k.add(dk.L, P.woodT); k.add(dk.R, P.wood); k.add(dk.T, mix(P.woodT, '#FFFFFF', 0.15))
    const pot = box(9.5, 12, A + 1.5, A + 4, 1.3, 4)
    k.add(pot.L, P.roof); k.add(pot.R, P.roofD)
    const c = J(10.7, A + 2.7, 7)
    k.add(ell(c[0], c[1], 3, 2.6), P.bush)
  }
  if (st === 3) ladder(k, x, -9, A, H)
  return { smoke, top: J(0, 0, H + 2), flag: J(9, -9, H + 2), eave: [J(-E, E, H + 1), J(E, E, H + 1), J(E, -E, H + 1)] }
}

const tower: Builder = (k, x) => {
  const { P, st } = x, a = 9, H = 42, E = 41, AZ = 60, O = 11
  const winT = onL(a, -2, 2, 6, 12) + ' ' + onL(a, -2, 2, 19, 25) + ' ' + onL(a, -2, 2, 31, 37) + ' ' + onR(a, 2, -2, 19, 25) + ' ' + onR(a, 2, -2, 31, 37)
  const annexL = JP([[a, 6, 2], [16, 6, 2], [16, 6, 13], [a, 6, 15.5]]), annexR = onR(16, 6, -5, 2, 13)
  const annexDoor = onL(6, 11, 14.5, 2, 10), annexWin = onR(16, 3, -2, 5, 10)
  if (st === 2) {
    openBox(k, x, -a, a, -a, a, H, P.stoneL, P.stoneR)
    k.win(winT)
    openBox(k, x, a, 16, -5, 6, 13, P.wallL, P.wallR)
    k.add(annexDoor, P.hole); k.win(annexWin)
    scaffold(k, x, -a, a, -a, a, H)
    return flatTop(H)
  }
  const t = box(-a, a, -a, a, 2, H)
  k.add(t.L, P.stoneL); k.add(t.R, P.stoneR)
  k.add(onL(a, -a, a, 14.5, 16) + ' ' + onL(a, -a, a, 27.5, 29), P.roof)
  k.add(onR(a, a, -a, 14.5, 16) + ' ' + onR(a, a, -a, 27.5, 29), P.roofD)
  k.win(winT)
  k.add(annexL, P.wallL); k.add(annexR, P.wallR)
  k.add(annexDoor, st >= 4 ? P.roofD : P.door); k.win(annexWin)
  k.add(JP([[a - 0.5, -6, 16], [17, -6, 12.5], [17, 7, 12.5], [a - 0.5, 7, 16]]), P.roof)
  k.add(JP([[-O, O, E], [O, O, E], [0, 0, AZ]]), P.roof)
  k.add(JP([[O, O, E], [O, -O, E], [0, 0, AZ]]), P.roofD)
  const smoke = chimney(k, 5, 8, -3, 0, 57, (p, q) => E + (AZ - E) * (1 - Math.max(Math.abs(p), Math.abs(q)) / O), brickC(P))
  if (st >= 4) {
    k.line(seg([0, 0, AZ], [0, 0, AZ + 6]), P.metal, 1.2)
    const s = J(0, 0, AZ + 6)
    k.add(ell(s[0], s[1], 1.3, 1.3), P.roofL)
  }
  if (st === 3) ladder(k, x, -6, a, 26)
  return { smoke, top: J(0, 0, AZ), flag: J(0, 0, AZ + 6), eave: [J(-O, O, E), J(O, O, E), J(O, -O, E)] }
}

const studio: Builder = (k, x) => {
  const { P, st } = x, a = 14, b = 12, H = 22
  const shop = onL(b, -11, 3, 4, 15), winR = onR(a, 8, 2, 8, 16) + ' ' + onR(a, -2, -8, 8, 16), door = onL(b, 6, 11, 2, 15)
  if (st === 2) {
    openBox(k, x, -a, a, -b, b, H, P.wallL, P.wallR)
    k.win(shop + ' ' + winR); k.add(door, P.hole)
    scaffold(k, x, -a, a, -b, b, H)
    return flatTop(H)
  }
  const w = box(-a, a, -b, b, 2, H)
  k.add(w.L, P.wallL); k.add(w.R, P.wallR)
  k.win(shop, true); k.win(winR)
  k.line(seg([-4, b, 4], [-4, b, 15]), P.ink, 0.8, { o: 0.7 })
  k.add(door, st >= 4 ? P.roofD : P.door)
  k.add(w.T, P.stoneT)
  const smoke = chimney(k, 8, 10, -9, -7, H + 7, () => H, metalC(P))
  let top = J(0, 0, H + 2)
  if (st >= 4) {
    k.line(seg([-8, 3, H], [-8, 3, 25]) + seg([8, 3, H], [8, 3, 25]), P.metal, 1.2)
    k.add(onR(11, 3, 2, 25, 34), P.roofD)
    const board = onL(3, -11, 11, 25, 34)
    k.add(board, P.roof); k.line(board, P.roofL, 0.8)
    k.add(onL(3, -8, -5, 27.5, 31.5) + ' ' + onL(3, -1.5, 1.5, 27.5, 31.5) + ' ' + onL(3, 5, 8, 27.5, 31.5), x.on ? WIN_ON : P.paper)
    top = J(0, 3, 34)
    for (let i = 0; i < 4; i++) {
      const p0 = -12 + i * 4, p1 = p0 + 4
      k.add(JP([[p0, b, 18], [p1, b, 18], [p1, b + 4, 14.5], [p0, b + 4, 14.5]]), i % 2 ? P.paper : P.roof)
    }
  }
  k.add(onL(b, -a, a, H, H + 2), P.roof); k.add(onR(a, b, -b, H, H + 2), P.roofD)
  if (st === 3) ladder(k, x, -12, b, H)
  return { smoke, top, flag: st >= 4 ? J(11, 3, 34) : J(a, b, H + 2), eave: [J(-a, b, H + 2), J(a, b, H + 2), J(a, -b, H + 2)] }
}

const loft: Builder = (k, x) => {
  const { P, st } = x, a = 15, b = 12, H = 24, T = 7
  const wins = onL(b, -13, -5, 6, 19) + ' ' + onL(b, 5, 13, 6, 19) + ' ' + onR(a, 8, -8, 6, 19), door = onL(b, -2.5, 2.5, 2, 14)
  let bricks = ''
  for (let z = 6; z < H; z += 4) bricks += seg([-a, b, z], [a, b, z]) + seg([a, b, z], [a, -b, z])
  if (st === 2) {
    openBox(k, x, -a, a, -b, b, H, P.brickL, P.brickR)
    k.line(bricks, P.ink, 0.6, { o: 0.3 })
    k.win(wins); k.add(door, P.hole)
    scaffold(k, x, -a, a, -b, b, H)
    return flatTop(H)
  }
  const stack = box(-13, -10, -11, -8, 2, 44)
  k.add(stack.L, P.brickL); k.add(stack.R, P.brickR); k.add(stack.T, P.chO)
  k.add(onL(-8, -13, -10, 39, 41), P.roof); k.add(onR(-10, -8, -11, 39, 41), P.roofD)
  const s0 = J(-11.5, -9.5, 44), smoke: Pt = [s0[0], s0[1] - 1.5]
  const w = box(-a, a, -b, b, 2, H)
  k.add(w.L, P.brickL); k.add(w.R, P.brickR)
  k.line(bricks, P.ink, 0.6, { o: 0.3 })
  k.win(wins)
  k.line(gridL(b, -13, -5, 6, 19, 3, 2) + gridL(b, 5, 13, 6, 19, 3, 2) + gridR(a, 8, -8, 6, 19, 4, 2), P.ink, 0.7, { o: 0.75 })
  k.add(door, st >= 4 ? P.roofD : P.metalD)
  for (const [p0, p1] of [[-15, -5], [-5, 5], [5, 15]]) {
    k.add(JP([[p0, -b, H], [p1, -b, H + T], [p1, b, H + T], [p0, b, H]]), P.roof)
    k.add(JP([[p0, b, H], [p1, b, H], [p1, b, H + T]]), P.brickL)
    k.win(JP([[p1, b, H], [p1, -b, H], [p1, -b, H + T], [p1, b, H + T]]))
  }
  if (st >= 4) {
    const f = a + 2
    k.line(seg([f, 7, 13], [f, -3, 13]) + seg([f, 7, 16], [f, -3, 16]) + seg([f, 7, 13], [f, 7, 16]) + seg([f, -3, 13], [f, -3, 16]) +
      seg([f, -3, 13], [f, -9, 2]) + seg([f, -5, 9.3], [f, -7, 9.3]) + seg([f, -6, 7.5], [f, -8, 7.5]), P.ink, 0.9)
  }
  if (st === 3) ladder(k, x, -12, b, H)
  return { smoke, top: J(0, 0, H + T), flag: J(a, 0, H + T), eave: [J(-a, b, H), J(-5, b, H + T), J(5, b, H + T), J(a, b, H + T), J(a, -b, H + T)] }
}

// юрта: окружность радиуса R на земле в изометрии — эллипс rx = R·√2, ry = R·√2/2
const YX = 48, YY = 76
const ySide = (z0: number, z1: number, rx: number, ry: number) =>
  `M${r1(YX - rx)} ${r1(YY - z1)} L${r1(YX - rx)} ${r1(YY - z0)} A${rx} ${ry} 0 0 0 ${r1(YX + rx)} ${r1(YY - z0)} L${r1(YX + rx)} ${r1(YY - z1)} A${rx} ${ry} 0 0 1 ${r1(YX - rx)} ${r1(YY - z1)} Z`
const yShade = (z0: number, z1: number, rx: number, ry: number) =>
  `M${YX} ${r1(YY + ry - z1)} A${rx} ${ry} 0 0 0 ${r1(YX + rx)} ${r1(YY - z1)} L${r1(YX + rx)} ${r1(YY - z0)} A${rx} ${ry} 0 0 1 ${YX} ${r1(YY + ry - z0)} Z`
const yPt = (t: number, z: number, rx: number, ry: number): Pt => [YX + rx * Math.cos(t), YY + ry * Math.sin(t) - z]

const yurt: Builder = (k, x) => {
  const { P, st } = x, rx = 18.4, ry = 9.2, H = 14, ex = 21, ey = 10.5, EZ = 13, AZ = 27
  const door = `M44.5 ${r1(YY + ry - 2)} L44.5 ${r1(YY + ry - 11)} L51.5 ${r1(YY + ry - 11)} L51.5 ${r1(YY + ry - 2)} Z`
  if (st === 2) {
    k.add(ySide(2, H, rx, ry), P.wood, { o: 0.18 })
    let lat = ''
    const n = 12
    for (let i = 0; i + 2 <= n; i++) {
      const t0 = Math.PI - Math.PI * i / n, t2 = Math.PI - Math.PI * (i + 2) / n
      lat += 'M' + pt(yPt(t0, 2, rx, ry)) + ' L' + pt(yPt(t2, H, rx, ry)) + ' M' + pt(yPt(t2, 2, rx, ry)) + ' L' + pt(yPt(t0, H, rx, ry)) + ' '
    }
    k.line(ell(YX, YY - H, rx, ry), P.wood, 0.9)
    k.line(lat, P.wood, 0.8)
    k.line(door, P.wood, 1.2)
    return { smoke: null, top: [YX, YY - H - 4], flag: [YX, YY - H], eave: [] }
  }
  k.add(ySide(2, H, rx, ry), P.wallL)
  if (st >= 4) k.add(ySide(9.5, 11.5, rx, ry), P.roof)
  k.add(yShade(2, H, rx, ry), '#000000', { o: x.N ? 0.24 : 0.16 })
  k.add(door, st >= 4 ? P.roof : P.door)
  const w1 = yPt(Math.PI * 0.75, 7, rx, ry), w2 = yPt(Math.PI * 0.25, 7, rx, ry)
  k.win(ell(w1[0], w1[1], 2, 2.4) + ' ' + ell(w2[0], w2[1], 2, 2.4))
  const ay = YY - AZ, ec = YY - EZ
  k.add(`M${YX - ex} ${ec} L${YX} ${ay} L${YX + ex} ${ec} A${ex} ${ey} 0 0 1 ${YX - ex} ${ec} Z`, P.roof)
  k.add(`M${YX} ${ay} L${YX + ex} ${ec} A${ex} ${ey} 0 0 1 ${YX} ${r1(ec + ey)} Z`, '#000000', { o: 0.22 })
  if (st >= 4) {
    let ropes = ''
    for (const t of [0.8, 0.6, 0.4, 0.2]) ropes += `M${YX} ${ay} L${r1(YX + ex * Math.cos(Math.PI * t))} ${r1(ec + ey * Math.sin(Math.PI * t))} `
    k.line(ropes, P.paper, 0.8, { o: 0.55 })
  }
  k.add(ell(YX, ay + 0.5, 3.4, 1.7), st >= 4 ? P.roofD : P.wood)
  k.line(ell(YX, ay + 0.5, 3.4, 1.7), P.roofL, 0.7)
  k.add('M54 44 L56.4 44 L56.4 56 L54 56 Z', P.metal)
  k.add('M53.4 43 L57 43 L57 44.4 L53.4 44.4 Z', P.metalD)
  if (st === 3) k.line('M26 86 L33 66 M29 87 L36 67 M27.2 82.5 L30.2 83.5 M28.6 78.5 L31.6 79.5 M30 74.5 L33 75.5 M31.4 70.5 L34.4 71.5', P.scaf, 1)
  const eave = [1, 0.75, 0.5, 0.25, 0].map((t) => [YX + ex * Math.cos(Math.PI * t), ec + ey * Math.sin(Math.PI * t)] as Pt)
  return { smoke: [55.2, 41.5], top: [YX, ay], flag: [YX, ay - 1], eave }
}

const balcony: Builder = (k, x) => {
  const { P, st } = x, a = 13, b = 12, H = 32, RZ = 46, E = 31, Op = 15, Oq = 14
  const winsL = onL(b, -10, -6, 6, 13) + ' ' + onL(b, 6, 10, 6, 13) + ' ' + onL(b, -10, -7, 21, 28) + ' ' + onL(b, 7, 10, 21, 28)
  const winsR = onR(a, 9, 4, 6, 13) + ' ' + onR(a, -4, -9, 6, 13) + ' ' + onR(a, 9, 4, 21, 28) + ' ' + onR(a, -4, -9, 21, 28)
  const bdoor = onL(b, -3, 3, 18.5, 28), door = onL(b, -2, 2, 2, 13)
  if (st === 2) {
    openBox(k, x, -a, a, -b, b, H, P.wallL, P.wallR)
    k.win(winsL + ' ' + winsR + ' ' + bdoor); k.add(door, P.hole)
    scaffold(k, x, -a, a, -b, b, H)
    return flatTop(H)
  }
  k.add(onR(a, b, -b, 2, H), P.wallR)
  k.add(JP([[0, -Oq, RZ], [0, Oq, RZ], [-Op, Oq, E], [-Op, -Oq, E]]), P.roofD)
  k.add(JP([[-a, b, 2], [a, b, 2], [a, b, H], [0, b, RZ - 1], [-a, b, H]]), P.wallL)
  k.line(seg([-a, b, 17], [a, b, 17]) + seg([a, b, 17], [a, -b, 17]), '#000000', 0.8, { o: 0.18 })
  k.win(winsL + ' ' + winsR + ' ' + onL(b, -1.5, 1.5, 35, 39))
  k.win(bdoor, true)
  k.add(door, st >= 4 ? P.roofD : P.door)
  const sl = box(-7, 7, b, b + 5, 17, 18.5)
  k.add(sl.L, P.stoneL); k.add(sl.R, P.stoneR); k.add(sl.T, P.stoneT)
  if (st >= 4) {
    let rail = seg([-7, b + 5, 23], [7, b + 5, 23]) + seg([7, b + 5, 23], [7, b, 23]) + seg([-7, b + 5, 23], [-7, b, 23])
    for (const p of [-7, -3.5, 0, 3.5, 7]) rail += seg([p, b + 5, 18.5], [p, b + 5, 23])
    rail += seg([7, b + 2.5, 18.5], [7, b + 2.5, 23])
    k.line(rail, P.wood, 1.1)
    const f1 = J(-5, b + 5, 24.2), f2 = J(5, b + 5, 24.2)
    k.add(ell(f1[0], f1[1], 1.6, 1.3) + ' ' + ell(f2[0], f2[1], 1.6, 1.3), P.bush)
    k.add(ell(f1[0] + 0.5, f1[1] - 0.6, 0.7, 0.6) + ' ' + ell(f2[0] - 0.4, f2[1] - 0.6, 0.7, 0.6), P.bloom)
  }
  k.add(JP([[0, -Oq, RZ], [0, Oq, RZ], [Op, Oq, E], [Op, -Oq, E]]), P.roof)
  k.line(seg([0, -Oq, RZ], [0, Oq, RZ]), P.roofL, 1.3)
  const smoke = chimney(k, 6, 9, -6, -3, 50, (p) => E + (RZ - E) * (1 - p / Op), brickC(P))
  if (st === 3) ladder(k, x, -11, b, 17)
  return { smoke, top: J(0, 0, RZ), flag: J(0, Oq, RZ), eave: [J(-Op, Oq, E), J(0, Oq, RZ), J(Op, Oq, E), J(Op, -Oq, E)] }
}

const rooftop: Builder = (k, x) => {
  const { P, st } = x, a = 14, b = 13, H = 21, G = H + 2.2
  const winsL = onL(b, -11, -5, 7, 15) + ' ' + onL(b, 0, 6, 7, 15), winsR = onR(a, 9, 3, 7, 15) + ' ' + onR(a, -3, -9, 7, 15)
  const door = onL(b, 8.5, 12, 2, 14)
  if (st === 2) {
    openBox(k, x, -a, a, -b, b, H, P.wallL, P.wallR)
    k.win(winsL + ' ' + winsR); k.add(door, P.hole)
    scaffold(k, x, -a, a, -b, b, H)
    return flatTop(H)
  }
  const w = box(-a, a, -b, b, 2, H)
  k.add(w.L, P.wallL); k.add(w.R, P.wallR)
  let siding = ''
  for (let z = 5.5; z < H; z += 3.5) siding += seg([-a, b, z], [a, b, z]) + seg([a, b, z], [a, -b, z])
  k.line(siding, '#000000', 0.6, { o: 0.08 })
  k.win(winsL + ' ' + winsR)
  k.add(door, st >= 4 ? P.roof : P.door)
  const g = box(-a - 0.5, a + 0.5, -b - 0.5, b + 0.5, H, G)
  k.add(g.L, P.soil); k.add(g.R, mix(P.soil, '#000000', 0.2)); k.add(g.T, st >= 4 ? P.bush : P.soil)
  const smoke = chimney(k, 10, 11.6, -11, -9.4, H + 9, () => G, metalC(P))
  let top = J(0, 0, G)
  if (st >= 4) {
    for (const [p0, p1] of [[-11, -5], [0, 6]]) {
      const pb = box(p0, p1, b, b + 1.6, 5.4, 7)
      k.add(pb.L, P.wood); k.add(pb.T, P.bush)
    }
    const vine = [4, 8.5, 13].map((z) => J(a, b, z))
    k.add(vine.map((v) => ell(v[0], v[1], 2.2, 2)).join(' '), P.bushD)
    const b1 = J(-9, -7, G + 2.5), b2 = J(7, -8, G + 2.2), b3 = J(9, 6, G + 2)
    k.add(ell(b1[0], b1[1], 3.6, 3) + ' ' + ell(b2[0], b2[1], 3.2, 2.7) + ' ' + ell(b3[0], b3[1], 3, 2.5), P.bushD)
    k.line(seg([-3, 1, G], [-3, 1, G + 9]), P.wood, 1.8)
    const c = J(-3, 1, G + 13)
    k.add(ell(c[0], c[1], 5.6, 5), P.bush)
    k.add(ell(c[0] - 1.6, c[1] - 1.6, 2.4, 2), P.bushL)
    if (st >= 5) k.add(ell(b1[0] - 1, b1[1] - 1, 0.9, 0.8) + ' ' + ell(b3[0] + 1, b3[1] - 0.8, 0.9, 0.8) + ' ' + ell(c[0] + 2.4, c[1] + 1, 0.9, 0.8), P.bloom)
    top = [c[0], c[1] - 5]
  }
  if (st === 3) ladder(k, x, -12, b, H)
  return { smoke, top, flag: J(11, 10, G), eave: [J(-a - 0.5, b + 0.5, G), J(a + 0.5, b + 0.5, G), J(a + 0.5, -b - 0.5, G)] }
}

const aframe: Builder = (k, x) => {
  const { P, st } = x, a = 14, b = 13, R = 36, Oq = 15
  const zs = (p: number) => 2 + (R - 2) * (1 - Math.abs(p) / a)
  const gable = JP([[-a + 1.5, b, 2], [a - 1.5, b, 2], [0, b, R - 2]])
  const big = JP([[-6, b, 13], [6, b, 13], [0, b, 27]]), side = onL(b, -9, -6, 4, 8.5) + ' ' + onL(b, 6, 9, 4, 8.5), door = onL(b, -2.5, 2.5, 2, 11)
  if (st === 2) {
    let raf = ''
    for (const q of [-13, -4, 5]) raf += seg([-a, q, 2], [0, q, R]) + seg([0, q, R], [a, q, 2])
    raf += seg([0, -13, R], [0, b, R - 2])
    k.line(raf, P.scaf, 1.4)
    k.add(gable, P.wallL)
    k.win(big + ' ' + side); k.add(door, P.hole)
    return { smoke: null, top: J(0, 0, R), flag: J(0, b, R - 2), eave: [] }
  }
  k.add(JP([[0, -Oq, R], [0, Oq, R], [-a, Oq, 2], [-a, -Oq, 2]]), P.roofD)
  k.add(gable, P.wallL)
  k.win(big, true); k.win(side)
  k.line(seg([0, b, 13], [0, b, 27]) + seg([-3.4, b, 20], [3.4, b, 20]), P.wood, 0.8)
  k.add(door, st >= 4 ? P.roof : P.door)
  k.add(JP([[0, -Oq, R], [0, Oq, R], [a, Oq, 2], [a, -Oq, 2]]), P.roof)
  let sh = ''
  for (const p of [4.7, 9.4]) sh += seg([p, -Oq, zs(p)], [p, Oq, zs(p)])
  k.line(sh, P.roofD, 0.8, { o: 0.6 })
  k.win(JP([[4, -8, zs(4)], [8, -8, zs(8)], [8, -3, zs(8)], [4, -3, zs(4)]]))
  k.line(seg([0, -Oq, R], [0, Oq, R]), P.roofL, 1.3)
  const smoke = chimney(k, 8, 9.6, 5, 6.6, 30, (p) => zs(p), metalC(P))
  if (st >= 4) {
    const dk = box(-11, 11, b + 0.5, b + 4.5, 0, 1.3)
    k.add(dk.L, P.woodT); k.add(dk.R, P.wood); k.add(dk.T, mix(P.woodT, '#FFFFFF', 0.15))
  }
  if (st === 3) ladder(k, x, -9, b, 14)
  return { smoke, top: J(0, 0, R), flag: J(0, Oq, R), eave: [J(-a + 1, Oq, 4), J(0, Oq, R), J(a - 1, Oq, 4)] }
}

const BUILD: Record<HouseStyle, Builder> = { cottage, cube, tower, studio, loft, yurt, balcony, rooftop, aframe }
/** Пятно застройки (p0, p1, q0, q1) — для фундамента и колышков. */
const FOOT: Record<HouseStyle, [number, number, number, number]> = {
  cottage: [-13, 13, -13, 13], cube: [-13, 13, -13, 13], tower: [-9, 16, -9, 9], studio: [-14, 14, -12, 12],
  loft: [-15, 15, -12, 12], yurt: [-13, 13, -13, 13], balcony: [-13, 13, -12, 12], rooftop: [-14, 14, -13, 13], aframe: [-14, 14, -13, 13],
}

export interface HouseArtInput { style?: HouseStyle; stage?: number; color?: string; lit?: boolean; sleeping?: boolean; night?: boolean }
export interface HouseArt extends Res { st: HouseStage; sh: HouseShape[]; P: Pal; pad: string }

export function normStage(stage: unknown): HouseStage {
  const n = Math.round(Number(stage))
  if (!Number.isFinite(n)) return 4
  return Math.max(1, Math.min(5, n)) as HouseStage
}

/** Чистая функция: слои дома и точки (дым, верх, флаг, гирлянда). Её же можно проверить тестом. */
export function houseVariantArt(o: HouseArtInput): HouseArt {
  const style: HouseStyle = o.style && BUILD[o.style] ? o.style : 'cottage'
  const st = normStage(o.stage ?? 4)
  const N = o.night ?? true
  const on = !!o.lit && !o.sleeping && st >= 3
  const P = palette(N, hex(o.color) || '#60A5FA', on)
  const x: Ctx = { st, P, on, N }
  const k = kit(x)
  const [p0, p1, q0, q1] = FOOT[style]
  if (style === 'yurt') {
    const rx = 20.5, ry = 10.25
    k.add(ySide(0, 2, rx, ry), P.stoneL)
    k.add(yShade(0, 2, rx, ry), P.stoneR)
    k.add(ell(YX, YY - 2, rx, ry), P.stoneT)
  } else {
    const s = box(p0 - 1, p1 + 1, q0 - 1, q1 + 1, 0, 2)
    k.add(s.L, P.stoneL); k.add(s.R, P.stoneR); k.add(s.T, P.stoneT)
  }
  let res: Res
  if (st === 1) {
    let d = ''
    const cs: [number, number][] = style === 'yurt' ? [[-9, -9], [-9, 9], [9, 9], [9, -9]] : [[p0, q0], [p0, q1], [p1, q1], [p1, q0]]
    cs.forEach(([p, q]) => { d += seg([p, q, 2], [p, q, 9]) })
    k.line(d, P.scaf, 1.4)
    k.line('M' + cs.map(([p, q]) => pt(J(p, q, 7))).join(' L') + ' Z', P.paper, 0.6, { o: 0.7 })
    const qa = Math.max(q1, 13)
    for (const [bx, c] of [[box(p0 + 1, p0 + 8, qa + 3, qa + 6, 0, 1.6), P.woodT], [box(p0 + 2, p0 + 7, qa + 3.5, qa + 5.5, 1.6, 3.2), P.woodT],
      [box(p0 + 9.5, p0 + 12.5, qa + 3, qa + 5, 0, 2.4), P.brickL]] as [ReturnType<typeof box>, string][]) {
      k.add(bx.L, c); k.add(bx.R, mix(c, '#000000', 0.25)); k.add(bx.T, mix(c, '#FFFFFF', 0.2))
    }
    res = { smoke: null, top: J(0, 0, 9), flag: J(0, 0, 2), eave: [] }
  } else {
    res = BUILD[style](k, x)
  }
  return { ...res, st, sh: k.sh, P, pad: JP([[-20, -20, 0], [20, -20, 0], [20, 20, 0], [-20, 20, 0]]) }
}

// ───────────── компонент ─────────────
export interface HouseVariantProps {
  /** Стиль дома; см. HOUSE_STYLES и houseStyleFor(). */
  style: HouseStyle
  /** 1 фундамент · 2 стены · 3 крыша · 4 готов · 5 улучшен. По умолчанию 4. */
  stage?: number
  /** Цвет крыши и деталей (#RRGGBB или #RGB) — например, цвет рубашки человека. По умолчанию #60A5FA. */
  color?: string
  /** Свет в окнах (со стадии 3). */
  lit?: boolean
  /** Дым из трубы (со стадии 3). */
  smoke?: boolean
  /** Спит: окна тёмные, над домом «z z z» (со стадии 3). */
  sleeping?: boolean
  /** Ночные цвета (тёмная тема CRM). По умолчанию true. */
  night?: boolean
  /** Участок под домом. По умолчанию true. */
  ground?: boolean
  /** Сторона в px (viewBox 96×96, «ноги» в 48,76). По умолчанию 96. */
  size?: number
  /** Подпись для экранного диктора; без неё рисунок декоративный (aria-hidden). */
  label?: string
  className?: string
}

const BULBS = [WIN_ON, '#F9A8D4', '#5CC3F0', '#4ADE80']

function HouseVariantImpl({ style, stage, color, lit = false, smoke = false, sleeping = false, night = true, ground = true, size = 96, label, className }: HouseVariantProps) {
  const art = useMemo(() => houseVariantArt({ style, stage, color, lit, sleeping, night }), [style, stage, color, lit, sleeping, night])
  // id градиентов уникальны на странице: двоеточия из useId — не для url(#…)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const glassId = uid + '-glass', glowId = uid + '-glow'
  const { st, P, top } = art
  const live = st >= 3
  const s = Number(size) > 0 ? Number(size) : 96

  let garland = ''
  const bulbs: { x: number; y: number; c: string; b: boolean }[] = []
  if (st === 5 && art.eave.length > 1) {
    const e = art.eave
    garland = 'M' + pt(e[0])
    for (let i = 1; i < e.length; i++) {
      const a = e[i - 1], b = e[i], c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 3]
      garland += ' Q' + pt(c) + ' ' + pt(b)
      for (const t of [0.2, 0.5, 0.8]) {
        const u = 1 - t
        bulbs.push({ x: r1(u * u * a[0] + 2 * u * t * c[0] + t * t * b[0]), y: r1(u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]), c: BULBS[bulbs.length % 4], b: bulbs.length % 2 === 1 })
      }
    }
  }
  const gy = (top[1] + 82) / 2, gry = (82 - top[1]) / 2 + 8
  // у улучшенного дома над верхом флаг — «z z z» сдвигаем вправо, чтобы не наползали
  const zx = top[0] + (st === 5 ? 7 : 0)

  return (
    <svg
      viewBox="0 0 96 96" width={s} height={s} className={className} style={{ display: 'block', overflow: 'visible' }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <defs>
        <linearGradient id={glassId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={mix(P.win, '#FFFFFF', 0.28)} />
          <stop offset="1" stopColor={P.win} />
        </linearGradient>
        {st === 5 && (
          <radialGradient id={glowId}>
            <stop offset="0" stopColor="#FDE68A" stopOpacity={night ? 0.5 : 0.6} />
            <stop offset="1" stopColor="#FBBF24" stopOpacity={0} />
          </radialGradient>
        )}
      </defs>
      {ground && (
        <path d={art.pad} fill={st >= 4 ? P.lot : P.plot} stroke={P.plotEdge} strokeWidth={1} strokeDasharray={st >= 4 ? undefined : '4 3'} />
      )}
      <ellipse cx="50" cy="79" rx="30" ry="12" fill="#000000" opacity={night ? 0.26 : 0.12} />
      {st === 5 && <ellipse className="hv-glow" cx="48" cy={r1(gy)} rx="44" ry={r1(gry)} fill={`url(#${glowId})`} />}
      {art.sh.map((h, i) => (
        <path
          key={i} d={h.d} fill={h.f ? (h.f === '@glass' ? `url(#${glassId})` : h.f) : 'none'} stroke={h.s} strokeWidth={h.s ? h.w : undefined}
          strokeLinecap={h.s ? 'round' : undefined} strokeLinejoin={h.s ? 'round' : undefined} opacity={h.o} className={h.cls} strokeDasharray={h.dash}
        />
      ))}
      {garland && <path d={garland} fill="none" stroke={P.ink} strokeWidth={0.6} opacity={0.75} />}
      {bulbs.map((b, i) => <circle key={i} className={b.b ? 'hv-bulb hv-bulb-b' : 'hv-bulb'} cx={b.x} cy={b.y} r={1.25} fill={b.c} />)}
      {st === 5 && (
        <g>
          <path d={`M${r1(art.flag[0])} ${r1(art.flag[1])} V${r1(art.flag[1] - 12)}`} stroke={P.metal} strokeWidth={1.2} strokeLinecap="round" />
          <path className="hv-flag" d={`M${r1(art.flag[0])} ${r1(art.flag[1] - 12)} l9 3.2 l-9 3.2 Z`} fill={P.gold} />
          <circle cx={r1(art.flag[0])} cy={r1(art.flag[1] - 12.6)} r={1.1} fill={P.gold} />
        </g>
      )}
      {smoke && live && art.smoke && (
        <g>
          <circle className="hv-smoke" cx={r1(art.smoke[0])} cy={r1(art.smoke[1] - 1.6)} r={2.6} fill={P.smoke} opacity={0.5} />
          <circle className="hv-smoke hv-smoke-2" cx={r1(art.smoke[0] + 1)} cy={r1(art.smoke[1] - 3.6)} r={3} fill={P.smoke} opacity={0.42} />
          <circle className="hv-smoke hv-smoke-3" cx={r1(art.smoke[0] - 0.6)} cy={r1(art.smoke[1] - 5.6)} r={2.4} fill={P.smoke} opacity={0.34} />
        </g>
      )}
      {sleeping && live && (
        <g fill={P.zzz} fontWeight={700} fontFamily="system-ui, sans-serif">
          <text className="hv-zzz" x={r1(zx + 5)} y={r1(top[1] - 3)} fontSize={6}>z</text>
          <text className="hv-zzz hv-zzz-2" x={r1(zx + 10)} y={r1(top[1] - 9)} fontSize={7.5}>z</text>
          <text className="hv-zzz hv-zzz-3" x={r1(zx + 16)} y={r1(top[1] - 16)} fontSize={9}>z</text>
        </g>
      )}
    </svg>
  )
}

/** Дом человека: стиль × стадия. React.memo — домов на карте десятки. */
export const HouseVariant = memo(HouseVariantImpl)
export default HouseVariant
