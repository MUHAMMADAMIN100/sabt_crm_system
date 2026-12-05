/**
 * «Игра» (04.12.2026): Цитадель «Своя студия» — изометрический замок-студия, перенос один в один
 * из макета MainCity.dc.html (citadelArt, viewBox 360×344). Слои — в порядке рисования.
 *
 * Уровни: 1 «Котлован» — плита, лестница и чертёж пунктиром; 2 «Фундамент» — стены растут
 * (высота = wallsPct), леса, кран, главная башня-студия в 1 этаж; 3 — стены с зубцами,
 * угловые башни в лесах, студия в 2 этажа; 4 — башни с конусами, студия в 3 этажа;
 * 5 — большой флаг, золотые шары на башнях, крана нет.
 * Мобильный макет (MobileCity) рисует свою упрощённую Цитадель — здесь только вариант главного города;
 * на телефоне этот же рисунок просто меньше (size).
 */
import { memo, useMemo } from 'react'
import '@/lib/game/motion.css'

export interface CitadelProps {
  /** Уровень 1–5. */
  level: number
  /** Насколько поднялись стены на стройке, 0–100 (v3.1: прогресс «Своей студии» из монет команды). По умолчанию 100. */
  wallsPct?: number
  /** Ширина в px (высота = size·344/360). По умолчанию 360. */
  size?: number
  /** Ночные цвета (тёмная тема CRM). По умолчанию true. */
  night?: boolean
  /** aria-label; по умолчанию «Цитадель «Своя студия», уровень N». */
  label?: string
  className?: string
}

export interface CitadelLayer {
  d: string
  /** заливка, обводка, толщина, пунктир, прозрачность, класс анимации */
  f: string
  s: string
  sw: number
  dash: string
  op: number
  cls: string
}

type Pt = [number, number]
type P3 = [number, number, number]
type MapFn = (u: number, z: number) => Pt

