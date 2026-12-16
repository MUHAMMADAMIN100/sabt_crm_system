import { describe, it, expect } from 'vitest'
import { PROJ_COLORS } from './smmShared'
import { PAUSED_COLOR } from './SmmProjectCard'

// 17.12.2026: 14-й цвет палитры совпадал с цветом паузы — рабочий проект
// выглядел приостановленным.
describe('палитра проектов SMM', () => {
  it('нет цвета паузы', () => {
    expect(PROJ_COLORS.map(c => c.toLowerCase())).not.toContain(PAUSED_COLOR.toLowerCase())
  })
  it('цвета не повторяются', () => {
    expect(new Set(PROJ_COLORS).size).toBe(PROJ_COLORS.length)
  })
})
