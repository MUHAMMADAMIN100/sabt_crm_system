/**
 * «Игра» (04.12.2026): «через сколько улучшится» — перенос compute(team, towns) из макета
 * (biz-tools/world-methods.js) в TypeScript, GAME_SPEC §5.
 *
 * Очередь каждого человека — по ВСЕМ бизнесам сразу: сначала просроченное, дальше по порядку
 * бизнесов и задач. Для каждой задачи — когда закончится; для каждого здания — когда «сделано»
 * дойдёт до «плана» (работа задачи добавляет её units). Рабочий день = 8 ч.
 * Расчёт чистый: ничего не хранит и не меняет, числа берутся из ответа /game/world (задачи CRM).
 */
import type { Job, NpcLook, Town, TownBuilding, WorldView } from '@/types/game'

/** Часов в рабочем дне. */
export const WORK_DAY_HOURS = 8

/** Душанбе — UTC+5 круглый год (как lib/ceo.ts). */
const TZ_MS = 5 * 3600 * 1000
/** Короткие месяцы, как в макете («6 дек»). */
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

/** Число из ответа сервера: numeric из Postgres приходит строкой, бывает и «1,5». */
const num = (v: unknown): number => {
  const n = parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** «сейчас» / «4 ч» / «1 дн 2 ч» / «3 дн» — часы работы (H часов = 1 день). */
export function fmtHours(h: number, H = WORK_DAY_HOURS): string {
  const hh = Math.round(h)
  if (hh <= 0) return 'сейчас'
  if (hh <= H) return hh + ' ч'
  const d = Math.floor(hh / H), r = hh % H
  return d + ' дн' + (r ? ' ' + r + ' ч' : '')
}

/**
 * В какой день закончится работа длиной h часов, если начать сегодня:
 * «сегодня» / «завтра» / «6 дек». Дни календарные (как в макете), счёт — по Душанбе.
 */
export function dayWord(h: number, now: Date = new Date(), H = WORK_DAY_HOURS): string {
  const off = Math.max(0, Math.ceil(h / H) - 1)
  if (off === 0) return 'сегодня'
  if (off === 1) return 'завтра'
  const d = new Date(now.getTime() + TZ_MS)
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() + off)
  return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]
}

/** Человек команды (WorldView.team). */
export type GameTeamMember = WorldView['team'][number]
/** Город вместе с задачами, привязанными к его зданиям. */
export type TownWithJobs = Town & { jobs: Job[] }

/** Задача в очереди человека. finish — через сколько часов закончится. */
export interface QueuedJob {
  job: Job
  townId: string
  townName: string
  finish: number
  finishText: string
  finishDay: string
}

export interface BuildingJob {
  job: Job
  finish: number
  finishText: string
  finishDay: string
}

/**
 * ready — план выполнен, можно улучшить; eta — люди закроют план, известно когда;
 * short — людей не хватает до плана («после работ: 32 из 36»); idle — нет людей.
 */
export type BuildingState = 'ready' | 'eta' | 'short' | 'idle'

export interface BuildingCalc {
  b: TownBuilding
  jobs: BuildingJob[]
  state: BuildingState
  /** Через сколько часов улучшится (только eta). */
  eta: number | null
  etaShort: string
  etaDay: string
  /** «можно улучшить» / «улучшится через 4 ч» / «после работ: 32 из 36» / «нет людей». */
  etaText: string
  pct: number
  remaining: number
  /** Сколько будет сделано после всех привязанных задач (не больше плана). */
  after: number
  missing: number
  lateN: number
  /** Свет в окнах — к зданию привязана хоть одна задача. */
  lit: boolean
}

export interface TownCalc {
  t: TownWithJobs
  buildings: BuildingCalc[]
  /** Сумма уровней зданий. */
  level: number
  /** Средний % плана по зданиям. */
  planPct: number
  late: number
  jobs: number
  /** Ближайшее улучшение в городе. */
  next: { id: string; name: string; eta: number; text: string; day: string } | null
  idle: number
  ready: number
  /** Сколько людей работает в городе. */
  people: number
}

export interface WorkerCalc {
  id: string
  name: string
  role: string
  roleLabel: string
  look: NpcLook
  hours: number
  free: boolean
  late: boolean
  /** «свободна» / «занят ещё 1 дн 6 ч». */
  queueText: string
  freeDay: string
  towns: { id: string; name: string; color: string; hours: number; text: string }[]
  /** Работает в нескольких бизнесах («мост»). */
  multi: boolean
  jobs: QueuedJob[]
}

export interface ComputeResult {
  towns: TownCalc[]
  workers: WorkerCalc[]
  fmt: (h: number) => string
  day: (h: number) => string
  H: number
}

export interface ComputeOptions {
  /** «Сегодня» для подписей дней (по умолчанию — сейчас). */
  now?: Date
  /** Часов в рабочем дне (по умолчанию 8). */
  hoursPerDay?: number
}

