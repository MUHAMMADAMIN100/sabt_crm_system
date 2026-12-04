/**
 * «Мой город» (телефон) — мини-городок 356×250 из MobileEmployee.dc.html, перенос один в один:
 * houseArt (дом-проект 120×120 в геометрии Building), homeArt (свой дом с «коммуналкой»),
 * раскладка: масштаб под окно, таблички над/под домами без наложений, дорожка персонажа,
 * фонари вдоль улицы и деревья в пустых местах. Чистые функции, без React.
 */
import { iso } from '@/lib/game/iso'
import type { House, Utilities } from '@/types/game'
import { STAGE_RU, houseColorAt, isSales, salesFloors } from './meLogic'

export const MINI_W = 356
export const MINI_H = 250

type Pt = [number, number]
type P3 = [number, number, number]
const r1 = (v: number) => Math.round(v * 10) / 10
const I = (p: number, q: number, z = 0): Pt => [60 + p - q, 74 + (p + q) / 2 - z]
const pt = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
const poly = (pts: Pt[]) => 'M' + pts.map(pt).join(' L') + ' Z'
const IP = (list: P3[]) => poly(list.map((a) => I(a[0], a[1], a[2])))
const box = (p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) => ({
  L: IP([[p0, q1, z0], [p1, q1, z0], [p1, q1, z1], [p0, q1, z1]]), R: IP([[p1, q0, z0], [p1, q1, z0], [p1, q1, z1], [p1, q0, z1]]),
  T: IP([[p0, q0, z1], [p1, q0, z1], [p1, q1, z1], [p0, q1, z1]]),
})
const seg = (a: Pt, b: Pt) => 'M' + pt(a) + ' L' + pt(b)
const wl = (q: number, pa: number, pb: number, za: number, zb: number) => IP([[pa, q, za], [pb, q, za], [pb, q, zb], [pa, q, zb]])
const wr = (p: number, qa: number, qb: number, za: number, zb: number) => IP([[p, qa, za], [p, qb, za], [p, qb, zb], [p, qa, zb]])
const ell = (cx: number, cy: number, rx: number, ry: number) => 'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'
const flagAt = (b: Pt, len: number) => { const x = b[0], y = b[1] - len; return { pole: 'M' + r1(x) + ' ' + r1(b[1]) + ' V' + r1(y), flag: poly([[x, y], [x + 9, y], [x + 7, y + 2.8], [x + 9, y + 5.6], [x, y + 5.6]]) } }
const shade = (hx: string, t: number) => '#' + [1, 3, 5].map((i) => {
  const n = Math.max(0, Math.min(255, Math.round(parseInt(hx.slice(i, i + 2), 16) * (1 - t)))).toString(16)
  return n.length < 2 ? '0' + n : n
}).join('').toUpperCase()
const bag = <K extends string>(keys: readonly K[]) => { const o = {} as Record<K, string[]>; keys.forEach((k) => { o[k] = [] }); return o }
const flat = <K extends string>(o: Record<K, string[]>) => { const out = {} as Record<K, string>; (Object.keys(o) as K[]).forEach((k) => { out[k] = o[k].length ? o[k].join(' ') : 'M0 0' }); return out }

const HOUSE_KEYS = ['ghostFill', 'plot', 'pit', 'pitL', 'pitR', 'dirt', 'slabL', 'slabR', 'slabT', 'wL', 'wR', 'wT', 'win', 'roofA', 'roofB', 'ghost', 'wood', 'ink',
  'crane', 'craneThin', 'jib', 'hook', 'cw', 'load', 'flagLate', 'flagRisk', 'flagNew', 'flagTop'] as const
export type MiniHouseArt = Record<typeof HOUSE_KEYS[number], string> & {
  cA: string; cB: string; winFill: string; haloOp: number; lampX: number; lampY: number; jibY: number
  craneCls: string; craneDelay: string; lampR: number; glowR: number; top: number
}

