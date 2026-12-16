import { describe, it, expect } from 'vitest'
import { kpiDay } from './kpiPeriod'

// Карточка KPI показывала «01.12.2026 — 01.01.2027» за декабрь (16.12.2026).
describe('kpiDay', () => {
  it('конец месяца в UTC — 31-е, а не 1-е следующего', () => {
    expect(kpiDay('2026-12-31T23:59:59.999Z')).toBe('31.12.2026')
  })
  it('начало месяца — 1-е', () => {
    expect(kpiDay('2026-12-01T00:00:00.000Z')).toBe('01.12.2026')
  })
})
