import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

import FeedbackButton, { unseenUpdates } from './FeedbackButton'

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
    await act(async () => { await user.type(screen.getByLabelText('Что случилось?'), 'Не вижу рассрочку за ноябрь') })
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

  it('новости по заявке — красная точка у сотрудника, пока не открыл «Мои заявки»', async () => {
    const user = userEvent.setup()
    localStorage.removeItem('crm-feedback-seen:u1')
    mocks.mine.mockResolvedValue([
      { id: 'a', kind: 'bug', text: 'Не вижу рассрочку', status: 'done', ownerNote: 'Исправили', createdAt: '2026-11-18T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z', resolvedAt: '2026-11-20T10:00:00Z' },
      { id: 'b', kind: 'idea', text: 'Тёмная тема', status: 'new', createdAt: '2026-11-19T10:00:00Z', updatedAt: '2026-11-19T10:00:00Z' },
    ])
    renderAt('/')
    const btn = await screen.findByRole('button', { name: 'Сообщить о проблеме или идее. Новости по заявкам: 1' })
    expect(btn).toHaveTextContent('1')
    await act(async () => { await user.click(btn) })
    await act(async () => { await user.click(screen.getByRole('tab', { name: /Мои заявки/ })) })
    expect(await screen.findByText('Ответ руководителя: Исправили')).toBeInTheDocument()
    expect(screen.getByLabelText('Статус: Сделано')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Сообщить о проблеме или идее' })).toBeInTheDocument())
  })

  it('ссылка из уведомления открывает «Мои заявки»', async () => {
    renderAt('/tasks?feedback=mine')
    expect(await screen.findByRole('tab', { name: /Мои заявки/, selected: true })).toBeInTheDocument()
  })

  it('новостями считаются только смена статуса и ответ после просмотра', () => {
    const items: any[] = [
      { status: 'new', updatedAt: '2026-12-03T10:00:00Z' },
      { status: 'accepted', updatedAt: '2026-12-03T10:00:00Z' },
      { status: 'new', ownerNote: 'Уточните', updatedAt: '2026-12-03T11:00:00Z' },
      { status: 'done', updatedAt: '2026-12-01T10:00:00Z' },
    ]
    expect(unseenUpdates(items, '2026-12-02T00:00:00Z')).toBe(2)
    expect(unseenUpdates(items, '')).toBe(3)
  })

  it('тип заявки — настоящие radio, у поля видимая подпись по типу', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await act(async () => { await user.click(screen.getByRole('button', { name: 'Сообщить о проблеме или идее' })) })
    expect(screen.getByRole('radio', { name: /Ошибка/ })).toBeChecked()
    await act(async () => { await user.click(screen.getByRole('radio', { name: /Идея/ })) })
    expect(screen.getByLabelText('Что улучшить?')).toBeInTheDocument()
  })

  it('при прокрутке вниз кнопка прячется, при прокрутке вверх и у верха — возвращается', () => {
    renderAt('/')
    const btn = screen.getByRole('button', { name: 'Сообщить о проблеме или идее' })
    // Прокручивается <main>, а не окно (16.12.2026).
    const main = document.createElement('main')
    document.body.appendChild(main)
    const scrollTo = (top: number) => {
      Object.defineProperty(main, 'scrollTop', { value: top, configurable: true })
      fireEvent.scroll(main)
    }
    try {
      scrollTo(100)                 // первая точка — только запоминаем
      expect(btn).not.toHaveAttribute('data-hidden')
      scrollTo(300)                 // вниз
      expect(btn).toHaveAttribute('data-hidden', 'true')
      scrollTo(295)                 // дрожь пальца меньше 12px — не трогаем
      expect(btn).toHaveAttribute('data-hidden', 'true')
      scrollTo(200)                 // вверх
      expect(btn).not.toHaveAttribute('data-hidden')
      scrollTo(400)
      expect(btn).toHaveAttribute('data-hidden', 'true')
      scrollTo(10)                  // у самого верха — всегда видна
      expect(btn).not.toHaveAttribute('data-hidden')
      // Прокрутка внутри окна — не про страницу: кнопка не прячется.
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      const list = document.createElement('div')
      dialog.appendChild(list)
      main.appendChild(dialog)
      for (const top of [100, 400]) {
        Object.defineProperty(list, 'scrollTop', { value: top, configurable: true })
        fireEvent.scroll(list)
      }
      expect(btn).not.toHaveAttribute('data-hidden')
    } finally {
      main.remove()
    }
  })

  it('первый же рывок вниз одним событием прячет кнопку — начало страницы известно заранее', () => {
    // Проверка в Chrome 16.12.2026: колесо мыши прокручивало 0 → 500 одним событием,
    // кнопка его только запоминала и оставалась над суммами.
    const main = document.createElement('main')
    document.body.appendChild(main)
    try {
      Object.defineProperty(main, 'scrollTop', { value: 0, configurable: true })
      renderAt('/')
      const btn = screen.getByRole('button', { name: 'Сообщить о проблеме или идее' })
      expect(btn).toHaveAttribute('aria-haspopup', 'dialog')
      Object.defineProperty(main, 'scrollTop', { value: 500, configurable: true })
      fireEvent.scroll(main)
      expect(btn).toHaveAttribute('data-hidden', 'true')
    } finally {
      main.remove()
    }
  })

  it('у владельца подпись кнопки объясняет красное число — и голосом, и при наведении', async () => {
    mocks.user = { id: 'f1', name: 'Мухаммад', role: 'founder', isActive: true }
    renderAt('/')
    const btn = await screen.findByRole('button', { name: 'Сообщить о проблеме или идее. Новых заявок и ошибок: 3' })
    expect(btn).toHaveAttribute('title', 'Сообщить о проблеме или идее. Новых заявок и ошибок: 3')
  })

  it('под «Войти как» кнопки нет', () => {
    mocks.user = { id: 'u1', role: 'employee', impersonator: { id: 'f1', name: 'Владелец' } }
    renderAt('/')
    expect(screen.queryByRole('button', { name: 'Сообщить о проблеме или идее' })).not.toBeInTheDocument()
  })
})
