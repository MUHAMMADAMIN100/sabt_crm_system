/**
 * «Игра» v3 · Главный город: офис и «чем занят» (владелец 05.12.2026, п.7–8; UX f3).
 *
 * Офис — здание слева от Цитадели и терраса с двумя длинными столами. Кто на смене — сидит за
 * своим столом и «печатает» (руки, кивок, работа по роли), раз в 25–45 с (сид по userId) встаёт
 * и проходится: задний ряд — к двери, передний — к кофе-точке, и возвращается. Перерыв — у кофе
 * с ☕, встреча — у круглого стола переговорной, съёмка — у машины «на выезде». Дома — спят (zzz
 * над крышей рисует сцена), отпуск — чемодан.
 *
 * Над каждым работающим — пузырь «чем занят»: значок вида работы в цвете бизнеса; название
 * задачи (себе и основателю) или «Монтаж · Namo» (остальным). С названием — не больше трёх
 * пузырей (ваш — всегда), и только те, что ни с кем не пересекаются и не закрывают вывески «Офис»,
 * «N на смене» и «Своя студия» (layoutBubbles: подбирает высоту 0…3); у остальных — только значок,
 * название — при наведении/фокусе (v3.1, тесты 05.12: у основателя 5–8 пузырей наползали друг на
 * друга и на вывеску Студии). Соседние пузыри — на разной высоте (шаг 16 px), ширина не больше 140 px.
 * Издалека (масштаб карты < 0.9, класс gc-far) — только значки. Клик по человечку или пузырю —
 * окно с деталями (onPick('npc')), по зданию или «N на смене» — список офиса (onPick('office')).
 * Список «Кто чем занят» (OfficeList) — в панели рядом с картой, открыт сразу (п.8).
 *
 * Слои внутри офиса (z-index): здание → задний ряд → стол A → передний ряд → стол B → проходы
 * (кофе, переговорная) → пузыри → вывески. Движение — только transform/opacity, ключевые кадры
 * из cityArt (strollCss); при prefers-reduced-motion все сидят на местах.
 */
