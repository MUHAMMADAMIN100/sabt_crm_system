// «Схема» и «Список» города бизнеса (04.12.2026, владелец: «чтобы чётче было понятно всё»;
// вид «Схема» — 1:1 по его макетам: Business.dc.html — доска одного бизнеса, Main.dc.html —
// мини-доска в карточке, Mobile.dc.html — та же доска на телефоне, двигается пальцем).
// Доска в точку; этапы — фигуры макета (прямоугольник с полосой, круг с кольцом процента,
// ромб-развилка), стикер «Цель месяца» (ратуша) первым; стрелки-кривые по дорогам; над
// этапом — закреплённые люди с временем до конца задачи и точкой статуса по «Сменам»;
// снизу — «просрочено N» и «задач в работе: N». Только имена — без должностей.
// Двигать и приближать — общий usePanZoom; нажатие на этап открывает окно над ним (страница).
// Список — самый простой вид: этап, сделано/план, %, кто.
// v3 (05.12.2026, п.12): «Схема» — ещё и редактор (кнопка «Править», SchemaEdit.tsx): этап = здание
// города, связь = дорога; правки в общем черновике мира — в «Городе» видны сразу.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Pencil } from 'lucide-react'
import Npc from '@/components/game/Npc'
import PresenceDot from '@/components/game/PresenceDot'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { useStageFull } from '@/components/game/GameStage'
import type { BuildingKind, Town, WorldView } from '@/types/game'
import type { BuildingCalc, BuildingState, TownCalc } from './townCalc'
import { clamp, num } from './townLib'
import { tip } from '@/lib/game/tips'
import { SchemaEditBar, SchemaEditLayer, useSchemaEditor, type SchemaEdit } from './SchemaEdit'
import './schema.css'

type Member = WorldView['team'][number]

/** Порядок зданий цепочкой по дорогам: от конца цепочки, ближайшего к ратуше, обходом по дорогам;
 *  несвязанные дорогами — в конце, по расстоянию до ратуши. */
export function chainOrder(t: Pick<Town, 'buildings' | 'roads' | 'hall'>): string[] {
  const byId = new Map(t.buildings.map(b => [b.id, b]))
  const adj = new Map<string, string[]>(t.buildings.map(b => [b.id, []]))
  t.roads.forEach(([a, c]) => {
    if (a === c || !adj.has(a) || !adj.has(c)) return
    if (!adj.get(a)!.includes(c)) adj.get(a)!.push(c)
    if (!adj.get(c)!.includes(a)) adj.get(c)!.push(a)
  })
  const dist = (id: string) => {
    const b = byId.get(id)
    return b ? Math.hypot(b.x - t.hall.x, b.y - t.hall.y) : Infinity
  }
  const byDist = (a: string, b: string) => dist(a) - dist(b)
  const out: string[] = []
  const seen = new Set<string>()
  // связные куски по дорогам: сначала тот, что ближе к ратуше
  const comps: string[][] = []
  t.buildings.forEach(b => {
    if (seen.has(b.id) || !adj.get(b.id)!.length) return
    const comp: string[] = []
    const q = [b.id]
    seen.add(b.id)
    while (q.length) {
      const u = q.shift()!
      comp.push(u)
      adj.get(u)!.forEach(v => { if (!seen.has(v)) { seen.add(v); q.push(v) } })
    }
    comps.push(comp)
  })
  seen.clear()
  comps.sort((a, b) => Math.min(...a.map(dist)) - Math.min(...b.map(dist)))
  comps.forEach(comp => {
    const ends = comp.filter(id => adj.get(id)!.length <= 1).sort(byDist)
    const start = ends[0] ?? [...comp].sort(byDist)[0]
    // обход в глубину: цепочка идёт по порядку, у развилок — сначала ближняя к ратуше ветка
    const stack = [start]
    while (stack.length) {
      const u = stack.pop()!
      if (seen.has(u)) continue
      seen.add(u)
      out.push(u)
      const next = adj.get(u)!.filter(v => !seen.has(v)).sort(byDist).reverse()
      stack.push(...next)
    }
  })
  t.buildings.map(b => b.id).filter(id => !seen.has(id)).sort(byDist).forEach(id => out.push(id))
  return out
}

/** Состояние этапа словом и цветом. */
export const STATE_META: Record<BuildingState, { word: string; color: string }> = {
  ready: { word: 'готово', color: 'var(--gold)' },
  eta: { word: 'идёт', color: 'var(--ok)' },
  short: { word: 'отстаёт', color: 'var(--late)' },
  idle: { word: 'не начато', color: 'var(--muted)' },
}

