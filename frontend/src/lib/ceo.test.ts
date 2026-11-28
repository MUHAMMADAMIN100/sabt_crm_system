import { describe, it, expect } from 'vitest'
import {
  addDays, deltaLabel, dushanbeIso, isYmd, num, numInput, parseNum, sentLabel, shortDay, weekRangeLabel, weekStatusLabel, weightSum,
} from './ceo'

describe('Кабинет CEO: недели и даты', () => {
  it('addDays и шапка недели «30 нояб. – 6 дек.»', () => {
    expect(addDays('2026-11-30', 6)).toBe('2026-12-06')
    expect(addDays('2026-11-30', -7)).toBe('2026-11-23')
    expect(shortDay('2026-05-04')).toBe('4 мая')
    expect(weekRangeLabel('2026-11-30', '2026-11-28')).toBe('30 нояб. – 6 дек.')
  })

  it('неделя через Новый год — с годом', () => {
    expect(weekRangeLabel('2026-12-28', '2026-12-30')).toBe('28 дек. – 3 янв. 2027')
  })

  it('«Отправлено в пт 17:40» — по Душанбе, даже ночью после полуночи', () => {
    expect(sentLabel('2026-12-04T12:40:00Z', '2026-11-30')).toBe('пт 17:40')
    expect(sentLabel('2026-12-04T20:10:00Z', '2026-11-30')).toBe('сб 01:10')
    expect(sentLabel('2026-12-08T05:00:00Z', '2026-11-30')).toBe('8 дек. 10:00')
    expect(sentLabel(null)).toBe('')
  })

  it('дедлайн встречи — время Душанбе, а не телефона', () => {
    expect(dushanbeIso('2026-12-02', '15:00')).toBe('2026-12-02T10:00:00.000Z')
  })

  it('isYmd отсекает мусор из адреса', () => {
    expect(isYmd('2026-11-30')).toBe(true)
    expect(isYmd('2026-13-45')).toBe(false)
    expect(isYmd('abc')).toBe(false)
  })
})

describe('Кабинет CEO: числа', () => {
  it('ввод с запятой, пусто и мусор', () => {
    expect(parseNum('7,5')).toBe(7.5)
    expect(parseNum(' 12 ')).toBe(12)
    expect(parseNum('')).toBeNull()
    expect(Number.isNaN(parseNum('abc') as number)).toBe(true)
    expect(numInput(7.5)).toBe('7,5')
    expect(numInput(null)).toBe('')
  })

  it('показ: 7,5 и прочерк', () => {
    expect(num(7.5)).toBe('7,5')
    expect(num(3)).toBe('3')
    expect(num(null)).toBe('—')
  })

  it('изменение индекса', () => {
    expect(deltaLabel(5)).toBe('+5')
    expect(deltaLabel(-3)).toBe('−3')
    expect(deltaLabel(0)).toBe('без изменений')
    expect(deltaLabel(null)).toBeNull()
  })

  it('сумма баллов индекса', () => {
    expect(weightSum({ a: { weight: 30 }, b: { weight: 20 }, c: { weight: 20 }, d: { weight: 10 }, e: { weight: 20 } })).toBe(100)
    expect(weightSum({ a: { weight: 35 }, b: { weight: 15 } })).toBe(50)
  })
})

describe('Кабинет CEO: статус недели', () => {
  const base = { weekStart: '2026-11-30', isFuture: false, submittedAt: null }
  it('план, чек-ин, отправлено', () => {
    expect(weekStatusLabel({ ...base, status: 'plan', hasPlan: false })).toBe('План не составлен')
    expect(weekStatusLabel({ ...base, status: 'draft', hasPlan: true })).toBe('Чек-ин не заполнен')
    expect(weekStatusLabel({ ...base, status: 'plan', hasPlan: true, isFuture: true })).toBe('План составлен')
    expect(weekStatusLabel({ ...base, status: 'submitted', hasPlan: true, submittedAt: '2026-12-04T12:40:00Z' })).toBe('Отправлено в пт 17:40')
  })
})
