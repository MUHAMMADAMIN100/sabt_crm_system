import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectFormModal } from './FinForms'
import { exactSmmProject, freeSmmProjects, nameKey, suggestFor } from './smmSuggest'

// Решение владельца 18.12.2026: в «Доход → SMM → + Проект» как варианты —
// проекты SMM, которых ещё нет в «Финансах»; выбранный сразу связывается.

const mocks = vi.hoisted(() => ({
  createProject: vi.fn(),
  financeManagers: vi.fn(),
  linkClient: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  financeApi: { createProject: mocks.createProject },
  smmPaymentsApi: { financeManagers: mocks.financeManagers, linkClient: mocks.linkClient },
  usersApi: { list: vi.fn() },
  projectsApi: {},
}))
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'u1', role: 'founder' } }) }))

const MANAGERS = {
  canAssign: true, canLink: true, clients: [], managers: [],
  projects: [
    { id: 'crm-zarina', name: 'Зарина Бьюти', taken: false, hasClient: false },
    { id: 'crm-alif', name: 'Alif', taken: false, hasClient: false },
    { id: 'crm-chrono', name: 'Chrono', taken: true, hasClient: true },
  ],
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}

describe('подсказки проектов SMM — расчёт', () => {
  it('только без клиента в «Финансах», по алфавиту', () => {
    // Порядок сортировки для русского зависит от ICU — сравниваем состав.
    expect(freeSmmProjects(MANAGERS.projects).map((p) => p.name).sort()).toEqual(['Alif', 'Зарина Бьюти'])
    // Старый ответ сервера без hasClient — по «уже связан».
    expect(freeSmmProjects([{ id: 'a', name: 'A', taken: true }, { id: 'b', name: 'B', taken: false }]).map((p) => p.id)).toEqual(['b'])
    expect(freeSmmProjects(null)).toEqual([])
  })

  it('свои проекты агентства — NAMO, Sabt, SAMAD, Webrand — не предлагаются (18.12.2026)', () => {
    const own = ['Webrand', 'NAMO', 'Sabt', 'SAMAD', 'WeBrand'].map((name, i) => ({ id: `own-${i}`, name, taken: false, hasClient: false }))
    const client = { id: 'crm-almosi', name: 'РЕСТОРАН АЛМОСИ', taken: false, hasClient: false }
    expect(freeSmmProjects([...own, client]).map((p) => p.id)).toEqual(['crm-almosi'])
  })

  it('фильтр по набранному и точное совпадение без регистра, «ё» и порядка слов', () => {
    const free = freeSmmProjects(MANAGERS.projects)
    expect(suggestFor(free, '').length).toBe(2)
    expect(suggestFor(free, 'зар').map((p) => p.id)).toEqual(['crm-zarina'])
    expect(nameKey('Бьюти  Зарина!')).toBe(nameKey('зарина бьюти'))
    expect(exactSmmProject(free, 'бьюти зарина')?.id).toBe('crm-zarina')
    expect(exactSmmProject(free, 'Зар')).toBeNull()
    expect(exactSmmProject([...free, { id: 'x', name: 'ALIF' }], 'alif')).toBeNull()
  })
})

describe('«Новый проект» в «Доход → SMM»', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset())
    mocks.financeManagers.mockResolvedValue(MANAGERS)
    mocks.createProject.mockResolvedValue({ id: 'fin-new' })
    mocks.linkClient.mockResolvedValue(MANAGERS)
  })

  it('выбор подсказки подставляет название, «Добавить» связывает клиента с проектом SMM', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" onClose={onClose} />)
    const chip = await screen.findByRole('button', { name: 'Зарина Бьюти' })
    expect(screen.queryByRole('button', { name: 'Chrono' })).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Проекты SMM, которых нет в «Финансах»' })).toBeInTheDocument()

    await user.click(chip)
    expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('Зарина Бьюти')
    expect(screen.getByRole('button', { name: 'Зарина Бьюти' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Alif' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Тариф / сумма'), '4000')
    await user.click(screen.getByRole('button', { name: 'Добавить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.createProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'Зарина Бьюти', direction: 'smm', tariff: 4000 }))
    expect(mocks.linkClient).toHaveBeenCalledWith('fin-new', 'crm-zarina')
  })

  it('своё новое название — подсказки прячутся, связи нет', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" onClose={onClose} />)
    await screen.findByRole('button', { name: 'Alif' })
    await user.type(screen.getAllByRole('textbox')[0], 'Новый клиент')
    expect(screen.queryByRole('group', { name: 'Проекты SMM, которых нет в «Финансах»' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Добавить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.linkClient).not.toHaveBeenCalled()
  })

  it('другие направления — без подсказок и без запроса', async () => {
    wrap(<ProjectFormModal direction="development" onClose={() => undefined} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Добавить' })).toBeInTheDocument())
    expect(mocks.financeManagers).not.toHaveBeenCalled()
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })
})
