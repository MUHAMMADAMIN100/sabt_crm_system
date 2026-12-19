// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md): чистый адаптер — SchemesData с сервера → константы,
// которые ждёт доска из прототипа (engine.ts): MET, FUNNELS, «Всё вместе», карточки, PEOPLE, TASKS.
// Владелец 18.12.2026: «Прототип мне полностью понравился» — строки собираем так же, как они выглядят
// в прототипе («56 000 с.», «8 оплат не пришли в срок», «срок был 14 дек.»). Нет числа — «—».
import type {
  SchemeFunnel, SchemeMetSrc, SchemePer, SchemeScope, SchemeTask, SchemesData,
} from '@/types/schemes'

/* ─────────────── Числа и слова ─────────────── */

/** Как fmt в прототипе: «28 500» (разделитель — неразрывный пробел ru-RU). */
export const fmt = (n: number): string => Math.round(n).toLocaleString('ru-RU')
/** «28 500 с.» — тот же вид, что money() прототипа при открытых суммах (его ловит SUM_RE и прячет). */
export const moneyStr = (n: number): string => `${fmt(n)} с.`
/** Нет числа — «—», как в прототипе. */
const num = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? '—' : fmt(n))

/** 1 клиент, 2 клиента, 5 клиентов. */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 10, b = Math.abs(n) % 100
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many
}

const M_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const M_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const M_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']
const M_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.']
const YM_RE = /^(\d{4})-(\d{2})$/
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export interface MonthWords {
  ym: string
  year: number
  /** «Декабрь» */
  Nom: string
  /** «декабрь» — «за декабрь» */
  nom: string
  /** «декабря» — «по графику оплат декабря» */
  gen: string
  /** «декабре» — «в декабре» */
  prep: string
  /** прошлый месяц: «ноябре» — «кто был в ноябре» */
  prevPrep: string
  /** «Декабрь 2026» — переключатель месяца */
  title: string
}

/** Текущий день по Asia/Dushanbe (UTC+5, без перехода на летнее время): 'YYYY-MM-DD'. */
export function dushanbeToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10)
}

export function monthWords(ym: string): MonthWords {
  const m = YM_RE.exec(ym || '')
  const cur = dushanbeToday().slice(0, 7)
  const [y, mo] = m && +m[2] >= 1 && +m[2] <= 12 ? [+m[1], +m[2]] : [+cur.slice(0, 4), +cur.slice(5, 7)]
  const i = mo - 1, p = (i + 11) % 12
  const Nom = M_NOM[i][0].toUpperCase() + M_NOM[i].slice(1)
  return {
    ym: `${y}-${String(mo).padStart(2, '0')}`, year: y, Nom, nom: M_NOM[i], gen: M_GEN[i], prep: M_PREP[i],
    prevPrep: M_PREP[p], title: `${Nom} ${y}`,
  }
}

/** «Декабрь 2026» — подпись переключателя месяца. */
export const monthTitle = (ym: string): string => monthWords(ym).title

export function shiftYm(ym: string, delta: number): string {
  const w = monthWords(ym)
  const t = w.year * 12 + (+w.ym.slice(5, 7) - 1) + delta
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/** «В подписи карточки — „Получено за декабрь“»: при смене месяца слово месяца меняется. */
const LAB_MONTH_RE = new RegExp(`за (${M_NOM.join('|')})`, 'i')
export function relabelMonth(lab: string, month: MonthWords): string {
  return typeof lab === 'string' ? lab.replace(LAB_MONTH_RE, `за ${month.nom}`) : lab
}

/** Периоды воронки и короткие подписи переключателя — как в прототипе, месяц — текущий. */
export function periodsOf(month: MonthWords): [SchemePer, string, string][] {
  return [['m', month.Nom, `за ${month.nom}`], ['q', '3 месяца', 'за 3 месяца'], ['y', 'Год', 'за год']]
}
export function shortOf(month: MonthWords): Record<SchemePer, string> {
  return { m: month.Nom, q: '3 мес.', y: 'Год' }
}

export function addDaysISO(iso: string, days: number): string {
  const m = ISO_RE.exec(iso)
  if (!m) return iso
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days))
  return d.toISOString().slice(0, 10)
}