/** Этапы города в порядке цепочки. */
export function orderedBuildings(tc: TownCalc): BuildingCalc[] {
  const by = new Map(tc.buildings.map(x => [x.b.id, x]))
  return chainOrder(tc.t).map(id => by.get(id)).filter((x): x is BuildingCalc => !!x)
}

/** Закреплённые за этапом люди (по задачам), без повторов. */
export function stagePeople(x: BuildingCalc, team: Member[]): Member[] {
  const out: Member[] = []
  x.jobs.forEach(j => {
    const m = team.find(p => p.id === j.job.npc)
    if (m && !out.includes(m)) out.push(m)
  })
  return out
}

/** Только имя (первое слово) — без фамилии и должности. */
export const firstName = (n: string) => String(n || '').trim().split(/\s+/)[0] || n

// ───────── Доска (раскладка общая: доска бизнеса и мини-доска в карточке) ─────────

export type ShapeKind = 'rect' | 'circle' | 'diamond' | 'note'
export type ShapeColor = 'blue' | 'violet' | 'teal' | 'green' | 'amber' | 'rose' | 'slate' | 'note'

export interface BoardNode {
  id: string
  kind: ShapeKind
  color: ShapeColor
  x: number; y: number; w: number; h: number
  /** Этап (у стикера цели — null). */
  calc: BuildingCalc | null
}
export interface BoardEdge {
  key: string
  d: string
  /** Середина стрелки (кнопка связи в режиме правки). */
  mx: number; my: number
  /** Настоящая дорога [от, к] — её можно убрать или вставить в неё этап. null — стрелка от
   *  стикера цели или «соседи по цепочке» у бизнеса без дорог. */
  road: [string, string] | null
}
export interface BoardLayout { nodes: BoardNode[]; edges: BoardEdge[]; W: number; H: number }

/** Где этап стоит на доске, если его передвинули руками (левый верхний угол, px доски). */
export type BoardPos = Record<string, { x: number; y: number }>
/** Места этапов — вид доски у этого человека (localStorage), не данные города: в городе у дома своё место. */
const posKey = (townId: string) => `game:schema:pos:${townId}`
export function readBoardPos(townId: string): BoardPos {
  try {
    const raw = JSON.parse(localStorage.getItem(posKey(townId)) || 'null') as BoardPos | null
    const out: BoardPos = {}
    if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(id => {
        const p = raw[id]
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = { x: p.x, y: p.y }
      })
    }
    return out
  } catch { return {} }
}
/** Места этапов доски бизнеса: [места, сохранить] (пустые — авто-раскладка). */
export function useBoardPos(townId: string): [BoardPos, (p: BoardPos) => void] {
  const [pos, setPos] = useState<BoardPos>(() => readBoardPos(townId))
  useEffect(() => { setPos(readBoardPos(townId)) }, [townId])
  const save = useCallback((p: BoardPos) => {
    setPos(p)
    try {
      if (Object.keys(p).length) localStorage.setItem(posKey(townId), JSON.stringify(p))
      else localStorage.removeItem(posKey(townId))
    } catch { /* приватный режим — места живут до перезагрузки */ }
  }, [townId])
  return [pos, save]
}

/** Ширина доски — как в макете (1264). */
export const BOARD_W = 1264
const COLS = 6
const PITCH_X = 212
const TOP = 96
const PITCH_Y = 300
const SIZE: Record<ShapeKind, [number, number]> = { rect: [168, 132], circle: [148, 148], diamond: [212, 148], note: [196, 148] }

/** Вид здания → фигура макета: оплаты и съёмка — круг с кольцом, развилка — ромб, прочее — прямоугольник. */
function kindOf(t: BuildingKind): ShapeKind {
  if (t === 'bank' || t === 'studio') return 'circle'
  if (t === 'crossroad') return 'diamond'
  return 'rect'
}

const HUES: [ShapeColor, number][] = [['blue', 213], ['violet', 255], ['teal', 172], ['green', 142], ['amber', 43], ['rose', 351]]
/** Цвет здания → цветовая схема макета (ближайший оттенок). */
export function colorOf(hex: string): ShapeColor {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return 'slate'
  const n = parseInt(m[1], 16)
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn
  if (d < 0.08) return 'slate'
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  let best: ShapeColor = 'slate', bd = 999
  HUES.forEach(([c, hh]) => { const dd = Math.min(Math.abs(h - hh), 360 - Math.abs(h - hh)); if (dd < bd) { bd = dd; best = c } })
  return best
}

const r1 = (v: number) => Math.round(v * 10) / 10

