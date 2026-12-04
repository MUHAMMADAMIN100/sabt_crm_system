/**
 * «Игра» (04.12.2026): персонаж — перенос один в один из макета Npc.dc.html
 * (viewBox 40×52, те же пути, пропорции и цвета). renderVals() макета — в npcArtVals(), разметка — ниже.
 *
 * Внешность: кожа, волосы (5 причёсок), рубашка, брюки, вещь в руках по роли
 * (камера, телефон, наушники, планшет), галстук. Тень — отдельный эллипс, без фильтров.
 * Подписей нет: имя рядом рисует страница (в игре только имя, без должности — правило владельца).
 *
 * Движение — классы из ./art.css: ga-npc-bob (покачивание), ga-npc-walk (шаги),
 * ga-npc-act / ga-npc-act-soft («работа по роли»: вспышка камеры, сердечко на экране телефона,
 * нота у наушников, «…» у продажника, галочка на планшете, искорка без вещи в руках),
 * ga-npc-work (v3, 05.12.2026, п.7: «кто на смене — работает»): руки по очереди «печатают»,
 * тело чуть кивает в такт — заметно и на обычном Mac, не только «дыхание».
 *
 * Пропсы — надмножество components/game/Npc.tsx: им можно заменить старый Npc без правок у вызывающих.
 */
import { memo, useMemo, type CSSProperties } from 'react'
import type { NpcLook } from '@/types/game'
import './art.css'

export interface NpcArtProps {
  /** Внешность. name — подпись для aria-label по умолчанию (как в макете). */
  look?: (NpcLook & { name?: string }) | null
  /** Высота в px (ширина = size·40/52). По умолчанию 60. */
  size?: number
  /** Покачивание на месте. */
  bob?: boolean
  /** Шаги ногами (для идущих по дороге). */
  walk?: boolean
  /** «Работа по роли» в руках. */
  act?: boolean
  /** Работает за столом: руки «печатают», тело кивает в такт (v3). */
  work?: boolean
  /** Задержка анимации: '0.37s' / '370ms' / число секунд. Шаги и работа идут сразу, с отрицательной фазой. */
  delay?: string | number
  /** aria-label; по умолчанию — look.name. */
  label?: string
  className?: string
  /** Добавляется к style корневого <svg> (например, для позиции). */
  style?: CSSProperties
}

/** Тот же контракт, что у старого Npc. */
export type NpcProps = NpcArtProps

const O = 'M0 0'

const HAIR: Record<NpcLook['hairStyle'], { back: string; front: string }> = {
  short: { back: O, front: 'M9.4 17.5 Q9.6 6.8 20 6.8 Q30.4 6.8 30.6 17.5 Q28 12.2 21.5 12.6 Q16 12.8 13 15.2 Q11 16.2 9.4 17.5 Z' },
  long: { back: 'M8.6 18 Q8 6 20 6 Q32 6 31.4 18 L32 33 Q27.5 31 27.5 26 L12.5 26 Q12.5 31 8 33 Z', front: 'M9.4 18 Q9.6 6.6 20 6.6 Q30.4 6.6 30.6 18 Q27 11.5 20 12 Q13 11.5 9.4 18 Z' },
  bun: { back: O, front: 'M15.8 5.4 a4.2 4.2 0 1 0 8.4 0 a4.2 4.2 0 1 0 -8.4 0 Z M9.6 17 Q9.8 7.5 20 7.5 Q30.2 7.5 30.4 17 Q27 12.5 20 12.6 Q13 12.5 9.6 17 Z' },
  cap: { back: O, front: 'M9 15.6 Q9.5 6 20 6 Q30.5 6 31 15.6 Z M29 14.2 Q34 14.2 36.6 15.9 L29.5 16.5 Z' },
  curly: { back: O, front: 'M9.5 17 a3 3 0 0 1 2 -6 a3.2 3.2 0 0 1 4.5 -3.6 a3.4 3.4 0 0 1 6 -0.4 a3.2 3.2 0 0 1 5 2.8 a3 3 0 0 1 3.2 6.2 Q27 12.6 20 12.8 Q13 12.6 9.5 17 Z' },
}

