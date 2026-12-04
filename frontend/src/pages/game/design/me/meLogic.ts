/**
 * «Мой город» сотрудника — расчёты подписей и связей из макетов EmployeeTown / MobileEmployee
 * (renderVals → чистые функции). Все числа — из MyGameView (контракт types/game.ts);
 * то, чего в контракте нет (часы задач, «Командный квест», цели-здания), не выдумываем.
 */
import type { GamePerson, House, MyGameView, MyProjectTown, QuestTask } from '@/types/game'
import { plural } from '../../gameUi'

/** Что нажали на карте: дом-проект, персонаж, свой дом, здание бизнес-стройки ('build', id — buildKey). */
export type PickKind = 'house' | 'npc' | 'home' | 'build'
export type PickFn = (kind: PickKind, id: string, el: HTMLElement) => void

/** id здания бизнес-стройки для окошка: «бизнес:здание». */
export const buildKey = (townId: string, buildingId: string) => `${townId}:${buildingId}`

/** Найти здание бизнес-стройки по buildKey. */
export function findBuild(data: MyGameView, key: string): { town: MyProjectTown; b: MyProjectTown['buildings'][number] } | null {
  for (const town of data.projects ?? []) {
    for (const b of town.buildings) if (buildKey(town.townId, b.id) === key) return { town, b }
  }
  return null
}

/** Деньги в игре не показываем (п.15): единица «с.», «сомони», «$», «руб»… или выручка. */
const MONEY_RE = /сомон|somon|tjs|руб|rub|доллар|usd|евро|eur|тенге|\$|€|₽|деньг|выручк|revenue|сумм/
export function isMoneyUnit(u: string | null | undefined): boolean {
  const s = String(u || '').trim().toLowerCase().replace(/ё/g, 'е')
  return !!s && (/^(с|c)\.?$/.test(s) || MONEY_RE.test(s))
}
/** Здание бизнеса считает деньги (старое revenue или денежная единица) — цифр не показываем, только %. */
export const isMoneyBuild = (b: { source?: string | null; unit?: string | null }) => b.source === 'revenue' || isMoneyUnit(b.unit)
/** Норма продаж про деньги (выручка, сумма) — в игре её нет. */
export const isMoneyNorm = (n: { key: string; label: string }) => MONEY_RE.test(`${n.key} ${n.label}`.toLowerCase())
/** Нормы продаж без денежных. */
export const gameNorms = (norms: MyGameView['norms']) => (norms ?? []).filter(n => !isMoneyNorm(n))

/** Свой дом растёт с уровнем игрока (05.12.2026, сезон с нуля): 1 — фундамент, 2 — стены, 3+ — дом с крышей, 5+ — флаг. */
export function homeStage(level: number): 1 | 2 | 3 {
  const L = Math.trunc(Number(level) || 1)
  return L <= 1 ? 1 : L === 2 ? 2 : 3
}

/** Цвета домов-проектов (PAL макета телефона; первые шесть — COLORS макета компьютера). */
export const HOUSE_PAL = ['#2DD4BF', '#FB7185', '#60A5FA', '#A78BFA', '#FBBF24', '#4ADE80', '#F472B6', '#38BDF8']
export const houseColorAt = (i: number) => HOUSE_PAL[i % HOUSE_PAL.length]

/** Стадия стройки месяца по-русски (как в макете). */
export const STAGE_RU: Record<House['stage'], string> = { pit: 'котлован', foundation: 'фундамент', walls: 'стены', roof: 'крыша', done: 'готов' }

/** Имя без фамилии: «Мадина Каримова» → «Мадина». */
export function firstName(name: string): string {
  const s = String(name || '').trim()
  return s.split(/\s+/)[0] || s
}

