// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3) — договор сайта с сервером.
// Владелец 18.12.2026: «Прототип мне полностью понравился… начни интеграцию в основной сайт».

/** Область цифры: '_' — всё агентство, smm/dev — направления WeBrand, namo/sabt/samad — свои проекты. */
export type SchemeScope = '_' | 'smm' | 'dev' | 'namo' | 'sabt' | 'samad'

/** Источник цифры — раздел CRM (как в прототипе MET). */
export type SchemeMetSrc =
  | 'fin.in' | 'fin.wait' | 'fin.late' | 'fin.spent' | 'fin.payers'
  | 'cl.active' | 'cl.pause' | 'cl.tag'
  | 'sl.new' | 'sl.deals'
  | 'tk.open' | 'smm.content' | 'dev.proj' | 'cast.faces'

/** Период воронки: месяц ym, 3 месяца и 12 месяцев по ym включительно. */
export type SchemePer = 'm' | 'q' | 'y'

export type SchemeSteps = [number, number, number, number, number, number]

export interface SchemeFunnel {
  /** Сколько заявок дошли до этапа: Новый, Контакт, Встреча, КП, Договор, Выиграно. */
  steps: Record<SchemePer, SchemeSteps>
  /** Получено денег за период (Финансы). */
  got: Record<SchemePer, number | null>
  /** Кто ведёт: [имя, заявок, выиграно, получено]. */
  who: Record<SchemePer, [string, number, number, number][]>
  /** Откуда: [источник, заявок, выиграно] (топ-5). */
  from: Record<SchemePer, [string, number, number][]>
  /** Почему отказались: [причина, сколько] (топ-5). */
  lost: Record<SchemePer, [string, number][]>
  clients: { active: number; pause: number; renewed?: number; prevActive?: number; review?: number }
  money: {
    in: number
    plan: number
    waiting: number
    late: { amount: number; count: number; items: { name: string; amount: number; due: string }[] }
    pauseMonthly?: number
    lostLeads: number
  }
  /** id сотрудника по умолчанию для задачи по строке денег. */
  owners: Partial<Record<'late' | 'pause' | 'churn' | 'wait' | 'lost', string>>
}

export interface SchemesPerson { id: string; name: string; role: string }

export interface SchemesData {
  ym: string
  total: { received: number; spent: number; waiting: number }
  /** Ключ — область (SchemeScope); у tk.open ещё и id каждой схемы (§3.4). Нет источника — ключа нет. */
  met: Partial<Record<SchemeMetSrc, Record<string, number>>>
  funnels: { smm: SchemeFunnel; dev: SchemeFunnel }
  people: SchemesPerson[]
  owners: Partial<Record<'smm' | 'dev' | 'namo' | 'sabt' | 'samad', string>>
}

/** Связь доски: [откуда, куда] или с оформлением [откуда, куда, { c?, dash? }] — как пишет persist() прототипа. */
export type SchemeLink = [string, string] | [string, string, Record<string, unknown>]

/** Доска целиком — ровно то, что пишет persist() прототипа. */
export interface SavedBoard {
  v: 2
  nodes: Record<string, unknown>[]
  links: SchemeLink[]
  groups: Record<string, Record<string, unknown>>
}

export interface SchemesBoardResponse { board: SavedBoard | null; updatedAt: string | null }

export interface SchemeTask {
  id: string
  scheme: string
  key: string
  title: string
  assigneeId: string | null
  assigneeName: string | null
  /** День срока по Душанбе, 'YYYY-MM-DD' (§3.4). */
  dueDate: string | null
  status: SchemeTaskStatus
  done: boolean
}

/** Статус задачи CRM (§3.4). */
export type SchemeTaskStatus = 'new' | 'in_progress' | 'done' | 'cancelled'

export interface SchemeTaskBody {
  scheme: string
  key: string
  title: string
  assigneeId: string
  dueDate: string
}