/** Дом-проект: стадия стройки месяца по pct; пунктир — каким дом станет к концу месяца. */
export function miniHouseArt(h: House, color: string, light: boolean, dark: boolean): MiniHouseArt {
  const B = bag(HOUSE_KEYS)
  const add = (k: typeof HOUSE_KEYS[number], d: string) => { B[k].push(d) }
  const lvl = Math.min(5, h.level || 0), Ht = 16 + 6 * lvl, RH = 11, Z0 = 3, A0 = 11, A1 = 33
  const pct = h.pct || 0
  const done = isSales(h) ? h.state === 'done' : (h.stage === 'done' || pct >= 100)
  const stg = done ? 'готов' : STAGE_RU[h.stage]
  const pit = stg === 'котлован'
  const wh = stg === 'фундамент' ? Math.max(2, Ht * 0.16 * Math.min(1, pct / 25))
    : stg === 'стены' ? Ht * (0.16 + 0.84 * Math.min(1, Math.max(0, (pct - 25) / 35)))
      : (stg === 'крыша' || done) ? Ht : 0
  add('plot', IP([[1, 1, 0], [43, 1, 0], [43, 43, 0], [1, 43, 0]]))
  if (pit) {
    add('pit', IP([[9, 9, 0], [35, 9, 0], [35, 35, 0], [9, 35, 0]]))
    add('pitL', IP([[9, 9, 0], [9, 35, 0], [9, 35, -6], [9, 9, -6]]))
    add('pitR', IP([[9, 9, 0], [35, 9, 0], [35, 9, -6], [9, 9, -6]]))
    ;[[9, 35], [35, 35], [35, 9]].forEach((c) => add('ink', seg(I(c[0], c[1], 0), I(c[0], c[1], 6))))
    const m = I(40, 40, 0)
    add('dirt', 'M' + r1(m[0] - 7) + ' ' + r1(m[1]) + ' Q' + r1(m[0]) + ' ' + r1(m[1] - 10) + ' ' + r1(m[0] + 7) + ' ' + r1(m[1]) + ' Z')
  } else {
    const sb = box(9, 35, 9, 35, 0, Z0)
    add('slabL', sb.L); add('slabR', sb.R); add('slabT', sb.T)
  }
  if (wh > 0) {
    const wb = box(A0, A1, A0, A1, Z0, Z0 + wh)
    add('wL', wb.L); add('wR', wb.R)
    if (!(stg === 'крыша' || done)) add('wT', wb.T)
    for (let z = Z0 + 3; z + 5 <= Z0 + wh - 1; z += 8) {
      ;[[14, 18], [20, 24], [26, 30]].forEach((c) => { add('win', wl(A1, c[0], c[1], z, z + 5)); add('win', wr(A1, c[0], c[1], z, z + 5)) })
    }
  }
  const zt = Z0 + Ht
  const ap: P3 = [22, 22, zt + RH]
  if (stg === 'крыша' || done) {
    const f = done ? 1 : Math.max(0.15, Math.min(1, (pct - 60) / 40))
    const lerp = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    const cL: P3 = [A0, A1, zt], cF: P3 = [A1, A1, zt], cR: P3 = [A1, A0, zt], cBk: P3 = [A0, A0, zt]
    add('roofA', IP([cL, cF, lerp(cF, ap, f), lerp(cL, ap, f)]))
    add('roofB', IP([cF, cR, lerp(cR, ap, f), lerp(cF, ap, f)]))
    if (!done) [cL, cF, cR, cBk].forEach((c) => add('ink', seg(I(c[0], c[1], c[2]), I(ap[0], ap[1], ap[2]))))
    if (done && lvl >= 2) { const ft = flagAt(I(ap[0], ap[1], ap[2]), 12); add('ink', ft.pole); add('flagTop', ft.flag) }
  }
  const zs = Z0 + Math.max(wh, 3) + 6
  let lampX = 0, lampY = 0, jibY = 0
  if (!done) {
    const gz = Z0 + wh
    add('ghostFill', IP([[A0, A1, gz], [A1, A1, gz], [A1, A1, zt], [A0, A1, zt]]) + ' ' + IP([[A1, A0, gz], [A1, A1, gz], [A1, A1, zt], [A1, A0, zt]]))
    if (stg !== 'крыша') add('ghostFill', IP([[A0, A1, zt], [A1, A1, zt], ap]) + ' ' + IP([[A1, A1, zt], [A1, A0, zt], ap]))
    ;[[A0, A1], [A1, A1], [A1, A0]].forEach((c) => add('ghost', seg(I(c[0], c[1], gz), I(c[0], c[1], zt))))
    add('ghost', IP([[A0, A1, zt], [A1, A1, zt], [A1, A0, zt], [A0, A0, zt]]))
    if (stg !== 'крыша') [[A0, A1], [A1, A1], [A1, A0]].forEach((c) => add('ghost', seg(I(c[0], c[1], zt), I(ap[0], ap[1], ap[2]))))
    if (!pit) {
      ;[[8, 36], [36, 36], [36, 8]].forEach((c) => add('wood', seg(I(c[0], c[1], 0), I(c[0], c[1], zs))))
      for (let zz = 5; zz <= zs - 1; zz += 6) add('wood', seg(I(8, 36, zz), I(36, 36, zz)) + ' ' + seg(I(36, 36, zz), I(36, 8, zz)))
    }
    const zc = zt + RH + 5, mb = I(42, 4, 0), mt = I(42, 4, zc)
    add('crane', seg(mb, mt))
    let lat = 'M' + r1(mt[0] - 1.6) + ' ' + r1(mb[1])
    for (let yy = mb[1] - 4, sg = 1; yy > mt[1]; yy -= 4, sg = -sg) lat += ' L' + r1(mt[0] + 1.6 * sg) + ' ' + r1(yy)
    add('craneThin', lat)
    const hx = 54, hy = I(22, 22, Z0 + wh + 10)[1]
    add('jib', 'M' + r1(mt[0] + 8) + ' ' + r1(mt[1]) + ' L' + r1(hx - 8) + ' ' + r1(mt[1]))
    add('hook', 'M' + hx + ' ' + r1(mt[1]) + ' V' + r1(hy))
    add('cw', 'M' + r1(mt[0] + 3) + ' ' + r1(mt[1]) + ' h5 v4 h-5 Z')
    add('load', 'M' + r1(hx - 3) + ' ' + r1(hy) + ' h6 v4 h-6 Z')
    lampX = r1(mt[0]); lampY = r1(mt[1] - 2.5); jibY = r1(mt[1])
  }
  const fb = pit ? 6 : done ? zt : zs
  if (h.state === 'late' && !done) { const f1 = flagAt(I(8, 36, pit ? 6 : zs), 11); add('ink', f1.pole); add('flagLate', f1.flag) }
  if (h.risk || h.state === 'risk') { const f2 = flagAt(I(36, 8, fb), 11); add('ink', f2.pole); add('flagRisk', f2.flag) }
  if (h.isNew) { const f3 = flagAt(I(36, 36, fb), 11); add('ink', f3.pole); add('flagNew', f3.flag) }
  const o = flat(B)
  return {
    ...o, cA: color, cB: shade(color, 0.3),
    winFill: light ? 'var(--gm-win)' : 'var(--gm-win-off)', haloOp: light && dark ? 0.35 : 0,
    lampX, lampY, jibY, craneCls: '', craneDelay: '0s', lampR: done ? 0 : 2.2, glowR: done || !dark ? 0 : 9,
    top: done ? zt + RH + (lvl >= 2 ? 12 : 0) : zt + RH + 9,
  }
}

