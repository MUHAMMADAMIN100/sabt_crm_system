/**
 * «Игра» · Главный город по макету (04.12.2026): сцена телефона — перенос карты
 * biz-design/MobileCity.dc.html (камера 390×446, масштаб 0.6): обрыв и земля с сеткой, участки
 * домов, кольцо дорожек вокруг Цитадели, ваш дом — золотой участок и золотая дорожка к Цитадели,
 * Цитадель телефона (стены растут из кирпичей, кран, леса, чертёж), домики с «коммуналкой»
 * (рисунок телефона), человечки у домов, фонари, деревья на свободной земле, строители идут к
 * воротам, таблички с именами.
 *
 * В макете четыре дома — первые четыре стоят ровно там же (ваш — справа снизу). Если людей
 * больше, дома встают на ту же решётку дальше от центра; сцена шире экрана — её двигает внешний
 * usePanZoom. Размер — mobileSceneSize(число домов). Клики — как на компьютере: onPick.
 *
 * v3 (05.12.2026, п.7–8): офис — на следующей свободной клетке решётки после домов. Кто на
 * смене — там (до 6 мест, «печатает»), над ним значок «чем занят» (название — у себя и у основателя;
 * у основателя пузыри лесенкой — каждый на своей высоте, не наползают; издалека — только значки);
 * перерыв — у кофе, на выезде / на встрече — тоже у офиса со своим значком. Дома — человечка
 * нет, над крышей «z z z»; отпуск — чемодан. Касание человечка — окно с деталями.
 */
import { memo, useId, useMemo, type CSSProperties } from 'react'
import Npc from '@/components/game/art/NpcArt'
import PresenceDot from '@/components/game/PresenceDot'
import { segDist, type RoadSegment } from '@/lib/game/iso'
import { tip } from '@/lib/game/tips'
import type { CityHouse, CityView, NpcLook } from '@/types/game'
import {
  MICON, mobileHouseArt, mobileLayout, mobileOfficeArt, mobileRoleIconPath, mobileRoute, pointAt, r1, walkKeyframes,
  type MobileLayout, type Pt,
} from './cityArt'
import MobileCitadelSvg, { useMobileCitadel } from './CitadelArt'
import { BrickIcon, LineIcon, houseTipText, presenceWord, unlockLevel, type PickFn } from './CityScene'
import { activityOf, doingText, spotOf, type Spot } from './cityActivity'
import { Bubble, Zzz, useStableSlots, workerAria, type Worker } from './CityOffice'
import './city.css'

export interface MobileCitySceneProps {
  data: CityView
  night: boolean
  /** Основатель: названия в пузырях офиса видны (при масштабе ≥ 0.9). */
  isFounder?: boolean
  highlight?: ReadonlySet<string> | null
  onPick: PickFn
}

/** Размер сцены телефона под число домов (для bounds у usePanZoom). */
export function mobileSceneSize(houses: number): { w: number; h: number; cx: number; cy: number } {
  const L = mobileLayout(houses + 1)
  const c = L.P(500, 500)
  return { w: L.w, h: L.h, cx: c.x, cy: c.y }
}

/**
 * Точка сцены телефона в центре «как было» (полный экран): свой дом, офис или Цитадель.
 * Повторяет раскладку MobileCityScene: ваш дом — первая клетка, офис — следующая после домов.
 */
export function mobileFocusPoint(houses: CityHouse[], what: 'me' | 'office' | 'citadel'): { x: number; y: number } {
  const L = mobileLayout(houses.length + 1)
  const n = Math.min(houses.length, Math.max(0, L.slots.length - 1))
  if (what === 'me' && houses.slice(0, n).some((h) => h.isMe) && L.slots[0]) {
    const p = L.P(L.slots[0][0], L.slots[0][1])
    return { x: p.x, y: p.y - 30 }
  }
  if (what === 'office') {
    const g = L.slots[n] ?? [500, 140]
    const p = L.P(g[0], g[1])
    return { x: p.x, y: p.y - 40 }
  }
  const c = L.P(500, 500)
  return { x: c.x, y: c.y - 39 }
}

const HS = 104, NPC = 30, NPCW = Math.round(NPC * 40 / 52), WALK = 26, WALKW = Math.round(WALK * 40 / 52)
/** Человечек в офисе телефона. */
const ONPC = 24, ONPCW = Math.round(ONPC * 40 / 52)

