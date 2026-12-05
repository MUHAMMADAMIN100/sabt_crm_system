// «Город бизнеса» по макету (04.12.2026): раскладка сцены — перенос renderVals() из Town.dc.html
// (компьютер) и MobileTown.dc.html (телефон, мир ×0.6, текст в полный размер). Чистые функции.
//
// Сцена фиксированного размера — окно макета 1340×750 на доске 1380×860 (OX=24, OY=110);
// на телефоне ×0.6 (804×450). Всё считается в пикселях сцены: геометрия × s, текст — как есть.
//
// Что поменяно против макета (владелец, 04.12.2026):
// - у пустого здания нет «нет людей» — здание тёмное, а «N из M» остаётся;
// - ярлыки зданий не наезжают: проход по прямоугольникам — сдвиг вниз/вверх, потом прячем
//   вторичную строку (статус), потом полоску; ярлыки — отдельным слоем поверх зданий;
// - под человеком только имя (без должности) и точка статуса по «Сменам».
// Кран у ближайших строек, тёплое пятно и (на телефоне) участок рисует сам спрайт BuildingArt.
import { BUILDING_HALF, TOWN_H, TOWN_W, groundGeometry, iso, nearRoad, townDistricts, townRoads, unIso, type GroundGeometry } from '@/lib/game/iso'
import { buildingLook, type BuildingCalc, type BuildingJob, type BuildingState, type ComputeResult, type QueuedJob, type TownCalc } from '@/lib/game/compute'
import type { Presence } from '@/components/game/PresenceDot'
import type { BuildingKind, Job, NpcLook } from '@/types/game'
import { ICON, PRESENCE_WORD, fmtNum, kindName, num, townBuildings, type DesignTown, type TownPerson } from './townModel'
import { levelOf } from '../../town/townLib'

/** Окно обзора на доске — как в макете (OX, OY, VW, VH). */
export const VIEW_X = 24
export const VIEW_Y = 110
export const VIEW_W = 1340
export const VIEW_H = 750
/** Мир на телефоне — ×0.6 (MobileTown: S = 0.6), текст не уменьшается. */
export const MOBILE_SCALE = 0.6

/** Прямоугольник [x0, y0, x1, y1] в пикселях сцены. */
export type Rect = [number, number, number, number]

export const hitRect = (a: Rect, b: Rect): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
export function overlapArea(r: Rect, list: Rect[]): number {
  let a = 0
  for (const o of list) {
    const w = Math.min(r[2], o[2]) - Math.max(r[0], o[0]), h = Math.min(r[3], o[3]) - Math.max(r[1], o[1])
    if (w > 0 && h > 0) a += w * h
  }
  return a
}
const grow = (r: Rect, g: number): Rect => [r[0] - g, r[1] - g, r[2] + g, r[3] + g]

// ---------------------------------------------------------------------------------------------
// Ярлыки без наложений: простой проход по прямоугольникам сверху вниз.
export interface LabelVariant {
  /** 0 — полный, 1 — без вторичной строки, 2 — без полоски, 3 — значок «N из M» (тесно). */
  level: number
  w: number
  h: number
  /** Сдвиг варианта от x ярлыка (значок — по центру здания). */
  dx?: number
  /** Сколько ярлык выступает за свою коробку (значок «просрочено» сверху-справа). */
  outTop?: number
  outRight?: number
}
export interface LabelItem {
  id: string
  x: number
  y: number
  variants: LabelVariant[]
  /** Сдвиги по вертикали по порядку предпочтения. */
  offsets: number[]
  /** Своё здание — его можно задевать. */
  own?: Rect | null
}
export interface LabelPlace { x: number; y: number; w: number; h: number; level: number; rect: Rect }

const LABEL_GAP = 4
/** Дальние сдвиги для тесных мест: ближние первыми, вниз чуть охотнее (ярлык под зданием). */
const FAR_OFFSETS = [8, -8, 16, -16, 24, -24, 32, -32, 40, -40, 48, -48, 56, 64, 72]

/**
 * Каждый ярлык встаёт на первое место (вариант × сдвиг), где не задевает уже поставленные
 * ярлыки (fixed — например, табличку ратуши) и не выходит за сцену (bounds). Порядок: табличка
 * (полная → без статуса → без полоски), почти не закрывая чужие здания (soft, до 12 % площади);
 * то же, но можно задеть здание; последний вариант (значок) рядом; значок подальше; если и так
 * не вышло — там, где наложение меньше всего.
 */
