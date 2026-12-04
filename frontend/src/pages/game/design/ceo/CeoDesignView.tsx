/**
 * «Игра» → «Мой день CEO» (04.12.2026): перенос один в один макета CeoTown.dc.html на данные
 * CeoTownView. Шаблон макета переведён в JSX: sc-for → map, sc-if → && / ?:, методы renderVals →
 * чистые функции (ceoLayout, mainMoves, …). Цвета, шрифт и размеры — из макета (ceo.css).
 *
 * Личный городок основателя: дома — его важные задачи недели. Стройки = приоритеты недели (у
 * каждой незакрытой — строитель, всего строителей 3), пожары = срочное от других, которое висит на
 * нём, дома 1:1 = встречи с людьми; Ратуша — неделя и итоги, Академия — обучение, вдали — Цитадель,
 * слева — ворота в бизнесы. Сверху — строители, ресурсы клана, уровень, индексы, «Главный ход»;
 * под картой — панель «Дома недели» (все дома списком, их видно и на телефоне).
 *
 * Сцена — фиксированного размера (CEO_SCENE_W × CEO_SCENE_H), один слой; её оборачивает внешний
 * usePanZoom (lib/game/usePanZoom): двигать, приближать, «Вернуть как было», вид запоминается.
 * Компонент только рисует: нажатие на дом зовёт onPick('house', id, элемент), на человека —
 * onPick('npc', id, элемент); окно с действиями открывает страница (GamePopover).
 * Мобильная версия: одна колонка, карта сверху на всю ширину, 375 px без горизонтальной прокрутки.
 */
import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Building from '@/components/game/art/BuildingArt'
import EnergyBattery from '@/components/game/EnergyBattery'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { groundGeometry, iso } from '@/lib/game/iso'
import type { BuildingKind, CeoTownView, NpcLook } from '@/types/game'
import './ceo.css'

export type CeoPickKind = 'house' | 'npc'

export interface CeoDesignViewProps {
  data: CeoTownView
  /**
   * Нажали на объект. house: 'p:<id приоритета>' | 'f:<taskId пожара>' | 'h:<taskId встречи 1:1>' |
   * 'hall' | 'acad' | 'cit'; npc: человек у дома 1:1 — userId (если сервер прислал), иначе taskId встречи.
   */
  onPick: (kind: CeoPickKind, id: string, el: HTMLElement) => void
  /** Внешность человека 1:1 (например, из кэша «Команды»). Нет — рисуем по имени, всегда одинаково. */
  lookOf?: (userId: string | null, name: string) => NpcLook | null
  /** Какой дом сейчас открыт (подсветка кольцом на карте и в панели). */
  selectedId?: string | null
}

/** Размер сцены (доска макета 1380×830 + 8 px сверху под кран Цитадели). */
export const CEO_SCENE_W = 1380
export const CEO_SCENE_H = 838
/** Мельче этого доска не сжимается под ширину (телефон: края подтягивают пальцем). */
const MIN_FIT = 0.45
/** Итоговый масштаб меньше — подписи на карте прячем (всё есть в панели под картой). */
const FAR = 0.62

// ─── иконки макета (viewBox 24×24, обводка) ───────────────────────────────
const ICON = {
  house: 'M3 10.5 12 3l9 7.5 M5 9.5V21h14V9.5 M10 21v-6h4v6',
  castle: 'M3 21h18 M5 21V9l3 2V7l4-3 4 3v4l3-2v12 M10 21v-4h4v4',
  hammer: 'M4 20 13 11 M10.5 8.5l5 5 M12.5 6.5l3-3 5 5-3 3z',
  coin: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M14.5 9h-3.5a1.75 1.75 0 0 0 0 3.5h2a1.75 1.75 0 0 1 0 3.5H9.5 M12 7.5v1.5 M12 16v1.5',
  brick: 'M3 6h18v12H3z M3 12h18 M9 6v6 M15 12v6',
  gem: 'M6 3h12l3 6-9 12L3 9z M3 9h18 M12 21 9 9l3-6 3 6z',
  fire: 'M12 22c4.4 0 7-2.9 7-6.8 0-3.6-2.6-6.2-4.3-8.2-.4 2-1.5 3.3-2.7 3.9C12.2 7.5 10.6 4.4 8.3 2.5 8 6.2 5 8.8 5 13.6 5 18.3 7.6 22 12 22z',
  cal: 'M8 2v4 M16 2v4 M3 6h18v16H3z M3 10h18 M8.5 15.5l2.5 2.5 4.5-4.5',
  scroll: 'M8 4h11a2 2 0 0 1 2 2v1h-4 M8 4a2 2 0 0 0-2 2v12a2 2 0 0 1-2 2h11a2 2 0 0 0 2-2V7 M9 10h6 M9 14h6',
  check: 'M5 12l5 5 9-10',
  dot: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  up: 'M12 19V5 M5 12l7-7 7 7',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 21V5 M8 7h7',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 11.5v1',
  flag: 'M5 21V4 M5 4h12l-2 4 2 4H5',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  chevDown: 'M6 9l6 6 6-6',
  chevUp: 'M6 15l6-6 6 6',
  close: 'M18 6 6 18 M6 6l12 12',
}