const HOME_KEYS = ['plot', 'garden', 'tufts', 'flowers', 'roofB', 'wL', 'wR', 'win', 'door', 'chimL', 'chimR', 'chimT', 'roofA', 'wellSide', 'wellTop', 'wellIn', 'wellPost', 'wellRoof'] as const
export type MiniHomeArt = Record<typeof HOME_KEYS[number], string> & {
  gFill: string; tuft: string; winFill: string; haloOp: number; waterFill: string; sx: number; sy: number; sr: number; winCls: string; glow: string
}

/** Свой дом: свет = ИИ, вода = Telegram (колодец), тепло = смена (дым из трубы), сад = без переработок. */
export function miniHomeArt(u: Utilities, dark: boolean): MiniHomeArt {
  const light = u.ai === true, water = u.tg === true, heat = u.shift === true, garden = u.rest !== false
  const B = bag(HOME_KEYS)
  const add = (k: typeof HOME_KEYS[number], d: string) => { B[k].push(d) }
  add('plot', IP([[1, 1, 0], [43, 1, 0], [43, 43, 0], [1, 43, 0]]))
  add('garden', IP([[3, 27, 0], [22, 27, 0], [22, 42, 0], [3, 42, 0]]))
  ;[[6, 30], [11.5, 30], [17, 30], [6, 35], [11.5, 35], [17, 35], [6, 40], [11.5, 40], [17, 40]].forEach((c, i) => {
    const g = I(c[0] + (i % 2), c[1], 0)
    add('tufts', garden
      ? 'M' + r1(g[0] - 1.8) + ' ' + r1(g[1] - 3.4) + ' L' + r1(g[0]) + ' ' + r1(g[1]) + ' L' + r1(g[0] + 1.8) + ' ' + r1(g[1] - 3.4) + ' M' + r1(g[0]) + ' ' + r1(g[1]) + ' V' + r1(g[1] - 4.2)
      : 'M' + r1(g[0] - 2.4) + ' ' + r1(g[1] - 0.4) + ' Q' + r1(g[0] - 0.6) + ' ' + r1(g[1] - 3.8) + ' ' + r1(g[0] + 1.8) + ' ' + r1(g[1] - 1.1))
    if (garden && i % 2 === 0) add('flowers', ell(g[0], g[1] - 4.8, 1.4, 1.4))
  })
  add('roofB', IP([[29, 14, 24], [29, 5, 15], [7, 5, 15], [7, 14, 24]]))
  const wb = box(8, 28, 6, 22, 0, 15)
  add('wL', wb.L); add('wR', wb.R)
  add('wR', IP([[28, 22, 15], [28, 6, 15], [28, 14, 24]]))
  add('win', wl(22, 10.5, 14.5, 5, 10.5)); add('win', wl(22, 21.5, 25.5, 5, 10.5))
  add('win', wr(28, 8.5, 12.5, 5, 10.5)); add('win', wr(28, 15.5, 19.5, 5, 10.5)); add('win', wr(28, 12.6, 15.4, 16.5, 19.6))
  add('door', wl(22, 16.5, 19.5, 0, 10))
  const ch = box(21, 24, 8, 11, 16, 29)
  add('chimL', ch.L); add('chimR', ch.R); add('chimT', ch.T)
  add('roofA', IP([[7, 23, 15], [29, 23, 15], [29, 14, 24], [7, 14, 24]]))
  const c0 = I(22.5, 9.5, 29)
  const wc = I(36, 17, 0), rx = 5.6, ry = 2.8, hh = 4
  add('wellSide', 'M' + r1(wc[0] - rx) + ' ' + r1(wc[1]) + ' A' + rx + ' ' + ry + ' 0 0 0 ' + r1(wc[0] + rx) + ' ' + r1(wc[1]) + ' L' + r1(wc[0] + rx) + ' ' + r1(wc[1] - hh) + ' A' + rx + ' ' + ry + ' 0 0 1 ' + r1(wc[0] - rx) + ' ' + r1(wc[1] - hh) + ' Z')
  add('wellTop', ell(wc[0], wc[1] - hh, rx, ry))
  add('wellIn', ell(wc[0], wc[1] - hh, rx - 1.6, ry - 0.8))
  add('wellPost', 'M' + r1(wc[0] - 4.4) + ' ' + r1(wc[1] - hh) + ' V' + r1(wc[1] - 15) + ' M' + r1(wc[0] + 4.4) + ' ' + r1(wc[1] - hh) + ' V' + r1(wc[1] - 15) + ' M' + r1(wc[0] - 4.4) + ' ' + r1(wc[1] - 13) + ' H' + r1(wc[0] + 4.4))
  add('wellRoof', poly([[wc[0] - 7, wc[1] - 14], [wc[0], wc[1] - 19.5], [wc[0] + 7, wc[1] - 14]]))
  const o = flat(B)
  return {
    ...o,
    gFill: garden ? 'var(--gm-garden-on)' : 'var(--gm-garden-off)', tuft: garden ? 'var(--gm-tuft-on)' : 'var(--gm-tuft-off)',
    winFill: light ? 'var(--gm-win)' : 'var(--gm-win-off)', haloOp: light && dark ? 0.35 : 0,
    waterFill: water ? 'var(--gm-water-hi)' : 'var(--gm-pit)', sx: r1(c0[0] + 1), sy: r1(c0[1] - 3), sr: heat ? 3 : 0,
    winCls: light ? 'win-flicker' : '', glow: light && dark ? 'rgba(251,191,36,.22)' : 'transparent',
  }
}

