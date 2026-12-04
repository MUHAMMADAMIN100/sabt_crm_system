// «Игра» (04.12.2026): дом-проект сотрудника по стадии стройки месяца —
// перенос houseArt() из макета EmployeeTown.dc.html (коробка 110×150,
// «ноги» дома в точке 55,128). Котлован → фундамент → стены → крыша → готов.
// Уровень (месяцев подряд по плану) = этажей в цели: пунктир показывает,
// каким дом станет к концу месяца; вымпелы — те же месяцы. У сделок этажи —
// этапы воронки, крыша с золотым флагом — когда оплачено.
import { memo, useMemo } from 'react'
import type { House } from '@/types/game'
import '@/lib/game/motion.css'

export interface ProjectHouseProps {
  house: Pick<House, 'kind' | 'stage' | 'state' | 'pct' | 'level' | 'risk' | 'funnel'>
  /** Цвет стен (у каждого дома свой). */
  color: string
  /** Свет в окнах (ИИ подключён). */
  light: boolean
  /** Окна мерцают — в доме идёт работа. */
  busy?: boolean
  night?: boolean
  /** Ширина в px (высота = ширина·150/110). По умолчанию 110. */
  size?: number
}

const Z = 'M0 0'
const P = (x: number, y: number) => Math.round(x * 10) / 10 + ' ' + Math.round(y * 10) / 10
const quad = (pts: [number, number][]) => 'M' + pts.map(q => P(q[0], q[1])).join(' L') + ' Z'

const NIGHT = {
  shadow: 'rgba(0,0,0,.38)', plot: '#2E2820', plotEdge: '#6B5A42', pit: '#16120E', scaf: '#B08A55',
  stone: '#4B5563', stoneD: '#374151', stoneT: '#6B7280', lot: '#253244', winOff: '#1A212C', winOn: '#FCD34D',
  ghost: 'rgba(203,213,225,.42)', edge: '#4B5568', late: '#FB923C', gold: '#FBBF24',
}
const DAY = {
  shadow: 'rgba(40,60,30,.2)', plot: '#D8C6A2', plotEdge: '#A88E62', pit: '#B39A72', scaf: '#9A6B35',
  stone: '#CBD5E1', stoneD: '#94A3B8', stoneT: '#E2E8F0', lot: '#C9D6BC', winOff: '#94A3B8', winOn: '#F59E0B',
  ghost: 'rgba(30,66,99,.38)', edge: '#9AA3AE', late: '#C2410C', gold: '#D97706',
}

type Stage = 'pit' | 'foundation' | 'walls' | 'roof' | 'done'