function Ico({ d, size = 14, w = 2.2, fill, style, className }: { d: string; size?: number; w?: number; fill?: boolean; style?: CSSProperties; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className}
      style={{ flex: 'none', fill: fill ? 'currentColor' : 'none', stroke: fill ? 'none' : 'currentColor', strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round', ...style }}>
      <path d={d} />
    </svg>
  )
}

// ─── слова и числа ────────────────────────────────────────────────────────
const r1 = (v: number) => Math.round(v * 10) / 10
const plural = (n: number, a: string, b: string, c: string) => {
  const m = Math.abs(n) % 10, h = Math.abs(n) % 100
  return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c
}
const money = (v: number) => String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' с.'
/** Творительный падеж имени: «с Мадиной», «с Тимуром» (у тёзок буква фамилии остаётся как есть). */
function ins(name: string): string {
  const [first, ...rest] = String(name || '').split(' ')
  const l = first.slice(-1)
  const f = l === 'а' ? first.slice(0, -1) + 'ой' : l === 'я' ? first.slice(0, -1) + 'ей' : first ? first + 'ом' : first
  return [f, ...rest].join(' ')
}
const TZ = 5 * 3600 * 1000
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
/** «сегодня 16:00» / «пт 16:00» — по Душанбе. */
function shortWhen(at: string | null | undefined): string {
  if (!at) return ''
  const t = Date.parse(at)
  if (Number.isNaN(t)) return at
  const d = new Date(t + TZ), n = new Date(Date.now() + TZ)
  const hm = d.toISOString().slice(11, 16)
  return d.toISOString().slice(0, 10) === n.toISOString().slice(0, 10) ? `сегодня ${hm}` : `${WD[d.getUTCDay()]} ${hm}`
}

type Zone = 'good' | 'warn' | 'bad' | 'none'
const zoneOf = (color: string | null | undefined, value: number | null): Zone => {
  if (color === 'good' || color === 'warn' || color === 'bad' || color === 'none') return value == null ? 'none' : color
  return value == null ? 'none' : value >= 70 ? 'good' : value >= 50 ? 'warn' : 'bad'
}
const ZONE: Record<Zone, { word: string; color: string }> = {
  good: { word: 'норма', color: 'var(--gceo-ok)' },
  warn: { word: 'внимание', color: 'var(--gceo-warn)' },
  bad: { word: 'отстаю', color: 'var(--gceo-late)' },
  none: { word: 'нет данных', color: 'var(--gceo-muted)' },
}

/** Внешность по имени — если страница не дала свою: один и тот же человек всегда одинаковый. */
const SKINS = ['#E0AC83', '#F1C9A5', '#C98E66', '#F5D3B8']
const HAIRS = ['#1B1B1F', '#2F3A4A', '#4A2F23', '#6B4A2E', '#2B1E16']
const STYLES: NpcLook['hairStyle'][] = ['short', 'long', 'bun', 'cap', 'curly']
const SHIRTS = ['#2DD4BF', '#FB7185', '#A78BFA', '#60A5FA', '#FBBF24', '#4ADE80', '#94A3B8']
function lookByName(name: string): NpcLook {
  let h = 7
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return { skin: SKINS[h % 4], hair: HAIRS[(h >>> 3) % 5], hairStyle: STYLES[(h >>> 6) % 5], shirt: SHIRTS[(h >>> 9) % 7], acc: 'none' }
}

// ═══ СЦЕНА: неизменная геометрия (как geo / cit в renderVals макета) ══════════
type XY = [number, number]
const I = iso
const W_GROUND = 1264
const gateY = (i: number) => 470 - i * 80
const MAX_GATES = 6
const line = (list: XY[]) => 'M ' + list.map(([x, y]) => { const q = I(x, y); return q.X + ' ' + q.Y }).join(' L ') + ' '
const poly4 = (x0: number, x1: number, y0: number, y1: number) => {
  const q = [I(x0, y0), I(x1, y0), I(x1, y1), I(x0, y1)]
  return 'M ' + q.map(p => p.X + ' ' + p.Y).join(' L ') + ' Z '
}
const circ = (cx: number, cy: number, r: number) => `M${r1(cx - r)} ${r1(cy)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z `
const GROUND = groundGeometry()
const BASE_ROADS: XY[][] = [
  [[500, 330], [186, 330], [186, 186]], [[500, 330], [536, 330], [536, 156]], [[500, 330], [886, 330], [886, 186]],
  [[886, 330], [1086, 330], [1086, 496]], [[186, 330], [40, 330]], [[40, 40], [40, Math.max(470, gateY(0))]], [[40, 186], [186, 186]],
  [[186, 330], [186, 640]], [[500, 330], [500, 520], [820, 520]],
]
/** Дороги: общие + отвод к каждым воротам бизнеса. */
function roadsFor(nGates: number): string {
  const all = BASE_ROADS.slice()
  for (let i = 0; i < nGates; i++) all.push([[0, gateY(i)], [40, gateY(i)]])
  return all.map(line).join('')
}
// сад «100 клиентов» и фонтан «Первый год» (экранные координаты макета)
const DECOR = (() => {
  const GX = 1040, GY = 600, FX = 820, FY = 600
  let bush = '', bushTop = '', flA = '', flB = ''
  ;[[-22, -2, 9], [-2, -12, 8], [20, -1, 9], [0, 10, 8], [-30, 6, 6], [32, 7, 6]].forEach(([x, y, r]) => {
    bush += circ(GX + x, GY + y, r); bushTop += circ(GX + x - 2, GY + y - 3, r * 0.55)
  })
  ;[[-12, 4], [10, 6], [-6, -4], [14, -8], [-20, -8], [26, -3]].forEach(([x, y], k) => { const d = circ(GX + x, GY + y, 2.2); if (k % 2) flA += d; else flB += d })
  let fence = `M${GX - 50} ${GY + 2} L${GX} ${GY + 27} L${GX + 50} ${GY + 2}`
  for (let i = 0; i <= 10; i++) { const x = GX - 50 + i * 10, y = GY + 2 + (i <= 5 ? i * 5 : (10 - i) * 5); fence += ` M${x} ${y} V${y - 6}` }
  return {
    plaza: poly4(420, 590, 250, 420) + poly4(905, 1015, 440, 555),
    path: line([[186, 640], [612, 640]]),
    bed: `M${GX - 48} ${GY} L${GX} ${GY - 24} L${GX + 48} ${GY} L${GX} ${GY + 24} Z`,
    bedEdge: `M${GX - 48} ${GY} L${GX} ${GY + 24} L${GX + 48} ${GY} L${GX + 48} ${GY + 5} L${GX} ${GY + 29} L${GX - 48} ${GY + 5} Z`,
    bush, bushTop, flA, flB, fence,
    fx: FX, fy: FY,
    jets: `M${FX} ${FY - 24} Q${FX - 10} ${FY - 42} ${FX - 19} ${FY - 4} M${FX} ${FY - 24} Q${FX + 10} ${FY - 42} ${FX + 19} ${FY - 4} M${FX} ${FY - 24} V${FY - 36}`,
    bridge: 'M508 117 L520 117 L522 140 L506 140 Z M509 123 H519 M509 129 H520 M508 135 H521',
  }
})()
// Цитадель вдали (сама — в главном городе): остров, фундамент, леса, кран, «чертёж» будущих стен
const CVX = 514, CVY = 74
const CIT = (() => {
  const SC = 0.6
  type P3 = [number, number, number]
  const Ic = (p: number, q: number, z: number): XY => [CVX + (p - q) * 0.64 * SC, CVY + (p + q) * 0.32 * SC - z * SC]
  const ptc = (a: XY) => r1(a[0]) + ' ' + r1(a[1])
  const pc = (arr: P3[]) => 'M' + arr.map(a => ptc(Ic(a[0], a[1], a[2]))).join(' L') + ' Z '
  const boxc = (p0: number, p1: number, q0: number, q1: number, z0: number, z1: number) => ({
    L: pc([[p0, q1, z0], [p1, q1, z0], [p1, q1, z1], [p0, q1, z1]]),
    R: pc([[p1, q0, z0], [p1, q1, z0], [p1, q1, z1], [p1, q0, z1]]),
    T: pc([[p0, q0, z1], [p1, q0, z1], [p1, q1, z1], [p0, q1, z1]]),
  })
  const HB = 14, HF = 32, TW = 62
  const isl = boxc(-100, 100, -100, 100, -14, 0), fnd = boxc(-66, 66, -66, 66, 0, 6)
  const tower = (pp: number, qq: number, z0: number, z1: number) => boxc(pp - 9, pp + 9, qq - 9, qq + 9, z0, z1)
  const roof = (pp: number, qq: number, z0: number, h: number) => { const ap: P3 = [pp, qq, z0 + h]; return pc([[pp - 9, qq + 9, z0], [pp + 9, qq + 9, z0], ap]) + pc([[pp + 9, qq - 9, z0], [pp + 9, qq + 9, z0], ap]) }
  const tB = tower(-58, -58, 6, 6 + HB + 4), tLft = tower(-58, 58, 6, 6 + HB + 4), tRgt = tower(58, -58, 6, 6 + HB + 4), tF = tower(58, 58, 6, 6 + HB + 4)
  const wb1 = boxc(-58, 58, -60, -52, 6, 6 + HB), wb2 = boxc(-60, -52, -58, 58, 6, 6 + HB)
  const wf1 = boxc(-58, 58, 52, 60, 6, 6 + HB), wf2 = boxc(52, 60, -58, 58, 6, 6 + HB)
  const keep = boxc(-22, 22, -22, 22, 6, 76), kApex: P3 = [0, 0, 100]
  let ghost = keep.L + keep.R + keep.T + pc([[-22, 22, 76], [22, 22, 76], kApex]) + pc([[22, -22, 76], [22, 22, 76], kApex]) +
    pc([[0, 0, 100], [0, 0, 118]]) + pc([[0, 0, 118], [16, -4, 114], [0, 0, 110]]) +
    boxc(-58, 58, 52, 60, 6 + HB, 6 + HF).L + boxc(52, 60, -58, 58, 6 + HB, 6 + HF).R
  ;([[-58, -58], [-58, 58], [58, -58], [58, 58]] as XY[]).forEach(c => {
    const tg = tower(c[0], c[1], 6 + HB + 4, TW)
    ghost += tg.L + tg.R + tg.T + roof(c[0], c[1], TW, 14)
  })
  let poles = '', planks = ''
  ;[-50, -25, 0, 25, 50].forEach(u => {
    poles += 'M' + ptc(Ic(u, 64, 6)) + ' L' + ptc(Ic(u, 64, 6 + HF + 2)) + ' M' + ptc(Ic(64, u, 6)) + ' L' + ptc(Ic(64, u, 6 + HF + 2)) + ' '
  })
  ;[16, 26, 36].forEach(z => { planks += 'M' + ptc(Ic(-54, 64, z)) + ' L' + ptc(Ic(64, 64, z)) + ' L' + ptc(Ic(64, -54, z)) + ' ' })
  const mastB = Ic(34, -74, 0), mastT = Ic(34, -74, 112), mt: XY = [r1(mastT[0]), r1(mastT[1])]
  return {
    islL: isl.L, islR: isl.R, islT: isl.T,
    sel: pc([[-104, -104, 0], [104, -104, 0], [104, 104, 0], [-104, 104, 0]]),
    fL: fnd.L, fR: fnd.R, fT: fnd.T,
    fGold: 'M' + ptc(Ic(-66, 66, 6)) + ' L' + ptc(Ic(66, 66, 6)) + ' L' + ptc(Ic(66, -66, 6)),
    bL: tB.L + wb1.L + tLft.L, bR: tB.R + wb2.R + tRgt.R, bT: tB.T + wb1.T + wb2.T + tLft.T + tRgt.T,
    ghost, sL: wf1.L + tF.L, sR: wf2.R + tF.R, sT: wf1.T + wf2.T + tF.T,
    gate: pc([[-9, 60, 6], [9, 60, 6], [9, 60, 15], [0, 60, 19], [-9, 60, 15]]),
    gateLight: pc([[-5, 60, 7], [5, 60, 7], [5, 60, 12], [-5, 60, 12]]),
    poles, planks,
    mast: 'M' + ptc(mastB) + ' L' + ptc(mastT) + ' M' + r1(mastB[0] + 3) + ' ' + r1(mastB[1]) + ' L' + r1(mastT[0] + 3) + ' ' + r1(mastT[1] + 2),
    jib: `M${r1(mt[0] - 46)} ${mt[1]} L${r1(mt[0] + 14)} ${mt[1]} M${r1(mt[0] - 34)} ${mt[1]} L${r1(mt[0] - 34)} ${r1(mt[1] + 22)}`,
    load: `M${r1(mt[0] - 40)} ${r1(mt[1] + 22)} h12 v3 h-12 Z M${r1(mt[0] + 8)} ${r1(mt[1] - 1)} h7 v5 h-7 Z`,
  }
})()

// места на земле (координаты земли 1264×740, как в макете)
/** Стройки = приоритеты недели: три строителя на дальнем ряду (центры участков). */
const P_SLOTS: XY[] = [[186, 186], [536, 156], [886, 186]]
const P_KINDS: BuildingKind[] = ['office', 'studio', 'bank']
const P_COLORS = ['#60A5FA', '#2DD4BF', '#4ADE80']
/** Вывеска стройки относительно её центра на экране: dx, dy, ширина (как LBL в макете). */
const P_LBL: [number, number, number][] = [[48, -45, 150], [91, -69, 176], [-32, 27, 176]]
/** Где стоит строитель у стройки (как WA в макете). */
const P_BUILDER: XY[] = [[130, 270], [620, 130], [830, 270]]
/** Пожары — в стороне от дорог и домов; вывески — как FL в макете. */
const F_SLOTS: XY[] = [[300, 430], [650, 470], [1130, 90]]
const F_LBL: [number, number, number][] = [[-205, -66, 176], [-73, 8, 216], [-80, 14, 160]]
/** Дома 1:1 — улица снизу (housePlane в макете). */
const H_SLOTS: XY[] = [[112, 681], [269, 681], [425, 681], [612, 681], [769, 681], [926, 681]]
const H_KINDS: BuildingKind[] = ['post', 'office', 'post', 'office']
const TREES: [number, number, number][] = [[345, 295, 36], [560, 470, 32], [760, 470, 36], [800, 520, 30], [740, 690, 34], [1130, 500, 36], [1200, 530, 30], [1240, 545, 36], [1160, 572, 32]]
const LAMPS: [number, number, boolean][] = [[620, 290, true], [480, 335, false], [700, 445, true]]
const depthOf = (Y: number) => (Y - 130) / 0.32

type Ent =
  | { t: 'tree'; key: string; d: number; x: number; y: number; s: number; h: number }
  | { t: 'lamp'; key: string; d: number; x: number; y: number; halo: boolean; delay: string }
  | { t: 'gate'; key: string; d: number; x: number; y: number; id: string; name: string; color: string; level: number; late: number }
  | { t: 'p'; key: string; d: number; x: number; y: number; i: number; title: string; done: boolean }
  | { t: 'w'; key: string; d: number; x: number; y: number; pkey: string; title: string }
  | { t: 'f'; key: string; d: number; x: number; y: number; title: string; big: boolean }
  | { t: 'h'; key: string; d: number; x: number; y: number; i: number; name: string; npcId: string; look: NpcLook; held: boolean; when: string }
  | { t: 'hall'; key: string; d: number; x: number; y: number }
  | { t: 'acad'; key: string; d: number; x: number; y: number }

type Lbl =
  | { t: 'p'; key: string; x: number; y: number; w: number; title: string; done: boolean; sub: string }
  | { t: 'f'; key: string; x: number; y: number; w: number; title: string; head: string; sub: string }
  | { t: 'h'; key: string; x: number; y: number; w: number; name: string; held: boolean; when: string }
  | { t: 'hall'; key: string; x: number; y: number; w: number; title: string }
  | { t: 'acad'; key: string; x: number; y: number; w: number; pct: number; sub: string }

export interface CeoLayout {
  ents: Ent[]
  labels: Lbl[]
  gateTags: { key: string; x: number; y: number; color: string; level: number; late: number }[]
  /** Центр объекта на сцене (для centerOn и мини-подсветки), ключ — как id в onPick('house'). */
  centers: Record<string, { x: number; y: number }>
  nGates: number
  learning: { pct: number; text: string } | null
}

const PRIO_BIG = new Set(['critical', 'urgent'])

/** Всё, что стоит на карте, по глубине (x + y) — как ents/labels в renderVals макета. */
export function ceoLayout(data: CeoTownView, lookOf?: CeoDesignViewProps['lookOf']): CeoLayout {
  const ents: Ent[] = []
  const labels: Lbl[] = []
  const centers: CeoLayout['centers'] = {}
  const OY = 8 // доска стоит в сцене на 8 px ниже (место под кран Цитадели)

  // стройки = приоритеты недели
  data.priorities.slice(0, P_SLOTS.length).forEach((p, i) => {
    const [cx, cy] = P_SLOTS[i], Q = I(cx, cy), key = `p:${p.id}`
    ents.push({ t: 'p', key, d: cx + cy, x: Q.X - 66, y: Q.Y - 106, i, title: p.title, done: p.done })
    const [dx, dy, w] = P_LBL[i]
    labels.push({ t: 'p', key, x: Q.X + dx, y: Q.Y + dy, w, title: p.title, done: p.done, sub: p.done ? 'построено' : p.keyResultTitle ? `Компас: ${p.keyResultTitle}` : 'стройка идёт' })
    centers[key] = { x: Q.X, y: Q.Y - 40 + OY }
    if (!p.done) {
      const [ax, ay] = P_BUILDER[i], W2 = I(ax, ay)
      ents.push({ t: 'w', key: `w:${p.id}`, d: ax + ay, x: W2.X - 20, y: W2.Y - 70, pkey: key, title: p.title })
    }
  })

  // пожары = срочное от других, висит на основателе
  data.fires.slice(0, F_SLOTS.length).forEach((f, i) => {
    const [fx, fy] = F_SLOTS[i], Q = I(fx, fy), key = `f:${f.taskId}`
    const big = PRIO_BIG.has(String(f.priority))
    ents.push({ t: 'f', key, d: fx + fy, x: Q.X - 60, y: Q.Y - 86, title: f.title, big })
    const [dx, dy, w] = F_LBL[i]
    labels.push({ t: 'f', key, x: Q.X + dx, y: Q.Y + dy, w, title: f.title, head: `Пожар · ${big ? 'критично' : 'срочно'}`, sub: `${f.fromName ? `от ${f.fromName} · ` : ''}висит на вас` })
    centers[key] = { x: Q.X, y: Q.Y - 30 + OY }
  })

  // дома 1:1 — визиты к людям
  data.oneOnOnes.slice(0, H_SLOTS.length).forEach((o, i) => {
    const [hx, hy] = H_SLOTS[i], Q = I(hx, hy), key = `h:${o.taskId}`
    const look = lookOf?.(o.userId, o.name) ?? lookByName(o.name || o.taskId)
    const when = shortWhen(o.at)
    ents.push({ t: 'h', key, d: hx + hy, x: Q.X - 50, y: Q.Y - 64, i, name: o.name, npcId: o.userId ?? o.taskId, look, held: o.held, when })
    labels.push({ t: 'h', key, x: Q.X - 72, y: Q.Y + 14, w: 156, name: o.name, held: o.held, when })
    centers[key] = { x: Q.X, y: Q.Y - 20 + OY }
  })

  // Ратуша — неделя и итоги
  const HP = I(500, 330)
  ents.push({ t: 'hall', key: 'hall', d: 830, x: HP.X - 84, y: HP.Y - 134 })
  labels.push({ t: 'hall', key: 'hall', x: 425, y: 380, w: 160, title: `Неделя ${data.week.label}` })
  centers.hall = { x: HP.X, y: HP.Y - 50 + OY }

  // Академия — обучение (часть индекса развития «Часы обучения»)
  const lp = data.growth.parts.find(p => p.key === 'learningHours') ?? null
  const learning = lp ? { pct: lp.max ? Math.max(0, Math.min(100, Math.round(lp.got / lp.max * 100))) : 0, text: lp.text } : null
  const AP = I(1086, 496)
  ents.push({ t: 'acad', key: 'acad', d: 1020 + 430 + 132, x: AP.X - 66, y: AP.Y - 106 })
  labels.push({ t: 'acad', key: 'acad', x: AP.X - 70, y: AP.Y + 20, w: 140, pct: learning?.pct ?? 0, sub: learning ? `обучение ${learning.text}` : 'обучение — в итогах недели' })
  centers.acad = { x: AP.X, y: AP.Y - 40 + OY }
  centers.cit = { x: CVX, y: CVY + OY }

  // ворота в бизнесы
  const gateTags: CeoLayout['gateTags'] = []
  const nGates = Math.min(MAX_GATES, data.towns.length)
  data.towns.slice(0, nGates).forEach((t, i) => {
    const G = I(0, gateY(i))
    ents.push({ t: 'gate', key: `g:${t.id}`, d: gateY(i), x: G.X - 22, y: G.Y - 50, id: t.id, name: t.name, color: t.color, level: t.level, late: t.late })
    gateTags.push({ key: `gt:${t.id}`, x: G.X - 24, y: G.Y - 72, color: t.color, level: t.level, late: t.late })
  })

  // деревья и фонари (точки на экране); третий пожар справа — деревья там не сажаем
  const hideRight = data.fires.length >= 3
  TREES.forEach(([x, y, s], k) => {
    if (hideRight && x > 1100) return
    const h = Math.round(s * 1.35)
    ents.push({ t: 'tree', key: `t${k}`, d: depthOf(y), x: x - s / 2, y: y - h, s, h })
  })
  LAMPS.forEach(([x, y, halo], k) => ents.push({ t: 'lamp', key: `l${k}`, d: depthOf(y), x, y, halo, delay: `${-k * 1.1}s` }))

  ents.sort((a, b) => a.d - b.d)
  return { ents, labels, gateTags, centers, nGates, learning }
}

// ═══ СЦЕНА (фиксированный размер, один слой) ═════════════════════════════════
export interface CeoSceneProps {
  data: CeoTownView
  onPick: CeoDesignViewProps['onPick']
  lookOf?: CeoDesignViewProps['lookOf']
  selectedId?: string | null
  /** Готовая раскладка (если страница уже посчитала ceoLayout). */
  layout?: CeoLayout
}

const FIRE_OUT = 'M24 4 C28 14 40 22 38 38 C37 50 30 57 24 58 C18 57 10 51 10 39 C10 30 15 26 17 18 C19 24 21 27 23 28 C22 20 21 12 24 4 Z'
const FIRE_MID = 'M24 22 C27 31 34 35 33 44 C32 51 28 55 24 55 C20 55 15 51 15 45 C15 39 19 36 20 31 C21 35 22 37 23 38 C23 33 22 28 24 22 Z'
const FIRE_CORE = 'M24 36 C26 41 29 44 29 48 C29 52 27 54 24 54 C21 54 19 52 19 49 C19 45 22 43 24 36 Z'

export const CeoScene = memo(function CeoScene({ data, onPick, lookOf, selectedId, layout }: CeoSceneProps) {
  const own = useMemo(() => layout ?? ceoLayout(data, lookOf), [layout, data, lookOf])
  const L = own
  const root = useRef<HTMLDivElement>(null)
  const uid = useId().replace(/:/g, '')
  const gGround = `gceo-gnd-${uid}`, gCit = `gceo-cg-${uid}`
  const roads = useMemo(() => roadsFor(L.nGates), [L.nGates])
  const sel = selectedId ?? null
  const me = data.me
  const cit = data.clan.citadel

  /** Окно — над самим объектом (обёртка с data-gceo-pick), а не над вывеской. */
  const anchor = (key: string, fallback: HTMLElement): HTMLElement => {
    const list = root.current?.querySelectorAll<HTMLElement>('[data-gceo-pick]')
    if (list) for (const el of Array.from(list)) if (el.getAttribute('data-gceo-pick') === key) return el
    return fallback
  }
  const house = (key: string) => (e: ReactMouseEvent<HTMLElement>) => onPick('house', key, anchor(key, e.currentTarget))
  const ring = (key: string, style: CSSProperties) => (sel === key ? <span aria-hidden="true" className="gceo-selring" style={style} /> : null)

  return (
    <div ref={root} className="gceo-scene" style={{ width: CEO_SCENE_W, height: CEO_SCENE_H }}>
      <div className="gceo-scene-in" style={{ width: CEO_SCENE_W, height: 830 }}>
        <svg aria-hidden="true" width="1380" height="830" viewBox="0 0 1380 830" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
          <defs>
            <radialGradient id={gGround} cx="50%" cy="46%" r="62%"><stop offset="0%" stopColor="#1C2533" /><stop offset="100%" stopColor="#18202B" /></radialGradient>
            <radialGradient id={gCit}><stop offset="0%" stopColor="#FBBF24" stopOpacity="0.3" /><stop offset="100%" stopColor="#FBBF24" stopOpacity="0" /></radialGradient>
          </defs>
          <polygon points={GROUND.slabL} style={{ fill: 'var(--gceo-slab-l)' }} />
          <polygon points={GROUND.slabR} style={{ fill: 'var(--gceo-slab-r)' }} />
          <polygon points={GROUND.ground} fill={`url(#${gGround})`} style={{ stroke: 'var(--gceo-dz-line)', strokeWidth: 1 }} />
          <path d={GROUND.grid} style={{ fill: 'none', stroke: 'var(--gceo-tile)', strokeWidth: 1 }} />
          <path d={DECOR.plaza} style={{ fill: 'var(--gceo-plaza)', stroke: 'var(--gceo-plaza-line)', strokeWidth: 1.2 }} />
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gceo-curb)', strokeWidth: 26, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gceo-road)', strokeWidth: 18, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gceo-road-line)', strokeWidth: 1.6, strokeDasharray: '8 10', strokeLinecap: 'round' }} />
          <path d={DECOR.path} style={{ fill: 'none', stroke: 'var(--gceo-road)', strokeWidth: 9, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.85 }} />
          <path d={DECOR.bedEdge} style={{ fill: 'var(--gceo-slab-l)' }} />
          <path d={DECOR.bed} style={{ fill: 'var(--gceo-bed)' }} />
          <path d={DECOR.bush} style={{ fill: 'var(--gceo-bush)' }} />
          <path d={DECOR.bushTop} style={{ fill: 'var(--gceo-bush-top)' }} />
          <path d={DECOR.flA} style={{ fill: 'var(--gceo-flower-a)' }} />
          <path d={DECOR.flB} style={{ fill: 'var(--gceo-flower-b)' }} />
          <path d={DECOR.fence} style={{ fill: 'none', stroke: 'var(--gceo-wood)', strokeWidth: 1.6, strokeLinecap: 'round' }} />
          <ellipse cx={DECOR.fx} cy={DECOR.fy + 4} rx="36" ry="18" style={{ fill: 'var(--gceo-stone)' }} />
          <ellipse cx={DECOR.fx} cy={DECOR.fy} rx="36" ry="18" style={{ fill: 'var(--gceo-stone-top)' }} />
          <ellipse cx={DECOR.fx} cy={DECOR.fy} rx="29" ry="13.5" style={{ fill: 'var(--gceo-water-on)', opacity: 0.85 }} />
          <rect x={DECOR.fx - 3} y={DECOR.fy - 22} width="6" height="20" rx="2" style={{ fill: 'var(--gceo-stone-top)' }} />
          <ellipse cx={DECOR.fx} cy={DECOR.fy - 22} rx="11" ry="5" style={{ fill: 'var(--gceo-stone-top)' }} />
          <g className="gceo-water"><path d={DECOR.jets} style={{ fill: 'none', stroke: 'var(--gceo-water-on)', strokeWidth: 2, strokeLinecap: 'round', opacity: 0.9 }} /></g>
          <path d={DECOR.bridge} style={{ fill: 'var(--gceo-bridge-deck)', stroke: 'var(--gceo-bridge)', strokeWidth: 1.4 }} />
          {/* Цитадель вдали */}
          <ellipse cx={CVX} cy={CVY - 10} rx="120" ry="70" fill={`url(#${gCit})`} />
          <path d={CIT.islR} style={{ fill: 'var(--gceo-slab-r)' }} />
          <path d={CIT.islL} style={{ fill: 'var(--gceo-slab-l)' }} />
          <path d={CIT.islT} fill={`url(#${gGround})`} style={{ stroke: 'var(--gceo-dz-line)', strokeWidth: 1 }} />
          {sel === 'cit' && <path d={CIT.sel} style={{ fill: 'var(--gceo-sel-fill)', stroke: 'var(--gceo-ring)', strokeWidth: 2.5 }} />}
          <path d={CIT.fL} style={{ fill: 'var(--gceo-cit-l)' }} />
          <path d={CIT.fR} style={{ fill: 'var(--gceo-cit-r)' }} />
          <path d={CIT.fT} style={{ fill: 'var(--gceo-cit-t)' }} />
          <path d={CIT.fGold} style={{ fill: 'none', stroke: 'var(--gceo-gold)', strokeWidth: 1.4, strokeLinejoin: 'round' }} />
          <path d={CIT.bL} style={{ fill: 'var(--gceo-cit-l)' }} />
          <path d={CIT.bR} style={{ fill: 'var(--gceo-cit-r)' }} />
          <path d={CIT.bT} style={{ fill: 'var(--gceo-cit-t)' }} />
          <path d={CIT.ghost} style={{ fill: 'var(--gceo-blueprint-fill)', stroke: 'var(--gceo-blueprint)', strokeWidth: 1.1, strokeDasharray: '3 2.5', strokeLinejoin: 'round' }} />
          <path d={CIT.sL} style={{ fill: 'var(--gceo-cit-l)' }} />
          <path d={CIT.sR} style={{ fill: 'var(--gceo-cit-r)' }} />
          <path d={CIT.sT} style={{ fill: 'var(--gceo-cit-t)' }} />
          <path d={CIT.gate} fill="#2A2118" />
          <path d={CIT.gateLight} fill="#FCD34D" opacity="0.8" />
          <path d={CIT.poles} style={{ fill: 'none', stroke: 'var(--gceo-wood-d)', strokeWidth: 1.2, strokeLinecap: 'round' }} />
          <path d={CIT.planks} style={{ fill: 'none', stroke: 'var(--gceo-wood)', strokeWidth: 2, strokeLinecap: 'round' }} />
          <path d={CIT.mast} style={{ fill: 'none', stroke: 'var(--gceo-crane)', strokeWidth: 1.3, strokeLinecap: 'round' }} />
          <g className="gceo-citcrane">
            <path d={CIT.jib} style={{ fill: 'none', stroke: 'var(--gceo-crane)', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            <path d={CIT.load} style={{ fill: 'var(--gceo-wood)' }} />
          </g>
        </svg>

        <div className="gceo-cloud" aria-hidden="true" style={{ position: 'absolute', left: 0, top: 210, width: 1380, height: 90, pointerEvents: 'none' }}>
          <svg width="260" height="90" viewBox="0 0 260 90" style={{ display: 'block' }}>
            <path d="M30 62 C10 62 6 40 28 36 C30 18 58 12 72 26 C84 8 120 8 130 28 C146 16 178 20 178 40 C204 36 220 52 206 64 Z" style={{ fill: 'var(--gceo-cloud)' }} />
          </svg>
        </div>

        {L.ents.map(e => {
          switch (e.t) {
            case 'tree':
              return (
                <div key={e.key} aria-hidden="true" className="gceo-ent gceo-tree" style={{ left: e.x, top: e.y, width: e.s, height: e.h }}>
                  <i /><i /><i style={{ width: e.s, height: e.s }} /><i style={{ height: Math.round(e.s * 0.56) }} />
                </div>
              )
            case 'lamp':
              return (
                <div key={e.key} aria-hidden="true" className="gceo-ent" style={{ left: e.x, top: e.y, width: 0, height: 0 }}>
                  <span className={`gceo-abs${e.halo ? ' gceo-lamp' : ''}`} style={{ left: -46, top: -72, width: 92, height: 92, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gceo-lamp), transparent)', animationDelay: e.delay }} />
                  <span className="gceo-abs" style={{ left: -9, top: -4, width: 18, height: 8, borderRadius: '50%', background: 'var(--gceo-tree-shadow)' }} />
                  <span className="gceo-abs" style={{ left: -1.5, top: -24, width: 3, height: 24, borderRadius: 2, background: 'var(--gceo-lamp-post)' }} />
                  <span className="gceo-abs" style={{ left: -5, top: -30, width: 10, height: 10, borderRadius: '50%', background: 'var(--gceo-lamp-head)', boxShadow: '0 0 10px var(--gceo-lamp-head)' }} />
                </div>
              )
            case 'gate':
              return (
                <Link key={e.key} to={`/game/town/${encodeURIComponent(e.id)}`} draggable={false} className="gceo-ent" style={{ left: e.x, top: e.y, width: 44, height: 56, pointerEvents: 'auto' }}
                  aria-label={`Войти в «${e.name}»: уровень ${e.level}${e.late ? `, просрочено ${e.late}` : ''}`} title={e.name}>
                  <svg aria-hidden="true" width="44" height="56" viewBox="0 0 44 56" style={{ display: 'block', overflow: 'visible' }}>
                    <ellipse cx="22" cy="50" rx="20" ry="5" style={{ fill: 'var(--gceo-tree-shadow)' }} />
                    <path d="M5 19 L11 22 L11 50 L5 47 Z M27 19 L33 22 L33 50 L27 47 Z" style={{ fill: 'var(--gceo-cit-l)' }} />
                    <path d="M11 22 L15 20 L15 48 L11 50 Z M33 22 L37 20 L37 48 L33 50 Z" style={{ fill: 'var(--gceo-cit-r)' }} />
                    <path d="M5 19 L9 17 L15 20 L11 22 Z M27 19 L31 17 L37 20 L33 22 Z" style={{ fill: 'var(--gceo-cit-t)' }} />
                    <path d="M8 18 Q21 3 35 18 L35 22 Q21 9 9 22 Z" fill={e.color} />
                    <path d="M18 13 L25 13 L25 24 L21.5 21.5 L18 24 Z" fill={e.color} opacity="0.85" />
                    <circle cx="21.5" cy="8" r="2.2" style={{ fill: 'var(--gceo-lamp-head)' }} />
                  </svg>
                </Link>
              )
            case 'p':
              return (
                <div key={e.key} data-gceo-pick={e.key} className="gceo-ent" style={{ left: e.x, top: e.y, width: 132, height: 132 }}>
                  {ring(e.key, { left: -8, top: 69, width: 148, height: 74 })}
                  <Building kind={P_KINDS[e.i]} color={P_COLORS[e.i]} level={e.done ? 4 : 2} lit late={false} ready={false} night size={132}
                    warm goldGlow={e.done} scaffold={!e.done} craneDelay={`${-e.i * 2.1}s`}
                    label={`Приоритет «${e.title}»: ${e.done ? 'построено' : 'строится'}`} />
                  <button type="button" tabIndex={-1} aria-hidden="true" className="gceo-hit" style={{ left: 16, top: 4, width: 100, height: 124, borderRadius: 18 }} onClick={house(e.key)} />
                </div>
              )
            case 'w':
              return (
                <button key={e.key} type="button" className="gceo-hit" style={{ left: e.x, top: e.y, width: 40, height: 74 }}
                  aria-label={`Строитель — вы: «${e.title}»`} title={`Строитель: «${e.title}»`} onClick={house(e.pkey)}>
                  <span className="gceo-abs" aria-hidden="true" style={{ left: 5, bottom: 0, width: 30, height: 12, borderRadius: '50%', background: 'var(--gceo-tree-shadow)' }} />
                  <span className="gceo-abs" style={{ left: -2, bottom: 3 }}><Npc look={me.look} size={44} bob delay={`${(e.d % 7) * 0.3}s`} label="Вы — строитель" /></span>
                  <span className="gceo-bub" style={{ left: '50%', top: 0, background: 'var(--gceo-gold)', color: 'var(--gceo-gold-ink)' }}>
                    <Ico d={ICON.hammer} size={12} w={2.4} />строит
                  </span>
                </button>
              )
            case 'f': {
              const fw = e.big ? 54 : 44, fh = e.big ? 68 : 56
              return (
                <div key={e.key} data-gceo-pick={e.key} className="gceo-ent" style={{ left: e.x, top: e.y, width: 120, height: 100 }}>
                  {ring(e.key, { left: 14, top: 62, width: 92, height: 40 })}
                  <span aria-hidden="true" className="gceo-glow" style={{ left: 0, top: 52, width: 120, height: 48, background: 'radial-gradient(closest-side, var(--gceo-fire-glow), transparent)' }} />
                  <svg aria-hidden="true" width={fw} height={fh} viewBox="0 0 48 60" style={{ position: 'absolute', left: 60 - fw / 2, top: 86 - fh + 4, overflow: 'visible' }}>
                    <ellipse cx="24" cy="58" rx="16" ry="3.5" style={{ fill: 'var(--gceo-char)' }} />
                    <g className="gceo-fire"><path d={FIRE_OUT} style={{ fill: 'var(--gceo-fire-hot)' }} /></g>
                    <g className="gceo-fire" style={{ animationDuration: '.9s', animationDelay: '-.3s' }}>
                      <path d={FIRE_MID} style={{ fill: 'var(--gceo-fire)' }} />
                      <path d={FIRE_CORE} style={{ fill: 'var(--gceo-fire-core)' }} />
                    </g>
                  </svg>
                  <button type="button" tabIndex={-1} aria-hidden="true" className="gceo-hit" style={{ left: 30, top: 6, width: 60, height: 84, borderRadius: 16 }} onClick={house(e.key)} />
                </div>
              )
            }
            case 'h':
              return (
                <div key={e.key} data-gceo-pick={e.key} className="gceo-ent" style={{ left: e.x, top: e.y, width: 110, height: 84 }}>
                  <svg aria-hidden="true" width="92" height="46" viewBox="0 0 92 46" style={{ position: 'absolute', left: 4, top: 41 }}>
                    <path d="M2 23 L46 1 L90 23 L46 45 Z" style={{ fill: 'var(--gceo-ground-2)', stroke: 'var(--gceo-dz-line)', strokeWidth: 1 }} />
                  </svg>
                  {ring(e.key, { left: 0, top: 40, width: 100, height: 50 })}
                  <span aria-hidden="true" className="gceo-glow" style={{ left: -10, top: 30, width: 120, height: 60, background: 'radial-gradient(closest-side, var(--gceo-warm), transparent)' }} />
                  <span className="gceo-abs" style={{ left: 18, top: 13 }}>
                    <Building kind={H_KINDS[e.i % 4]} color={e.look.shirt || '#94A3B8'} level={e.held ? 2 : 1} lit late={false} ready={false} night size={64} chimney
                      label={`Дом: ${e.name}`} />
                  </span>
                  <svg aria-hidden="true" width="24" height="22" viewBox="0 0 24 22" style={{ position: 'absolute', left: 0, top: 52, overflow: 'visible' }}>
                    <ellipse cx="12" cy="16" rx="9" ry="4.6" style={{ fill: 'var(--gceo-stone)' }} />
                    <ellipse cx="12" cy="14.6" rx="9" ry="4.6" style={{ fill: 'var(--gceo-stone-top)' }} />
                    <ellipse cx="12" cy="14.6" rx="6.4" ry="2.9" style={{ fill: 'var(--gceo-water-on)' }} />
                    <path d="M5 14 V4 M19 14 V4 M3 5 L12 0 L21 5" style={{ fill: 'none', stroke: 'var(--gceo-wood)', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
                  </svg>
                  {e.held && (
                    <svg aria-hidden="true" width="18" height="40" viewBox="0 0 18 40" style={{ position: 'absolute', left: 66, top: 20, overflow: 'visible' }}>
                      <path d="M2 2 V40" style={{ fill: 'none', stroke: 'var(--gceo-lamp-post)', strokeWidth: 1.6, strokeLinecap: 'round' }} />
                      <path d="M2.6 2 L16 5 L2.6 11 Z" style={{ fill: 'var(--gceo-flag-ok)' }} />
                    </svg>
                  )}
                  <button type="button" tabIndex={-1} aria-hidden="true" className="gceo-hit" style={{ left: 12, top: 10, width: 92, height: 66, borderRadius: 14 }} onClick={house(e.key)} />
                  <button type="button" className="gceo-hit" style={{ left: 68, top: 28, width: 32, height: 42 }} aria-label={`${e.name}: встреча 1:1${e.held ? ' проведена' : e.when ? ` — ${e.when}` : ''}`}
                    onClick={ev => onPick('npc', e.npcId, ev.currentTarget)}>
                    <span className="gceo-abs" style={{ left: 2, top: 2 }}><Npc look={e.look} size={36} label={e.name} /></span>
                  </button>
                  {!e.held && (
                    <span className="gceo-bub" aria-hidden="true" style={{ left: 84, top: 6, background: 'var(--gceo-gold)', color: 'var(--gceo-gold-ink)' }}>{e.when || '1:1'}</span>
                  )}
                </div>
              )
            case 'hall':
              return (
                <div key={e.key} data-gceo-pick="hall" className="gceo-ent" style={{ left: e.x, top: e.y, width: 168, height: 168 }}>
                  <span aria-hidden="true" className="gceo-glow" style={{ left: -50, top: 66, width: 268, height: 134, background: 'radial-gradient(closest-side, var(--gceo-warm), transparent)' }} />
                  {ring('hall', { left: -10, top: 92, width: 188, height: 92 })}
                  <Building kind="hall" color="#FBBF24" level={3} lit late={false} ready={false} night size={168} label={`Ратуша, неделя ${data.week.label}`} />
                  <svg aria-hidden="true" width="30" height="60" viewBox="0 0 30 60" style={{ position: 'absolute', left: 132, top: 70, overflow: 'visible' }}>
                    <path d="M3 4 V60" style={{ fill: 'none', stroke: 'var(--gceo-lamp-post)', strokeWidth: 2, strokeLinecap: 'round' }} />
                    <g className="gceo-flag"><path d="M4 4 L28 7 L22 12 L28 17 L4 20 Z" style={{ fill: 'var(--gceo-gold)' }} /></g>
                    <circle cx="3" cy="3" r="2.4" style={{ fill: 'var(--gceo-gold)' }} />
                  </svg>
                  <button type="button" tabIndex={-1} aria-hidden="true" className="gceo-hit" style={{ left: 30, top: 30, width: 110, height: 136, borderRadius: 18 }} onClick={house('hall')} />
                </div>
              )
            case 'acad':
              return (
                <div key={e.key} data-gceo-pick="acad" className="gceo-ent" style={{ left: e.x, top: e.y, width: 132, height: 132 }}>
                  <span aria-hidden="true" className="gceo-glow" style={{ left: -30, top: 48, width: 192, height: 100, background: 'radial-gradient(closest-side, rgba(167,139,250,.22), transparent)' }} />
                  {ring('acad', { left: -8, top: 69, width: 148, height: 74 })}
                  <Building kind="library" color="#A78BFA" level={2} lit late={false} ready={false} night size={132} label="Академия: обучение" />
                  <button type="button" tabIndex={-1} aria-hidden="true" className="gceo-hit" style={{ left: 16, top: 8, width: 100, height: 122, borderRadius: 18 }} onClick={house('acad')} />
                </div>
              )
          }
          return null
        })}

        {/* Цитадель вдали — нажать можно */}
        <button type="button" tabIndex={-1} aria-hidden="true" data-gceo-pick="cit" className="gceo-hit" style={{ left: 440, top: 0, width: 150, height: 124, borderRadius: 40 }} onClick={house('cit')} />

        {L.labels.map(l => {
          const on = sel === l.key
          const base = { left: l.x, top: l.y, width: l.w } as CSSProperties
          switch (l.t) {
            case 'p':
              return (
                <button key={`L${l.key}`} type="button" className="gceo-lbl" aria-pressed={on} onClick={house(l.key)} style={{ ...base, borderColor: on ? undefined : l.done ? 'var(--gceo-gold-line)' : 'transparent' }}
                  aria-label={`Приоритет недели «${l.title}»: ${l.done ? 'построено' : 'строится'}`}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, width: '100%' }}>
                    <span className="gceo-lbl-chip" style={{ background: l.done ? 'var(--gceo-gold)' : 'var(--gceo-card-2)', color: l.done ? 'var(--gceo-gold-ink)' : 'var(--gceo-text)' }}>
                      {l.done ? '★' : <Ico d={ICON.hammer} size={11} w={2.6} />}
                    </span>
                    <b className="gceo-lbl-title gceo-ell" style={{ flex: 1 }}>{l.title}</b>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'flex-start', gap: 5, fontSize: 12, lineHeight: '16px', fontWeight: 600, color: l.done ? 'var(--gceo-gold-text)' : 'var(--gceo-ok)', width: '100%', minWidth: 0 }}>
                    <Ico d={l.done ? ICON.star : ICON.up} size={13} w={2.6} style={{ marginTop: 1 }} /><span className="gceo-ell">{l.sub}</span>
                  </span>
                </button>
              )
            case 'f':
              return (
                <button key={`L${l.key}`} type="button" className="gceo-lbl" aria-pressed={on} onClick={house(l.key)} style={{ ...base, gap: 2, borderColor: on ? undefined : 'var(--gceo-late-line)' }}
                  aria-label={`Пожар: «${l.title}», ${l.sub}`}>
                  <span className="gceo-lbl-head" style={{ color: 'var(--gceo-late)' }}>{l.head}</span>
                  <b className="gceo-lbl-title gceo-clamp">{l.title}</b>
                  <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-muted)' }}>{l.sub}</span>
                </button>
              )
            case 'h':
              return (
                <button key={`L${l.key}`} type="button" className="gceo-lbl" aria-pressed={on} onClick={house(l.key)} style={{ ...base, padding: '5px 8px 6px', gap: 2, borderColor: on ? undefined : l.held ? 'var(--gceo-ok)' : 'var(--gceo-gold-line)' }}
                  aria-label={`Дом: ${l.name}. Встреча 1:1 ${l.held ? 'проведена' : l.when || 'на этой неделе'}`}>
                  <b className="gceo-ell" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 700, width: '100%' }}>{l.name}</b>
                  <span className="gceo-ell" style={{ fontSize: 12, lineHeight: '16px', width: '100%', color: l.held ? 'var(--gceo-ok)' : 'var(--gceo-gold-text)' }}>
                    {l.held ? '✓ 1:1 проведена' : `1:1 · ${l.when || 'на неделе'}`}
                  </span>
                </button>
              )
            case 'hall':
              return (
                <button key={`L${l.key}`} type="button" className="gceo-lbl" aria-pressed={on} onClick={house('hall')} style={{ ...base, padding: '6px 10px 7px', gap: 1, borderColor: on ? undefined : 'var(--gceo-gold-line)' }}
                  aria-label={`Ратуша: ${l.title}. Итоги недели и награды`}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--gceo-gold-text)' }}>
                    <Ico d={ICON.flag} size={13} />Ратуша
                  </span>
                  <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600 }}>{l.title}</span>
                </button>
              )
            case 'acad':
              return (
                <button key={`L${l.key}`} type="button" className="gceo-lbl" aria-pressed={on} onClick={house('acad')} style={{ ...base, gap: 4 }} aria-label={`Академия: ${l.sub}`}>
                  <b className="gceo-lbl-title">Академия</b>
                  <span className="gceo-bar" aria-hidden="true" style={{ width: '100%' }}><i style={{ background: '#A78BFA', transform: `scaleX(${l.pct / 100})` }} /></span>
                  <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-muted)' }}>{l.sub}</span>
                </button>
              )
          }
          return null
        })}

        <div className="gceo-lbl gceo-citplaque" style={{ left: 600, top: 20, width: 236, padding: '7px 10px 8px', gap: 4, borderColor: sel === 'cit' ? 'var(--gceo-ring)' : 'var(--gceo-gold-line)' }}>
          <button type="button" onClick={house('cit')} aria-pressed={sel === 'cit'} aria-label={`Цитадель клана в главном городе: ${cit.etaText}`}
            style={{ padding: 0, border: 0, background: 'transparent', color: 'var(--gceo-text)', display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
            <span style={{ fontSize: 12, lineHeight: '15px', fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--gceo-gold-text)' }}>Цитадель — в главном городе</span>
            <span style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>
              Ур. {cit.level} «{cit.name}»{cit.nextLevel != null ? ` → ${cit.nextLevel} «${cit.nextName}»` : ''}
            </span>
            <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-muted)' }}>
              {cit.bottleneck ? `узкое место: ${cit.bottleneck.toLowerCase()}${(() => { const q = cit.req.find(r => r.name === cit.bottleneck); return q ? ` · ${q.etaText}` : '' })()}` : 'можно улучшать'}
            </span>
          </button>
          <Link to="/game/city" draggable={false} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--gceo-accent-text)' }}>
            Открыть главный город<Ico d={ICON.arrow} size={13} w={2.4} />
          </Link>
        </div>

        {L.gateTags.map(g => (
          <span key={g.key} aria-hidden="true" className="gceo-gatetag" style={{ left: g.x, top: g.y }}>
            <i className="gceo-dot" style={{ background: g.color }} />{g.level}
            {g.late > 0 && <span className="gceo-latechip">!{g.late}</span>}
          </span>
        ))}
      </div>
    </div>
  )
})

