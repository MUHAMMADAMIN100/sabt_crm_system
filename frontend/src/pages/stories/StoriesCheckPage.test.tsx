import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StoriesCheckPage from './StoriesCheckPage'

// «Проверка сторис» (27.11.2026): ошибка загрузки сводки не должна выглядеть
// как «сторис не требовались» — по этой странице проверяющий делает выводы.

const mocks = vi.hoisted(() => ({
  checkDay: vi.fn(),
  check: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  storiesApi: { checkDay: mocks.checkDay, check: mocks.check },
}))

const emptyDay = (date: string) => ({
  date, today: date, future: false, projects: [], people: [],
  totals: { projects: 0, done: 0, partial: 0, none: 0 },
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><StoriesCheckPage /></QueryClientProvider>)
}

describe('«Проверка сторис» — сводка не загрузилась', () => {
  beforeEach(() => {
    Object.values(mocks).forEach(m => m.mockReset())
  })

  it('показывает ошибку, а не «сторис не требовались»', async () => {
    mocks.checkDay.mockRejectedValue(new Error('Network Error'))
    renderPage()
    expect(await screen.findByText(/Не удалось загрузить сводку/)).toBeInTheDocument()
    expect(screen.queryByText(/не требовались/)).not.toBeInTheDocument()
  })

  it('«Повторить» запрашивает сводку ещё раз', async () => {
    mocks.checkDay.mockImplementation((date: string) => Promise.resolve(emptyDay(date)))
    mocks.checkDay.mockRejectedValueOnce(new Error('Network Error'))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText(/не требовались/)).toBeInTheDocument()
    expect(mocks.checkDay).toHaveBeenCalledTimes(2)
  })

  it('день без нормы по-прежнему честно пустой', async () => {
    mocks.checkDay.mockImplementation((date: string) => Promise.resolve(emptyDay(date)))
    renderPage()
    expect(await screen.findByText(/не требовались/)).toBeInTheDocument()
    expect(screen.queryByText(/Не удалось загрузить сводку/)).not.toBeInTheDocument()
  })
})