/** «14 дек.» — как «срок был 14 дек.» в прототипе. */
export function shortDate(iso: string): string {
  const m = ISO_RE.exec(iso || '')
  return m ? `${+m[3]} ${M_SHORT[+m[2] - 1] ?? ''}`.trim() : '—'
}

/** Срок из формы задачи прототипа («Сегодня / Завтра / До пятницы») → дата по Asia/Dushanbe.
 *  «До пятницы» в пятницу — сегодня, в субботу и воскресенье — ближайшая пятница. */
export function dueDateFor(choice: string, now: Date = new Date()): string {
  const today = dushanbeToday(now)
  if (choice === 'сегодня') return today
  if (choice === 'до пятницы') {
    const m = ISO_RE.exec(today)!
    const dow = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()   // 0 — воскресенье
    return addDaysISO(today, (5 - dow + 7) % 7)
  }
  return addDaysISO(today, 1)                                // «завтра» и всё незнакомое
}

/** Срок задачи в списке схемы: «сегодня», «завтра» или «20 дек.». */
export function dueText(iso: string | null, today: string): string {
  if (!iso) return '—'
  if (iso === today) return 'сегодня'
  if (iso === addDaysISO(today, 1)) return 'завтра'
  return shortDate(iso)
}

/* ─────────────── Области узлов ─────────────── */

export interface NodeLike { id: string; type?: string; parent?: string | null; of?: string | null }

const DIRECT_SCOPES: SchemeScope[] = ['smm', 'dev', 'namo', 'sabt', 'samad']

/** Область цифры для узла доски: total и wb (WeBrand целиком) — '_', smm → smm, namo_base → namo …;
 *  новое направление (своё id) наследует область своего проекта. Неизвестное — null (цифры нет, «—»). */
export function scopeOf(id: string, nodes: NodeLike[]): SchemeScope | null {
  const seen = new Set<string>()
  let cur: string | null | undefined = id
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    if (cur === 'total' || cur === 'wb' || cur === '_') return '_'
    if ((DIRECT_SCOPES as string[]).includes(cur)) return cur as SchemeScope
    const pre = cur.split('_')[0]
    if ((DIRECT_SCOPES as string[]).includes(pre)) return pre as SchemeScope
    const id0: string = cur
    cur = nodes.find(n => n.id === id0)?.parent
  }
  return null
}

/* ─────────────── Цифры разделов (MET) ─────────────── */

export interface MetDef {
  t: string
  from: string
  money?: boolean
  less?: boolean
  task?: string
  unit?: string
  /** id узла или область → число. Нет ключа — «—». */
  v: Record<string, number>
}

type MetMeta = Omit<MetDef, 'v' | 't'> & { t: string | ((m: MonthWords) => string) }

