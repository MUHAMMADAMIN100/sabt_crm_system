import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Меню основателя (решение владельца 02.01.2027, макет «Сейчас → Станет»):
// Панель, Директ, Финансы, Сотрудники, СММ, Разработка, Управление (Компас,
// Кабинет CEO, Схемы бизнеса), Продажи (с клиентами); под «Ещё» — Игра и
// ИИ-помощник; уведомления — колокольчик. Всего 30 ссылок вместо 48.
const mocks = vi.hoisted(() => ({ user: null as any }))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user, logout: () => {} }) }))
vi.mock('@/lib/api', () => ({
  default: {
    get: vi.fn(async () => ({ data: {} })), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn(),
  },
  tokenStore: { getAccess: () => null },
}))
vi.mock('./ShiftButton', () => ({ default: () => null }))

import Sidebar from './Sidebar'
import BottomNav from './BottomNav'

const userOf = (role: string, denied: string[] = []) => ({
  id: 'u1', name: 'Тест', role, secondaryRole: null, extraPermissions: [], deniedPermissions: denied, isActive: true,
})

function renderAt(ui: ReactNode, path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}
const renderSidebar = (path = '/') => renderAt(<Sidebar open onClose={() => {}} onToggle={() => {}} />, path)
const nav = () => screen.getByRole('navigation')
const navHrefs = () => {
  const out: (string | null)[] = []
  nav().querySelectorAll('a').forEach(a => out.push(a.getAttribute('href')))
  return out
}
/** Пункты верхнего уровня: у ссылки — адрес, у раздела — его название. */
const topLevel = () => {
  const ul = nav().querySelector('ul') as HTMLUListElement
  const out: (string | null | undefined)[] = []
  for (let i = 0; i < ul.children.length; i++) {
    const el = ul.children[i].firstElementChild as HTMLElement
    out.push(el.tagName === 'A' ? el.getAttribute('href') : el.textContent?.trim())
  }
  return out
}
/** Раскрыть все разделы и «Ещё» (свёрнутые — по одному нажатию). */
function expandAll() {
  for (const name of ['Финансы', 'Сотрудники', 'СММ', 'Разработка', 'Управление', 'Продажи']) {
    fireEvent.click(within(nav()).getByRole('button', { name }))
  }
  fireEvent.click(within(nav()).getByRole('button', { name: 'Ещё' }))
}

const ALL_30 = [
  '/', '/direct',
  '/finance', '/finance/income', '/finance/expense', '/finance/planning', '/finance/transactions', '/finance/settings',
  '/employees', '/employees/week', '/employees/activity', '/employees/kpi', '/employee-access', '/security-log',
  '/smm/control', '/smm/projects', '/smm/stories', '/casting', '/smm',
  '/dev/projects', '/dev-board', '/dev-board/kpi',
  '/compass', '/ceo', '/schemes',
  '/sales', '/clients', '/clients/samad',
  '/game', '/ai',
]

beforeEach(() => { mocks.user = userOf('founder') })