type AccKey = NpcLook['acc']

/** Вещь в руках: силуэт (acc), линии (stroke), цвет и «огонёк» dot = [x, y, r, цвет]. */
const ACC: Record<AccKey, { acc: string; stroke: string; color: string; dot: [number, number, number, string] }> = {
  camera: { acc: 'M25 32.5 a1.6 1.6 0 0 1 1.6 -1.6 h2 l0.8 -1.2 h2.6 l0.8 1.2 h1.2 a1.6 1.6 0 0 1 1.6 1.6 v5 a1.6 1.6 0 0 1 -1.6 1.6 h-7.4 a1.6 1.6 0 0 1 -1.6 -1.6 Z', stroke: O, color: '#23262E', dot: [30.2, 35, 2, '#7DD3FC'] },
  phone: { acc: 'M27 29.5 a1.4 1.4 0 0 1 1.4 -1.4 h4.2 a1.4 1.4 0 0 1 1.4 1.4 v9 a1.4 1.4 0 0 1 -1.4 1.4 h-4.2 a1.4 1.4 0 0 1 -1.4 -1.4 Z', stroke: O, color: '#23262E', dot: [30.5, 33.6, 1.7, '#F9A8D4'] },
  headphones: { acc: 'M7 17 a2.6 2.6 0 0 1 2.6 -2.6 h1 v7.6 h-1 a2.6 2.6 0 0 1 -2.6 -2.6 Z M33 17 a2.6 2.6 0 0 0 -2.6 -2.6 h-1 v7.6 h1 a2.6 2.6 0 0 0 2.6 -2.6 Z', stroke: 'M9.6 16 Q9.6 4.8 20 4.8 Q30.4 4.8 30.4 16', color: '#312A45', dot: [0, 0, 0, 'none'] },
  clipboard: { acc: 'M25.4 30.6 h9.2 v10.6 h-9.2 Z', stroke: 'M27.6 33.6 h4.8 M27.6 36.4 h4.8', color: '#F3EBD8', dot: [30, 30.4, 1.4, '#8B7A57'] },
  none: { acc: O, stroke: O, color: 'none', dot: [0, 0, 0, 'none'] },
}

interface ActLayers {
  /** true — мягкое «дыхание» (ga-npc-act-soft), false — короткая вспышка (ga-npc-act). */
  soft: boolean
  halo: string; haloFill: string; haloOp: number
  body: string; bodyFill: string; bodyStroke: string; bodyW: number
  line: string; lineStroke: string; lineW: number
  mark: string; markFill: string
}

const r2 = (v: number) => Math.round(v * 100) / 100
const circ = (cx: number, cy: number, r: number) =>
  'M' + (cx - r) + ' ' + cy + ' a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0 a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0 Z'
/** Четырёхлучевая звёздочка. */
const sparkle = (cx: number, cy: number, R: number, r: number) => {
  const p: [number, number][] = [[0, -R], [r, -r], [R, 0], [r, r], [0, R], [-r, r], [-R, 0], [-r, -r]]
  return 'M' + p.map((a) => r2(cx + a[0]) + ' ' + r2(cy + a[1])).join(' L') + ' Z'
}
/** Восьмилучевая вспышка: длинные лучи по осям, короткие по диагоналям. */
const flash = (cx: number, cy: number, R1: number, R2: number, r: number) => {
  const pts: string[] = []
  for (let i = 0; i < 16; i++) {
    const a = (-90 + i * 22.5) * Math.PI / 180, rr = i % 2 ? r : (i % 4 ? R2 : R1)
    pts.push(r2(cx + rr * Math.cos(a)) + ' ' + r2(cy + rr * Math.sin(a)))
  }
  return 'M' + pts.join(' L') + ' Z'
}
const PHONE = 'M27 29.5 a1.4 1.4 0 0 1 1.4 -1.4 h4.2 a1.4 1.4 0 0 1 1.4 1.4 v9 a1.4 1.4 0 0 1 -1.4 1.4 h-4.2 a1.4 1.4 0 0 1 -1.4 -1.4 Z'
const NOTE = 'M30.96 9.9 a1.75 1.3 -20 1 1 3.29 -1.2 a1.75 1.3 -20 1 1 -3.29 1.2 Z M33.35 8.8 V3.9 L38.85 2.5 V7.4 h-0.9 V4.1 L34.25 5 V8.8 Z M35.56 8.5 a1.75 1.3 -20 1 1 3.29 -1.2 a1.75 1.3 -20 1 1 -3.29 1.2 Z'

