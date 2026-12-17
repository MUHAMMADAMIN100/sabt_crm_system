import { describe, expect, it } from 'vitest'
import {
  amountWithDiscount, monthNom, pctLabel, prepayCalc, prepayEndYm, prepayPeriod, prepayShort, untilLabel,
} from './smmPrepay'

// Оплата SMM вперёд (решение владельца 17.12.2026): пример из макета —
// тариф 5 500 с., 3 месяца со скидкой 10% = 14 850 с.

describe('оплата вперёд — подписи периода', () => {
  it('через Новый год — с годами, внутри года — без', () => {
    expect(prepayEndYm('2026-12', 3)).toBe('2027-02')
    expect(prepayPeriod('2026-12', 3)).toBe('декабрь 2026 — февраль 2027')
    expect(prepayPeriod('2027-01', 3)).toBe('январь — март')
    expect(prepayShort('2026-12', '2027-02')).toBe('дек. 2026 – фев. 2027')
    expect(prepayShort('2027-01', '2027-03')).toBe('янв.–мар.')
  })

  it('«За декабрь» и «до февраля»', () => {
    expect(monthNom('2026-12')).toBe('декабрь')
    expect(untilLabel('2027-02')).toBe('до февраля')
  })
})

describe('оплата вперёд — расчёт', () => {
  it('скидка 10% от 16 500 — 14 850, целыми сомони', () => {
    expect(amountWithDiscount(16_500, 10)).toBe(14_850)
    expect(amountWithDiscount(16_500, 0)).toBe(16_500)
    expect(amountWithDiscount(11_000, 5)).toBe(10_450)
    expect(amountWithDiscount(10_500, 15)).toBe(8_925)
  })

  it('полная цена, скидка, процент и сколько выходит в месяц', () => {
    expect(prepayCalc(5_500, 3, 14_850)).toEqual({ full: 16_500, discount: 1_650, pct: 10, perMonth: 4_950, over: false })
    expect(prepayCalc(5_500, 3, 16_500)).toMatchObject({ discount: 0, pct: 0, over: false })
    // Своя сумма: 15 262 из 16 500 — скидка 7,5%.
    expect(pctLabel(prepayCalc(5_500, 3, 15_262.5).pct)).toBe('7,5%')
  })

  it('больше полной цены — нельзя, скидки нет', () => {
    expect(prepayCalc(5_500, 3, 17_000)).toMatchObject({ full: 16_500, discount: 0, over: true })
  })
})
