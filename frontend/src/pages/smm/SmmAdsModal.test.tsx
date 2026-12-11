import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SmmAdsModal, { SmmAdsReportModal, dayShort } from './SmmAdsModal'

const api = vi.hoisted(() => ({
  ads: vi.fn(),
  createAd: vi.fn(async () => ({})),
  updateAd: vi.fn(async () => ({})),
  removeAd: vi.fn(async () => ({})),
  update: vi.fn(async () => ({})),
  adsReport: vi.fn(),
}))
vi.mock('@/services/api.service', () => ({ smmControlApi: api }))
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
// Календарь выбора даты здесь не проверяем — простое поле вместо него.
vi.mock('@/components/ui/DatePicker', () => ({
  DatePicker: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <input aria-label={placeholder} value={value} onChange={e => onChange(e.target.value)} />
  ),
}))

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SmmAdsModal projectId="p" name="Chrono" ym="2026-12" onClose={() => {}} />
    </QueryClientProvider>,
  )
}

const RUNNING = { id: 'a1', start: '2026-12-01', end: '2026-12-20', phase: 'running', companyPays: false }

describe('Реклама в «Контроле» (09.12.2026)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('дата без перевода в часовой пояс', () => {
    expect(dayShort('2026-12-01')).toBe('1 дек')
    expect(dayShort(null)).toBe('')
  })

  it('рекламы не было — сразу форма «Запустить рекламу»; без конца и суммы кнопка не нажимается', async () => {
    api.ads.mockResolvedValue({
      projectId: 'p', name: 'Chrono', today: '2026-12-09', canEdit: true, seeMoney: true,
      legacy: null, campaigns: [], totals: { count: 0, budget: null, spent: null },
    })
    renderModal()
    expect(await screen.findByText('Запустить рекламу')).toBeInTheDocument()
    expect(screen.getByText('Сумма запуска, с.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Запустить' })).toBeDisabled()
  })

  it('кто не ведёт проект — видит даты без сумм', async () => {
    api.ads.mockResolvedValue({
      projectId: 'p', name: 'Chrono', today: '2026-12-09', canEdit: false, seeMoney: false,
      legacy: null, campaigns: [RUNNING], totals: { count: 1 },
    })
    renderModal()
    expect(await screen.findByText('1 дек – 20 дек')).toBeInTheDocument()
    expect(screen.getByText('идёт')).toBeInTheDocument()
    expect(screen.queryByText(/запущено/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Изменить' })).not.toBeInTheDocument()
    expect(screen.getByText(/Суммы видят руководство СММ/)).toBeInTheDocument()
  })

  it('отчёт: «Потрачено» уходит числом вместе с итогом', async () => {
    api.ads.mockResolvedValue({
      projectId: 'p', name: 'Chrono', today: '2026-12-09', canEdit: true, seeMoney: true, legacy: null,
      campaigns: [{ ...RUNNING, budget: 1500, spent: null, result: null }],
      totals: { count: 1, budget: 1500, spent: null },
    })
    renderModal()
    fireEvent.change(await screen.findByPlaceholderText('По факту'), { target: { value: '1 420' } })
    fireEvent.change(screen.getByPlaceholderText(/45 сообщений/), { target: { value: '45 сообщений' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(api.updateAd).toHaveBeenCalledWith('p', 'a1', { spent: 1420, result: '45 сообщений' }))
  })

  it('старая отметка «идёт» без дат — просим указать их и даём снять отметку', async () => {
    api.ads.mockResolvedValue({
      projectId: 'p', name: 'Chrono', today: '2026-12-09', canEdit: true, seeMoney: true,
      legacy: { since: '2026-10-12' }, campaigns: [], totals: { count: 0, budget: null, spent: null },
    })
    renderModal()
    expect(await screen.findByText(/Отмечено «реклама идёт» с 12 окт, но без дат и суммы/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Реклама не идёт — снять отметку' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('p', { ym: '2026-12', ads: false }))
  })
})

describe('Отчёт по рекламе за месяц (11.12.2026)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  function renderReport(onOpenProject = vi.fn()) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <SmmAdsReportModal ym="2026-12" monthLabel="Декабрь 2026" onClose={() => {}} onOpenProject={onOpenProject} />
      </QueryClientProvider>,
    )
    return onOpenProject
  }
  const EMPTY_TOTALS = { count: 0, projects: 0, budget: null, spent: null, noReport: 0 }

  it('старые отметки «идёт» без дат — не «рекламы не было», а список с переходом к проекту', async () => {
    api.adsReport.mockResolvedValue({
      ym: '2026-12', today: '2026-12-11', scope: 'all', items: [],
      undated: [{ projectId: 'p', project: 'Chrono', since: '2026-12-09' }], totals: EMPTY_TOTALS,
    })
    const open = renderReport()
    expect(await screen.findByText(/Реклама идёт без дат и суммы — 1 проект/)).toBeInTheDocument()
    expect(screen.queryByText('В этом месяце рекламы не было.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Chrono/ }))
    expect(open).toHaveBeenCalledWith('p', 'Chrono')
  })

  it('ничего нет — «рекламы не было»', async () => {
    api.adsReport.mockResolvedValue({ ym: '2026-12', today: '2026-12-11', scope: 'all', items: [], undated: [], totals: EMPTY_TOTALS })
    renderReport()
    expect(await screen.findByText('В этом месяце рекламы не было.')).toBeInTheDocument()
  })
})
