// «Куда смотреть» (владелец 05.12.2026, п.13): колокольчик с числом вместо трёх карточек.
// Скрытый «до завтра» ход не считается; выключенный вид не показывается и не считается;
// выбор переживает перезагрузку; режим «строкой» — одна строка над картой.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  MOVES_PREFS_KEY, MovesBell, MovesStrip, readMovesPrefs, todayYmd, useMoves, visibleMoves, type Move,
} from './MovesBell'

const MOVES: Move[] = [
  { kind: 'stalled', text: 'Sabt стоит 5 дней', townId: 'sabt', userId: null },
  { kind: 'overdue', text: 'Просрочки у Азама', townId: 'smm', userId: 'u1' },
  { kind: 'free', text: 'Фарзод свободен', townId: null, userId: 'u2' },
]
const action = () => ({ href: '/game/world', canGive: false })

function Harness({ moves = MOVES }: { moves?: Move[] }) {
  const s = useMoves(moves)
  return (
    <MemoryRouter>
      <MovesStrip s={s} action={action} />
      <MovesBell s={s} action={action} />
    </MemoryRouter>
  )
}

beforeEach(() => { window.localStorage.clear() })
afterEach(() => { cleanup() })

describe('visibleMoves', () => {
  it('без скрытых на сегодня и без выключенных видов', () => {
    const day = todayYmd()
    const p = { mode: 'bell' as const, kinds: ['stalled', 'overdue'] as Move['kind'][], hidden: { 'stalled:sabt:-': day }, seen: [] }
    expect(visibleMoves(MOVES, p, day).map(m => m.kind)).toEqual(['overdue'])
    // вчерашнее «скрыть до завтра» уже не действует
    expect(visibleMoves(MOVES, { ...p, hidden: { 'stalled:sabt:-': '2000-01-01' } }, day).map(m => m.kind)).toEqual(['stalled', 'overdue'])
  })

  it('испорченная запись в браузере — настройки по умолчанию', () => {
    window.localStorage.setItem(MOVES_PREFS_KEY, '{bad json')
    expect(readMovesPrefs().mode).toBe('bell')
    expect(readMovesPrefs().kinds).toHaveLength(5)
  })
})

describe('MovesBell', () => {
  it('колокольчик с числом; над картой ничего нет; список открывается по нажатию', () => {
    render(<Harness />)
    expect(screen.queryByRole('region', { name: 'Куда смотреть' })).not.toBeInTheDocument()
    const bell = screen.getByRole('button', { name: 'Куда смотреть: 3' })
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(bell)
    expect(bell).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: 'Куда смотреть' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Скрыть до завтра:/ })).toHaveLength(3)
  })

  it('«Скрыть до завтра» убирает ход из числа, и это переживает перезагрузку', () => {
    const { unmount } = render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Куда смотреть: 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть до завтра: Sabt стоит 5 дней' }))
    expect(screen.getByRole('button', { name: 'Куда смотреть: 2' })).toBeInTheDocument()
    unmount()
    render(<Harness />)
    expect(screen.getByRole('button', { name: 'Куда смотреть: 2' })).toBeInTheDocument()
  })

  it('выключенный вид не показывается и не считается', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Куда смотреть: 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Что показывать' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Свободные люди' }))
    expect(screen.getByRole('button', { name: 'Куда смотреть: 2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }))
    expect(screen.queryByText('Фарзод свободен')).not.toBeInTheDocument()
  })

  it('режим «Строкой над картой» — одна строка с самым важным ходом и «Все (N)»', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Куда смотреть: 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Что показывать' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Строкой над картой' }))
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    const strip = screen.getByRole('region', { name: 'Куда смотреть' })
    expect(strip).toHaveTextContent('Sabt стоит 5 дней')
    expect(strip).not.toHaveTextContent('Фарзод свободен')
    expect(screen.getByRole('button', { name: 'Все (3)' })).toBeInTheDocument()
  })

  it('«Не показывать» — без числа, колокольчик остаётся (чтобы включить обратно)', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Куда смотреть: 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Что показывать' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Не показывать' }))
    expect(screen.getByRole('button', { name: 'Куда смотреть' })).toBeInTheDocument()
  })
})