export { plural }
export const days = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`

/** Дом — сделка (этажи = этапы воронки). */
export const isSales = (h: House) => h.kind === 'sales'

/** Этаж сделки (1…N) и сколько этажей всего. */
export function salesFloors(h: House): { floors: number; max: number } {
  const f = h.funnel || []
  if (!f.length) return { floors: Math.max(0, h.done), max: Math.max(1, h.plan) }
  const i = f.findIndex((x) => x.now)
  return { floors: i >= 0 ? i + 1 : f.filter((x) => x.done).length, max: f.length }
}

/** Просрочка у дома (флажок и «просрочка»). */
export const houseLate = (h: House) => h.state === 'late'
/** Риск у дома. */
export const houseRisk = (h: House) => !!h.risk || h.state === 'risk'

/** Цвет строки состояния дома (stColorOf макета). */
export function stateColor(h: House): string {
  return h.state === 'late' || h.state === 'risk' ? 'var(--gm-late)' : h.state === 'behind' ? 'var(--gm-gold-text)' : h.state === 'slow' ? 'var(--gm-muted)' : 'var(--gm-ok)'
}

/** Пилюля над табличкой дома: первый месяц / риск / просрочка. */
export function housePill(h: House): [string, string, string] | null {
  if (h.isNew) return ['первый месяц', 'var(--gm-accent)', '#FFFFFF']
  if (houseRisk(h)) return ['риск', 'var(--gm-late)', 'var(--gm-late-ink)']
  if (houseLate(h)) return ['просрочка', 'var(--gm-late)', 'var(--gm-late-ink)']
  return null
}

/** Подпись для скринридера: «Проект «Кофейня»: 7 из 40, стадия стены, идёт по графику…». */
export function houseAria(h: House): string {
  if (isSales(h)) {
    const s = salesFloors(h)
    return `Сделка «${h.name}»: этаж ${s.floors} из ${s.max}, ${h.stateText}${h.paceText ? ', ' + h.paceText : ''}${h.risk ? ', риск: ' + h.risk : ''}`
  }
  const months = h.isNew ? 'новый проект — первый месяц' : `месяцев подряд по плану: ${h.level || 0}`
  return `Проект «${h.name}»: ${h.done} из ${h.plan}, стадия ${STAGE_RU[h.stage]}, ${h.stateText}, ${h.paceText}, ${months}${h.risk ? ', риск: ' + h.risk : ''}`
}

/** Короткое имя проекта: «Магазин мебели — продление» → «Магазин мебели». */
export const houseShort = (n: string) => String(n).split(/ — | \(/)[0]

/**
 * К какому дому-проекту относится квест: по названию проекта задачи, иначе — как в макете
 * (houseOfTask): начало названия дома встречается в названии задачи.
 */
export function houseOfQuest(q: QuestTask, houses: House[]): House | null {
  const pn = String(q.projectName || '').trim().toLowerCase()
  if (pn) {
    const exact = houses.find((h) => h.name.trim().toLowerCase() === pn)
    if (exact) return exact
  }
  const title = String(q.title || '').toLowerCase()
  const stem = (s: string, n: number) => String(s || '').toLowerCase().split(/ — | \(|: /)[0].split(' ')[0].slice(0, n)
  for (const h of houses) {
    const st = stem(h.name, 6)
    if (st.length >= 3 && title.indexOf(st) >= 0) return h
  }
  return null
}

/** Открытая задача возврата серии (restore) — если она ещё не закрыта. */
export function restoreOpen(data: MyGameView): boolean {
  const r = data.restore
  return !!r && data.me.streak === 0 && data.quests.some((q) => q.taskId === r.taskId && !q.done)
}

/**
 * Главный ход: возврат серии → просроченное → указ основателя → по порядку
 * (макет телефона: nextQ; на компьютере — первая задача очереди).
 */
export function mainQuest(data: MyGameView): QuestTask | null {
  const open = data.quests.map((q, i) => ({ q, i })).filter((x) => !x.q.done)
  if (!open.length) return null
  if (restoreOpen(data)) {
    const r = open.find((x) => x.q.taskId === data.restore!.taskId)
    if (r) return r.q
  }
  open.sort((a, b) => ((b.q.late ? 1 : 0) - (a.q.late ? 1 : 0)) || ((b.q.fromFounder ? 1 : 0) - (a.q.fromFounder ? 1 : 0)) || (a.i - b.i))
  return open[0].q
}

/** Срок квеста: «просрочено» / «до 18:00» / «до 7 дек» / «без срока». */
export function questTime(q: QuestTask, now = new Date()): string {
  if (q.late) return 'просрочено'
  if (!q.deadline) return 'без срока'
  const d = new Date(q.deadline)
  if (Number.isNaN(d.getTime())) return 'без срока'
  const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  if (same) return 'до ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return 'до ' + d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')
}

/** «Что даст» задача (gainOf макета). */
export function questGain(q: QuestTask, data: MyGameView, house: House | null): string {
  const parts = ['+' + q.xp + ' опыта']
  if (restoreOpen(data) && data.restore && q.taskId === data.restore.taskId) parts.push('серия ' + days(data.me.bestStreak) + ' вернётся')
  if (house) parts.push('дом «' + houseShort(house.name) + '» растёт')
  if (q.fromFounder) parts.push('указ основателя')
  const left = data.quests.filter((x) => !x.done)
  if (!data.chestOpened && left.length === 1 && left[0].taskId === q.taskId) parts.push('откроет сундук')
  return parts.join(' · ')
}

/** Ссылка на задачу в CRM: «Сделано» закрывают там, игра ничего не закрывает за человека. */
export const taskLink = (taskId: string) => `/tasks/${taskId}`

const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
export const monthIn = (now = new Date()) => MONTHS_IN[now.getMonth()]
export const weekday = (now = new Date()) => WEEKDAYS[now.getDay()]

/** Время прихода из «Смен»: startedLabel или «09:12» из statusText. */
export function shiftTime(c: GamePerson['crm']): string {
  if (!c) return ''
  if (c.startedLabel) {
    const m = /(\d{1,2}:\d{2})/.exec(c.startedLabel)
    return m ? m[1] : c.startedLabel
  }
  const m = /(\d{1,2}:\d{2})/.exec(c.statusText || '')
  return m ? m[1] : ''
}

/** Поля смены для шапки (hud.shift* макета). */
export function shiftView(me: GamePerson, now = new Date()) {
  const c = me.crm
  if (!c) return null
  const t = shiftTime(c)
  const mood = c.mood
  const title = mood === 'vacation' ? 'В отпуске' : mood === 'absent' ? 'Смена не открыта' : t ? 'Пришли в ' + t : 'Смена'
  const chip = mood === 'late' ? '+' + (c.lateMin ?? 0) + ' мин' : mood === 'ok' && t ? 'вовремя' : ''
  const late = c.lateMonth ? `опозданий в ${monthIn(now)}: ${c.lateMonth}` : 'без опозданий'
  const kpi = c.kpiPct != null ? `KPI ${c.kpiPct}%` : ''
  return { title, chip, late: mood === 'late', sub: [kpi, late].filter(Boolean).join(' · '), time: t }
}

/** Подпись серии (sk макета). */
export function streakView(data: MyGameView) {
  const me = data.me
  const s30 = data.achievements.find((a) => a.id === 'streak-30')
  const need30 = s30 ? parseInt(s30.rule, 10) || 30 : 30
  const left30 = Math.max(0, need30 - me.streak)
  const award = s30 ? s30.name : 'Месяц без просрочек'
  // На экране — название и цифры; пояснение — в hint (title и aria-label), владелец 05.12.2026.
  if (restoreOpen(data) && data.restore) return { title: 'Серия на паузе', text: '', hint: data.restore.text, lit: false, restoreId: data.restore.taskId }
  if (me.streak > 0) return { title: 'Серия ' + days(me.streak), text: 'Лучшая — ' + me.bestStreak, hint: 'Дней без просрочек. До награды «' + award + '» ещё ' + days(left30), lit: true, restoreId: null }
  return { title: 'Серия 0', text: '', hint: 'Серия начнётся с первой задачи в срок. Каждые 5 дней без просрочек — бонус к опыту', lit: false, restoreId: null }
}

/** «до звания «Мастер контента» — ещё 2 уровня» / «у вас высшее звание». */
export function nextTitleText(me: GamePerson): string {
  const lv = me.level
  if (!lv.nextTitle) return 'у вас высшее звание'
  const n = lv.levelsToNextTitle ?? 1
  return `до звания «${lv.nextTitle}» — ещё ${n} ${plural(n, 'уровень', 'уровня', 'уровней')}`
}

/** Подпись под картой (legend макета). */
export function legendText(houses: House[]): string {
  const k = houses[0]?.kind
  if (k === 'sales') return 'Дом — это сделка: этажи — этапы от заявки до оплаты'
  if (k === 'shoots') return 'Каждый месяц дом строится заново по плану съёмок'
  if (k === 'edit') return 'Каждый месяц дом строится заново по плану монтажа'
  if (k === 'dev') return 'Дом — это проект: растёт по этапам разработки'
  if (k === 'tasks') return 'Дом — это проект: растёт с каждой закрытой задачей'
  return 'Каждый месяц дом строится заново по контент-плану'
}

/** «5 проектов, по графику 2» (housesSummary макета). */
export function housesSummary(houses: House[]): string {
  const sales = houses[0]?.kind === 'sales'
  const ok = houses.filter((h) => h.state === 'ok' || h.state === 'done').length
  return houses.length + (sales ? ' ' + plural(houses.length, 'сделка', 'сделки', 'сделок') : ' ' + plural(houses.length, 'проект', 'проекта', 'проектов')) + ', по графику ' + ok
}

/** Сколько нужно к сегодня (черта на полосе в списке проектов): план × день / дней в месяце. */
export function expectedPct(h: House, now = new Date()): number {
  if (isSales(h) || !h.plan) return 0
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  return Math.min(100, Math.round(Math.round(h.plan * now.getDate() / dim) / h.plan * 100))
}

/** Квест-подсказка «коммуналки» (uq макета): первая выключенная услуга. */
export type UtilKey = 'ai' | 'tg' | 'shift' | 'rest'
export const UTIL_ORDER: UtilKey[] = ['ai', 'tg', 'shift', 'rest']
export function firstUtilOff(me: GamePerson): UtilKey | null {
  for (const k of UTIL_ORDER) if (me.util[k] === false) return k
  return null
}

/** Опыт с прошлой недели: «на 30 больше, чем на прошлой». */
export function weekDeltaText(me: GamePerson): { text: string; up: boolean; down: boolean } {
  const d = me.weekXp - me.lastWeekXp
  return { text: d > 0 ? 'на ' + d + ' больше, чем на прошлой' : d < 0 ? 'на ' + (-d) + ' меньше, чем на прошлой' : 'как на прошлой неделе', up: d > 0, down: d < 0 }
}

/** Названия украшений из сундука. */
export const DECO_NAMES: Record<string, string> = { fountain: 'Фонтан', garden: 'Сад', lamps: 'Фонари', monument: 'Памятник' }

/** Тёмная ли тема CRM (для рисунков Building: night). */
export function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return true
  return document.documentElement.classList.contains('dark')
}
