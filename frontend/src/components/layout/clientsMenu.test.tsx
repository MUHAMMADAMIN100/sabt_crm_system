import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «База клиентов» в меню (19.12.2026, docs/SABT_CLIENTS_SPEC.md §3):
// обе базы — раздел раскрывается («База WeBrand», «База Sabt»), как «Сотрудники»;
// только Sabt — один пункт «База Sabt»; только WeBrand — как раньше.
// На телефоне обе базы — группой в «Ещё».
const mocks = vi.hoisted(() => ({ user: null as any }))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user, logout: () => {} }) }))
// Сервер меню не нужен: счётчики (уведомления, Директ, задачи) — пустые ответы.
vi.mock('@/lib/api', () => ({
  default: {
    get: vi.fn(async () => ({ data: {} })), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn(),
  },
  tokenStore: { getAccess: () => null },
}))
vi.mock('./ShiftButton', () => ({ default: () => null }))

import Sidebar from './Sidebar'
import BottomNav from './BottomNav'

type TestUser = {
  id: string; name: string; role: string; secondaryRole: string | null
  extraPermissions: string[]; deniedPermissions: string[]
}
const userOf = (role: string, extra: string[] = [], denied: string[] = []): TestUser => ({
  id: 'u1', name: 'Тест', role, secondaryRole: null, extraPermissions: extra, deniedPermissions: denied,
})

/** Обе базы — основатель (sabt.clients у него по умолчанию). */
const BOTH = userOf('founder')
/** Только Sabt — монтажёр, которому владелец включил базу Sabt. */
const ONLY_SABT = userOf('video_editor', ['sabt.clients'])
/** Только WeBrand — админ (clients.view по роли, без Sabt). */
const ONLY_WEBRAND = userOf('admin')
/** Менеджер продаж без Sabt — подпись «Клиенты», как раньше. */
const SALES = userOf('sales_manager_smm')

function renderAt(ui: ReactNode, path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const renderSidebar = (path = '/clients') => renderAt(<Sidebar open onClose={() => {}} onToggle={() => {}} />, path)
const hrefs = (): string[] => Array.from(document.querySelectorAll('a')).map(a => a.getAttribute('href') || '')

beforeEach(() => { mocks.user = BOTH })

describe('боковое меню — «База клиентов»', () => {
  it('обе базы: раздел раскрывается подпунктами «База WeBrand» и «База Sabt»', () => {
    mocks.user = BOTH
    renderSidebar('/clients/sabt')
    expect(screen.getByRole('button', { name: /База клиентов/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'База WeBrand' })).toHaveAttribute('href', '/clients')
    expect(screen.getByRole('link', { name: 'База Sabt' })).toHaveAttribute('href', '/clients/sabt')
  })

  it('обе базы: раздел сворачивается и разворачивается нажатием', () => {
    mocks.user = BOTH
    renderSidebar('/clients')
    const section = screen.getByRole('button', { name: /База клиентов/ })
    fireEvent.click(section)
    expect(screen.queryByRole('link', { name: 'База Sabt' })).not.toBeInTheDocument()
    fireEvent.click(section)
    expect(screen.getByRole('link', { name: 'База Sabt' })).toBeInTheDocument()
  })

  it('только Sabt: один пункт «База Sabt», без раздела и без базы WeBrand', () => {
    mocks.user = ONLY_SABT
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'База Sabt' })).toHaveAttribute('href', '/clients/sabt')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
    expect(screen.queryByText('База WeBrand')).not.toBeInTheDocument()
    expect(hrefs()).not.toContain('/clients')
  })

  it('только WeBrand: обычная ссылка «База клиентов», как раньше', () => {
    mocks.user = ONLY_WEBRAND
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'База клиентов' })).toHaveAttribute('href', '/clients')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
    expect(screen.queryByText('База Sabt')).not.toBeInTheDocument()
    expect(hrefs()).not.toContain('/clients/sabt')
  })

  it('менеджер продаж без Sabt: пункт «Клиенты», как раньше', () => {
    mocks.user = SALES
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'Клиенты' })).toHaveAttribute('href', '/clients')
    expect(hrefs()).not.toContain('/clients/sabt')
  })

  it('запрет sabt.clients у основателя — меню как у одной базы WeBrand', () => {
    mocks.user = userOf('founder', [], ['sabt.clients'])
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'База клиентов' })).toHaveAttribute('href', '/clients')
    expect(hrefs()).not.toContain('/clients/sabt')
  })
})

describe('нижняя панель телефона — «Ещё»', () => {
  const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'Ещё разделы' }))

  it('обе базы: группа «База клиентов» с «Базой WeBrand» и «Базой Sabt»', () => {
    mocks.user = BOTH
    renderAt(<BottomNav />, '/')
    openMore()
    const group = screen.getByRole('button', { name: /База клиентов/ })
    expect(within(group).getByText('2')).toBeInTheDocument()
    fireEvent.click(group)
    expect(screen.getByRole('link', { name: 'База WeBrand' })).toHaveAttribute('href', '/clients')
    expect(screen.getByRole('link', { name: 'База Sabt' })).toHaveAttribute('href', '/clients/sabt')
  })

  it('только Sabt: ссылка на /clients/sabt есть, группы и базы WeBrand нет', () => {
    mocks.user = ONLY_SABT
    renderAt(<BottomNav />, '/')
    openMore()
    expect(hrefs()).toContain('/clients/sabt')
    expect(hrefs()).not.toContain('/clients')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
  })

  it('только WeBrand: ссылка на /clients, как раньше, без базы Sabt', () => {
    mocks.user = ONLY_WEBRAND
    renderAt(<BottomNav />, '/')
    openMore()
    expect(hrefs()).toContain('/clients')
    expect(hrefs()).not.toContain('/clients/sabt')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
  })
})
