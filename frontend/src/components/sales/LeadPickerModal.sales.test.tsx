import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LeadPickerModal from './LeadPickerModal'

// Решение владельца 25.12.2026: у менеджера с простым меню прошедший шаг —
// серое «Не определено», без красного «просрочено». Выбор клиента открывают
// «Записать итог» на «Сегодня» и «+» на телефоне (осмотр 27.12.2026).

const mocks = vi.hoisted(() => ({ page: vi.fn(), user: null as null | { role: string; secondaryRole: string | null } }))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/services/sales.api', () => ({ leadsApi: { page: mocks.page }, salesApi: {} }))

const lead = {
  id: 'L1', name: 'Green Light', status: 'new', onHold: false,
  repeatCallAt: '2026-08-14T12:00:00.000Z', nextContactAt: null, meetingResult: null, nextStepAt: null, nextStep: null,
}

function renderPicker() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LeadPickerModal open title="С каким клиентом?" onClose={() => {}} onPick={() => {}} />
    </QueryClientProvider>,
  )
}

describe('Выбор клиента: прошедший шаг', () => {
  beforeEach(() => {
    mocks.page.mockReset()
    mocks.page.mockResolvedValue({ items: [lead], total: 1 })
  })

  it('менеджер с простым меню — серое «Не определено», без «просрочено»', async () => {
    mocks.user = { role: 'sales_manager_smm', secondaryRole: null }
    renderPicker()
    const step = await screen.findByText('Не определено')
    expect(step.className).not.toMatch(/red/)
    expect(screen.queryByText(/просрочено/)).toBeNull()
  })

  it('основатель — прежняя подпись со сроком', async () => {
    mocks.user = { role: 'founder', secondaryRole: null }
    renderPicker()
    expect(await screen.findByText(/просрочено/)).toBeInTheDocument()
    expect(screen.queryByText('Не определено')).toBeNull()
  })
})
