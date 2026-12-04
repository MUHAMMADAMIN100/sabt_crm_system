/**
 * «Мой город» (компьютер) — рисунки и раскладка, перенос из EmployeeTown.dc.html один в один:
 * houseDims (высота дома-проекта; сам рисунок — pages/game/ProjectHouse, тот же houseArt макета),
 * citadelArt (Цитадель на горизонте),
 * mapLayout (свободные места по сетке плоскости, ближние к «якорю» — первыми; прямоугольники
 * спрайтов и табличек не пересекаются и не заходят под панели карты). Чистые функции, без React.
 *
 * Координаты — как в макете: слой 976×830, окно карты начинается с Y = 130 (OY),
 * земля x, y — 0…1520 × 0…1560, экран — iso() из lib/game/iso (та же формула).
 */
import { iso } from '@/lib/game/iso'
import type { House } from '@/types/game'
import { isSales, salesFloors } from './meLogic'

/** Видимое окно сцены (VW × VH макета) и сдвиг слоя по Y. */
export const SCENE_W = 976
export const SCENE_H = 694
export const OY = 130
/** Размер плоскости земли. */
export const PLANE_W = 1520
export const PLANE_H = 1560

type Rect = [number, number, number, number]
const I = (x: number, y: number) => iso(x, y)
const P = (x: number, y: number) => Math.round(x * 10) / 10 + ' ' + Math.round(y * 10) / 10
const quad = (pts: [number, number][]) => 'M' + pts.map((q) => P(q[0], q[1])).join(' L') + ' Z'
const Z = 'M0 0'

// ---------- дом-проект ----------

/** Высота дома: этажей в цели (уровень = месяцев подряд по плану) и высота этажа. */
export function houseDims(h: House): { FH: number; T: number; top: number } {
  const sales = isSales(h)
  const FH = sales ? 11 : 14
  const T = sales ? (salesFloors(h).max || 6) : 1 + Math.min(3, h.level || 0)
  return { FH, T, top: 34 + T * FH + (h.pct >= 100 || h.state === 'done' ? 14 : 0) }
}

// ---------- Цитадель на горизонте ----------

export interface CitadelArt {
  keepL: string; keepR: string; keepT: string; tlL: string; tlR: string; tlT: string; trL: string; trR: string; trT: string
  walls: string; ghost: string; scaf: string; crane: string; hook: string; pole: string; flag: string
}

/** Цитадель «на горизонте» (коробка 240×170, центр острова 120,128). pct — сколько построено (только %). */
export function citadelArt(pct: number): CitadelArt {
  const f = Math.max(0.12, Math.min(1, pct / 100))
  const tower = (cx: number, cy: number, a: number, H: number) => {
    const b = a / 2, h = H * f
    return {
      l: quad([[cx - a, cy], [cx, cy + b], [cx, cy + b - h], [cx - a, cy - h]]),
      r: quad([[cx, cy + b], [cx + a, cy], [cx + a, cy - h], [cx, cy + b - h]]),
      t: quad([[cx - a, cy - h], [cx, cy - b - h], [cx + a, cy - h], [cx, cy + b - h]]),
      g: h < H ? 'M' + P(cx - a, cy - h) + ' L' + P(cx - a, cy - H) + ' M' + P(cx, cy + b - h) + ' L' + P(cx, cy + b - H) + ' M' + P(cx + a, cy - h) + ' L' + P(cx + a, cy - H)
        + ' M' + P(cx - a, cy - H) + ' L' + P(cx, cy - b - H) + ' L' + P(cx + a, cy - H) + ' L' + P(cx, cy + b - H) + ' Z' : '',
      top: cy - H, topBuilt: cy - h,
    }
  }
  const keep = tower(120, 122, 32, 66), tl = tower(66, 128, 14, 88), tr = tower(174, 128, 14, 88)
  const cone = (T: { top: number }, cx: number, a: number) => 'M' + P(cx - a - 2, T.top) + ' L' + P(cx, T.top - 24) + ' L' + P(cx + a + 2, T.top) + ' '
  const ghost = keep.g + ' ' + tl.g + ' ' + tr.g + ' ' + cone(tl, 66, 14) + cone(tr, 174, 14) + 'M120 ' + (keep.top - 16) + ' V' + (keep.top - 44) + ' M120 ' + (keep.top - 44) + ' l16 6 l-16 6'
  const kb = keep.topBuilt
  const scaf = 'M84 ' + (kb + 30) + ' V' + (kb - 14) + ' M120 ' + (kb + 46) + ' V' + (kb - 6) + ' M156 ' + (kb + 30) + ' V' + (kb - 14)
    + ' M84 ' + (kb - 6) + ' L120 ' + (kb + 12) + ' L156 ' + (kb - 6) + ' M84 ' + (kb + 10) + ' L120 ' + (kb + 28) + ' L156 ' + (kb + 10)
  const wallH = 18 * Math.max(0.5, f)
  const walls = quad([[78, 128], [102, 136], [102, 136 - wallH], [78, 128 - wallH]]) + ' ' + quad([[138, 136], [162, 128], [162, 128 - wallH], [138, 136 - wallH]])
  return {
    keepL: keep.l, keepR: keep.r, keepT: keep.t, tlL: tl.l, tlR: tl.r, tlT: tl.t, trL: tr.l, trR: tr.r, trT: tr.t,
    walls, ghost, scaf,
    crane: 'M198 130 V34 M201 130 V34 M198 118 L201 110 M198 100 L201 92 M198 82 L201 74 M198 64 L201 56 M198 46 L201 40 M150 34 H214 M150 38 H201',
    hook: 'M160 38 V' + (kb - 2),
    pole: 'M120 ' + (kb - 4) + ' V' + (kb - 26),
    flag: 'M120 ' + (kb - 26) + ' l14 4.5 l-14 4.5 Z',
  }
}