import { Fragment, memo, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import Npc from '@/components/game/art/NpcArt'
import { StageSideToggle } from '@/components/game/StageSide'
import { tip } from '@/lib/game/tips'
import type { ActivityView, CityHouse } from '@/types/game'
import { plural } from '../../gameUi'
import {
  BREAK_SPOTS, CSIGN, FIELD, FIELD_SPOTS, MEET_SPOTS, OFFICE, OFFICE_BOX, OFFICE_SEATS, OFFICE_Z, SEAT_LEVEL,
  officeArt, officeMeetTable, officeTable, oiso, r1, seedOf, strollCss, strollPath, type Pt,
} from './cityArt'
import { activityOf, doingIcon, doingText, spotOf, type Spot } from './cityActivity'
import type { PickFn } from './CityScene'

/** Человек в офисе или на выезде (уже с активностью и «местом»). */
export interface Worker {
  h: CityHouse
  a: ActivityView
  spot: Spot
}

/** Рост человечка в офисе и ширина (как у NpcArt: 40/52). */
export const WK_H = 30
export const WK_W = Math.round(WK_H * 40 / 52)

const DEF_COLOR = '#8DB0D2'
/** Шаг высоты пузырей соседей (UX f3.3: −18 / −34 px над головой). */
export const BUB_STEP = 16
const cut = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** Сколько пузырей в офисе — с названием (ваш — всегда; остальные — значок, название при наведении). */
export const BUB_TEXTS = 3
const BUB_H = 20
const BUB_ICON_W = 24

/** Прямоугольник на доске. */
export interface Rect { x: number; y: number; w: number; h: number }
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Ширина пузыря с названием (как в CSS: значок, отступы, ~6.2 px на букву, не больше 140). */
export function bubbleWidth(text: string): number {
  return Math.min(140, Math.round(33 + cut(text).length * 6.2))
}

/** Где пузырь над человеком, стоящим в точке pt (рамка человека WK_W × h, пузырь над головой; dx — сдвиг вбок). */
export function bubbleRect(pt: Pt, level: number, w: number, dx = 0, g: BubbleGeom = {}): Rect {
  const h = g.h ?? WK_H, step = g.step ?? BUB_STEP, bh = g.bh ?? BUB_H
  const bottom = pt[1] - (h + 2 + level * step)
  return { x: pt[0] + dx - w / 2, y: bottom - bh, w, h: bh }
}

/** Размеры для раскладки пузырей: рост человечка, шаг высоты, высота пузыря (телефон — меньше). */
export interface BubbleGeom { h?: number; step?: number; bh?: number }

/** Место пузыря: высота (0…3), сдвиг вбок (голова остаётся под пузырём) и есть ли название. */
export interface BubblePlace { level: number; dx: number; text: boolean }

/**
 * Пузыри офиса без наложений: кому название, на какой высоте и с каким сдвигом. Сначала вы (всегда с
 * названием), дальше по порядку мест; с названием — не больше max, и только если пузырь ни с кем и
 * ни с одной вывеской (obstacles) не пересекается: сперва над головой на высоте 0…3, потом со сдвигом
 * влево или вправо (край пузыря — над головой). Остальным — значок на своей высоте.
 */
export function layoutBubbles(
  items: { id: string; me: boolean; pt: Pt; level: number; text: string }[],
  obstacles: Rect[],
  max = BUB_TEXTS,
  g: BubbleGeom = {},
): Map<string, BubblePlace> {
  const out = new Map<string, BubblePlace>()
  const taken: Rect[] = []
  const free = (r: Rect) => !obstacles.some((o) => overlap(r, o)) && !taken.some((o) => overlap(r, o))
  const order = [...items].sort((a, b) => Number(b.me) - Number(a.me))
  let texts = 0
  order.forEach((it) => {
    const w = bubbleWidth(it.text)
    const side = Math.max(0, Math.round(w / 2 - 14))
    let at: { level: number; dx: number } | null = null
    if (it.me || texts < max) {
      search: for (const dx of [0, -side, side]) {
        for (const l of [it.level, 0, 1, 2, 3]) {
          if (free(bubbleRect(it.pt, l, w, dx, g))) { at = { level: l, dx }; break search }
        }
      }
      // ваш пузырь — с названием всегда, даже если места нет
      if (!at && it.me) at = { level: it.level, dx: 0 }
    }
    if (at) {
      texts++
      taken.push(bubbleRect(it.pt, at.level, w, at.dx, g))
      out.set(it.id, { ...at, text: true })
    } else {
      out.set(it.id, { level: it.level, dx: 0, text: false })
    }
  })
  return out
}

/**
 * Места, которые не прыгают: кто уже сидел — остаётся на своём месте, новичкам — первые
 * свободные по порядку (ваш — передний центр, если свободен). Хранится в ref между обновлениями.
 */
export function useStableSlots(ids: string[], max: number, first: string | null): Map<string, number> {
  const ref = useRef(new Map<string, number>())
  return useMemo(() => {
    const prev = ref.current
    const next = new Map<string, number>()
    const used = new Set<number>()
    ids.forEach((id) => {
      const s = prev.get(id)
      if (s != null && s < max && !used.has(s)) { next.set(id, s); used.add(s) }
    })
    const order = first && ids.includes(first) ? [first, ...ids.filter((x) => x !== first)] : ids
    order.forEach((id) => {
      if (next.has(id)) return
      for (let s = 0; s < max; s++) if (!used.has(s)) { next.set(id, s); used.add(s); return }
    })
    ref.current = next
    return next
  }, [ids.join('|'), max, first]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Где стоит человек в офисе (точка доски), слой и уровень пузыря. */
export interface OfficePlace { pt: Pt; pq: [number, number]; layer: number; level: number; seat: number | null; row: 0 | 1 | null }
export interface OfficePlaces { at: Map<string, OfficePlace>; extra: number }

/** Раскладка офиса: место каждого (desk/coffee/meeting), сколько не влезло. */
export function useOfficePlaces(workers: Worker[], meId: string | null): OfficePlaces {
  const desk = workers.filter((w) => w.spot === 'desk').map((w) => w.h.userId)
  const cof = workers.filter((w) => w.spot === 'coffee').map((w) => w.h.userId)
  const meet = workers.filter((w) => w.spot === 'meeting').map((w) => w.h.userId)
  const sd = useStableSlots(desk, OFFICE_SEATS.length, meId)
  const sc = useStableSlots(cof, BREAK_SPOTS.length, null)
  const sm = useStableSlots(meet, MEET_SPOTS.length, null)
  return useMemo(() => {
    const at = new Map<string, OfficePlace>()
    sd.forEach((i, id) => {
      const s = OFFICE_SEATS[i]
      at.set(id, { pt: oiso(s.p, s.q), pq: [s.p, s.q], layer: s.row ? 4 : 2, level: SEAT_LEVEL[i % 5], seat: i, row: s.row })
    })
    sc.forEach((i, id) => at.set(id, { pt: oiso(BREAK_SPOTS[i][0], BREAK_SPOTS[i][1]), pq: BREAK_SPOTS[i], layer: 6, level: i % 2, seat: null, row: null }))
    sm.forEach((i, id) => at.set(id, { pt: oiso(MEET_SPOTS[i][0], MEET_SPOTS[i][1]), pq: MEET_SPOTS[i], layer: 6, level: i % 2, seat: null, row: null }))
    return { at, extra: desk.length + cof.length + meet.length - at.size }
  }, [sd, sc, sm, desk.length, cof.length, meet.length])
}

const zOf = (layer: number, y: number) => layer * 1000 + Math.max(0, Math.min(999, Math.round(y - OFFICE[1] + 300)))

/** Пузырь «чем занят» над головой. */
export function Bubble({ a, me, on, level, dx = 0, h = WK_H, step = BUB_STEP, onClick }: {
  a: ActivityView; me: boolean; on: boolean; level: number
  /** Сдвиг пузыря с названием вбок (layoutBubbles), px. */
  dx?: number
  h?: number
  /** Шаг высоты между уровнями (лесенка пузырей без наложения — по высоте пузыря). */
  step?: number
  onClick?: (el: HTMLElement) => void
}) {
  const text = doingText(a)
  if (!text) return null
  const color = a.state === 'break' ? '#FBBF24' : a.color || DEF_COLOR
  return (
    <span className={'gc-bub' + (me ? ' gc-bub-me' : '') + (on ? ' gc-bub-on' : '')} {...tip('doing')}
      style={{ bottom: h + 2 + level * step, ['--gc-bc' as string]: color, ...(on && dx ? { transform: `translateX(calc(-50% + ${dx}px))` } : null) } as CSSProperties}
      onClick={onClick ? (e) => { e.stopPropagation(); onClick(e.currentTarget) } : undefined}>
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24"
        style={{ flex: 'none', fill: 'none', stroke: color, strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <path d={doingIcon(a)} />
      </svg>
      <span className="gc-bub-t">{cut(text)}</span>
    </span>
  )
}

/** «z z z» над крышей — спит дома. */
export function Zzz({ style }: { style?: CSSProperties }) {
  return <span className="gc-zzz" aria-hidden="true" style={style}><i>z</i><i>z</i><i>z</i></span>
}

/** Подпись для кнопки человека: «Имя: на смене. Монтаж · Namo. Подробнее». */
export function workerAria(h: CityHouse, a: ActivityView): string {
  const t = doingText(a)
  const st = a.state === 'break' ? 'перерыв' : a.place === 'field' ? 'на выезде' : a.place === 'meeting' || a.kind === 'meeting' ? 'на встрече' : 'на смене'
  return `${h.isMe ? 'Вы' : h.name}: ${st}${t && a.state !== 'break' ? '. ' + t : ''}. Подробнее`
}

interface OfficeLayerProps {
  workers: Worker[]
  /** Раскладка (useOfficePlaces) — считает сцена: по ней же идут прогулки «дом ↔ офис». */
  places: OfficePlaces
  /** На смене всего (с выездом) — для «N на смене». */
  onShift: number
  night: boolean
  uid: string
  /** Кто сейчас идёт из дома или домой — на месте его не рисуем. */
  away: ReadonlySet<string>
  /** Основатель. v3.1: названия в пузырях — по раскладке без наложений (layoutBubbles), как у всех. */
  isFounder?: boolean
  onPick: PickFn
}

/** Офис: здание, терраса, столы, люди и пузыри — один слой на доске (z = угол террасы). */
function OfficeLayer({ workers, places, onShift, night, uid, away, onPick }: OfficeLayerProps) {
  const art = useMemo(() => officeArt(night), [night])
  const tables = useMemo(() => [officeTable(0), officeTable(1)], [])
  const meetT = useMemo(() => officeMeetTable(), [])
  const { at, extra } = places
  const [hot, setHot] = useState<string | null>(null)
  const lit = onShift > 0
  const shown = workers.filter((w) => at.has(w.h.userId) && !away.has(w.h.userId))
  const sign = oiso(OFFICE_BOX.p1, -18, OFFICE_BOX.h - 8)
  const chip = oiso(OFFICE_BOX.p0, OFFICE_BOX.q0, OFFICE_BOX.h + 14)
  const morePt = oiso(128, 0)
  // Пузыри с названием — без наложений друг на друга и на вывески «Офис», «N на смене», «+N» и «Своя студия».
  const bubKey = shown.map((w) => `${w.h.userId}:${w.spot}:${doingText(w.a) ?? ''}`).join('|')
  const bubbles = useMemo(() => {
    const obstacles: Rect[] = [
      { x: CSIGN.x - 4, y: CSIGN.y - 4, w: CSIGN.w + 8, h: CSIGN.h + 8 },
      { x: sign[0] - 25, y: sign[1] - 9, w: 50, h: 18 },
      { x: chip[0] - 56, y: chip[1] - 25, w: 112, h: 26 },
      ...(extra > 0 ? [{ x: morePt[0] - 48, y: morePt[1] - 7, w: 96, h: 22 }] : []),
    ]
    const items = shown
      .filter((w) => w.spot !== 'coffee' && doingText(w.a))
      .map((w) => {
        const p = at.get(w.h.userId)!
        return { id: w.h.userId, me: w.h.isMe, pt: p.pt, level: p.level, text: doingText(w.a)!, seat: p.seat ?? 99 }
      })
      .sort((a, b) => a.seat - b.seat)
    return layoutBubbles(items, obstacles)
  }, [bubKey, at, extra]) // eslint-disable-line react-hooks/exhaustive-deps

  // Прогулки: только у сидящих за столом.
  const strolls = useMemo(() => {
    const m = new Map<string, { name: string; css: string }>()
    shown.forEach((w) => {
      const p = at.get(w.h.userId)
      if (!p || p.seat == null || p.row == null) return
      const s = OFFICE_SEATS[p.seat]
      const seed = seedOf(w.h.userId)
      const period = 25 + (seed % 21)
      const name = `gc-st-${uid}-${p.seat}`
      m.set(w.h.userId, { name, css: strollCss(name, strollPath(s.p, s.q, p.row), WK_W / 2, WK_H, period, -((seed >> 5) % period) - 0.5) })
    })
    return m
  }, [shown.map((w) => w.h.userId).join('|'), at, uid]) // eslint-disable-line react-hooks/exhaustive-deps
  const css = Array.from(strolls.values()).map((s) => s.css).join('')

  const occupied = (row: 0 | 1) => shown.map((w) => at.get(w.h.userId)).filter((p): p is OfficePlace => !!p && p.row === row && p.seat != null)
  const B = art.box
  const vb = `${B.x} ${B.y} ${B.w} ${B.h}`
  const svgAt: CSSProperties = { left: B.x, top: B.y, width: B.w, height: B.h }
  // рамка здания на экране — кнопка «Офис»
  const ob = {
    x: oiso(OFFICE_BOX.p0, OFFICE_BOX.q1)[0], x1: oiso(OFFICE_BOX.p1, OFFICE_BOX.q0)[0],
    y: oiso(OFFICE_BOX.p0, OFFICE_BOX.q0, OFFICE_BOX.h)[1], y1: oiso(OFFICE_BOX.p1, OFFICE_BOX.q1)[1],
  }

  const pick = (id: string) => (el: HTMLElement) => onPick('npc', id, el)
  const hov = (id: string) => ({
    onPointerEnter: () => setHot(id), onPointerLeave: () => setHot((v) => (v === id ? null : v)),
    onFocus: () => setHot(id), onBlur: () => setHot((v) => (v === id ? null : v)),
  })

  const tableSvg = (row: 0 | 1) => {
    const t = tables[row]
    return (
      <svg className="gc-abs" aria-hidden="true" width={B.w} height={B.h} viewBox={vb} style={{ ...svgAt, zIndex: row ? 5000 : 3000, overflow: 'visible', pointerEvents: 'none' }}>
        <path d={t.right} style={{ fill: night ? '#6B4E33' : '#9C7449' }} />
        <path d={t.left} style={{ fill: night ? '#5A412A' : '#86603A' }} />
        <path d={t.top} style={{ fill: night ? '#9A744C' : '#C9A06E' }} />
        {occupied(row).map((p) => {
          const l = t.laptop(OFFICE_SEATS[p.seat!].q)
          return (
            <g key={p.seat}>
              <path d={l.base} style={{ fill: '#3B4250' }} />
              <path d={l.scr} style={{ fill: '#23262E' }} />
              <circle className="gc-lap" cx={l.glow[0]} cy={l.glow[1]} r="5" style={{ fill: '#7DD3FC', opacity: 0.35 }} />
            </g>
          )
        })}
        {row === 1 && (
          <>
            <path d={meetT.leg} style={{ fill: night ? '#6B4E33' : '#9C7449' }} />
            <path d={meetT.top} style={{ fill: night ? '#9A744C' : '#C9A06E', stroke: night ? '#5A412A' : '#86603A', strokeWidth: 1 }} />
          </>
        )}
      </svg>
    )
  }

  return (
    <div className="gc-office" style={{ zIndex: OFFICE_Z }}>
      {css && <style>{css}</style>}
      <svg className="gc-abs" aria-hidden="true" width={B.w} height={B.h} viewBox={vb} style={{ ...svgAt, zIndex: 1000, overflow: 'visible', pointerEvents: 'none' }}>
        <path d={art.shadow} style={{ fill: '#000000', opacity: night ? 0.26 : 0.12 }} />
        <path d={art.pad} style={{ fill: art.c.pad, stroke: 'var(--gc-dz-line)', strokeWidth: 1.5 }} />
        <path d={art.tiles} style={{ fill: 'none', stroke: art.c.tile, strokeWidth: 1 }} />
        <path d={art.wallL} style={{ fill: art.c.wallL }} />
        <path d={art.winL} className={lit ? 'gc-win' : undefined} style={{ fill: lit ? art.c.winLit : art.c.win }} />
        <path d={art.wallR} style={{ fill: lit ? art.c.glassLit : art.c.glass }} />
        <path d={art.mull} style={{ fill: 'none', stroke: art.c.mull, strokeWidth: 1.2 }} />
        <path d={art.door} style={{ fill: art.c.door }} />
        <path d={art.roof} style={{ fill: art.c.roof }} />
        <path d={art.roofIn} style={{ fill: art.c.roofIn }} />
        <path d={art.ac.right} style={{ fill: art.c.acR }} />
        <path d={art.ac.left} style={{ fill: art.c.acL }} />
        <path d={art.ac.top} style={{ fill: art.c.acT }} />
        <path d={art.coffee.right} style={{ fill: art.c.cofR }} />
        <path d={art.coffee.left} style={{ fill: art.c.cofL }} />
        <path d={art.coffee.top} style={{ fill: art.c.cofT }} />
        <circle cx={art.cup[0]} cy={art.cup[1]} r="2.6" style={{ fill: '#FFFFFF' }} />
      </svg>
      {tableSvg(0)}
      {tableSvg(1)}

      <button type="button" className="gc-obtn" aria-label={`Офис: ${onShift} на смене. Кто чем занят`} {...tip('office')}
        onClick={(e) => onPick('office', 'office', e.currentTarget)}
        style={{ left: ob.x, top: ob.y, width: Math.round(ob.x1 - ob.x), height: Math.round(ob.y1 - ob.y), zIndex: 1500 }} />

      {shown.map((w) => {
        const p = at.get(w.h.userId)!
        const st = strolls.get(w.h.userId)
        const atDesk = p.seat != null
        const me = w.h.isMe
        const tr = `translate(${r1(p.pt[0] - WK_W / 2)}px, ${r1(p.pt[1] - WK_H)}px)`
        // идущий рисунок — отдельным элементом в «проходе» за спинами своего ряда (тот же ритм)
        return (
          <Fragment key={'w' + w.h.userId}>
            <div className={'gc-wk' + (st ? ' ' + st.name : '')}
              style={{ transform: tr, zIndex: hot === w.h.userId ? 6990 : zOf(p.layer, p.pt[1]) }}>
              <span className={'gc-wk-s' + (st ? ' ' + st.name + '-s' : '')}>
                <Npc look={w.h.look} size={WK_H} act={w.spot !== 'coffee'} work={atDesk} bob={!atDesk}
                  delay={`${((seedOf(w.h.userId) % 97) / 100).toFixed(2)}s`} label={w.h.name} />
              </span>
              {w.spot === 'coffee' && <span className="gc-wk-cup" aria-hidden="true">☕</span>}
              <button type="button" className="gc-wkbtn" data-wk={w.h.userId} aria-label={workerAria(w.h, w.a)}
                {...tip([me ? 'Вы' : w.h.name, doingText(w.a) ?? 'На смене'])} {...hov(w.h.userId)}
                onClick={(e) => onPick('npc', w.h.userId, e.currentTarget)} />
            </div>
            {st && (
              <div className={'gc-wk ' + st.name} aria-hidden="true" style={{ transform: tr, zIndex: p.row ? 3500 : 1600 }}>
                <span className={'gc-wk-w ' + st.name + '-w'}><Npc look={w.h.look} size={WK_H} walk label={w.h.name} /></span>
              </div>
            )}
          </Fragment>
        )
      })}

      {shown.map((w) => {
        const p = at.get(w.h.userId)!
        const st = strolls.get(w.h.userId)
        const b = bubbles.get(w.h.userId)
        if (w.spot === 'coffee' || !doingText(w.a) || !b) return null
        const isHot = hot === w.h.userId
        // слои: значки → пузыри с названием → ваш → тот, что под курсором (поверх всех вывесок офиса)
        const z = (isHot ? 8200 : w.h.isMe ? 7700 : b.text ? 7400 : 7000) + Math.round(p.pt[1] - OFFICE[1] + 300)
        return (
          <div key={'b' + w.h.userId} className={'gc-bubw' + (st ? ' ' + st.name : '')} {...hov(w.h.userId)}
            style={{ transform: `translate(${r1(p.pt[0] - WK_W / 2)}px, ${r1(p.pt[1] - WK_H)}px)`, zIndex: z }}>
            <Bubble a={w.a} me={w.h.isMe} on={b.text || isHot} level={b.level} dx={b.text ? b.dx : 0} onClick={pick(w.h.userId)} />
          </div>
        )
      })}

      <span className="gc-osign" aria-hidden="true" style={{ left: sign[0], top: sign[1], zIndex: 8000 }}>Офис</span>
      <button type="button" className="gc-ochip" {...tip('office')} aria-label={`Офис: ${onShift} на смене. Кто чем занят`}
        onClick={(e) => onPick('office', 'office', e.currentTarget)}
        style={{ left: chip[0], top: chip[1], zIndex: 8100, borderColor: lit ? 'var(--gc-ok)' : 'var(--gc-line)' }}>
        <i aria-hidden="true" style={{ background: lit ? 'var(--gc-ok)' : 'var(--gc-muted)' }} />
        {onShift ? `${onShift} на смене` : 'Никого'}
      </button>
      {extra > 0 && (
        <span className="gc-osign" aria-hidden="true" style={{ left: morePt[0], top: morePt[1] + 4, zIndex: 8000 }}>
          +{extra} {plural(extra, 'человек', 'человека', 'человек')}
        </span>
      )}
    </div>
  )
}

export const Office = memo(OfficeLayer)

/** «На выезде»: машина за кольцом у ворот и люди рядом (до трёх), пузыри — как в офисе. */
export const FieldVan = memo(function FieldVan({ workers, night, away, onPick }: {
  workers: Worker[]; night: boolean; away: ReadonlySet<string>
  /** Основатель. v3.1: названия — по раскладке без наложений, как в офисе. */
  isFounder?: boolean
  onPick: PickFn
}) {
  const shown = workers.filter((w) => !away.has(w.h.userId)).slice(0, FIELD_SPOTS.length)
  const bubbles = layoutBubbles(
    shown.flatMap((w, i) => {
      const t = doingText(w.a)
      return t ? [{ id: w.h.userId, me: w.h.isMe, pt: FIELD_SPOTS[i], level: i % 2, text: t }] : []
    }),
    [],
  )
  if (!workers.length) return null
  const [x, y] = FIELD
  const body = night ? '#E5E7EB' : '#FFFFFF', side = night ? '#B8BEC8' : '#D5DAE1', glass = night ? '#2B3A4E' : '#9FB7CF'
  return (
    <div className="gc-office" style={{ zIndex: y + 30 }}>
      <svg className="gc-abs" aria-hidden="true" width="64" height="44" viewBox="0 0 64 44" style={{ left: x - 32, top: y - 34, overflow: 'visible', pointerEvents: 'none' }}>
        <ellipse cx="32" cy="36" rx="28" ry="7" style={{ fill: '#000000', opacity: night ? 0.3 : 0.14 }} />
        <path d="M6 18 L34 4 L58 16 L58 28 L30 42 L6 30 Z" style={{ fill: side }} />
        <path d="M6 18 L34 4 L58 16 L30 30 Z" style={{ fill: body }} />
        <path d="M30 30 L58 16 L58 28 L30 42 Z" style={{ fill: side }} />
        <path d="M40 22 L52 16 L52 22 L40 28 Z" style={{ fill: glass }} />
        <path d="M12 21 L26 28 L26 33 L12 26 Z" style={{ fill: glass }} />
        <path d="M33 19 L45 13" style={{ stroke: '#F59E0B', strokeWidth: 3, strokeLinecap: 'round' }} />
        <circle cx="14" cy="31" r="3.4" style={{ fill: '#1F2430' }} />
        <circle cx="34" cy="40" r="3.4" style={{ fill: '#1F2430' }} />
      </svg>
      <span className="gc-osign" aria-hidden="true" style={{ left: x, top: y + 12, zIndex: 900 }}>На выезде</span>
      {shown.map((w, i) => {
        const p = FIELD_SPOTS[i]
        return (
          <div key={w.h.userId} className="gc-wk" style={{ transform: `translate(${r1(p[0] - WK_W / 2)}px, ${r1(p[1] - WK_H)}px)`, zIndex: 100 + i }}>
            <span className="gc-wk-s"><Npc look={w.h.look} size={WK_H} act bob label={w.h.name} /></span>
            <Bubble a={w.a} me={w.h.isMe} on={!!bubbles.get(w.h.userId)?.text} level={bubbles.get(w.h.userId)?.level ?? i % 2}
              dx={bubbles.get(w.h.userId)?.dx ?? 0} onClick={(el) => onPick('npc', w.h.userId, el)} />
            <button type="button" className="gc-wkbtn" data-wk={w.h.userId} aria-label={workerAria(w.h, w.a)}
              {...tip([w.h.isMe ? 'Вы' : w.h.name, doingText(w.a) ?? 'На выезде'])}
              onClick={(e) => onPick('npc', w.h.userId, e.currentTarget)} />
          </div>
        )
      })}
    </div>
  )
})

/** Кто на смене и чем занят — строки для списка офиса: сначала вы, дальше работа, встречи, выезд, перерыв. */
export function officeRows(houses: CityHouse[]): Worker[] {
  const rank: Record<Spot, number> = { desk: 0, meeting: 1, field: 2, coffee: 3, home: 4, sleep: 5, vacation: 6 }
  return houses
    .map((h): Worker => { const a = activityOf(h); return { h, a, spot: spotOf(a) } })
    .filter((w) => w.a.state === 'work' || w.a.state === 'break')
    .sort((x, y) => Number(y.h.isMe) - Number(x.h.isMe) || rank[x.spot] - rank[y.spot] || x.h.name.localeCompare(y.h.name, 'ru'))
}

/**
 * «Кто чем занят» (п.8) — открыт сразу, без нажатий: у каждого на смене строка «имя — чем занят»
 * (название задачи — себе и основателю, остальным вид работы и бизнес). Строка — окно человека.
 * toggle — кнопка «скрыть панель» в шапке (StageSide), если список первый в панели.
 */
export const OfficeList = memo(function OfficeList({ houses, onPick, toggle = false }: {
  houses: CityHouse[]; onPick: PickFn; toggle?: boolean
}) {
  const hid = 'gc-olist-' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const rows = useMemo(() => officeRows(houses), [houses])
  if (!rows.length) return null
  return (
    <section className="gc-panel" aria-labelledby={hid}>
      <div className="gc-ph">
        {toggle && <StageSideToggle />}
        <h2 id={hid} {...tip('office')}>На смене</h2>
        <span>{rows.length}</span>
      </div>
      <ul className="gc-feed gc-olist">
        {rows.map(({ h, a, spot }) => {
          const t = doingText(a)
          const color = a.state === 'break' ? '#FBBF24' : a.color || DEF_COLOR
          const where = spot === 'field' ? 'на выезде' : spot === 'meeting' ? 'на встрече' : null
          const line = [where, a.state === 'break' ? 'перерыв' : t].filter(Boolean).join(' · ') || 'ничего в работе'
          return (
            <li key={h.userId}>
              <button type="button" className="gc-orow" aria-label={`${h.isMe ? 'Вы' : h.name} — ${line}. Подробнее`}
                onClick={(e) => onPick('npc', h.userId, e.currentTarget)}>
                <span className="gc-ava" aria-hidden="true"><Npc look={h.look} size={32} label={h.name} /></span>
                <span className="gc-ftxt">
                  <b style={{ fontWeight: 600 }}>{h.isMe ? 'Вы' : h.name}</b>
                  <small className="gc-oline">
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24"
                      style={{ flex: 'none', fill: 'none', stroke: color, strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                      <path d={doingIcon(a)} />
                    </svg>
                    <span>{line}</span>
                  </small>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
})
