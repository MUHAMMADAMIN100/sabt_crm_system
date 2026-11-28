/**
 * «Кабинет CEO» — формы ответов API /api/ceo/* (28.11.2026, этап 1:
 * неделя, динамика, настройки, виджет). Договор с бэкендом — docs/CEO_SPEC.md.
 * Копия frontend/src/types/ceo.ts (там — единый источник для фронта);
 * меняя формы, правьте обе стороны.
 *
 * Индексы считает только сервер: фронт формулу не дублирует, а после каждой
 * правки черновика берёт пересчитанные цифры из ответа.
 */

/** plan — неделя заведена (есть план или пусто), draft — чек-ин начат, submitted — отправлен. */
export type CeoWeekStatus = 'plan' | 'draft' | 'submitted'
/** good — «в норме» (зелёный), warn — «внимание», bad — «отстаю» (красный), none — мало данных. */
export type CeoIndexColor = 'good' | 'warn' | 'bad' | 'none'
export type CeoLeaderKey = 'priorities' | 'strategyShare' | 'oneOnOne' | 'delegated' | 'fires'
export type CeoGrowthKey = 'learningHours' | 'mentorMeetings' | 'reflection' | 'energy' | 'sleepHours'
/** Поля, которые CRM подставляет сама; правка переводит поле в manualFields. */
export type CeoAutoField = 'workHours' | 'oneOnOnePlanned' | 'oneOnOneHeld' | 'delegated' | 'fires'
export type CeoTrendRange = '12w' | '6m' | '12m'
export type CeoReminderKey = 'plan' | 'checkin' | 'repeat'

export interface CeoNormItem {
  /** Цель показателя: 3 приоритета, 30 (%), 100 (%), 5 задач, порог 5 пожаров, 3 ч, 1 встреча, 5 из 5, 7 ч. */
  target: number
  /** Баллы показателя; сумма баллов каждого индекса — 100. */
  weight: number
}

export interface CeoNorms {
  leader: Record<CeoLeaderKey, CeoNormItem>
  growth: Record<CeoGrowthKey, CeoNormItem>
  /** Пороги цвета индекса: good и выше — «в норме», warn и выше — «внимание», ниже — «отстаю». */
  thresholds: { good: number; warn: number }
}

export interface CeoReminderSlot {
  enabled: boolean
  /** 1 — понедельник … 7 — воскресенье. */
  day: number
  /** 'HH:MM' по Душанбе. Планировщик проверяет раз в час — 17:30 придёт в 18:00. */
  time: string
}

export interface CeoReminders {
  plan: CeoReminderSlot
  checkin: CeoReminderSlot
  /** Повтор про чек-ин, если он всё ещё не отправлен. */
  repeat: CeoReminderSlot
  /** Дублировать напоминания в Telegram (колокольчик приходит всегда, если слот включён). */
  telegram: boolean
}

/** Описание показателя индекса — для подписей в чек-ине и настройках. */
export interface CeoIndicatorMeta {
  key: CeoLeaderKey | CeoGrowthKey
  label: string
  /** Что значит цель: «приоритета», «% рабочих часов», «ч»… */
  targetUnit: string
  /** Одна строка: как считается доля выполнения. */
  hint: string
}

export interface CeoIndexPart {
  key: CeoLeaderKey | CeoGrowthKey
  label: string
  /** Цифра показателя для подписи: число приоритетов, доля стратегии в %, 1:1 в % от плана и т. п.; null — нет данных. */
  value: number | null
  target: number
  weight: number
  /** Доля выполнения 0…1 (с потолком 1); null — нет данных, показатель выпал. */
  ratio: number | null
  /** Набранные баллы, один знак после запятой; null — нет данных. */
  points: number | null
}

export interface CeoIndexResult {
  /** 0–100; null — «мало данных» (данные меньше чем по половине баллов). */
  value: number | null
  color: CeoIndexColor
  /** Сумма баллов показателей, по которым есть данные (знаменатель формулы). */
  available: number
  /** Сумма всех баллов индекса — 100 при правильных нормах. */
  total: number
  lowData: boolean
  parts: CeoIndexPart[]
}

