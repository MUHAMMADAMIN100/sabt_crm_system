import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Короткое меню менеджера продаж (решение владельца 25.12.2026): «оставляем
// только Сегодня, Клиенты, Директ и Календарь». «Ещё» нет; уведомления —
// маленький колокольчик (в подвале меню и в полосе сверху на телефоне);
// профиль, смена и «Выйти» на телефоне — по аватару. У остальных ролей
// меню не меняется.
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
import SalesTopBar from './SalesTopBar'

const userOf = (role: string, secondaryRole: string | null = null) => ({
  id: 'u1', name: 'Сабрина Тестова', role, secondaryRole, extraPermissions: [] as string[], deniedPermissions: [] as string[],
})

function renderAt(ui: ReactNode, path = '/') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const renderSidebar = (path = '/') => renderAt(<Sidebar open onClose={() => {}} onToggle={() => {}} />, path)
/** Ссылки внутри меню (<nav>), без профиля и колокольчика в подвале. */
const menuHrefs = () => Array.from(screen.getByRole('navigation').querySelectorAll('a')).map(a => a.getAttribute('href'))
const SHORT = ['/', '/clients', '/direct', '/calendar']

beforeEach(() => { mocks.user = userOf('sales_manager_smm') })

describe('боковое меню менеджера продаж — четыре раздела', () => {
  it.each(['sales_manager_smm', 'sales_manager_dev'])('%s: Сегодня, Клиенты, Директ, Календарь и колокольчик', role => {
    mocks.user = userOf(role)
    renderSidebar()
    expect(menuHrefs()).toEqual(SHORT)
    expect(screen.queryByRole('button', { name: /^Ещё/ })).not.toBeInTheDocument()
    for (const name of ['Задачи', 'Игра', 'Компас', 'Архив', 'Файлы', 'ИИ-помощник']) {
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: /СММ/ })).not.toBeInTheDocument()
    // Уведомления — не пункт меню, а колокольчик в строке профиля.
    expect(within(screen.getByRole('navigation')).queryByRole('link', { name: /Уведомления/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
  })

  it('со второй ролью SMM — полное меню, как раньше: «СММ» не пропадает', () => {
    mocks.user = userOf('sales_manager_smm', 'smm_specialist')
    renderSidebar()
    expect(screen.getByRole('button', { name: /СММ/ })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
    expect(menuHrefs().length).toBeGreaterThan(SHORT.length)
  })

  // Меню основателя с 02.01.2027 (founderMenu.test.tsx): «Ещё» на месте, а
  // уведомления — колокольчиком, как у менеджера, а не пунктом меню.
  it('основатель: «Ещё» на месте, уведомления — колокольчик, не пункт меню', () => {
    mocks.user = userOf('founder')
    renderSidebar()
    expect(screen.getByRole('button', { name: /Финансы/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Ещё/ }))
    expect(within(screen.getByRole('navigation')).queryByRole('link', { name: 'Уведомления' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
  })
})

describe('нижняя панель телефона у менеджера — без «Ещё»', () => {
  it('Сегодня · Клиенты · + · Директ · Календарь', () => {
    renderAt(<BottomNav />)
    expect(menuHrefs()).toEqual(SHORT)
    expect(screen.getByRole('button', { name: 'Создать' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ещё разделы' })).not.toBeInTheDocument()
  })

  it('«+» у менеджера — «Записать итог», как в карточке клиента', () => {
    renderAt(<BottomNav />)
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
    expect(screen.getAllByText('Записать итог').length).toBeGreaterThan(0)
    expect(screen.queryByText('Записать звонок')).not.toBeInTheDocument()
    expect(screen.getAllByText('Новый лид').length).toBeGreaterThan(0)
  })

  it('у остальных ролей «Ещё» осталось', () => {
    mocks.user = userOf('admin')
    renderAt(<BottomNav />)
    expect(screen.getByRole('button', { name: 'Ещё разделы' })).toBeInTheDocument()
  })
})

describe('полоса сверху на телефоне — колокольчик и профиль', () => {
  it('менеджер: колокольчик ведёт в уведомления, по аватару — профиль, смена и выход', () => {
    renderAt(<SalesTopBar />)
    expect(screen.getByRole('link', { name: 'Уведомления' })).toHaveAttribute('href', '/notifications')
    fireEvent.click(screen.getByRole('button', { name: 'Профиль, смена и выход' }))
    const sheet = screen.getByRole('dialog', { name: 'Профиль' })
    expect(within(sheet).getByRole('link', { name: /Сабрина Тестова/ })).toHaveAttribute('href', '/profile')
    expect(within(sheet).getByRole('button', { name: 'Выйти' })).toBeInTheDocument()
  })

  it('шторка профиля — модальная: фокус на «Закрыть», Escape закрывает и возвращает фокус на аватар', () => {
    renderAt(<SalesTopBar />)
    const avatar = screen.getByRole('button', { name: 'Профиль, смена и выход' })
    fireEvent.click(avatar)
    const sheet = screen.getByRole('dialog', { name: 'Профиль' })
    expect(sheet).toHaveAttribute('aria-modal', 'true')
    expect(within(sheet).getByRole('button', { name: 'Закрыть' })).toHaveFocus()
    // «Выйти» — спокойная кнопка, не красная.
    expect(within(sheet).getByRole('button', { name: 'Выйти' }).className).not.toMatch(/text-red/)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Профиль' })).not.toBeInTheDocument()
    expect(avatar).toHaveFocus()
  })

  it('у основателя и у менеджера со второй ролью полосы нет', () => {
    mocks.user = userOf('founder')
    const { container, unmount } = renderAt(<SalesTopBar />)
    expect(container).toBeEmptyDOMElement()
    unmount()
    mocks.user = userOf('sales_manager_dev', 'smm_specialist')
    const second = renderAt(<SalesTopBar />)
    expect(second.container).toBeEmptyDOMElement()
  })
})