/** Бок фигуры, из которого выходит или в который входит стрелка. */
type Side = 'l' | 'r' | 't' | 'b'
const NORMAL: Record<Side, [number, number]> = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] }
/** Точка порта на боку фигуры (с зазором g). */
function portOf(N: BoardNode, side: Side, g: number): [number, number] {
  const cx = N.x + N.w / 2, cy = N.y + N.h / 2
  return side === 'l' ? [N.x - g, cy] : side === 'r' ? [N.x + N.w + g, cy] : side === 't' ? [cx, N.y - g] : [cx, N.y + N.h + g]
}
/** Бока по умолчанию — как edgeOf в макете: горизонтально или вертикально, по большему сдвигу. */
function prefSides(A: BoardNode, B: BoardNode): { out: Side[]; in: Side[] } {
  const dx = (B.x + B.w / 2) - (A.x + A.w / 2), dy = (B.y + B.h / 2) - (A.y + A.h / 2)
  const h: [Side, Side] = dx >= 0 ? ['r', 'l'] : ['l', 'r']
  const v: [Side, Side] = dy >= 0 ? ['b', 't'] : ['t', 'b']
  // запасные бока: сначала другой оси к соседу, потом нижний / верхний, в конце — любой
  return Math.abs(dx) >= Math.abs(dy)
    ? { out: [h[0], v[0], v[1], h[1]], in: [h[1], v[1], v[0], h[0]] }
    : { out: [v[0], h[0], h[1], v[1]], in: [v[1], h[1], h[0], v[0]] }
}
/** Кривая-стрелка между фигурами из бока sa фигуры A в бок sb фигуры B. */
function edgePath(A: BoardNode, B: BoardNode, sa: Side, sb: Side, a = 2, b = 3): { d: string; mx: number; my: number } {
  const [x1, y1] = portOf(A, sa, a), [x2, y2] = portOf(B, sb, b)
  const na = NORMAL[sa], nb = NORMAL[sb]
  const ka = Math.max(28, (na[0] ? Math.abs(x2 - x1) : Math.abs(y2 - y1)) / 2)
  const kb = Math.max(28, (nb[0] ? Math.abs(x2 - x1) : Math.abs(y2 - y1)) / 2)
  const c1x = x1 + na[0] * ka, c1y = y1 + na[1] * ka, c2x = x2 + nb[0] * kb, c2y = y2 + nb[1] * kb
  // середина кривой Безье (t = 0.5)
  const mx = (x1 + 3 * c1x + 3 * c2x + x2) / 8, my = (y1 + 3 * c1y + 3 * c2y + y2) / 8
  return { d: `M ${r1(x1)} ${r1(y1)} C ${r1(c1x)} ${r1(c1y)}, ${r1(c2x)} ${r1(c2y)}, ${r1(x2)} ${r1(y2)}`, mx: r1(mx), my: r1(my) }
}

/** Колонок на узкой доске (телефон): змейка по 2–3, чтобы цепочка шла вниз, а не за край. */
export function boardCols(width: number): number {
  if (!(width > 0) || width >= 760) return COLS
  return width < 480 ? 2 : 3
}

/**
 * Раскладка доски: стикер «Цель месяца» и этапы цепочкой (chainOrder) змейкой по cols в ряд
 * (на компьютере — 6, на телефоне — 2–3, boardCols) — чётные ряды слева направо, нечётные —
 * справа налево (как ряды макета). Стрелки: стикер → первый этап, соседние этапы, соединённые
 * дорогой (без дорог — все соседние), и остальные дороги (развилки). v3.1: стрелка не выходит из
 * бока, куда уже входит другая (и не входит туда, откуда выходит) — берёт ближний свободный бок.
 */
