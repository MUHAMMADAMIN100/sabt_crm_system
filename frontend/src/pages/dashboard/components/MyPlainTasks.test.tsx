import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import MyPlainTasks from './MyPlainTasks'

// «Мои задачи» в кабинете, где других блоков нет (таргетолог, сотрудник),
// 27.11.2026: без задач «Панель» была пустым экраном — теперь там подсказка.
// В кабинетах с календарём блок без задач по-прежнему не показывается.

const mocks = vi.hoisted(() => ({
  my: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  tasksApi: { my: mocks.my, update: mocks.update },
}))
// Шторка задачи здесь не открывается — её зависимости тесту не нужны.
vi.mock('@/components/tasks/TaskDrawer', () => ({ default: () => null }))

function renderBlock(props: { emptyHint?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Шторка задачи — шаг истории, поэтому нужен маршрутизатор, как в приложении.
  return render(
    <MemoryRouter><QueryClientProvider client={client}><MyPlainTasks {...props} /></QueryClientProvider></MemoryRouter>,
  )
}

describe('«Мои задачи» — кабинет без задач', () => {
  beforeEach(() => {
    Object.values(mocks).forEach(m => m.mockReset())
  })

  it('с подсказкой: задач нет — «Открытых задач нет»', async () => {
    mocks.my.mockResolvedValue([])
    renderBlock({ emptyHint: true })
    expect(await screen.findByText('Открытых задач нет')).toBeInTheDocument()
  })

  it('с подсказкой: список не загрузился — ошибка и «Повторить»', async () => {
    mocks.my.mockRejectedValue(new Error('Network Error'))
    renderBlock({ emptyHint: true })
    expect(await screen.findByText('Не удалось загрузить задачи')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(screen.queryByText('Открытых задач нет')).not.toBeInTheDocument()
  })

  it('с подсказкой: задача есть — список, без подсказки', async () => {
    mocks.my.mockResolvedValue([{ id: 't1', title: 'Настроить кампанию', status: 'new', deadline: null }])
    renderBlock({ emptyHint: true })
    expect(await screen.findByText('Настроить кампанию')).toBeInTheDocument()
    expect(screen.queryByText('Открытых задач нет')).not.toBeInTheDocument()
  })

  it('без подсказки (кабинеты с календарём): задач нет — блока нет', async () => {
    mocks.my.mockResolvedValue([])
    const { container } = renderBlock()
    await waitFor(() => expect(mocks.my).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByText('Открытых задач нет')).not.toBeInTheDocument()
  })
})