// «Работа по роли» — слот поверх вещи в руках. Четыре слоя: ореол (evenodd — может быть кольцом),
// тело (заливка+обводка), линия (только обводка), метка (заливка). Неиспользуемый слой — 'M0 0'.
const ACT: Record<'camera' | 'phone' | 'headphones' | 'talk' | 'clipboard' | 'none', ActLayers> = {
  // видеограф: вспышка у объектива
  camera: {
    soft: false,
    halo: circ(30.2, 35, 5), haloFill: '#FEF3C7', haloOp: 0.55,
    body: flash(30.2, 35, 6.8, 3.6, 1.2), bodyFill: '#FFFFFF', bodyStroke: '#F59E0B', bodyW: 0.55,
    line: O, lineStroke: 'none', lineW: 0,
    mark: circ(30.2, 35, 2.2), markFill: '#FFFFFF',
  },
  // СММ: светится экран телефона, на экране — сердечко
  phone: {
    soft: true,
    halo: 'M28.2 26 h4.6 a3.6 3.6 0 0 1 3.6 3.6 v8.8 a3.6 3.6 0 0 1 -3.6 3.6 h-4.6 a3.6 3.6 0 0 1 -3.6 -3.6 v-8.8 a3.6 3.6 0 0 1 3.6 -3.6 Z ' + PHONE, haloFill: '#F9A8D4', haloOp: 0.5,
    body: 'M28.9 29.3 h3.2 a0.8 0.8 0 0 1 0.8 0.8 v7.2 a0.8 0.8 0 0 1 -0.8 0.8 h-3.2 a0.8 0.8 0 0 1 -0.8 -0.8 v-7.2 a0.8 0.8 0 0 1 0.8 -0.8 Z', bodyFill: '#FDF2F8', bodyStroke: 'none', bodyW: 0,
    line: O, lineStroke: 'none', lineW: 0,
    mark: 'M30.5 35.3 c-0.3 -0.25 -1.75 -1.25 -1.75 -2.35 a0.88 0.88 0 0 1 1.75 -0.3 a0.88 0.88 0 0 1 1.75 0.3 c0 1.1 -1.45 2.1 -1.75 2.35 Z', markFill: '#EC4899',
  },
  // монтажёр: нота над наушниками (светлая нота с тёмным контуром — видна на любой земле)
  headphones: {
    soft: false,
    halo: O, haloFill: 'none', haloOp: 0,
    body: NOTE, bodyFill: '#1E1B4B', bodyStroke: '#1E1B4B', bodyW: 1.5,
    line: O, lineStroke: 'none', lineW: 0,
    mark: NOTE, markFill: '#C4B5FD',
  },
  // продажник: облачко «…» у лица
  talk: {
    soft: false,
    halo: O, haloFill: 'none', haloOp: 0,
    body: 'M32.6 2.6 H36.6 A3 3 0 0 1 39.6 5.6 V7.2 A3 3 0 0 1 36.6 10.2 H34.6 L30 13.4 L32.6 10.2 A3 3 0 0 1 29.6 7.2 V5.6 A3 3 0 0 1 32.6 2.6 Z', bodyFill: '#FFFFFF', bodyStroke: '#1B1F27', bodyW: 0.8,
    line: O, lineStroke: 'none', lineW: 0,
    mark: circ(32.1, 6.4, 1) + ' ' + circ(34.6, 6.4, 1) + ' ' + circ(37.1, 6.4, 1), markFill: '#1B1F27',
  },
  // менеджер: зелёная галочка на планшете
  clipboard: {
    soft: false,
    halo: O, haloFill: 'none', haloOp: 0,
    body: O, bodyFill: 'none', bodyStroke: 'none', bodyW: 0,
    line: 'M27 36.2 L29.4 38.8 L34.4 32.4', lineStroke: '#16A34A', lineW: 2.1,
    mark: O, markFill: 'none',
  },
  // без вещи в руках: рабочая искорка у руки
  none: {
    soft: true,
    halo: circ(34.4, 32.2, 3.4), haloFill: '#FDE68A', haloOp: 0.35,
    body: sparkle(34.4, 32.2, 3.9, 0.95) + ' ' + sparkle(37.6, 26.9, 2, 0.55), bodyFill: '#FDE68A', bodyStroke: '#B45309', bodyW: 0.5,
    line: O, lineStroke: 'none', lineW: 0,
    mark: O, markFill: 'none',
  },
}