export function boardLayout(tc: TownCalc, gap: [number, number] = [2, 3], pos: BoardPos | null = null, cols = COLS): BoardLayout {
  const list = orderedBuildings(tc)
  const C = Math.max(1, Math.min(COLS, Math.round(cols) || COLS))
  const items: Omit<BoardNode, 'x' | 'y' | 'w' | 'h'>[] = [
    { id: '__goal', kind: 'note', color: 'note', calc: null },
    ...list.map(x => ({ id: x.b.id, kind: kindOf(x.b.type), color: colorOf(x.b.color), calc: x })),
  ]
  const nodes: BoardNode[] = items.map((it, i) => {
    const r = Math.floor(i / C), c = i % C
    const col = r % 2 === 0 ? c : C - 1 - c
    const [w, h] = SIZE[it.kind]
    const cx = 16 + col * PITCH_X + 84, cy = TOP + r * PITCH_Y + 74
    // передвинутый руками этап — на своём месте (не дальше 4000 px от угла доски)
    const p = pos?.[it.id]
    if (p) return { ...it, x: clamp(Math.round(p.x), 4, 4000), y: clamp(Math.round(p.y), 4, 4000), w, h }
    return { ...it, x: Math.max(4, cx - w / 2), y: cy - h / 2, w, h }
  })
  const idx = new Map(nodes.map((n, i) => [n.id, i]))
  const roads = tc.t.roads.filter(([a, b]) => a !== b && idx.has(a) && idx.has(b))
  const linked = (a: string, b: string) => roads.some(([p, q]) => (p === a && q === b) || (p === b && q === a))
  const pairs: [number, number][] = []
  if (nodes.length > 1) pairs.push([0, 1])
  for (let i = 1; i + 1 < nodes.length; i++) {
    if (!roads.length || linked(nodes[i].id, nodes[i + 1].id)) pairs.push([i, i + 1])
  }
  roads.forEach(([a, b]) => {
    const ia = idx.get(a)!, ib = idx.get(b)!
    if (Math.abs(ia - ib) === 1) return
    pairs.push(ia < ib ? [ia, ib] : [ib, ia])
  })
  const roadOf = (a: string, b: string): [string, string] | null => roads.find(([p, q]) => (p === a && q === b) || (p === b && q === a)) ?? null
  // занятые бока: куда входят стрелки и откуда выходят — у каждой фигуры
  const ins = new Map<string, Set<Side>>(), outs = new Map<string, Set<Side>>()
  const used = (m: Map<string, Set<Side>>, id: string) => { let v = m.get(id); if (!v) { v = new Set(); m.set(id, v) } return v }
  const edges = pairs.map(([a, b], k) => {
    const A = nodes[a], B = nodes[b], pref = prefSides(A, B)
    const sa = pref.out.find(sd => !used(ins, A.id).has(sd)) ?? pref.out[0]
    const sb = pref.in.find(sd => !used(outs, B.id).has(sd)) ?? pref.in[0]
    used(outs, A.id).add(sa)
    used(ins, B.id).add(sb)
    return {
      key: `${A.id}>${B.id}:${k}`,
      ...edgePath(A, B, sa, sb, gap[0], gap[1]),
      road: roadOf(A.id, B.id),
    }
  })
  const rows = Math.max(1, Math.ceil(nodes.length / C))
  const right = Math.max(...nodes.map(n => n.x + n.w)) + 16, bottom = Math.max(...nodes.map(n => n.y + n.h)) + 64
  const minW = C < COLS ? 16 + C * PITCH_X + 24 : BOARD_W
  return { nodes, edges, W: Math.max(minW, right), H: Math.max(TOP + (rows - 1) * PITCH_Y + 148 + 64, bottom) }
}

/** Тело фигуры — как BODY в макете. */
export function shapeBody(kind: ShapeKind, pct: number, thick = false): CSSProperties {
  if (kind === 'rect') return { borderRadius: 18, background: 'var(--f)', border: `${thick ? 3 : 1.5}px solid var(--bl)` }
  if (kind === 'circle') return { borderRadius: '50%', background: `conic-gradient(var(--b) 0 ${pct}%, var(--track) ${pct}% 100%)` }
  if (kind === 'diamond') return { clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)', background: 'var(--fs)' }
  return { borderRadius: 6, background: 'var(--note)', boxShadow: thick ? undefined : '0 8px 20px rgba(0,0,0,.25)' }
}

/** Цель месяца для стикера: «Цель декабря: 8 договоров». */
export function goalText(t: Pick<Town, 'goal'>): string {
  return String(t.goal || '').trim() || 'Цель месяца не задана'
}

