import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectFormModal } from './FinForms'

// SMM: первый неполный месяц и день, когда ждём деньги (решение владельца
// 18.12.2026). Almusi: договор 14 декабря, тариф 8 300 с., за 14–31 декабря —
// половина, с января — полностью; деньги ждём не в день договора.

const mocks = vi.hoisted(() => ({
  createProject: vi.fn(),
  updateProject: vi.fn(),
  projectHistory: vi.fn(),
  financeManagers: vi.fn(),
  linkClient: vi.fn(),
}))

vi.mock('@/services/api.service', () => ({
  financeApi: { createProject: mocks.createProject, updateProject: mocks.updateProject, projectHistory: mocks.projectHistory },
  smmPaymentsApi: { financeManagers: mocks.financeManagers, linkClient: mocks.linkClient },
  usersApi: { list: vi.fn() },
  projectsApi: {},
}))
vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'u1', role: 'founder' } }) }))

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>)
}

const almusi = (over: any = {}) => ({
  id: 'p-almusi', name: 'РЕСТОРАН АЛМОСИ', direction: 'smm', tariff: 8300, contractDate: '2026-12-14',
  status: 'active', retentionMonths: 6, cycleAnchor: null,
  firstDueDate: '2026-12-20', firstPeriodAmount: 4150, payDay: 1,
  ...over,
})

const firstCheckbox = () => screen.queryByRole('checkbox', { name: 'Первый месяц неполный' })

