/**
 * «Игра» (04.12.2026): здание-этап бизнеса — перенос один в один из макета Building.dc.html
 * (viewBox 120×120, изометрия 2:1, те же пути и цвета) плюс то, что страницы макета рисуют
 * вокруг здания в тех же координатах:
 *  - lot      — участок-плита под зданием (Buildings.dc.html: каталог зданий, правила);
 *  - warm     — тёплое пятно света на земле (Town / CeoTown / MainCity, у зданий, где работают);
 *  - goldGlow — золотое свечение «построено» (CeoTown, приоритет недели готов);
 *  - crane    — «строится»: башенный кран рядом, позади здания (Town; на телефоне — толще, MobileTown);
 *  - scaffold — «строится»: леса и кран поверх здания (CeoTown, приоритет недели в работе).
 *
 * Уровень 1–5: высота (этажи до 3), флажок с ур. 3, золотая отделка и шар (ур. 4) / звезда (ур. 5).
 * lit — свет в окнах (работают люди; без людей окна тёмные), late — оранжевый флажок «!»,
 * ready — «можно улучшить»: золотое свечение и стрелка, smoke — дым из трубы (смена открыта),
 * chimney — труба без дыма. Тени — отдельные эллипсы, без CSS-фильтров; градиенты — в <defs>
 * с id из useId (много копий на странице не делят заливку).
 *
 * Пропсы — надмножество components/game/Building.tsx (новые по умолчанию выключены):
 * старый Building можно заменить без правок у вызывающих.
 */
import { memo, useId, useMemo, type CSSProperties } from 'react'
import type { BuildingKind } from '@/types/game'
import './art.css'

export interface BuildingArtProps {
  /** Рисунок здания. По умолчанию studio. */
  kind?: BuildingKind
  /** Цвет крыши и деталей (#RRGGBB или #RGB). По умолчанию #2DD4BF. */
  color?: string
  /** Уровень 1–5. По умолчанию 3. */
  level?: number
  /** Свет в окнах — внутри работают. false — «стоит», окна тёмные. По умолчанию true. */
  lit?: boolean
  /** Есть просрочка — оранжевый флажок с «!». */
  late?: boolean
  /** Можно улучшить — свечение и стрелка вверх. */
  ready?: boolean
  /** Ночные цвета (тёмная тема CRM). По умолчанию true. */
  night?: boolean
  /** Сторона в px. По умолчанию 132. */
  size?: number
  /** aria-label; по умолчанию «Студия, уровень 3, работают люди…». */
  label?: string
  /** Дым из трубы («тепло»: смена открыта). Включает трубу. */
  smoke?: boolean
  /** Труба без дыма («холодная»). Без smoke и chimney трубы нет. */
  chimney?: boolean
  className?: string
  /** Добавляется к style корневого <svg> (например, для позиции). */
  style?: CSSProperties

  // ---- то, что макет рисует вокруг здания на страницах (по умолчанию выключено) ----
  /** Участок-плита под зданием (Buildings.dc.html). */
  lot?: boolean
  /** Пустой участок: только плита, без здания (бизнес строится с нуля, ещё нет результата). Включает lot. */
  empty?: boolean
  /** Тёплое пятно света на земле (в Town — у зданий, где работают: warm={lit}). Днём не видно, как в макете. */
  warm?: boolean
  /** Золотое свечение «построено» (CeoTown). */
  goldGlow?: boolean
  /** «Строится»: кран рядом с зданием (Town, MobileTown). */
  crane?: boolean
  /** «Строится»: леса и кран поверх здания (CeoTown). */
  scaffold?: boolean
  /** Фаза качания стрелы крана: '-1.7s' или число секунд. Разная у соседних строек, чтобы не качались хором. */
  craneDelay?: string | number
  /** Толстые линии крана, как в мобильном макете. По умолчанию — у зданий меньше 100 px. */
  thick?: boolean
}

/** Тот же контракт, что у старого Building. */
export type BuildingProps = BuildingArtProps

const KINDS: BuildingKind[] = ['post', 'office', 'library', 'studio', 'workshop', 'tower', 'archive', 'crossroad', 'bank', 'lab', 'hall']
export const BUILDING_NAMES: Record<BuildingKind, string> = {
  post: 'Почта', office: 'Офис', library: 'Библиотека', studio: 'Студия', workshop: 'Мастерская', tower: 'Башня вещания',
  archive: 'Склад', crossroad: 'Развилка', bank: 'Банк', lab: 'Лаборатория', hall: 'Ратуша',
}

type Pt = [number, number]
type P3 = [number, number, number]
type MapFn = (u: number, z: number) => Pt
interface Flag { x: number; y: number; dir: number; len?: number; sc?: number; always?: boolean; wave?: boolean }
interface Chim { p0: number; p1: number; q0: number; q1: number; h: number; zs: (p: number, q: number) => number }
interface Anchors {
  ax: number; top: number; fin: Pt
  flag: Flag | null; late: Flag | null; extraFlags: Flag[]
  glowY: number; shadow: boolean
  gold?: string[]; coin?: string[]; coinMark?: string
  chim?: Chim; bcn?: { at: Pt; color: string }; smokeAt?: Pt
}

const LAYERS = ['g0L', 'g0R', 'g0T', 'wL', 'wR', 'r1M', 'r1A', 'r1B', 'uL', 'uR', 'r2M', 'r2A', 'r2B', 'trim', 'trimD', 'win', 'door',
  'chL', 'chR', 'chT', 'chO', 'acc', 'accD', 'accL', 'water', 'ink', 'cst', 'bcnH', 'bcn', 'gold', 'flag', 'flagW', 'late', 'mark', 'arrow'] as const
type Layer = typeof LAYERS[number]

// ---- цвета ----
const hex = (c: unknown): string | null => {
  if (typeof c !== 'string') return null
  let s = c.trim()
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s)
  if (m3) s = '#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3]
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : null
}
const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a: string, b: string, t: number) => {
  const A1 = rgb(a), B1 = rgb(b)
  return '#' + [0, 1, 2].map((i) => {
    const v = Math.max(0, Math.min(255, Math.round(A1[i] + (B1[i] - A1[i]) * t))).toString(16)
    return v.length < 2 ? '0' + v : v
  }).join('').toUpperCase()
}

// ---- геометрия: изометрия 2:1, основание — ромб L(16,96) F(60,118) R(104,96) B(60,74) ----
// p идёт от B к R, q — от B к L, обе 0…44; z — высота в px.
const r1 = (v: number) => Math.round(v * 10) / 10
const I = (p: number, q: number, z = 0): Pt => [60 + p - q, 74 + (p + q) / 2 - z]
const pt = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
const poly = (pts: Pt[]) => 'M' + pts.map(pt).join(' L') + ' Z'
const IP = (list: P3[]) => poly(list.map((a) => I(a[0], a[1], a[2])))
const rect = (x: number, y: number, w: number, h: number) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
const ell = (cx: number, cy: number, rx: number, ry: number) =>
  'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'
const box = (p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) => ({
  L: IP([[p0, q1, z0], [p1, q1, z0], [p1, q1, z1], [p0, q1, z1]]),
  R: IP([[p1, q0, z0], [p1, q1, z0], [p1, q1, z1], [p1, q0, z1]]),
  T: IP([[p0, q0, z1], [p1, q0, z1], [p1, q1, z1], [p0, q1, z1]]),
})
const wl = (q: number, pa: number, pb: number, za: number, zb: number) => IP([[pa, q, za], [pb, q, za], [pb, q, zb], [pa, q, zb]])
const wr = (p: number, qa: number, qb: number, za: number, zb: number) => IP([[p, qa, za], [p, qb, za], [p, qb, zb], [p, qa, zb]])
const onL = (q: number): MapFn => (u, z) => I(u, q, z)
// дуга окружности в вертикальной плоскости стены (кубические Безье, переносятся проекцией без искажений)
const arcC = (map: MapFn, cu: number, cz: number, r: number, a0: number, a1: number) => {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90))
  const da = (a1 - a0) / n * Math.PI / 180, k = 4 / 3 * Math.tan(da / 4)
  let out = ''
  for (let i = 0; i < n; i++) {
    const t0 = a0 * Math.PI / 180 + i * da, t1 = t0 + da
    const P3: Pt = [cu + r * Math.cos(t1), cz + r * Math.sin(t1)]
    const C1: Pt = [cu + r * Math.cos(t0) - k * r * Math.sin(t0), cz + r * Math.sin(t0) + k * r * Math.cos(t0)]
    const C2: Pt = [P3[0] + k * r * Math.sin(t1), P3[1] - k * r * Math.cos(t1)]
    out += ' C' + pt(map(C1[0], C1[1])) + ' ' + pt(map(C2[0], C2[1])) + ' ' + pt(map(P3[0], P3[1]))
  }
  return out
}
const circW = (map: MapFn, cu: number, cz: number, r: number) => 'M' + pt(map(cu + r, cz)) + arcC(map, cu, cz, r, 0, 360) + ' Z'
const star = (cx: number, cy: number, R: number, r: number) => {
  const pts: Pt[] = []
  for (let i = 0; i < 10; i++) {
    const a = (-90 + i * 36) * Math.PI / 180, rr = i % 2 ? r : R
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)])
  }
  return poly(pts)
}
/** Купол (банк, лаборатория): полуэллипс сверху + нижняя дуга; тень — правая доля. */
const dome = (cx: number, cy: number, drx: number, dh: number) =>
  'M' + r1(cx - drx) + ' ' + r1(cy) + ' A' + drx + ' ' + dh + ' 0 0 1 ' + r1(cx + drx) + ' ' + r1(cy) + ' A' + drx + ' ' + r1(drx / 2) + ' 0 0 1 ' + r1(cx - drx) + ' ' + r1(cy) + ' Z'
