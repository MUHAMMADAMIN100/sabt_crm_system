import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SmmProjectCardBox, SmmProjectMiniBox, type SmmCard } from './SmmProjectCard'

// Проект на паузе (16.12.2026, заявка Навруза): карточка серая, вместо нормы и
// процента — «на паузе».
const card = (over: Partial<SmmCard> = {}): SmmCard => ({
  id: 'p1', name: 'Sabt', color: '#10b981', day: 1, reels: 7, posts: 4, norm: 11, left: 3, pct: 64, ...over,
})

describe('карточка SMM-проекта на паузе', () => {
  it('обычная карточка — норма и остаток', () => {
    render(<SmmProjectCardBox c={card()} />)
    expect(screen.getByText('11/3')).toBeTruthy()
    expect(screen.queryByText(/на паузе/)).toBeNull()
  })

  it('на паузе — подпись с датой, без нормы', () => {
    render(<SmmProjectCardBox c={card({ paused: true, pausedLabel: '9 декабря' })} />)
    expect(screen.getByText(/на паузе с 9 декабря/)).toBeTruthy()
    expect(screen.queryByText('11/3')).toBeNull()
    expect(screen.queryByText(/цикл с/)).toBeNull()
  })

  it('на паузе без даты — просто «на паузе»', () => {
    render(<SmmProjectCardBox c={card({ paused: true })} />)
    expect(screen.getByText('на паузе')).toBeTruthy()
  })

  it('мини-карточка схемы: вместо процента — «на паузе»', () => {
    render(<SmmProjectMiniBox c={card({ paused: true })} />)
    expect(screen.getByText('на паузе')).toBeTruthy()
    expect(screen.queryByText('64%')).toBeNull()
  })
})
