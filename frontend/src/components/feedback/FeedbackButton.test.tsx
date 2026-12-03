import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Кнопка «Сообщить о проблеме» (03.12.2026).
const mocks = vi.hoisted(() => ({
  user: { id: 'u1', name: 'Сабрина', role: 'sales_manager_dev', isActive: true } as any,
  create: vi.fn(),
  mine: vi.fn(),
  counts: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/crmFeedback.api', () => ({
  crmKeys: { all: ['crm-care'], counts: ['crm-care', 'counts'], mine: ['crm-care', 'mine'] },
  crmFeedbackApi: { create: mocks.create, mine: mocks.mine, counts: mocks.counts },
}))

import FeedbackButton from './FeedbackButton'

const renderAt = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>
      <FeedbackButton />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('FeedbackButton', () => {
  beforeEach(() => {
    mocks.user = { id: 'u1', name: 'Сабрина', role: 'sales_manager_dev', isActive: true }
    mocks.create.mockReset().mockResolvedValue({ id: 'f1' })
    mocks.mine.mockReset().mockResolvedValue([])
    mocks.counts.mockReset().mockResolvedValue({ feedbackNew: 2, errorsOpen: 1 })
  })

  it('отправляет отзыв вместе со страницей, где был человек', async () => {
    const user = userEvent.setup()
    window.history.pushState({}, '', '/finance/expense/salary?ym=2026-11')
    renderAt('/finance/expense/salary?ym=2026-11')
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сообщить о проблеме или идее' })) })
    await act(async () => { await user.type(screen.getByLabelText('Текст отзыва'), 'Не вижу рассрочку за ноябрь') })
    await act(async () => { await user.click(screen.getByRole('button', { name: /Отправить/ })) })
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
    const body = mocks.create.mock.calls[0][0]
    expect(body).toMatchObject({ text: 'Не вижу рассрочку за ноябрь', kind: 'bug' })
    expect(body.context).toMatchObject({ path: '/finance/expense/salary', search: '?ym=2026-11' })
    expect(body.context.startedTypingAt).toBeTruthy()
  })

  it('у сотрудника нет счётчика, у основателя — новые отзывы и ошибки', async () => {
    renderAt('/')
    expect(mocks.counts).not.toHaveBeenCalled()
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    renderAt('/')
    expect(await screen.findByText('3')).toBeInTheDocument()
  })

  it('под «Войти как» кнопки нет', () => {
    mocks.user = { id: 'u1', role: 'employee', impersonator: { id: 'f1', name: 'Владелец' } }
    renderAt('/')
    expect(screen.queryByRole('button', { name: 'Сообщить о проблеме или идее' })).not.toBeInTheDocument()
  })
})
