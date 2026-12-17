import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

// Утилиты Fin System · WebRand: формат сомони, месяцы, таксономия групп.
// Портировано из эталона fin-webrand/src/lib/{format,constants}.ts.

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const nf2 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

/** QA 17.12.2026: «−0 с.» (money(-0.004)) — то, что до дирамов округляется в
 *  ноль, показываем ровным нулём без знака. Остальные числа — как раньше. */
const zeroIfTiny = (n: unknown): number => {
  const v = Number(n) || 0
  return Math.round(Math.abs(v) * 100) === 0 ? 0 : v
}

export function money(n: number, withSign = false): string {
  const v = zeroIfTiny(n)
  const sign = withSign && v > 0 ? '+' : ''
  const abs = Number.isInteger(v) ? nf.format(v) : nf2.format(v)
  // Пробел перед «с.» — неразрывный: с обычным «с.» отрывалось на новую строку
  // в узких ячейках таблиц («3 500» / «с.»).
  return `${sign}${abs} с.`
}

/** Число без «с.» — для плотных ячеек (календарь транзакций). */
export function moneyBare(n: number): string {
  const v = zeroIfTiny(n)
  return Number.isInteger(v) ? nf.format(v) : nf2.format(v)
}

/** Сегодня по Душанбе (15.11.2026): раньше брали часовой пояс браузера —
 *  у ноутбука в другом поясе «сегодня» и текущий месяц расходились с сервером
 *  (а сервер теперь отклоняет оплаты будущей датой). */
const dushanbeDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dushanbe', year: 'numeric', month: '2-digit', day: '2-digit',
})
export function todayISO(): string {
  return dushanbeDate.format(new Date())
}

export const ymOf = (iso: string): string => (iso || '').slice(0, 7)

/** Сумма из поля ввода: «3 500», «3 500,50», «3500.5» → число. Пробелы (и
 *  неразрывные — так CRM сама пишет суммы) убираем: раньше «3 500»
 *  сохранялось как 3 с. (14.11.2026). Пустое/не число → NaN.
 *
 *  Разделители (15.11.2026): «1,234.56» раньше превращалось в 1.234.
 *  Правило: последний «,» или «.» с 1–2 цифрами после — десятичный, прочие
 *  разделители — тысячи («1 234,56», «1.234,56», «1,234.56» → 1234.56).
 *  Ровно 3 цифры после — это тысячи, но только при правильной разбивке
 *  («1,234», «1.234.567»); иначе («1234,567», «0.125») — NaN: в сомони два
 *  знака после запятой, и угадывать «×1000 или ÷1000» с деньгами нельзя.
 *  Итог округляется до копеек (дирамов). */
export function parseAmount(s: unknown): number {
  const compact = String(s ?? '').replace(/\s/g, '')
  const token = compact.match(/^[-+]?[\d.,]+/)
  if (!token) return NaN
  // QA 17.12.2026: после числа — только обозначение валюты («с.», «сом»,
  // «сомони», «TJS»). Раньше «12abc» или «12к» молча читались как 12 с.
  const rest = compact.slice(token[0].length)
  if (rest && !/^(с|c|сом|сомони|смн|tjs)\.?$/i.test(rest)) return NaN
  const sign = token[0].startsWith('-') ? -1 : 1
  const t = token[0].replace(/^[-+]/, '').replace(/[.,]+$/, '')
  if (!/\d/.test(t)) return NaN
  const last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'))
  let value: number
  if (last < 0) {
    value = Number(t)
  } else {
    const tail = t.slice(last + 1)
    if (tail.length === 3) {
      // Тысячи: «1,234», «12.345.678» — один вид разделителя, группы по 3.
      if (!/^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/.test(t)) return NaN
      value = Number(t.replace(/[.,]/g, ''))
    } else {
      value = Number(`${t.slice(0, last).replace(/[.,]/g, '') || '0'}.${tail}`)
    }
  }
  if (!Number.isFinite(value)) return NaN
  return sign * (Math.round((value + Number.EPSILON) * 100) / 100)
}
export const currentYm = (): string => ymOf(todayISO())

