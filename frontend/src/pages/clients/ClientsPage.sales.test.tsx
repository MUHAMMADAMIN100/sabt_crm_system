import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Решение владельца 25.12.2026: у менеджера продаж упрощённый список
// клиентов — вкладки «Все / Мои», без красного и «Просрочено», прошедший шаг
// и лид без шага — «Не определено», «Показать ещё» вместо страниц,
// переключатель «WeBrand | Samad» только при доступе к Samad.
const mocks = vi.hoisted(() => ({ user: null as any, get: vi.fn() }))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/lib/api', () => ({
  default: { get: mocks.get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  tokenStore: { getAccess: () => null },
}))

import ClientsPage from './ClientsPage'

const SALES = { id: 'm2', name: 'Сабрина', role: 'sales_manager_smm', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }
const SALES_SAMAD = { ...SALES, extraPermissions: ['samad.clients'] }
const FOUNDER = { id: 'f1', name: 'Владелец', role: 'founder', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }

const day = 86_400_000
const iso = (shift: number) => new Date(Date.now() + shift).toISOString()

/** 25 лидов в базе: у первого срок прошёл, у второго встреча через 3 дня,
 *  у остальных шага нет. */
const LEADS = Array.from({ length: 25 }, (_, i) => ({
  id: `S${i}`,
  name: `Клиент ${i}`,
  status: 'waiting',
  ownerId: 'm2',
  owner: { id: 'm2', name: 'Сабрина' },
  direction: 'smm',
  createdAt: iso(-i * day),
  updatedAt: iso(-i * day),
  ...(i === 0 ? { repeatCallAt: iso(-day) } : {}),
  ...(i === 1 ? { nextContactAt: iso(3 * day) } : {}),
}))

function reply(url: string, params: any = {}): unknown {
  if (url.endsWith('/board')) return { items: LEADS }
  if (url.endsWith('/stats')) return { byStatus: {}, byInterest: {}, total: 25, totalPotential: 0 }
  if (url.endsWith('/list')) {
    // Числа на вкладках — запросы с pageSize 10 без фильтров.
    if (params.pageSize === 10) return { items: [], total: params.owner === 'me' ? 7 : 25, page: 1, pageSize: 10 }
    const page = Number(params.page) || 1
    const size = Number(params.pageSize) || 20
    return { items: LEADS.slice((page - 1) * size, page * size), total: LEADS.length, page, pageSize: size }
  }
  return {}
}

function renderPage(path = '/clients', base: 'webrand' | 'samad' = 'webrand') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><ClientsPage base={base} /></MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Параметры запросов списка (без запросов чисел на вкладках). */
const listCalls = () => mocks.get.mock.calls
  .filter(c => String(c[0]).endsWith('/list') && c[1]?.params?.pageSize !== 10)
  .map(c => c[1].params)

beforeEach(() => {
  mocks.user = SALES
  mocks.get.mockReset().mockImplementation(async (url: string, cfg?: { params?: any }) => ({ data: reply(url, cfg?.params) }))
})

describe('Клиенты у менеджера продаж', () => {
  it('вкладки «Все» (выбрана) и «Мои» с числами, сводка без сумм', async () => {
    renderPage()
    const tabs = within(screen.getByRole('group', { name: 'Чьи клиенты' }))
    expect(tabs.getByRole('button', { name: /^Все/ })).toHaveAttribute('aria-pressed', 'true')
    expect(tabs.getByRole('button', { name: /^Мои/ })).toHaveAttribute('aria-pressed', 'false')
    expect(await screen.findByText('ваших', { exact: false })).toBeInTheDocument()
    await waitFor(() => expect(tabs.getByRole('button', { name: /^Мои/ })).toHaveTextContent('7'))
    expect(screen.queryByText(/в воронке/)).not.toBeInTheDocument()
    // Чипов сроков и селектов «Этап» / «Порядок» в шапке нет — всё в «Фильтрах».
    expect(screen.queryByRole('toolbar', { name: 'Фильтры клиентов' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Этап')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Фильтры/ })).toBeInTheDocument()
  })

  it('«Мои» — запрос списка с owner=me', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: /^Мои/ }))
    await waitFor(() => expect(listCalls().some(p => p.owner === 'me')).toBe(true))
  })

  it('нет «Просрочено»: прошедший и пустой шаг — «Не определено», будущий — обычной подписью', async () => {
    renderPage()
    expect((await screen.findAllByText('Клиент 0')).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Просрочено|просрочено/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Не определено').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/^Встреча · /).length).toBeGreaterThan(0)
  })

  it('«Показать ещё» догружает вторую страницу', async () => {
    renderPage()
    expect(await screen.findByText('Показано 20 из 25')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))
    expect(await screen.findByText('Показано 25 из 25')).toBeInTheDocument()
    expect(listCalls().some(p => p.page === 2)).toBe(true)
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).not.toBeInTheDocument()
  })

  it('«Фильтры»: «Шаг не определён» показывает только лидов без шага и с прошедшим сроком', async () => {
    renderPage()
    await screen.findByText('Показано 20 из 25')
    fireEvent.click(screen.getByRole('button', { name: /Фильтры/ }))
    const panel = screen.getByRole('dialog', { name: 'Фильтры клиентов' })
    fireEvent.click(within(panel).getByLabelText(/Шаг не определён/))
    fireEvent.click(within(panel).getByRole('button', { name: 'Показать' }))
    // 25 лидов, у одного встреча впереди — остаются 24.
    expect(await screen.findByText('Показано 20 из 24')).toBeInTheDocument()
    expect(screen.queryByText('Клиент 1')).not.toBeInTheDocument()
    // На кнопке — число включённых фильтров.
    expect(screen.getByRole('button', { name: /Фильтры/ })).toHaveTextContent('1')
  })

  it('переключатель «WeBrand | Samad» — только при доступе к Samad', async () => {
    renderPage()
    expect(screen.queryByRole('navigation', { name: 'База клиентов' })).not.toBeInTheDocument()
  })

  it('с доступом к Samad — переключатель, текущая база отмечена', async () => {
    mocks.user = SALES_SAMAD
    renderPage()
    const nav = within(screen.getByRole('navigation', { name: 'База клиентов' }))
    expect(nav.getByRole('link', { name: 'WeBrand' })).toHaveAttribute('aria-current', 'page')
    expect(nav.getByRole('link', { name: 'Samad' })).toHaveAttribute('href', '/clients/samad')
    expect(screen.getByRole('heading', { name: 'Клиенты', level: 1 })).toBeInTheDocument()
  })
})

describe('Клиенты у основателя — без изменений', () => {
  it('нет вкладок «Все / Мои» менеджера и «Показать ещё», есть прежние чипы', async () => {
    mocks.user = FOUNDER
    renderPage()
    expect(screen.queryByRole('group', { name: 'Чьи клиенты' })).not.toBeInTheDocument()
    expect(screen.getByRole('toolbar', { name: 'Фильтры клиентов' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Просрочено/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).not.toBeInTheDocument()
  })
})