/** Перенос citadelArt(level, bp, night) макета: bp — доля 0…1 (высота стен и пней башен на стройке). */
export function citadelArt(level: number, bp: number, night: boolean): CitadelLayer[] {
  const N = night
  const r1 = (v: number) => Math.round(v * 10) / 10
  const I = (p: number, q: number, z = 0): Pt => [180 + (p - q) * 0.64, 268 + (p + q) * 0.32 - z]
  const pt = (a: Pt) => r1(a[0]) + ' ' + r1(a[1])
  const poly = (pts: Pt[]) => 'M' + pts.map(pt).join(' L') + ' Z'
  const IP = (list: P3[]) => poly(list.map((a) => I(a[0], a[1], a[2])))
  const box = (p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) => ({
    L: IP([[p0, q1, z0], [p1, q1, z0], [p1, q1, z1], [p0, q1, z1]]),
    R: IP([[p1, q0, z0], [p1, q1, z0], [p1, q1, z1], [p1, q0, z1]]),
    T: IP([[p0, q0, z1], [p1, q0, z1], [p1, q1, z1], [p0, q1, z1]]),
  })
  const ell = (cx: number, cy: number, rx: number, ry: number) =>
    'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'
  const line = (a: Pt, b: Pt) => 'M' + pt(a) + ' L' + pt(b)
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
  const onL = (q: number): MapFn => (u, z) => I(u, q, z)
  const circW = (map: MapFn, cu: number, cz: number, r: number) => 'M' + pt(map(cu + r, cz)) + arcC(map, cu, cz, r, 0, 360) + ' Z'
  const C = {
    pL: N ? '#7D838D' : '#A9AFB7', pR: N ? '#5B616B' : '#878D96', pT: N ? '#969CA6' : '#C3C8CE',
    wL: N ? '#CFC2A6' : '#E6D9BD', wR: N ? '#9F8E6F' : '#BCA986', wT: N ? '#E0D5BE' : '#F3EAD6',
    uL: N ? '#B9A27C' : '#D2BC93', uR: N ? '#8C7652' : '#A88E66', uT: N ? '#C9B48E' : '#DCC8A2',
    kL: N ? '#DED7CA' : '#F2ECE1', kR: N ? '#ADA393' : '#CFC6B6', trim: N ? '#ECE5D6' : '#FFF8EA', trimD: N ? '#B8AC97' : '#D9CDB6',
    roofA: '#4A7DB0', roofB: '#2F5A85', roofC: '#24476B', roofHi: '#7FA9D3',
    win: '#FCD34D', door: '#5A3E2B', lensRing: '#23262E', lens: '#5CC3F0',
    gold: '#FBBF24', wood: '#B08455', plank: '#C9995E', crane: '#F59E0B', craneD: '#B45309',
    cable: N ? '#CBD5E1' : '#334155', pole: N ? '#CBD5E1' : '#334155', brick: '#C8643C', course: 'rgba(60,40,20,.28)',
    // в макете — var(--blueprint) темы страницы (t-dark / t-light)
    blueprint: N ? 'rgba(186,208,230,.45)' : 'rgba(30,66,99,.4)',
  }
  const out: CitadelLayer[] = []
  const Lr = (d: string, st: { f?: string; s?: string; sw?: number; dash?: string; op?: number; cls?: string }) => {
    if (!d) return
    out.push({ d, f: st.f || 'none', s: st.s || 'none', sw: st.sw || 0, dash: st.dash || 'none', op: st.op == null ? 1 : st.op, cls: st.cls || '' })
  }
  const Z0 = 14, HW = 42
  const built = level >= 3, building = level === 2
  const zt = built ? Z0 + HW : building ? Z0 + Math.round(HW * Math.max(0.18, Math.min(0.92, bp))) : Z0
  const WL = built ? C.wL : C.uL, WR = built ? C.wR : C.uR, WT = built ? C.wT : C.uT

  // тень и основание (уровень 1 «Котлован» — уже позади, уровень 2 «Фундамент»)
  Lr(ell(181, 274, 152, 76), { f: '#000000', op: N ? 0.3 : 0.15 })
  const t1 = box(-110, 110, -110, 110, 0, 8), t2 = box(-98, 98, -98, 98, 8, Z0)
  Lr(t1.L, { f: C.pL }); Lr(t1.R, { f: C.pR }); Lr(t1.T, { f: C.pT })
  Lr(t2.L, { f: C.pL }); Lr(t2.R, { f: C.pR }); Lr(t2.T, { f: C.pT })
  Lr(line(I(-110, 110, 8), I(110, 110, 8)) + ' ' + line(I(110, 110, 8), I(110, -110, 8)) + ' ' + line(I(-98, 98, Z0), I(98, 98, Z0)) + ' ' + line(I(98, 98, Z0), I(98, -98, Z0)), { s: C.trim, sw: 1, op: 0.45 })
  const s2 = box(-16, 16, 98, 104, 8, 12), s1 = box(-16, 16, 104, 110, 8, 10)
  Lr(s2.L + ' ' + s1.L, { f: C.pL }); Lr(s2.R + ' ' + s1.R, { f: C.pR }); Lr(s2.T + ' ' + s1.T, { f: C.pT })
  const yc = I(0, 0, Z0)
  Lr(ell(yc[0], yc[1], 60 * 0.905, 60 * 0.4525), { s: C.gold, sw: 1.6, op: 0.45 })

  const merl = (list: [number, number, number, number][]) => {
    const L: string[] = [], R: string[] = [], T: string[] = []
    list.forEach((m) => { const b = box(m[0], m[1], m[2], m[3], zt, zt + 8); L.push(b.L); R.push(b.R); T.push(b.T) })
    Lr(L.join(' '), { f: C.wL }); Lr(R.join(' '), { f: C.wR }); Lr(T.join(' '), { f: C.wT })
  }
  const courses = (fn: (z: number) => string) => {
    const d: string[] = []
    for (let z = Z0 + 6; z < zt - 1; z += 6) d.push(fn(z))
    Lr(d.join(' '), { s: C.course, sw: 0.8 })
  }
  const scaffold = (poles: Pt[][], z1: number) => {
    const P: string[] = [], H: string[] = [], X: string[] = []
    poles.forEach((row) => {
      row.forEach((p) => { P.push(line(I(p[0], p[1], Z0), I(p[0], p[1], z1))) })
      for (let z = Z0 + 12; z <= z1 - 2; z += 12) H.push(line(I(row[0][0], row[0][1], z), I(row[row.length - 1][0], row[row.length - 1][1], z)))
      for (let i = 0; i + 1 < row.length; i += 2) X.push(line(I(row[i][0], row[i][1], Z0 + 2), I(row[i + 1][0], row[i + 1][1], Math.min(z1 - 2, Z0 + 24))))
    })
    Lr(P.join(' '), { s: C.wood, sw: 1.5 })
    Lr(X.join(' '), { s: C.wood, sw: 1, op: 0.8 })
    Lr(H.join(' '), { s: C.plank, sw: 2.4 })
  }
  const rowP = (fixed: number, axis: 'p' | 'q') => { const r: Pt[] = []; for (let v = -72; v <= 72; v += 24) r.push(axis === 'p' ? [v, fixed] : [fixed, v]); return r }

  // круглая башня: built — с конусом, stump — в лесах
  const tower = (pc: number, qc: number, mode: 'built' | 'stump') => {
    const r = 17, rx = r * 0.905, ry = r * 0.4525
    const zTop = mode === 'built' ? Z0 + 70 : Z0 + Math.round(70 * Math.max(0.2, Math.min(0.85, bp)))
    const b = I(pc, qc, Z0), t = I(pc, qc, zTop), cx = b[0], yb = b[1], yt = t[1]
    const body = 'M' + r1(cx - rx) + ' ' + r1(yt) + ' L' + r1(cx - rx) + ' ' + r1(yb) + ' A' + r1(rx) + ' ' + r1(ry) + ' 0 0 0 ' + r1(cx + rx) + ' ' + r1(yb) + ' L' + r1(cx + rx) + ' ' + r1(yt) + ' Z'
    const left = 'M' + r1(cx - rx) + ' ' + r1(yt) + ' L' + r1(cx - rx) + ' ' + r1(yb) + ' A' + r1(rx) + ' ' + r1(ry) + ' 0 0 0 ' + r1(cx) + ' ' + r1(yb + ry) + ' L' + r1(cx) + ' ' + r1(yt + ry) + ' A' + r1(rx) + ' ' + r1(ry) + ' 0 0 1 ' + r1(cx - rx) + ' ' + r1(yt) + ' Z'
    const isB = mode === 'built'
    Lr(body, { f: isB ? C.wR : C.uR }); Lr(left, { f: isB ? C.wL : C.uL }); Lr(ell(cx, yt, rx, ry), { f: isB ? C.wT : C.uT })
    if (isB) {
      const r2 = r + 2.5, rx2 = r2 * 0.905, ry2 = r2 * 0.4525, yt2 = yt - 7
      Lr('M' + r1(cx - rx2) + ' ' + r1(yt2) + ' L' + r1(cx - rx2) + ' ' + r1(yt) + ' A' + r1(rx2) + ' ' + r1(ry2) + ' 0 0 0 ' + r1(cx + rx2) + ' ' + r1(yt) + ' L' + r1(cx + rx2) + ' ' + r1(yt2) + ' Z', { f: C.trimD })
      Lr('M' + r1(cx - rx2) + ' ' + r1(yt2) + ' L' + r1(cx - rx2) + ' ' + r1(yt) + ' A' + r1(rx2) + ' ' + r1(ry2) + ' 0 0 0 ' + r1(cx) + ' ' + r1(yt + ry2) + ' L' + r1(cx) + ' ' + r1(yt2 + ry2) + ' A' + r1(rx2) + ' ' + r1(ry2) + ' 0 0 1 ' + r1(cx - rx2) + ' ' + r1(yt2) + ' Z', { f: C.trim })
      const rx3 = (r + 4) * 0.905, ry3 = (r + 4) * 0.4525, ap = yt2 - 36
      Lr('M' + r1(cx - rx3) + ' ' + r1(yt2) + ' A' + r1(rx3) + ' ' + r1(ry3) + ' 0 0 0 ' + r1(cx) + ' ' + r1(yt2 + ry3) + ' L' + r1(cx) + ' ' + r1(ap) + ' Z', { f: C.roofA })
      Lr('M' + r1(cx) + ' ' + r1(yt2 + ry3) + ' A' + r1(rx3) + ' ' + r1(ry3) + ' 0 0 0 ' + r1(cx + rx3) + ' ' + r1(yt2) + ' L' + r1(cx) + ' ' + r1(ap) + ' Z', { f: C.roofB })
      Lr('M' + r1(cx - rx * 0.5 - 1.5) + ' ' + r1(yt + 16) + ' h3 v9 h-3 Z M' + r1(cx - rx * 0.5 - 1.5) + ' ' + r1(yt + 34) + ' h3 v9 h-3 Z', { f: C.win, cls: 'win-flicker' })
      if (level >= 5) Lr(ell(cx, ap - 2.5, 2.6, 2.6), { f: C.gold })
    } else {
      const o = r + 6, z1 = zTop + 16
      scaffold([[[pc - o, qc + o], [pc + o, qc + o]], [[pc + o, qc - o], [pc + o, qc + o]]], z1)
    }
  }
  const towerBlue = (pc: number, qc: number) => {
    const r = 17, rx = r * 0.905, ry = r * 0.4525, b = I(pc, qc, Z0), t = I(pc, qc, Z0 + 70), cx = b[0], yb = b[1], yt = t[1]
    const rx3 = (r + 4) * 0.905, ap = yt - 7 - 36
    return 'M' + r1(cx - rx) + ' ' + r1(yt) + ' L' + r1(cx - rx) + ' ' + r1(yb) + ' M' + r1(cx + rx) + ' ' + r1(yt) + ' L' + r1(cx + rx) + ' ' + r1(yb) + ' ' +
      ell(cx, yt, rx, ry) + ' M' + r1(cx - rx3) + ' ' + r1(yt - 7) + ' L' + r1(cx) + ' ' + r1(ap) + ' L' + r1(cx + rx3) + ' ' + r1(yt - 7)
  }
  const towerMode = level >= 4 ? 'built' : level === 3 ? 'stump' : null

  // задние стены
  if (level >= 2) {
    const wb1 = box(-80, 70, -80, -70, Z0, zt), wb2 = box(-80, -70, -70, 70, Z0, zt)
    Lr(wb1.L, { f: WL }); Lr(wb1.T, { f: WT }); Lr(wb2.R, { f: WR }); Lr(wb2.T, { f: WT })
    if (!built) courses((z) => line(I(-80, -70, z), I(70, -70, z)) + ' ' + line(I(-70, -70, z), I(-70, 70, z)))
    if (built) {
      const mb: [number, number, number, number][] = []
      for (let p0 = -78; p0 + 8 <= 70; p0 += 16) mb.push([p0, p0 + 8, -80, -70])
      for (let q0 = -62; q0 + 8 <= 70; q0 += 16) mb.push([-80, -70, q0, q0 + 8])
      merl(mb)
    }
    if (building) scaffold([rowP(-62, 'p'), rowP(-62, 'q')], zt + 12)
  }
  if (towerMode) tower(-80, -80, towerMode)

  // кран (пока что-то строится): мачта стоит за главной башней — рисуем до неё
  if (level >= 2 && level <= 4) {
    const mb0 = I(-56, -10, Z0), mx = mb0[0], my0 = mb0[1], my1 = my0 - (level <= 2 ? 118 : 138)
    let lat = 'M' + r1(mx - 3) + ' ' + r1(my0) + ' V' + r1(my1) + ' M' + r1(mx + 3) + ' ' + r1(my0) + ' V' + r1(my1)
    for (let yy = my0; yy - 8 > my1; yy -= 8) lat += ' M' + r1(mx - 3) + ' ' + r1(yy) + ' L' + r1(mx + 3) + ' ' + r1(yy - 8)
    Lr(lat, { s: C.crane, sw: 1.3 })
    Lr('M' + r1(mx - 6) + ' ' + r1(my1 - 1) + ' h12 v8 h-12 Z', { f: C.craneD })
  }

  // главная башня-студия
  if (level >= 2) {
    const KH = level <= 2 ? 34 : level === 3 ? 52 : 70, kz = Z0 + KH
    const kb = box(-36, 36, -36, 36, Z0, kz)
    Lr(kb.L, { f: C.kL }); Lr(kb.R, { f: C.kR })
    const cb = box(-38, 38, -38, 38, kz - 1, kz + 3)
    Lr(cb.L, { f: C.trim }); Lr(cb.R, { f: C.trimD })
    const floors = level <= 2 ? 1 : level === 3 ? 2 : 3, FH = KH / floors, wins: string[] = []
    for (let f = 0; f < floors; f++) {
      const wz0 = Z0 + f * FH + (f === 0 ? 8 : 5), wz1 = wz0 + Math.min(10, FH - 9)
      ;([[-29, -21], [21, 29]] as Pt[]).forEach((c) => { wins.push(IP([[c[0], 36, wz0], [c[1], 36, wz0], [c[1], 36, wz1], [c[0], 36, wz1]])) })
      ;([[-28, -20], [-4, 4], [20, 28]] as Pt[]).forEach((c) => { wins.push(IP([[36, c[0], wz0], [36, c[1], wz0], [36, c[1], wz1], [36, c[0], wz1]])) })
    }
    Lr(wins.join(' '), { s: C.win, sw: 4, op: N ? 0.3 : 0.18 })
    Lr(wins.join(' '), { f: C.win, cls: 'win-flicker' })
    const dm = onL(36)
    Lr('M' + pt(I(-5, 36, Z0)) + ' L' + pt(I(5, 36, Z0)) + ' L' + pt(I(5, 36, Z0 + 6)) + arcC(dm, 0, Z0 + 6, 5, 0, 180) + ' Z', { f: C.door })
    const lz = kz - (level <= 2 ? 12 : 16), lr = level <= 2 ? 7 : 10
    Lr(circW(dm, 0, lz, lr + 2.2), { f: C.lensRing })
    Lr(circW(dm, 0, lz, lr), { f: C.lens })
    Lr(circW(dm, -lr * 0.35, lz + lr * 0.35, lr * 0.28), { f: '#FFFFFF', op: 0.85 })
    const RZ = kz + 3, RH = level <= 2 ? 24 : 30, e = 41, apex: P3 = [0, 0, RZ + RH]
    Lr(IP([[-e, -e, RZ], [-e, e, RZ], apex]) + ' ' + IP([[-e, -e, RZ], [e, -e, RZ], apex]), { f: C.roofC })
    Lr(IP([[-e, e, RZ], [e, e, RZ], apex]), { f: C.roofA })
    Lr(IP([[e, -e, RZ], [e, e, RZ], apex]), { f: C.roofB })
    const A = I(0, 0, RZ + RH)
    Lr(line(I(-e, e, RZ), A) + ' ' + line(I(e, e, RZ), A) + ' ' + line(I(e, -e, RZ), A), { s: C.roofHi, sw: 1.2, op: 0.8 })
    const big = level >= 5, ph = big ? 46 : 24
    Lr('M' + r1(A[0]) + ' ' + r1(A[1]) + ' V' + r1(A[1] - ph), { s: C.pole, sw: big ? 2 : 1.6 })
    const fy = A[1] - ph, fw = big ? 30 : 17, fh = big ? 19 : 9
    Lr('M' + r1(A[0]) + ' ' + r1(fy) + ' h' + fw + ' l-' + (big ? 6 : 4) + ' ' + r1(fh / 2) + ' l' + (big ? 6 : 4) + ' ' + r1(fh / 2) + ' h-' + fw + ' Z', { f: C.gold, cls: 'flag' })
    if (!big) Lr('M' + r1(A[0]) + ' ' + r1(A[1] - 26) + ' V' + r1(A[1] - 50) + ' M' + r1(A[0]) + ' ' + r1(A[1] - 50) + ' h30 v19 h-30', { s: C.blueprint, sw: 1.2, dash: '4 3' })
  }

  // передние стены с воротами
  if (level >= 2) {
    const wf2 = box(70, 80, -80, 70, Z0, zt), wf1 = box(-80, 80, 70, 80, Z0, zt)
    Lr(wf2.R, { f: WR }); Lr(wf2.T, { f: WT })
    Lr(wf1.L, { f: WL }); Lr(wf1.R, { f: WR }); Lr(wf1.T, { f: WT })
    if (!built) courses((z) => line(I(80, -80, z), I(80, 70, z)) + ' ' + line(I(-80, 80, z), I(80, 80, z)))
    const gm = onL(80)
    if (built) {
      Lr('M' + pt(I(-15, 80, Z0)) + ' L' + pt(I(15, 80, Z0)) + ' L' + pt(I(15, 80, 34)) + arcC(gm, 0, 34, 15, 0, 180) + ' Z', { f: C.trim })
      Lr('M' + pt(I(-12, 80, Z0)) + ' L' + pt(I(12, 80, Z0)) + ' L' + pt(I(12, 80, 34)) + arcC(gm, 0, 34, 12, 0, 180) + ' Z', { f: C.door })
      const gl: string[] = []
      ;[-8, -4, 0, 4, 8].forEach((u) => { gl.push(line(I(u, 80, Z0), I(u, 80, 34 + Math.sqrt(Math.max(0, 144 - u * u)) - 1))) })
      ;[20, 27, 34].forEach((z) => { gl.push(line(I(-12, 80, z), I(12, 80, z))) })
      Lr(gl.join(' '), { s: '#2B2118', sw: 0.9, op: 0.8 })
      const mf: [number, number, number, number][] = []
      for (let p1 = -62; p1 + 8 <= 80; p1 += 16) mf.push([p1, p1 + 8, 70, 80])
      for (let q1 = -78; q1 + 8 <= 70; q1 += 16) mf.push([70, 80, q1, q1 + 8])
      merl(mf)
    } else if (building) {
      const gz = Math.min(zt - 2, 40)
      Lr(IP([[-12, 80, Z0], [12, 80, Z0], [12, 80, gz], [-12, 80, gz]]), { f: C.door, op: 0.85 })
    }
  }
  if (towerMode) { tower(-80, 80, towerMode); tower(80, -80, towerMode); tower(80, 80, towerMode) }
  if (building) scaffold([rowP(88, 'p'), rowP(88, 'q')], zt + 12)
  if (level >= 2 && level <= 4) {
    const mx = I(-56, -10, Z0)[0], my1 = I(-56, -10, Z0)[1] - (level <= 2 ? 118 : 138)
    // стрела качается (класс crane, точка опоры — левый низ рамки)
    const px = mx, py = my1 - 2, jl = 104, ang = 32 * Math.PI / 180, tx = px + jl * Math.cos(ang), ty = py - jl * Math.sin(ang)
    // крошечные точки по углам — одна и та же рамка у стрелы, троса и груза (fill-box), чтобы качались вместе
    const bb = ' M' + r1(px) + ' ' + r1(py + 1.2) + ' h0.1 M' + r1(tx + 7) + ' ' + r1(ty - 1.6) + ' h0.1'
    Lr('M' + r1(px) + ' ' + r1(py - 2.4) + ' L' + r1(tx) + ' ' + r1(ty - 1.2) + ' L' + r1(tx) + ' ' + r1(ty + 1.6) + ' L' + r1(px) + ' ' + r1(py + 1.2) + ' Z' + bb, { f: C.crane, cls: 'crane' })
    Lr('M' + r1(tx - 0.5) + ' ' + r1(ty + 1) + ' h1 v' + 34 + ' h-1 Z' + bb, { f: C.cable, cls: 'crane' })
    // на крюке — доски (v3.1: ресурсов-кирпичей нет)
    Lr('M' + r1(tx - 7) + ' ' + r1(ty + 35) + ' h14 v7 h-14 Z' + bb, { f: C.plank, cls: 'crane' })
  }

  // знамёна у лестницы (развеваются)
  const sp = [I(-26, 108, 8), I(26, 108, 8)]
  Lr(line(sp[0], [sp[0][0], sp[0][1] - 32]) + ' ' + line(sp[1], [sp[1][0], sp[1][1] - 32]), { s: C.pole, sw: 1.5 })
  Lr('M' + r1(sp[0][0]) + ' ' + r1(sp[0][1] - 32) + ' h13 v8 h-13 Z', { f: '#2DD4BF', cls: 'flag' })
  Lr('M' + r1(sp[1][0]) + ' ' + r1(sp[1][1] - 32) + ' h13 v8 h-13 Z', { f: '#A78BFA', cls: 'flag' })

  // чертёж будущего — пунктиром
  if (level <= 2) Lr(towerBlue(-80, 80) + ' ' + towerBlue(80, -80) + ' ' + towerBlue(80, 80) + ' ' + towerBlue(-80, -80), { s: C.blueprint, sw: 1.2, dash: '4 3' })
  return out
}