/** Подписи и разделы — как MET прототипа; «за декабрь» — за текущий месяц. */
export const MET_META: Record<SchemeMetSrc, MetMeta> = {
  'fin.in': { t: m => `Получено за ${m.nom}`, from: 'Финансы', money: true },
  'fin.wait': { t: 'Ждём оплату', from: 'Финансы', money: true, task: 'Получить оплаты' },
  'fin.late': { t: 'Просрочено', from: 'Финансы', money: true, less: true, task: 'Получить просроченные оплаты' },
  'fin.spent': { t: m => `Расходы за ${m.nom}`, from: 'Финансы', money: true, less: true, task: 'Сократить расходы' },
  'fin.payers': { t: 'Платящие клиенты', from: 'Финансы' },
  'cl.active': { t: 'Клиенты в работе', from: 'Клиенты' },
  'cl.pause': { t: 'На паузе', from: 'Клиенты', less: true, task: 'Вернуть в работу клиентов на паузе' },
  'cl.tag': { t: 'Заявки с меткой', from: 'Клиенты' },
  'sl.new': { t: m => `Новые заявки за ${m.nom}`, from: 'Продажи' },
  'sl.deals': { t: m => `Договоры за ${m.nom}`, from: 'Продажи' },
  'tk.open': { t: 'Открытые задачи', from: 'Задачи', less: true, task: 'Закрыть открытые задачи' },
  'smm.content': { t: 'Контент в срок', from: 'СММ', unit: '%' },
  'dev.proj': { t: 'Проекты в работе', from: 'Разработка' },
  'cast.faces': { t: 'Анкеты в базе', from: 'Кастинг' },
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** MET для доски: по каждому источнику — число на каждую карточку (по её области) и на сами области.
 *  «Открытые задачи» (§3.4): сервер отдаёт их по id каждой схемы и по областям — берём по id схемы, иначе по области;
 *  нет tk.open с сервера — считаем по задачам из схем (как TASKS в прототипе). */
export function buildMet(data: SchemesData | null, nodes: NodeLike[], tasks: SchemeTask[], month: MonthWords): Record<SchemeMetSrc, MetDef> {
  const out = {} as Record<SchemeMetSrc, MetDef>
  const cards = nodes.filter(n => n && typeof n.id === 'string' && !n.of && (n.type === 'biz' || n.type === 'total'))
  const open = (tasks || []).filter(t => t && !taskClosed(t))
  for (const src of Object.keys(MET_META) as SchemeMetSrc[]) {
    const meta = MET_META[src]
    const v: Record<string, number> = {}
    const by = data?.met?.[src] as Record<string, number> | undefined
    if (src === 'tk.open' && (!by || !Object.keys(by).length)) {
      v._ = open.length
      for (const n of cards) v[n.id] = n.id === 'total' ? open.length : open.filter(t => t.scheme === n.id).length
    } else if (by) {
      for (const s of ['_', ...DIRECT_SCOPES] as SchemeScope[]) if (isNum(by[s])) v[s] = by[s]
      for (const n of cards) {
        const s = n.id === 'total' ? '_' : scopeOf(n.id, nodes)
        if (src === 'tk.open' && isNum(by[n.id])) v[n.id] = by[n.id]
        else if (s && isNum(by[s])) v[n.id] = by[s]
      }
    }
    const { t, ...rest } = meta
    out[src] = { ...rest, t: typeof t === 'function' ? t(month) : t, v }
  }
  return out
}

/* ─────────────── Воронки СММ и разработки (FUNNELS) ─────────────── */

export interface MoneyRow {
  id: 'late' | 'pause' | 'churn' | 'wait' | 'lost'
  tone: 'bad' | 'warn'
  t: string
  v: string
  s: string
  owner: string | null
  list?: [string, string, string][]
  task?: (name: string, v: string) => string
  all: string
}

export interface EngineFunnel {
  steps: SchemeFunnel['steps']
  got: SchemeFunnel['got']
  who: SchemeFunnel['who']
  from: SchemeFunnel['from']
  lost: SchemeFunnel['lost']
  warn?: string
  clients: [string, string][]
  money: { in: number; plan: number; rows: MoneyRow[] }
}

const PERS: SchemePer[] = ['m', 'q', 'y']
const EMPTY_STEPS: SchemeFunnel['steps'] = { m: [0, 0, 0, 0, 0, 0], q: [0, 0, 0, 0, 0, 0], y: [0, 0, 0, 0, 0, 0] }
const perMap = <T>(src: Partial<Record<SchemePer, T>> | undefined, def: T): Record<SchemePer, T> =>
  Object.fromEntries(PERS.map(p => [p, src && src[p] !== undefined ? src[p] as T : def])) as Record<SchemePer, T>
const lowFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s)