export function placeLabels(items: LabelItem[], fixed: Rect[], soft: Rect[], bounds?: Rect): Map<string, LabelPlace> {
  const placed: Rect[] = fixed.slice()
  const out = new Map<string, LabelPlace>()
  const order = items.slice().sort((a, b) => a.y - b.y || a.x - b.x)
  const box = (it: LabelItem, v: LabelVariant, dy: number): Rect => {
    const x = it.x + (v.dx ?? 0)
    return [x, it.y + dy - (v.outTop ?? 0), x + v.w + (v.outRight ?? 0), it.y + dy + v.h]
  }
  const inside = (r: Rect) => !bounds || (r[0] >= bounds[0] && r[1] >= bounds[1] && r[2] <= bounds[2] && r[3] <= bounds[3])
  const place = (it: LabelItem, v: LabelVariant, dy: number): LabelPlace =>
    ({ x: it.x + (v.dx ?? 0), y: it.y + dy, w: v.w, h: v.h, level: v.level, rect: box(it, v, dy) })
  for (const it of order) {
    const others = it.own ? soft.filter(r => r !== it.own) : soft
    // значок «N из M» (уровень 3) — только когда табличка не влезла никак
    const plaques = it.variants.filter(v => v.level < 3)
    const last = it.variants[it.variants.length - 1]
    const far = FAR_OFFSETS.filter(dy => !it.offsets.includes(dy))
    const steps: { vs: LabelVariant[]; offs: number[]; strict: boolean }[] = [
      { vs: plaques, offs: it.offsets, strict: true },   // не закрывая чужие здания
      { vs: plaques, offs: it.offsets, strict: false },  // можно задеть чужое здание
      { vs: [last], offs: it.offsets, strict: false },   // тесно: значок рядом
      { vs: [last], offs: far, strict: false },          // совсем тесно: значок подальше
    ]
    let pick: LabelPlace | null = null
    for (const st of steps) {
      for (const v of st.vs) {
        for (const dy of st.offs) {
          const r = box(it, v, dy)
          if (!inside(r) || placed.some(p => hitRect(grow(r, LABEL_GAP), p))) continue
          if (st.strict && overlapArea(r, others) > 0.12 * v.w * v.h) continue
          pick = place(it, v, dy)
          break
        }
        if (pick) break
      }
      if (pick) break
    }
    if (!pick) {
      let best: { dy: number; sc: number } | null = null
      for (const dy of it.offsets.concat(far)) {
        const sc = overlapArea(grow(box(it, last, dy), LABEL_GAP), placed)
        if (!best || sc < best.sc) best = { dy, sc }
      }
      pick = place(it, last, best?.dy ?? 0)
    }
    placed.push(pick.rect)
    out.set(it.id, pick)
  }
  return out
}

// ---------------------------------------------------------------------------------------------
export interface SceneStatus { text: string; color: string; bg: string; pad: string; sub: string }

export interface SceneBuilding {
  id: string
  depth: number
  /** Левый верхний угол картинки и её сторона. */
  left: number
  top: number
  size: number
  /** Центр участка (точка у земли). */
  cx: number
  cy: number
  kind: BuildingKind
  color: string
  level: number
  /** Подпись «ур. N» — уровень из карты (levelOf), как в «Изменить карту»; level выше — только рисунок. */
  lvl: number
  /** Бизнес строится с нуля (не агентство), результата ещё нет — только участок с табличкой. */
  empty: boolean
  /** Дом-продукт (mode 'level'): под табличкой «ур. N» вместо «N из M». */
  byLevel: boolean
  state: BuildingState
  lit: boolean
  late: boolean
  lateN: number
  ready: boolean
  idle: boolean
  smoke: boolean
  /** Кран рядом (BuildingArt crane): «скоро улучшится» — ближайшие стройки. */
  crane: boolean
  /** Фаза качания стрелы — соседние краны не качаются хором. */
  craneDelay: number
  name: string
  unit: string
  fact: string
  plan: string
  pct: number
  /** Статус для таблички (у пустого здания — нет). */
  status: SceneStatus | null
  /** Значок на телефоне: «34 из 40» + вторичная часть. */
  badge: { text: string; extra: string; icon: string; bg: string; fg: string; line: string }
  aria: string
  label: LabelPlace
}

export interface SceneNpc {
  key: string
  userId: string
  jobId: string
  buildingId: string
  depth: number
  /** Точка у ног. */
  x: number
  y: number
  name: string
  look: NpcLook
  presence: Presence
  act: boolean
  delay: string
  bubble: string
  late: boolean
  tagW: number
  tip1: string
  tip2: string
  tip2Color: string
  tip3: string
  aria: string
}

export interface SceneWalker {
  key: string
  userId: string
  name: string
  look: NpcLook
  presence: Presence
  /** Начало и конец прямого участка дороги, место «стоит» (без движения) — левый верх кнопки. */
  ax: number; ay: number; bx: number; by: number; rx: number; ry: number
  dur: number
  delay: number
  tip1: string
  tip2: string
  aria: string
}

export type SceneSprite =
  | { t: 'tree'; key: string; depth: number; x: number; y: number; w: number; h: number; top: number }
  | { t: 'lamp'; key: string; depth: number; x: number; y: number; halo: boolean; delay: number }
  | { t: 'flag'; key: string; depth: number; x: number; y: number; color: string }
  | { t: 'b'; key: string; depth: number; b: SceneBuilding }
  | { t: 'hall'; key: string; depth: number }
  | { t: 'npc'; key: string; depth: number; n: SceneNpc }

export interface SceneModel {
  townId: string
  compact: boolean
  s: number
  W: number
  H: number
  /** Земля в координатах доски (viewBox = окно макета). */
  ground: GroundGeometry & {
    districts: { path: string; index: number }[]
    roads: string
    pond: { cx: number; cy: number } | null
  }
  signs: { key: string; l1: string; l2: string; x: number; y: number }[]
  sprites: SceneSprite[]
  buildings: SceneBuilding[]
  npcs: SceneNpc[]
  walkers: SceneWalker[]
  hall: {
    left: number; top: number; size: number; cx: number; cy: number
    head: string; text: string; aria: string
    plaque: { x: number; y: number; w: number } | null
  }
  clouds: { key: string; y: number; x: number; w: number; h: number; x2: number; y2: number; w2: number; h2: number; shadeY: number; second: boolean }[]
  /** Для мини-карты: в пикселях сцены. */
  mini: { ground: string; roads: string; hall: { x: number; y: number }; dots: { id: string; name: string; x: number; y: number; state: BuildingState; late: number }[] }
  /** Сколько элементов двигается (бюджет макета: компьютер ≤ 15, телефон ≤ 10). */
  moving: number
}

export interface LayoutInput {
  town: DesignTown
  tc: TownCalc
  R: ComputeResult
  people: TownPerson[]
  compact: boolean
}