// Плавность (04.12.2026): React.memo + useMemo — слои Цитадели (сотни точек) считаются только
// при смене уровня, стен или темы. citadelArt не менялась.
function Citadel({ level, wallsPct = 100, size = 360, night = true, label, className }: CitadelProps) {
  let lv = Math.trunc(Number(level))
  if (!Number.isFinite(lv) || lv < 1) lv = 1
  if (lv > 5) lv = 5
  const p = Number(wallsPct)
  const bp = Number.isFinite(p) ? Math.max(0, Math.min(100, p)) / 100 : 1
  const layers = useMemo(() => citadelArt(lv, bp, night), [lv, bp, night])
  const w = Math.max(24, Number(size) || 360)
  return (
    <svg
      role="img"
      aria-label={label || `Цитадель «Своя студия», уровень ${lv}`}
      width={w}
      height={Math.round(w * 344 / 360)}
      viewBox="0 0 360 344"
      className={className}
      style={{ display: 'block', overflow: 'visible' }}
    >
      {layers.map((l, i) => (
        <path
          key={i}
          className={l.cls || undefined}
          d={l.d}
          style={{
            fill: l.f, stroke: l.s, strokeWidth: l.sw, strokeDasharray: l.dash, opacity: l.op,
            strokeLinecap: 'round', strokeLinejoin: 'round',
          }}
        />
      ))}
    </svg>
  )
}

export default memo(Citadel)
