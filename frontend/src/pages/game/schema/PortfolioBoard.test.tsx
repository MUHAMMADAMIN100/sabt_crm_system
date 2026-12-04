import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { FactRequest, Town, TownBuilding, WorldView } from '@/types/game'
import PortfolioBoard from './PortfolioBoard'

// «Схема всех проектов» (05.12.2026): дорожки бизнесов с цифрами, движение, заявки, клики.

const bld = (id: string, name: string, fact: number, plan: number, x: number, extra: Partial<TownBuilding> = {}): TownBuilding => ({
  id, type: 'office', color: '#60A5FA', name, unit: 'шт.', plan, fact, level: 1, x, y: 100, source: { type: 'manual' }, ...extra,
})

const town = (id: string, name: string, buildings: TownBuilding[], roads: [string, string][]): Town & { jobs: [] } => ({
  id, brand: name, name, kind: 'startup', stage: 'MVP', sub: '', color: '#2DD4BF', goal: '', hall: { x: 0, y: 100 },
  districts: [], buildings, roads, crm: { projectIds: [], directions: [] }, attentionTarget: 50, team: [], mayorId: null, jobs: [],
})

const req: FactRequest = {
  id: 'r1', townId: 't1', townName: 'Namo', buildingId: 'b1', buildingName: 'Клиенты', unit: 'шт.', userId: 'u1', userName: 'Самад',
  delta: 2, note: '', status: 'pending', createdAt: '2026-12-04T10:00:00Z', decidedAt: null, decidedByName: null, reason: null,
}

const momentum = (dir: 'up' | 'stopped', daysIdle: number) => ({ dir, text: dir === 'up' ? 'больше, чем на прошлой' : 'нет задач', doneWeek: dir === 'up' ? 5 : 0, doneLastWeek: 2, daysIdle })

const data = {
  portfolio: [
    { townId: 't1', name: 'Namo', brand: 'Namo', kind: 'startup', momentum: momentum('up', 0), attention: { share: 0, target: 0, points: 0, daysSince: null, text: '' }, team: [{ userId: 'u1', name: 'Самад', share: 1, energy: 80 }], energyAvg: null, milestone: '', money: null },
    { townId: 't2', name: 'Sabt', brand: 'Sabt', kind: 'startup', momentum: momentum('stopped', 12), attention: { share: 0, target: 0, points: 0, daysSince: null, text: '' }, team: [], energyAvg: null, milestone: '', money: null },
  ],
  requests: [req],
  moves: [],
  investedShare: 0,
  towns: [
    town('t1', 'Namo', [bld('b1', 'Клиенты', 12, 30, 100), bld('b2', 'Сайт', 3, 5, 300, { mode: 'level' })], [['b1', 'b2']]),
    town('t2', 'Sabt', [bld('b3', 'Лиды', 0, 20, 100)], []),
  ],
  team: [],
  startupPath: [],
} as unknown as WorldView

function setup() {
  const onOpenTown = vi.fn()
  const onOpenStage = vi.fn()
  render(<PortfolioBoard data={data} onOpenTown={onOpenTown} onOpenStage={onOpenStage} />)
  return { onOpenTown, onOpenStage }
}

describe('PortfolioBoard', () => {
  it('сводка одной строкой: растут, стоят, заявок', () => {
    setup()
    expect(screen.getByTestId('pb-summary').textContent?.replace(/\s*·\s*/g, ' · ').replace(/\s+/g, ' ')).toContain('Растут 1 · стоят 1 · заявок 1')
  })

  it('этапы с цифрами: сделано/план, уровень, «не начато»', () => {
    setup()
    const clients = screen.getByRole('button', { name: /Клиенты: 12 из 30/ })
    expect(within(clients).getByText('12')).toBeInTheDocument()
    expect(within(clients).getByText('/30')).toBeInTheDocument()
    expect(screen.getByText('ур. 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Лиды: 0 из 20, не начато/ })).toBeInTheDocument()
    expect(screen.getByText('не начато')).toBeInTheDocument()
    expect(screen.getAllByText(/\d+%/).length).toBeGreaterThan(0)
  })

  it('движение и метка простоя больше 7 дней', () => {
    setup()
    expect(screen.getByText('растёт')).toBeInTheDocument()
    expect(screen.getByText(/стоит 12 дн\./)).toBeInTheDocument()
    expect(screen.getByText('1 заявка')).toBeInTheDocument()
  })

  it('клик по этапу открывает этап, по названию — город', async () => {
    const user = userEvent.setup()
    const { onOpenTown, onOpenStage } = setup()
    await user.click(screen.getByRole('button', { name: /Клиенты: 12 из 30/ }))
    expect(onOpenStage).toHaveBeenCalledWith('t1', 'b1')
    await user.click(screen.getByRole('button', { name: 'Sabt' }))
    expect(onOpenTown).toHaveBeenCalledWith('t2')
  })

  it('денег нет', () => {
    setup()
    expect(document.body.textContent).not.toMatch(/сомони|\$|руб/)
  })
})
