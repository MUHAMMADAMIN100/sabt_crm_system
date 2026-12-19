import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «База Sabt» (19.12.2026, docs/SABT_CLIENTS_SPEC.md): страница, карточка лида
// и окна ходят на /sabt-clients/*; база WeBrand — по-прежнему на /clients/*
// и /sales/*. Мок — сам axios-клиент: проверяем настоящие адреса запросов.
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

import ClientsPage from './ClientsPage'
import LeadDrawer from '@/components/sales/LeadDrawer'
import LeadCreateModal from '@/components/sales/LeadCreateModal'
import { LeadBaseContext, type LeadBase } from '@/components/sales/leadBase'

const FOUNDER = { id: 'f1', name: 'Владелец', role: 'founder', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }
/** Менеджер, которому владелец включил базу Sabt. */
const SABT_MANAGER = {
  id: 'm1', name: 'Мадина', role: 'sales_manager_smm', secondaryRole: null, extraPermissions: ['sabt.clients'], deniedPermissions: [],
}

const leadOf = (over: Record<string, unknown> = {}) => ({
  id: 'L1', name: 'ЖК «Сомон»', status: 'contract', ownerId: 'f1', owner: { id: 'f1', name: 'Владелец' },
  direction: null, createdAt: '2026-12-19T08:00:00Z', updatedAt: '2026-12-19T08:00:00Z', ...over,
})

/** Ответ сервера по адресу: пустая база, лид L1 и его пустая история. */
function reply(url: string): unknown {
  if (url.endsWith('/board')) return { items: [] }
  if (url.endsWith('/list')) return { items: [], total: 0, page: 1, pageSize: 20 }
  if (url.endsWith('/stats')) return { byStatus: {}, byInterest: {}, total: 0, totalPotential: 0 }
  if (url.endsWith('/events')) return []
  if (url.endsWith('/L1')) return mocks.lead
  return {}
}

/** Все адреса, на которые сайт ходил. */
const urls = (): string[] =>
  [...mocks.get.mock.calls, ...mocks.post.mock.calls, ...mocks.patch.mock.calls, ...mocks.del.mock.calls].map(c => String(c[0]))

function renderUi(ui: ReactNode, path = '/clients') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const inBase = (base: LeadBase, ui: ReactNode) => <LeadBaseContext.Provider value={base}>{ui}</LeadBaseContext.Provider>

beforeEach(() => {
  mocks.user = FOUNDER
  mocks.lead = leadOf()
  mocks.get.mockReset().mockImplementation(async (url: string) => ({ data: reply(url) }))
  mocks.post.mockReset().mockImplementation(async (_url: string, body: any) => ({ data: leadOf({ ...body, id: 'L2', status: 'new' }) }))
  // Сервер запоминает правку: повторная загрузка карточки отдаёт новый этап.
  mocks.patch.mockReset().mockImplementation(async (_url: string, body: any) => {
    mocks.lead = { ...mocks.lead, ...body }
    return { data: mocks.lead }
  })
  mocks.del.mockReset().mockResolvedValue({ data: {} })
})