const domeShade = (cx: number, cy: number, drx: number, dh: number) =>
  'M' + r1(cx + 0.15 * drx) + ' ' + r1(cy - 0.989 * dh) + ' A' + drx + ' ' + dh + ' 0 0 1 ' + r1(cx + drx) + ' ' + r1(cy) + ' A' + drx + ' ' + r1(drx / 2) + ' 0 0 1 ' + r1(cx + 0.4 * drx) + ' ' + r1(cy + 0.458 * drx) + ' Q' + r1(cx + 0.5 * drx) + ' ' + r1(cy - 0.4 * dh) + ' ' + r1(cx + 0.15 * drx) + ' ' + r1(cy - 0.989 * dh) + ' Z'

/** Перенос renderVals() макета Building.dc.html: пути слоёв, цвета, классы анимации и фазы. */
export function buildingArtVals(pr: BuildingArtProps) {
  const kind: BuildingKind = pr.kind && KINDS.indexOf(pr.kind) >= 0 ? pr.kind : 'studio'
  let L = Math.trunc(Number(pr.level ?? 3))
  // В макете «не число» → 3. Ноль и меньше → 1: страницы макета сами передают «num(level) || 1».
  if (!Number.isFinite(L)) L = 3
  if (L < 1) L = 1
  if (L > 5) L = 5
  const lit = pr.lit ?? true, late = !!pr.late, ready = !!pr.ready, night = pr.night ?? true
  // smoke — дым из трубы («тепло»: смена открыта); chimney — труба без дыма («холодная»). Без них трубы нет.
  const smoke = !!pr.smoke, chimney = smoke || !!pr.chimney
  let size = Math.trunc(Number(pr.size))
  if (!(size > 0)) size = 132
  const f = Math.min(L, 3)

  const color = hex(pr.color) || '#2DD4BF'
  const N = night
  const K = {
    wallL: N ? '#C9C1B2' : '#EFE7D8', wallR: N ? '#A89E8B' : '#D9CFBC',
    stoneL: N ? '#D6CEBF' : '#F4EEE3', stoneR: N ? '#A2998A' : '#D3C8B3', stoneT: N ? '#E2DBCE' : '#FFFCF4',
    trim: N ? '#E6DFD2' : '#FFFCF4', trimD: N ? '#998F7D' : '#CDBFA6',
    paper: N ? '#ECE7DD' : '#FFFDF7', inkD: '#2A3344', water: N ? '#5CC3F0' : '#7DD3FC',
  }
  const F: Record<string, string> = {
    g0L: K.stoneL, g0R: K.stoneR, g0T: K.stoneT, wL: K.wallL, wR: K.wallR,
    r1M: mix(color, '#000000', 0.15), r1A: color, r1B: mix(color, '#000000', 0.3),
    uL: K.wallL, uR: K.wallR,
    r2M: mix(color, '#000000', 0.15), r2A: color, r2B: mix(color, '#000000', 0.3),
    trim: K.trim, trimD: K.trimD,
    win: lit ? '#FCD34D' : (N ? '#2A3140' : '#8FA3B8'),
    door: mix(color, '#1E2430', 0.58), acc: color, accD: K.inkD, accL: K.paper, water: K.water,
    cst: color, flag: mix(color, '#FFFFFF', 0.3),
    chL: N ? '#A0614B' : '#C97B5D', chR: N ? '#7E4A3A' : '#A9604A', chT: N ? '#B8735B' : '#DB9274', chO: N ? '#262B35' : '#3A3F4A',
    smoke: N ? '#C9D3DE' : '#9AA5B3',
    bcn: N ? '#4B5563' : '#94A3B8',
  }

  const S: Partial<Record<Layer, string[]>> = {}
  const add = (k: Layer, d: string) => { (S[k] || (S[k] = [])).push(d) }
  const W = (d: string) => add('win', d)
  // A: ax — центр стрелки, top — верх силуэта под стрелкой, fin — точка для шара/звезды,
  // flag/late — точки флажков {x, y, dir}, glowY — центр свечения
  const A: Anchors = { ax: 60, top: 60, fin: [60, 60], flag: null, late: null, extraFlags: [], glowY: 66, shadow: true }
  let inkW = 1.3
  let i: number, z0: number

  if (kind === 'post') {
    const P0 = 9, P1 = 35, Q0 = 14, Q1 = 31, H = 20 + 12 * (f - 1)
    const b = box(P0, P1, Q0, Q1, 0, H)
    add('wL', b.L); add('wR', b.R)
    const ov = 1.2, rh = 13, ins = 6, qm = (Q0 + Q1) / 2
    const e0: P3 = [P0 - ov, Q1 + ov, H], e1: P3 = [P1 + ov, Q1 + ov, H], e2: P3 = [P1 + ov, Q0 - ov, H]
    const k0: P3 = [P0 + ins, qm, H + rh], k1: P3 = [P1 - ins, qm, H + rh]
    add('r1A', IP([e0, e1, k1, k0]))
    add('r1B', IP([e1, e2, k1]))
    add('door', wl(Q1, 12.5, 17.5, 0, 12))
    W(wl(Q1, 22, 29.5, 4, 10.5))
    W(wr(P1, 17.5, 22, 4, 10.5)); W(wr(P1, 24.5, 29, 4, 10.5))
    for (i = 1; i < f; i++) {
      z0 = 20 + 12 * (i - 1) + 3
      W(wl(Q1, 12, 17.5, z0, z0 + 6.5)); W(wl(Q1, 22, 29.5, z0, z0 + 6.5))
      W(wr(P1, 17.5, 22, z0, z0 + 6.5)); W(wr(P1, 24.5, 29, z0, z0 + 6.5))
    }
    const sl = (pp: number, s: number) => I(pp, Q1 + ov + s * (qm - Q1 - ov), H + s * rh)
    add('accL', poly([sl(16.5, 0.18), sl(27.5, 0.18), sl(27.5, 0.82), sl(16.5, 0.82)]))
    add('ink', 'M' + pt(sl(16.5, 0.82)) + ' L' + pt(sl(22, 0.46)) + ' L' + pt(sl(27.5, 0.82)))
    const mb = box(3, 7, 35.5, 38.5, 6.5, 11.5)
    add('acc', mb.L); add('acc', mb.T); add('door', mb.R)
    add('accD', rect(27.3, 90, 1.5, 5.6))
    const km = I((P0 + P1) / 2, qm, H + rh)
    A.ax = km[0]; A.top = km[1]; A.fin = km
    const kr = I(k1[0], k1[1], k1[2]), kl = I(k0[0], k0[1], k0[2])
    A.flag = { x: kr[0], y: kr[1], dir: 1 }; A.late = { x: kl[0], y: kl[1], dir: -1 }
    A.gold = [IP([[P0 + ins, qm, H + rh], [P1 - ins, qm, H + rh], [P1 - ins, qm + 1.6, H + rh - 1.2], [P0 + ins, qm + 1.6, H + rh - 1.2]])]
    A.chim = {
      p0: 31, p1: 33.5, q0: 20.5, q1: 23, h: 6,
      zs: (p, q) => H + Math.min(rh * (Q1 + ov - q) / (Q1 + ov - qm), rh * (q - Q0 + ov) / (qm - Q0 + ov), rh * (P1 + ov - p) / (ins + ov), rh * (p - P0 + ov) / (ins + ov)),
    }
  } else if (kind === 'office') {
    const rows = Math.min(L + 1, 4), H = 16 + 11 * (rows - 1)
    const b = box(12, 32, 12, 32, 0, H)
    add('wL', b.L); add('wR', b.R)
    const sb = box(11, 33, 11, 33, H, H + 3.5)
    add('r1M', sb.L); add('r1B', sb.R); add('r1A', sb.T)
    const u = box(15, 21, 15, 21, H + 3.5, H + 8)
    add('uL', u.L); add('uR', u.R); add('r2A', u.T)
    F.uL = K.trim; F.uR = K.trimD; F.r2A = K.stoneT
    const cols: Pt[] = [[14.5, 18.5], [20, 24], [25.5, 29.5]]
    add('door', wl(32, 20, 24, 0, 11))
    W(wl(32, 14.5, 18.5, 3.5, 10)); W(wl(32, 25.5, 29.5, 3.5, 10))
    cols.forEach((c) => { W(wr(32, c[0], c[1], 3.5, 10)) })
    for (i = 1; i < rows; i++) {
      const zz = 16 + 11 * (i - 1) + 2.5
      cols.forEach((c) => { W(wl(32, c[0], c[1], zz, zz + 6.5)); W(wr(32, c[0], c[1], zz, zz + 6.5)) })
    }
    const ut = I(18, 18, H + 8)
    A.ax = 60; A.top = I(15, 15, H + 8)[1]; A.fin = ut
    const cr = I(33, 11, H + 3.5), cl = I(11, 33, H + 3.5)
    A.flag = { x: cr[0], y: cr[1], dir: 1 }; A.late = { x: cl[0], y: cl[1], dir: -1 }
    A.gold = [wl(33, 11, 33, H + 1, H + 2.3), wr(33, 11, 33, H + 1, H + 2.3)]
    A.chim = { p0: 26, p1: 29, q0: 13.5, q1: 16.5, h: 7, zs: () => H + 3.5 }
  } else if (kind === 'library' || kind === 'bank') {
    const pl = box(6, 38, 9, 36, 0, 4)
    add('g0L', pl.L); add('g0R', pl.R); add('g0T', pl.T)
    const zb = 4, isBank = kind === 'bank'
    const gH = isBank ? 20 : 22, fH = isBank ? 8 : 9
    const H = gH + fH * (f - 1), zt = zb + H
    const b = box(10, 34, 12, 31.5, zb, zt)
    add('wL', b.L); add('wR', b.R)
    F.wL = mix(K.wallL, K.wallR, 0.55)
    F.uL = K.trim; F.uR = K.trimD; F.accL = K.trim; F.accD = K.trimD
    // колонны портика
    for (const c of [10.8, 17.6, 24.4, 31.2]) {
      add('accL', IP([[c, 34.6, zb], [c + 2.4, 34.6, zb], [c + 2.4, 34.6, zt], [c, 34.6, zt]]))
      add('accD', IP([[c + 2.4, 32.2, zb], [c + 2.4, 34.6, zb], [c + 2.4, 34.6, zt], [c + 2.4, 32.2, zt]]))
    }
    const gaps: Pt[] = [[13.7, 17.1], [20.5, 23.9], [27.3, 30.7]]
    add('door', wl(31.5, 20.5, 23.9, zb, zb + (isBank ? 11 : 12.5)))
    W(wl(31.5, 13.7, 17.1, zb + 4, zb + 12.5)); W(wl(31.5, 27.3, 30.7, zb + 4, zb + 12.5))
    const rq: Pt[] = [[15, 18.5], [21.5, 25], [27.5, 30.5]]
    rq.forEach((c) => { W(wr(34, c[0], c[1], zb + 4, zb + 12.5)) })
    for (i = 1; i < f; i++) {
      const zz = zb + gH + fH * (i - 1) + 1.6
      gaps.forEach((g) => { W(wl(31.5, g[0], g[1], zz, zz + fH - 3.4)) })
      rq.forEach((c) => { W(wr(34, c[0], c[1], zz, zz + fH - 3.4)) })
    }
    if (!isBank) {
      // антаблемент + фронтон с книгой
      const ent = box(9.4, 34.6, 11.4, 35, zt, zt + 3.5)
      add('uL', ent.L); add('uR', ent.R)
      const zr = zt + 3.5, ph = 10, pm = 22
      add('r2A', IP([[9, 35, zr], [35, 35, zr], [pm, 35, zr + ph]]))
      add('r2B', IP([[pm, 35, zr + ph], [pm, 11, zr + ph], [35, 11, zr], [35, 35, zr]]))
      const zi = zr + 1.3
      add('trim', IP([[pm - 9.6, 35, zi], [pm + 9.6, 35, zi], [pm, 35, zi + 7.4]]))
      const zc = zr + 3.3
      add('acc', IP([[pm - 0.4, 35, zc - 1.6], [pm - 4.4, 35, zc - 0.9], [pm - 4.4, 35, zc + 1.7], [pm - 0.4, 35, zc + 1]]))
      add('acc', IP([[pm + 0.4, 35, zc - 1.6], [pm + 4.4, 35, zc - 0.9], [pm + 4.4, 35, zc + 1.7], [pm + 0.4, 35, zc + 1]]))
      const rmid = I(pm, 23, zr + ph)
      A.ax = rmid[0]; A.top = I(pm, 11, zr + ph)[1] + 4; A.fin = I(pm, 35, zr + ph)
      const rb = I(pm, 11, zr + ph), ec = I(9.4, 35, zr)
      A.flag = { x: rb[0], y: rb[1], dir: 1 }; A.late = { x: ec[0], y: ec[1], dir: -1 }
      A.gold = [wl(35, 9.4, 34.6, zt + 1, zt + 2.2), wr(34.6, 11.4, 35, zt + 1, zt + 2.2)]
      A.chim = { p0: 27, p1: 30, q0: 26, q1: 29, h: 6, zs: (p) => zr + ph * (35 - p) / (35 - pm) }
    } else {
      // аттик с монетой + купол
      const at = box(9.4, 34.6, 11.4, 35, zt, zt + 6)
      add('uL', at.L); add('uR', at.R); add('r2M', at.T)
      F.r2M = K.stoneT
      const dc = I(22, 23.2, zt + 6), drx = 11.3, dh = 11, cx = dc[0], cy = dc[1]
      add('r2A', dome(cx, cy, drx, dh))
      add('r2B', domeShade(cx, cy, drx, dh))
      add('ink', 'M' + r1(cx) + ' ' + r1(cy - dh) + ' V' + r1(cy - dh - 4.4))
      add('acc', ell(cx, cy - dh - 6.3, 1.9, 1.9))
      A.coin = [circW(onL(35), 22, zt + 3, 2.6)]
      A.coinMark = circW(onL(35), 22, zt + 3, 1.8) + ' ' + circW(onL(35), 22, zt + 3, 1.05)
      A.ax = cx; A.top = cy - dh - 8.2; A.fin = [cx, cy - dh - 4.4]
      const ar = I(34.6, 11.4, zt + 6), al = I(9.4, 35, zt + 6)
      A.flag = { x: ar[0], y: ar[1], dir: 1 }; A.late = { x: al[0], y: al[1], dir: -1 }
      A.gold = [wl(35, 9.4, 34.6, zt + 0.6, zt + 1.6), wr(34.6, 11.4, 35, zt + 0.6, zt + 1.6)]
      A.chim = { p0: 30, p1: 33, q0: 13, q1: 16, h: 6, zs: () => zt + 6 }
    }
  } else if (kind === 'studio') {
    const H = 25 + 11 * (f - 1)
    const b = box(9, 35, 12, 31, 0, H)
    add('wL', b.L); add('wR', b.R)
    const sb = box(8, 36, 11, 32, H, H + 3)
    add('r1M', sb.L); add('r1B', sb.R); add('r1A', sb.T)
    const lw = onL(31)
    add('acc', circW(lw, 26, 12.5, 8.4))
    add('accD', circW(lw, 26, 12.5, 5.7))
    add('accL', circW(lw, 24.1, 14.4, 1.7))
    add('door', wl(31, 11.5, 16.5, 0, 14))
    W(wr(35, 15, 19.5, 4, 11)); W(wr(35, 23, 27.5, 4, 11))
    for (i = 1; i < f; i++) {
      const zz = 25 + 11 * (i - 1) + 2.5
      ;([[11.5, 15.5], [17.5, 21.5], [23.5, 27.5], [29.5, 33.5]] as Pt[]).forEach((c) => { W(wl(31, c[0], c[1], zz, zz + 6)) })
      ;([[14.5, 18], [20, 23.5], [25.5, 29]] as Pt[]).forEach((c) => { W(wr(35, c[0], c[1], zz, zz + 6)) })
    }
    // прожектор на крыше
    const s0 = I(29, 15, H + 3), sx = s0[0], sy = s0[1]
    add('ink', 'M' + r1(sx - 3.4) + ' ' + r1(sy) + ' L' + r1(sx) + ' ' + r1(sy - 5) + ' L' + r1(sx + 3.4) + ' ' + r1(sy) + ' M' + r1(sx) + ' ' + r1(sy - 5) + ' V' + r1(sy - 8))
    add('accD', rect(sx - 4.5, sy - 14.5, 7.5, 6.5))
    W(poly([[sx + 3, sy - 14], [sx + 6.6, sy - 16], [sx + 6.6, sy - 7], [sx + 3, sy - 9]]))
    A.ax = 60; A.top = I(8, 11, H + 3)[1]; A.fin = I(22, 21.5, H + 3)
    const cr = I(36, 11, H + 3), cl = I(8, 32, H + 3)
    A.flag = { x: cr[0], y: cr[1], dir: 1 }; A.late = { x: cl[0], y: cl[1], dir: -1 }
    A.gold = [wl(32, 8, 36, H + 0.8, H + 2), wr(36, 11, 32, H + 0.8, H + 2)]
    A.chim = { p0: 31, p1: 34, q0: 24, q1: 27, h: 6, zs: () => H + 3 }
    A.bcn = { at: I(12, 26, H + 3), color: N ? '#FB7185' : '#E11D48' }
  } else if (kind === 'workshop') {
    const P0 = 8, P1 = 36, Q0 = 11, Q1 = 32, n = 3, tw = (P1 - P0) / n, th = 8, H = 21 + 11 * (f - 1)
    const prof: P3[] = [[P0, Q1, 0], [P1, Q1, 0], [P1, Q1, H]]
    for (i = n - 1; i >= 0; i--) {
      const a0 = P0 + i * tw
      prof.push([a0, Q1, H + th])
      if (i > 0) prof.push([a0, Q1, H])
    }
    add('wL', IP(prof))
    add('wR', wr(P1, Q0, Q1, 0, H))
    const gold: string[] = []
    for (i = 0; i < n; i++) {
      const a = P0 + i * tw, bb = a + tw
      add('r1A', IP([[a, Q1, H + th], [bb, Q1, H], [bb, Q0, H], [a, Q0, H + th]]))
      const zs = (pp: number) => H + th * (bb - pp) / tw
      W(IP([[a + 0.9, Q1 - 2.5, zs(a + 0.9)], [a + 3.7, Q1 - 2.5, zs(a + 3.7)], [a + 3.7, Q0 + 2.5, zs(a + 3.7)], [a + 0.9, Q0 + 2.5, zs(a + 0.9)]]))
      gold.push(IP([[a, Q1, H + th], [bb, Q1, H], [bb, Q1, H - 1.4], [a, Q1, H + th - 1.4]]))
    }
    add('door', wl(Q1, 10.5, 17.5, 0, 12))
    W(wl(Q1, 21, 25, 4, 10)); W(wl(Q1, 28, 33, 4, 10))
    W(wr(P1, 14, 18.5, 4, 10)); W(wr(P1, 22.5, 27, 4, 10))
    for (i = 1; i < f; i++) {
      const zz = 21 + 11 * (i - 1) + 2.5
      ;([[10.5, 15], [18, 23], [26, 31]] as Pt[]).forEach((c) => { W(wl(Q1, c[0], c[1], zz, zz + 6)) })
      ;([[13.5, 17.5], [19.5, 23.5], [25.5, 29.5]] as Pt[]).forEach((c) => { W(wr(P1, c[0], c[1], zz, zz + 6)) })
    }
    const t0 = I(P0, Q0, H + th)
    A.ax = 60; A.top = t0[1]; A.fin = I(P0 + tw, (Q0 + Q1) / 2, H + th)
    const fr = I(P0 + 2 * tw, Q0, H + th), fl = I(P0, Q1, H + th)
    A.flag = { x: fr[0], y: fr[1], dir: 1 }; A.late = { x: fl[0], y: fl[1], dir: -1 }
    A.gold = gold
    A.chim = { p0: 31.5, p1: 34.5, q0: 13, q1: 16, h: 6, zs: (p) => H + th * (P1 - p) / tw }
  } else if (kind === 'tower') {
    const pl = box(13, 31, 13, 31, 0, 3)
    add('g0L', pl.L); add('g0R', pl.R); add('g0T', pl.T)
    const Sh = 24 + 8 * (f - 1), zc = 3 + Sh
    const b = box(17, 27, 17, 27, 3, zc)
    add('wL', b.L); add('wR', b.R)
    const cb = box(15, 29, 15, 29, zc, zc + 9)
    add('uL', cb.L); add('uR', cb.R)
    const rs = box(14.4, 29.6, 14.4, 29.6, zc + 9, zc + 11.5)
    add('r2M', rs.L); add('r2B', rs.R); add('r2A', rs.T)
    add('door', wl(27, 20, 24, 3, 12.5))
    for (z0 = 17; z0 + 5 < zc - 1; z0 += 8) W(wl(27, 20.8, 23.2, z0, z0 + 5))
    for (z0 = 8; z0 + 5 < zc - 1; z0 += 8) W(wr(27, 20.8, 23.2, z0, z0 + 5))
    W(wl(29, 16.5, 21, zc + 2.5, zc + 7)); W(wl(29, 23, 27.5, zc + 2.5, zc + 7))
    W(wr(29, 16.5, 21, zc + 2.5, zc + 7)); W(wr(29, 23, 27.5, zc + 2.5, zc + 7))
    const bs = I(22, 22, zc + 11.5), bx = bs[0], by = bs[1], ty = by - 13
    add('ink', 'M' + r1(bx) + ' ' + r1(by) + ' V' + r1(by - 11) + ' M' + r1(bx - 2.6) + ' ' + r1(by - 4) + ' h5.2 M' + r1(bx - 1.8) + ' ' + r1(by - 7.6) + ' h3.6')
    inkW = 1.5
    add('acc', ell(bx, ty, 2.1, 2.1))
    let arcs = ''
    for (const r of [5, 8.6]) {
      const c = Math.cos(40 * Math.PI / 180) * r, s = Math.sin(40 * Math.PI / 180) * r
      arcs += ' M' + r1(bx + c) + ' ' + r1(ty - s) + ' A' + r + ' ' + r + ' 0 0 1 ' + r1(bx + c) + ' ' + r1(ty + s)
      arcs += ' M' + r1(bx - c) + ' ' + r1(ty - s) + ' A' + r + ' ' + r + ' 0 0 0 ' + r1(bx - c) + ' ' + r1(ty + s)
    }
    add('cst', arcs.trim())
    A.ax = bx; A.top = ty - 3.5; A.fin = [bx, ty + 2.2]
    const cr = I(29.6, 14.4, zc + 11.5), cl = I(14.4, 29.6, zc + 11.5)
    A.flag = { x: cr[0], y: cr[1], dir: 1 }; A.late = { x: cl[0], y: cl[1], dir: -1 }
    A.gold = [wl(29, 15, 29, zc + 0.4, zc + 1.6), wr(29, 15, 29, zc + 0.4, zc + 1.6)]
    A.glowY = 64
    A.chim = { p0: 25, p1: 27.5, q0: 16, q1: 18.5, h: 5, zs: () => zc + 11.5 }
  } else if (kind === 'archive') {
    const P0 = 8, P1 = 36, Q0 = 12, Q1 = 32, H = 19 + 11 * (f - 1)
    const hw = (P1 - P0) / 2, rise = 9, R0 = (hw * hw + rise * rise) / (2 * rise), pc = (P0 + P1) / 2, zc = H + rise - R0
    const aR = Math.atan2(H - zc, hw) * 180 / Math.PI, aL = 180 - aR
    const fL = onL(Q1), bL = onL(Q0)
    const arcPt = (map: MapFn, a: number) => map(pc + R0 * Math.cos(a * Math.PI / 180), zc + R0 * Math.sin(a * Math.PI / 180))
    add('wL', 'M' + pt(I(P0, Q1, 0)) + ' L' + pt(I(P1, Q1, 0)) + ' L' + pt(I(P1, Q1, H)) + arcC(fL, pc, zc, R0, aR, aL) + ' Z')
    add('wR', wr(P1, Q0, Q1, 0, H))
    const aS = 68
    add('r1A', 'M' + pt(arcPt(fL, 135)) + arcC(fL, pc, zc, R0, 135, aS) + ' L' + pt(arcPt(bL, aS)) + arcC(bL, pc, zc, R0, aS, 135) + ' Z')
    add('r1B', 'M' + pt(arcPt(fL, aS)) + arcC(fL, pc, zc, R0, aS, aR) + ' L' + pt(arcPt(bL, aR)) + arcC(bL, pc, zc, R0, aR, aS) + ' Z')
    add('door', 'M' + pt(I(17, Q1, 0)) + ' L' + pt(I(27, Q1, 0)) + ' L' + pt(I(27, Q1, 8)) + arcC(fL, 22, 8, 5, 0, 180) + ' Z')
    add('ink', 'M' + pt(I(22, Q1, 0)) + ' L' + pt(I(22, Q1, 12.6)) + ' M' + pt(I(17, Q1, 6.5)) + ' L' + pt(I(27, Q1, 6.5)))
    inkW = 1.1
    add('accL', IP([[19.4, Q1, H + 0.8], [24.6, Q1, H + 0.8], [24.6, Q1, H + 5], [23, Q1, H + 6.6], [19.4, Q1, H + 6.6]]))
    add('ink', 'M' + pt(I(20.4, Q1, H + 4.4)) + ' L' + pt(I(23.4, Q1, H + 4.4)) + ' M' + pt(I(20.4, Q1, H + 2.6)) + ' L' + pt(I(23.6, Q1, H + 2.6)))
    W(wl(Q1, 10, 14, 5, 11)); W(wl(Q1, 30, 34, 5, 11))
    W(wr(P1, 15, 19, 5, 11)); W(wr(P1, 24.5, 28.5, 5, 11))
    for (i = 1; i < f; i++) {
      const zz = 19 + 11 * (i - 1) + 2.5
      ;([[10, 14], [16.5, 20.5], [23.5, 27.5], [30, 34]] as Pt[]).forEach((c) => { W(wl(Q1, c[0], c[1], zz, zz + 5.5)) })
      ;([[14.5, 18.5], [20, 24], [25.5, 29.5]] as Pt[]).forEach((c) => { W(wr(P1, c[0], c[1], zz, zz + 5.5)) })
    }
    const crest = I(pc, (Q0 + Q1) / 2, H + rise)
    A.ax = crest[0]; A.top = crest[1]; A.fin = crest
    const fb = arcPt(bL, 60), ff = arcPt(fL, 146)
    A.flag = { x: fb[0], y: fb[1], dir: 1 }; A.late = { x: ff[0], y: ff[1], dir: -1 }
    A.gold = [wl(Q1, P0, P1, H - 1.8, H - 0.6), wr(P1, Q0, Q1, H - 1.8, H - 0.6)]
    A.chim = { p0: 30, p1: 33, q0: 20, q1: 23, h: 5.5, zs: (p) => zc + Math.sqrt(Math.max(0, R0 * R0 - (p - pc) * (p - pc))) }
  } else if (kind === 'crossroad') {
    F.g0T = N ? '#465063' : '#E9E3D6'; F.g0L = N ? '#2B3342' : '#C7CDD5'
    add('g0L', ell(60, 98.4, 43, 21.5))
    add('g0T', ell(60, 96, 43, 21.5))
    add('g0R', ell(60, 96, 30, 15))
    F.g0R = N ? '#4E596D' : '#F1ECE1'
    // фонтан: до трёх чаш по уровню
    const fx = 44, tiers: P3[] = [[95, 15, 4], [85.5, 7.6, 2], [78, 4.2, 1.5]]
    let prevY = 0
    for (let j = 0; j < f; j++) {
      const ty = tiers[j][0], rx = tiers[j][1], bh = tiers[j][2]
      if (j > 0) add('trim', rect(fx - (j === 1 ? 1.3 : 0.9), ty, j === 1 ? 2.6 : 1.8, prevY - ty))
      add('trim', ell(fx, ty, rx, rx / 2))
      add('trimD', 'M' + r1(fx - rx) + ' ' + r1(ty) + ' A' + rx + ' ' + r1(rx / 2) + ' 0 0 0 ' + r1(fx + rx) + ' ' + r1(ty) + ' v' + bh + ' A' + rx + ' ' + r1(rx / 2) + ' 0 0 1 ' + r1(fx - rx) + ' ' + r1(ty + bh) + ' Z')
      add('water', ell(fx, ty + 0.3, rx * 0.78, rx * 0.39))
      prevY = ty
    }
    const tt = tiers[f - 1], trx = tt[1]
    add('water', 'M' + fx + ' ' + r1(tt[0] - 10) + ' q2.4 4.4 0 6.4 q-2.4 -2 0 -6.4 Z')
    F.cst = K.water
    add('cst', 'M' + fx + ' ' + r1(tt[0] - 4.5) + ' q' + r1(-trx * 0.5) + ' -3.2 ' + r1(-trx * 0.72) + ' 4.2 M' + fx + ' ' + r1(tt[0] - 4.5) + ' q' + r1(trx * 0.5) + ' -3.2 ' + r1(trx * 0.72) + ' 4.2')
    // указатель
    const pp = 30, pq = 14, base = I(pp, pq, 0)
    F.door = '#3A4252'
    add('door', rect(base[0] - 1.1, base[1] - 39, 2.2, 39))
    add('acc', IP([[pp, 13, 30], [pp, 25, 30], [pp, 27.6, 32.75], [pp, 25, 35.5], [pp, 13, 35.5]]))
    add('accL', IP([[29, pq, 22], [41, pq, 22], [43.6, pq, 24.75], [41, pq, 27.5], [29, pq, 22 + 5.5]]))
    const lx = base[0], ly = base[1] - 39
    W(rect(lx - 2.4, ly - 6.4, 4.8, 6))
    add('accD', poly([[lx - 3.4, ly - 6.4], [lx + 3.4, ly - 6.4], [lx, ly - 9.8]]))
    add('accD', rect(lx - 2.8, ly - 0.6, 5.6, 1.2))
    add('ink', 'M' + pt(I(pp, 22.6, 33.3)) + ' L' + pt(I(pp, 20.8, 31.5)) + ' L' + pt(I(pp, 17, 34.9)))
    add('ink', 'M' + pt(I(33.4, pq, 23.3)) + ' L' + pt(I(36.6, pq, 26.3)) + ' M' + pt(I(33.4, pq, 26.3)) + ' L' + pt(I(36.6, pq, 23.3)))
    inkW = 1.6
    A.ax = 50; A.top = 54; A.fin = [lx, ly - 9.8]
    A.flag = { x: 22, y: 97, dir: 1, len: 15 }; A.late = { x: lx, y: ly - 9.8, dir: -1 }
    A.gold = ['M' + (fx - 15) + ' 96.6 A15 7.5 0 0 0 ' + (fx + 15) + ' 96.6 v1.4 A15 7.5 0 0 1 ' + (fx - 15) + ' 98 Z']
    A.glowY = 80; A.shadow = false
    A.smokeAt = [lx, ly - 10.6]
  } else if (kind === 'lab') {
    const H = 23 + 11 * (f - 1)
    const b = box(15, 36, 10, 29, 0, H)
    add('wL', b.L); add('wR', b.R)
    const sb = box(14, 37, 9, 30, H, H + 3)
    add('r1M', sb.L); add('r1B', sb.R); add('r1A', sb.T)
    const dcp = I(28, 16, H + 3), dx = dcp[0], dy = dcp[1], drx = 8.5, dh = 8.5
    add('trim', dome(dx, dy, drx, dh))
    add('trimD', domeShade(dx, dy, drx, dh))
    add('accD', 'M' + r1(dx + 0.6) + ' ' + r1(dy + 1.6) + ' V' + r1(dy - dh + 1.2) + ' h2.6 V' + r1(dy + 1.1) + ' Z')
    // колба
    const fx = 28, fb = 99
    const glass = 'M' + r1(fx - 2.6) + ' ' + r1(fb - 24.9) + ' h5.2 v7.5 l7.6 14.8 q1.2 2.6 -1.4 2.6 h-17.6 q-2.6 0 -1.4 -2.6 l7.6 -14.8 Z'
    add('trim', glass)
    add('trim', rect(fx - 3.6, fb - 26.4, 7.2, 1.8))
    add('acc', 'M' + r1(fx - 6.1) + ' ' + r1(fb - 10.5) + ' h12.2 L' + r1(fx + 10.2) + ' ' + r1(fb - 2.6) + ' q1.2 2.6 -1.4 2.6 h-17.6 q-2.6 0 -1.4 -2.6 Z')
    add('accL', ell(fx - 2, fb - 5.5, 1.4, 1.4)); add('accL', ell(fx + 2.6, fb - 7.8, 1, 1))
    add('accL', ell(fx + 1.2, fb - 29.6, 1.3, 1.3)); add('accL', ell(fx - 1, fb - 33.6, 0.9, 0.9))
    add('ink', glass)
    inkW = 1.1
    add('door', wl(29, 18, 22.5, 0, 13))
    W(wl(29, 25.5, 29.5, 4, 10.5)); W(wl(29, 31, 35, 4, 10.5))
    const rqs: Pt[] = [[12.5, 16.5], [18.5, 22.5], [24.5, 28]]
    rqs.forEach((c) => { W(wr(36, c[0], c[1], 4, 10.5)) })
    for (i = 1; i < f; i++) {
      const zz = 23 + 11 * (i - 1) + 2.5
      ;([[17.5, 21.5], [23.5, 27.5], [29.5, 33.5]] as Pt[]).forEach((c) => { W(wl(29, c[0], c[1], zz, zz + 6)) })
      rqs.forEach((c) => { W(wr(36, c[0], c[1], zz, zz + 6)) })
    }
    A.ax = dx; A.top = dy - dh; A.fin = [dx, dy - dh]
    const cr = I(37, 9, H + 3), cl = I(14, 30, H + 3)
    A.flag = { x: cr[0], y: cr[1], dir: 1 }; A.late = { x: cl[0], y: cl[1], dir: -1 }
    A.gold = [wl(30, 14, 37, H + 0.7, H + 1.9), wr(37, 9, 30, H + 0.7, H + 1.9)]
    A.chim = { p0: 33.5, p1: 36.5, q0: 26, q1: 29, h: 6, zs: () => H + 3 }
    A.bcn = { at: I(18, 25, H + 3), color: N ? '#5EEAD4' : '#0D9488' }
  } else {
    // hall — ратуша: крыло с вальмовой крышей + башня с часами и флагом
    const P0 = 6, P1 = 38, Q0 = 14, Q1 = 29, H = 19 + 8 * (f - 1), zT = H + 14
    const b = box(P0, P1, Q0, Q1, 0, H)
    add('wL', b.L); add('wR', b.R)
    const rh = 10, qm = (Q0 + Q1) / 2, ins = 5
    const e0: P3 = [P0, Q1, H], e1: P3 = [P1, Q1, H], e2: P3 = [P1, Q0, H], k0: P3 = [P0 + ins, qm, H + rh], k1: P3 = [P1 - ins, qm, H + rh]
    add('r1A', IP([e0, e1, k1, k0]))
    add('r1B', IP([e1, e2, k1]))
    const tq0 = 25, tq1 = 32, tp0 = 18, tp1 = 26
    const zroof = H + rh * (Q1 - tq0) / (Q1 - qm)
    add('uL', IP([[tp0, tq1, 0], [tp1, tq1, 0], [tp1, tq1, zT], [tp0, tq1, zT]]))
    add('uR', IP([[tp1, tq1, 0], [tp1, Q1, 0], [tp1, Q1, H], [tp1, tq0, zroof], [tp1, tq0, zT], [tp1, tq1, zT]]))
    const ap: P3 = [22, 28.5, zT + 9]
    add('r2A', IP([[tp0 - 0.6, tq1 + 0.6, zT], [tp1 + 0.6, tq1 + 0.6, zT], ap]))
    add('r2B', IP([[tp1 + 0.6, tq1 + 0.6, zT], [tp1 + 0.6, tq0 - 0.6, zT], ap]))
    const cw = onL(tq1)
    add('acc', circW(cw, 22, zT - 5.5, 3.4))
    add('accL', circW(cw, 22, zT - 5.5, 2.6))
    add('ink', 'M' + pt(I(22, tq1, zT - 5.5)) + ' L' + pt(I(22, tq1, zT - 3.4)) + ' M' + pt(I(22, tq1, zT - 5.5)) + ' L' + pt(I(23.6, tq1, zT - 6.3)))
    inkW = 1
    add('door', 'M' + pt(I(19.6, tq1, 0)) + ' L' + pt(I(24.4, tq1, 0)) + ' L' + pt(I(24.4, tq1, 6.5)) + arcC(cw, 22, 6.5, 2.4, 0, 180) + ' Z')
    W(wl(Q1, 7.8, 10.8, 4, 11)); W(wl(Q1, 12.4, 15.4, 4, 11))
    W(wl(Q1, 28, 31.5, 4, 11)); W(wl(Q1, 33.5, 37, 4, 11))
    W(wr(P1, 16.5, 20, 4, 11)); W(wr(P1, 22.5, 26, 4, 11))
    for (i = 1; i < f; i++) {
      const zz = 19 + 8 * (i - 1) + 1.5
      ;([[7.8, 10.8], [12.4, 15.4], [28, 31.5], [33.5, 37]] as Pt[]).forEach((c) => { W(wl(Q1, c[0], c[1], zz, zz + 5)) })
      ;([[16.5, 20], [22.5, 26]] as Pt[]).forEach((c) => { W(wr(P1, c[0], c[1], zz, zz + 5)) })
      W(wl(tq1, 20.7, 23.3, zz, zz + 5))
    }
    const apS = I(ap[0], ap[1], ap[2])
    A.ax = apS[0]; A.top = apS[1] - 10; A.fin = [apS[0], apS[1] - 10]
    A.flag = { x: apS[0], y: apS[1], dir: 1, len: 10, always: true, wave: true }
    A.chim = {
      p0: 24.5, p1: 27.5, q0: 18.5, q1: 21.5, h: 6,
      zs: (p, q) => H + Math.min(rh * (Q1 - q) / (Q1 - qm), rh * (q - Q0) / (qm - Q0), rh * (P1 - p) / ins, rh * (p - P0) / ins),
    }
    const bl = I(tp0 - 0.6, tq1 + 0.6, zT)
    A.late = { x: bl[0], y: bl[1], dir: -1 }
    if (L >= 3) {
      const kl = I(k0[0], k0[1], k0[2]), kr = I(k1[0], k1[1], k1[2])
      A.extraFlags = [{ x: kl[0], y: kl[1], dir: -1, len: 7, sc: 0.72 }, { x: kr[0], y: kr[1], dir: 1, len: 7, sc: 0.72 }]
    }
    A.gold = [circW(cw, 22, zT - 5.5, 3.4) + ' ' + circW(cw, 22, zT - 5.5, 2.6), wl(Q1, P0, tp0, H - 1.6, H - 0.4), wl(Q1, tp1, P1, H - 1.6, H - 0.4), wr(P1, Q0, Q1, H - 1.6, H - 0.4)]
    A.glowY = 70
  }

  // ---- флажки, золото, стрелка ----
  const flagShape = (fl: Flag) => {
    const len = fl.len || 12, sc = fl.sc || 1, x = fl.x, y = fl.y - len, d = fl.dir
    add('ink', 'M' + r1(x) + ' ' + r1(fl.y) + ' V' + r1(y))
    add(fl.wave && d > 0 ? 'flagW' : 'flag', poly([[x, y], [x + d * 10.5 * sc, y], [x + d * 8 * sc, y + 3.3 * sc], [x + d * 10.5 * sc, y + 6.6 * sc], [x, y + 6.6 * sc]]))
    return y
  }
  let topY = A.top
  if (A.flag && (L >= 3 || A.flag.always)) {
    const fy = flagShape(A.flag)
    if (Math.abs(A.flag.x - A.ax) < 9) topY = Math.min(topY, fy)
  }
  A.extraFlags.forEach((fl) => { flagShape(fl) })
  if (L >= 4) {
    ;(A.gold || []).forEach((g) => { add('gold', g) })
    if (L === 4) add('gold', ell(A.fin[0], A.fin[1] - 2.3, 2.3, 2.3))
    else add('gold', star(A.fin[0], A.fin[1] - 4.6, 5.2, 2.2))
    if (Math.abs(A.fin[0] - A.ax) < 10) topY = Math.min(topY, A.fin[1] - (L === 4 ? 4.6 : 9.8))
  }
  if (A.coin) { add('gold', A.coin[0]); add('mark', A.coinMark as string) }
  if (late && A.late) {
    const lx = A.late.x, ly = A.late.y, ld = A.late.dir, fx0 = ld < 0 ? lx - 12 : lx
    add('ink', 'M' + r1(lx) + ' ' + r1(ly) + ' V' + r1(ly - 14))
    add('late', rect(fx0, ly - 14, 12, 9))
    add('mark', rect(fx0 + 5.1, ly - 12.6, 1.8, 4.3) + ' ' + rect(fx0 + 5.1, ly - 7.4, 1.8, 1.7))
  }
  // ---- труба и дым ----
  const chim = (c: Chim): Pt => {
    const n = 4, zs = c.zs, Lp: P3[] = [], Rp: P3[] = []
    let zmax = -1e9
    ;([[c.p0, c.q0], [c.p1, c.q0], [c.p1, c.q1], [c.p0, c.q1]] as Pt[]).forEach((a) => { zmax = Math.max(zmax, zs(a[0], a[1])) })
    const zt = zmax + c.h, m = 0.65
    for (let k = 0; k <= n; k++) { const pp = c.p0 + (c.p1 - c.p0) * k / n; Lp.push([pp, c.q1, zs(pp, c.q1)]) }
    Lp.push([c.p1, c.q1, zt], [c.p0, c.q1, zt])
    for (let k = 0; k <= n; k++) { const qq = c.q1 + (c.q0 - c.q1) * k / n; Rp.push([c.p1, qq, zs(c.p1, qq)]) }
    Rp.push([c.p1, c.q0, zt], [c.p1, c.q1, zt])
    add('chL', IP(Lp)); add('chR', IP(Rp))
    add('chT', IP([[c.p0, c.q0, zt], [c.p1, c.q0, zt], [c.p1, c.q1, zt], [c.p0, c.q1, zt]]))
    add('chO', IP([[c.p0 + m, c.q0 + m, zt], [c.p1 - m, c.q0 + m, zt], [c.p1 - m, c.q1 - m, zt], [c.p0 + m, c.q1 - m, zt]]))
    return I((c.p0 + c.p1) / 2, (c.q0 + c.q1) / 2, zt)
  }
  let smokeAt: Pt | null = null
  if (chimney && A.chim) smokeAt = chim(A.chim)
  else if (A.smokeAt) smokeAt = A.smokeAt
  // своя фаза у каждого здания, чтобы окна, дым и огоньки по городку не мигали хором
  let seed = 0
  const key = kind + color + L
  for (i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) % 9973
  const phase = (period: number) => '-' + (Math.round((seed % 97) / 97 * period * 100) / 100) + 's'
  const sOn = !!(smoke && smokeAt)
  const sx = sOn ? smokeAt![0] : 0, sy = sOn ? smokeAt![1] : 0, sph = (seed % 89) / 89 * 3.2
  // только отрицательные задержки: клуб сразу в движении, без «застывшего» кадра при загрузке
  const sd = (k: number) => { let t = (k * 1.05 - sph) % 3.2; if (t > 0) t -= 3.2; return (Math.round(t * 100) / 100) + 's' }
  const smokePuffs = sOn
    ? [
      { cls: 'ga-smoke', x: r1(sx), y: r1(sy - 1.6), r: 2.6, op: 0.5, delay: sd(0) },
      { cls: 'ga-smoke ga-smoke-2', x: r1(sx + 1), y: r1(sy - 3.6), r: 3, op: 0.42, delay: sd(1) },
      { cls: 'ga-smoke ga-smoke-3', x: r1(sx - 0.6), y: r1(sy - 5.6), r: 2.4, op: 0.34, delay: sd(2) },
    ]
    : []
  // ---- огонёк на крыше студии и лаборатории: мигает, когда внутри работают ----
  if (A.bcn) {
    const bx0 = A.bcn.at[0], by0 = A.bcn.at[1]
    add('accD', poly([[bx0 - 2.2, by0], [bx0, by0 - 1.1], [bx0 + 2.2, by0], [bx0, by0 + 1.1]]))
    add('ink', 'M' + r1(bx0) + ' ' + r1(by0) + ' V' + r1(by0 - 5))
    add('bcn', ell(bx0, by0 - 6.4, 1.8, 1.8))
    if (lit) { add('bcnH', ell(bx0, by0 - 6.4, 3.8, 3.8)); F.bcn = A.bcn.color }
  }

  const ab = Math.max(18, topY - 2.5), ax = A.ax
  if (ready) add('arrow', poly([[ax, ab - 14], [ax + 8, ab - 6.5], [ax + 3.6, ab - 6.5], [ax + 3.6, ab], [ax - 3.6, ab], [ax - 3.6, ab - 6.5], [ax - 8, ab - 6.5]]))

  const gy = A.glowY, gx = 60
  const gmax = Math.max(0, Math.min(gx - 2, 118 - gx, gy - 2, 118 - gy))
  const d = {} as Record<Layer, string | null>
  LAYERS.forEach((k) => { d[k] = S[k] && S[k]!.length ? S[k]!.join(' ') : null })
  const building = !!(pr.crane || pr.scaffold)
  const label = pr.label || (BUILDING_NAMES[kind] + ', уровень ' + L + (lit ? ', работают люди' : '') + (smoke ? ', смена открыта' : '') +
    (late ? ', есть просрочка' : '') + (ready ? ', можно улучшить' : '') + (building ? ', идёт стройка' : ''))
  return {
    label, size, d, c: F, night: N,
    haloW: N ? 5 : 4, haloOp: lit ? (N ? 0.34 : 0.22) : 0,
    inkW,
    ready,
    winClass: lit ? 'ga-win-flicker' : '', winDelay: phase(4.5),
    flagClass: S.flagW ? 'ga-flag' : '',
    bcnClass: A.bcn && lit ? 'ga-npc-act-soft' : '', bcnDelay: phase(1.6),
    smokePuffs,
    glowX: gx, glowY: gy,
    glowR1: Math.min(52, gmax), glowR2: Math.min(41, gmax), glowR3: Math.min(30, gmax),
    shadow: A.shadow, shX: 61, shY: 97.5, shRx: 40, shRy: 20, shOp: N ? 0.32 : 0.16,
  }
}