// ═══ ЭКРАН ═════════════════════════════════════════════════════════════════
interface MoveItem { key: string; d: string; short: string; btn: string; text: string; href?: string }

/** Главный ход и «потом»: пожары → встречи 1:1 → итоги недели (день итогов) → стройки. */
function mainMoves(data: CeoTownView): MoveItem[] {
  const out: MoveItem[] = []
  data.fires.forEach(f => out.push({
    key: `f:${f.taskId}`, d: ICON.fire, short: `пожар «${f.title}»`, btn: 'Делегировать',
    text: `Делегируйте «${f.title}»${f.fromName ? ` (от ${f.fromName})` : ''} — +15 опыта, пожар потушен`,
  }))
  data.oneOnOnes.filter(o => !o.held).forEach(o => {
    const w = shortWhen(o.at)
    out.push({ key: `h:${o.taskId}`, d: ICON.chat, short: `1:1 с ${ins(o.name)}`, btn: 'Провести 1:1', text: `Проведите 1:1 с ${ins(o.name)}${w ? ` (${w})` : ''} — +20 опыта` })
  })
  if (data.week.isCheckinDay && !data.week.submitted) {
    out.push({ key: 'recap', d: ICON.scroll, short: 'итоги недели', btn: 'Подвести итоги', href: '/game/week', text: 'Подведите итоги недели — +25 опыта, индекс развития вырастет' })
  }
  data.priorities.filter(p => !p.done).forEach(p => out.push({
    key: `p:${p.id}`, d: ICON.hammer, short: `стройка «${p.title}»`, btn: 'Открыть стройку', text: `Приоритет недели «${p.title}» строится — +30 опыта, когда закроете`,
  }))
  return out
}

