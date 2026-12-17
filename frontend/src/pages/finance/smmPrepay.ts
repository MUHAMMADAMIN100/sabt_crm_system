// Оплата SMM вперёд на несколько месяцев со скидкой (решение владельца
// 17.12.2026, макет «SMM: оплата вперёд со скидкой»). Чистые расчёты окна
// оплаты и подписи — сервер считает то же самое (smm-prepay.logic).

import { shiftYm } from './finlib'

export const PREPAY_MONTH_CHOICES = [2, 3, 6, 12] as const
export const PREPAY_DISCOUNTS = [0, 5, 10, 15] as const

const NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const SHORT = ['янв.', 'фев.', 'мар.', 'апр.', 'май', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.']

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100
const parts = (ym: string) => ym.split('-').map(Number) as [number, number]

/** Последний оплаченный месяц: startYm + n − 1. */
export const prepayEndYm = (startYm: string, n: number) => shiftYm(startYm, Math.max(1, n) - 1)

/** «декабрь — февраль»; через год — с годами: «декабрь 2026 — февраль 2027». */
export function prepayPeriod(startYm: string, n: number): string {
  const endYm = prepayEndYm(startYm, n)
  const [fy, fm] = parts(startYm)
  const [ty, tm] = parts(endYm)
  return fy === ty ? `${NOM[fm - 1]} — ${NOM[tm - 1]}` : `${NOM[fm - 1]} ${fy} — ${NOM[tm - 1]} ${ty}`
}

/** «дек.–фев.» — коротко, для строки таблицы и подтверждения. */
export function prepayShort(fromYm: string, toYm: string): string {
  const [fy, fm] = parts(fromYm)
  const [ty, tm] = parts(toYm)
  return fy === ty ? `${SHORT[fm - 1]}–${SHORT[tm - 1]}` : `${SHORT[fm - 1]} ${fy} – ${SHORT[tm - 1]} ${ty}`
}

/** «декабрь» — для «За декабрь». */
export const monthNom = (ym: string) => NOM[parts(ym)[1] - 1] ?? ym

/** «до февраля». */
export const untilLabel = (toYm: string) => `до ${GEN[parts(toYm)[1] - 1]}`

/** Сумма со скидкой pct% от полной цены — целыми сомони. */
export const amountWithDiscount = (full: number, pct: number) => Math.round((full * (100 - pct)) / 100)

export interface PrepayCalc {
  /** Полная цена: тариф × месяцы. */
  full: number
  /** Скидка в сомони (не меньше нуля). */
  discount: number
  /** Скидка в процентах, до десятых. */
  pct: number
  /** Сколько выходит в месяц. */
  perMonth: number
  /** Получено больше полной цены — так записать нельзя. */
  over: boolean
}

export function prepayCalc(tariff: number, months: number, amount: number): PrepayCalc {
  const full = r2((Number(tariff) || 0) * months)
  const amt = r2(amount)
  const discount = r2(Math.max(0, full - amt))
  return {
    full,
    discount,
    pct: full > 0 ? Math.round((discount / full) * 1000) / 10 : 0,
    perMonth: months > 0 ? r2(amt / months) : 0,
    over: amt > full + 0.005,
  }
}

/** «10%», «7,5%». */
export const pctLabel = (pct: number) => `${String(pct).replace('.', ',')}%`
