/**
 * «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md): подписи недель, форматы
 * чисел и цвета индексов. Индексы фронт НЕ считает — только показывает то,
 * что вернул сервер.
 */
import type { CeoIndexColor, CeoWeekView } from '@/types/ceo'

const MONTHS_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.']
const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
/** Душанбе — UTC+5 круглый год. */
const TZ_MS = 5 * 3600 * 1000

export function isYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
}

/** Сдвиг календарного дня: addDays('2026-11-30', 6) → '2026-12-06'. */
export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** «30 нояб.» */
export function shortDay(ymd: string): string {
  const m = Number(ymd.slice(5, 7))
  const d = Number(ymd.slice(8, 10))
  if (!m || !d) return ymd
  return `${d} ${MONTHS_SHORT[m - 1]}`
}

/** «30 нояб. – 6 дек.»; год — только если неделя не в году «сегодня». */
export function weekRangeLabel(weekStart: string, today?: string): string {
  const end = addDays(weekStart, 6)
  const year = (today || weekStart).slice(0, 4)
  const tail = end.slice(0, 4) !== year || weekStart.slice(0, 4) !== year ? ` ${end.slice(0, 4)}` : ''
  return `${shortDay(weekStart)} – ${shortDay(end)}${tail}`
}

/** Время по Душанбе из ISO: «пт 17:40»; другой недели — «4 дек. 17:40». */
export function sentLabel(iso: string | null | undefined, weekStart?: string): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const local = new Date(t + TZ_MS)
  const ymd = local.toISOString().slice(0, 10)
  const hm = local.toISOString().slice(11, 16)
  const inWeek = !!weekStart && ymd >= weekStart && ymd <= addDays(weekStart, 6)
  return inWeek ? `${WEEKDAYS_SHORT[local.getUTCDay()]} ${hm}` : `${shortDay(ymd)} ${hm}`
}

/** Дата и время встречи/задачи по Душанбе: «вт 2 дек., 15:00». */
export function whenLabel(iso: string | null | undefined): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const local = new Date(t + TZ_MS)
  const ymd = local.toISOString().slice(0, 10)
  return `${WEEKDAYS_SHORT[local.getUTCDay()]} ${shortDay(ymd)}, ${local.toISOString().slice(11, 16)}`
}

/** Время по Душанбе → ISO с явным поясом: дедлайн не зависит от часов телефона. */
export function dushanbeIso(ymd: string, hm: string): string {
  return new Date(`${ymd}T${hm || '12:00'}:00+05:00`).toISOString()
}

/** Число по-русски: 7,5 · 141 000. null → «—». */
export function num(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(Number(v))) return '—'
  return Number(v).toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

/** Ввод числа: «7,5» → 7.5, пусто → null, мусор → NaN. */
export function parseNum(text: string): number | null {
  const t = text.replace(/\s/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

/** Значение поля для ввода: 7.5 → «7,5», null → ''. */
export function numInput(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(Number(v))) return ''
  return String(v).replace('.', ',')
}

/** Цвет индекса: красный — только «отстаю», зелёный — только «в норме». */
export const INDEX_META: Record<CeoIndexColor, { label: string; text: string }> = {
  good: { label: 'в норме', text: 'text-green-700 dark:text-green-400' },
  warn: { label: 'внимание', text: 'text-amber-700 dark:text-amber-400' },
  bad: { label: 'отстаю', text: 'text-red-600 dark:text-red-400' },
  none: { label: 'мало данных', text: 'text-surface-400 dark:text-surface-500' },
}

export const LOW_DATA_HINT = 'Мало данных: показатели заполнены меньше чем на половину баллов индекса'

/** Изменение индекса: «+5», «−3», «без изменений»; null — сравнивать не с чем. */
export function deltaLabel(d: number | null | undefined): string | null {
  if (d == null || !Number.isFinite(Number(d))) return null
  const v = Math.round(Number(d))
  if (v === 0) return 'без изменений'
  return v > 0 ? `+${v}` : `−${Math.abs(v)}`
}

/** Статус недели одной строкой (§4.2). */
export function weekStatusLabel(w: Pick<CeoWeekView, 'status' | 'hasPlan' | 'submittedAt' | 'weekStart' | 'isFuture'>): string {
  if (w.status === 'submitted') {
    const at = sentLabel(w.submittedAt, w.weekStart)
    return at ? `Отправлено в ${at}` : 'Отправлено'
  }
  if (!w.hasPlan) return 'План не составлен'
  if (w.isFuture) return 'План составлен'
  return 'Чек-ин не заполнен'
}

export const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Понедельник' },
  { value: 2, label: 'Вторник' },
  { value: 3, label: 'Среда' },
  { value: 4, label: 'Четверг' },
  { value: 5, label: 'Пятница' },
  { value: 6, label: 'Суббота' },
  { value: 7, label: 'Воскресенье' },
]

/** Сумма баллов показателей индекса (настройки: должна быть 100). */
export function weightSum(items: Record<string, { weight: number }>): number {
  return Math.round(Object.values(items).reduce((s, i) => s + (Number(i.weight) || 0), 0) * 10) / 10
}