/** Строка «из чего посчитано». */
export interface CeoSourceItem {
  /** id задачи/встречи; у смен — дата дня YYYY-MM-DD. */
  id: string
  kind: 'task' | 'meeting' | 'shift'
  title: string
  /** ISO-время: встреча — её время, задача — когда создана; у смен — null. */
  at: string | null
  /** С кем встреча / кому поручено / кто поставил пожар. */
  person: string | null
  /** Статус задачи (new | in_progress | done | cancelled); у смен — null. */
  status: string | null
  /** Только для пожаров: основатель отметил «не пожар» — в число не входит. */
  excluded?: boolean
  /** Только для 1:1: встреча проведена (не отменена и время прошло). */
  held?: boolean
  /** Только для смен: часы дня (с шагом 0,5 — как в итоге). */
  hours?: number
}

export interface CeoAutoValue {
  /** Итоговое значение поля (ручное, если manual). */
  value: number | null
  /** Что посчитала CRM (с учётом «не пожар» и «добавить пожар»); null — данных нет (например, нет смен). */
  auto: number | null
  /** Основатель поправил число вручную — показать «изменено вручную». */
  manual: boolean
  items: CeoSourceItem[]
}

export interface CeoTaskRef {
  id: string
  title: string
  status: string
  /** ISO-время дедлайна или null. */
  deadline: string | null
  assigneeName: string | null
}

export interface CeoKeyResultRef {
  id: string
  title: string
  ym: string
}

export interface CeoPriorityView {
  id: string
  /** 1..3 */
  position: number
  title: string
  keyResultId: string | null
  keyResult: CeoKeyResultRef | null
  taskId: string | null
  task: CeoTaskRef | null
  /** Итог: отмечен вручную или связанная задача выполнена. */
  done: boolean
  /** manual — галочка, task — связанная задача в статусе done. */
  doneBy: 'manual' | 'task' | null
  doneAt: string | null
  /** Сколько недель подряд приоритет переносится (0 — новый). */
  carryCount: number
}

/** Итоговые значения недели (авто-поля — с учётом ручных правок). */
export interface CeoWeekValues {
  strategyHours: number | null
  workHours: number | null
  oneOnOneHeld: number | null
  oneOnOnePlanned: number | null
  delegated: number | null
  fires: number | null
  /** Этап 1 — вручную (журнал развития появится на этапе 2). */
  learningHours: number | null
  /** Этап 1 — вручную. */
  mentorMeetings: number | null
  /** 1–5 */
  energy: number | null
  sleepHours: number | null
  win: string | null
  lesson: string | null
  stopDoing: string | null
  nextFocus: string | null
}

export interface CeoWeekView {
  /** Понедельник YYYY-MM-DD. */
  weekStart: string
  /** Воскресенье YYYY-MM-DD. */
  weekEnd: string
  /** Сегодня по Душанбе. */
  today: string
  isCurrent: boolean
  isFuture: boolean
  /** Запись недели есть в базе (иначе всё пусто, ничего не сохранено). */
  exists: boolean
  status: CeoWeekStatus
  /** Есть хотя бы один приоритет. false — «План не составлен». */
  hasPlan: boolean
  submittedAt: string | null
  /** «Недель подряд с чек-ином: N». */
  streak: number
  priorities: CeoPriorityView[]
  prioritiesDone: { done: number; total: number }
  strategyHoursPlan: number | null
  values: CeoWeekValues
  auto: Record<CeoAutoField, CeoAutoValue>
  manualFields: CeoAutoField[]
  /** Пожары, отмеченные «не пожар» (id задач). */
  firesExcluded: string[]
  /** Пожары, добавленные вручную сверх списка. */
  firesAdded: number
  leader: CeoIndexResult
  growth: CeoIndexResult
  /** Нормы, по которым посчитаны индексы: у отправленной недели — её снимок. */
  norms: CeoNorms
  /** Предупреждения (не ошибки): «часы на стратегию больше рабочих» и т. п. */
  warnings: string[]
}

export interface CeoTrendPoint {
  /** Неделя — понедельник YYYY-MM-DD; месяц — YYYY-MM. */
  key: string
  /** «23 нояб.» или «нояб. 2026». */
  label: string
  /** Только по отправленным неделям (месяц — среднее); null — нет данных. */
  leaderIndex: number | null
  growthIndex: number | null
  /** Сколько отправленных недель в точке (у недели — 0 или 1). */
  submittedWeeks: number
  /** Доля стратегии в рабочих часах, %. */
  strategyShare: number | null
  /** 1:1 проведено от плана, %. */
  oneOnOneRate: number | null
  delegated: number | null
  fires: number | null
  learningHours: number | null
  energy: number | null
  sleepHours: number | null
}

export interface CeoTrendWeekRow {
  weekStart: string
  status: CeoWeekStatus
  leaderIndex: number | null
  growthIndex: number | null
  leaderColor: CeoIndexColor
  growthColor: CeoIndexColor
  prioritiesDone: number
  prioritiesTotal: number
  win: string | null
}