/** Места людей у здания (макет SLOTS): перед входом, справа, дальше по кругу. */
const SLOTS: [number, number][] = [[10, 150], [150, 10], [34, 134], [134, 34], [10, 194], [194, 10], [-24, 150], [150, -24], [-20, 200], [200, -20], [10, 238], [238, 10]]

/**
 * Человек у здания относительно точки у ног (пиксели сцены): макет Town — персонаж 44 px,
 * «пузырь» сверху, имя снизу; MobileTown — персонаж 30 px. hw — половина ширины кнопки.
 */
export const NPC_GEOM = {
  desktop: { size: 44, w: 34, bodyTop: -41, shadowW: 30, shadowH: 12, bubbleTop: -70, tagTop: 5, hw: 20, slotK: 1 },
  mobile: { size: 30, w: 23, bodyTop: -28, shadowW: 20, shadowH: 8, bubbleTop: -50, tagTop: 4, hw: 14, slotK: 0.68 },
} as const
/** Идущий по дороге: размер кнопки и точка у ног внутри неё (макет: 34×50 / 24×34). */
export const WALKER_GEOM = {
  desktop: { w: 34, h: 50, ax: 17, ay: 48, npc: 40, tagTop: 52, speed: 30 },
  mobile: { w: 24, h: 34, ax: 12, ay: 32, npc: 30, tagTop: 35, speed: 22 },
} as const

/** Ширина таблички «● Имя» (12px, жирный). */
export const tagWidth = (name: string) => Math.round(name.length * 7 + 28)

/** Статус здания для таблички (statusOf макета); у пустого — null: «нет людей» не пишем. */
function statusOf(x: BuildingCalc): SceneStatus | null {
  if (x.state === 'ready') return { text: 'Можно улучшить', sub: '', bg: 'var(--gt-gold-soft)', color: 'var(--gt-gold-text)', pad: '0 8px' }
  if (x.state === 'eta') return { text: '↑ через ' + x.etaShort + ' — ' + x.etaDay, sub: '', bg: 'transparent', color: 'var(--gt-ok)', pad: '0' }
  // коротко, чтобы влезло в табличку (тест: «после работ: 178 из 3…»)
  if (x.state === 'short') return { text: 'будет ' + fmtNum(Math.min(num(x.after), num(x.b.plan))) + ' из ' + fmtNum(x.b.plan), sub: 'нужны люди', bg: 'transparent', color: 'var(--gt-text)', pad: '0' }
  return null
}