describe('ClientsPage — база Sabt', () => {
  it('доска, список и сводка — с /sabt-clients/*, заголовок «База Sabt»', async () => {
    renderUi(<ClientsPage base="sabt" />, '/clients/sabt')
    expect(screen.getByRole('heading', { name: 'База Sabt', level: 1 })).toBeInTheDocument()
    await waitFor(() => expect(urls()).toEqual(expect.arrayContaining([
      '/sabt-clients/board', '/sabt-clients/list', '/sabt-clients/stats',
    ])))
    expect(urls().filter(u => !u.startsWith('/sabt-clients'))).toEqual([])
  })

  it('пустая база — подсказка и кнопка «Добавить клиента»', async () => {
    renderUi(<ClientsPage base="sabt" />, '/clients/sabt')
    expect(await screen.findByText('В базе Sabt пока нет клиентов')).toBeInTheDocument()
    expect(screen.getByText(/Добавьте первого застройщика/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Добавить клиента' })).toBeInTheDocument()
  })
})

describe('ClientsPage — база WeBrand без изменений', () => {
  it('ходит на /clients/*, заголовок «Клиенты», пустая база — как раньше', async () => {
    renderUi(<ClientsPage />)
    expect(screen.getByRole('heading', { name: 'Клиенты', level: 1 })).toBeInTheDocument()
    await waitFor(() => expect(urls()).toEqual(expect.arrayContaining([
      '/clients/board', '/clients/list', '/clients/stats',
    ])))
    expect(urls().some(u => u.startsWith('/sabt-clients'))).toBe(false)
    expect(await screen.findByText('Пока нет лидов')).toBeInTheDocument()
  })
})

describe('Карточка лида по базе', () => {
  it('Sabt: лид и история — с /sabt-clients/*; «Выиграно» — сразу этап, без «Передать в работу»', async () => {
    // Лид ведёт основатель, открыл менеджер с доступом: в базе Sabt работать
    // с ним может любой, у кого есть право (SABT_CLIENTS_SPEC §1.3).
    mocks.user = SABT_MANAGER
    renderUi(inBase('sabt', <LeadDrawer leadId="L1" onClose={() => {}} />))

    expect(await screen.findByRole('heading', { name: 'ЖК «Сомон»' })).toBeInTheDocument()
    await waitFor(() => expect(urls()).toEqual(expect.arrayContaining(['/sabt-clients/L1', '/sabt-clients/leads/L1/events'])))

    fireEvent.click(screen.getByRole('button', { name: 'Выиграно' }))
    await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith('/sabt-clients/L1', { status: 'won' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Выиграно' })).not.toBeInTheDocument())
    expect(screen.queryByText('Передать в работу')).not.toBeInTheDocument()
    expect(urls().filter(u => !u.startsWith('/sabt-clients'))).toEqual([])
  })

  it('WeBrand: лид и история — с /clients/* и /sales/*; «Выиграно» открывает «Передать в работу»', async () => {
    renderUi(<LeadDrawer leadId="L1" onClose={() => {}} />)

    expect(await screen.findByRole('heading', { name: 'ЖК «Сомон»' })).toBeInTheDocument()
    await waitFor(() => expect(urls()).toEqual(expect.arrayContaining(['/clients/L1', '/sales/leads/L1/events'])))

    fireEvent.click(screen.getByRole('button', { name: 'Выиграно' }))
    expect(await screen.findByRole('heading', { name: 'Передать в работу' })).toBeInTheDocument()
    expect(mocks.patch).not.toHaveBeenCalled()
    expect(urls().some(u => u.startsWith('/sabt-clients'))).toBe(false)
  })

  it('WeBrand: чужой лид менеджер другого направления только смотрит (как раньше)', async () => {
    mocks.user = SABT_MANAGER
    renderUi(<LeadDrawer leadId="L1" onClose={() => {}} />)
    expect(await screen.findByRole('heading', { name: 'ЖК «Сомон»' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Выиграно' })).not.toBeInTheDocument()
  })
})

describe('Новый лид по базе', () => {
  it('Sabt: POST /sabt-clients, поля «Направление» нет даже у основателя', async () => {
    renderUi(inBase('sabt', <LeadCreateModal open onClose={() => {}} />))
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'ЖК «Навбахор»' } })
    fireEvent.click(screen.getByRole('button', { name: 'Все поля' }))
    expect(screen.queryByLabelText('Направление')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать лид' }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/sabt-clients')
    expect(body).toMatchObject({ name: 'ЖК «Навбахор»', status: 'new' })
    expect(body).not.toHaveProperty('direction')
  })

  it('WeBrand: POST /clients, у основателя есть «Направление»', async () => {
    renderUi(<LeadCreateModal open onClose={() => {}} />)
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'Кафе «Роҳат»' } })
    fireEvent.click(screen.getByRole('button', { name: 'Все поля' }))
    expect(screen.getByLabelText('Направление')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать лид' }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    expect(mocks.post.mock.calls[0][0]).toBe('/clients')
  })
})