// ---------- земля ----------

export interface GroundGeo { ground: string; rim: string; grid: string }

/** Ромб земли, берег и сетка (geo макета). */
export function groundGeo(): GroundGeo {
  const C0 = I(0, 0), C1 = I(PLANE_W, 0), C2 = I(PLANE_W, PLANE_H), C3 = I(0, PLANE_H)
  let grid = ''
  for (let gx = 88; gx < PLANE_W; gx += 88) grid += 'M' + I(gx, 0).X + ' ' + I(gx, 0).Y + ' L' + I(gx, PLANE_H).X + ' ' + I(gx, PLANE_H).Y + ' '
  for (let gy = 88; gy < PLANE_H; gy += 88) grid += 'M' + I(0, gy).X + ' ' + I(0, gy).Y + ' L' + I(PLANE_W, gy).X + ' ' + I(PLANE_W, gy).Y + ' '
  return {
    ground: [C0, C1, C2, C3].map((p) => p.X + ',' + p.Y).join(' '),
    rim: 'M' + C3.X + ' ' + C3.Y + ' L' + C0.X + ' ' + C0.Y + ' L' + C1.X + ' ' + C1.Y,
    grid: grid || Z,
  }
}

// ---------- раскладка города ----------

export interface Placed { x: number; y: number; X: number; Y: number; miss?: boolean }
export interface SitePlaced extends Placed { house: string | null; cx: number; cy: number }
export interface TreeSpot { px: number; py: number; x: number; y: number; s: number; h: number; top: number }
export interface LampSpot { px: number; py: number; X: number; Y: number }

export interface TownLayout {
  houses: Record<string, Placed>
  sites: Record<string, SitePlaced>
  goals: Placed[]
  home: Placed
  mon: Placed | null
  fx: Placed
  trees: TreeSpot[]
  lamps: LampSpot[]
  roads: string
  paths: string
}

export interface LayoutInput {
  houses: House[]
  /** Стройки (квесты): к какому дому относятся и «указ» ли (над стройкой свиток). */
  sites: { id: string; houseId: string | null; fromFounder: boolean }[]
  hasStar: boolean
  goals: number
}