function lateRow(f: SchemeFunnel, label: string): MoneyRow {
  const late = f.money?.late || { amount: 0, count: 0, items: [] }
  const c = late.count || 0
  const items = Array.isArray(late.items) ? late.items : []
  return {
    id: 'late', tone: 'bad', t: 'Просрочено', v: moneyStr(late.amount || 0),
    s: c ? `${c} ${plural(c, 'оплата не пришла', 'оплаты не пришли', 'оплат не пришли')} в срок` : 'все оплаты пришли в срок',
    owner: f.owners?.late ?? null,
    ...(items.length ? { list: items.map(it => [it.name, moneyStr(it.amount || 0), `срок был ${shortDate(it.due)}`] as [string, string, string]) } : {}),
    task: (n, v) => `Получить оплату: ${n}, ${v}`,
    all: `Получить просроченные оплаты ${label}: ${moneyStr(late.amount || 0)}, ${c} ${plural(c, 'оплата', 'оплаты', 'оплат')}`,
  }
}

function smmRows(f: SchemeFunnel, month: MonthWords): MoneyRow[] {
  const cl = f.clients || ({} as SchemeFunnel['clients'])
  const pause = cl.pause || 0
  const churnKnown = isNum(cl.prevActive) && isNum(cl.renewed)
  const churn = churnKnown ? Math.max(0, (cl.prevActive as number) - (cl.renewed as number)) : null
  return [
    lateRow(f, 'СММ'),
    {
      id: 'pause', tone: 'warn', t: 'На паузе',
      v: isNum(f.money?.pauseMonthly) ? `${moneyStr(f.money.pauseMonthly as number)} в месяц` : `${pause} ${plural(pause, 'клиент', 'клиента', 'клиентов')}`,
      s: pause ? `${pause} ${plural(pause, 'клиент не платит', 'клиента не платят', 'клиентов не платят')}, пока стоят` : 'на паузе никого нет',
      owner: f.owners?.pause ?? null,
      all: `Связаться с ${pause} ${plural(pause, 'клиентом', 'клиентами', 'клиентами')} на паузе и узнать, когда продолжаем`,
    },
    {
      id: 'churn', tone: 'warn', t: 'Не продлили',
      v: churn == null ? '—' : `${churn} ${plural(churn, 'клиент', 'клиента', 'клиентов')}`,
      s: churn == null ? 'нет данных о продлениях' : `из ${fmt(cl.prevActive as number)}, кто был в ${month.prevPrep}`,
      owner: f.owners?.churn ?? null,
      all: churn == null ? 'Позвонить клиентам, которые не продлили, и узнать причину'
        : `Позвонить ${churn} ${plural(churn, 'клиенту', 'клиентам', 'клиентам')}, ${churn === 1 ? 'который не продлил' : 'которые не продлили'}, и узнать причину`,
    },
  ]
}

function devRows(f: SchemeFunnel, month: MonthWords): MoneyRow[] {
  const wait = f.money?.waiting || 0
  const lost = f.money?.lostLeads || 0
  const why = (f.lost?.m || []).map(([r, c]) => `${lowFirst(r)} — ${fmt(c)}`).join(', ')
  return [
    {
      id: 'wait', tone: 'warn', t: 'Ждём', v: moneyStr(wait), s: `по графику оплат ${month.gen}`,
      owner: f.owners?.wait ?? null, all: `Получить оплату по разработке: ${moneyStr(wait)}`,
    },
    {
      id: 'lost', tone: 'bad', t: 'Потеряли заявок', v: fmt(lost),
      s: lost ? `в ${month.prep}${why ? `: ${why}` : ''}` : `в ${month.prep} не теряли`,
      owner: f.owners?.lost ?? null,
      all: `Разобрать ${lost} ${plural(lost, 'потерянную заявку', 'потерянные заявки', 'потерянных заявок')} ${month.gen} и вернуть, кого можно`,
    },
  ]
}

