import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// «Схемы бизнеса» (18.12.2026): только основатель; доска (engine) ставится с данными с сервера.
const mocks = vi.hoisted(() => ({
  user: { id: 'f1', name: 'Владелец', role: 'founder', isActive: true } as any,
  getBoard: vi.fn(), saveBoard: vi.fn(), getData: vi.fn(), getTasks: vi.fn(), createTask: vi.fn(),
  mount: vi.fn(), destroy: vi.fn(), setData: vi.fn(), setTasks: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/schemes.api', () => ({
  schemesKeys: {
    all: ['schemes'], board: ['schemes', 'board'], data: (ym: string) => ['schemes', 'data', ym], tasks: ['schemes', 'tasks'],
  },
  schemesApi: {
    getBoard: mocks.getBoard, saveBoard: mocks.saveBoard, getData: mocks.getData, getTasks: mocks.getTasks,
    createTask: mocks.createTask, saveBoardOnLeave: vi.fn(),
  },
  serverMessage: () => '',
}))
vi.mock('./engine', () => ({
  mountSchemes: (...a: any[]) => { mocks.mount(...a); return { destroy: mocks.destroy, setData: mocks.setData, setTasks: mocks.setTasks } },
}))
vi.mock('./schemes.css', () => ({}))

import SchemesPage, { CRM_PATHS } from './SchemesPage'

const data = { ym: '2026-12', total: { received: 1, spent: 0, waiting: 0 }, met: {}, funnels: {}, people: [], owners: {} }
const board = { v: 2, nodes: [{ id: 'total', type: 'total' }], links: [], groups: {} }
const tasks = [{ id: 't1', scheme: 'smm', key: 'tasks', title: 'Позвонить', assigneeId: 'u1', assigneeName: 'Навруз', dueDate: '2026-12-19', status: 'new', done: false }]

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/schemes']}>
      <SchemesPage />
    </MemoryRouter>
  </QueryClientProvider>,
)

describe('SchemesPage', () => {
  beforeEach(() => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true }
    mocks.getBoard.mockReset().mockResolvedValue({ board, updatedAt: '2026-12-18T10:00:00Z' })
    mocks.getData.mockReset().mockResolvedValue(data)
    mocks.getTasks.mockReset().mockResolvedValue(tasks)
    mocks.mount.mockReset(); mocks.destroy.mockReset(); mocks.setData.mockReset(); mocks.setTasks.mockReset()
  })

  it('не основатель — «Нет доступа», данные не грузятся', () => {
    mocks.user = { id: 'u2', name: 'Самад', role: 'pm_dev', isActive: true }
    renderPage()
    expect(screen.getByRole('heading', { name: 'Нет доступа' })).toBeInTheDocument()
    expect(screen.getByText('Схемы бизнеса доступны только основателю.')).toBeInTheDocument()
    expect(mocks.getBoard).not.toHaveBeenCalled()
    expect(mocks.mount).not.toHaveBeenCalled()
  })

  it('под «Войти как» — тоже «Нет доступа»', () => {
    mocks.user = { id: 'f1', name: 'Владелец', role: 'founder', isActive: true, impersonator: { id: 'a', name: 'Админ' } }
    renderPage()
    expect(screen.getByRole('heading', { name: 'Нет доступа' })).toBeInTheDocument()
    expect(screen.getByText(/Под чужой учёткой/)).toBeInTheDocument()
  })

  it('основатель — доска ставится с доской, цифрами месяца и задачами', async () => {
    renderPage()
    await waitFor(() => expect(mocks.mount).toHaveBeenCalled())
    const [root, opts] = mocks.mount.mock.calls[mocks.mount.mock.calls.length - 1]
    expect(root).toBeInstanceOf(HTMLElement)
    expect(opts.data).toEqual(data)
    expect(opts.board).toEqual(board)
    expect(typeof opts.saveBoard).toBe('function')
    expect(typeof opts.createTask).toBe('function')
    expect(opts.debug).toBe(false)
    expect(mocks.getData).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}$/))
    await waitFor(() => expect(screen.queryByText('Загружаю схемы…')).not.toBeInTheDocument())
  })

  it('доски на сервере ещё нет — board: null (доска по умолчанию)', async () => {
    mocks.getBoard.mockResolvedValue({ board: null, updatedAt: null })
    renderPage()
    await waitFor(() => expect(mocks.mount).toHaveBeenCalled())
    expect(mocks.mount.mock.calls[mocks.mount.mock.calls.length - 1][1].board).toBeNull()
  })

  it('не загрузилось — «Повторить»', async () => {
    mocks.getData.mockRejectedValue(new Error('network'))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(mocks.mount).not.toHaveBeenCalled()
  })

  it('кнопки «Открыть в …» ведут в разделы CRM', () => {
    expect(CRM_PATHS['Финансы → Доход']).toBe('/finance/income')
    expect(CRM_PATHS['Продажи']).toBe('/clients?view=board')
    expect(CRM_PATHS['Задачи']).toBe('/tasks')
    expect(CRM_PATHS['База Samad']).toBe('/clients/samad')   // 19.12.2026: «Договоры Samad» в схеме Samad
  })
})