const TIE = 'M18.6 28.4 h2.8 l0.9 2.6 l-2.3 7.6 l-2.3 -7.6 Z'

/** Внешность по умолчанию (как в макете): видеограф в кепке. */
export const DEFAULT_LOOK: NpcLook & { name: string } = {
  skin: '#E0AC83', hair: '#2F3A4A', hairStyle: 'cap', shirt: '#2DD4BF', pants: '#2B3445', acc: 'camera', tie: false, name: 'Персонаж',
}

/** Перенос renderVals() макета: всё, что подставляется в разметку. */
export function npcArtVals(props: NpcArtProps) {
  const L = props.look || DEFAULT_LOOK
  const hs = HAIR[L.hairStyle] || HAIR.short
  const accKey: AccKey = ACC[L.acc] && L.acc !== 'none' ? L.acc : 'none'
  const ac = ACC[accKey]
  const size = props.size ?? 60
  const bob = !!props.bob, walk = !!props.walk, act = !!props.act, work = !!props.work
  // вещь в руках важнее галстука; без вещи галстук = продажник («…»), иначе — искорка
  const A = ACT[accKey !== 'none' ? accKey : (L.tie ? 'talk' : 'none')]
  // delay страницы → отрицательная фаза для шагов и работы: движение идёт сразу, без застывшего кадра при загрузке
  const delay = typeof props.delay === 'number' ? props.delay + 's' : (props.delay ?? '0s')
  const dl = String(delay).trim()
  let dn = parseFloat(dl)
  if (/ms$/.test(dl)) dn = dn / 1000
  const phase = dn > 0 ? '-' + (Math.round(dn * 1000) / 1000) + 's' : '0s'
  return {
    w: Math.round(size * 40 / 52), h: size,
    // в макете — только look.name; запасное «Персонаж», как у старого Npc, чтобы у role="img" всегда было имя
    label: props.label ?? (L as { name?: string }).name ?? 'Персонаж',
    rootClass: [bob ? 'ga-npc-bob' : '', walk ? 'ga-npc-walk' : '', work && !walk ? 'ga-npc-work' : ''].join(' ').trim(),
    delay, phase,
    skin: L.skin, hair: L.hair, shirt: L.shirt, pants: L.pants || '#2B3445',
    hairBack: hs.back, hairFront: hs.front,
    tie: L.tie ? TIE : O,
    acc: ac.acc, accStroke: ac.stroke, accColor: ac.color,
    accStrokeColor: accKey === 'clipboard' ? '#8B7A57' : ac.color,
    accStrokeW: accKey === 'clipboard' ? 1.2 : 2.2,
    dotX: ac.dot[0], dotY: ac.dot[1], dotR: ac.dot[2], dotColor: ac.dot[3],
    actClass: act ? (A.soft ? 'ga-npc-act-soft' : 'ga-npc-act') : '',
    act: act ? A : null,
  }
}