/** Геометрия дома — чистая функция (её же можно проверить тестом). */
export function projectHouseArt(h: ProjectHouseProps['house']) {
  const sales = h.kind === 'sales'
  const funnel = h.funnel || []
  const floorsMax = sales ? Math.max(1, funnel.length || 6) : 0
  const nowIdx = funnel.findIndex(f => f.now)
  const floors = sales ? (nowIdx >= 0 ? nowIdx + 1 : funnel.filter(f => f.done).length) : 0
  const FH = sales ? 11 : 14
  const T = sales ? floorsMax : 1 + Math.min(3, h.level || 0)
  const cx = 55, by = 128, a = 34, b = 17, Lx = cx - a, Rx = cx + a, Fy = by + b
  const done = sales ? h.state === 'done' : (h.pct >= 100 || h.stage === 'done')
  const stage: Stage = sales ? (done ? 'done' : 'walls') : (done ? 'done' : h.stage)
  const pct = h.pct || 0
  const s = stage === 'pit' ? 0 : stage === 'foundation' ? 3 + Math.round(3 * Math.min(1, pct / 25)) : 6
  const full = T * FH
  let hb: number
  if (sales) hb = floors * FH
  else if (stage === 'pit' || stage === 'foundation') hb = 0
  else if (stage === 'walls') hb = Math.round(Math.max(FH * 0.7, full * Math.min(1, (pct - 25) / 35)))
  else hb = full
  const box = (z0: number, z1: number) => ({
    l: quad([[Lx, by - z0], [cx, Fy - z0], [cx, Fy - z1], [Lx, by - z1]]),
    r: quad([[cx, Fy - z0], [Rx, by - z0], [Rx, by - z1], [cx, Fy - z1]]),
    t: quad([[Lx, by - z1], [cx, by - b - z1], [Rx, by - z1], [cx, Fy - z1]]),
  })
  const o = {
    lot: quad([[13, by], [cx, by - 21], [97, by], [cx, by + 21]]), done, stage, hasWalls: hb > 0,
    pit: Z, mound: Z, stakes: Z, slabL: Z, slabR: Z, slabT: Z, wallL: Z, wallR: Z, openTop: Z, cornice: Z, win: Z,
    roofL: Z, roofR: Z, frame: Z, ghost: Z, scaf: Z, pennants: Z, sticks: Z, poles: Z, goldFlag: Z, flag: Z,
  }
  if (stage === 'pit') {
    o.pit = quad([[Lx + 8, by], [cx, by - 13], [Rx - 8, by], [cx, by + 13]])
    o.mound = 'M80 141 Q88 129 98 141 Z'
    o.stakes = 'M' + P(Lx, by) + ' v-10 M' + P(cx, Fy) + ' v-10 M' + P(Rx, by) + ' v-10 M' + P(cx, by - b) + ' v-10 M' + P(Lx, by - 8) + ' L' + P(cx, Fy - 8) + ' L' + P(Rx, by - 8)
  }
  if (s > 0) { const sb = box(0, s); o.slabL = sb.l; o.slabR = sb.r; o.slabT = sb.t }
  if (hb > 0) {
    const wb = box(s, s + hb)
    o.wallL = wb.l; o.wallR = wb.r
    if (!done) o.openTop = wb.t
    const nf = Math.floor(hb / FH + 0.01)
    let win = '', cor = ''
    for (let k = 0; k < nf; k++) {
      const z = s + k * FH
      const yl = (x: number) => by - z + (x - Lx) * 0.5
      const yr = (x: number) => Fy - z - (x - cx) * 0.5
      ;[[28, 35], [41, 48]].forEach(w => { win += quad([[w[0], yl(w[0]) - 3], [w[1], yl(w[1]) - 3], [w[1], yl(w[1]) - (FH - 4)], [w[0], yl(w[0]) - (FH - 4)]]) + ' ' })
      ;[[62, 69], [75, 82]].forEach(w => { win += quad([[w[0], yr(w[0]) - 3], [w[1], yr(w[1]) - 3], [w[1], yr(w[1]) - (FH - 4)], [w[0], yr(w[0]) - (FH - 4)]]) + ' ' })
      if (k > 0) cor += 'M' + P(Lx, by - z) + ' L' + P(cx, Fy - z) + ' L' + P(Rx, by - z) + ' '
    }
    if (win) o.win = win
    if (cor) o.cornice = cor
  }
  const ht = s + hb, gt = s + full
  const A = (h0: number): [number, number] => [cx, by - h0 - 22]
  const eL = (h0: number): [number, number] => [Lx - 3, by - h0 + 1]
  const eF = (h0: number): [number, number] => [cx, Fy - h0 + 2]
  const eR = (h0: number): [number, number] => [Rx + 3, by - h0 + 1]
  let poles = ''
  if (done) {
    const a0 = A(ht)
    o.roofL = quad([eL(ht), eF(ht), a0])
    o.roofR = quad([eF(ht), eR(ht), a0])
    poles += 'M' + P(a0[0], a0[1]) + ' v-14 '
    o.goldFlag = 'M' + P(a0[0], a0[1] - 14) + ' l11 4 l-11 4 Z'
  } else {
    let g = ''
    if (gt > ht + 1) {
      g += 'M' + P(Lx, by - ht) + ' L' + P(Lx, by - gt) + ' M' + P(cx, Fy - ht) + ' L' + P(cx, Fy - gt) + ' M' + P(Rx, by - ht) + ' L' + P(Rx, by - gt) + ' '
      g += 'M' + P(Lx, by - gt) + ' L' + P(cx, by - b - gt) + ' L' + P(Rx, by - gt) + ' L' + P(cx, Fy - gt) + ' Z '
    }
    const ga = A(gt)
    const roofLines = 'M' + P(eL(gt)[0], eL(gt)[1]) + ' L' + P(ga[0], ga[1]) + ' L' + P(eR(gt)[0], eR(gt)[1]) + ' M' + P(eF(gt)[0], eF(gt)[1]) + ' L' + P(ga[0], ga[1])
    if (stage === 'roof') o.frame = roofLines + ' M' + P(eL(gt)[0], eL(gt)[1]) + ' L' + P(eF(gt)[0], eF(gt)[1]) + ' L' + P(eR(gt)[0], eR(gt)[1])
    else g += roofLines
    if (g) o.ghost = g
    if (stage !== 'pit') {
      const sh = s + Math.max(hb, FH) + 8
      let sc = 'M' + P(Lx - 4, by + 2) + ' V' + (by - sh) + ' M' + P(cx, Fy + 3) + ' V' + (Fy - sh) + ' M' + P(Rx + 4, by + 2) + ' V' + (by - sh) + ' '
      for (let z2 = FH; z2 <= sh - 4; z2 += FH) sc += 'M' + P(Lx - 4, by - z2) + ' L' + P(cx, Fy - z2) + ' L' + P(Rx + 4, by - z2) + ' '
      o.scaf = sc
    }
  }
  // флажок риска/просрочки — у заднего угла участка
  if (h.risk || h.state === 'late' || h.state === 'risk') { poles += 'M15 126 V88 '; o.flag = 'M15 88 l13 5 l-13 5 Z' }
  if (poles) o.poles = poles
  // вымпелы: месяцев подряд по плану (до 5)
  const n = sales ? 0 : Math.min(5, h.level || 0)
  let pen = '', st2 = ''
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / (n + 1), x = 17 + 36 * t, y = 131 + 18 * t
    st2 += 'M' + P(x, y) + ' v-9 '
    pen += 'M' + P(x, y - 9) + ' l6 2 l-6 2 Z '
  }
  if (n) { o.pennants = pen; o.sticks = st2 }
  return o
}

