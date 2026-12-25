import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Решение владельца 25.12.2026: «Записать итог» — одно окно на звонок,
// встречу, письмо и КП; шаг подставлен сам, KPI — теми же запросами.
const mocks = vi.hoisted(() => ({
  status: 'new' as string,
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'm2', role: 'sales_manager_smm' } }) }))
vi.mock('@/lib/api', () => ({
  default: { get: mocks.get, post: mocks.post, patch: mocks.patch, put: vi.fn(), delete: vi.fn() },
  tokenStore: { getAccess: () => null },
}))

import ResultSheet from './ResultSheet'

const LEAD = { id: 'L1', name: 'Кафе «Навруз»', status: 'new' as const }

function renderSheet(props: Partial<Parameters<typeof ResultSheet>[0]> = {}) {
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ResultSheet lead={LEAD} onClose={onClose} {...props} />
    </QueryClientProvider>,
  )
  return { onClose }
}

const radio = (name: string, group?: string) =>
  group ? within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }) : screen.getByRole('radio', { name })

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toDateString() }

beforeEach(() => {
  mocks.status = 'new'
  mocks.get.mockReset().mockImplementation(async () => ({ data: { ...LEAD, status: mocks.status } }))
  mocks.post.mockReset().mockImplementation(async () => ({ data: { ...LEAD, status: mocks.status } }))
  mocks.patch.mockReset().mockImplementation(async (_url: string, body: any) => ({ data: { ...LEAD, status: mocks.status, ...body } }))
})

describe('ResultSheet — «Записать итог»', () => {
  it('звонок «Не взял» → перезвонить завтра в 11:00, POST /calls', async () => {
    const { onClose } = renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Не взял'))
    expect(radio('Перезвонить', 'Что дальше')).toHaveAttribute('aria-checked', 'true')
    expect(radio('Завтра', 'Когда')).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/sales/leads/L1/calls')
    expect(body.result).toBe('no_answer')
    expect(body.outcome).toBeUndefined()
    expect(body.next.kind).toBe('callback')
    const at = new Date(body.next.at)
    expect(at.toDateString()).toBe(tomorrow())
    expect(at.getHours()).toBe(11)
    expect(mocks.patch).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('«Да, поговорили» → «Договорились о встрече»: шаг — встреча, итог «интересно»', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Да, поговорили'))
    fireEvent.click(radio('Договорились о встрече'))
    expect(radio('Встреча', 'Что дальше')).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/sales/leads/L1/calls')
    expect(body).toMatchObject({ result: 'reached', outcome: 'interested' })
    expect(body.next.kind).toBe('meeting')
  })

  it('«КП отправлено» → письмо и этап «КП», если этап ниже', async () => {
    mocks.status = 'waiting'
    renderSheet({ lead: { ...LEAD, status: 'waiting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'КП отправлено' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    expect(mocks.post).toHaveBeenCalledWith('/sales/leads/L1/emails', { comment: 'КП отправлено' })
    const [url, body] = mocks.patch.mock.calls[0]
    expect(url).toBe('/clients/L1')
    expect(body).toMatchObject({ status: 'proposal', nextStep: 'Узнать решение' })
    expect(body.nextStepAt).toBeTruthy()
  })

  it('«КП отправлено» у лида на «Договоре» — этап назад не уходит', async () => {
    mocks.status = 'contract'
    renderSheet({ lead: { ...LEAD, status: 'contract' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'КП отправлено' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    const body = mocks.patch.mock.calls[0][1]
    expect(body).not.toHaveProperty('status')
    expect(body.nextStep).toBe('Узнать решение')
  })

  it('«Отказ» — без причины сохранить нельзя; с причиной лид уходит в «Проиграно»', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Да, поговорили'))
    fireEvent.click(radio('Отказ'))
    const save = screen.getByRole('button', { name: 'Сохранить' })
    expect(save).toBeDisabled()
    expect(screen.queryByRole('radiogroup', { name: 'Что дальше' })).not.toBeInTheDocument()

    fireEvent.click(radio('Дорого', 'Почему?'))
    expect(save).toBeEnabled()
    fireEvent.click(save)

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    const [, callBody] = mocks.post.mock.calls[0]
    expect(callBody).toMatchObject({ result: 'reached', outcome: 'refused' })
    expect(callBody.next).toBeUndefined()
    expect(mocks.patch).toHaveBeenCalledWith('/clients/L1', { status: 'lost', lostReason: 'price', rejectionReason: null })
  })

  it('«Другое» в причине отказа требует текст', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Да, поговорили'))
    fireEvent.click(radio('Отказ'))
    fireEvent.click(radio('Другое', 'Почему?'))
    const save = screen.getByRole('button', { name: 'Сохранить' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Опишите причину'), { target: { value: 'Закрываются' } })
    expect(save).toBeEnabled()
  })

  it('встреча «Да» без назначенной встречи — сначала время встречи, потом итог', async () => {
    renderSheet({ lead: { ...LEAD, status: 'waiting', nextContactAt: null } })
    await screen.findByRole('radiogroup', { name: 'Что было?' })
    fireEvent.click(radio('Встреча', 'Что было?'))
    fireEvent.click(radio('Да', 'Встреча состоялась?'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    expect(mocks.patch.mock.calls[0][0]).toBe('/clients/L1')
    expect(mocks.patch.mock.calls[0][1]).toHaveProperty('nextContactAt')
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/sales/leads/L1/meeting')
    expect(body.held).toBe(true)
  })

  it('база Samad — запросы на свои адреса', async () => {
    renderSheet({ base: 'samad' })
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Занято'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    expect(mocks.post.mock.calls[0][0]).toBe('/samad-clients/leads/L1/calls')
    expect(mocks.post.mock.calls[0][1]).toMatchObject({ result: 'busy' })
  })

  it('начальный вид «Звонок» — плитка уже выбрана', async () => {
    renderSheet({ initialKind: 'call' })
    expect(await screen.findByRole('radio', { name: 'Звонок' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radiogroup', { name: 'Дозвонились?' })).toBeInTheDocument()
  })
})