function funnelOf(f: SchemeFunnel | undefined, kind: 'smm' | 'dev', month: MonthWords): EngineFunnel | undefined {
  if (!f) return undefined
  const cl = f.clients || ({} as SchemeFunnel['clients'])
  const active = cl.active || 0
  const clients: [string, string][] = kind === 'smm'
    ? [
        [fmt(active), plural(active, 'клиент в работе', 'клиента в работе', 'клиентов в работе')],
        [fmt(cl.pause || 0), 'на паузе'],
        ...(isNum(cl.renewed) && isNum(cl.prevActive) ? [[`${fmt(cl.renewed as number)} из ${fmt(cl.prevActive as number)}`, 'продлили'] as [string, string]] : []),
      ]
    : [
        [fmt(active), plural(active, 'проект в работе', 'проекта в работе', 'проектов в работе')],
        ...(isNum(cl.review) ? [[fmt(cl.review as number), 'на показе клиенту'] as [string, string]] : []),
      ]
  return {
    steps: perMap(f.steps, EMPTY_STEPS.m) as SchemeFunnel['steps'],
    got: perMap(f.got, null),
    who: perMap(f.who, []),
    from: perMap(f.from, []),
    lost: perMap(f.lost, []),
    // СММ в «Продажах» дальше «Встречи» не отмечают (как в прототипе)
    ...(kind === 'smm' ? { warn: 'Дальше «Встречи» СММ в «Продажах» не отмечают. Клиенты и деньги — из «Финансов».' } : {}),
    clients,
    money: { in: f.money?.in || 0, plan: f.money?.plan || 0, rows: kind === 'smm' ? smmRows(f, month) : devRows(f, month) },
  }
}

export function buildFunnels(data: SchemesData | null, month: MonthWords): Partial<Record<'smm' | 'dev', EngineFunnel>> {
  const out: Partial<Record<'smm' | 'dev', EngineFunnel>> = {}
  const smm = funnelOf(data?.funnels?.smm, 'smm', month), dev = funnelOf(data?.funnels?.dev, 'dev', month)
  if (smm) out.smm = smm
  if (dev) out.dev = dev
  return out
}

/* ─────────────── «Всё вместе» ─────────────── */

export interface TotalView {
  /** Получено по направлениям: [название, сумма]. Остальное (не СММ и не разработка) — «Остальное». */
  got: [string, number][]
  /** Строки «Ждём ещё»: просрочено — красным, по графику — жёлтым. goto — карточка, чья схема откроется. */
  due: { goto: 'smm' | 'dev'; name: string; tone: 'bad' | 'warn'; amount: number; sub: string }[]
}

export function totalView(data: SchemesData | null): TotalView {
  const fin = data?.met?.['fin.in'] || {}
  const got: [string, number][] = []
  if (isNum(fin.smm)) got.push(['СММ', fin.smm])
  if (isNum(fin.dev)) got.push(['Разработка', fin.dev])
  const rest = (data?.total?.received || 0) - (isNum(fin.smm) ? fin.smm : 0) - (isNum(fin.dev) ? fin.dev : 0)
  if (rest >= 1) got.push(['Остальное', rest])
  const due: TotalView['due'] = []
  for (const [k, name] of [['smm', 'СММ'], ['dev', 'Разработка']] as const) {
    const m = data?.funnels?.[k]?.money
    if (!m) continue
    const late = m.late?.amount || 0, c = m.late?.count || 0
    if (late > 0) due.push({ goto: k, name, tone: 'bad', amount: late, sub: `просрочено, ${c} ${plural(c, 'оплата', 'оплаты', 'оплат')}` })
    else if ((m.waiting || 0) > 0) due.push({ goto: k, name, tone: 'warn', amount: m.waiting, sub: 'по графику' })
  }
  return { got, due }
}

/* ─────────────── Карточки на доске ─────────────── */