const RLOOK: Record<string, { color: string; d: string; tint: string }> = {
  gold: { color: '#FBBF24', d: ICON.coin, tint: 'var(--gceo-gold-soft)' },
  bricks: { color: '#F08A6C', d: ICON.brick, tint: 'rgba(240,138,108,.16)' },
  crystals: { color: '#A78BFA', d: ICON.gem, tint: 'rgba(167,139,250,.16)' },
}

function CeoDesignView({ data, onPick, lookOf, selectedId }: CeoDesignViewProps) {
  const layout = useMemo(() => ceoLayout(data, lookOf), [data, lookOf])
  const mapRef = useRef<HTMLDivElement>(null)
  const vpRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<number | null>(null)
  const fitRef = useRef(1)
  fitRef.current = fit ?? 1
  const [openIdx, setOpenIdx] = useState<'leader' | 'growth' | null>(null)
  const [questsOpen, setQuestsOpen] = useState<boolean>(() => {
    try { return typeof window === 'undefined' || window.innerWidth >= 1400 || window.innerWidth < 1024 } catch { return true }
  })
  usePauseWhenHidden(mapRef, 'gceo-paused')

  // Доска сжимается под ширину окна карты (не мельче MIN_FIT), дальше — usePanZoom.
  useEffect(() => {
    const el = mapRef.current
    if (!el) return
    const sync = () => {
      const w = el.clientWidth
      if (w > 0) setFit(Math.round(Math.max(MIN_FIT, Math.min(1, w / CEO_SCENE_W)) * 1000) / 1000)
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pz = usePanZoom(vpRef, layerRef, {
    storageKey: 'game:view:ceo-day',
    active: fit != null,
    bounds: () => (fit == null ? null : { x: 0, y: 0, w: CEO_SCENE_W * fit, h: CEO_SCENE_H * fit }),
    // Мелко (телефон или отдалили) — вывески на карте прячем: всё есть в панели «Дома недели».
    onFrame: v => { layerRef.current?.classList.toggle('gceo-far', fitRef.current * v.z < FAR) },
  })

  /** Показать дом на карте и открыть окно над тем, что нажали (кнопка, строка панели). */
  const goTo = (key: string, el: HTMLElement) => {
    const c = layout.centers[key]
    if (c && fit != null) pz.centerOn(c.x * fit, c.y * fit)
    onPick('house', key, el)
  }

  const me = data.me
  const lv = me.level
  const moves = mainMoves(data)
  const m0 = moves[0] ?? null
  const held = data.oneOnOnes.filter(o => o.held).length
  const pDone = data.priorities.filter(p => p.done).length
  const firstOpen = data.oneOnOnes.find(o => !o.held) ?? null
  const friday = data.week.isCheckinDay && !data.week.submitted
  const free = Math.max(0, data.builders.total - data.builders.busy)
  const nextLv = data.clan.citadel.nextLevel
  const e = me.energy

  const rings = [
    {
      key: 'leader' as const, label: 'Индекс руководителя', ix: data.leader,
      next: data.fires.length ? 'Потушите пожар делегированием — индекс вырастет' : firstOpen ? `1:1 с ${ins(firstOpen.name)} — индекс вырастет` : '',
    },
    { key: 'growth' as const, label: 'Индекс развития', ix: data.growth, next: data.week.submitted ? '' : 'Подведите итоги недели — индекс вырастет' },
  ]

  const quests = [
    {
      key: 'fires', title: data.fires.length ? `Потушите ${data.fires.length} ${plural(data.fires.length, 'пожар', 'пожара', 'пожаров')} — делегируйте` : 'Пожаров нет',
      xp: '+15 за каждый', got: data.fires.length ? 0 : 1, need: 1, prog: data.fires.length ? `осталось ${data.fires.length}` : 'готово',
      hint: data.fires.length ? 'индекс руководителя вырастет' : 'так держать', target: data.fires[0] ? `f:${data.fires[0].taskId}` : null,
    },
    ...(data.oneOnOnes.length ? [{
      key: 'one', title: 'Встречи 1:1 недели', xp: '+20 за встречу', got: held, need: data.oneOnOnes.length, prog: `${held} из ${data.oneOnOnes.length}`,
      hint: firstOpen ? `следующая — с ${ins(firstOpen.name)}${firstOpen.at ? `, ${shortWhen(firstOpen.at)}` : ''}` : 'все проведены', target: firstOpen ? `h:${firstOpen.taskId}` : null,
    }] : []),
    {
      key: 'recap', title: 'Подведите итоги недели', xp: '+25 опыта', got: data.week.submitted ? 1 : 0, need: 1, prog: data.week.submitted ? '1 из 1' : '0 из 1',
      hint: data.week.submitted ? 'итоги заполнены' : 'индекс развития вырастет', target: 'hall',
    },
    ...(data.priorities.length ? [{
      key: 'prio', title: 'Закройте приоритеты недели', xp: '+30 за каждый', got: pDone, need: data.priorities.length, prog: `${pDone} из ${data.priorities.length}`,
      hint: pDone >= data.priorities.length ? 'все построены' : 'строители свободятся', target: (() => { const p = data.priorities.find(x => !x.done); return p ? `p:${p.id}` : null })(),
    }] : []),
  ]
  const qDone = quests.filter(q => q.got >= q.need).length

  const vpStyle = { '--gceo-bh': `${Math.round(CEO_SCENE_H * (fit ?? 0.6))}px` } as CSSProperties

  return (
    <div className="gceo">
      {/* ─── шапка ─── */}
      <header className="gceo-top">
        <div className="gceo-title">
          <h1>Мой день</h1>
          <span>{lv.title}, ур. {lv.level} · неделя {data.week.label}</span>
        </div>
        <span className="gceo-builders" role="img"
          aria-label={`Строители ${data.builders.busy} из ${data.builders.total} заняты. Строители — это приоритеты недели, больше ${data.builders.total} строек сразу нельзя`}
          title={`Строители = приоритеты недели. Больше ${data.builders.total} строек сразу нельзя — это держит фокус.${free ? ' Свободный строитель — можно взять ещё один приоритет.' : ''}`}>
          <span aria-hidden="true" style={{ display: 'inline-flex', gap: 2 }}>
            {Array.from({ length: data.builders.total }).map((_, i) => {
              const busy = i < data.builders.busy
              return (
                <span key={i} className="gceo-hammer" style={{ background: busy ? 'var(--gceo-gold-soft)' : 'var(--gceo-ok-soft)', color: busy ? 'var(--gceo-gold-text)' : 'var(--gceo-ok)' }}>
                  <Ico d={ICON.hammer} size={14} />
                </span>
              )
            })}
          </span>
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <b style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>Строители {data.builders.busy}/{data.builders.total}</b>
            <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)' }}>{free > 0 ? `свободен ${free}` : 'все заняты'}</span>
          </span>
        </span>
        <ul className="gceo-res" aria-label="Ресурсы клана">
          {data.clan.resources.map(r => {
            const lk = RLOOK[r.key] ?? { color: '#94A3B8', d: ICON.dot, tint: 'var(--gceo-card-2)' }
            const full = r.pct >= 100
            const value = r.value == null ? '—' : r.key === 'gold' ? money(r.value) : String(r.value)
            const needText = r.need == null ? '' : r.key === 'gold' ? money(r.need) : String(r.need)
            const capText = nextLv == null ? 'максимум' : full ? `хватит для ур. ${nextLv}` : needText ? `для ур. ${nextLv}: ${needText}` : `для ур. ${nextLv}`
            return (
              <li key={r.key} title={`${r.name} — ${r.what}${r.rateText ? `, ${r.rateText}` : ''}`}>
                <span aria-hidden="true" className="gceo-res-ico" style={{ background: lk.tint, color: lk.color }}><Ico d={lk.d} size={15} /></span>
                <span className="gceo-res-txt">
                  <span style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '0 6px', minWidth: 0 }}>
                    <b>{value}</b><small className="gceo-muted">{r.name.toLowerCase()}</small>
                  </span>
                  <span className="gceo-mini" aria-hidden="true"><i style={{ background: lk.color, transform: `scaleX(${Math.max(0, Math.min(100, r.pct)) / 100})` }} /></span>
                  <small style={{ color: full ? 'var(--gceo-ok)' : 'var(--gceo-muted)' }}>{capText}</small>
                </span>
              </li>
            )
          })}
        </ul>
        <Link to="/game/city" className="gceo-goldlink"><Ico d={ICON.castle} size={17} w={2.1} />Главный город</Link>
      </header>

      {/* ─── HUD: основатель, индексы, неделя ─── */}
      <div className="gceo-hud" role="group" aria-label="Основатель">
        <div className="gceo-me">
          <span className="gceo-ava"><Npc look={me.look} size={40} label={`Вы, ${lv.title.toLowerCase()}`} /></span>
          <span className="gceo-xp">
            <b>{lv.title}, ур. {lv.level}</b>
            <span className="gceo-xpbar" role="img" aria-label={`Опыт: ${lv.into} из ${lv.need} до уровня ${lv.level + 1}`}>
              <i style={{ transform: `scaleX(${Math.max(0, Math.min(100, lv.pct)) / 100})` }} />
            </span>
            <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)', whiteSpace: 'nowrap' }}>
              <b style={{ fontSize: 12, color: 'var(--gceo-text)', fontWeight: 600 }}>{lv.into} из {lv.need}</b> опыта · до ур. {lv.level + 1} ещё {Math.max(0, lv.need - lv.into)}
            </span>
          </span>
        </div>
        <span className="gceo-sep" aria-hidden="true" />
        {rings.map(r => {
          const z = zoneOf(r.ix.color, r.ix.value)
          const Z = ZONE[z]
          const CIRC = 2 * Math.PI * 17
          const open = openIdx === r.key
          const popId = `gceo-pop-${r.key}`
          return (
            <div key={r.key} className="gceo-ringwrap">
              <button type="button" className="gceo-ring" aria-expanded={open} aria-controls={popId}
                aria-label={`${r.label}: ${r.ix.value ?? 'нет данных'} из 100, ${Z.word}. Нажмите — из чего сложен`}
                onClick={() => setOpenIdx(v => (v === r.key ? null : r.key))}
                onKeyDown={ev => { if (ev.key === 'Escape') setOpenIdx(null) }}>
                <span aria-hidden="true" className="gceo-ring-num">
                  <svg width="42" height="42" viewBox="0 0 42 42" style={{ display: 'block' }}>
                    <circle cx="21" cy="21" r="17" style={{ fill: 'none', stroke: 'var(--gceo-track)', strokeWidth: 5 }} />
                    {r.ix.value != null && (
                      <circle cx="21" cy="21" r="17" transform="rotate(-90 21 21)"
                        style={{ fill: 'none', stroke: Z.color, strokeWidth: 5, strokeLinecap: 'round', strokeDasharray: `${r1(Math.max(0, Math.min(100, r.ix.value)) / 100 * CIRC)} 200` }} />
                    )}
                  </svg>
                  <b>{r.ix.value ?? '—'}</b>
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <span style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.label}</span>
                  <span style={{ fontSize: 12, lineHeight: '15px', fontWeight: 600, color: Z.color, whiteSpace: 'nowrap' }}>{Z.word}</span>
                </span>
              </button>
              {open && (
                <div id={popId} role="region" aria-label={`${r.label} — из чего сложен`} className="gceo-pop">
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <b style={{ flex: 1, fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{r.label} — из чего сложен</b>
                    <b style={{ fontSize: 16, color: Z.color }}>{r.ix.value ?? '—'}</b>
                    <button type="button" onClick={() => setOpenIdx(null)} aria-label="Закрыть"
                      style={{ width: 28, height: 28, border: 0, borderRadius: 8, background: 'transparent', color: 'var(--gceo-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Ico d={ICON.close} size={15} w={2} />
                    </button>
                  </div>
                  <IndexParts parts={r.ix.parts} />
                  {r.next && <span style={{ padding: '7px 9px', borderRadius: 9, background: 'var(--gceo-ok-soft)', color: 'var(--gceo-ok)', fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>{r.next}</span>}
                  <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)' }}>70 и выше — норма · 50–69 — внимание · ниже 50 — отстаю</span>
                </div>
              )}
            </div>
          )
        })}
        <span className="gceo-sep" aria-hidden="true" />
        {e && (
          <span className="gceo-stat" title={`Энергия: ${e.reasons.join(', ')}${e.advice ? `. Совет: ${e.advice}` : ''}`}>
            <EnergyBattery value={e.value} level={e.level} size={14} />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}><small>энергия</small></span>
          </span>
        )}
        <span className="gceo-stat" title="Срочное от других, которое висит на вас. Потушить — делегировать">
          <span aria-hidden="true" className="gceo-stat-ico" style={{ background: data.fires.length ? 'var(--gceo-late-soft)' : 'var(--gceo-ok-soft)', color: data.fires.length ? 'var(--gceo-late)' : 'var(--gceo-ok)' }}><Ico d={ICON.fire} size={16} /></span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}><b style={{ color: data.fires.length ? 'var(--gceo-late)' : 'var(--gceo-ok)' }}>{data.fires.length}</b><small>пожары</small></span>
        </span>
        <span className="gceo-stat" title="Встречи один на один на этой неделе: проведено из запланированных">
          <span aria-hidden="true" className="gceo-stat-ico" style={{ background: 'var(--gceo-tip-bg)', color: 'var(--gceo-work)' }}><Ico d={ICON.chat} size={16} /></span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}><b>{held} из {data.oneOnOnes.length}</b><small>встречи 1:1</small></span>
        </span>
        <span className="gceo-stat" title="Недель подряд, когда вы подводили итоги">
          <span aria-hidden="true" className="gceo-stat-ico" style={{ background: 'var(--gceo-ok-soft)', color: 'var(--gceo-ok)' }}><Ico d={ICON.cal} size={16} /></span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}><b>{data.week.streak}</b><small>{plural(data.week.streak, 'неделя', 'недели', 'недель')} с итогами</small></span>
        </span>
        <span className="gceo-week" title="Сравнение с собой, а не с другими">
          <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)' }}>опыт за неделю</span>
          <span style={{ fontSize: 13, lineHeight: '18px' }}>
            <b style={{ fontSize: 15, fontWeight: 700, color: 'var(--gceo-ok)' }}>+{me.weekXp}</b> <span style={{ color: 'var(--gceo-muted)' }}>· прошлая +{me.lastWeekXp}</span>
          </span>
        </span>
      </div>

      {/* ─── главный ход и пятница ─── */}
      <div className="gceo-move">
        <section aria-label="Главный ход" className="gceo-move-main">
          <span aria-hidden="true" className="gceo-move-ico"><Ico d={m0?.d ?? ICON.book} size={22} /></span>
          <span className="gceo-move-txt">
            <span>
              <b style={{ fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--gceo-gold-text)' }}>Главный ход</b>
              {moves.length > 1 && <span style={{ color: 'var(--gceo-muted)' }}> · потом: {moves.slice(1, 4).map(m => m.short).join(' → ')}</span>}
            </span>
            <b>{m0?.text ?? 'Главные ходы недели сделаны. Час обучения поднимет индекс развития — отметьте его в итогах недели.'}</b>
          </span>
          {m0 && (m0.href
            ? <Link to={m0.href} className="gceo-gold-btn">{m0.btn}</Link>
            : <button type="button" className="gceo-gold-btn" onClick={ev => goTo(m0.key, ev.currentTarget)}>{m0.btn}</button>)}
        </section>
        {friday && (
          <section aria-label="Итоги недели" className="gceo-friday">
            <Ico d={ICON.scroll} size={20} w={2.1} style={{ stroke: 'var(--gceo-gold-text)' }} />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>Пора подвести итоги недели</span>
              <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)' }}>+25 опыта · индекс развития вырастет</span>
            </span>
            <Link to="/game/week">Итоги<Ico d={ICON.arrow} size={14} w={2.4} /></Link>
          </section>
        )}
      </div>

      {/* ─── карта ─── */}
      <div ref={mapRef} className="gceo-map">
        {fit == null ? (
          <div className="gceo-vp gceo-vp-wait" aria-hidden="true" />
        ) : (
          <div ref={vpRef} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта моего дня. ${PZ_HINT}`}
            className="gceo-vp g-pz" style={vpStyle}>
            <div ref={layerRef} className="g-pz-layer">
              <div className="gceo-board" style={{ width: CEO_SCENE_W, height: CEO_SCENE_H, transform: `scale(${fit})` }}>
                <CeoScene data={data} onPick={onPick} lookOf={lookOf} selectedId={selectedId} layout={layout} />
              </div>
            </div>
            <PanZoomControls api={pz} />
          </div>
        )}

        <section aria-label="Ворота в бизнесы" className="gceo-float gceo-gates">
          <h2>Ворота в бизнесы</h2>
          {data.towns.length === 0 && <span className="gceo-empty">Бизнесов пока нет</span>}
          {data.towns.map(t => (
            <Link key={t.id} to={`/game/town/${encodeURIComponent(t.id)}`} className="gceo-gate"
              aria-label={`Войти в «${t.name}»: уровень ${t.level}${t.late ? `, просрочено ${t.late}` : ''}`}>
              <i aria-hidden="true" style={{ flex: 'none', width: 9, height: 9, borderRadius: '50%', background: t.color, boxShadow: `0 0 0 3px ${t.color}40`, display: 'inline-block' }} />
              <span className="gceo-ell" style={{ flex: 1, fontWeight: 600 }}>{t.name}</span>
              <span style={{ flex: 'none', fontSize: 12, fontWeight: 700, color: 'var(--gceo-gold-text)' }}>ур. {t.level}</span>
              {t.late > 0 && (
                <span style={{ flex: 'none', minWidth: 22, height: 18, padding: '0 5px', borderRadius: 999, background: 'var(--gceo-late)', color: 'var(--gceo-late-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>!{t.late}</span>
              )}
            </Link>
          ))}
        </section>

        <section aria-label="Квесты недели" className="gceo-float gceo-quests">
          <button type="button" className="gceo-qhead" aria-expanded={questsOpen} onClick={() => setQuestsOpen(v => !v)}>
            <Ico d={ICON.target} size={18} style={{ stroke: 'var(--gceo-gold-text)' }} />
            <b style={{ flex: 1, fontSize: 14, lineHeight: '18px', fontWeight: 600 }}>Квесты недели</b>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--gceo-muted)', fontVariantNumeric: 'tabular-nums' }}>{qDone} из {quests.length}</span>
            <Ico d={questsOpen ? ICON.chevUp : ICON.chevDown} size={16} style={{ stroke: 'var(--gceo-muted)' }} />
          </button>
          {questsOpen && (
            <>
              <ol className="gceo-qlist">
                {quests.map(q => {
                  const done = q.got >= q.need
                  const pct = Math.round(Math.min(q.got, q.need) / Math.max(1, q.need) * 100)
                  return (
                    <li key={q.key}>
                      <button type="button" className="gceo-q" data-done={done} disabled={!q.target}
                        onClick={ev => { if (q.target) goTo(q.target, ev.currentTarget) }}>
                        <span aria-hidden="true" style={{ flex: 'none', width: 22, height: 22, borderRadius: '50%', background: done ? 'var(--gceo-ok)' : 'var(--gceo-card-2)', color: done ? '#06210F' : 'var(--gceo-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Ico d={done ? ICON.check : ICON.dot} size={13} w={3} />
                        </span>
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                            <b style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{q.title}</b>
                            <span style={{ flex: 'none', fontSize: 12, fontWeight: 700, color: 'var(--gceo-gold-text)', whiteSpace: 'nowrap' }}>{q.xp}</span>
                          </span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="gceo-bar" aria-hidden="true" style={{ flex: 1, height: 5 }}><i style={{ background: done ? 'var(--gceo-ok)' : 'var(--gceo-warn)', transform: `scaleX(${pct / 100})` }} /></span>
                            <span style={{ flex: 'none', fontSize: 12, fontWeight: 600, color: 'var(--gceo-muted)', fontVariantNumeric: 'tabular-nums' }}>{q.prog}</span>
                          </span>
                          <span style={{ fontSize: 12, lineHeight: '16px', color: done ? 'var(--gceo-ok)' : 'var(--gceo-muted)' }}>{done ? 'выполнено' : q.hint}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <div className="gceo-qfoot">Сравнение с собой: эта неделя +{me.weekXp}, прошлая +{me.lastWeekXp}. Игра не меняет зарплату и KPI.</div>
            </>
          )}
        </section>
      </div>

      {/* ─── панель «Дома недели» ─── */}
      <div className="gceo-panel" role="group" aria-label="Дома недели">
        <section className="gceo-box" aria-labelledby="gceo-h-p">
          <h2 id="gceo-h-p" className="gceo-h2"><Ico d={ICON.hammer} size={13} />Стройки — приоритеты недели <span style={{ marginLeft: 'auto' }}>{pDone} из {data.priorities.length}</span></h2>
          {data.priorities.length === 0 && <p className="gceo-empty">Приоритетов недели нет — задайте их в кабинете CEO.</p>}
          {data.priorities.map(p => {
            const key = `p:${p.id}`
            return (
              <button key={key} type="button" className="gceo-row" aria-pressed={selectedId === key} onClick={ev => goTo(key, ev.currentTarget)}>
                <span aria-hidden="true" className="gceo-row-ico" style={{ background: p.done ? 'var(--gceo-gold)' : 'var(--gceo-card-2)', color: p.done ? 'var(--gceo-gold-ink)' : 'var(--gceo-gold-text)' }}>
                  <Ico d={p.done ? ICON.star : ICON.hammer} size={15} fill={p.done} />
                </span>
                <span className="gceo-row-txt">
                  <b className="gceo-clamp">{p.title}</b>
                  <small className="gceo-ell">{p.done ? 'построено · +30 опыта' : p.keyResultTitle ? `Компас: ${p.keyResultTitle}` : 'стройка идёт — строитель занят'}</small>
                </span>
              </button>
            )
          })}
        </section>
        <section className="gceo-box" aria-labelledby="gceo-h-f">
          <h2 id="gceo-h-f" className="gceo-h2" style={{ color: data.fires.length ? 'var(--gceo-late)' : undefined }}><Ico d={ICON.fire} size={13} />Пожары — висят на вас <span style={{ marginLeft: 'auto' }}>{data.fires.length}</span></h2>
          {data.fires.length === 0 && <p className="gceo-empty">Пожаров нет — срочное от других на вас не висит.</p>}
          {data.fires.map(f => {
            const key = `f:${f.taskId}`
            return (
              <button key={key} type="button" className="gceo-row" aria-pressed={selectedId === key} onClick={ev => goTo(key, ev.currentTarget)}>
                <span aria-hidden="true" className="gceo-row-ico" style={{ background: 'var(--gceo-late-soft)', color: 'var(--gceo-late)' }}><Ico d={ICON.fire} size={15} /></span>
                <span className="gceo-row-txt">
                  <b className="gceo-clamp">{f.title}</b>
                  <small className="gceo-ell">{f.fromName ? `от ${f.fromName} · ` : ''}потушить — делегировать</small>
                </span>
              </button>
            )
          })}
        </section>
        <section className="gceo-box" aria-labelledby="gceo-h-h">
          <h2 id="gceo-h-h" className="gceo-h2"><Ico d={ICON.chat} size={13} />Встречи 1:1 <span style={{ marginLeft: 'auto' }}>{held} из {data.oneOnOnes.length}</span></h2>
          {data.oneOnOnes.length === 0 && <p className="gceo-empty">Встреч 1:1 на неделе нет.</p>}
          {data.oneOnOnes.map(o => {
            const key = `h:${o.taskId}`
            const look = lookOf?.(o.userId, o.name) ?? lookByName(o.name || o.taskId)
            const when = shortWhen(o.at)
            return (
              <button key={key} type="button" className="gceo-row" aria-pressed={selectedId === key} onClick={ev => goTo(key, ev.currentTarget)}>
                <span aria-hidden="true" className="gceo-row-ico" style={{ background: 'var(--gceo-card-2)', alignItems: 'flex-end' }}><Npc look={look} size={26} label={o.name} /></span>
                <span className="gceo-row-txt">
                  <b className="gceo-ell">{o.name}</b>
                  <small style={{ color: o.held ? 'var(--gceo-ok)' : 'var(--gceo-gold-text)' }}>{o.held ? '✓ проведена' : when ? `1:1 · ${when}` : '1:1 на неделе'}</small>
                </span>
              </button>
            )
          })}
        </section>
      </div>

      <CeoMore data={data} />
    </div>
  )
}

function IndexParts({ parts }: { parts: CeoTownView['leader']['parts'] }) {
  if (!parts.length) return <span style={{ fontSize: 12, color: 'var(--gceo-muted)' }}>Нет данных за неделю — заполните итоги в кабинете CEO.</span>
  return (
    <div className="gceo-parts">
      {parts.map(p => {
        const pct = p.max ? Math.max(0, Math.min(100, Math.round(p.got / p.max * 100))) : 0
        const color = pct >= 70 ? 'var(--gceo-ok)' : pct >= 50 ? 'var(--gceo-warn)' : 'var(--gceo-late)'
        return (
          <div key={p.key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13, lineHeight: '17px' }}>
              <span style={{ flex: 1, minWidth: 0 }}>{p.label}</span>
              <b style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{r1(p.got)} из {p.max}</b>
            </div>
            <span className="gceo-bar" aria-hidden="true" style={{ height: 5 }}><i style={{ background: color, transform: `scaleX(${pct / 100})` }} /></span>
            <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gceo-muted)' }}>{p.text}</span>
          </div>
        )
      })}
    </div>
  )
}

/** «Подробнее»: Цитадель (требования, фонд) и из чего сложены индексы — второстепенное, свёрнуто. */
function CeoMore({ data }: { data: CeoTownView }) {
  const c = data.clan.citadel
  const bn = c.bottleneck ? c.req.find(q => q.name === c.bottleneck) : null
  return (
    <details className="gceo-more">
      <summary>Подробнее <small>Цитадель, фонд, из чего сложены индексы</small><Ico d={ICON.chevDown} size={16} className="gceo-chev" /></summary>
      <div className="gceo-more-body">
        <section className="gceo-box" aria-labelledby="gceo-m-cit" style={{ padding: 12, gap: 6 }}>
          <h2 id="gceo-m-cit" className="gceo-h2" style={{ color: 'var(--gceo-gold-text)' }}>{c.title} — ур. {c.level} «{c.name}»</h2>
          <span style={{ fontSize: 12, color: 'var(--gceo-muted)' }}>{c.nextLevel != null ? `Улучшение до ур. ${c.nextLevel} «${c.nextName}» — нужно:` : 'Максимальный уровень'}</span>
          {c.req.map(q => {
            const lk = RLOOK[q.key] ?? { color: '#94A3B8', d: ICON.dot, tint: 'var(--gceo-card-2)' }
            const have = q.have == null ? '—' : q.key === 'gold' ? money(q.have) : String(q.have)
            const need = q.need == null ? '—' : q.key === 'gold' ? money(q.need) : String(q.need)
            return (
              <div key={q.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span aria-hidden="true" style={{ flex: 'none', width: 24, height: 24, borderRadius: 7, background: lk.tint, color: lk.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Ico d={lk.d} size={14} /></span>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 12, lineHeight: '16px' }}>
                    <b style={{ fontWeight: 600 }}>{q.name}</b>
                    <span className="gceo-ell" style={{ flex: 1, color: 'var(--gceo-muted)' }}>{have} из {need}</span>
                    <b style={{ flex: 'none', fontWeight: 600, color: q.days ? 'var(--gceo-text)' : 'var(--gceo-ok)' }}>{q.etaText}</b>
                  </span>
                  <span className="gceo-bar" aria-hidden="true"><i style={{ background: lk.color, transform: `scaleX(${Math.max(0, Math.min(100, q.pct)) / 100})` }} /></span>
                </span>
              </div>
            )
          })}
          <span style={{ alignSelf: 'flex-start', padding: '5px 9px', borderRadius: 8, background: bn ? 'var(--gceo-late-soft)' : 'var(--gceo-ok-soft)', color: bn ? 'var(--gceo-late)' : 'var(--gceo-ok)', fontSize: 12, lineHeight: '16px', fontWeight: 700 }}>
            {bn ? `Узкое место: ${bn.name.toLowerCase()}` : 'Узких мест нет — можно улучшать'}
          </span>
          {c.etaText && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-muted)' }}>{c.etaText}</span>}
          {c.task && <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>Ваша задача: {c.task}</span>}
          {c.unlocks && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-muted)' }}>Откроет: {c.unlocks}</span>}
          {c.fund && (
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4, paddingTop: 8, borderTop: '1px solid var(--gceo-line)' }}>
              <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--gceo-gold-text)' }}>{c.fund.accountName}</span>
              <span style={{ fontSize: 13 }}><b style={{ fontSize: 18 }}>{money(c.fund.saved)}</b><span style={{ color: 'var(--gceo-muted)' }}> из {money(c.fund.need)}</span></span>
              <span className="gceo-bar" aria-hidden="true" style={{ height: 9 }}>
                <i style={{ background: 'linear-gradient(90deg, #F59E0B, #FBBF24)', transform: `scaleX(${c.fund.need ? Math.min(1, c.fund.saved / c.fund.need) : 0})` }} />
              </span>
              <span style={{ fontSize: 12, color: 'var(--gceo-muted)' }}>Осталось {money(c.fund.left)}{c.fund.etaPlan ? ` · ${c.fund.etaPlan}` : ''}</span>
            </span>
          )}
          {!c.configured && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gceo-accent-text)' }}>Счёт фонда не выбран — настройте его в главном городе.</span>}
        </section>
        <section className="gceo-box" aria-labelledby="gceo-m-l" style={{ padding: 12, gap: 8 }}>
          <h2 id="gceo-m-l" className="gceo-h2">Индекс руководителя — {data.leader.value ?? '—'}</h2>
          <IndexParts parts={data.leader.parts} />
        </section>
        <section className="gceo-box" aria-labelledby="gceo-m-g" style={{ padding: 12, gap: 8 }}>
          <h2 id="gceo-m-g" className="gceo-h2">Индекс развития — {data.growth.value ?? '—'}</h2>
          <IndexParts parts={data.growth.parts} />
        </section>
      </div>
    </details>
  )
}

/** memo: экран перерисовывается только при новых данных, выборе или onPick (передавайте его через useCallback). */
export default memo(CeoDesignView)
