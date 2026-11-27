import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { describe, expect, it, vi } from 'vitest'
import { TaskPanel, TaskRow } from './SmmSpecialistDashboard'

// Кабинет производства (27.11.2026): исполнитель двигает свою карточку только
// от сегодня до дня выхода публикации — так же проверяет сервер. Когда день
// выхода уже прошёл, переносить некуда: кнопки «На сегодня» и «Перенести»
// предлагали действие, на которое сервер всегда отвечал отказом. И отменённую
// задачу исполнитель не возвращает — кнопка «Вернуть в работу» ничего не делала.

vi.mock('@/services/api.service', () => ({
  contentPlanApi: { itemHistory: vi.fn(async () => []) },
  projectsApi: {}, storiesApi: {},
}))

const day = (n: number) => format(addDays(new Date(), n), 'yyyy-MM-dd')
const TODAY = day(0)
/** Карточка монтажа, просроченная на два дня. */
const edit = (over: any = {}) => ({
  id: 'item:e1', itemId: 'e1', kind: 'shoot', prepStage: 'edit', title: 'Рилс про доставку',
  projectId: 'p', projectName: 'US2TJK', date: day(-2), status: 'planned', ...over,
})

function renderPanel(e: any, moveMax: string, extra: Record<string, any> = {}) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  })) as any
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TaskPanel e={e} pos={1} total={1} onPrev={vi.fn()} onNext={vi.fn()} onClose={vi.fn()}
          onToggle={vi.fn()} onMove={vi.fn()} onCancel={vi.fn()} canCancel={false} showFile={false}
          moveWindow={{ min: TODAY, max: moveMax }} {...extra} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('строка задачи исполнителя: окно переноса', () => {
  it('день выхода прошёл — «На сегодня» и «Перенести» не предлагаем', () => {
    render(<TaskRow e={edit()} late={2} canCancel={false} moveWindow={{ min: TODAY, max: day(-1) }}
      onToggle={vi.fn()} onInfo={vi.fn()} onMove={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /сегодня/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByTitle('Ещё'))
    expect(screen.queryByText('Перенести')).not.toBeInTheDocument()
    expect(screen.getByText('Подробнее')).toBeInTheDocument()
  })

  it('выход ещё впереди — просрочку можно перенести на сегодня', () => {
    const onMove = vi.fn()
    render(<TaskRow e={edit()} late={2} canCancel={false} moveWindow={{ min: TODAY, max: day(1) }}
      onToggle={vi.fn()} onInfo={vi.fn()} onMove={onMove} />)
    fireEvent.click(screen.getByRole('button', { name: /сегодня/ }))
    expect(onMove).toHaveBeenCalledTimes(1)
  })
})

describe('окно задачи исполнителя', () => {
  it('день выхода прошёл — переноса нет, есть подсказка; отметить готовой можно', () => {
    renderPanel(edit(), day(-1))
    expect(screen.queryByTitle('Перенести')).not.toBeInTheDocument()
    expect(screen.getByText(/День выхода уже прошёл/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Отметить готовым/ })).toBeEnabled()
  })

  it('выход ещё впереди — кнопка «Перенести» на месте, подсказки нет', () => {
    renderPanel(edit(), day(1))
    expect(screen.getByTitle('Перенести')).toBeInTheDocument()
    expect(screen.queryByText(/День выхода уже прошёл/)).not.toBeInTheDocument()
  })

  it('отменённую задачу исполнитель не возвращает; у пустого описания своя подсказка', () => {
    renderPanel(edit({ status: 'cancelled' }), day(3), { emptyDescHint: 'Описания пока нет — спросите у СММ-специалиста проекта.' })
    expect(screen.queryByRole('button', { name: /Вернуть в работу/ })).not.toBeInTheDocument()
    expect(screen.getByText('Задача отменена — делать её не нужно.')).toBeInTheDocument()
    expect(screen.getByText('Описания пока нет — спросите у СММ-специалиста проекта.')).toBeInTheDocument()
  })
})