// ---------- раскладка мини-городка ----------

export type MiniSprite =
  | { t: 'h'; key: string; depth: number; left: number; top: number; a: MiniHouseArt; h: House; box: { x: number; y: number; w: number; h: number } }
  | { t: 'tree'; key: string; depth: number; left: number; top: number; w: number; h: number }
  | { t: 'lamp'; key: string; depth: number; left: number; top: number; halo: boolean; delay: string }
  | { t: 'fx'; key: string; depth: number; left: number; top: number; w: number; h: number }
  | { t: 'npc'; key: string; depth: number; w: number; h: number; ax: number; ay: number; bx: number; by: number }

export interface MiniPlate { id: string; x: number; y: number; t1: string; t2: string; tone: 'late' | 'risk' | 'new' | 'ok' | 'slow' }

export interface MiniLayout {
  HS: number
  geo: { cliff: string; ground: string; grid: string; plaza: string; road: string; rw1: number; rw2: number }
  pools: { x: number; y: number; w: number; h: number }[]
  sprites: MiniSprite[]
  plates: MiniPlate[]
}

export interface MiniInput {
  houses: House[]
  light: boolean
  dark: boolean
  /** Дом, у которого стоит персонаж (главный ход); null — первый дом. */
  atHouseId: string | null
  /** Сундук открыт — на площади фонтан. */
  fountain: boolean
  /** Над персонажем часики (опоздание) — выше рамка подписи. */
  late: boolean
  /** Ширина подписи персонажа (по длине имени). */
  captionW: number
}