/** Ширина элемента (ResizeObserver) — чтобы доска вписалась. */
export function useWidth(ref: RefObject<HTMLElement>): number {
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => setW(el.clientWidth)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

const PAD: Record<ShapeKind, string> = { rect: '14px 16px', circle: '0 20px', diamond: '0 26%', note: '16px 18px' }
const TITLE: Record<ShapeKind, number> = { rect: 14, circle: 13, diamond: 12, note: 15 }
const NUM: Record<ShapeKind, number> = { rect: 32, circle: 30, diamond: 24, note: 26 }
const BADGE_RIGHT: Record<ShapeKind, number> = { rect: -10, circle: -14, diamond: 16, note: -10 }
const SEL_RADIUS: Record<ShapeKind, string> = { rect: '24px', circle: '50%', diamond: '10px', note: '10px' }
const MAX_CREW = 4

/** Фигура этапа на доске бизнеса (Business.dc.html: view-режим фигуры). В режиме правки кнопку
 *  фигуры даёт слой правки (SchemaEditLayer) — здесь только рисунок. */
function StageShape({ n, team, selected, onCard, editMode = false }: {
  n: BoardNode & { calc: BuildingCalc }
  team: Member[]
  selected: boolean
  onCard: (bid: string, el: HTMLElement) => void
  editMode?: boolean
}) {
  const x = n.calc
  const st = STATE_META[x.state] ?? STATE_META.idle
  const fact = num(x.b.fact), plan = num(x.b.plan)
  const center = n.kind !== 'rect'
  const people = stagePeople(x, team)
  const names = people.map(p => firstName(p.name)).join(', ')
  const crew = x.jobs.slice(0, MAX_CREW)
  return (
    <div className={`gs-node c-${n.color}`} style={{ position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h }}>
      <div aria-hidden style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', ...shapeBody(n.kind, x.pct) }} />
      {n.kind === 'circle' && (
        <div aria-hidden style={{ position: 'absolute', inset: 7, borderRadius: '50%', background: 'linear-gradient(var(--f), var(--f)), var(--canvas)' }} />
      )}
      <div aria-hidden className="gs-hover" style={{ position: 'absolute', inset: -4, borderRadius: SEL_RADIUS[n.kind], border: '1.5px solid var(--bl)', pointerEvents: 'none' }} />
      {!editMode && (
        <button type="button" className="gs-hit" onClick={e => onCard(x.b.id, e.currentTarget)} aria-pressed={selected}
          aria-label={`${x.b.name}: сделано ${fact} из ${plan} ${x.b.unit}, ${x.pct}%, ${st.word}${x.lateN ? `, просрочено ${x.lateN}` : ''}${names ? `. Закреплены: ${names}` : '. Никто не закреплён'}`} />
      )}
      <div aria-hidden style={{
        position: 'absolute', inset: 0, boxSizing: 'border-box', padding: PAD[n.kind], display: 'flex', flexDirection: 'column',
        justifyContent: n.kind === 'rect' ? 'space-between' : 'center', alignItems: center ? 'center' : 'flex-start',
        textAlign: center ? 'center' : 'left', gap: 4, pointerEvents: 'none',
      }}>
        <span style={{ fontSize: TITLE[n.kind], lineHeight: 1.3, fontWeight: 600, color: 'var(--t)', overflowWrap: 'anywhere' }}>{x.b.name}</span>
        <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: center ? 'center' : 'flex-start', gap: 5, flexWrap: 'wrap' }}>
          <b style={{ fontSize: NUM[n.kind], lineHeight: 1.1, fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em' }}>{fact}</b>
          <span style={{ fontSize: 14, color: 'var(--muted)' }}>из {plan}</span>
        </span>
        {x.b.unit && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{x.b.unit}</span>}
        {n.kind === 'rect' && (
          <span style={{ display: 'block', width: '100%', height: 5, borderRadius: 3, background: 'var(--track)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: '100%', background: 'var(--b)', borderRadius: 3, transform: `scaleX(${x.pct / 100})`, transformOrigin: 'left' }} />
          </span>
        )}
      </div>

      {/* закреплённые люди над этапом: время до конца задачи и точка статуса */}
      {crew.length > 0 && (
        <div aria-hidden style={{ position: 'absolute', left: '50%', bottom: '100%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'flex-end', pointerEvents: 'none' }}>
          {crew.map((jx, i) => {
            const m = team.find(p => p.id === jx.job.npc)
            if (!m) return null
            const late = jx.job.late
            return (
              // ревью v3: блок выше — pointerEvents none, имя в подсказке ловит только сам человечек
              <span key={jx.job.id} data-tip={firstName(m.name)} style={{ pointerEvents: 'auto', position: 'relative', width: 36, height: 64, margin: '0 -1px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                <span style={{ position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', height: 17, padding: '0 6px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', background: late ? 'var(--late)' : 'var(--bubble)', color: late ? 'var(--late-ink)' : 'var(--bubble-ink)' }}>
                  {(late ? '! ' : '') + jx.finishText}
                </span>
                <Npc look={m.look} size={44} bob delay={`${(i * 0.4).toFixed(1)}s`} />
                <span style={{ position: 'absolute', right: 2, bottom: 4, lineHeight: 0 }}><PresenceDot presence={m.presence} size={8} /></span>
              </span>
            )
          })}
          {x.jobs.length > MAX_CREW && (
            <span style={{ alignSelf: 'center', marginLeft: 4, height: 18, padding: '0 6px', borderRadius: 999, background: 'var(--bubble)', color: 'var(--bubble-ink)', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center' }}>+{x.jobs.length - MAX_CREW}</span>
          )}
        </div>
      )}

      {x.lateN > 0 && (
        <span aria-hidden {...tip(['Просрочено', 'Задачи этого этапа, у которых прошёл срок.'])}
          style={{ position: 'absolute', bottom: -11, right: BADGE_RIGHT[n.kind], height: 22, padding: '0 9px', borderRadius: 999, background: 'var(--late)', color: 'var(--late-ink)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', zIndex: 1 }}>
          просрочено {x.lateN}
        </span>
      )}
      {x.jobs.length > 0 && (
        <span aria-hidden style={{ position: 'absolute', left: -24, right: -24, top: 'calc(100% + 18px)', display: 'flex', justifyContent: 'center', fontSize: 12, lineHeight: '16px', color: 'var(--muted)', pointerEvents: 'none' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, pointerEvents: 'auto' }} {...tip(['В работе', 'Задачи CRM, закреплённые за этапом.'])}>
            <i style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--work)', display: 'inline-block' }} />задач в работе: {x.jobs.length}
          </span>
        </span>
      )}
      {selected && (
        <div aria-hidden style={{ position: 'absolute', inset: -7, border: '2px solid var(--ring)', borderRadius: SEL_RADIUS[n.kind], pointerEvents: 'none' }} />
      )}
    </div>
  )
}

/** Стикер «Цель месяца» (ратуша) — первым на доске. */
function GoalNote({ n, text, small = false }: { n: BoardNode; text: string; small?: boolean }) {
  return (
    <div className="c-note" role={small ? undefined : 'note'} aria-label={small ? undefined : `Ратуша — цель месяца: ${text}`}
      {...(small ? {} : tip(['Цель месяца', 'Ратуша бизнеса: главное на этот месяц.']))}
      style={{ position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h }}>
      <div aria-hidden style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', ...shapeBody('note', 0, small) }} />
      <div style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', padding: small ? '14px 16px' : PAD.note, display: 'flex', flexDirection: 'column', justifyContent: small ? 'center' : 'flex-start', gap: 4, overflow: 'hidden' }}>
        <span style={{ fontSize: small ? 22 : TITLE.note, lineHeight: small ? 1.2 : 1.3, fontWeight: small ? 600 : 500, color: 'var(--t)', overflowWrap: 'anywhere' }}>{text}</span>
      </div>
    </div>
  )
}

/** Стрелки доски (SVG поверх, под фигурами). */
export function BoardEdges({ L, idPrefix, stroke = 2, marker = 12 }: { L: BoardLayout; idPrefix: string; stroke?: number; marker?: number }) {
  const mid = `${idPrefix}-ah`
  const m = marker
  return (
    <svg aria-hidden width={L.W} height={L.H} viewBox={`0 0 ${L.W} ${L.H}`}
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', fill: 'none', stroke: 'var(--edge)', strokeWidth: stroke, strokeLinecap: 'round' }}>
      <defs>
        <marker id={mid} markerUnits="userSpaceOnUse" orient="auto" markerWidth={m} markerHeight={m} refX={m - 2} refY={m / 2} overflow="visible">
          <path d={`M1 1 L${m - 1} ${m / 2} L1 ${m - 1} Z`} style={{ stroke: 'none', fill: 'var(--edge)' }} />
        </marker>
      </defs>
      {L.edges.map(e => <path key={e.key} d={e.d} markerEnd={`url(#${mid})`} />)}
    </svg>
  )
}

/**
 * Доска одного бизнеса — по Business.dc.html (компьютер) и Mobile.dc.html (телефон: та же доска
 * крупно, двигается пальцем). Вписывается по ширине (на телефоне не мельче 0.72 — края
 * подтягиваются пальцем), двигается и приближается общим usePanZoom; вид запоминается.
 *
 * v3 (05.12.2026, п.12): у кого есть право править (edit) — кнопка «✎ Править» справа сверху.
 * В режиме правки доска в точку ярче, сверху панель «+ Этап · ⟲ ⟳ · Сохранить (N)», у этапов —
 * порты связей, у связей — точки (SchemaEdit.tsx). Правки — в общий черновик мира (страница).
 * v3.1: в правке этап тянут за тело — место на доске помнится у человека (useBoardPos), «Разложить» —
 * снова авто; в полном экране (в оболочке игры — всегда) доска на всю высоту.
 * overlay — навигация и цифры страницы слоем поверх доски (компьютер в оболочке, не в правке):
 * «как было» вписывает доску ниже слоя.
 */
export default function TownSchema({ tc, team, onCard, selected = null, edit = null, editing = false, onEditing, overlay = null }: {
  tc: TownCalc
  team: WorldView['team']
  onCard: (bid: string, el: HTMLElement) => void
  selected?: string | null
  /** Правка схемы: null — только смотреть (кнопки «Править» нет). */
  edit?: SchemaEdit | null
  editing?: boolean
  onEditing?: (on: boolean) => void
  /** Слой поверх доски сверху слева (навигация, цифры). */
  overlay?: ReactNode
}) {
  // v3.1: этапы можно перетаскивать (в правке) — место помнится у человека (useBoardPos)
  const [pos, setPos] = useBoardPos(tc.t.id)
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null)
  const livePos = useMemo(() => (moving ? { ...pos, [moving.id]: { x: moving.x, y: moving.y } } : pos), [pos, moving])
  const full = useStageFull()
  const wrap = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const w = useWidth(wrap)
  // v3.1 (тест): на узком экране — змейка по 2–3 этапа вниз (как мини-доска в обзоре), вписана по
  // ширине; места, расставленные руками на широкой доске, здесь не действуют и не двигаются
  const cols = boardCols(w)
  const narrowBoard = cols < COLS
  const L = useMemo(() => boardLayout(tc, [2, 3], narrowBoard ? null : livePos, cols), [tc, livePos, narrowBoard, cols])
  const on = !!edit && editing
  // слой сверху поверх доски: его низ — отступ «как было»
  const ov = useRef<HTMLDivElement>(null)
  const ovOn = !!overlay && !on
  /** Низ слоя (px от верха окна доски) — меряется в момент вызова; 0 — слоя нет. */
  const ovTop = () => { const el = ov.current; return el ? Math.round(el.offsetTop + el.offsetHeight) + 4 : 0 }
  const s = w > 0 ? (narrowBoard ? Math.max(0.6, Math.min(1, (w - 8) / L.W)) : Math.max(0.72, Math.min(1, (w - 8) / BOARD_W))) : 1
  const height = Math.round(Math.max(on ? 420 : 0, Math.min(L.H * s, 640)))
  const pz = usePanZoom(wrap, layer, {
    storageKey: `game:view:schema:${tc.t.id}${narrowBoard ? ':m' : ''}`,
    // первый вид — когда ширина уже известна (иначе вписали бы доску в масштабе 1 и «за край»)
    active: w > 0,
    bounds: () => ({ x: 0, y: 0, w: L.W * s, h: L.H * s }),
    insets: () => ({ top: ovTop() }),
    // «как было» и первый показ: доска по ширине, сверху — цель и первые этапы (не середина)
    fitCenter: () => {
      const vh = (wrap.current?.clientHeight ?? 0) - ovTop()
      return { x: (L.W * s) / 2, y: vh > 0 ? Math.min(L.H * s, vh) / 2 : (L.H * s) / 2 }
    },
  })
  const mover = useMemo(() => (narrowBoard ? null : {
    onMove: (id: string, x: number, y: number) => setMoving({ id, x, y }),
    onPlace: (id: string, x: number, y: number) => { setMoving(null); setPos({ ...pos, [id]: { x: Math.round(x), y: Math.round(y) } }) },
    onCancel: () => setMoving(null),
  }), [pos, setPos, narrowBoard])
  const ed = useSchemaEditor(L, edit, on, board, mover)
  const goal = goalText(tc.t)
  const selNode = on && ed.sel?.kind === 'node' ? ed.sel.id : null
  const hasPos = Object.keys(pos).length > 0
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${full ? 'min-h-0 flex-1' : ''}`} onKeyDown={on ? ed.onKeyDown : undefined}>
      {on && edit && <SchemaEditBar ed={ed} edit={edit} roads={tc.t.roads} onDone={() => onEditing?.(false)}
        onResetLayout={hasPos && !narrowBoard ? () => setPos({}) : null} />}
      <div ref={wrap} tabIndex={0} role="group" aria-roledescription="схема"
        aria-label={`Схема бизнеса ${tc.t.name}${on ? ', правка' : ''}. ${PZ_HINT}`}
        className={`gs-board gs-canvas g-pz relative overflow-hidden ${full ? 'min-h-0 flex-1 rounded-xl' : 'rounded-2xl'} border ${on ? 'gs-editing border-[var(--ring)]' : 'border-[var(--line)]'}`}
        style={full ? undefined : { height }}>
        <div ref={layer} className="g-pz-layer">
          <div ref={board} style={{ position: 'absolute', left: 0, top: 0, width: L.W, height: L.H, transform: `scale(${s})`, transformOrigin: '0 0' }}>
            <BoardEdges L={L} idPrefix={`gs-${tc.t.id}`} />
            {L.nodes.map(n => (n.calc
              ? <StageShape key={n.id} n={n as BoardNode & { calc: BuildingCalc }} team={team}
                  selected={on ? selNode === n.id : selected === n.id} onCard={onCard} editMode={on} />
              : <GoalNote key={n.id} n={n} text={goal} />))}
            {on && <SchemaEditLayer L={L} ed={ed} s={s} idPrefix={`gs-${tc.t.id}`} />}
          </div>
        </div>
        {ovOn && (
          <div ref={ov} data-pz-skip="" className="pointer-events-none absolute left-2 top-2 z-[3] flex flex-wrap items-center gap-2 [&>*]:pointer-events-auto"
            style={{ right: edit ? 112 : 8 }}>
            {overlay}
          </div>
        )}
        {L.nodes.length <= 1 && !on && (
          <p className="absolute inset-x-0 bottom-3 m-0 text-center text-sm text-[var(--muted)]"
            {...tip(['Этапы', edit ? 'Нажмите «Править» → «+ Этап». В городе появится дом.' : 'Этапы добавляет основатель или мэр бизнеса.'])}>
            Этапов пока нет
          </p>
        )}
        {edit && !on && (
          <button type="button" data-pz-skip="" onClick={() => onEditing?.(true)}
            {...tip(['Править схему', 'Добавить этап, соединить, передвинуть, поменять цифры. В городе всё появится само.'])}
            className="absolute right-2 top-2 z-[2] inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,0,0,.25)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] lg:h-9">
            <Pencil size={15} aria-hidden />Править
          </button>
        )}
        <PanZoomControls api={pz} />
      </div>
    </div>
  )
}

/** «Список» города бизнеса: этап, сделано/план, %, кто. На телефоне «кто» — под названием. */
export function TownList({ tc, team, onRow }: {
  tc: TownCalc
  team: WorldView['team']
  onRow: (bid: string, el: HTMLElement) => void
}) {
  const list = orderedBuildings(tc)
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)]">
    <table className="w-full table-fixed border-collapse text-[13px] leading-[18px]">
      <caption className="sr-only">Этапы {tc.t.name}: сделано, план и кто работает</caption>
      <thead>
        <tr className="bg-[var(--card-2)] text-left text-xs text-[var(--muted)]">
          <th scope="col" className="px-3 py-2 font-semibold">Этап</th>
          <th scope="col" className="w-[30%] px-2 py-2 font-semibold md:w-[22%]" {...tip(['Сделано', 'Сколько сделано из плана за месяц — штуки.'])}>Сделано</th>
          <th scope="col" className="w-[52px] px-2 py-2 text-right font-semibold" {...tip(['%', 'Сколько плана выполнено.'])}>%</th>
          <th scope="col" className="hidden w-[30%] px-3 py-2 font-semibold md:table-cell">Кто</th>
        </tr>
      </thead>
      <tbody>
        {list.map(x => {
          const st = STATE_META[x.state] ?? STATE_META.idle
          const names = stagePeople(x, team).map(p => firstName(p.name)).join(', ')
          return (
            <tr key={x.b.id} className="border-t border-[var(--line)] align-top">
              <td className="px-3 py-2">
                <button type="button" onClick={e => onRow(x.b.id, e.currentTarget)}
                  className="flex min-h-[32px] max-w-full items-center gap-1.5 rounded text-left font-semibold hover:underline">
                  <i aria-hidden className="inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: st.color }} />
                  <span className="min-w-0 break-words">{x.b.name}</span>
                </button>
                <span className="block text-xs text-[var(--muted)] md:hidden">{names || 'никто'}</span>
              </td>
              <td className="px-2 py-2 tabular-nums">
                <b>{num(x.b.fact)}</b><span className="text-[var(--muted)]"> / {num(x.b.plan)} {x.b.unit}</span>
              </td>
              <td className="px-2 py-2 text-right font-bold tabular-nums" style={{ color: st.color }}>{x.pct}%</td>
              <td className="hidden px-3 py-2 md:table-cell">{names || <span className="text-[var(--muted)]">никто</span>}</td>
            </tr>
          )
        })}
        {list.length === 0 && (
          <tr><td colSpan={4} className="px-3 py-3 text-[var(--muted)]">Зданий пока нет.</td></tr>
        )}
      </tbody>
    </table>
    </div>
  )
}