export function compute(team: GameTeamMember[], towns: TownWithJobs[], opts: ComputeOptions = {}): ComputeResult {
  const H = opts.hoursPerDay ?? WORK_DAY_HOURS
  const now = opts.now ?? new Date()
  const fmt = (h: number) => fmtHours(h, H)
  const day = (h: number) => dayWord(h, now, H)
  const hoursOf = (j: Job) => { const a = num(j.amount); return j.unit === 'd' ? a * H : a }

  const person: Record<string, { id: string; jobs: QueuedJob[]; hours: number; late: boolean; byTown: Record<string, number> }> = {}
  team.forEach((m) => { person[m.id] = { id: m.id, jobs: [], hours: 0, late: false, byTown: {} } })
  const all: { j: Job; town: TownWithJobs; order: number }[] = []
  towns.forEach((t, ti) => { (t.jobs || []).forEach((j, ji) => { all.push({ j, town: t, order: ti * 1000 + ji }) }) })
  all.sort((a, b) => ((b.j.late ? 1 : 0) - (a.j.late ? 1 : 0)) || (a.order - b.order))
  const finish: Record<string, number> = {}
  all.forEach((x) => {
    const p = person[x.j.npc]
    if (!p) return
    p.hours += hoursOf(x.j)
    finish[x.town.id + ':' + x.j.id] = p.hours
    p.jobs.push({ job: x.j, townId: x.town.id, townName: x.town.name, finish: p.hours, finishText: fmt(p.hours), finishDay: day(p.hours) })
    p.byTown[x.town.id] = (p.byTown[x.town.id] || 0) + hoursOf(x.j)
    if (x.j.late) p.late = true
  })

  const outTowns: TownCalc[] = towns.map((t) => {
    let lvl = 0, pctSum = 0, late = 0, idle = 0, ready = 0
    let next = null as TownCalc['next']
    const bs: BuildingCalc[] = t.buildings.map((b) => {
      const fact = num(b.fact), plan = num(b.plan)
      const jobs: BuildingJob[] = (t.jobs || []).filter((j) => j.b === b.id)
        .map((j) => { const f = finish[t.id + ':' + j.id] || 0; return { job: j, finish: f, finishText: fmt(f), finishDay: day(f) } })
        .sort((a, c) => a.finish - c.finish)
      const remaining = Math.max(0, plan - fact)
      let cum = 0, after = fact
      let eta = null as number | null
      for (const x of jobs) { cum += num(x.job.units); after = fact + cum; if (eta === null && cum >= remaining) eta = x.finish }
      const state: BuildingState = remaining === 0 ? 'ready' : jobs.length === 0 ? 'idle' : eta !== null ? 'eta' : 'short'
      const pct = plan ? Math.min(100, Math.round(fact / plan * 100)) : 0
      const lateN = jobs.filter((x) => x.job.late).length
      lvl += num(b.level); pctSum += plan ? Math.min(1, fact / plan) : 0; late += lateN
      if (state === 'idle') idle++
      if (state === 'ready') ready++
      const etaText = state === 'ready' ? 'можно улучшить'
        : state === 'eta' ? 'улучшится через ' + fmt(eta as number)
          : state === 'short' ? 'после работ: ' + Math.min(after, plan) + ' из ' + plan
            : 'нет людей'
      if (state === 'eta' && (!next || (eta as number) < next.eta)) next = { id: b.id, name: b.name, eta: eta as number, text: fmt(eta as number), day: day(eta as number) }
      return {
        b, jobs, state, eta,
        etaShort: state === 'eta' ? fmt(eta as number) : '', etaDay: state === 'eta' ? day(eta as number) : '',
        etaText, pct, remaining, after: Math.min(after, plan), missing: Math.max(0, plan - after), lateN, lit: jobs.length > 0,
      }
    })
    let people = 0
    Object.keys(person).forEach((k) => { if (person[k].byTown[t.id]) people++ })
    return {
      t, buildings: bs, level: lvl, planPct: Math.round(pctSum / Math.max(1, t.buildings.length) * 100),
      late, jobs: (t.jobs || []).length, next, idle, ready, people,
    }
  })

  const workers: WorkerCalc[] = team.map((m) => {
    const p = person[m.id]
    const byTown = towns.filter((t) => p.byTown[t.id]).map((t) => ({ id: t.id, name: t.name, color: t.color, hours: p.byTown[t.id], text: fmt(p.byTown[t.id]) }))
    const fem = m.gender === 'f'
    return {
      id: m.id, name: m.name, role: m.role, roleLabel: m.roleLabel, look: m.look, hours: p.hours, free: p.hours === 0, late: p.late,
      queueText: p.hours === 0 ? (fem ? 'свободна' : 'свободен') : (fem ? 'занята ещё ' : 'занят ещё ') + fmt(p.hours),
      freeDay: p.hours === 0 ? 'сейчас' : day(p.hours),
      towns: byTown, multi: byTown.length > 1, jobs: p.jobs,
    }
  })
  return { towns: outTowns, workers, fmt, day, H }
}

/**
 * Как рисовать здание (05.12.2026, «с нуля, дом строят сами»).
 * fromZero — бизнес-стройка (Namo, Sabt, Samad; town.kind !== 'agency'): ничего не сделано →
 * пустой участок; дом-продукт (mode 'level') растёт на уровень за каждое подтверждённое
 * улучшение; обычная цифра — уровень по доле плана (1–5). У WeBrand — уровень из карты.
 */
export function buildingLook(
  b: { fact: number; plan: number; level: number; mode?: 'count' | 'level' },
  fromZero: boolean,
): { empty: boolean; level: number } {
  if (!fromZero) return { empty: false, level: Math.max(1, Math.min(5, Math.round(Number(b.level) || 1))) }
  const fact = Math.max(0, Number(b.fact) || 0)
  if (fact <= 0) return { empty: true, level: 0 }
  if (b.mode === 'level') return { empty: false, level: Math.min(5, Math.ceil(fact)) }
  const share = b.plan > 0 ? fact / b.plan : 1
  return { empty: false, level: Math.max(1, Math.min(5, Math.ceil(share * 5))) }
}
