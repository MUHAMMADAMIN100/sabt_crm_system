import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Простая карточка лида у менеджера продаж (решение владельца 25.12.2026,
// CARD_SPEC §1): одна главная кнопка «Записать итог», лесенка этапов только
// показывает этап, редкое — в меню «⋯». У основателя — прежняя карточка.
const mocks = vi.hoisted(() => ({
  user: null as any,
  lead: null as any,
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/lib/api', () => ({
  default: { get: mocks.get, post: mocks.post, patch: mocks.patch, put: vi.fn(), delete: mocks.del },
  tokenStore: { getAccess: () => null },
}))
// Окно «Записать итог» пишет другой помощник — здесь только проверяем, что оно открылось и с чем.
vi.mock('@/components/sales/ResultSheet', () => ({
  default: (p: { initialKind?: string }) => <div data-testid="result-sheet">{p.initialKind ?? 'выбор'}</div>,
}))

import LeadDrawer from '@/components/sales/LeadDrawer'

const FOUNDER = { id: 'f1', name: 'Владелец', role: 'founder', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }
const MANAGER = { id: 'm1', name: 'Мадина', role: 'sales_manager_smm', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }

const PAST = '2026-01-10T09:00:00Z'
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()

const leadOf = (over: Record<string, unknown> = {}) => ({
  id: 'L1', name: 'Кафе «Роҳат»', status: 'waiting', ownerId: 'm1', owner: { id: 'm1', name: 'Мадина' },
  direction: 'smm', contactPhone: '+992 90 123 45 67', sphere: 'Общепит', leadSource: 'Instagram',
  createdAt: '2026-12-19T08:00:00Z', updatedAt: '2026-12-19T08:00:00Z', ...over,
})

function reply(url: string): unknown {
  if (url.endsWith('/events')) return []
  if (url.endsWith('/L1')) return mocks.lead
  return {}
}

function renderCard() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/clients']}>
        <LeadDrawer leadId="L1" onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Действия с клиентом' }))

beforeEach(() => {
  mocks.user = MANAGER
  mocks.lead = leadOf()
  mocks.get.mockReset().mockImplementation(async (url: string) => ({ data: reply(url) }))
  mocks.post.mockReset().mockResolvedValue({ data: {} })
  mocks.patch.mockReset().mockImplementation(async (_url: string, body: any) => {
    mocks.lead = { ...mocks.lead, ...body }
    return { data: mocks.lead }
  })
  mocks.del.mockReset().mockResolvedValue({ data: {} })
})

describe('Карточка лида у менеджера продаж', () => {
  it('одна главная кнопка «Записать итог», без лесенки «На этап» и кнопки «Выиграно»', async () => {
    renderCard()
    expect(await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })).toBeInTheDocument()
    expect(screen.getByText('Общепит · Instagram')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Записать итог' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Позвонить' })).toHaveAttribute('href', expect.stringMatching(/^tel:/))
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/992901234567')
    expect(screen.queryByRole('button', { name: /^На этап/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Выиграно' })).not.toBeInTheDocument()
    // Полоса этапа только показывает.
    expect(screen.getByRole('list', { name: 'Этап: Контакт' })).toBeInTheDocument()
    expect(screen.getByText('Этап меняется сам по итогам')).toBeInTheDocument()
  })

  it('«Записать итог» открывает окно итога', async () => {
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Записать итог' }))
    expect(screen.getByTestId('result-sheet')).toBeInTheDocument()
  })

  it('меню «⋯»: передать коллеге, пауза, сменить этап, изменить данные, проиграно, удалить', async () => {
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    openMenu()
    expect(screen.getAllByRole('menuitem').map(b => b.textContent)).toEqual([
      'Передать коллеге', 'На паузу', 'Сменить этап', 'Изменить данные', 'Проиграно', 'Удалить',
    ])
  })

  it('прошедший шаг — «Не определено», без «просрочено»', async () => {
    mocks.lead = leadOf({ repeatCallAt: PAST, nextStepAt: PAST, nextStep: 'Отправить КП' })
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    expect(screen.getByText('Не определено')).toBeInTheDocument()
    expect(screen.queryByText(/просрочено/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Отправить КП')).not.toBeInTheDocument()
  })

  it('будущий шаг виден словами', async () => {
    mocks.lead = leadOf({ nextStepAt: inDays(3), nextStep: 'Отправить КП' })
    renderCard()
    expect(await screen.findByText('Отправить КП')).toBeInTheDocument()
    expect(screen.queryByText('Не определено')).not.toBeInTheDocument()
  })

  it('«⋯ → Сменить этап → Выиграно» в WeBrand открывает «Передать в работу», этап сам не меняется', async () => {
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Сменить этап' }))
    expect(screen.getByRole('menuitemradio', { name: 'Контакт' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Выиграно' }))
    expect(await screen.findByRole('heading', { name: 'Передать в работу' })).toBeInTheDocument()
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('«⋯ → Сменить этап → КП» сохраняет этап', async () => {
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Сменить этап' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'КП' }))
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith('/clients/L1', { status: 'proposal' }))
  })

  it('пока этап сохраняется — «Сменить этап» и «На паузу» недоступны, «⋯» занят', async () => {
    let finish: (v: unknown) => void = () => {}
    mocks.patch.mockReset().mockImplementation(() => new Promise(r => { finish = r }))
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Сменить этап' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'КП' }))
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledTimes(1))

    const more = screen.getByRole('button', { name: 'Действия с клиентом' })
    await waitFor(() => expect(more).toHaveAttribute('aria-busy', 'true'))
    openMenu()
    expect(screen.getByRole('menuitem', { name: 'Сменить этап' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'На паузу' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'Изменить данные' })).toBeEnabled()

    finish({ data: { ...mocks.lead, status: 'proposal' } })
    await waitFor(() => expect(more).not.toHaveAttribute('aria-busy'))
    if (!screen.queryByRole('menu')) openMenu()
    expect(screen.getByRole('menuitem', { name: 'Сменить этап' })).toBeEnabled()
  })

  it('«Удалить» — только после подтверждения', async () => {
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Удалить' }))
    expect(mocks.del).not.toHaveBeenCalled()
    expect(screen.getByText('Удалить лид?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    await waitFor(() => expect(mocks.del).toHaveBeenCalledWith('/clients/L1'))
  })

  it('чужой лид — только смотреть: нет «Записать итог» и меню «⋯»', async () => {
    mocks.lead = leadOf({ ownerId: 'x1', owner: { id: 'x1', name: 'Другой' }, direction: 'dev' })
    renderCard()
    await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })
    expect(screen.queryByRole('button', { name: 'Записать итог' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Действия с клиентом' })).not.toBeInTheDocument()
  })
})

describe('Карточка лида у основателя — прежняя', () => {
  it('лесенка этапов с «Выиграно», без простой карточки', async () => {
    mocks.user = FOUNDER
    mocks.lead = leadOf({ status: 'contract', ownerId: 'f1', owner: { id: 'f1', name: 'Владелец' } })
    renderCard()
    expect(await screen.findByRole('heading', { name: 'Кафе «Роҳат»' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Выиграно' })).toBeInTheDocument()
    expect(screen.queryByText('Этап меняется сам по итогам')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Записать итог' })).not.toBeInTheDocument()
  })
})