describe('форма проекта SMM: первый неполный месяц', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset())
    mocks.financeManagers.mockResolvedValue({ canAssign: true, canLink: true, clients: [], managers: [], projects: [] })
    mocks.createProject.mockResolvedValue({ id: 'fin-new' })
    mocks.updateProject.mockResolvedValue({})
    mocks.projectHistory.mockResolvedValue({ history: [] })
  })

  it('«Первый месяц неполный» → createProject получает сумму, дату первой оплаты и день оплаты', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" onClose={onClose} />)

    await user.type(screen.getAllByRole('textbox')[0], 'Ресторан Алмоси')
    await user.type(screen.getByLabelText('Тариф / сумма'), '8300')
    fireEvent.change(screen.getByLabelText('Дата контракта'), { target: { value: '2026-12-14' } })
    // «Ждём оплату» по умолчанию — дата договора.
    expect((screen.getByLabelText('Ждём оплату') as HTMLInputElement).value).toBe('2026-12-14')
    fireEvent.change(screen.getByLabelText('Ждём оплату'), { target: { value: '2026-12-20' } })
    await user.selectOptions(screen.getByLabelText('Дальше — каждый месяц'), '1')

    await user.click(firstCheckbox()!)
    const amount = screen.getByLabelText('За 14–31 декабря') as HTMLInputElement
    // По умолчанию — половина тарифа.
    expect(amount.value).toBe('4150')
    await user.click(screen.getByRole('button', { name: /по дням \(18 из 31\)/ }))
    expect(amount.value).toBe('4820')
    await user.click(screen.getByRole('button', { name: /половина/ }))
    expect(amount.value).toBe('4150')
    expect(screen.getByText(/С января — 8\s300\sс\. в месяц, 1-го числа/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Добавить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.createProject).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Ресторан Алмоси', direction: 'smm', tariff: 8300, contractDate: '2026-12-14',
      firstPeriodAmount: 4150, firstDueDate: '2026-12-20', payDay: 1,
    }))
  })

  it('без новых настроек новый проект их не шлёт — всё как раньше', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" onClose={onClose} />)
    await user.type(screen.getAllByRole('textbox')[0], 'Новый клиент')
    await user.type(screen.getByLabelText('Тариф / сумма'), '5000')
    fireEvent.change(screen.getByLabelText('Дата контракта'), { target: { value: '2026-12-14' } })
    await user.click(screen.getByRole('button', { name: 'Добавить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const sent = mocks.createProject.mock.calls[0][0]
    expect(sent).not.toHaveProperty('firstPeriodAmount')
    expect(sent).not.toHaveProperty('firstDueDate')
    expect(sent).not.toHaveProperty('payDay')
  })

  it('сумма первого месяца пустая — «Добавить» недоступна, есть подсказка', async () => {
    const user = userEvent.setup()
    wrap(<ProjectFormModal direction="smm" onClose={() => undefined} />)
    await user.type(screen.getAllByRole('textbox')[0], 'Клиент')
    fireEvent.change(screen.getByLabelText('Дата контракта'), { target: { value: '2026-12-14' } })
    // Тариф не указан — половины нет, сумму вводят сами.
    await user.click(firstCheckbox()!)
    expect((screen.getByLabelText('За 14–31 декабря') as HTMLInputElement).value).toBe('')
    expect(screen.getByText('Укажите сумму за 14–31 декабря')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Добавить' })).toBeDisabled()
  })

  it('договор 1-го числа — неполного месяца нет, чекбокса нет', () => {
    wrap(<ProjectFormModal direction="smm" project={almusi({ contractDate: '2026-12-01', firstPeriodAmount: null }) as any} onClose={() => undefined} />)
    expect(firstCheckbox()).toBeNull()
    expect(screen.getByLabelText('Дальше — каждый месяц')).toBeInTheDocument()
  })

  it('другие направления — без этих полей', () => {
    wrap(<ProjectFormModal direction="development" onClose={() => undefined} />)
    expect(screen.queryByLabelText('Ждём оплату')).toBeNull()
    expect(screen.queryByLabelText('Дальше — каждый месяц')).toBeNull()
    expect(firstCheckbox()).toBeNull()
  })
})

describe('правка проекта SMM: только изменённые поля', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset())
    mocks.updateProject.mockResolvedValue({})
    mocks.projectHistory.mockResolvedValue({ history: [] })
  })

  it('поля открываются с сохранёнными значениями; правка названия их не шлёт', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    // Сервер отдаёт numeric строкой — «4150.00» не считается изменением.
    wrap(<ProjectFormModal direction="smm" project={almusi({ firstPeriodAmount: '4150.00' }) as any} onClose={onClose} />)
    expect(firstCheckbox()).toBeChecked()
    expect((screen.getByLabelText('За 14–31 декабря') as HTMLInputElement).value).toBe('4150')
    expect((screen.getByLabelText('Ждём оплату') as HTMLInputElement).value).toBe('2026-12-20')
    expect((screen.getByLabelText('Дальше — каждый месяц') as HTMLSelectElement).value).toBe('1')

    const nameInput = screen.getAllByRole('textbox')[0]
    await user.clear(nameInput)
    await user.type(nameInput, 'РЕСТОРАН АЛМОСИ 2')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.updateProject).toHaveBeenCalledWith('p-almusi', { name: 'РЕСТОРАН АЛМОСИ 2' })
  })

  it('снять «Первый месяц неполный» и день оплаты — уходит null, чтобы очистить', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" project={almusi() as any} onClose={onClose} />)
    await user.click(firstCheckbox()!)
    await user.selectOptions(screen.getByLabelText('Дальше — каждый месяц'), '')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.updateProject).toHaveBeenCalledWith('p-almusi', { firstPeriodAmount: null, payDay: null })
  })

  it('«Ждём оплату» вернули на дату договора — дата первой оплаты очищается', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProjectFormModal direction="smm" project={almusi() as any} onClose={onClose} />)
    fireEvent.change(screen.getByLabelText('Ждём оплату'), { target: { value: '2026-12-14' } })
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.updateProject).toHaveBeenCalledWith('p-almusi', { firstDueDate: null })
  })

  it('клиент уже платил — «Ждём оплату» не показываем', () => {
    const { unmount } = wrap(<ProjectFormModal direction="smm" project={almusi({ cycleAnchor: '2026-12-16' }) as any} onClose={() => undefined} />)
    expect(screen.queryByLabelText('Ждём оплату')).toBeNull()
    expect(firstCheckbox()).toBeInTheDocument()
    unmount()
    wrap(<ProjectFormModal direction="smm" project={almusi() as any} paidLife={4150} onClose={() => undefined} />)
    expect(screen.queryByLabelText('Ждём оплату')).toBeNull()
  })
})