function NpcArt(props: NpcArtProps) {
  const { look, size, bob, walk, act, work, delay, label } = props
  // Персонажей на карте десятки: рисунок пересчитывается только при смене пропсов.
  const v = useMemo(() => npcArtVals({ look, size, bob, walk, act, work, delay, label }), [look, size, bob, walk, act, work, delay, label])
  const cls = [v.rootClass, props.className].filter(Boolean).join(' ') || undefined
  return (
    <svg
      role="img"
      aria-label={v.label}
      className={cls}
      width={v.w}
      height={v.h}
      viewBox="0 0 40 52"
      style={{ display: 'block', overflow: 'visible', animationDelay: v.delay, ...props.style }}
    >
      <ellipse cx="20" cy="49.6" rx="11" ry="2.4" fill="#000000" opacity="0.28" />
      {v.hairBack !== O && <path d={v.hairBack} fill={v.hair} />}
      <rect className="ga-npc-leg-a" x="13.4" y="40" width="5.2" height="9" rx="2.3" fill={v.pants} style={{ animationDelay: v.phase }} />
      <rect className="ga-npc-leg-b" x="21.4" y="40" width="5.2" height="9" rx="2.3" fill={v.pants} style={{ animationDelay: v.phase }} />
      <path d="M9.4 42.5 Q9.4 28 20 28 Q30.6 28 30.6 42.5 Z" fill={v.shirt} />
      {v.tie !== O && <path d={v.tie} fill="#E11D48" />}
      <circle className="ga-npc-hand-a" cx="9.9" cy="37.4" r="2.6" fill={v.skin} style={{ animationDelay: v.phase }} />
      <circle className="ga-npc-hand-b" cx="30.1" cy="37.4" r="2.6" fill={v.skin} style={{ animationDelay: v.phase }} />
      <circle cx="20" cy="18" r="10.6" fill={v.skin} />
      <path d={v.hairFront} fill={v.hair} />
      <circle cx="16.2" cy="19.6" r="1.45" fill="#1B1F27" />
      <circle cx="23.8" cy="19.6" r="1.45" fill="#1B1F27" />
      <circle cx="16.7" cy="19.1" r="0.45" fill="#FFFFFF" />
      <circle cx="24.3" cy="19.1" r="0.45" fill="#FFFFFF" />
      <ellipse cx="13.8" cy="23" rx="1.9" ry="1.1" fill="#FF8A8A" opacity="0.45" />
      <ellipse cx="26.2" cy="23" rx="1.9" ry="1.1" fill="#FF8A8A" opacity="0.45" />
      <path d="M17.6 23.7 Q20 25.7 22.4 23.7" fill="none" stroke="#1B1F27" strokeWidth="1.1" strokeLinecap="round" />
      {v.acc !== O && <path d={v.acc} fill={v.accColor} />}
      {v.accStroke !== O && (
        <path d={v.accStroke} fill="none" stroke={v.accStrokeColor} strokeWidth={v.accStrokeW} strokeLinecap="round" />
      )}
      {v.dotR > 0 && <circle cx={v.dotX} cy={v.dotY} r={v.dotR} fill={v.dotColor} />}
      {v.act && (
        <g className={v.actClass} style={{ animationDelay: v.phase }}>
          {v.act.halo !== O && <path d={v.act.halo} fill={v.act.haloFill} fillOpacity={v.act.haloOp} fillRule="evenodd" />}
          {v.act.body !== O && (
            <path d={v.act.body} fill={v.act.bodyFill} stroke={v.act.bodyStroke} strokeWidth={v.act.bodyW} strokeLinejoin="round" />
          )}
          {v.act.line !== O && (
            <path d={v.act.line} fill="none" stroke={v.act.lineStroke} strokeWidth={v.act.lineW} strokeLinecap="round" strokeLinejoin="round" />
          )}
          {v.act.mark !== O && <path d={v.act.mark} fill={v.act.markFill} />}
        </g>
      )}
    </svg>
  )
}

export default memo(NpcArt)