describe('боковое меню основателя', () => {
  it('порядок: Панель, Директ, Финансы, Сотрудники, СММ, Разработка, Управление, Продажи, «Ещё»', () => {
    renderSidebar('/')
    expect(topLevel()).toEqual(['/', '/direct', 'Финансы', 'Сотрудники', 'СММ', 'Разработка', 'Управление', 'Продажи', 'Ещё'])
  })

  it('всего 30 ссылок — ровно как в макете, в этом порядке', () => {
    renderSidebar('/')
    expandAll()
    expect(navHrefs()).toEqual(ALL_30)
  })

  it('убранного в меню нет; уведомления — колокольчик под меню', () => {
    renderSidebar('/')
    expandAll()
    for (const to of ['/notifications', '/test-new', '/stories-check', '/crm-feedback', '/archive', '/files',
      '/tariffs', '/employees/org', '/employees/sales-plan', '/finance/transport', '/finance/inventory',
      '/finance/activity', '/dev-board/reports', '/calendar', '/game/world']) {
      expect(navHrefs()).not.toContain(to)
    }
    expect(screen.getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
  })

  it('«Управление» раскрыто на «Кабинете CEO» и подсвечивает его', () => {
    renderSidebar('/ceo')
    expect(screen.getByRole('link', { name: 'Кабинет CEO' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Компас' })).toHaveAttribute('href', '/compass')
    expect(screen.getByRole('link', { name: 'Схемы бизнеса' })).toHaveAttribute('href', '/schemes')
  })

  it('«Продажи» раскрыты на базе Samad: подсвечена она, а не WeBrand', () => {
    renderSidebar('/clients/samad')
    expect(screen.getByRole('link', { name: 'Клиенты Samad' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Клиенты WeBrand' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Аналитика и заявки' })).toHaveAttribute('href', '/sales')
  })

  it('«Кастинг» — внутри «СММ», «Доступы» и журнал — внутри «Сотрудников»', () => {
    renderSidebar('/casting')
    expect(screen.getByRole('link', { name: 'Кастинг' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(nav()).getByRole('button', { name: 'Сотрудники' }))
    expect(screen.getByRole('link', { name: 'Доступы' })).toHaveAttribute('href', '/employee-access')
    expect(screen.getByRole('link', { name: 'Журнал безопасности' })).toHaveAttribute('href', '/security-log')
  })

  it('на странице игры «Ещё» раскрыто само, «Игра» — одна ссылка', () => {
    renderSidebar('/game/world')
    expect(screen.getByRole('link', { name: 'Игра' })).toHaveAttribute('href', '/game')
    expect(screen.queryByRole('link', { name: 'Бизнесы' })).not.toBeInTheDocument()
  })

  it('запрет базы Samad убирает «Клиенты Samad», WeBrand остаётся', () => {
    mocks.user = userOf('founder', ['samad.clients'])
    renderSidebar('/')
    fireEvent.click(within(nav()).getByRole('button', { name: 'Продажи' }))
    expect(screen.getByRole('link', { name: 'Клиенты WeBrand' })).toHaveAttribute('href', '/clients')
    expect(navHrefs()).not.toContain('/clients/samad')
  })

  it('у админа меню прежнее: без «Управления», журнал и уведомления — пунктами', () => {
    mocks.user = userOf('admin')
    renderSidebar('/')
    expect(within(nav()).queryByRole('button', { name: 'Управление' })).not.toBeInTheDocument()
    expect(navHrefs()).toContain('/security-log')
    expect(navHrefs()).toContain('/notifications')
  })
})

describe('телефон основателя', () => {
  it('на панели — Панель, Директ, Финансы; в «Ещё» — группы как в меню', () => {
    renderAt(<BottomNav />, '/')
    expect(navHrefs()).toEqual(['/', '/direct', '/finance'])
    fireEvent.click(screen.getByRole('button', { name: 'Ещё разделы' }))
    const counts: Record<string, string> = { Финансы: '6', Сотрудники: '6', СММ: '5', Разработка: '3', Управление: '3', Продажи: '3' }
    for (const [title, n] of Object.entries(counts)) {
      const group = screen.getByRole('button', { name: new RegExp(`^${title}`) })
      expect(within(group).getByText(n)).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: /Игра/ })).toHaveAttribute('href', '/game')
    expect(screen.getByRole('link', { name: /ИИ-помощник/ })).toHaveAttribute('href', '/ai')
    expect(screen.getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
    expect(screen.queryByText('Тест новый')).not.toBeInTheDocument()
    expect(screen.queryByText('Транспорт сотрудникам')).not.toBeInTheDocument()
  })

  it('группа «Финансы» — шесть подпунктов, без транспорта и инвентаря', () => {
    renderAt(<BottomNav />, '/')
    fireEvent.click(screen.getByRole('button', { name: 'Ещё разделы' }))
    fireEvent.click(screen.getByRole('button', { name: /^Финансы/ }))
    for (const name of ['Обзор', 'Доход', 'Расход', 'Планирование', 'Транзакции', 'Настройки']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument()
    }
    expect(screen.queryByRole('link', { name: 'Инвентарь' })).not.toBeInTheDocument()
  })
})
