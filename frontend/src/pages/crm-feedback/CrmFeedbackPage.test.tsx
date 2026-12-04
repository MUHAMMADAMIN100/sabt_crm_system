import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «Заявки о CRM» (03.12.2026): владелец видит список, числа и что сделано.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  list: vi.fn(), counts: vi.fn(), update: vi.fn(), errors: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/crmFeedback.api', () => ({
  crmKeys: {
    all: ['crm-care'], counts: ['crm-care', 'counts'], mine: ['crm-care', 'mine'],
    feedback: (s: string) => ['crm-care', 'feedback', s], errors: (s: string) => ['crm-care', 'errors', s],
  },
  crmFeedbackApi: { list: mocks.list, counts: mocks.counts, update: mocks.update, errors: mocks.errors },
}))

import CrmFeedbackPage, { feedbackAge } from './CrmFeedbackPage'

const items = [
  { id: '1', userName: 'Сабрина', kind: 'bug', text: 'Не вижу рассрочку', status: 'new', createdAt: '2026-12-01T10:00:00Z', context: { path: '/finance' } },
  { id: '2', userName: 'Бехруз', kind: 'idea', text: 'Тёмная тема', status: 'done', createdAt: '2026-12-01T10:00:00Z', resolvedAt: '2026-12-02T10:00:00Z' },
  { id: '3', userName: 'Сабрина', kind: 'question', text: 'Где отпуск?', status: 'accepted', createdAt: '2026-12-02T10:00:00Z' },
]

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/crm-feedback']}>
      <CrmFeedbackPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('CrmFeedbackPage', () => {
  beforeEach(() => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    mocks.list.mockReset().mockResolvedValue(items)
    mocks.counts.mockReset().mockResolvedValue({ feedbackNew: 1, errorsOpen: 0 })
    mocks.update.mockReset().mockResolvedValue({})
  })

  it('числа по статусам и весь список', async () => {
    renderPage()
    expect(await screen.findByText('Не вижу рассрочку')).toBeInTheDocument()
    const stats = screen.getByRole('group', { name: 'Статусы' })
    expect(within(stats).getByRole('button', { name: /Все\s*3/ })).toBeInTheDocument()
    expect(within(stats).getByRole('button', { name: /Сделано\s*1/ })).toBeInTheDocument()
    expect(within(stats).getByRole('button', { name: /В работе\s*1/ })).toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledWith('all')
  })

  it('фильтр по статусу и сотруднику', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Не вижу рассрочку')
    await act(async () => { await user.click(screen.getByRole('button', { name: /Сделано\s*1/ })) })
    expect(screen.queryByText('Не вижу рассрочку')).not.toBeInTheDocument()
    expect(screen.getByText('Тёмная тема')).toBeInTheDocument()
    await act(async () => { await user.click(screen.getByRole('button', { name: /Все\s*3/ })) })
    await act(async () => { await user.selectOptions(screen.getByLabelText('Сотрудник'), 'Сабрина') })
    expect(screen.queryByText('Тёмная тема')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Все\s*2/ })).toBeInTheDocument()
  })

  it('«Сделано» в раскрытой строке', async () => {
    const user = userEvent.setup()
    renderPage()
    // findBy — вне act: внутри act React не перерисует страницу, пока колбэк не закончится,
    // и строка с ответом сервера так и не появится.
    const row = await screen.findByText('Не вижу рассрочку')
    await act(async () => { await user.click(row) })
    await act(async () => { await user.click(screen.getByRole('button', { name: /^Сделано$/ })) })
    expect(mocks.update).toHaveBeenCalledWith('1', { status: 'done' })
  })

  it('сколько ждёт и когда сделано', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    expect(feedbackAge(items[0] as any, now)).toBe('ждёт 3 дн.')
    expect(feedbackAge(items[1] as any, now)).toMatch(/^сделано 2 дек/)
  })

  it('возраст — по календарным дням: вчерашняя вечерняя заявка — «вчера»', () => {
    const now = new Date('2026-12-04T09:00:00').getTime()
    const at = (iso: string) => ({ status: 'new', createdAt: new Date(iso).toISOString() }) as any
    expect(feedbackAge(at('2026-12-03T18:00:00'), now)).toBe('вчера')
    expect(feedbackAge(at('2026-12-04T08:00:00'), now)).toBe('сегодня')
    expect(feedbackAge(at('2026-12-02T23:00:00'), now)).toBe('ждёт 2 дн.')
  })

  it('не основателю — только сообщение', async () => {
    mocks.user = { id: 'u1', role: 'employee', isActive: true }
    renderPage()
    expect(screen.getByText('Заявки и журнал ошибок видит только основатель.')).toBeInTheDocument()
    expect(mocks.list).not.toHaveBeenCalled()
  })
})
