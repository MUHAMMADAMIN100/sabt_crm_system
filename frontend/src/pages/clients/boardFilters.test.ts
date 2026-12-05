import { describe, it, expect } from 'vitest'
import { byCreatedDesc, defaultListSort, listSortOf, matchBoard, pinFirst, sourceKey, type BoardFilters } from './boardFilters'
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

describe('новый лид — первым (05.12.2026)', () => {
  const at = (id: string, createdAt: string) => ({ id, name: id, status: 'new', createdAt } as unknown as SalesLead)

  it('по умолчанию — «Сначала новые», с фильтром по сроку — по ближайшему делу', () => {
    expect(defaultListSort('')).toBe('created')
    expect(defaultListSort('overdue')).toBe('next')
    expect(listSortOf(null, '')).toBe('created')
    expect(listSortOf('updated', '')).toBe('updated')
    expect(listSortOf('мусор', 'today')).toBe('next')
  })

  it('новые сверху, лид без даты — в конце', () => {
    const list = [at('old', '2026-04-14T10:00:00Z'), at('none', ''), at('fresh', '2026-12-05T12:00:00Z')]
    expect([...list].sort(byCreatedDesc).map(l => l.id)).toEqual(['fresh', 'old', 'none'])
  })

  it('только что созданный — первым в колонке, остальные в прежнем порядке', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(pinFirst(list, 'c').map(x => x.id)).toEqual(['c', 'a', 'b'])
    expect(pinFirst(list, 'a')).toBe(list)
    expect(pinFirst(list, 'нет')).toBe(list)
    expect(pinFirst(list, null)).toBe(list)
  })
})
