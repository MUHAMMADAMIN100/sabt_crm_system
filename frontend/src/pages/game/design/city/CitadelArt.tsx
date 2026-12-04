/**
 * «Игра» · Главный город по макету (04.12.2026): Цитадель телефона — перенос один в один из
 * MobileCity.dc.html (renderVals: «Цитадель: SVG по точкам земли»). На компьютере макет рисует
 * другую Цитадель (citadelArt MainCity) — она уже есть один в один: components/game/Citadel.tsx,
 * её и берёт CityScene. Здесь — только мобильный рисунок, его в Citadel.tsx нет.
 *
 * Что на рисунке: плита с лестницей, задние стены (видны внутренние грани), во дворе — кирпичи,
 * кристаллы и золото, кран (стрела качается), передние стены с кладкой и воротами, строительные
 * леса, чертёж будущего пунктиром (верх стен, четыре башни, студия с объективом и флагом) и
 * флаг клана над воротами. Стены растут из кирпичей: высота = кирпичи «есть / нужно» (≥ 15%).
 * Цитадель построена полностью (nextLevel = null) — стены целиком, без лесов, крана и чертежа.
 */
import { memo, useMemo, type CSSProperties } from 'react'
import { r1, type MobileLayout, type Pt } from './cityArt'

type P3 = [number, number, number]

const KEYS = ['shadow', 'pfL', 'pfR', 'pfT', 'pfJ', 'stL', 'stR', 'stT', 'bwR', 'bwL', 'bwT', 'bwC', 'pileL', 'pileR', 'pileT', 'pileJ', 'crA', 'crB', 'coinS', 'coinT', 'coinJ',
  'crane', 'craneF', 'craneJ', 'craneW', 'hook', 'pal', 'palJ', 'flagPole', 'flag', 'fwL', 'fwR', 'fwT', 'fwC', 'gate', 'scP', 'scX', 'scK', 'bp', 'bpLine'] as const
export type MobileCitadelKey = typeof KEYS[number]

export interface MobileCitadel {
  d: Record<MobileCitadelKey, string>
  /** Точка опоры стрелы крана (верх мачты). */
  craneO: { x: number; y: number }
  /** Центр Цитадели на сцене. */
  cc: { x: number; y: number }
  /** Верх кучи кирпичей во дворе. */
  pileTop: Pt
}