const HPOS: [number, number][] = [[60, 40], [300, 40], [540, 40], [180, 330], [420, 330], [660, 330], [780, 40], [900, 330]]

export function miniLayout(inp: MiniInput): MiniLayout {
  const CW = MINI_W, CH = MINI_H
  const objs = inp.houses.map((h, i) => {
    const p0 = HPOS[i % HPOS.length]
    const color = houseColorAt(i)
    return { h, i, x: p0[0], y: p0[1], color, art: miniHouseArt(h, color, inp.light, inp.dark), c: { x: 0, y: 0 }, topY: 0, box: { x: 0, y: 0, w: 0, h: 0 } }
  })
  type Obj = typeof objs[number]
  const PLATE = 38, ROAD0 = 251
  const bbAt = (s: number) => {
    const hs = 132 * s
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
    const list: { x: number; y: number; art: { top: number } }[] = objs.length ? objs : [{ x: HPOS[0][0], y: HPOS[0][1], art: { top: 40 } }]
    list.forEach((o) => {
      const a = iso(o.x + 66, o.y + 66), X = a.X * s, Y = a.Y * s
      x0 = Math.min(x0, X - hs * 0.42); x1 = Math.max(x1, X + hs * 0.42)
      const low = o.y > ROAD0
      y0 = Math.min(y0, Y - o.art.top / 120 * hs - (low ? 0 : PLATE)); y1 = Math.max(y1, Y + hs * 0.2 + (low ? PLATE : 0))
    })
    return { x0, x1, y0, y1 }
  }
  let S = 0.62, bb = bbAt(S)
  for (let it = 0; it < 40 && (bb.x1 - bb.x0 > CW - 12 || bb.y1 - bb.y0 > CH - 6); it++) { S *= 0.98; bb = bbAt(S) }
  const HS = Math.round(132 * S)
  const offX = (CW - (bb.x1 - bb.x0)) / 2 - bb.x0, offY = (CH - (bb.y1 - bb.y0)) / 2 - bb.y0
  const SP = (x: number, y: number) => { const a = iso(x, y); return { x: r1(a.X * S + offX), y: r1(a.Y * S + offY) } }
  const line = (pts: { x: number; y: number }[], close?: boolean) => pts.map((q, i) => (i ? 'L ' : 'M ') + q.x + ' ' + q.y).join(' ') + (close ? ' Z' : '')
  const quadG = (x0: number, y0: number, x1: number, y1: number, dy = 0) => line([SP(x0, y0), SP(x1, y0), SP(x1, y1), SP(x0, y1)].map((q) => ({ x: q.x, y: r1(q.y + dy) })), true)
  type Box = { x: number; y: number; w: number; h: number }
  const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const GX0 = -210, GY0 = -60, GX1 = 1000, GY1 = 580, ROADY = ROAD0
  const grid: string[] = []
  for (let gx = -176; gx < GX1; gx += 88) grid.push(line([SP(gx, GY0), SP(gx, GY1)]))
  for (let gy = -44; gy < GY1; gy += 88) grid.push(line([SP(GX0, gy), SP(GX1, gy)]))
  const onLot = (px: number, py: number, m: number) => objs.some((o) => px > o.x - m && px < o.x + 132 + m && py > o.y - m && py < o.y + 132 + m)

  const sprites: MiniSprite[] = [], plates: MiniPlate[] = [], pools: MiniLayout['pools'] = [], boxes: Box[] = []
  objs.forEach((o) => {
    const c = SP(o.x + 66, o.y + 66)
    o.c = c
    o.topY = c.y - o.art.top / 120 * HS
    o.box = { x: c.x - HS * 0.4, y: o.topY, w: HS * 0.8, h: c.y + HS * 0.2 - o.topY }
    boxes.push(o.box)
    sprites.push({ t: 'h', key: 'h' + o.h.id, depth: o.x + o.y + 132, left: r1(c.x - HS / 2), top: r1(c.y - HS * 0.8), a: o.art, h: o.h, box: o.box })
    if (inp.light && o.h.stage !== 'done') pools.push({ x: r1(c.x - HS * 0.6), y: r1(c.y - HS * 0.34), w: r1(HS * 1.2), h: r1(HS * 0.6) })
  })

  // где персонаж: у дома главного хода, иначе у первого
  let at: Obj | undefined = objs[0]
  for (const o of objs) if (inp.atHouseId && o.h.id === inp.atHouseId) at = o
  // кран качается на двух стройках: там, где персонаж, и на самой продвинутой
  let busiest: Obj | undefined
  for (const o of objs) if (o !== at && o.h.stage !== 'done' && o.h.stage !== 'pit' && (!busiest || o.h.pct > busiest.h.pct)) busiest = o
  const cranes: (Obj | undefined)[] = [at, busiest]
  cranes.forEach((o, k) => { if (o && o.h.stage !== 'done') { o.art.craneCls = 'crane'; o.art.craneDelay = k ? '-2.6s' : '0s' } })

  // фонтан — украшение из сундука: первое свободное место на площади
  const FW = Math.round(64 * S), FH = Math.round(FW * 0.9)
  const fSpots: [number, number][] = [[-150, 120], [880, 150], [-160, 241], [700, 520]]
  let fPick: { q: [number, number]; b: Box } | null = null
  for (const q of fSpots) {
    const f = SP(q[0], q[1]), b = { x: f.x - FW / 2, y: f.y - FH * 0.78, w: FW, h: FH }
    if (b.x < 4 || b.x + b.w > CW - 4 || b.y < 4 || b.y + b.h > CH - 4) continue
    if (boxes.some((o) => hit(b, o))) continue
    fPick = { q, b }
    break
  }
  if (fPick) {
    boxes.push(fPick.b)
    if (inp.fountain) sprites.push({ t: 'fx', key: 'fx', depth: fPick.q[0] + fPick.q[1], left: r1(fPick.b.x), top: r1(fPick.b.y), w: FW, h: FH })
  }

  // таблички: имя проекта и «7 из 40»; над домом, иначе под ним
  const placed: Box[] = []
  objs.slice().sort((a, b) => a.c.y - b.c.y).forEach((o) => {
    const t1 = o.h.name
    const t2 = isSales(o.h) ? (() => { const s = salesFloors(o.h); return 'этаж ' + s.floors + ' из ' + s.max })() : o.h.done + ' из ' + o.h.plan
    const w = Math.round(Math.max(7.3 * t1.length + 16, 6.8 * t2.length + 16) + 16), hgt = 36
    const above: Pt = [o.c.x, o.topY - hgt - 2], below: Pt = [o.c.x, o.c.y + HS * 0.2 + 2]
    const cands: Pt[] = [o.y > ROADY ? below : above, o.y > ROADY ? above : below, [o.c.x - 30, o.topY - hgt - 2], [o.c.x + 30, o.topY - hgt - 2],
      [o.c.x - 60, o.topY - hgt + 10], [o.c.x + 60, o.topY - hgt + 10], [o.c.x - 70, o.c.y - hgt / 2], [o.c.x + 70, o.c.y - hgt / 2], [o.c.x, o.topY - hgt - 24]]
    let best: Box | null = null
    for (const cd of cands) {
      const bx = { x: Math.max(4, Math.min(CW - 4 - w, cd[0] - w / 2)), y: cd[1], w, h: hgt }
      if (bx.y < 2 || bx.y + hgt > CH - 2) continue
      if (placed.some((q) => hit(bx, q))) continue
      if (objs.some((q) => q !== o && hit(bx, q.box))) continue
      best = bx
      break
    }
    if (!best) best = { x: Math.max(4, Math.min(CW - 4 - w, o.c.x - w / 2)), y: Math.max(2, o.topY - hgt - 2), w, h: hgt }
    placed.push(best)
    const h = o.h
    const tone: MiniPlate['tone'] = h.state === 'late' ? 'late' : (h.risk || h.state === 'risk') ? 'risk' : h.isNew ? 'new' : (h.state === 'ok' || h.state === 'done') ? 'ok' : 'slow'
    plates.push({ id: h.id, x: r1(best.x), y: r1(best.y), t1, t2, tone })
  })

  // персонаж ходит туда-обратно по дорожке у своей стройки; отрезок — где подпись не наезжает на таблички и дома
  let walkBox: Box | null = null
  if (at) {
    const NPC = 26, NPCW = Math.round(NPC * 40 / 52), cw2 = inp.captionW
    type Walk = { bad: number; wa: { x: number; y: number }; wb: { x: number; y: number }; box: Box; depth: number }
    let bestW: Walk | undefined
    for (const o of objs) {
      const front = o.y < ROADY
      const segs: [Pt, Pt][] = [
        front ? [[o.x + 40, o.y + 162], [o.x + 116, o.y + 162]] : [[o.x + 40, o.y - 30], [o.x + 116, o.y - 30]],
        [[o.x + 156, o.y + 40], [o.x + 156, o.y + 116]],
        [[o.x - 24, o.y + 40], [o.x - 24, o.y + 116]],
        front ? [[o.x + 40, o.y - 24], [o.x + 116, o.y - 24]] : [[o.x + 40, o.y + 158], [o.x + 116, o.y + 158]],
      ]
      for (let k = 0; k < segs.length; k++) {
        const sg = segs[k]
        const wa = SP(sg[0][0], sg[0][1]), wb = SP(sg[1][0], sg[1][1])
        let bad = (o === at ? 0 : 8) + k * 0.5
        for (const f of [0, 0.5, 1]) {
          const px = wa.x + (wb.x - wa.x) * f, py = wa.y + (wb.y - wa.y) * f
          const fig = { x: px - NPCW / 2 - 2, y: py - NPC - (inp.late ? 18 : 2), w: NPCW + 4, h: NPC + (inp.late ? 18 : 2) }
          const cap = { x: px - cw2 / 2, y: py + 2, w: cw2, h: 32 }
          for (const q of placed) { if (hit(cap, q)) bad += 10; if (hit(fig, q)) bad += 6 }
          for (const q of objs) { if (hit(cap, q.box)) bad += q === o ? 2 : 3 }
          if (cap.x < 2 || cap.x + cap.w > CW - 2 || fig.y < 2 || cap.y + cap.h > CH - 2) bad += 6
        }
        const wbx = { x: Math.min(wa.x, wb.x) - cw2 / 2, y: Math.min(wa.y, wb.y) - NPC - (inp.late ? 18 : 2), w: Math.abs(wb.x - wa.x) + cw2, h: Math.abs(wb.y - wa.y) + NPC + (inp.late ? 18 : 2) + 34 }
        if (!bestW || bad < bestW.bad) bestW = { bad, wa, wb, box: wbx, depth: (sg[0][0] + sg[1][0]) / 2 + (sg[0][1] + sg[1][1]) / 2 }
      }
    }
    if (bestW) {
      walkBox = bestW.box
      sprites.push({ t: 'npc', key: 'npc', depth: bestW.depth, w: NPCW, h: NPC, ax: bestW.wa.x, ay: bestW.wa.y, bx: bestW.wb.x, by: bestW.wb.y })
    }
  }
  const allBoxes: Box[] = boxes.concat(placed, walkBox ? [walkBox] : [])

  // фонари вдоль улицы и деревья в пустых местах
  let lampN = 0
  ;[[-120, 222], [160, 222], [420, 222], [690, 222], [930, 222], [40, 262], [300, 262], [560, 262], [820, 262]].forEach((q) => {
    if (onLot(q[0], q[1], 6)) return
    const f = SP(q[0], q[1]), b = { x: f.x - 4, y: f.y - 22, w: 8, h: 22 }
    if (b.x < 2 || b.x > CW - 10 || b.y < 2 || b.y + 22 > CH) return
    if (allBoxes.some((o) => hit(b, o))) return
    lampN++
    sprites.push({ t: 'lamp', key: 'l' + lampN, depth: q[0] + q[1], left: r1(b.x), top: r1(b.y), halo: inp.dark && lampN <= 3, delay: (-lampN * 1.1).toFixed(1) + 's' })
    allBoxes.push(b)
  })
  for (let tx = 0; tx < 14; tx++) {
    for (let ty = 0; ty < 8; ty++) {
      if ((tx * 7 + ty * 13) % 3 === 0) continue
      const px = GX0 + 30 + tx * 90 + ((tx * 37 + ty * 53) % 40), py = GY0 + 40 + ty * 80 + ((tx * 29 + ty * 41) % 36)
      if (px > GX1 - 30 || py > GY1 - 30 || onLot(px, py, 22) || Math.abs(py - ROADY) < 34) continue
      if (fPick && Math.abs(px - fPick.q[0]) < 70 && Math.abs(py - fPick.q[1]) < 70) continue
      const f = SP(px, py), ts = Math.round((15 + ((tx + ty) % 3) * 3) * S / 0.55), th = Math.round(ts * 1.35)
      const tb = { x: f.x - ts / 2, y: f.y - th, w: ts, h: th }
      if (tb.x < -6 || tb.x + ts > CW + 6 || tb.y < 4 || f.y > CH + 4) continue
      if (allBoxes.some((o) => hit(tb, o))) continue
      sprites.push({ t: 'tree', key: 't' + tx + '-' + ty, depth: px + py, left: r1(tb.x), top: r1(tb.y), w: ts, h: th })
      allBoxes.push(tb)
    }
  }
  sprites.sort((a, b) => a.depth - b.depth)

  const fq = fPick ? fPick.q : [-150, 120]
  return {
    HS,
    geo: {
      cliff: quadG(GX0, GY0, GX1, GY1, 9), ground: quadG(GX0, GY0, GX1, GY1), grid: grid.join(' '),
      plaza: line([SP(fq[0] - 46, fq[1] - 46), SP(fq[0] + 46, fq[1] - 46), SP(fq[0] + 46, fq[1] + 46), SP(fq[0] - 46, fq[1] + 46)], true),
      road: line([SP(GX0 + 20, ROADY), SP(GX1 - 20, ROADY)]), rw1: r1(26 * S), rw2: r1(19 * S),
    },
    pools, sprites, plates,
  }
}

/** Свой дом по уровню игрока (05.12.2026): фундамент (ур. 1) и верх стен без крыши (ур. 2) — в геометрии miniHomeArt. */
export const MINI_HOME_STAGE = (() => {
  const f = box(7, 29, 5, 23, 0, 2.5)
  return { fL: f.L, fR: f.R, fT: f.T, top: box(8, 28, 6, 22, 0, 15).T }
})()
