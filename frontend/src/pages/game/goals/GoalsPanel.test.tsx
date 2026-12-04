import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «Личное развитие» (05.12.2026): дома-цели и отметка «Сделал сегодня».
const mocks = vi.hoisted(() => ({
  user: { id: 'u1', name: 'Мадина Каримова', role: 'employee', isActive: true } as any,
  get: vi.fn(), post: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/lib/api', () => ({ default: { get: mocks.get, post: mocks.post, put: vi.fn() } }))

import GoalsPanel from './GoalsPanel'

const goal = (over: Record<string, any> = {}) => ({
  id: 'g1', userId: 'u1', userName: 'Мадина Каримова', title: 'Английский 20 минут', kind: 'personal',
  targetDays: 21, status: 'active', checkins: 3, checkedToday: false, streak: 2, stage: 1,
  createdAt: '2026-12-01T09:00:00Z', approvedAt: '2026-12-01T10:00:00Z', reason: null,
  ...over,
})

function renderPanel(props: Record<string, any> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}><GoalsPanel {...props} /></QueryClientProvider>)
}

describe('GoalsPanel', () => {
  beforeEach(() => {
    mocks.user = { id: 'u1', name: 'Мадина Каримова', role: 'employee', isActive: true }
    mocks.get.mockReset(); mocks.post.mockReset()
    mocks.get.mockResolvedValue({
      data: {
        mine: [
          goal(),
          goal({ id: 'g2', title: 'Зал', checkedToday: true, checkins: 5, streak: 5, stage: 2 }),
          goal({ id: 'g3', title: 'Звонки', kind: 'business', status: 'pending', checkins: 0, streak: 0, stage: 0 }),
          goal({ id: 'g4', title: 'Старая', status: 'archived' }),
        ],
        toApprove: [],
      },
    })
  })

  it('рисует дома: дни, серию, кнопки и «ждёт одобрения»', async () => {
    renderPanel()
    expect(await screen.findByText('Английский 20 минут')).toBeInTheDocument()
    expect(screen.getByText('3 из 21 дня')).toBeInTheDocument()
    expect(screen.getByLabelText('Серия 2 дня подряд')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Сделал сегодня: Английский 20 минут' })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Отмечено/ })).toBeDisabled()
    expect(screen.getByText('ждёт одобрения')).toBeInTheDocument()
    expect(screen.queryByText('Старая')).not.toBeInTheDocument()
    // три цели в работе — новую не поставить
    expect(screen.getByRole('button', { name: /Новая цель/ })).toBeDisabled()
  })

  it('«Сделал сегодня» шлёт отметку и сразу показывает «Отмечено»', async () => {
    mocks.post.mockResolvedValue({ data: goal({ checkedToday: true, checkins: 4, streak: 3 }) })
    renderPanel()
    const btn = await screen.findByRole('button', { name: 'Сделал сегодня: Английский 20 минут' })
    mocks.get.mockResolvedValue({ data: { mine: [goal({ checkedToday: true, checkins: 4, streak: 3 }), goal({ id: 'g2', title: 'Зал', checkedToday: true })], toApprove: [] } })
    await userEvent.click(btn)
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/game/goals/g1/checkin', {}))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Отмечено/ })).toHaveLength(2))
    expect(screen.getByText('+1 день')).toBeInTheDocument()
    expect(screen.queryByText(/опыт/)).toBeNull()
  })

  it('сотрудник отправляет цель на одобрение, основатель — «Начать»', async () => {
    mocks.get.mockResolvedValue({ data: { mine: [goal()], toApprove: [] } })
    renderPanel()
    await userEvent.click(await screen.findByRole('button', { name: /Новая цель/ }))
    // форма — прямо в панели, без окна поверх
    expect(await screen.findByRole('form', { name: 'Новая цель' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Отправить основателю' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('form', { name: 'Новая цель' })).toBeNull()
  })

  it('«Убрать цель» спрашивает прямо на карточке и шлёт архив', async () => {
    mocks.get.mockResolvedValue({ data: { mine: [goal()], toApprove: [] } })
    mocks.post.mockResolvedValue({ data: goal({ status: 'archived' }) })
    renderPanel()
    await userEvent.click(await screen.findByRole('button', { name: 'Убрать цель «Английский 20 минут»' }))
    expect(screen.getByRole('group', { name: 'Убрать цель «Английский 20 минут»?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Убрать' }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/game/goals/g1/archive', {}))
  })

  it('у основателя кнопка «Начать»', async () => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    mocks.get.mockResolvedValue({ data: { mine: [goal()], toApprove: [] } })
    renderPanel()
    await userEvent.click(await screen.findByRole('button', { name: /Новая цель/ }))
    expect(await screen.findByRole('button', { name: 'Начать' })).toBeInTheDocument()
  })
})
