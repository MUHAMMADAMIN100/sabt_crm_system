import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import toast from 'react-hot-toast'
import { PrepayForm, PrepayToggle, canPrepay } from './SmmPrepay'

// Оплата SMM вперёд (решение владельца 17.12.2026, макет утверждён):
// Tojiron, тариф 5 500 с., платит за декабрь–февраль со скидкой 10%.

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }),
}))

const mocks = vi.hoisted(() => ({ prepaySmm: vi.fn() }))
vi.mock('@/services/api.service', () => ({ financeApi: { prepaySmm: mocks.prepaySmm } }))

const project = { id: 'S', name: 'Tojiron', tariff: 5500 }
const accounts = [{ id: 'acc-1', name: 'Душанбе Сити' }, { id: 'acc-2', name: 'Наличные' }]

function renderForm() {
  const onClose = vi.fn()
  const onSaved = vi.fn()
  render(<PrepayForm project={project} startYm="2026-12" accounts={accounts} onClose={onClose} onSaved={onSaved} />)
  return { onClose, onSaved }
}

const amountInput = () => screen.getByLabelText('Получено, сомони') as HTMLInputElement

describe('окно «За несколько месяцев»', () => {
  beforeEach(() => {
    mocks.prepaySmm.mockReset()
    vi.mocked(toast.success).mockReset()
  })

  it('по умолчанию 3 месяца без скидки — полная цена 16 500', () => {
    renderForm()
    expect(screen.getByRole('button', { name: '3' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'без скидки' })).toHaveAttribute('aria-pressed', 'true')
    expect(amountInput().value).toBe('16500')
    expect(screen.getByText('декабрь 2026 — февраль 2027')).toBeInTheDocument()
    expect(screen.queryByText('Скидка', { selector: 'span' })).not.toBeInTheDocument()
  })

  it('«10%» ставит 14 850 и показывает скидку; смена месяцев сохраняет процент', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: '10%' }))
    expect(amountInput().value).toBe('14850')
    expect(screen.getByRole('button', { name: '10%' })).toHaveAttribute('aria-pressed', 'true')
    const sum = document.querySelector('.fin-prepay-sum') as HTMLElement
    expect(sum).toHaveTextContent(/Скидка\s*−\s1\s650\sс\.\s\(10%\)/)
    expect(sum).toHaveTextContent(/Выходит в месяц\s*4\s950\sс\./)

    await user.click(screen.getByRole('button', { name: '6' }))
    expect(amountInput().value).toBe('29700')
    expect(screen.getByText('декабрь 2026 — май 2027')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '3' }))
    expect(amountInput().value).toBe('14850')
  })

  it('«Подтвердить» — одна оплата на сервер, тост с периодом и суммой', async () => {
    const user = userEvent.setup()
    mocks.prepaySmm.mockResolvedValue({ ok: true, fromYm: '2026-12', toYm: '2027-02' })
    const { onClose, onSaved } = renderForm()
    await user.click(screen.getByRole('button', { name: '10%' }))
    await user.selectOptions(screen.getByLabelText('На счёт'), 'acc-2')
    await user.click(screen.getByRole('button', { name: 'Подтвердить' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.prepaySmm).toHaveBeenCalledTimes(1)
    expect(mocks.prepaySmm).toHaveBeenCalledWith({
      projectId: 'S', startYm: '2026-12', months: 3, amount: 14850, accountId: 'acc-2',
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })
    expect(onSaved).toHaveBeenCalled()
    expect(vi.mocked(toast.success).mock.calls[0][0]).toMatch(/^Оплачено вперёд: дек\. 2026 – фев\. 2027 · 14\s850\sс\. — Tojiron$/)
  })

  it('сумма больше полной цены или непонятная — подсказка, кнопка выключена', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.clear(amountInput())
    await user.type(amountInput(), '17000')
    expect(screen.getByRole('status')).toHaveTextContent(/Больше полной цены 16\s500\sс\./)
    expect(screen.getByRole('button', { name: 'Подтвердить' })).toBeDisabled()

    await user.clear(amountInput())
    await user.type(amountInput(), 'abc')
    expect(screen.getByRole('status')).toHaveTextContent('Не понял сумму')
    expect(screen.getByRole('button', { name: 'Подтвердить' })).toBeDisabled()
    expect(mocks.prepaySmm).not.toHaveBeenCalled()
  })

  it('своя сумма «15 000» — скидка в процентах, ни одна кнопка не горит', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.clear(amountInput())
    await user.type(amountInput(), '15 000')
    for (const name of ['без скидки', '5%', '10%', '15%']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')
    }
    const sum = document.querySelector('.fin-prepay-sum') as HTMLElement
    expect(sum).toHaveTextContent(/−\s1\s500\sс\.\s\(9,1%\)/)
  })
})

describe('переключатель и доступность оплаты вперёд', () => {
  it('«За декабрь | За несколько месяцев»', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<PrepayToggle monthName="декабрь" on={false} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'За декабрь' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'За несколько месяцев' }))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('вперёд можно, только если за цикл ещё ничего не получено и есть тариф', () => {
    expect(canPrepay({ project: { tariff: 5500 }, receivedParts: [] })).toBe(true)
    expect(canPrepay({ project: { tariff: 5500 }, receivedParts: [{ plannedId: 'p1', amount: 2000 }] })).toBe(false)
    expect(canPrepay({ project: { tariff: 0 }, receivedParts: [] })).toBe(false)
    expect(canPrepay({ project: { tariff: 5500 }, part1: { status: 'received' } })).toBe(false)
    // Первый неполный месяц (18.12.2026) — вперёд только со следующего месяца.
    const almusi = { tariff: 8300, contractDate: '2026-12-14', firstPeriodAmount: 4150 }
    expect(canPrepay({ project: almusi, cycleYm: '2026-12', receivedParts: [] })).toBe(false)
    expect(canPrepay({ project: almusi, cycleYm: '2027-01', receivedParts: [] })).toBe(true)
  })
})