export type Tone = [string, string]
export interface LiveCard {
  subs?: [string, string][]
  tone?: Tone
  /** План карточки из «Финансов» (у СММ и разработки — пока его не вписали руками). */
  plan?: number | null
  /** Карточка-цель: тон и линия «стоит» считаются по цифре и плану (goalTone). */
  goal?: boolean
}

const GOAL_IDS = ['namo', 'namo_base', 'namo_cl', 'sabt', 'sabt_cl', 'sabt_pay', 'samad', 'samad_pilot', 'samad_deal']

/** Живые подписи карточек по умолчанию (в прототипе они были вписаны руками за декабрь).
 *  plans — планы карточек на доске: «25 из 300 анкет» берёт 300 у «Базы лиц». */
export function liveCards(data: SchemesData | null, plans: Record<string, number | null | undefined>): Record<string, LiveCard> {
  const met = data?.met || {}
  const at = (src: SchemeMetSrc, s: SchemeScope): number | null => {
    const v = met[src]?.[s]
    return isNum(v) ? v : null
  }
  const f = data?.funnels
  const lateSub = (c: number): [string, string][] => (c > 0 ? [[fmt(c), plural(c, 'оплата просрочена', 'оплаты просрочено', 'оплат просрочено')]] : [])
  const moneyTone = (late: number, wait: number): Tone => [late > 0 ? 'warn' : 'ok', wait > 0 ? `ждём ${moneyStr(wait)}` : 'всё получено']
  const ofPlan = (v: number | null, plan: number | null | undefined, one: string, few: string, many: string, word?: string): [string, string] =>
    isNum(plan) ? [`${num(v)} из ${fmt(plan)}`, word ?? many] : [num(v), v == null ? many : plural(v, one, few, many)]

  const smmLate = f?.smm?.money?.late || { amount: 0, count: 0 }
  const devLate = f?.dev?.money?.late || { amount: 0, count: 0 }
  const out: Record<string, LiveCard> = {}

  const smmActive = at('cl.active', 'smm') ?? (isNum(f?.smm?.clients?.active) ? f!.smm.clients.active : null)
  out.wb = {
    subs: [['2', 'направления'], ...lateSub((smmLate.count || 0) + (devLate.count || 0))],   // число направлений пересчитает rollup
    tone: moneyTone((smmLate.amount || 0) + (devLate.amount || 0), data?.total?.waiting || 0),
  }
  out.smm = {
    subs: [[num(smmActive), smmActive == null ? 'клиентов' : plural(smmActive, 'клиент', 'клиента', 'клиентов')], ...lateSub(smmLate.count || 0)],
    tone: moneyTone(smmLate.amount || 0, f?.smm?.money?.waiting || 0),
    plan: isNum(f?.smm?.money?.plan) ? f!.smm.money.plan : null,
  }
  const devWork = at('dev.proj', 'dev') ?? (isNum(f?.dev?.clients?.active) ? f!.dev.clients.active : null)
  const devNew = at('sl.new', 'dev')
  out.dev = {
    subs: [[num(devWork), 'в работе'], [num(devNew), devNew == null ? 'новых заявок' : plural(devNew, 'новая заявка', 'новые заявки', 'новых заявок')]],
    tone: moneyTone(devLate.amount || 0, f?.dev?.money?.waiting || 0),
    plan: isNum(f?.dev?.money?.plan) ? f!.dev.money.plan : null,
  }
  for (const id of GOAL_IDS) out[id] = { goal: true, subs: [] }
  out.namo.subs = [ofPlan(at('cast.faces', 'namo'), plans.namo_base, 'анкета', 'анкеты', 'анкет')]
  out.sabt.subs = [ofPlan(at('fin.payers', 'sabt'), plans.sabt_pay, 'платящий', 'платящих', 'платящих', 'платящих')]
  // Владелец 19.12.2026: «Samad · Договоры» — из «Базы Samad» (застройщики): цифра — клиенты на этапе «Выиграно»,
  // под ней — кто в работе и новые за месяц
  const samadWork = at('cl.active', 'samad'), samadNew = at('sl.new', 'samad')
  out.samad_deal.subs = [[num(samadWork), 'в работе'], [num(samadNew), samadNew == null ? 'новых заявок' : plural(samadNew, 'новая заявка', 'новые заявки', 'новых заявок')]]
  out.samad.subs = [ofPlan(at('cl.tag', 'samad'), plans.samad_pilot, 'пилот', 'пилота', 'пилотов', 'пилот')]
  return out
}