/** Период зарплатной ведомости для даты — цикл «10-е → 10-е»: дата на/до
 *  10-го числа относится к ПРЕДЫДУЩЕМУ месяцу (тот цикл закрывается 10-го),
 *  после 10-го — к текущему. Только для ЗП. */
export function salaryPeriodOf(iso: string): string {
  const [y, m, d] = (iso || '').slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ymOf(iso)
  if (d <= 10) { const dt = new Date(y, m - 2, 1); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}` }
  return `${y}-${String(m).padStart(2, '0')}`
}
export const currentSalaryYm = (): string => salaryPeriodOf(todayISO())

/** Сдвиг месяца yyyy-mm на delta месяцев. */
export function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(ym: string, long = false): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1, 1)
  return d
    .toLocaleDateString('ru-RU', long ? { month: 'long', year: 'numeric' } : { month: 'short', year: '2-digit' })
    .replace(/\s*г\.?$/i, '')
}

/** День месяца оплаты (1..31) по дате контракта, или null. */
export function contractDay(contractDate?: string | null): number | null {
  if (!contractDate || contractDate.length < 10) return null
  const d = Number(contractDate.slice(8, 10))
  return Number.isFinite(d) && d > 0 ? d : null
}

/** Дней от сегодня до даты (ISO). Отрицательное — дата в прошлом. */
export function daysUntil(iso?: string | null): number | null {
  if (!iso || iso.length < 10) return null
  const target = new Date(iso.slice(0, 10) + 'T00:00:00')
  // «Сегодня» — душанбинское, как у сервера и сроков оплат (15.11.2026).
  const today = new Date(todayISO() + 'T00:00:00')
  if (isNaN(target.getTime())) return null
  return Math.round((target.getTime() - today.getTime()) / 86400_000)
}

/** «через 12 дн.» / «сегодня» / «просрочено 3 дн.» — подпись к сроку оплаты. */
export function daysLabel(iso?: string | null): string | null {
  const d = daysUntil(iso)
  if (d === null) return null
  if (d === 0) return 'сегодня'
  if (d > 0) return `через ${d} дн.`
  return `просрочено ${-d} дн.`
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''))
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
    .replace(/\s*г\.?$/i, '')
}

/** Склонение русских счётных существительных: 1 проект, 2 проекта, 5 проектов. */
export function pluralRu(value: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(Number(value) || 0))
  const mod100 = n % 100
  const mod10 = n % 10
  const word = mod100 >= 11 && mod100 <= 14 ? many : mod10 === 1 ? one : mod10 >= 2 && mod10 <= 4 ? few : many
  return `${value} ${word}`
}

// ---------- Таксономия: 4 направления дохода, 3 статьи расхода ----------

export interface GroupMeta { key: string; label: string; icon: string; color: string }

export const INCOME_GROUPS: GroupMeta[] = [
  { key: 'smm', label: 'SMM', icon: 'smm', color: '#20b965' },
  { key: 'development', label: 'Development', icon: 'development', color: '#5f7dff' },
  { key: 'design', label: 'Design', icon: 'design', color: '#9b77d8' },
  { key: 'maintenance', label: 'Обслуживание', icon: 'maintenance', color: '#47aaa4' },
]

// Порядок — по важности (решение владельца 30.10.2026): зарплата, аренда и
// подписки, долги; за ними на «Расходе» идут «Рассрочки» и «Прочее».
export const EXPENSE_GROUPS: GroupMeta[] = [
  { key: 'salary', label: 'Зарплата', icon: 'banknote', color: '#ee980d' },
  { key: 'rent_subs', label: 'Аренда и подписки', icon: 'building', color: '#8385ff' },
  { key: 'debts', label: 'Долги', icon: 'receipt', color: '#e6535f' },
]

export const OTHER_GROUP: GroupMeta = { key: 'other', label: 'Прочее', icon: 'box', color: '#8b909a' }

/** Платежи банкам по кредитам и рассрочкам компании — строка «Обзора». */
export const BANK_GROUP: GroupMeta = { key: 'installments', label: 'Рассрочки банкам', icon: 'installment', color: '#47aaa4' }

export const TYPE_LABEL: Record<string, string> = {
  income: 'Доход',
  expense: 'Расход',
  transfer: 'Перевод',
  saving: 'Накопление',
}

/** Палитра из 8 цветов для счетов/категорий (модалки настроек). */
export const COLOR_PALETTE = ['#20b965', '#5f7dff', '#ee980d', '#8385ff', '#e6535f', '#47aaa4', '#c45f9b', '#6970d8']

/** QA 17.12.2026: тексты, когда сервер не ответил. Раньше показывали английское
 *  «Network Error» / «Request failed with status code 502» — а 502 сервер
 *  отдаёт ~2 минуты после каждой выкладки, и «Выплатить» могли нажать второй
 *  раз: первый запрос мог уже пройти. Поэтому — «проверьте журнал». */
export const API_ERR_OFFLINE = 'Нет связи с сервером. Проверьте журнал операций, прежде чем повторять'
export const API_ERR_SERVER = 'Сервер не ответил (перезапуск?). Подождите минуту и проверьте журнал, прежде чем повторять'

/** Человекочитаемый текст ошибки API — единый для всего раздела. */
export function apiErr(e: any): string {
  const res = e?.response
  const raw = res?.data?.message
  const m = Array.isArray(raw) ? raw.filter(Boolean).join(', ') : (typeof raw === 'string' ? raw.trim() : '')
  const status = Number(res?.status) || 0
  if (status >= 500) {
    // Свой русский текст сервера оставляем; английский текст прокси
    // («Application failed to respond») и Nest («Internal server error») — нет.
    return m && /[а-яё]/i.test(m) ? m : API_ERR_SERVER
  }
  if (m) return m
  // Запрос ушёл, ответа нет: обрыв связи или таймаут axios. Ошибки,
  // брошенные самой страницей (new Error('Укажите сумму')), — как раньше.
  if (!res && e?.code !== 'ERR_CANCELED'
    && (e?.isAxiosError || e?.request || e?.code === 'ECONNABORTED' || e?.code === 'ERR_NETWORK' || e?.code === 'ETIMEDOUT')) {
    return API_ERR_OFFLINE
  }
  return e?.message || 'Ошибка'
}

/** Скачать CSV (BOM + «;» — чтобы Excel с кириллицей открывал без танцев). */
export function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: any) => {
    const s = v == null ? '' : String(v)
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const csv = '\uFEFF' + rows.map(r => r.map(esc).join(';')).join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  // QA 17.12.2026: iOS Safari и Firefox не скачивают по ссылке вне документа,
  // а ссылку, отозванную сразу после click(), — не успевают прочитать.
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Выбранный месяц хранится в адресе страницы (?ym=2026-08).
 *
 *  Так он переживает переход в карточку («Расход» → «Зарплата»), кнопку
 *  «назад» и обновление страницы: раньше карточка всегда открывалась на
 *  текущем месяце, даже если в списке был выбран другой.
 *
 *  fallback — с какого месяца начинать, если в адресе ничего нет
 *  (у зарплаты это currentSalaryYm, у остальных — currentYm).
 */
export function useYmParam(fallback?: string): [string, (ym: string) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.get('ym') || ''
  const ym = /^\d{4}-\d{2}$/.test(raw) ? raw : (fallback || currentYm())
  const setYm = useCallback((next: string) => {
    setParams(prev => {
      const p = new URLSearchParams(prev)
      p.set('ym', next)
      return p
    }, { replace: true })
  }, [setParams])
  return [ym, setYm]
}

/** Тот же месяц дописываем к ссылке при переходе в карточку раздела. */
export function withYm(path: string, ym: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}ym=${ym}`
}

/** Комментарий к зарплатной операции.
 *
 *  Тип операции (зарплата / аванс / бонус) бэкенд распознаёт по НАЧАЛУ
 *  комментария, поэтому маркер обязан остаться первым словом, а заметка
 *  пользователя дописывается после тире. Затрёшь маркер — операция выпадет
 *  из своей колонки в ведомости и попортит расчёт «к выплате».
 */
export function salaryComment(marker: string, note?: string): string {
  const clean = (note || '').trim()
  return clean ? `${marker} — ${clean}` : marker
}