/** Раскладка личного города (mapLayout макета). */
export function layoutTown(inp: LayoutInput): TownLayout {
  const VW = SCENE_W, VH = SCENE_H, W = PLANE_W, HH = PLANE_H
  const obst: Rect[] = []
  const hit = (r: Rect) => { for (const o of obst) if (r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]) return true; return false }
  const inView = (r: Rect) => r[0] >= 8 && r[1] >= OY + 2 && r[2] <= VW - 8 && r[3] <= OY + VH - 6
  // панели поверх карты: главный ход, всплывашки, цитадель на горизонте, подпись внизу
  const UI: Rect[] = [[0, OY, 462, OY + 112], [0, OY + 112, 300, OY + 170], [556, OY, VW, OY + 160], [0, OY + VH - 46, 372, OY + VH]]
  UI.forEach((r) => obst.push(r))
  const cands: { x: number; y: number; X: number; Y: number }[] = []
  for (let y = 30; y <= HH - 30; y += 15) for (let x = 30; x <= W - 30; x += 15) {
    const Q = I(x, y)
    if (Q.X > 0 && Q.X < VW && Q.Y > OY + 40 && Q.Y < OY + VH) cands.push({ x, y, X: Q.X, Y: Q.Y })
  }
  const place = (ax: number, ay: number, rectsOf: (X: number, Y: number) => Rect[]): Placed => {
    const list = cands.map((c) => { const dx = c.X - ax, dy = (c.Y - ay) * 1.15; return { c, d: dx * dx + dy * dy } }).sort((a, b) => a.d - b.d)
    for (const it of list) {
      const c = it.c, rs = rectsOf(c.X, c.Y)
      let ok = true
      for (let k = 0; k < rs.length && ok; k++) if (!inView(rs[k]) || hit(rs[k])) ok = false
      if (ok) { rs.forEach((r) => obst.push(r)); return { x: c.x, y: c.y, X: c.X, Y: c.Y } }
    }
    const Q2 = I(400, 300)
    return { x: 400, y: 300, X: Q2.X, Y: Q2.Y, miss: true }
  }
  const out: TownLayout = { houses: {}, sites: {}, goals: [], home: null as unknown as Placed, mon: null, fx: null as unknown as Placed, trees: [], lamps: [], roads: Z, paths: Z }
  // 1) дома-проекты — главное
  const HA: [number, number][] = [[420, 370], [650, 390], [860, 420], [260, 500], [560, 560], [800, 600]]
  inp.houses.forEach((h, i) => {
    const dm = houseDims(h), two = String(h.name).length > 18
    const a = HA[i % HA.length]
    out.houses[h.id] = place(a[0], a[1], (X, Y) => [[X - 46, Y - dm.top, X + 46, Y + 22], [X - 70, Y + 8, X + 70, Y + (two ? 118 : 101)]])
  })
  // 2) стройки-задачи — рядом со своим домом
  const GA: [number, number][] = [[300, 330], [110, 520], [920, 560]]
  inp.sites.forEach((t) => {
    const hp = t.houseId ? out.houses[t.houseId] : null
    const a: [number, number] = hp ? [hp.X + 118, hp.Y + 48] : [600, 450]
    const p = place(a[0], a[1], (X, Y) => {
      const rs: Rect[] = [[X - 46, Y - 82, X + 48, Y + 12], [X - 68, Y + 14, X + 68, Y + 85]]
      if (t.fromFounder) rs.push([X - 62, Y - 128, X + 62, Y - 78])
      return rs
    })
    out.sites[t.id] = { ...p, house: hp ? t.houseId : null, cx: p.X - 70, cy: p.Y }
  })
  // 3) свой дом с «коммуналкой»
  out.home = place(640, 730, (X, Y) => [[X - 70, Y - 88, X + 80, Y + 24], [X - 68, Y + 24, X + 68, Y + 76]])
  // 4) памятник-звезда (если основатель дарил звезду)
  if (inp.hasStar) out.mon = place(860, 740, (X, Y) => [[X - 30, Y - 82, X + 30, Y + 8], [X - 78, Y + 10, X + 78, Y + 74]])
  // 5) цели — второстепенные здания по краям
  for (let i = 0; i < inp.goals; i++) {
    const a = GA[i % GA.length]
    out.goals.push(place(a[0], a[1], (X, Y) => [[X - 28, Y - 54, X + 28, Y + 10], [X - 70, Y + 2, X + 70, Y + 70]]))
  }
  // 6) место для украшения из сундука
  out.fx = place(330, 690, (X, Y) => [[X - 50, Y - 48, X + 50, Y + 20], [X - 62, Y + 22, X + 62, Y + 44]])
  // место для персонажа у каждой стройки (он встаёт у главного хода)
  inp.sites.forEach((t) => {
    const S0 = out.sites[t.id]
    const spots: [number, number][] = [[-70, 0], [72, 0], [-48, 36], [50, 36], [0, 44]]
    for (const sp of spots) {
      const cx = S0.X + sp[0], cy = S0.Y + sp[1], r: Rect = [cx - 20, cy - 74, cx + 20, cy + 4]
      if (inView(r) && !hit(r)) { obst.push(r); S0.cx = cx; S0.cy = cy; break }
    }
  })
  // дороги: свой дом → дома по кругу; цели и стройки — короткие тропинки к ближайшему дому
  const hs = inp.houses.map((h) => out.houses[h.id])
  const segs: Rect[] = []
  const roads: string[] = [], paths: string[] = []
  const road = (A: Placed | null, B: Placed | null, list: string[]) => {
    if (!A || !B) return
    const p1 = I(A.x, A.y), p2 = I(B.x, A.y), p3 = I(B.x, B.y)
    list.push('M ' + p1.X + ' ' + p1.Y + ' L ' + p2.X + ' ' + p2.Y + ' L ' + p3.X + ' ' + p3.Y)
    segs.push([A.x, A.y, B.x, A.y]); segs.push([B.x, A.y, B.x, B.y])
  }
  const chain = [out.home, ...hs]
  for (let ci = 1; ci < chain.length; ci++) road(chain[ci - 1], chain[ci], roads)
  const nearest = (P0: Placed): Placed | null => {
    let best: Placed | null = null, bd = 1e9
    hs.forEach((H0) => { const d = Math.abs(H0.x - P0.x) + Math.abs(H0.y - P0.y); if (d < bd) { bd = d; best = H0 } })
    return best
  }
  out.goals.forEach((G0) => road(nearest(G0), G0, paths))
  inp.sites.forEach((t) => { const S0 = out.sites[t.id]; const H0 = S0.house ? out.houses[S0.house] : nearest(S0); road(H0, S0, paths) })
  out.roads = roads.join(' ') || Z
  out.paths = paths.join(' ') || Z
  const segDist = (x: number, y: number, s: Rect) => {
    const cx = Math.max(Math.min(s[0], s[2]), Math.min(Math.max(s[0], s[2]), x)), cy = Math.max(Math.min(s[1], s[3]), Math.min(Math.max(s[1], s[3]), y))
    return Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy))
  }
  const nearRoad = (x: number, y: number, d: number) => { for (const s of segs) if (segDist(x, y, s) < d) return true; return false }
  // фонари вдоль дорог
  segs.forEach((s, i) => {
    if (i % 2) return
    const len = Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1])
    if (len < 120) return
    ;[0.5, 0.3, 0.7].some((f) => [-26, 26].some((o) => {
      const lx = s[0] + (s[2] - s[0]) * f + (s[1] === s[3] ? 0 : o), ly = s[1] + (s[3] - s[1]) * f + (s[1] === s[3] ? o : 0)
      const Q = I(lx, ly), r: Rect = [Q.X - 9, Q.Y - 36, Q.X + 9, Q.Y + 5]
      if (lx < 10 || ly < 10 || lx > W - 10 || ly > HH - 10 || nearRoad(lx, ly, 14) || !inView(r) || hit(r)) return false
      obst.push(r); out.lamps.push({ px: lx, py: ly, X: Q.X, Y: Q.Y }); return true
    }))
  })
  // деревья
  const tc: (TreeSpot & { r: Rect })[] = []
  for (let ty = 0; ty < 13; ty++) for (let tx = 0; tx < 22; tx++) {
    const hsh = (tx * 73 + ty * 151) % 97, sz = [28, 34, 40][hsh % 3]
    const cx = 28 + tx * 58 + (hsh % 13) - 6, cy = 26 + ty * 56 + ((hsh * 7) % 11) - 5
    if (cx < 20 || cy < 20 || cx > W - 20 || cy > HH - 20 || nearRoad(cx, cy, 30)) continue
    const TP = I(cx, cy), th = Math.round(sz * 1.35), tr: Rect = [TP.X - sz / 2 - 3, TP.Y - th - 3, TP.X + sz / 2 + 3, TP.Y + 6]
    if (!inView(tr) || hit(tr)) continue
    tc.push({ px: cx, py: cy, x: TP.X - sz / 2, y: TP.Y - th, s: sz, h: th, top: Math.round(sz * 0.56), r: tr })
  }
  const pick = (c: TreeSpot & { r: Rect }) => { if (!hit(c.r)) { obst.push(c.r); out.trees.push({ px: c.px, py: c.py, x: c.x, y: c.y, s: c.s, h: c.h, top: c.top }) } }
  if (tc.length <= 16) tc.forEach(pick); else for (let q = 0; q < 16; q++) pick(tc[Math.round(q * (tc.length - 1) / 15)])
  return out
}

/** Путь персонажа (walker макета): от предыдущего дома цепочки к дому стройки и к самой стройке. */
export function walkerRoute(lay: TownLayout, houses: House[], target: SitePlaced | null): { pts: { X: number; Y: number }[] } {
  const chain: Placed[] = [lay.home, ...houses.map((h) => lay.houses[h.id])]
  let B: Placed
  let end: { X: number; Y: number }
  if (target) {
    end = { X: target.cx, Y: target.cy }
    let b: Placed | null = target.house ? lay.houses[target.house] : null
    if (!b) {
      let bd = 1e9
      houses.forEach((h) => { const q = lay.houses[h.id], dd = Math.abs(q.x - target.x) + Math.abs(q.y - target.y); if (dd < bd) { bd = dd; b = q } })
    }
    B = b || lay.home
  } else {
    end = { X: lay.home.X - 96, Y: lay.home.Y + 4 }
    B = lay.home
  }
  const bi = chain.indexOf(B)
  const A = chain[bi > 0 ? bi - 1 : 1] || chain[0]
  const w1 = I(A.x, A.y), w2 = I(B.x, A.y), w3 = I(B.x, B.y)
  return { pts: [w1, w2, w3, end] }
}