// ---- рисунки вокруг здания (страницы макета), в координатах viewBox 120 ----
// Страницы ставят их в px при здании 132 px; 1 px там = 120/132 единицы здесь.
const PX = 120 / 132

/** Цвета участка (Buildings.dc.html: --lot-top/-l/-r/-edge). */
const LOT = {
  night: { top: '#243A30', l: '#1A2B24', r: '#14211C', edge: '#2E4A3D' },
  day: { top: '#C6DBB4', l: '#A8C295', r: '#93AE80', edge: '#B5CDA1' },
}
/** Кран рядом со зданием (Town.dc.html: --crane, --crane-2). */
const CRANE = {
  night: { a: '#D9A23A', b: '#8A6A2A' },
  day: { a: '#D08A1A', b: '#9A6512' },
}
/** Леса и кран поверх здания (CeoTown.dc.html: --wood, --wood-d, --crane, --crane-d, --text). */
const SCAF = {
  night: { wood: '#C08A4E', woodD: '#8A6437', crane: '#F2B33D', craneD: '#6B4A12', text: '#F3F5F8' },
  day: { wood: '#A97A45', woodD: '#7A5530', crane: '#E9A825', craneD: '#7A5512', text: '#161E28' },
}

const secs = (v: string | number | undefined) => (typeof v === 'number' ? v + 's' : (v ?? '0s'))