export interface CeoTrendView {
  range: CeoTrendRange
  granularity: 'week' | 'month'
  /** Пунктир цели на графике (= thresholds.good, по умолчанию 70). */
  target: number
  thresholds: { good: number; warn: number }
  /** По возрастанию: 12 недель или 6/12 месяцев. */
  points: CeoTrendPoint[]
  /** Таблица недель периода, новые сверху (только недели, где что-то заполнено). */
  weeks: CeoTrendWeekRow[]
}

export interface CeoSettingsView {
  norms: CeoNorms
  defaultNorms: CeoNorms
  /** Нормы совпадают с нормами по умолчанию. */
  isDefaultNorms: boolean
  reminders: CeoReminders
  defaultReminders: CeoReminders
  indicators: { leader: CeoIndicatorMeta[]; growth: CeoIndicatorMeta[] }
}

export interface CeoWidgetView {
  today: string
  current: {
    weekStart: string
    status: CeoWeekStatus
    hasPlan: boolean
    priorities: Array<{ id: string; title: string; done: boolean }>
  }
  /** Прошлая неделя: индексы — только если отправлена. */
  last: {
    weekStart: string
    submitted: boolean
    leaderIndex: number | null
    growthIndex: number | null
    leaderColor: CeoIndexColor
    growthColor: CeoIndexColor
    /** Изменение к позапрошлой отправленной неделе; null — сравнивать не с чем. */
    leaderDelta: number | null
    growthDelta: number | null
  }
  /** Что предложить кнопкой: «Составить план» / «Заполнить чек-ин» / ничего. */
  action: 'plan' | 'checkin' | null
  /** Для какой недели действие (чек-ин может быть за прошлую). */
  actionWeekStart: string | null
  /** Ссылка для кнопки: /ceo?tab=week или /ceo?checkin=1[&week=YYYY-MM-DD]. */
  actionLink: string | null
}

export interface CeoPersonOption {
  id: string
  name: string
  avatar: string | null
}

export interface CeoTaskOption extends CeoTaskRef {
  kind: string
}

export interface CeoOptionsView {
  /** Месяц «Компаса» для «Работает на» — месяц понедельника недели. */
  ym: string
  keyResults: Array<CeoKeyResultRef & { level: string; department: string | null }>
  /** С кем можно назначить 1:1: активные сотрудники, кроме основателей. */
  people: CeoPersonOption[]
  /** Открытые задачи основателя для «привязать существующую» (последние 60 дней, до 50 шт.). */
  tasks: CeoTaskOption[]
}

// ─── Тела запросов ──────────────────────────────────────────────────────

export interface CeoPriorityInput {
  /** id существующего приоритета; нет — новый. */
  id?: string
  title: string
  keyResultId?: string | null
  taskId?: string | null
  done?: boolean
}

export interface CeoPlanBody {
  weekStart: string
  /** До 3 штук, порядок = position. Приоритеты, которых нет в списке, удаляются. */
  priorities: CeoPriorityInput[]
  strategyHoursPlan?: number | null
}

/** PATCH /ceo/week/checkin: передавайте только изменённые поля; null — очистить. */
export interface CeoCheckinBody {
  weekStart: string
  strategyHours?: number | null
  workHours?: number | null
  oneOnOneHeld?: number | null
  oneOnOnePlanned?: number | null
  delegated?: number | null
  fires?: number | null
  learningHours?: number | null
  mentorMeetings?: number | null
  energy?: number | null
  sleepHours?: number | null
  win?: string | null
  lesson?: string | null
  stopDoing?: string | null
  nextFocus?: string | null
  /** Полный список задач «не пожар» (заменяет прежний). */
  firesExcluded?: string[]
  /** «Добавить пожар»: сколько пожаров сверх списка. */
  firesAdded?: number
  /** Вернуть авто-значение CRM для этих полей (снять «изменено вручную»). */
  resetFields?: CeoAutoField[]
  /** Отметки приоритетов. */
  priorities?: Array<{ id: string; done: boolean }>
}

export interface CeoPriorityPatch {
  done?: boolean
  title?: string
  keyResultId?: string | null
  taskId?: string | null
}

export interface CeoSettingsBody {
  /** Полные нормы; сумма баллов каждого индекса — 100, иначе 400. */
  norms?: CeoNorms
  /** true — «Вернуть по умолчанию» (norms тогда не нужны). */
  resetNorms?: boolean
  reminders?: CeoReminders
}
