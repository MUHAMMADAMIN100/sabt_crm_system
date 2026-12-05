/**
 * «Мой город» сотрудника — расчёты подписей и связей из макетов EmployeeTown / MobileEmployee
 * (renderVals → чистые функции). Все числа — из MyGameView (контракт types/game.ts);
 * то, чего в контракте нет (часы задач, «Командный квест», цели-здания), не выдумываем.
 */
import type { House, MyGameView, QuestTask } from '@/types/game'
import { plural } from '../../gameUi'

/** Что нажали на карте: дом-проект, свой дом, дом цели ('goal', id — id цели). */
export type PickKind = 'house' | 'home' | 'goal'
export type PickFn = (kind: PickKind, id: string, el: HTMLElement) => void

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

/** Ссылка на задачу в CRM: «Сделано» закрывают там, игра ничего не закрывает за человека. */
export const taskLink = (taskId: string) => `/tasks/${taskId}`

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
export const weekday = (now = new Date()) => WEEKDAYS[now.getDay()]

/** Названия украшений из сундука (старые ключи; сейчас сервер шлёт сразу русские названия — CHEST_DECORATIONS). */
export const DECO_NAMES: Record<string, string> = { fountain: 'Фонтан', garden: 'Сад', lamps: 'Фонари', monument: 'Памятник' }

/** Украшение из сундука → рисунок декора магазина (fountain, lamp, flowers, tree); у остальных своего рисунка нет. */
const CHEST_ART: Record<string, string> = {
  'фонтан': 'fountain', fountain: 'fountain',
  'фонарь': 'lamp', 'фонари': 'lamp', lamps: 'lamp',
  'клумба': 'flowers', 'сад': 'flowers', garden: 'flowers',
  'дерево': 'tree',
}

/**
 * Что поставить на место украшения из сундука: последнее полученное, рисунок — по названию.
 * Без своего рисунка — клумба с подписью «Украшение» (подпись не обещает того, чего нет на карте).
 * То, что уже куплено в магазине (тот же рисунок), второй раз не ставим. Нечего ставить — null.
 */
export function chestDecoration(decorations: string[] | null | undefined, ownedStyles: Iterable<string> = []): { art: string; label: string } | null {
  const have = new Set(ownedStyles)
  const list = decorations ?? []
  for (let i = list.length - 1; i >= 0; i--) {
    const raw = String(list[i] || '').trim()
    const name = DECO_NAMES[raw] ?? raw
    const art = CHEST_ART[name.toLowerCase()] ?? CHEST_ART[raw.toLowerCase()]
    const pic = art ?? 'flowers'
    if (have.has(pic)) continue
    return { art: pic, label: art ? name : 'Украшение' }
  }
  return null
}

/** Состояние дома-проекта на табличке — одно-два слова; цифры и подробности — в подсказке (stateText). */
export function houseStateWord(h: Pick<House, 'state' | 'plan'>): string {
  switch (h.state) {
    case 'late': return 'просрочка'
    case 'risk': return 'риск'
    case 'behind': return 'отстаёт'
    case 'slow': return 'чуть отстаёт'
    case 'done': return 'план выполнен'
    default: return h.plan > 0 ? 'по графику' : 'план не задан'
  }
}

/** Тёмная ли тема CRM (для рисунков Building: night). */
export function isDarkTheme(): boolean {
  if (typeof document === 'undefined') return true
  return document.documentElement.classList.contains('dark')
}

/**
 * За что монеты — одной фразой по роли (AUDIT.md, раздел C: реальная цель роли, в срок).
 * Показывается только в подсказке у монет.
 */
export function roleCoinsRule(role: string | null | undefined, serverLine?: string | null): string {
  // Сначала фраза сервера (MyGameView.craft.line = CRAFT_RULES.line, та же, что на экране «Правила»;
  // учитывает и вторую роль) — экран и начисление не расходятся. Без неё — запас по роли,
  // те же правила COIN_POINTS (backend game-defaults.ts): обещаем только то, что начисляется.
  const line = String(serverLine || '').trim()
  if (line) return /[.!?…]$/.test(line) ? line : line + '.'
  const r = String(role || '')
  if (/^(video_editor|designer|editor_designer)$/.test(r)) return 'Ролик или макет сдан в срок — монеты; без правок — ещё столько же.'
  if (/^(smm_specialist|smm_director|stories_checker)$/.test(r)) return 'Публикации клиента вышли в срок — монеты.'
  if (/^(videographer|producer)$/.test(r)) return 'Съёмка в срок — монеты; снят весь план дня — ещё 3.'
  if (r.startsWith('sales_manager')) return 'Сделка выиграна и оплачена — 5 монет; задача в срок — монеты.'
  if (/^(developer|dev_director)$/.test(r)) return 'Задача в срок — монеты; проект перешёл на новый этап — 3, сдан — 10.'
  if (r === 'pm_dev') return 'Этап бизнеса принят в срок — 3 монеты; задача в срок — монеты.'
  return 'Каждая задача в срок — монеты; все задачи дня — сундук.'
}