// Плавность (04.12.2026): React.memo + useMemo — геометрия дома считается при смене дома, не на каждый рендер.
function ProjectHouse({ house, color, light, busy = false, night = true, size = 110 }: ProjectHouseProps) {
  const o = useMemo(() => projectHouseArt(house), [house])
  const C = night ? NIGHT : DAY
  const has = (d: string) => d !== Z
  return (
    <svg aria-hidden="true" width={size} height={Math.round(size * 150 / 110)} viewBox="0 0 110 150" style={{ display: 'block', overflow: 'visible' }}>
      <ellipse cx="55" cy="133" rx="48" ry="17" fill={C.shadow} />
      <path d={o.lot} fill={o.done ? C.lot : C.plot} stroke={C.plotEdge} strokeWidth={1} strokeDasharray={o.done ? undefined : '4 3'} />
      {has(o.pit) && <path d={o.pit} fill={C.pit} />}
      {has(o.mound) && <path d={o.mound} fill={C.plotEdge} />}
      {has(o.stakes) && <path d={o.stakes} fill="none" stroke={C.scaf} strokeWidth={1.4} strokeLinecap="round" />}
      {has(o.slabL) && <path d={o.slabL} fill={C.stone} />}
      {has(o.slabR) && <path d={o.slabR} fill={C.stoneD} />}
      {has(o.slabT) && <path d={o.slabT} fill={C.stoneT} />}
      {has(o.wallL) && <><path d={o.wallL} fill={color} /><path d={o.wallL} fill="#FFFFFF" opacity={0.07} /></>}
      {has(o.wallR) && <><path d={o.wallR} fill={color} /><path d={o.wallR} fill="#000000" opacity={0.24} /></>}
      {has(o.openTop) && <path d={o.openTop} fill={C.stoneT} />}
      {has(o.cornice) && <path d={o.cornice} fill="none" stroke="#000000" strokeOpacity={0.25} strokeWidth={1} />}
      {has(o.win) && <path className={light && busy ? 'win-flicker' : undefined} d={o.win} fill={light ? C.winOn : C.winOff} />}
      {has(o.roofL) && <path d={o.roofL} fill={color} />}
      {has(o.roofR) && <><path d={o.roofR} fill={color} /><path d={o.roofR} fill="#000000" opacity={0.28} /></>}
      {has(o.frame) && <path d={o.frame} fill="none" stroke={C.scaf} strokeWidth={1.6} strokeLinejoin="round" />}
      {has(o.ghost) && <path d={o.ghost} fill="none" stroke={C.ghost} strokeWidth={1.2} strokeDasharray="3 3" />}
      {has(o.scaf) && <path d={o.scaf} fill="none" stroke={C.scaf} strokeWidth={2} strokeLinecap="round" />}
      {has(o.sticks) && <path d={o.sticks} fill="none" stroke={C.scaf} strokeWidth={1.2} />}
      {has(o.pennants) && <path d={o.pennants} fill={C.gold} />}
      {has(o.poles) && <path d={o.poles} fill="none" stroke={C.edge} strokeWidth={1.6} />}
      {has(o.goldFlag) && <path className="flag" d={o.goldFlag} fill="#FBBF24" />}
      {has(o.flag) && <path d={o.flag} fill={C.late} />}
    </svg>
  )
}

export default memo(ProjectHouse)