const BUILDERS: (NpcLook & { name: string })[] = [
  { name: 'Строитель', skin: '#E0AC83', hair: '#3A2E24', hairStyle: 'cap', shirt: '#F59E0B', pants: '#2B3445', acc: 'none', tie: false },
  { name: 'Строитель', skin: '#C98E66', hair: '#1B1B1F', hairStyle: 'cap', shirt: '#FB923C', pants: '#334155', acc: 'none', tie: false },
]

/** Коммуналка словами (UK макета телефона). */
const UK = {
  ai: ['свет есть', 'нет света'], tg: ['вода есть', 'нет воды'], shift: ['тепло есть', 'нет тепла'], rest: ['сад цветёт', 'сад завял'],
} as const
function utilChips(h: CityHouse): string {
  const u = h.util
  return (['ai', 'tg', 'shift', 'rest'] as const).map((k) => u[k] == null ? `${k === 'shift' ? 'тепло' : k === 'rest' ? 'сад' : k === 'ai' ? 'свет' : 'вода'}: не сегодня` : UK[k][u[k] ? 0 : 1]).join(', ')
}

type Box = { x: number; y: number; w: number; h: number }
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const mod = (v: number, m: number) => ((v % m) + m) % m

function MobileCityScene({ data, night, isFounder = false, highlight, onPick }: MobileCitySceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const c = data.citadel
  // +1 клетка — офис (следующая свободная после домов)
  const L: MobileLayout = useMemo(() => mobileLayout(data.houses.length + 1), [data.houses.length])
  // ваш дом — на место макета (справа снизу), остальные — по порядку сервера
  const houses = useMemo(() => {
    const list = data.houses.slice(0, Math.max(0, L.slots.length - 1))
    const i = list.findIndex((h) => h.isMe)
    if (i > 0) { const [m] = list.splice(i, 1); list.unshift(m) }
    return list.map((h, k) => ({ h, g: L.slots[k] }))
  }, [data.houses, L])
  const me = houses.find((x) => x.h.isMe) ?? null
  const og: Pt = L.slots[houses.length] ?? [500, 140]
  const people = useMemo(() => houses.map((x): Worker => { const a = activityOf(x.h); return { h: x.h, a, spot: spotOf(a) } }), [houses])
  const spots = useMemo(() => new Map(people.map((w) => [w.h.userId, w.spot])), [people])
  const atWork = useMemo(() => people.filter((w) => w.spot !== 'home' && w.spot !== 'sleep' && w.spot !== 'vacation'), [people])
  const seatOf = useStableSlots(atWork.map((w) => w.h.userId), 6, me?.h.userId ?? null)
  const oart = useMemo(() => mobileOfficeArt(L, og, night), [L, og[0], og[1], night]) // eslint-disable-line react-hooks/exhaustive-deps
  const onShift = people.filter((w) => w.a.state === 'work' || w.a.state === 'break').length
  const bq = c.req.find((r) => r.key === 'bricks')
  const prog = bq ? (bq.have != null && bq.need ? bq.have / bq.need : (Number(bq.pct) || 0) / 100) : 0.5
  const built = !c.nextLevel
  const cz = useMobileCitadel(L, prog, built)
  const lampAt = unlockLevel(c.levels, /фонар/i)
  const lampsOn = lampAt == null || c.level >= lampAt
  const nWalk = Math.min(2, Math.max(0, Math.round(data.builders.busy || 0)))

  const geo = useMemo(() => {
    const { P, E } = L
    const lo = -E, hi = 1000 + E
    const line = (pts: { x: number; y: number }[], close = false) => pts.map((q, i) => (i ? 'L ' : 'M ') + q.x + ' ' + q.y).join(' ') + (close ? ' Z' : '')
    const quad = (x0: number, y0: number, x1: number, y1: number, dy = 0) =>
      line([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)].map((q) => ({ x: q.x, y: r1(q.y + dy) })), true)
    const grid: string[] = []
    for (let gv = lo + 60; gv < hi; gv += 110) { grid.push(line([P(gv, lo), P(gv, hi)])); grid.push(line([P(lo, gv), P(hi, gv)])) }
    const ring = line([P(345, 345), P(655, 345), P(655, 655), P(345, 655)], true)
    const routes = [...houses.map((x) => mobileRoute(x.g)), mobileRoute(og)]
    const segs: RoadSegment[] = [[345, 345, 655, 345], [655, 345, 655, 655], [655, 655, 345, 655], [345, 655, 345, 345]]
    routes.forEach((r) => { for (let i = 1; i < r.length; i++) segs.push([r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]]) })
    const extra: string[] = []
    if (nWalk >= 2) { extra.push(line([P(655, 820), P(655, 655)])); segs.push([655, 820, 655, 655]) }
    let myRoad = ''
    if (me) {
      const r = mobileRoute(me.g)
      if (r.length >= 2) {
        const a = r[0], b = r[1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const s: Pt = [a[0] + (b[0] - a[0]) * 30 / len, a[1] + (b[1] - a[1]) * 30 / len]
        const z = r[r.length - 1], y = r[r.length - 2], l2 = Math.hypot(z[0] - y[0], z[1] - y[1]) || 1
        const e: Pt = [z[0] + (z[0] - y[0]) * 11 / l2, z[1] + (z[1] - y[1]) * 11 / l2]
        myRoad = line([s, ...r.slice(1, -1), e].map((q) => P(q[0], q[1])))
      }
    }
    return {
      cliff: quad(lo, lo, hi, hi, 10), ground: quad(lo, lo, hi, hi), grid: grid.join(' '),
      lots: houses.map((x) => quad(x.g[0] - 62, x.g[1] - 62, x.g[0] + 62, x.g[1] + 62)).join(' '),
      // участок офиса рисует сам офис (плитка террасы)
      myLot: me ? quad(me.g[0] - 62, me.g[1] - 62, me.g[0] + 62, me.g[1] + 62) : '',
      roads: [ring, ...routes.map((r) => line(r.map((q) => P(q[0], q[1])))), ...extra].join(' '),
      myRoad, segs,
    }
  }, [L, houses, me, nWalk, og])

  // Спрайты по глубине (x + y земли), как sprites макета; рамки — чтобы деревья и фонари ничего не закрывали.
  const scene = useMemo(() => {
    const { P, E } = L
    const cc = cz.cc
    const boxes: Box[] = [{ x: cc.x - 105, y: cc.y - 184, w: 210, h: 42 }, { x: cc.x - 91, y: cc.y - 136, w: 182, h: 182 }]
    { const o = P(og[0], og[1]); boxes.push({ x: o.x - 56, y: o.y - 70, w: 112, h: 96 }) }
    const placed = houses.map((x, i) => {
      const p = P(x.g[0], x.g[1])
      boxes.push({ x: p.x - 30, y: p.y - 62, w: 60, h: 80 })
      const nx = p.x + 26, ny = p.y + 4
      boxes.push({ x: nx - NPCW / 2, y: ny - NPC, w: NPCW, h: NPC })
      const t1 = x.h.isMe ? 'Ваш дом' : x.h.name
      const tw = t1.length * 7 + 34
      boxes.push({ x: p.x - tw / 2, y: p.y + 16, w: tw, h: 22 })
      const hours = x.h.util.rest === false && x.h.util.weekHours ? Math.round(x.h.util.weekHours) : 0
      // табличка часов — слева от дома (макет); у домов справа от Цитадели и выше её низа — справа, чтобы не лечь на стены
      const hx = p.x > cc.x && p.y < cc.y + 70 ? r1(p.x + 52) : r1(p.x - 52)
      if (hours) boxes.push({ x: hx - 30, y: p.y - 8, w: 60, h: 22 })
      return { ...x, X: p.x, Y: p.y, depth: x.g[0] + x.g[1], i, t1, hours, hx }
    })
    const lamps: { x: number; y: number; depth: number }[] = []
    if (lampsOn) {
      ;([[742, 472], [528, 680], [258, 528], [528, 300]] as Pt[]).forEach((q) => {
        const f = P(q[0], q[1]), lb = { x: f.x - 6, y: f.y - 24, w: 12, h: 26 }
        if (boxes.some((o) => hit(lb, o))) return
        lamps.push({ x: r1(f.x - 4), y: r1(f.y - 22), depth: q[0] + q[1] })
        boxes.push(lb)
      })
    }
    const trees: { x: number; y: number; w: number; h: number; depth: number }[] = []
    const lo = -E, hi = 1000 + E, k0 = Math.floor(lo / 92), k1 = Math.ceil(hi / 92)
    for (let tx = k0; tx <= k1; tx++) {
      for (let ty = k0; ty <= k1; ty++) {
        if (mod(tx * 7 + ty * 13, 3) === 0) continue
        const px = tx * 92 + 26 + mod(tx * 37 + ty * 53, 40), py = ty * 92 + 26 + mod(tx * 29 + ty * 41, 40)
        if (px > hi - 30 || py > hi - 30 || px < lo + 20 || py < lo + 20) continue
        if (px > 318 && px < 682 && py > 318 && py < 682) continue
        if (houses.some((h) => Math.abs(px - h.g[0]) < 90 && Math.abs(py - h.g[1]) < 90)) continue
        if (Math.abs(px - og[0]) < 90 && Math.abs(py - og[1]) < 90) continue
        if (geo.segs.some((s) => segDist(px, py, s) < 42)) continue
        const f = P(px, py), ts = 16 + mod(tx + ty, 3) * 3, th = Math.round(ts * 1.35)
        const tb = { x: f.x - ts / 2, y: f.y - th, w: ts, h: th }
        if (tb.y < L.oy + 100) continue
        if (boxes.some((o) => hit(tb, o))) continue
        trees.push({ x: r1(tb.x), y: r1(tb.y), w: ts, h: th, depth: px + py })
        boxes.push(tb)
      }
    }
    return { placed, lamps, trees }
  }, [L, houses, cz.cc, lampsOn, geo.segs, og])

  // строители идут к воротам Цитадели по дорожкам (walker макета; здесь — transform по точкам)
  const walkers = useMemo(() => {
    const defs = [
      { pts: [[500, 705], [500, 655], [655, 655], [655, 520], [644, 520]] as Pt[], dur: 17, delay: -2, rest: 0.3 },
      { pts: [[655, 820], [655, 655], [655, 480], [644, 480]] as Pt[], dur: 15, delay: -9, rest: 0.25 },
    ]
    return defs.slice(0, nWalk).map((w, i) => {
      const pts = w.pts.map((q) => { const p = L.P(q[0], q[1]); return [p.x, p.y] as Pt })
      const name = `gc-mwalk-${uid}-${i}`
      return { name, look: BUILDERS[i], dur: w.dur, delay: w.delay, rest: pointAt(pts, w.rest), css: walkKeyframes(name, pts, WALKW / 2, WALK) }
    })
  }, [nWalk, L, uid])
  const walkCss = walkers.map((w) => w.css).join('') +
    (walkers.length ? '@media (prefers-reduced-motion:no-preference){' + walkers.map((w) => `.${w.name}{animation:${w.name} ${w.dur}s linear ${w.delay}s infinite}`).join('') + '}' : '')

  const cc = cz.cc
  const next = c.nextLevel
  const worst = c.req.reduce<CityView['citadel']['req'][number] | null>((w, q) => (!w || q.days > w.days ? q : w), null)
  const etaShort = c.ready ? 'можно улучшать' : worst && worst.days > 0 ? worst.etaText.replace(/^через\s+/, '') : (c.bottleneck ? 'узкое место — ' + c.bottleneck.toLowerCase() : 'можно улучшать')
  const citAria = `Цитадель, ур. ${c.level} «${c.name}»${next ? `. Стройка ур. ${next} «${c.nextName ?? ''}» — ${etaShort}` : ' — построена'}. Подробнее`

  type Sp = { depth: number; key: string; node: JSX.Element }
  const sprites: Sp[] = []
  scene.placed.forEach((x) => {
    const sp: Spot = spots.get(x.h.userId) ?? 'sleep'
    sprites.push({ depth: x.depth, key: 'h' + x.h.userId, node: <MHouse key={'h' + x.h.userId} x={x} night={night} onPick={onPick} spot={sp} /> })
    if (sp === 'home') {
      const nx = x.X + 26, ny = x.Y + 4, home = false
      sprites.push({ depth: x.depth + 5, key: 'n' + x.h.userId, node: (
        <span key={'n' + x.h.userId} style={{ position: 'absolute', left: r1(nx - NPCW / 2), top: r1(ny - NPC), width: NPCW, height: NPC }}>
          <span aria-hidden="true" style={{ position: 'absolute', inset: 0, opacity: home ? 0.5 : 1, pointerEvents: 'none' }}>
            <Npc look={x.h.look} size={NPC} act work label={x.h.name} />
          </span>
          <span aria-hidden="true" style={{ position: 'absolute', left: NPCW / 2 - 5, top: -12, display: 'flex', alignItems: 'center', gap: 2, lineHeight: 0, pointerEvents: 'none' }}>
            <PresenceDot presence={x.h.presence} size={9} />
            {x.h.presence === 'break' && <span className="gc-coffee" style={{ background: 'var(--gc-plate)' }}>☕</span>}
          </span>
          <button type="button" className="gc-mnpc" tabIndex={-1} aria-hidden="true" style={{ left: 0, top: 0, width: NPCW, height: NPC }}
            onClick={(e) => onPick('npc', x.h.userId, e.currentTarget)} />
        </span>
      ) })
    }
  })
  {
    const o = L.P(og[0], og[1])
    const C = oart.c, lit = onShift > 0
    const shown = atWork.filter((w) => seatOf.has(w.h.userId))
    const extra = atWork.length - shown.length
    sprites.push({ depth: og[0] + og[1], key: 'office', node: (
      <span key="office">
        <svg aria-hidden="true" className="gc-abs" width={L.w} height={L.h} viewBox={`0 0 ${L.w} ${L.h}`} style={{ overflow: 'visible', pointerEvents: 'none' }}>
          <path d={oart.pad} style={{ fill: C.pad, stroke: 'var(--gc-edge-hi)', strokeWidth: 1 }} />
          <path d={oart.wallL} style={{ fill: C.wallL }} />
          <path d={oart.winL} className={lit ? 'gc-win' : undefined} style={{ fill: lit ? C.winLit : C.win }} />
          <path d={oart.wallR} style={{ fill: lit ? C.glassLit : C.glass }} />
          <path d={oart.door} style={{ fill: C.door }} />
          <path d={oart.roof} style={{ fill: C.roof }} />
          <circle cx={oart.coffee[0]} cy={oart.coffee[1] - 6} r="4" style={{ fill: '#DC2626' }} />
        </svg>
        <button type="button" className="gc-mhouse" aria-label={`Офис: ${onShift} на смене. Кто чем занят`} {...tip('office')}
          onClick={(e) => onPick('office', 'office', e.currentTarget)}
          style={{ left: r1(o.x - 52), top: r1(o.y - 70), width: 104, height: 72 }} />
        {shown.map((w) => {
          const i = seatOf.get(w.h.userId)!
          const f = w.spot === 'coffee' ? oart.coffee : oart.seats[i]
          const dx = w.spot === 'coffee' ? (i % 3) * 10 - 10 : 0
          return (
            <span key={'ow' + w.h.userId} className="gc-wk" style={{ transform: `translate(${r1(f[0] + dx - ONPCW / 2)}px, ${r1(f[1] - ONPC)}px)`, width: ONPCW, height: ONPC }}>
              <span className="gc-wk-s"><Npc look={w.h.look} size={ONPC} act={w.spot !== 'coffee'} work={w.spot === 'desk'} bob={w.spot !== 'desk'} delay={`${(i * 0.31).toFixed(2)}s`} label={w.h.name} /></span>
              {w.spot === 'coffee' && <span className="gc-wk-cup" aria-hidden="true">☕</span>}
              {w.spot !== 'coffee' && doingText(w.a) && (
                <Bubble a={w.a} me={w.h.isMe} on={w.h.isMe || isFounder} level={isFounder ? i : i % 2} step={isFounder ? 19 : undefined} h={ONPC} onClick={(el) => onPick('npc', w.h.userId, el)} />
              )}
              <button type="button" className="gc-wkbtn" data-wk={w.h.userId} aria-label={workerAria(w.h, w.a)}
                {...tip([w.h.isMe ? 'Вы' : w.h.name, doingText(w.a) ?? 'На смене'])}
                style={{ left: -10, top: -10, width: ONPCW + 20, height: ONPC + 14 }}
                onClick={(e) => onPick('npc', w.h.userId, e.currentTarget)} />
            </span>
          )
        })}
        <span className="gc-mplate" aria-hidden="true" style={{ left: oart.sign[0], top: oart.sign[1], padding: '2px 8px 3px', border: `1px solid ${lit ? 'var(--gc-ok)' : 'var(--gc-line)'}` }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, lineHeight: '16px', fontWeight: 700 }}>
            <i style={{ width: 7, height: 7, borderRadius: '50%', background: lit ? 'var(--gc-ok)' : 'var(--gc-muted)' }} />
            Офис · {onShift ? `${onShift} на смене` : 'никого'}{extra > 0 ? ` (+${extra})` : ''}
          </span>
        </span>
      </span>
    ) })
  }
  sprites.push({ depth: 1000, key: 'cit', node: (
    <span key="cit">
      <MobileCitadelSvg art={cz} w={L.w} h={L.h} shOp={night ? 0.3 : 0.15} />
      <button type="button" className="gc-mcbtn" style={{ left: r1(cz.cc.x - 83), top: r1(cz.cc.y - 140) }} aria-label={citAria}
        onClick={(e) => onPick('citadel', 'citadel', e.currentTarget)} />
    </span>
  ) })
  scene.trees.forEach((t, i) => sprites.push({ depth: t.depth, key: 't' + i, node: (
    <span key={'t' + i} aria-hidden="true" style={{ position: 'absolute', left: t.x, top: t.y, width: t.w, height: t.h, pointerEvents: 'none' }}>
      <span style={{ position: 'absolute', left: '50%', bottom: -3, width: '70%', height: 8, transform: 'translateX(-50%)', borderRadius: '50%', background: 'rgba(0,0,0,.25)' }} />
      <span style={{ position: 'absolute', left: '50%', bottom: 0, width: 3, height: '30%', transform: 'translateX(-50%)', borderRadius: 1, background: 'var(--gc-pole)' }} />
      <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '78%', borderRadius: '50% 50% 46% 46%', background: 'radial-gradient(circle at 36% 30%, var(--gc-tree-top) 0 44%, var(--gc-tree) 82%)' }} />
    </span>
  ) }))
  scene.lamps.forEach((l, i) => sprites.push({ depth: l.depth, key: 'l' + i, node: (
    <span key={'l' + i} aria-hidden="true" style={{ position: 'absolute', left: l.x, top: l.y, width: 8, height: 22, pointerEvents: 'none' }}>
      <span style={{ position: 'absolute', left: 3, top: 6, width: 2, height: 16, borderRadius: 1, background: 'var(--gc-pole)' }} />
      <span style={{ position: 'absolute', left: 0, top: 0, width: 8, height: 8, borderRadius: '50%', background: 'var(--gc-lamp)', boxShadow: '0 0 10px 4px var(--gc-lamp-glow)' }} />
    </span>
  ) }))
  sprites.sort((a, b) => a.depth - b.depth)

  return (
    <div className="gc-board" style={{ width: L.w, height: L.h }}>
      <svg aria-hidden="true" className="gc-abs" width={L.w} height={L.h} viewBox={`0 0 ${L.w} ${L.h}`} style={{ overflow: 'visible', pointerEvents: 'none' }}>
        <path d={geo.cliff} style={{ fill: 'var(--gc-cliff)' }} />
        <path d={geo.ground} style={{ fill: 'var(--gc-ground)', stroke: 'var(--gc-edge-hi)', strokeWidth: 1.5, strokeLinejoin: 'round' }} />
        <path d={geo.grid} style={{ fill: 'none', stroke: 'var(--gc-tile)', strokeWidth: 1 }} />
        {geo.lots && <path d={geo.lots} style={{ fill: 'var(--gc-ground-2)' }} />}
        {geo.myLot && <path d={geo.myLot} style={{ fill: 'var(--gc-pool)' }} />}
        <path d={geo.roads} style={{ fill: 'none', stroke: 'var(--gc-curb)', strokeWidth: 15, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        <path d={geo.roads} style={{ fill: 'none', stroke: 'var(--gc-road)', strokeWidth: 11, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        <path d={geo.roads} style={{ fill: 'none', stroke: 'var(--gc-road-line)', strokeWidth: 1.3, strokeDasharray: '4 6', strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        {geo.myRoad && (
          <>
            <path d={geo.myRoad} style={{ fill: 'none', stroke: 'var(--gc-gold)', strokeWidth: 11, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.22 }} />
            <path d={geo.myRoad} style={{ fill: 'none', stroke: 'var(--gc-gold)', strokeWidth: 3, strokeDasharray: '2 6', strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          </>
        )}
      </svg>

      {scene.placed.filter((x) => x.h.util.ai === true && x.h.presence !== 'vacation').map((x) => (
        <span key={'pool' + x.h.userId} aria-hidden="true" style={{ position: 'absolute', left: r1(x.X - 56), top: r1(x.Y - 28), width: 112, height: 56, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gc-pool), transparent)', pointerEvents: 'none' }} />
      ))}
      {scene.placed.map((x) => {
        const hl = !!highlight?.has(x.h.userId)
        if (!hl && !x.h.isMe) return null
        const st: CSSProperties = hl
          ? { border: '2.5px solid var(--gc-ring)', background: 'var(--gc-ring-soft)', boxShadow: '0 0 0 4px var(--gc-ring-soft)' }
          : { border: '2px solid var(--gc-gold)', background: 'transparent', boxShadow: '0 0 14px 2px var(--gc-pool)' }
        return <span key={'ring' + x.h.userId} aria-hidden="true" className={hl ? 'gc-ring' : undefined}
          style={{ position: 'absolute', left: r1(x.X - 50), top: r1(x.Y - 23), width: 100, height: 50, boxSizing: 'border-box', borderRadius: '50%', pointerEvents: 'none', ...st }} />
      })}

      {sprites.map((s) => s.node)}

      {walkCss && <style>{walkCss}</style>}
      {walkers.map((w) => (
        <span key={w.name} aria-hidden="true" className={`gc-walker ${w.name}`}
          style={{ width: WALKW, height: WALK, transform: `translate(${r1(w.rest[0] - WALKW / 2)}px, ${r1(w.rest[1] - WALK)}px)` }}>
          <Npc look={w.look} size={WALK} walk label="Строитель клана несёт кирпичи в Цитадель" />
          <span style={{ position: 'absolute', left: WALKW / 2 - 6, top: -9 }}><BrickIcon w={12} h={11} /></span>
        </span>
      ))}

      {scene.placed.map((x) => (
        <span key={'pl' + x.h.userId} aria-hidden="true">
          <span className="gc-mplate" style={{ left: x.X, top: r1(x.Y + 16), padding: '2px 8px 3px', border: x.h.isMe ? '1.5px solid var(--gc-gold)' : '1px solid var(--gc-line)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', fontWeight: x.h.isMe ? 700 : 600, color: x.h.isMe ? 'var(--gc-gold-text)' : 'var(--gc-text)' }}>
              <LineIcon d={x.h.isMe ? MICON.home : mobileRoleIconPath(x.h.roleLabel)} size={12} w={2.3} />{x.t1}
            </span>
          </span>
          {x.hours > 0 && (
            <span className="gc-mplate" style={{ left: x.hx, top: r1(x.Y - 8), padding: '2px 8px', border: '1px solid var(--gc-care-line)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', fontWeight: 700, color: 'var(--gc-care)' }}>
                <LineIcon d={MICON.leaf} size={12} w={2.3} />{x.hours} ч
              </span>
            </span>
          )}
        </span>
      ))}

      <div aria-hidden="true" className="gc-mplate" style={{ left: cc.x, top: r1(cc.y - 182), padding: '3px 11px 4px', borderRadius: 12, border: '1px solid var(--gc-gold-line)', boxShadow: '0 4px 12px var(--gc-shadow)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, lineHeight: '17px', fontWeight: 700 }}>
          <LineIcon d={MICON.castle} size={14} w={2.2} color="var(--gc-gold-text)" />Цитадель · ур. {c.level}
        </span>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>
          {next ? `стройка ур. ${next} «${c.nextName ?? ''}» · ${etaShort}` : `«${c.name}» — построена`}
        </span>
      </div>
    </div>
  )
}

export default memo(MobileCityScene)

/** Домик телефона: кнопка 104×104, рисунок viewBox 120 (sprites.isH макета). */
const MHouse = memo(function MHouse({ x, night, onPick, spot }: {
  x: { h: CityHouse; X: number; Y: number }; night: boolean; onPick: PickFn; spot: Spot
}) {
  const h = x.h, u = h.util
  const vacation = h.presence === 'vacation'
  const home = h.presence === 'away' || h.presence === 'off'
  const light = u.ai === true && !vacation, water = u.tg === true, garden = u.rest !== false
  const heat = u.shift === true && !vacation
  const art = useMemo(() => mobileHouseArt({ floors: 1, roof: h.look?.shirt, light, water, heat, garden, night }), [h.look?.shirt, light, water, heat, garden, night])
  const d = art.d, c = art.c
  const p = (k: keyof typeof d, fill: string, extra?: Record<string, string | number>) => d[k] ? <path d={d[k]} fill={fill} {...extra} /> : null
  const aria = `${h.isMe ? 'Ваш дом' : 'Дом: ' + h.name}: ${presenceWord(h)}. ${utilChips(h)}. Подробнее`
  return (
    <button type="button" className="gc-mhouse" aria-label={aria} onClick={(e) => onPick('house', h.userId, e.currentTarget)}
      {...tip([h.isMe ? 'Ваш дом' : h.name, houseTipText(spot, h)])}
      style={{ left: r1(x.X - HS / 2), top: r1(x.Y - HS * 0.8) }}>
      <svg aria-hidden="true" width={HS} height={HS} viewBox="0 0 120 120" style={{ display: 'block', overflow: 'visible', opacity: home ? 0.62 : 1 }}>
        <ellipse cx="60" cy="98" rx="36" ry="18" fill="#000000" opacity={night ? 0.3 : 0.15} />
        {p('wL', c.wL)}
        {p('wR', c.wR)}
        {p('door', c.door)}
        <g className={light && h.presence === 'working' ? 'gc-win' : undefined}>
          {!home && art.haloOp > 0 && d.win && <path d={d.win} fill="none" stroke="#FCD34D" strokeWidth="4" strokeLinejoin="round" opacity={art.haloOp} />}
          {p('win', vacation ? '#7A5A3A' : c.win)}
        </g>
        {p('roofA', c.roofA)}
        {p('roofB', c.roofB)}
        {p('chL', c.chL)}
        {p('chR', c.chR)}
        {p('chT', c.chT)}
        {d.smoke && <path className="gc-smoke" d={d.smoke} fill={c.smoke} />}
        {d.smoke && <path className="gc-smoke gc-smoke-2" d={d.smoke} fill={c.smoke} />}
        {d.smoke && <path className="gc-smoke gc-smoke-3" d={d.smoke} fill={c.smoke} />}
        {p('soil', c.soil)}
        {p('dry', c.dry)}
        {d.stem && <path d={d.stem} fill="none" stroke={c.stem} strokeWidth="0.9" strokeLinecap="round" />}
        {p('bush', c.bush)}
        {p('bushH', c.bushH)}
        {p('flA', '#F9A8D4')}
        {p('flB', '#FDE68A')}
        {p('wTop', c.wTop)}
        {p('wIn', c.wIn)}
        {p('wHi', '#FFFFFF', { opacity: 0.6 })}
        {d.crack && <path d={d.crack} fill="none" stroke="#2A2018" strokeWidth="0.8" strokeLinecap="round" />}
        {p('wBand', c.wBand)}
        {d.wPost && <path d={d.wPost} fill="none" stroke="#6B4F35" strokeWidth="1.3" strokeLinecap="round" />}
        {p('wRoof', c.wRoof)}
      </svg>
      {spot === 'sleep' && <Zzz style={{ left: 66, top: 2 }} />}
      {vacation && (
        <span aria-hidden="true" style={{ position: 'absolute', left: 74, top: 70, width: 22, height: 20 }}>
          <svg width="22" height="20" viewBox="0 0 22 20">
            <path d="M8 4 V2 H14 V4" style={{ fill: 'none', stroke: '#5A3E2B', strokeWidth: 1.6 }} />
            <path d="M3 4 H19 A1.5 1.5 0 0 1 20.5 5.5 V17 A1.5 1.5 0 0 1 19 18.5 H3 A1.5 1.5 0 0 1 1.5 17 V5.5 A1.5 1.5 0 0 1 3 4 Z" style={{ fill: '#C2410C' }} />
            <path d="M6 4 V18.5 M16 4 V18.5" style={{ fill: 'none', stroke: '#FDBA74', strokeWidth: 1.6 }} />
          </svg>
        </span>
      )}
    </button>
  )
})