/** Слои Цитадели телефона. prog — доля стен 0…1; built — построена целиком. */
export function mobileCitadelArt(L: Pick<MobileLayout, 'P' | 'Z'>, prog: number, built: boolean): MobileCitadel {
  const { P, Z } = L
  const zp = (a: Pt) => a[0] + ' ' + a[1]
  const polyZ = (list: P3[]) => 'M' + list.map((a) => zp(Z(a[0], a[1], a[2]))).join(' L') + ' Z'
  const lineZ = (list: P3[]) => 'M' + list.map((a) => zp(Z(a[0], a[1], a[2]))).join(' L')
  const polyS = (pts: Pt[]) => 'M' + pts.map((a) => r1(a[0]) + ' ' + r1(a[1])).join(' L') + ' Z'
  const rect = (x: number, y: number, w: number, h: number) => polyS([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
  const ellS = (cx: number, cy: number, rx: number, ry: number) =>
    'M' + r1(cx - rx) + ' ' + r1(cy) + ' a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(2 * rx) + ' 0 a' + r1(rx) + ' ' + r1(ry) + ' 0 1 0 ' + r1(-2 * rx) + ' 0 Z'
  const boxZ = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => ({
    L: polyZ([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]),
    R: polyZ([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
    T: polyZ([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
  })
  const CZ: Partial<Record<MobileCitadelKey, string>> = {}
  const add = (k: MobileCitadelKey, s: string) => { CZ[k] = CZ[k] ? CZ[k] + ' ' + s : s }
  const PH = 10, WH = 46
  const pr = built ? 1 : Math.max(0.15, Math.min(1, prog))
  const hb = r1(WH * pr), zb = PH + hb, zt = PH + WH
  const cc = P(500, 500)
  add('shadow', ellS(cc.x + 4, cc.y + 8, 122, 60))
  const pf = boxZ(384, 616, 384, 616, 0, PH)
  add('pfL', pf.L); add('pfR', pf.R); add('pfT', pf.T)
  ;[442, 500, 558].forEach((v) => { add('pfJ', lineZ([[v, 384, PH], [v, 616, PH]])); add('pfJ', lineZ([[384, v, PH], [616, v, PH]])) })
  ;([[616, 630, 6.5], [630, 644, 3.2]] as P3[]).forEach((s) => {
    const b = boxZ(s[0], s[1], 480, 520, 0, s[2])
    add('stL', b.L); add('stR', b.R); add('stT', b.T)
  })
  // задние стены (видны внутренние грани)
  add('bwR', polyZ([[406, 406, PH], [406, 610, PH], [406, 610, zb], [406, 406, zb]]))
  add('bwL', polyZ([[406, 406, PH], [610, 406, PH], [610, 406, zb], [406, 406, zb]]))
  add('bwT', boxZ(390, 406, 390, 610, PH, zb).T); add('bwT', boxZ(390, 610, 390, 406, PH, zb).T)
  for (let cz0 = PH + 7; cz0 < zb - 1; cz0 += 7) {
    add('bwC', lineZ([[406, 406, cz0], [406, 610, cz0]])); add('bwC', lineZ([[406, 406, cz0], [610, 406, cz0]]))
  }
  // двор: кирпичи, кристаллы, золото (то, из чего строим)
  const pile = boxZ(446, 482, 452, 472, PH, PH + 10)
  add('pileL', pile.L); add('pileR', pile.R); add('pileT', pile.T)
  add('pileJ', lineZ([[446, 472, PH + 5], [482, 472, PH + 5], [482, 452, PH + 5]]))
  ;[458, 470].forEach((x) => { add('pileJ', lineZ([[x, 472, PH], [x, 472, PH + 5]])) })
  ;[464, 476].forEach((x) => { add('pileJ', lineZ([[x, 472, PH + 5], [x, 472, PH + 10]])) })
  const cb0 = Z(436, 428, PH)
  ;[[-6, 0, 13, 4.2], [1, 2, 17, 5], [7.5, 1, 10, 3.6]].forEach((k) => {
    const cx = cb0[0] + k[0], by = cb0[1] + k[1], h = k[2], w = k[3]
    add('crA', polyS([[cx, by - h], [cx, by], [cx - w, by - h * 0.42]]))
    add('crB', polyS([[cx, by - h], [cx + w, by - h * 0.42], [cx, by]]))
  })
  const gc = Z(478, 422, PH), gx = gc[0], gy = gc[1], grx = 5.4, gry = 2.6, gh = 7.5
  add('coinS', 'M' + r1(gx - grx) + ' ' + r1(gy - gh) + ' V' + r1(gy) + ' a' + grx + ' ' + gry + ' 0 0 0 ' + r1(2 * grx) + ' 0 V' + r1(gy - gh) + ' Z')
  add('coinT', ellS(gx, gy - gh, grx, gry))
  add('coinJ', 'M' + r1(gx - grx) + ' ' + r1(gy - 2.5) + ' a' + grx + ' ' + gry + ' 0 0 0 ' + r1(2 * grx) + ' 0 M' + r1(gx - grx) + ' ' + r1(gy - 5) + ' a' + grx + ' ' + gry + ' 0 0 0 ' + r1(2 * grx) + ' 0')
  // кран: мачта стоит, стрела с крюком качается вокруг верха мачты
  const mb = Z(430, 560, PH), mx = mb[0], my = mb[1], mt = r1(my - 106)
  if (!built) {
    let cr = 'M' + r1(mx - 2.4) + ' ' + my + ' V' + mt + ' M' + r1(mx + 2.4) + ' ' + my + ' V' + mt + ' M' + mx + ' ' + mt + ' V' + r1(mt - 11)
    for (let yy = my; yy - 7 >= mt; yy -= 7) cr += ' M' + r1(mx - 2.4) + ' ' + r1(yy) + ' L' + r1(mx + 2.4) + ' ' + r1(yy - 7)
    add('crane', cr)
    add('craneF', rect(mx - 4, mt + 3.5, 8, 7))
    const j0 = r1(mx - 26), j1 = r1(mx + 78)
    let cj = 'M' + j0 + ' ' + mt + ' H' + j1 + ' M' + j0 + ' ' + r1(mt + 3.5) + ' H' + r1(j1 - 6)
    for (let xx = j0; xx + 6 <= j1 - 6; xx += 6) cj += ' M' + r1(xx) + ' ' + r1(mt + 3.5) + ' L' + r1(xx + 3) + ' ' + mt + ' L' + r1(xx + 6) + ' ' + r1(mt + 3.5)
    cj += ' M' + mx + ' ' + r1(mt - 11) + ' L' + r1(j0 + 2) + ' ' + mt + ' M' + mx + ' ' + r1(mt - 11) + ' L' + r1(j1 - 4) + ' ' + mt
    add('craneJ', cj)
    add('craneW', rect(j0 + 1, mt + 3.5, 9, 8))
    const hx = r1(j1 - 10), hy = r1(mt + 50)
    add('hook', 'M' + hx + ' ' + r1(mt + 3.5) + ' V' + hy)
    add('pal', rect(hx - 7, hy, 14, 4.6))
    add('palJ', 'M' + r1(hx - 7) + ' ' + r1(hy + 2.3) + ' H' + r1(hx + 7) + ' M' + hx + ' ' + hy + ' V' + r1(hy + 2.3) + ' M' + r1(hx - 3.5) + ' ' + r1(hy + 2.3) + ' V' + r1(hy + 4.6) + ' M' + r1(hx + 3.5) + ' ' + r1(hy + 2.3) + ' V' + r1(hy + 4.6))
  }
  // передние стены + кладка + ворота
  const fl = boxZ(390, 610, 594, 610, PH, zb), fr = boxZ(594, 610, 390, 610, PH, zb)
  add('fwL', fl.L); add('fwR', fl.R); add('fwL', fr.L); add('fwR', fr.R); add('fwT', fl.T); add('fwT', fr.T)
  for (let row = 0; PH + 7 * row < zb - 1; row++) {
    const za = PH + 7 * row, zc = Math.min(zb, za + 7)
    if (row > 0) { add('fwC', lineZ([[390, 610, za], [610, 610, za]])); add('fwC', lineZ([[610, 390, za], [610, 610, za]])) }
    for (let u = 390 + (row % 2 ? 11 : 22); u < 608; u += 22) {
      add('fwC', lineZ([[u, 610, za], [u, 610, zc]]))
      if (u < 478 || u > 522) add('fwC', lineZ([[610, u, za], [610, u, zc]]))
    }
  }
  const gatePts: P3[] = [[610, 482, PH], [610, 518, PH], [610, 518, PH + 16]]
  for (let t = 0; t <= 8; t++) { const a = Math.PI * t / 8; gatePts.push([610, 500 + 18 * Math.cos(a), PH + 16 + 8 * Math.sin(a)]) }
  add('gate', polyZ(gatePts))
  if (!built) {
    // строительные леса перед стенами
    const sTop = zt + 4
    ;[398, 446, 494, 542, 590].forEach((x) => { add('scP', lineZ([[x, 624, 0], [x, 624, sTop]])) })
    ;[PH + 13, PH + 27, PH + 41].forEach((z) => { add('scK', lineZ([[394, 624, z], [602, 624, z]])) })
    ;[[398, 446], [494, 542]].forEach((s) => { add('scX', lineZ([[s[0], 624, PH + 13], [s[1], 624, PH + 27]])); add('scX', lineZ([[s[1], 624, PH + 27], [s[0], 624, PH + 41]])) })
    ;[[398, 434, 470], [530, 566, 602]].forEach((sg) => {
      sg.forEach((y) => { add('scP', lineZ([[624, y, 0], [624, y, sTop]])) })
      ;[PH + 13, PH + 27, PH + 41].forEach((z) => { add('scK', lineZ([[624, sg[0] - 4, z], [624, sg[2] + 4, z]])) })
      add('scX', lineZ([[624, sg[0], PH + 13], [624, sg[1], PH + 27]]))
    })
    // чертёж того, что ещё будет: верх стен, башни, студия с флагом
    const bp = (b: { L: string; R: string; T: string }) => { add('bp', b.L); add('bp', b.R); add('bp', b.T) }
    if (zt - zb > 0.5) {
      add('bp', polyZ([[406, 406, zb], [406, 610, zb], [406, 610, zt], [406, 406, zt]]))
      add('bp', polyZ([[406, 406, zb], [610, 406, zb], [610, 406, zt], [406, 406, zt]]))
      bp(boxZ(390, 610, 594, 610, zb, zt)); bp(boxZ(594, 610, 390, 610, zb, zt))
    }
    const TT = PH + 84
    ;([[378, 378], [578, 378], [378, 578], [578, 578]] as Pt[]).forEach((c) => {
      bp(boxZ(c[0], c[0] + 44, c[1], c[1] + 44, PH, TT))
      const ap: P3 = [c[0] + 22, c[1] + 22, TT + 20]
      add('bp', polyZ([[c[0], c[1] + 44, TT], [c[0] + 44, c[1] + 44, TT], ap]))
      add('bp', polyZ([[c[0] + 44, c[1], TT], [c[0] + 44, c[1] + 44, TT], ap]))
    })
    const KT = PH + 80
    bp(boxZ(458, 542, 458, 542, PH, KT))
    const ka: P3 = [500, 500, KT + 18]
    add('bp', polyZ([[458, 542, KT], [542, 542, KT], ka]))
    add('bp', polyZ([[542, 458, KT], [542, 542, KT], ka]))
    const lens: P3[] = [], lens2: P3[] = []
    for (let li = 0; li < 16; li++) {
      const la = Math.PI * 2 * li / 16
      lens.push([500 + 16 * Math.cos(la), 542, PH + 46 + 7.5 * Math.sin(la)])
      lens2.push([500 + 9 * Math.cos(la), 542, PH + 46 + 4.2 * Math.sin(la)])
    }
    add('bpLine', polyZ(lens)); add('bpLine', polyZ(lens2))
    const fp = Z(500, 500, KT + 18), fx = fp[0], fy = fp[1]
    add('bpLine', 'M' + fx + ' ' + fy + ' V' + r1(fy - 26))
    add('bp', polyS([[fx, fy - 26], [fx + 16, fy - 22.5], [fx, fy - 19]]))
  }
  // флаг клана над воротами
  const fg0 = Z(610, 500, zb), fgx = fg0[0], fgy = r1(fg0[1] - 30)
  add('flagPole', 'M' + fgx + ' ' + fg0[1] + ' V' + fgy)
  add('flag', polyS([[fgx, fgy], [fgx + 18, fgy + 1.5], [fgx + 14.5, fgy + 6], [fgx + 18, fgy + 10.5], [fgx, fgy + 11]]))
  const d = {} as Record<MobileCitadelKey, string>
  KEYS.forEach((k) => { d[k] = CZ[k] || '' })
  return { d, craneO: { x: mx, y: mt }, cc, pileTop: Z(464, 462, PH + 10) }
}

/** Слой с Цитаделью телефона (координаты сцены, без кликов — кнопка поверх в MobileCityScene). */
function MobileCitadelSvg({ art, w, h, shOp }: { art: MobileCitadel; w: number; h: number; shOp: number }) {
  const d = art.d
  const p = (k: MobileCitadelKey, style: CSSProperties, extra?: { className?: string; opacity?: number }) =>
    d[k] ? <path d={d[k]} style={style} className={extra?.className} opacity={extra?.opacity} /> : null
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="gc-abs" style={{ overflow: 'visible', pointerEvents: 'none' }}>
      {d.shadow && <path d={d.shadow} fill="#000000" opacity={shOp} />}
      {p('pfL', { fill: 'var(--gc-pf-l)' })}
      {p('pfR', { fill: 'var(--gc-pf-r)' })}
      {p('pfT', { fill: 'var(--gc-pf-t)' })}
      {p('pfJ', { fill: 'none', stroke: 'var(--gc-joint)', strokeWidth: 1 })}
      {p('stL', { fill: 'var(--gc-pf-l)' })}
      {p('stR', { fill: 'var(--gc-pf-r)' })}
      {p('stT', { fill: 'var(--gc-pf-t)' })}
      {p('bwR', { fill: 'var(--gc-cw-r)' })}
      {p('bwL', { fill: 'var(--gc-cw-l)' })}
      {p('bwT', { fill: 'var(--gc-cw-t)' })}
      {p('bwC', { fill: 'none', stroke: 'var(--gc-joint)', strokeWidth: 0.8 })}
      {p('pileL', { fill: 'var(--gc-pile-l)' })}
      {p('pileR', { fill: 'var(--gc-pile-r)' })}
      {p('pileT', { fill: 'var(--gc-pile-t)' })}
      {p('pileJ', { fill: 'none', stroke: 'rgba(0,0,0,.28)', strokeWidth: 0.8 })}
      {p('crA', { fill: 'var(--gc-cr-a)' })}
      {p('crB', { fill: 'var(--gc-cr-b)' })}
      {p('coinS', { fill: 'var(--gc-coin-d)' })}
      {p('coinT', { fill: 'var(--gc-coin)' })}
      {p('coinJ', { fill: 'none', stroke: 'var(--gc-coin-d)', strokeWidth: 0.8 })}
      {p('crane', { fill: 'none', stroke: 'var(--gc-crane)', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })}
      {p('craneF', { fill: 'var(--gc-crane)' })}
      {d.craneJ && (
        <g className="gc-crane" style={{ transformOrigin: `${art.craneO.x}px ${art.craneO.y}px` }}>
          {p('craneJ', { fill: 'none', stroke: 'var(--gc-crane)', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })}
          {p('craneW', { fill: 'var(--gc-pole)' })}
          {p('hook', { fill: 'none', stroke: 'var(--gc-pole)', strokeWidth: 1 })}
          {p('pal', { fill: 'var(--gc-pile-l)' })}
          {p('palJ', { fill: 'none', stroke: 'rgba(0,0,0,.3)', strokeWidth: 0.8 })}
        </g>
      )}
      {p('fwL', { fill: 'var(--gc-cw-l)' })}
      {p('fwR', { fill: 'var(--gc-cw-r)' })}
      {p('fwT', { fill: 'var(--gc-cw-t)' })}
      {p('fwC', { fill: 'none', stroke: 'var(--gc-joint)', strokeWidth: 0.8 })}
      {p('gate', { fill: 'var(--gc-gate)' })}
      {p('scP', { fill: 'none', stroke: 'var(--gc-wood)', strokeWidth: 1.3, strokeLinecap: 'round' })}
      {p('scX', { fill: 'none', stroke: 'var(--gc-wood)', strokeWidth: 0.9, strokeLinecap: 'round', opacity: 0.7 })}
      {p('scK', { fill: 'none', stroke: 'var(--gc-wood)', strokeWidth: 2.4, strokeLinecap: 'round' })}
      {p('bp', { fill: 'var(--gc-bp-fill)', stroke: 'var(--gc-bp)', strokeWidth: 1, strokeDasharray: '3 3', strokeLinejoin: 'round', strokeOpacity: 0.6 })}
      {p('bpLine', { fill: 'none', stroke: 'var(--gc-bp)', strokeWidth: 1.2, strokeDasharray: '3 3', strokeLinecap: 'round', strokeOpacity: 0.7 })}
      {p('flagPole', { fill: 'none', stroke: 'var(--gc-pole)', strokeWidth: 1.4, strokeLinecap: 'round' })}
      {p('flag', { fill: 'var(--gc-gold)' }, { className: 'gc-flag' })}
    </svg>
  )
}

export default memo(MobileCitadelSvg)

/** Хук: слои Цитадели телефона считаются только при смене раскладки, стен или «построена». */
export function useMobileCitadel(L: MobileLayout, prog: number, built: boolean): MobileCitadel {
  return useMemo(() => mobileCitadelArt(L, prog, built), [L, prog, built])
}
