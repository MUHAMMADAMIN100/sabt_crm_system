// «Город бизнеса» по макету (04.12.2026): данные шапки и панелей — перенос renderVals() из
// Town.dc.html / MobileTown.dc.html (ресурсы, ближайшее улучшение, «Главный ход», свободные,
// команда, путь стартапа). Чистые функции, без React. Числа — только из compute() (задачи CRM).
import { compute, type ComputeResult, type GameTeamMember, type TownCalc, type WorkerCalc, type BuildingCalc } from '@/lib/game/compute'
import type { Presence } from '@/components/game/PresenceDot'
import type { BuildingKind, Job, NpcLook, Town, TownBuilding, WorldView } from '@/types/game'
import { STARTUP_PATH, startupStep } from '../../town/townLib'

/** Город с задачами (как WorldView.towns); без jobs — людей у зданий нет. */
export type DesignTown = Town & { jobs?: Job[] }

/** Человек команды — WorldView.team (role / roleLabel / statusText — по желанию). */
export type TownPerson = Pick<WorldView['team'][number], 'id' | 'name' | 'presence' | 'look' | 'gender'>
  & Partial<Pick<WorldView['team'][number], 'role' | 'roleLabel' | 'statusText'>>

export type PickKind = 'building' | 'npc' | 'hall'
export type PickFn = (kind: PickKind, id: string, el: HTMLElement) => void

/** Иконки макета (пути для viewBox 0 0 24 24). */
export const ICON = {
  up: 'M12 19V5 M5 12l7-7 7 7',
  warn: 'M12 3 2 20h20z M12 10v4 M12 17h.01',
  dot: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
  user: 'M10 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M3 21v-1a7 7 0 0 1 14 0v1 M19 8v6 M16 11h6',
  addUser: 'M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M2 21v-1a6 6 0 0 1 12 0v1 M19 8v6 M16 11h6',
  castle: 'M3 21h18 M5 21V9l3 2V7l4-3 4 3v4l3-2v12 M10 21v-4h4v4',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 11.5v1',
  tasks: 'M9 2h6v4H9z M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 14l2 2 4-4',
  list: 'M9 6h11 M9 12h11 M9 18h11 M4 6h.01 M4 12h.01 M4 18h.01',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  idle: 'M10 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M3 21v-1a7 7 0 0 1 14 0v1 M17 3h4l-4 4h4',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  flag: 'M5 21V4 M5 4h12l-2 4 2 4H5',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  fit: 'M8 3H5a2 2 0 0 0-2 2v3 M21 8V5a2 2 0 0 0-2-2h-3 M3 16v3a2 2 0 0 0 2 2h3 M16 21h3a2 2 0 0 0 2-2v-3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  ring: 'M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  chevron: 'm6 9 6 6 6-6',
} as const

/** Тип здания: название и что в нём (KIND макета). */
export const KIND: Record<BuildingKind, [string, string]> = {
  post: ['Почта', 'заявки'], office: ['Офис', 'договоры и сметы'], library: ['Библиотека', 'планы'],
  studio: ['Студия', 'съёмка'], workshop: ['Мастерская', 'монтаж и дизайн'], tower: ['Башня вещания', 'публикация'],
  archive: ['Склад', 'отчёты и сдача'], crossroad: ['Развилка', 'решение «да / нет»'], bank: ['Банк', 'оплаты'],
  lab: ['Лаборатория', 'разработка'], hall: ['Ратуша', 'цель месяца'],
}
export const kindName = (k: BuildingKind | string): string => (KIND as Record<string, [string, string]>)[k]?.[0] ?? 'Здание'

/** Какие здания подходят роли («Главный ход» ведёт человека туда, где он полезнее). */
const ROLE_KINDS: Record<string, BuildingKind[]> = {
  'видеограф': ['studio', 'tower'], 'смм-специалист': ['tower', 'library'], 'монтажёр-дизайнер': ['workshop', 'lab'],
  'монтажёр': ['workshop'], 'дизайнер': ['workshop', 'lab'], 'мп по продажам': ['office', 'post', 'crossroad'],
  'менеджер по продажам': ['office', 'post', 'crossroad'], 'менеджер по клиентам': ['bank', 'crossroad', 'office', 'post'],
  'разработчик': ['lab'], 'кастинг-менеджер': ['library', 'studio', 'post'],
}

/** Путь стартапа (WorldView.startupPath) — если страница не передала свой. Как у сервера. */
export const DEFAULT_STARTUP_PATH = STARTUP_PATH

export const PRESENCE_WORD: Record<Presence, string> = {
  working: 'на работе', break: 'перерыв', away: 'дома', off: 'выходной', vacation: 'в отпуске',
}

