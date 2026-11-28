import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TariffsPage from './TariffsPage'

// «SMM-тарифы»: кнопки показываем по тем же правам, что проверяет сервер
// (27.11.2026). Править тариф — tariffs.manage (роль основная или вторая),
// удалять — отдельное право tariffs.delete: у руководителя SMM его нет, и
// кнопка «Удалить» ему не нужна — сервер всё равно отвечал отказом.

const state = vi.hoisted(() => ({ user: null as any, list: vi.fn() }))

vi.mock('@/services/api.service', () => ({
  smmTariffsApi: {
    list: state.list, get: vi.fn(), create: vi.fn(), update: vi.fn(),
    toggleActive: vi.fn(), clone: vi.fn(), remove: vi.fn(),
  },
}))
vi.mock('@/store/auth.store', () => ({
  useAuthStore: (sel: any) => sel({ user: state.user }),
}))

// Свой тариф: у стандартных (Start и др.) с 28.11.2026 нет «Редактировать».
const TARIFF = {
  id: 't1', name: 'Start (копия)', description: null, monthlyPrice: 3499,
  storiesPerMonth: 30, reelsPerMonth: 4, postsPerMonth: 3, designsPerMonth: 0,
  adsIncluded: false, shootingDaysPerMonth: 0, reportsPerMonth: 1, revisionLimit: 2,
  durationDays: 30, isActive: true, createdAt: '2026-01-01T00:00:00.000Z',
}

async function renderAs(user: Record<string, unknown>, name = 'Start (копия)') {
  state.user = { id: 'u1', ...user }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><TariffsPage /></QueryClientProvider>)
  // Карточка тарифа на экране — значит, список загрузился.
  await screen.findByText(name)
}

describe('«SMM-тарифы»: кнопки по правам', () => {
  beforeEach(() => {
    state.list.mockReset()
    state.list.mockResolvedValue([TARIFF])
  })

  it('руководитель SMM правит тариф, но кнопки «Удалить» у него нет', async () => {
    await renderAs({ role: 'smm_director' })
    expect(screen.getByTitle('Редактировать')).toBeInTheDocument()
    expect(screen.getByTitle('Дублировать')).toBeInTheDocument()
    expect(screen.queryByTitle('Удалить')).toBeNull()
  })

  it('роль руководителя SMM вторая — кнопки те же', async () => {
    await renderAs({ role: 'videographer', secondaryRole: 'smm_director' })
    expect(screen.getByTitle('Редактировать')).toBeInTheDocument()
    expect(screen.queryByTitle('Удалить')).toBeNull()
  })

  it('администратор видит «Удалить»', async () => {
    await renderAs({ role: 'admin' })
    expect(screen.getByTitle('Редактировать')).toBeInTheDocument()
    expect(screen.getByTitle('Удалить')).toBeInTheDocument()
  })

  it('основатель — тоже, и цену тарифа', async () => {
    await renderAs({ role: 'founder' })
    expect(screen.getByTitle('Удалить')).toBeInTheDocument()
    expect(screen.queryByText('Цену видит основатель')).toBeNull()
  })

  it('личный запрет на удаление убирает кнопку и у администратора', async () => {
    await renderAs({ role: 'admin', deniedPermissions: ['tariffs.delete'] })
    expect(screen.getByTitle('Редактировать')).toBeInTheDocument()
    expect(screen.queryByTitle('Удалить')).toBeNull()
  })

  it('стандартный тариф: нет «Редактировать» и «Выключить», «Дублировать» есть', async () => {
    state.list.mockResolvedValue([{ ...TARIFF, name: 'Start' }])
    await renderAs({ role: 'smm_director' }, 'Start')
    expect(screen.queryByTitle('Редактировать')).toBeNull()
    expect(screen.queryByTitle('Выключить')).toBeNull()
    expect(screen.getByTitle('Дублировать')).toBeInTheDocument()
    expect(screen.getByText('Стандартный — правьте копию')).toBeInTheDocument()
  })

  it('без права на тарифы кнопок нет вовсе', async () => {
    await renderAs({ role: 'smm_specialist' })
    expect(screen.queryByTitle('Редактировать')).toBeNull()
    expect(screen.queryByTitle('Удалить')).toBeNull()
  })
})
