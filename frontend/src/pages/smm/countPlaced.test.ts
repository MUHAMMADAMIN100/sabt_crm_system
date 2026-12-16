import { describe, it, expect } from 'vitest'
import { countPlaced } from './smmShared'

// «Запланировано в календаре» на странице проекта (16.12.2026): у Sabt было
// «5 из 11», потому что считали «норма − всё в «Не запланировано»», а там
// лежали готовые съёмки. Теперь считаем рилсы и посты на датах цикла.
const P = 'p1'
const cyc = { start: '2026-12-01', end: '2026-12-31' }

describe('countPlaced', () => {
  it('считает рилсы и посты на датах цикла, включая вышедшие', () => {
    const n = countPlaced([
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned', date: '2026-12-05' },
      { projectId: P, kind: 'publication', contentType: 'design', status: 'published', date: '2026-12-10' },
      { projectId: P, kind: 'publication', contentType: 'video', status: 'on_review', date: '2026-12-31' },
    ], P, cyc)
    expect(n).toBe(3)
  })

  it('не считает сторис, подготовку, отменённое, чужой проект и даты вне цикла', () => {
    const n = countPlaced([
      { projectId: P, kind: 'publication', contentType: 'story', status: 'published', date: '2026-12-05' },
      { projectId: P, kind: 'shoot', contentType: undefined, status: 'published', date: '2026-12-05' },
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'cancelled', date: '2026-12-05' },
      { projectId: 'p2', kind: 'publication', contentType: 'reel', status: 'planned', date: '2026-12-05' },
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned', date: '2026-11-30' },
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned', date: '2027-01-01' },
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned' },
    ], P, cyc)
    expect(n).toBe(0)
  })

  it('цикл через два месяца (с 15-го) — считает обе части', () => {
    const n = countPlaced([
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned', date: '2026-11-20' },
      { projectId: P, kind: 'publication', contentType: 'design', status: 'planned', date: '2026-12-10' },
      { projectId: P, kind: 'publication', contentType: 'reel', status: 'planned', date: '2026-12-15' },
    ], P, { start: '2026-11-15', end: '2026-12-14' })
    expect(n).toBe(2)
  })
})