/** Число из ответа сервера (numeric приходит строкой, бывает «1,5»). */
export function num(v: unknown): number {
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
export const fmtNum = (v: unknown): string => nf.format(num(v))

/** Роль строчными для подписей («видеограф»), аббревиатуры не трогаем («СММ-специалист»). */
export function lowerRole(r: string | null | undefined): string {
  const s = String(r || '')
  return s.length > 1 && s.charAt(1) !== s.charAt(1).toUpperCase() ? s.charAt(0).toLowerCase() + s.slice(1) : s
}
/** Винительный падеж имени: «Закрепить Мадину». */
export function accusative(n: string): string {
  const l = n.slice(-1)
  if (l === 'а') return n.slice(0, -1) + 'у'
  if (l === 'я') return n.slice(0, -1) + 'ю'
  if (l === 'й') return n.slice(0, -1) + 'я'
  return n + 'а'
}

/** Расчёт города: из общего compute() по всем бизнесам (точные очереди) или по одному городу. */
export function resolveCalc(town: DesignTown, people: TownPerson[], calc?: ComputeResult | null): { R: ComputeResult; tc: TownCalc } {
  const fromWorld = calc?.towns.find(t => t.t.id === town.id)
  if (calc && fromWorld) return { R: calc, tc: fromWorld }
  const team: GameTeamMember[] = people.map(p => ({
    id: p.id, name: p.name, role: p.role ?? '', roleLabel: p.roleLabel ?? '', gender: p.gender, look: p.look,
    presence: p.presence, statusText: p.statusText ?? null,
  }))
  const R = compute(team, [{ ...town, jobs: town.jobs ?? [] }])
  return { R, tc: R.towns[0] }
}

/** Здание без расчёта (новое, ещё не в compute): никто не работает. */
export function bareCalc(b: TownBuilding): BuildingCalc {
  const fact = num(b.fact), plan = num(b.plan), remaining = Math.max(0, plan - fact)
  return {
    b, jobs: [], state: remaining === 0 ? 'ready' : 'idle', eta: null, etaShort: '', etaDay: '',
    etaText: remaining === 0 ? 'можно улучшить' : '', pct: plan ? Math.min(100, Math.round(fact / plan * 100)) : 0,
    remaining, after: Math.min(fact, plan), missing: remaining, lateN: 0, lit: false,
  }
}

/** Здания города (позиции — из town, состояние — из расчёта). */
export function townBuildings(town: DesignTown, tc: TownCalc): BuildingCalc[] {
  const by = new Map(tc.buildings.map(x => [x.b.id, x]))
  return town.buildings.map(b => {
    const x = by.get(b.id)
    return x ? { ...x, b } : bareCalc(b)
  })
}

// ---------------------------------------------------------------------------------------------
export interface ResItem {
  key: 'level' | 'plan' | 'jobs' | 'late' | 'people'
  label: string
  /** Подпись на телефоне. */
  short: string
  value: string
  /** Иконка на компьютере и на телефоне. */
  d: string
  dm: string
  tint: string
  color: string
  valColor: string
  /** % для полоски (только «план»). */
  bar: number | null
}

export interface MoveModel {
  text: string
  sub: string
  btn: string
  tone: 'gold' | 'tip'
  npc: { look: NpcLook; name: string } | null
  /** assign — закрепить человека, upgrade — улучшить, show — показать здание. */
  action: 'assign' | 'upgrade' | 'show'
  buildingId: string
  userId: string | null
}

export interface TeamRow {
  id: string
  name: string
  gender: 'm' | 'f'
  look: NpcLook
  presence: Presence
  statusText: string | null
  roleLabel: string
  free: boolean
  late: boolean
  /** Работает в этом городе (есть задачи здесь или в команде бизнеса). */
  here: boolean
  hours: number
  loadPct: number
  loadColor: string
  queue: string
  queueColor: string
  day: string
  chips: { color: string; text: string; name: string }[]
  bubble: 'zzz' | '!' | null
  aria: string
}

export interface PathModel {
  title: string
  sub: string
  now: string
  next: string
  aria: string
  steps: { name: string; state: 'done' | 'now' | 'todo' }[]
}

export interface HudModel {
  id: string
  name: string
  kind: Town['kind']
  color: string
  goal: string
  goalHead: string
  goalText: string
  res: ResItem[]
  next: { id: string; name: string; text: string; day: string } | null
  /** Подпись, когда улучшений в очереди нет. */
  nextEmpty: string
  path: PathModel | null
  move: MoveModel | null
  /** Свободные (без задач и не в отпуске / не выходной) — «Свободные рабочие». */
  frees: TeamRow[]
  team: TeamRow[]
  teamLate: number
  counts: { buildings: number; idle: number; ready: number; eta: number; short: number; people: number; jobs: number; late: number }
}

export interface HudInput {
  town: DesignTown
  tc: TownCalc
  R: ComputeResult
  people: TownPerson[]
  startupPath?: string[] | null
}

/** Свободные люди: в команде игры, без задач в работе, не в отпуске и не на выходном. Одна функция
 *  для «заняты / свободны» во всех форматах города бизнеса (v3.1, тест: «Город» 2 / 3, «Схема» 2 / 5). */
export function freeWorkers<W extends { id: string; free: boolean }>(workers: W[], people: { id: string; presence?: string | null }[]): W[] {
  const pres = new Map(people.map(p => [p.id, p.presence ?? null]))
  return workers.filter(w => w.free && pres.has(w.id) && pres.get(w.id) !== 'vacation' && pres.get(w.id) !== 'off')
}

export function buildHud({ town: T, tc: CT, R, people, startupPath }: HudInput): HudModel {
  const person = new Map(people.map(p => [p.id, p]))
  const workers: WorkerCalc[] = R.workers.filter(w => person.has(w.id))
  const bs = townBuildings(T, CT)
  const jobsHere = new Set((T.jobs ?? []).map(j => j.npc))
  const inTeam = new Set(T.team ?? [])
  const isF = (id: string) => person.get(id)?.gender === 'f'

  // ---- команда ----
  const rowOf = (w: WorkerCalc): TeamRow => {
    const p = person.get(w.id)!
    const presence = p.presence
    const role = p.roleLabel || w.roleLabel || ''
    return {
      id: w.id, name: w.name, gender: p.gender, look: p.look, presence, statusText: p.statusText ?? null, roleLabel: role,
      free: w.free, late: w.late, here: jobsHere.has(w.id) || inTeam.has(w.id), hours: w.hours,
      loadPct: Math.min(100, Math.round(w.hours / 40 * 100)),
      loadColor: w.late ? 'var(--gt-late)' : w.free ? 'var(--gt-track)' : 'var(--gt-work)',
      queue: w.queueText, queueColor: w.free ? 'var(--gt-ok)' : w.late ? 'var(--gt-late)' : 'var(--gt-text)',
      day: w.free ? 'можно дать задачу' : 'освободится ' + w.freeDay,
      chips: w.multi ? w.towns.map(t => ({ color: t.color, text: t.text, name: t.name })) : [],
      bubble: w.free ? 'zzz' : w.late ? '!' : null,
      // только имя, без должности (правило владельца); roleLabel — лишь для «Главного хода»
      aria: [w.name, PRESENCE_WORD[presence] ?? '', w.queueText, w.free ? '' : 'освободится ' + w.freeDay, w.late ? 'есть просрочка' : '']
        .filter(Boolean).join(', '),
    }
  }
  const all = workers.map(rowOf)
  const rank = (r: TeamRow) => (r.here ? 0 : r.free ? 1 : 2)
  const team = all.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(x => x.r)
  const freeIds = new Set(freeWorkers(workers, people).map(w => w.id))
  const frees = team.filter(r => freeIds.has(r.id))

  // ---- ресурсы (полоса под шапкой) ----
  const planLabel = T.kind !== 'agency' ? 'план этапа' : 'план месяца'
  const res: ResItem[] = [
    { key: 'level', label: 'уровень города', short: 'уровень', value: String(CT.level), d: ICON.castle, dm: ICON.star, tint: 'var(--gt-gold-soft)', color: 'var(--gt-gold-text)', valColor: 'var(--gt-text)', bar: null },
    { key: 'plan', label: planLabel, short: 'план', value: CT.planPct + '%', d: ICON.target, dm: ICON.target, tint: 'var(--gt-ok-soft)', color: 'var(--gt-ok)', valColor: 'var(--gt-text)', bar: CT.planPct },
    { key: 'jobs', label: 'в работе', short: 'в работе', value: String(CT.jobs), d: ICON.tasks, dm: ICON.list, tint: 'var(--gt-tip-bg)', color: 'var(--gt-work)', valColor: 'var(--gt-text)', bar: null },
    { key: 'late', label: 'просрочено', short: 'просрочено', value: String(CT.late), d: ICON.clock, dm: ICON.clock, tint: 'var(--gt-gold-soft)', color: 'var(--gt-late)', valColor: CT.late ? 'var(--gt-late)' : 'var(--gt-text)', bar: null },
    { key: 'people', label: 'заняты / свободны', short: 'заняты', value: CT.people + ' / ' + frees.length, d: ICON.people, dm: ICON.people, tint: 'var(--gt-tip-bg)', color: 'var(--gt-accent-text)', valColor: 'var(--gt-text)', bar: null },
  ]

  // ---- путь стартапа (Namo, Sabt, Samad): Идея → … → Рост ----
  let path: PathModel | null = null
  if (T.kind !== 'agency') {
    const P = startupPath && startupPath.length ? startupPath : DEFAULT_STARTUP_PATH
    // стадия не на пути (-1) — ни один шаг не горит, в подписи — стадия как есть
    const nowIdx = startupStep(T.stage, P)
    const steps = P.map((name, k) => ({ name, state: (k < nowIdx ? 'done' : k === nowIdx ? 'now' : 'todo') as PathModel['steps'][number]['state'] }))
    path = {
      title: 'Путь ' + T.name,
      sub: nowIdx >= 0
        ? 'шаг ' + (nowIdx + 1) + ' из ' + P.length + (T.stage && T.stage !== P[nowIdx] ? ' · ' + T.stage : '')
        : T.stage || '',
      now: nowIdx >= 0 ? P[nowIdx] : T.stage || '',
      next: nowIdx >= 0 && nowIdx + 1 < P.length ? '→ ' + P[nowIdx + 1] : '',
      aria: 'Путь ' + T.name + ': ' + steps.map(s => s.name + (s.state === 'now' ? ' (сейчас)' : s.state === 'done' ? ' (пройдено)' : '')).join(', '),
      steps,
    }
  }

  // ---- «Главный ход»: один лучший следующий шаг ----
  const bestFor = (w: TeamRow | null, list: BuildingCalc[]): BuildingCalc | null => {
    const ks = w ? ROLE_KINDS[w.roleLabel.trim().toLowerCase()] ?? [] : []
    return list.find(x => ks.includes(x.b.type)) ?? list[0] ?? null
  }
  const idleList = bs.filter(x => x.state === 'idle')
  const needList = idleList.concat(bs.filter(x => x.state === 'short'))
  const readyList = bs.filter(x => x.state === 'ready' && (num(x.b.level) || 1) < 5)
  const fw0 = frees[0] ?? null
  let move: MoveModel | null = null
  if (T.kind === 'startup' && idleList.length) {
    const tgt = bestFor(fw0, idleList)!
    move = {
      text: T.name + ' без людей',
      sub: idleList.length + ' из ' + bs.length + ' пусто',
      btn: fw0 ? 'Закрепить ' + accusative(fw0.name) : 'Показать «' + tgt.b.name + '»',
      tone: 'gold', npc: fw0 ? { look: fw0.look, name: fw0.name } : null,
      action: fw0 ? 'assign' : 'show', buildingId: tgt.b.id, userId: fw0?.id ?? null,
    }
  } else if (fw0 && needList.length) {
    const nx = bestFor(fw0, needList)!
    move = {
      text: (isF(fw0.id) ? 'Свободна ' : 'Свободен ') + fw0.name,
      sub: '', btn: 'Закрепить за «' + nx.b.name + '»', tone: 'tip', npc: { look: fw0.look, name: fw0.name },
      action: 'assign', buildingId: nx.b.id, userId: fw0.id,
    }
  } else if (readyList.length) {
    const rx = readyList[0]
    move = {
      text: '«' + rx.b.name + '» можно улучшить', sub: fmtNum(rx.b.fact) + ' из ' + fmtNum(rx.b.plan) + ' ' + rx.b.unit,
      btn: 'Улучшить', tone: 'gold', npc: null, action: 'upgrade', buildingId: rx.b.id, userId: null,
    }
  }

  const goal = String(T.goal || ''), ci = goal.indexOf(':')
  const nxt = CT.next
  return {
    id: T.id, name: T.name, kind: T.kind, color: T.color || '#FBBF24', goal,
    goalHead: ci > 0 ? goal.slice(0, ci) : 'Цель месяца',
    goalText: ci > 0 ? goal.slice(ci + 1).trim() : goal,
    res,
    next: nxt ? { id: nxt.id, name: nxt.name, text: nxt.text, day: nxt.day } : null,
    nextEmpty: CT.idle ? 'нужны люди' : 'пока нет',
    path, move, frees, team,
    teamLate: team.filter(r => r.late).length,
    counts: {
      buildings: bs.length, idle: idleList.length, ready: bs.filter(x => x.state === 'ready').length,
      eta: bs.filter(x => x.state === 'eta').length, short: bs.filter(x => x.state === 'short').length,
      people: CT.people, jobs: CT.jobs, late: CT.late,
    },
  }
}
