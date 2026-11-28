import { describe, it, expect } from 'vitest'
import { matchBoard, sourceKey, type BoardFilters } from './boardFilters'
import type { SalesLead } from '@/types/sales'

const none: BoardFilters = { q: '', due: '', source: '', hold: false, callRequested: false }
const lead = (leadSource: string | null) => ({ id: 'l1', name: 'Кафе', status: 'new', leadSource } as unknown as SalesLead)

describe('фильтр «Источник» на доске (28.11.2026)', () => {
  it('«Instagram» и «instagram » — один источник', () => {
    expect(sourceKey(' instagram ')).toBe(sourceKey('Instagram'))
    expect(matchBoard(lead('instagram'), { ...none, source: 'Instagram' })).toBe(true)
    expect(matchBoard(lead('Instagram'), { ...none, source: 'instagram' })).toBe(true)
  })

  it('другой источник и пустой не подходят', () => {
    expect(matchBoard(lead('Сайт'), { ...none, source: 'Instagram' })).toBe(false)
    expect(matchBoard(lead(null), { ...none, source: 'Instagram' })).toBe(false)
  })
})