function BuildingArt(props: BuildingArtProps) {
  const { kind, color, level, lit, late, ready, night, size, label, smoke, chimney, crane, scaffold } = props
  // ~500 строк геометрии считаются только при смене пропсов.
  const v = useMemo(
    () => buildingArtVals({ kind, color, level, lit, late, ready, night, size, label, smoke, chimney, crane, scaffold }),
    [kind, color, level, lit, late, ready, night, size, label, smoke, chimney, crane, scaffold],
  )
  // id градиентов уникальны на странице: много зданий не делят заливку; двоеточия из useId — не для url(#…)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const warmId = 'ga-warm-' + uid, goldId = 'ga-gold-' + uid
  const { d, c } = v
  const N = v.night
  // днём тёплого света нет (в макете --warm днём прозрачный)
  const warm = !!props.warm && N
  const goldGlow = !!props.goldGlow
  const thick = props.thick ?? v.size < 100
  const craneDelay = secs(props.craneDelay)
  const lot = N ? LOT.night : LOT.day
  const cr = N ? CRANE.night : CRANE.day
  const sc = N ? SCAF.night : SCAF.day
  const fillLayer = (k: Layer, extra?: { fillRule?: 'evenodd'; className?: string }) =>
    d[k] ? <path d={d[k]!} fill={c[k]} fillRule={extra?.fillRule} className={extra?.className || undefined} /> : null
  return (
    <svg
      role="img"
      aria-label={props.empty ? (props.label ?? 'Пустой участок') : v.label}
      width={v.size}
      height={v.size}
      viewBox="0 0 120 120"
      className={props.className}
      style={{ display: 'block', overflow: 'visible', ...props.style }}
    >
      {(warm || goldGlow) && (
        <defs>
          {/* как radial-gradient(closest-side, цвет, transparent) на эллипсе в макете */}
          {warm && (
            <radialGradient id={warmId}>
              <stop offset="0" stopColor="#FFB85C" stopOpacity="0.22" />
              <stop offset="1" stopColor="#FFB85C" stopOpacity="0" />
            </radialGradient>
          )}
          {goldGlow && (
            <radialGradient id={goldId}>
              <stop offset="0" stopColor={N ? '#FBBF24' : '#FEF3C7'} stopOpacity={N ? 0.16 : 1} />
              <stop offset="1" stopColor={N ? '#FBBF24' : '#FEF3C7'} stopOpacity="0" />
            </radialGradient>
          )}
        </defs>
      )}

      {/* участок-плита (Buildings.dc.html) */}
      {(props.lot || props.empty) && (
        <g>
          <path d="M11 96 L60 120.5 L60 124.5 L11 100 Z" fill={lot.l} />
          <path d="M60 120.5 L109 96 L109 100 L60 124.5 Z" fill={lot.r} />
          <path d="M11 96 L60 71.5 L109 96 L60 120.5 Z" fill={lot.top} stroke={lot.edge} strokeWidth="1" />
        </g>
      )}

      {/* кран рядом, позади здания (Town.dc.html: svg 132×140 на 30 px выше здания; MobileTown — линии толще) */}
      {crane && (
        <svg x="0" y={-30 * PX} width="120" height={140 * PX} viewBox="0 0 132 140" overflow="visible" aria-hidden="true">
          <path d="M22.5 132 L22.5 22 M29.5 132 L29.5 22" fill="none" stroke={cr.a} strokeWidth={thick ? 2.4 : 1.8} strokeLinecap="round" />
          <path d="M22.5 122 L29.5 110 L22.5 98 L29.5 86 L22.5 74 L29.5 62 L22.5 50 L29.5 38 L22.5 26" fill="none" stroke={cr.b} strokeWidth={thick ? 1.6 : 1.2} strokeLinejoin="round" />
          <g className="ga-crane" style={{ transformBox: 'view-box', transformOrigin: '26px 20px', animationDelay: craneDelay }}>
            <path d="M8 20 L100 20 M26 9 L100 19 M26 9 L9 19 M40 20 L45 15.5 M58 20 L62 17 M76 20 L79 18" fill="none" stroke={cr.a} strokeWidth={thick ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" />
            <path d="M6 20 L16 20 L16 27 L6 27 Z" fill={cr.b} />
            <path d="M88 20 L88 44" fill="none" stroke={cr.b} strokeWidth={thick ? 1.6 : 1.1} />
            <path d="M84.5 44 L91.5 44 L91.5 49 L84.5 49 Z" fill={cr.a} />
          </g>
          <path d="M23 20 L33 20 L33 28 L23 28 Z" fill={cr.a} />
        </svg>
      )}

      {/* золотое свечение «построено» (CeoTown: 192×120 от −30,20) */}
      {goldGlow && <ellipse className="ga-bld-glow" cx="60" cy={80 * PX} rx={96 * PX} ry={60 * PX} fill={`url(#${goldId})`} />}
      {/* тёплое пятно света (Town / CeoTown: 220×110 от −44,51) */}
      {warm && <ellipse cx="60" cy={106 * PX} rx={110 * PX} ry={55 * PX} fill={`url(#${warmId})`} />}

      {/* ---- само здание (Building.dc.html); у пустого участка его нет ---- */}
      {!props.empty && (<>
      {v.ready && (
        <g className="ga-bld-glow">
          <circle cx={v.glowX} cy={v.glowY} r={v.glowR1} fill="#FBBF24" opacity="0.1" />
          <circle cx={v.glowX} cy={v.glowY} r={v.glowR2} fill="#FBBF24" opacity="0.14" />
          <circle cx={v.glowX} cy={v.glowY} r={v.glowR3} fill="#FBBF24" opacity="0.2" />
        </g>
      )}
      {v.shadow && <ellipse cx={v.shX} cy={v.shY} rx={v.shRx} ry={v.shRy} fill="#000000" opacity={v.shOp} />}
      {fillLayer('g0L')}
      {fillLayer('g0R')}
      {fillLayer('g0T')}
      {fillLayer('wL')}
      {fillLayer('wR')}
      {fillLayer('r1M')}
      {fillLayer('r1A')}
      {fillLayer('r1B')}
      {fillLayer('uL')}
      {fillLayer('uR')}
      {fillLayer('r2M')}
      {fillLayer('r2A')}
      {fillLayer('r2B')}
      {fillLayer('trim')}
      {fillLayer('trimD')}
      {d.win && v.haloOp > 0 && (
        <g className={v.winClass || undefined} style={{ animationDelay: v.winDelay }}>
          <path d={d.win} fill="none" stroke="#FCD34D" strokeWidth={v.haloW} strokeLinejoin="round" opacity={v.haloOp} />
        </g>
      )}
      {d.win && <path d={d.win} fill={c.win} className={v.winClass || undefined} style={{ animationDelay: v.winDelay }} />}
      {fillLayer('door')}
      {fillLayer('chL')}
      {fillLayer('chR')}
      {fillLayer('chT')}
      {fillLayer('chO')}
      {fillLayer('acc')}
      {fillLayer('accD')}
      {fillLayer('accL')}
      {fillLayer('water')}
      {d.ink && <path d={d.ink} fill="none" stroke="#263041" strokeWidth={v.inkW} strokeLinecap="round" strokeLinejoin="round" />}
      {d.cst && <path d={d.cst} fill="none" stroke={c.cst} strokeWidth="1.6" strokeLinecap="round" />}
      {(d.bcnH || d.bcn) && (
        <g className={v.bcnClass || undefined} style={{ animationDelay: v.bcnDelay }}>
          {d.bcnH && <path d={d.bcnH} fill={c.bcn} fillOpacity="0.35" />}
          {d.bcn && <path d={d.bcn} fill={c.bcn} />}
        </g>
      )}
      {d.gold && <path d={d.gold} fill="#FBBF24" fillRule="evenodd" />}
      {d.flag && <path d={d.flag} fill={c.flag} />}
      {d.flagW && <path d={d.flagW} fill={c.flag} className={v.flagClass || undefined} />}
      {d.late && <path d={d.late} fill="#FB923C" />}
      {d.mark && <path d={d.mark} fill="#1F1206" fillRule="evenodd" />}
      {v.smokePuffs.map((s) => (
        <circle key={s.cls} className={s.cls} cx={s.x} cy={s.y} r={s.r} fill={c.smoke} opacity={s.op} style={{ animationDelay: s.delay }} />
      ))}
      {d.arrow && (
        <g className="ga-bld-float">
          <path d={d.arrow} fill="#FBBF24" stroke="#1F1503" strokeWidth="1.1" strokeLinejoin="round" />
        </g>
      )}

      {/* леса и кран поверх здания (CeoTown.dc.html, тот же viewBox 120) */}
      {scaffold && (
        <g aria-hidden="true">
          <path d="M26 95V43 M38 101V49 M50 107V55 M64 114V62 M76 108V56 M88 102V50 M100 96V44" fill="none" stroke={sc.woodD} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M26 95 L38 85 M38 101 L50 91 M50 107 L64 98 M64 114 L76 92 M76 108 L88 86 M88 102 L100 80 M26 63 L38 85 M38 69 L50 91 M50 75 L64 98 M64 82 L76 92 M76 76 L88 86 M88 70 L100 80" fill="none" stroke={sc.wood} strokeWidth="1" opacity="0.75" />
          <path d="M24 78 L64 98 L102 79 M24 62 L64 82 L102 63 M24 46 L64 66 L102 47" fill="none" stroke={sc.wood} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M106 98 V6 M110 98 V6 M106 90 L110 82 L106 74 L110 66 L106 58 L110 50 L106 42 L110 34 L106 26 L110 18 L106 10" fill="none" stroke={sc.crane} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="102" y="5" width="10" height="8" rx="1.5" fill={sc.craneD} />
          <g className="ga-crane" style={{ transformBox: 'view-box', transformOrigin: '108px 4px', animationDelay: craneDelay }}>
            <path d="M24 4 H124 M30 8 H106 M108 -4 L30 4 M108 -4 L124 4" fill="none" stroke={sc.crane} strokeWidth="1.8" strokeLinecap="round" />
            <rect x="116" y="4" width="9" height="7" rx="1" fill={sc.craneD} />
            <path d="M44 4 V34" fill="none" stroke={sc.text} strokeWidth="0.8" opacity="0.7" />
            <rect x="35" y="34" width="18" height="4.5" rx="1" fill={sc.wood} />
          </g>
        </g>
      )}
      </>)}
    </svg>
  )
}

export default memo(BuildingArt)
