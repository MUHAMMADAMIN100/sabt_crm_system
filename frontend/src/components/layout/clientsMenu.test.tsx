import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «База клиентов» в меню (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §3):
// обе базы — раздел раскрывается («База WeBrand», «База Samad»), как «Сотрудники»;
// только Samad — один пункт «База Samad»; только WeBrand — как раньше.
// На телефоне обе базы — группой в «Ещё». У менеджера продаж (25.12.2026) —
// одна ссылка «Клиенты» без подменю (salesMenu.test.tsx).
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

/** Обе базы — админ, которому владелец включил базу Samad. У основателя
 *  с 02.01.2027 своё меню: базы — в «Продажах» (founderMenu.test.tsx). */
const BOTH = userOf('admin', ['samad.clients'])
/** Только Samad — монтажёр, которому владелец включил базу Samad. */
const ONLY_SAMAD = userOf('video_editor', ['samad.clients'])
/** Только WeBrand — админ (clients.view по роли, без Samad). */
const ONLY_WEBRAND = userOf('admin')
/** Менеджер продаж без Samad — подпись «Клиенты», как раньше. */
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
  it('обе базы: раздел раскрывается подпунктами «База WeBrand» и «База Samad»', () => {
    mocks.user = BOTH
    renderSidebar('/clients/samad')
    expect(screen.getByRole('button', { name: /База клиентов/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'База WeBrand' })).toHaveAttribute('href', '/clients')
    expect(screen.getByRole('link', { name: 'База Samad' })).toHaveAttribute('href', '/clients/samad')
  })

  // 19.12.2026: переименование базы Sabt → Samad задело логотип CRM; логотип — «sabt.»
  it('логотип меню — название CRM «sabt», а не имя базы', () => {
    renderSidebar('/clients/samad')
    expect(screen.getByText('sabt')).toBeInTheDocument()
    expect(screen.queryByText('samad')).toBeNull()
  })

  it('обе базы: раздел сворачивается и разворачивается нажатием', () => {
    mocks.user = BOTH
    renderSidebar('/clients')
    const section = screen.getByRole('button', { name: /База клиентов/ })
    fireEvent.click(section)
    expect(screen.queryByRole('link', { name: 'База Samad' })).not.toBeInTheDocument()
    fireEvent.click(section)
    expect(screen.getByRole('link', { name: 'База Samad' })).toBeInTheDocument()
  })

  it('только Samad: один пункт «База Samad», без раздела и без базы WeBrand', () => {
    mocks.user = ONLY_SAMAD
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'База Samad' })).toHaveAttribute('href', '/clients/samad')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
    expect(screen.queryByText('База WeBrand')).not.toBeInTheDocument()
    expect(hrefs()).not.toContain('/clients')
  })

  it('только WeBrand: обычная ссылка «База клиентов», как раньше', () => {
    mocks.user = ONLY_WEBRAND
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'База клиентов' })).toHaveAttribute('href', '/clients')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
    expect(screen.queryByText('База Samad')).not.toBeInTheDocument()
    expect(hrefs()).not.toContain('/clients/samad')
  })

  it('менеджер продаж без Samad: пункт «Клиенты», как раньше', () => {
    mocks.user = SALES
    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'Клиенты' })).toHaveAttribute('href', '/clients')
    expect(hrefs()).not.toContain('/clients/samad')
  })

  // Решение владельца 25.12.2026: у менеджера короткое меню — «Клиенты» одной
  // ссылкой, без подменю баз (переключатель WeBrand | Samad — на самой странице).
  it('менеджер продаж с Samad: одна ссылка «Клиенты», подсвечена и на базе Samad', () => {
    mocks.user = userOf('sales_manager_smm', ['samad.clients'])
    renderSidebar('/clients/samad')
    const link = screen.getByRole('link', { name: 'Клиенты' })
    expect(link).toHaveAttribute('href', '/clients')
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('button', { name: /Клиенты|База клиентов/ })).not.toBeInTheDocument()
    expect(screen.queryByText('База Samad')).not.toBeInTheDocument()
    expect(hrefs()).not.toContain('/clients/samad')
  })

  it('запрет samad.clients у основателя — в «Продажах» только «Клиенты WeBrand»', () => {
    mocks.user = userOf('founder', [], ['samad.clients'])
    renderSidebar('/')
    fireEvent.click(screen.getByRole('button', { name: 'Продажи' }))
    expect(screen.getByRole('link', { name: 'Клиенты WeBrand' })).toHaveAttribute('href', '/clients')
    expect(hrefs()).not.toContain('/clients/samad')
  })
})

describe('нижняя панель телефона — «Ещё»', () => {
  const openMore = () => fireEvent.click(screen.getByRole('button', { name: 'Ещё разделы' }))

  it('обе базы: группа «База клиентов» с «Базой WeBrand» и «Базой Samad»', () => {
    mocks.user = BOTH
    renderAt(<BottomNav />, '/')
    openMore()
    const group = screen.getByRole('button', { name: /База клиентов/ })
    expect(within(group).getByText('2')).toBeInTheDocument()
    fireEvent.click(group)
    expect(screen.getByRole('link', { name: 'База WeBrand' })).toHaveAttribute('href', '/clients')
    expect(screen.getByRole('link', { name: 'База Samad' })).toHaveAttribute('href', '/clients/samad')
  })

  it('только Samad: ссылка на /clients/samad есть, группы и базы WeBrand нет', () => {
    mocks.user = ONLY_SAMAD
    renderAt(<BottomNav />, '/')
    openMore()
    expect(hrefs()).toContain('/clients/samad')
    expect(hrefs()).not.toContain('/clients')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
  })

  it('только WeBrand: ссылка на /clients, как раньше, без базы Samad', () => {
    mocks.user = ONLY_WEBRAND
    renderAt(<BottomNav />, '/')
    openMore()
    expect(hrefs()).toContain('/clients')
    expect(hrefs()).not.toContain('/clients/samad')
    expect(screen.queryByRole('button', { name: /База клиентов/ })).not.toBeInTheDocument()
  })
})