export function layoutScene({ town: T, tc: CT, R, people, compact }: LayoutInput): SceneModel {
  const s = compact ? MOBILE_SCALE : 1
  const W = TOWN_W, HH = TOWN_H
  const SW = Math.round(VIEW_W * s), SH = Math.round(VIEW_H * s)
  const r1 = (v: number) => Math.round(v * 10) / 10
  /** Земля → пиксели сцены. */
  const P = (x: number, y: number) => { const p = iso(x, y); return { x: r1((p.X - VIEW_X) * s), y: r1((p.Y - VIEW_Y) * s) } }
  /** Пиксели сцены → земля. */
  const G = (x: number, y: number) => unIso(x / s + VIEW_X, y / s + VIEW_Y)
  const person = new Map(people.map(p => [p.id, p]))
  const fmt = R.fmt
  const hoursOf = (j: Job) => (j.unit === 'd' ? num(j.amount) * R.H : num(j.amount))
  const startOf = (jx: BuildingJob) => Math.max(0, jx.finish - hoursOf(jx.job))
  const nowAt = new Map<string, QueuedJob>()
  R.workers.forEach(w => { if (w.jobs[0]) nowAt.set(w.id, w.jobs[0]) })
  const list = townBuildings(T, CT)
  const byB = new Map(T.buildings.map(b => [b.id, b]))
  const roads = townRoads(T)
  const segs = roads.segs
  const NPC = compact ? NPC_GEOM.mobile : NPC_GEOM.desktop
  const BS = Math.round(132 * s)

  // ---- движение: бюджет кадра, по важности (люди на дорогах → флаг → кто работает → краны → дым → фонари → облака)
  const MOVE_CAP = compact ? 10 : 15
  let moving = 0
  const take = (want: number, cap: number) => { const n = Math.max(0, Math.min(want, cap, MOVE_CAP - moving)); moving += n; return n }

  // ---- препятствия на экране ----
  const obst: Rect[] = []
  const hit = (r: Rect) => obst.some(o => hitRect(r, o))
  const ov = (r: Rect) => overlapArea(r, obst)

  const centers = new Map(list.map(x => [x.b.id, P(x.b.x + BUILDING_HALF, x.b.y + BUILDING_HALF)]))
  const spriteRect = (id: string): Rect => { const c = centers.get(id)!; return [c.x - 54 * s, c.y - 98 * s, c.x + 54 * s, c.y + 24 * s] }
  const etaList = list.filter(x => x.state === 'eta').sort((a, c) => (a.eta ?? 0) - (c.eta ?? 0))
  const craneSoon = new Set(etaList.slice(0, compact ? 1 : 2).map(x => x.b.id))

  // ---- ратуша ----
  const HP = P(T.hall.x + BUILDING_HALF, T.hall.y + BUILDING_HALF)
  const goal = String(T.goal || ''), ci = goal.indexOf(':')
  const goalHead = ci > 0 ? goal.slice(0, ci) : 'Цель месяца'
  const goalText = ci > 0 ? goal.slice(ci + 1).trim() : goal
  const hallSprite: Rect = [HP.x - 56 * s, HP.y - 104 * s, HP.x + 56 * s, HP.y + 24 * s]
  let hallPlaque: { x: number; y: number; w: number } | null = null
  let hallPlaqueRect: Rect
  if (!compact) {
    const lines = Math.min(3, Math.max(1, Math.ceil(goalText.length * 7 / 188)))
    hallPlaque = { x: HP.x - 106, y: HP.y + 28, w: 212 }
    hallPlaqueRect = [HP.x - 106, HP.y + 28, HP.x + 106, HP.y + 28 + 36 + 18 * lines]
  } else {
    const w = goalHead.length * 7 + 34
    hallPlaque = { x: HP.x - w / 2, y: HP.y + 12, w }
    hallPlaqueRect = [HP.x - w / 2, HP.y + 12, HP.x + w / 2, HP.y + 34]
  }

  // ---- ярлыки зданий: табличка (компьютер) / значок (телефон), без наложений ----
  const soft: Rect[] = list.map(x => spriteRect(x.b.id))
  soft.push(hallSprite)
  const ownOf = new Map(list.map((x, i) => [x.b.id, soft[i]]))
  const items: LabelItem[] = list.map(x => {
    const c = centers.get(x.b.id)!
    const st = statusOf(x)
    if (!compact) {
      const late = x.lateN > 0
      const ext = { outTop: late ? 12 : 0, outRight: late ? 10 : 0 }
      const full = st ? (st.sub ? 100 : 81) : 61
      const wb = 7 * (fmtNum(x.b.fact) + ' из ' + fmtNum(x.b.plan)).length + 30
      const tight: LabelVariant = { level: 3, w: wb, h: 20, dx: 78 - wb / 2 }
      const variants: LabelVariant[] = st
        ? [{ level: 0, w: 156, h: full, ...ext }, { level: 1, w: 156, h: 61, ...ext }, { level: 2, w: 156, h: 53, ...ext }, tight]
        : [{ level: 1, w: 156, h: 61, ...ext }, { level: 2, w: 156, h: 53, ...ext }, tight]
      return { id: x.b.id, x: c.x - 78, y: c.y + 28, variants, offsets: [0, 10, 20, -8, 32], own: ownOf.get(x.b.id) }
    }
    const main = fmtNum(x.b.fact) + ' из ' + fmtNum(x.b.plan)
    const extra = x.state === 'eta' ? x.etaShort : x.state === 'short' ? 'нужны люди' : ''
    const w0 = 7 * (main.length + (extra ? extra.length + 3 : 0)) + 30, w1 = 7 * main.length + 30
    const top = c.y - BS * 0.8 - 12
    const variants: LabelVariant[] = extra ? [{ level: 0, w: w0, h: 20 }, { level: 1, w: w1, h: 20, dx: (w0 - w1) / 2 }] : [{ level: 1, w: w1, h: 20 }]
    // значок центрируется над зданием: x — левый край самого широкого варианта, узкий — со сдвигом dx
    return { id: x.b.id, x: c.x - variants[0].w / 2, y: top, variants, offsets: [0, -10, 10, -20, 20], own: ownOf.get(x.b.id) }
  })
  const placedLabels = placeLabels(items, [hallPlaqueRect], soft, [2, 2, SW - 2, SH - 2])
  const labelRects: Rect[] = [hallPlaqueRect]
  placedLabels.forEach(p => labelRects.push(p.rect))

  // препятствия для людей, вывесок, деревьев: здания, краны, ярлыки, ратуша
  list.forEach(x => {
    obst.push(spriteRect(x.b.id))
    const c = centers.get(x.b.id)!
    if (x.state === 'eta' && craneSoon.has(x.b.id)) obst.push([c.x - 62 * s, c.y - 130 * s, c.x + 36 * s, c.y - 84 * s])
  })
  placedLabels.forEach(p => obst.push(p.rect))
  obst.push(hallSprite, hallPlaqueRect)

  // ---- люди у зданий: из мест вокруг входа — где «пузырь» и имя меньше всего закрывают соседей ----
  type NpcSpot = { px: number; py: number; Q: { x: number; y: number } }
  const npcAt = new Map<string, NpcSpot>()
  list.forEach(x => {
    const b = x.b
    x.jobs.forEach((jx, i) => {
      const m = person.get(jx.job.npc)
      if (!m) return
      const tw = tagWidth(m.name)
      const bw = 7 * ((jx.job.late ? 2 : 0) + jx.finishText.length) + 16
      let best: (NpcSpot & { sc: number; body: Rect; tag: Rect }) | null = null
      SLOTS.forEach((o, k) => {
        const px = b.x + o[0], py = b.y + o[1]
        if (px < 6 || py < 6 || px > W - 6 || py > HH - 6) return
        const Q = P(px, py), hb = Math.max(20 * NPC.slotK, bw / 2)
        const body: Rect = [Q.x - hb, Q.y + NPC.bubbleTop, Q.x + hb, Q.y + 3]
        const tag: Rect = [Q.x - tw / 2, Q.y + NPC.tagTop, Q.x + tw / 2, Q.y + NPC.tagTop + 18]
        const out = tag[0] < 4 || tag[2] > SW - 4 || tag[3] > SH - 4 || body[1] < 2 ? 4000 : 0
        // ярлыки зданий — почти запрет: имя и «пузырь» не должны на них наезжать
        const sc = overlapArea(tag, labelRects) * 40 + overlapArea(body, labelRects) * 12 + ov(tag) * 4 + ov(body) + out + k * 40
        if (!best || sc < best.sc) best = { sc, px, py, Q, body, tag }
      })
      if (best) {
        const bb = best as NpcSpot & { body: Rect; tag: Rect }
        obst.push(bb.body, bb.tag)
        npcAt.set(jx.job.id, { px: bb.px, py: bb.py, Q: bb.Q })
      } else {
        const k = Math.floor(i / 2)
        const sp = i % 2 === 0 ? { x: b.x + 10, y: b.y + 150 + k * 44 } : { x: Math.min(W - 10, b.x + 150 + k * 44), y: b.y + 10 }
        npcAt.set(jx.job.id, { px: sp.x, py: sp.y, Q: P(sp.x, sp.y) })
      }
    })
  })

  // ---- флаг города у ратуши (компьютер): первое свободное место справа/слева ----
  let flagPt: { px: number; py: number; X: number; Y: number } | null = null
  if (!compact) {
    for (const o of [[66, 2], [62, 22], [-96, 4], [-90, 26], [74, -34]] as [number, number][]) {
      const X = HP.x + o[0], Y = HP.y + o[1], g0 = G(X, Y)
      if (g0.x < 8 || g0.y < 8 || g0.x > W - 8 || g0.y > HH - 8) continue
      const pole: Rect = [X - 6, Y - 72, X + 6, Y + 4], cloth: Rect = [X, Y - 68, X + 31, Y - 48]
      if (!hit(pole) && !hit(cloth)) { flagPt = { px: g0.x, py: g0.y, X, Y }; obst.push(pole, cloth); break }
    }
  }

  // ---- кварталы и их вывески ----
  const districts = townDistricts(T)
  const signs: SceneModel['signs'] = []
  districts.forEach((d, i) => {
    const words = d.name.split(' '), cut = Math.ceil(words.length / 2)
    const variants = compact
      ? [{ l1: d.name, l2: '', w: 7 * d.name.length + 16, h: 20 },
        ...(words.length > 1 ? [{ l1: words.slice(0, cut).join(' '), l2: words.slice(cut).join(' '), w: 7 * Math.max(words.slice(0, cut).join(' ').length, words.slice(cut).join(' ').length) + 16, h: 36 }] : [])]
      : [{ l1: d.name, l2: '', w: d.name.length * 8.4 + 30, h: 28 }]
    let best: { sc: number; x: number; y: number; r: Rect; l1: string; l2: string } | null = null
    variants.forEach((v, vi) => {
      d.signCandidates.forEach((cb, k) => {
        const c = { x: (cb.X - VIEW_X) * s, y: (cb.Y - VIEW_Y) * s }
        const r: Rect = [c.x - v.w / 2, c.y - v.h / 2, c.x + v.w / 2, c.y + v.h / 2]
        const out = compact
          ? (r[0] < 4 || r[2] > SW - 4 || r[1] < 4 || r[3] > SH - 4 ? 1e7 : 0)
          : (r[0] < 90 || r[2] > SW - 10 || r[1] < 6 || r[3] > SH - 150 ? 1e7 : 0)
        const sc = ov(r) + out + k + vi * 500
        if (!best || sc < best.sc) best = { sc, x: c.x, y: c.y, r, l1: v.l1, l2: v.l2 }
      })
    })
    if (best) {
      const bb = best as { x: number; y: number; r: Rect; l1: string; l2: string }
      signs.push({ key: 'sign' + i, l1: bb.l1, l2: bb.l2, x: r1(bb.x), y: r1(bb.y) })
      obst.push(bb.r)
    }
  })

  // ---- пруд (компьютер): ближе к середине, подальше от дорог и всего остального ----
  let pond: { cx: number; cy: number } | null = null
  if (!compact) {
    const PR = 74
    let bestP: { d: number; X: number; Y: number; r: Rect } | null = null
    for (let py = PR + 20; py <= HH - PR - 20; py += 20) {
      for (let px = PR + 20; px <= W - PR - 20; px += 20) {
        if (nearRoad(px, py, PR + 18, segs)) continue
        const PP = P(px, py), pr: Rect = [PP.x - 76, PP.y - 40, PP.x + 76, PP.y + 40]
        if (pr[3] > SH - 170 || pr[0] < 90 || hit(pr)) continue
        const dd = Math.abs(px - W * 0.5) + Math.abs(py - HH * 0.5) * 1.4
        if (!bestP || dd < bestP.d) bestP = { d: dd, X: PP.x + VIEW_X, Y: PP.y + VIEW_Y, r: pr }
      }
    }
    if (bestP) { obst.push(bestP.r); pond = { cx: bestP.X, cy: bestP.Y } }
  }

  // ---- фонари: по одному у дороги, в середине длинного плеча (или рядом) ----
  const lamps: { px: number; py: number; x: number; y: number }[] = []
  T.roads.forEach(rd => {
    const A = byB.get(rd[0]), B = byB.get(rd[1])
    if (!A || !B) return
    const ax = A.x + BUILDING_HALF, ay = A.y + BUILDING_HALF, ex = B.x + BUILDING_HALF, ey = B.y + BUILDING_HALF
    const opts: { x: number; y: number }[] = []
    const legH = Math.abs(ex - ax) >= Math.abs(ey - ay)
    for (const h of [legH, !legH]) {
      for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        for (const o of [-24, 24]) {
          if (h && Math.abs(ex - ax) > 60) opts.push({ x: ax + (ex - ax) * f, y: ay + o })
          if (!h && Math.abs(ey - ay) > 60) opts.push({ x: ex + o, y: ay + (ey - ay) * f })
        }
      }
    }
    for (const l of opts) {
      const Q = P(l.x, l.y), r: Rect = [Q.x - 8 * s, Q.y - 34 * s, Q.x + 8 * s, Q.y + 5 * s]
      if (l.x < 10 || l.y < 10 || l.x > W - 10 || l.y > HH - 10 || nearRoad(l.x, l.y, 16, segs) || hit(r)) continue
      obst.push(r)
      lamps.push({ px: l.x, py: l.y, x: Q.x, y: Q.y })
      return
    }
  })

  // ---- деревья в пустых местах: сетка кандидатов, до 12, равномерно ----
  const cand: { px: number; py: number; x: number; y: number; w: number; h: number; top: number; r: Rect }[] = []
  for (let ty = 0; ty < 13; ty++) {
    for (let tx = 0; tx < 22; tx++) {
      const hsh = (tx * 73 + ty * 151) % 97, sz = [30, 36, 42][hsh % 3]
      const cx = 28 + tx * 58 + (hsh % 13) - 6, cy = 26 + ty * 56 + ((hsh * 7) % 11) - 5
      if (cx < 20 || cy < 20 || cx > W - 20 || cy > HH - 20 || nearRoad(cx, cy, 28, segs)) continue
      const TP = P(cx, cy), ts = sz * s, h = Math.round(ts * 1.35)
      const tr: Rect = [TP.x - ts / 2 - 3 * s, TP.y - h - 3 * s, TP.x + ts / 2 + 3 * s, TP.y + 6 * s]
      if (tr[0] < (compact ? 4 : 90) || tr[3] > SH - 4 || hit(tr)) continue
      cand.push({ px: cx, py: cy, x: r1(TP.x - ts / 2), y: r1(TP.y - h), w: r1(ts), h, top: Math.round(ts * 0.56), r: tr })
    }
  }
  const trees: typeof cand = []
  const pickTree = (c: (typeof cand)[number]) => { if (!hit(c.r)) { obst.push(c.r); trees.push(c) } }
  if (cand.length <= 12) cand.forEach(pickTree)
  else for (let q = 0; q < 12; q++) pickTree(cand[Math.round(q * (cand.length - 1) / 11)])

  // ---- кто ходит по дорогам: свободные (на работе) ищут дело; у кого здесь два здания — ходит между ними ----
  const adj = new Map<string, { to: string; r: [string, string]; fwd: boolean }[]>()
  T.roads.forEach(r => {
    if (!byB.has(r[0]) || !byB.has(r[1]) || r[0] === r[1]) return
    if (!adj.has(r[0])) adj.set(r[0], [])
    if (!adj.has(r[1])) adj.set(r[1], [])
    adj.get(r[0])!.push({ to: r[1], r, fwd: true })
    adj.get(r[1])!.push({ to: r[0], r, fwd: false })
  })
  const legPts = (r: [string, string], fwd: boolean): [number, number][] => {
    const A = byB.get(r[0])!, B = byB.get(r[1])!
    const pts: [number, number][] = [[A.x + 66, A.y + 66], [B.x + 66, A.y + 66], [B.x + 66, B.y + 66]]
    return fwd ? pts : pts.reverse()
  }
  const route = (from: string, to: string): [number, number][] | null => {
    if (from === to || !adj.has(from)) return null
    const prev = new Map<string, { from: string; e: { r: [string, string]; fwd: boolean } }>()
    const seen = new Set([from]), q = [from]
    while (q.length) {
      const u = q.shift()!
      if (u === to) break
      for (const e of adj.get(u) ?? []) if (!seen.has(e.to)) { seen.add(e.to); prev.set(e.to, { from: u, e }); q.push(e.to) }
    }
    if (!seen.has(to)) return null
    const legs: { r: [string, string]; fwd: boolean }[] = []
    for (let cur = to; cur !== from;) { const p = prev.get(cur)!; legs.unshift(p.e); cur = p.from }
    const pts: [number, number][] = []
    legs.forEach(e => legPts(e.r, e.fwd).forEach(p => { const l = pts[pts.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p) }))
    return pts
  }
  /** Самый длинный прямой участок пути на экране — по нему человек ходит туда-обратно. */
  const longestLeg = (pts: [number, number][] | null) => {
    if (!pts) return null
    let best: { a: { x: number; y: number }; b: { x: number; y: number }; len: number } | null = null
    for (let i = 1; i < pts.length; i++) {
      const a = P(pts[i - 1][0], pts[i - 1][1]), b = P(pts[i][0], pts[i][1]), len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len > 40 * s && (!best || len > best.len)) best = { a, b, len }
    }
    return best
  }
  const ids = T.buildings.map(b => b.id)
  let longest: [number, number][] | null = null, longestLen = -1
  ids.forEach(a => ids.forEach(c => {
    if (a >= c) return
    const r = route(a, c)
    if (!r) return
    let len = 0
    for (let i = 1; i < r.length; i++) len += Math.abs(r[i][0] - r[i - 1][0]) + Math.abs(r[i][1] - r[i - 1][1])
    if (len > longestLen) { longestLen = len; longest = r }
  }))
  const wCands: { userId: string; leg: NonNullable<ReturnType<typeof longestLeg>>; tip1: string; tip2: string }[] = []
  const used = new Set<string>()
  const longLeg = longestLeg(longest)
  R.workers.forEach(w => {
    const p = person.get(w.id)
    if (!w.free || !p || !longLeg || used.has(w.id) || (p.presence !== 'working' && p.presence !== 'break')) return
    used.add(w.id)
    wCands.push({ userId: w.id, leg: longLeg, tip1: (p.gender === 'f' ? 'Свободна' : 'Свободен') + ' — ищет дело', tip2: 'Нажмите — подскажу, куда закрепить' })
  })
  const jobsBy = new Map<string, string[]>()
  list.forEach(x => x.jobs.forEach(jx => {
    const arr = jobsBy.get(jx.job.npc) ?? []
    if (!arr.includes(x.b.id)) arr.push(x.b.id)
    jobsBy.set(jx.job.npc, arr)
  }))
  jobsBy.forEach((bs, pid) => {
    const w = R.workers.find(z => z.id === pid), p = person.get(pid)
    if (!w || !p || used.has(pid) || bs.length < 2 || p.presence !== 'working') return
    const leg = longestLeg(route(bs[0], bs[1]))
    if (!leg) return
    used.add(pid)
    wCands.push({ userId: pid, leg, tip1: 'Ходит между «' + byB.get(bs[0])!.name + '» и «' + byB.get(bs[1])!.name + '»', tip2: w.queueText + ', освободится ' + w.freeDay })
  })
  const WK = compact ? WALKER_GEOM.mobile : WALKER_GEOM.desktop
  const walkers: SceneWalker[] = wCands.slice(0, take(wCands.length, compact ? 2 : 3)).map((c, k) => {
    const p = person.get(c.userId)!
    const dur = Math.max(5, Math.round(c.leg.len / WK.speed))
    const t = 0.35 + 0.15 * k
    const ax = r1(c.leg.a.x - WK.ax), ay = r1(c.leg.a.y - WK.ay), bx = r1(c.leg.b.x - WK.ax), by = r1(c.leg.b.y - WK.ay)
    return {
      key: 'w' + c.userId, userId: c.userId, name: p.name, look: p.look, presence: p.presence,
      ax, ay, bx, by, rx: r1(ax + (bx - ax) * t), ry: r1(ay + (by - ay) * t),
      dur, delay: -Math.round(dur * (0.18 + 0.29 * k) * 10) / 10, tip1: c.tip1, tip2: c.tip2,
      aria: p.name + ' — ' + c.tip1 + '. ' + c.tip2 + '. Статус: ' + PRESENCE_WORD[p.presence],
    }
  })
  const flagOn = take(flagPt ? 1 : 0, 1) > 0
  const actJobs: string[] = []
  list.forEach(x => x.jobs.forEach(jx => {
    if (startOf(jx) === 0 && num(jx.job.amount) > 0 && person.get(jx.job.npc)?.presence === 'working') actJobs.push(jx.job.id)
  }))
  const actOn = new Set(actJobs.slice(0, take(actJobs.length, compact ? 4 : 6)))
  const craneOn = new Set(etaList.filter(x => craneSoon.has(x.b.id)).slice(0, take(craneSoon.size, compact ? 1 : 2)).map(x => x.b.id))
  const smokeList = list.filter(x => x.jobs.some(jx => actOn.has(jx.job.id))).sort((a, c) => (a.jobs[0]?.finish ?? 0) - (c.jobs[0]?.finish ?? 0))
  const smokeOn = new Set(smokeList.slice(0, take(smokeList.length, compact ? 2 : 3)).map(x => x.b.id))
  const lampN = take(lamps.length, compact ? 2 : 3)
  const haloAt = new Map<number, number>()
  for (let li = 0; li < lampN; li++) haloAt.set(Math.floor((li + 0.5) * lamps.length / lampN), -Math.round(li * 11) / 10)
  let cloudN = take(compact ? 1 : 2, compact ? 1 : 2)
  if (!cloudN) { cloudN = 1; moving++ }

  // ---- здания, люди, ратуша — по глубине (x + y): ближние поверх дальних ----
  const sprites: SceneSprite[] = []
  const buildings: SceneBuilding[] = []
  const npcs: SceneNpc[] = []
  list.forEach((x, bi) => {
    const b = x.b, c = centers.get(b.id)!, st = statusOf(x)
    const look = buildingLook({ fact: num(b.fact), plan: num(b.plan), level: num(b.level), mode: b.mode }, T.kind !== 'agency')
    const lvl = look.empty ? 0 : look.level, byLevel = b.mode === 'level'
    const shownLvl = look.empty ? 0 : levelOf(b, T.kind !== 'agency')
    const lab = placedLabels.get(b.id)!
    const fact = fmtNum(b.fact), plan = fmtNum(b.plan)
    const nums = byLevel ? 'ур. ' + shownLvl : fact + ' из ' + plan
    const badge = x.state === 'ready'
      ? { text: nums, extra: '', icon: ICON.up, bg: 'var(--gt-gold)', fg: 'var(--gt-gold-ink)', line: 'var(--gt-gold)' }
      : x.state === 'eta'
        ? { text: nums, extra: x.etaShort, icon: ICON.up, bg: 'var(--gt-plate)', fg: 'var(--gt-text)', line: 'var(--gt-line)' }
        : x.state === 'short'
          ? { text: nums, extra: 'нужны люди', icon: ICON.people, bg: 'var(--gt-plate)', fg: 'var(--gt-text)', line: 'var(--gt-line)' }
          : { text: nums, extra: '', icon: ICON.people, bg: 'var(--gt-plate)', fg: 'var(--gt-muted)', line: 'var(--gt-line)' }
    const names: string[] = []
    x.jobs.forEach(j => { const m = person.get(j.job.npc); if (m && !names.includes(m.name)) names.push(m.name) })
    const sb: SceneBuilding = {
      id: b.id, depth: b.x + b.y + 132,
      left: r1(c.x - 66 * s), top: r1(c.y - 106 * s), size: BS, cx: c.x, cy: c.y,
      kind: b.type, color: b.color, level: lvl, lvl: shownLvl, empty: look.empty, byLevel, state: x.state,
      lit: x.lit, late: x.lateN > 0, lateN: x.lateN, ready: x.state === 'ready', idle: x.state === 'idle',
      smoke: !look.empty && smokeOn.has(b.id), crane: !look.empty && craneOn.has(b.id), craneDelay: -Math.round(((bi * 1.7) % 6) * 10) / 10,
      name: b.name, unit: b.unit, fact, plan, pct: x.pct, status: st, badge,
      aria: kindName(b.type) + ' «' + b.name + '», ' + (look.empty ? 'пустой участок' : 'ур. ' + shownLvl) + (byLevel ? '' : ', ' + fact + ' из ' + plan + ' ' + b.unit)
        + (st ? ', ' + st.text + (st.sub ? ', ' + st.sub : '') : x.state === 'idle' ? ', никто не работает' : '')
        + (x.lateN ? ', просрочено ' + x.lateN : '') + (names.length ? '. Работают: ' + names.join(', ') : ''),
      label: lab,
    }
    buildings.push(sb)
    sprites.push({ t: 'b', key: 'b' + b.id, depth: sb.depth, b: sb })

    x.jobs.forEach((jx, i) => {
      const j = jx.job, m = person.get(j.npc)
      if (!m) return
      const spot = npcAt.get(j.id) ?? { px: b.x + 10, py: b.y + 150, Q: P(b.x + 10, b.y + 150) }
      const start = startOf(jx), nw = nowAt.get(j.npc)
      const whereNow = !nw ? '' : nw.townId === T.id ? (byB.get(nw.job.b)?.name ?? '') : nw.townName
      const atWork = m.presence === 'working'
      let tip2 = start === 0
        ? (atWork ? 'Работает сейчас' : 'Первая в очереди · ' + PRESENCE_WORD[m.presence])
        : 'Начнёт через ' + fmt(start) + (whereNow ? ', сейчас в «' + whereNow + '»' : '')
      if (j.late) tip2 += ' · просрочено'
      const fl = jx.finishText === 'сейчас' ? 'Закончит сейчас' : 'Закончит через ' + jx.finishText + ' — ' + jx.finishDay
      const tip3 = fl + (num(j.units) ? ' · +' + fmtNum(j.units) + ' ' + (b.unit || '') : '')
      const n: SceneNpc = {
        key: 'n' + j.id, userId: m.id, jobId: j.id, buildingId: b.id, depth: spot.px + spot.py,
        x: spot.Q.x, y: spot.Q.y, name: m.name, look: m.look, presence: m.presence,
        act: actOn.has(j.id), delay: (i * 0.45).toFixed(2) + 's',
        bubble: (j.late ? '! ' : '') + jx.finishText, late: !!j.late, tagW: tagWidth(m.name),
        tip1: j.title, tip2, tip2Color: j.late ? 'var(--gt-late)' : start === 0 && atWork ? 'var(--gt-ok)' : 'var(--gt-muted)', tip3,
        aria: m.name + ' (' + PRESENCE_WORD[m.presence] + '): ' + j.title + '. ' + tip2 + '. ' + tip3,
      }
      npcs.push(n)
      sprites.push({ t: 'npc', key: n.key, depth: n.depth, n })
    })
  })
  sprites.push({ t: 'hall', key: 'hall', depth: T.hall.x + T.hall.y + 132 })
  if (flagPt && flagOn) sprites.push({ t: 'flag', key: 'flag', depth: flagPt.px + flagPt.py, x: flagPt.X - 7, y: flagPt.Y - 72, color: T.color || '#FBBF24' })
  trees.forEach((t, i) => sprites.push({ t: 'tree', key: 't' + i, depth: t.px + t.py, x: t.x, y: t.y, w: t.w, h: t.h, top: t.top }))
  lamps.forEach((l, i) => sprites.push({ t: 'lamp', key: 'l' + i, depth: l.px + l.py, x: l.x, y: l.y, halo: haloAt.has(i), delay: haloAt.get(i) ?? 0 }))
  sprites.sort((a, c) => a.depth - c.depth)

  // ---- облака ----
  const clouds: SceneModel['clouds'] = [
    { key: 'c1', y: 40, x: -120, w: 260, h: 70, x2: -30, y2: -18, w2: 150, h2: 56, shadeY: 130, second: false },
    { key: 'c2', y: 360, x: -140, w: 220, h: 60, x2: -80, y2: 14, w2: 140, h2: 44, shadeY: 120, second: true },
  ].slice(0, cloudN).map(c => ({ ...c, y: c.y * s, x: c.x * s, w: c.w * s, h: c.h * s, x2: c.x2 * s, y2: c.y2 * s, w2: c.w2 * s, h2: c.h2 * s, shadeY: c.shadeY * s }))

  // ---- земля (координаты доски) ----
  const geo = groundGeometry(W, HH)

  // ---- мини-карта (пиксели сцены) ----
  const corners = [P(0, 0), P(W, 0), P(W, HH), P(0, HH)]
  let miniRoads = ''
  T.roads.forEach(rd => {
    const A = byB.get(rd[0]), B = byB.get(rd[1])
    if (!A || !B) return
    const ax = A.x + 66, ay = A.y + 66, ex = B.x + 66, ey = B.y + 66
    const p1 = P(ax, ay), p2 = P(ex, ay), p3 = P(ex, ey)
    miniRoads += 'M ' + p1.x + ' ' + p1.y + ' L ' + p2.x + ' ' + p2.y + ' L ' + p3.x + ' ' + p3.y + ' '
  })

  return {
    townId: T.id, compact, s, W: SW, H: SH,
    ground: {
      ...geo,
      districts: districts.slice(0, 4).map(d => ({ path: d.path, index: d.index })),
      roads: roads.d,
      pond,
    },
    signs, sprites, buildings, npcs, walkers,
    hall: {
      left: r1(HP.x - 66 * s), top: r1(HP.y - 106 * s), size: BS, cx: HP.x, cy: HP.y,
      head: goalHead, text: goalText, aria: 'Ратуша. ' + (goal || 'Цель месяца не задана'), plaque: hallPlaque,
    },
    clouds,
    mini: {
      ground: corners.map(p => p.x + ',' + p.y).join(' '),
      roads: miniRoads || 'M0 0',
      hall: HP,
      dots: buildings.map(b => ({ id: b.id, name: b.name, x: b.cx, y: b.cy, state: b.state, late: b.lateN })),
    },
    moving,
  }
}