/** Тон карточки-цели: цель есть / набираем / стоит (у Samad — «ждёт договоров»). */
export function goalTone(id: string, fact: number | null | undefined, plan: number | null | undefined): Tone {
  if (fact == null || !Number.isFinite(fact)) return ['idle', 'нет данных']
  if (isNum(plan) && plan > 0 && fact >= plan) return ['ok', id === 'samad_pilot' ? 'пилот есть' : 'цель есть']
  if (id === 'samad' || id === 'samad_deal') return ['warn', 'ждёт договоров']
  if (fact > 0) return ['warn', 'набираем']
  return ['idle', 'стоит']
}

/* ─────────────── Люди и задачи ─────────────── */

export interface Person { id: string; name: string }

export function peopleOf(data: SchemesData | null): Person[] {
  return (data?.people || []).filter(p => p && typeof p.id === 'string' && p.name).map(p => ({ id: p.id, name: p.name }))
}

/** Имя по id (или по старому имени — в прототипе ответственный хранился именем). */
export function personName(people: Person[], v: string | null | undefined): string {
  if (!v) return ''
  const p = people.find(x => x.id === v) || people.find(x => x.name === v)
  return p ? p.name : ''
}

/** Задача закрыта: сделана или отменена (статусы CRM, §3.4). */
export const taskClosed = (t: SchemeTask): boolean => !!t.done || t.status === 'done' || t.status === 'cancelled'

/** Строка списка задач схемы: [кому, что сделать, срок или итог, закрыта].
 *  Открытая — «срок — завтра» (слово «срок» добавляет доска), закрытая — «сделано» / «отменена». */
export type TaskRow = [string, string, string, boolean]

export function taskRow(t: SchemeTask, people: Person[], today: string): TaskRow {
  const closed = taskClosed(t)
  const state = t.status === 'cancelled' ? 'отменена' : closed ? 'сделано' : t.dueDate ? dueText(t.dueDate, today) : 'без срока'
  return [t.assigneeName || personName(people, t.assigneeId) || '—', t.title || '', state, closed]
}

/** TASKS прототипа: схема → задачи от старых к новым (сервер отдаёт сначала новые). */
export function adaptTasks(tasks: SchemeTask[], people: Person[], today: string = dushanbeToday()): Record<string, TaskRow[]> {
  const out: Record<string, TaskRow[]> = {}
  for (const t of (Array.isArray(tasks) ? tasks : []).slice().reverse()) {
    if (!t || typeof t.scheme !== 'string') continue
    ;(out[t.scheme] = out[t.scheme] || []).push(taskRow(t, people, today))
  }
  return out
}

/* ─────────────── Всё вместе для движка ─────────────── */

export interface Live {
  data: SchemesData | null
  ym: string
  month: MonthWords
  people: Person[]
  owners: SchemesData['owners']
  total: SchemesData['total']
  funnels: Partial<Record<'smm' | 'dev', EngineFunnel>>
  totalView: TotalView
}

export function adaptData(data: SchemesData | null): Live {
  const month = monthWords(data?.ym || '')
  return {
    data,
    ym: month.ym,
    month,
    people: peopleOf(data),
    owners: data?.owners || {},
    total: {
      received: data?.total?.received || 0,
      spent: data?.total?.spent || 0,
      waiting: data?.total?.waiting || 0,
    },
    funnels: buildFunnels(data, month),
    totalView: totalView(data),
  }
}
