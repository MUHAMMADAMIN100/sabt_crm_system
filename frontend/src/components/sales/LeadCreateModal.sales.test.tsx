import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Решение владельца 25.12.2026 (макет «Новый контакт»): у менеджера продаж
// короткая форма — обязательно только название, «Откуда» кнопками, первый
// шаг «Позвонить · сегодня» сразу, редкое свёрнуто в «Ещё поля», этапа,
// интереса и направления нет; дубль — спокойная плашка «Похоже, уже есть».
const mocks = vi.hoisted(() => ({ user: null as any, post: vi.fn(), toastOk: vi.fn() }))

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: mocks.toastOk, error: vi.fn(), dismiss: vi.fn() }),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: mocks.user }) }))
vi.mock('@/lib/api', () => ({
  default: { get: vi.fn(async () => ({ data: {} })), post: mocks.post, patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  tokenStore: { getAccess: () => null },
}))

import LeadCreateModal from './LeadCreateModal'
import { LeadBaseContext, type LeadBase } from './leadBase'
import { stepAtOf, stepShifted, defaultStepTime } from './SalesLeadCreateForm'

const SALES = { id: 'm2', name: 'Сабрина', role: 'sales_manager_smm', secondaryRole: null, extraPermissions: [], deniedPermissions: [] }

function renderModal(base: LeadBase = 'webrand', ui: ReactNode = <LeadCreateModal open onClose={() => {}} />) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/clients']}>
        <LeadBaseContext.Provider value={base}>{ui}</LeadBaseContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.user = SALES
  mocks.post.mockReset().mockImplementation(async (_url: string, body: any) => ({ data: { ...body, id: 'L9' } }))
  mocks.toastOk.mockReset()
})

describe('Новый лид — короткая форма менеджера', () => {
  it('источник — кнопками; «Другое» раскрывает остальные', async () => {
    renderModal()
    await screen.findByLabelText('Название *')
    expect(screen.queryByLabelText('Источник')).not.toBeInTheDocument()
    const group = within(screen.getByRole('radiogroup', { name: 'Откуда' }))
    for (const s of ['Instagram', 'Рекомендация', 'Холодный обзвон', 'Сайт']) {
      expect(group.getByRole('radio', { name: s })).toHaveAttribute('aria-checked', 'false')
    }
    fireEvent.click(group.getByRole('radio', { name: 'Instagram' }))
    expect(group.getByRole('radio', { name: 'Instagram' })).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(group.getByRole('radio', { name: /Другое/ }))
    const extra = within(screen.getByRole('radiogroup', { name: 'Уточнить источник' }))
    expect(extra.getByRole('radio', { name: 'Реклама' })).toBeInTheDocument()
    expect(extra.getByRole('radio', { name: 'Таргет Instagram' })).toBeInTheDocument()
    expect(group.getByRole('radio', { name: 'Instagram' })).toHaveAttribute('aria-checked', 'false')
  })

  it('первый шаг «Позвонить» стоит сразу, «Ещё поля» свёрнуты, этапа и направления нет', async () => {
    renderModal()
    await screen.findByLabelText('Название *')
    expect(screen.getByLabelText('Первый шаг')).toHaveValue('Позвонить')
    const when = within(screen.getByRole('radiogroup', { name: 'Когда' }))
    const checked = when.getAllByRole('radio').filter(r => r.getAttribute('aria-checked') === 'true')
    expect(checked).toHaveLength(1)
    expect(['Сегодня', 'Завтра']).toContain(checked[0].textContent)

    const more = screen.getByRole('button', { name: /Ещё поля/ })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText(/ЛПР/)).not.toBeInTheDocument()
    fireEvent.click(more)
    expect(screen.getByLabelText(/ЛПР/)).toBeInTheDocument()
    expect(screen.getByLabelText('Сумма сделки, с.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Этап')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Интерес')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Направление')).not.toBeInTheDocument()
  })

  it('«Создать» отправляет те же поля: этап «Новый», шаг со сроком в будущем, без направления', async () => {
    renderModal()
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'Кафе «Навруз 2»' } })
    fireEvent.change(screen.getByLabelText('Телефон'), { target: { value: '+992 90 123 45 67' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Сайт' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/clients')
    expect(body).toMatchObject({
      name: 'Кафе «Навруз 2»', status: 'new', contactPhone: '+992 90 123 45 67', leadSource: 'Сайт', nextStep: 'Позвонить',
    })
    expect(new Date(body.nextStepAt).getTime()).toBeGreaterThan(Date.now())
    expect(body).not.toHaveProperty('direction')
    expect(body).not.toHaveProperty('interest')
    // Срок не сдвигали — обычное «Лид создан».
    await waitFor(() => expect(mocks.toastOk).toHaveBeenCalledWith('Лид создан'))
  })

  it('выбранное время уже прошло — срок сдвинут, и сообщение говорит, на когда', async () => {
    renderModal()
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'Кафе «Полночь»' } })
    const today = within(screen.getByRole('radiogroup', { name: 'Когда' })).getByRole('radio', { name: 'Сегодня' })
    if (today.getAttribute('aria-checked') !== 'true') fireEvent.click(today)
    fireEvent.change(screen.getByLabelText('Время шага'), { target: { value: '00:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    expect(new Date(mocks.post.mock.calls[0][1].nextStepAt).getTime()).toBeGreaterThan(Date.now())
    await waitFor(() => expect(mocks.toastOk).toHaveBeenCalledWith(expect.stringMatching(/^Лид создан\. Первый шаг — (сегодня|завтра), \d\d:00$/)))
  })

  it('кнопки «Откуда» — как радиокнопки: одна остановка Tab, стрелки выбирают соседнюю', async () => {
    renderModal()
    await screen.findByLabelText('Название *')
    const group = screen.getByRole('radiogroup', { name: 'Откуда' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map(r => r.tabIndex)).toEqual([0, ...radios.slice(1).map(() => -1)])

    radios[0].focus()
    fireEvent.keyDown(group, { key: 'ArrowRight' })
    const rec = within(group).getByRole('radio', { name: 'Рекомендация' })
    expect(rec).toHaveFocus()
    expect(rec).toHaveAttribute('aria-checked', 'true')
    expect(rec.tabIndex).toBe(0)
    expect(within(group).getByRole('radio', { name: 'Instagram' }).tabIndex).toBe(-1)

    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    expect(within(group).getByRole('radio', { name: 'Instagram' })).toHaveAttribute('aria-checked', 'true')
  })

  it('Samad: WhatsApp среди основных кнопок, сфера «Застройка», POST /samad-clients', async () => {
    renderModal('samad')
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'ЖК «Навбахор»' } })
    expect(screen.getByLabelText('Сфера')).toHaveValue('Застройка')
    fireEvent.click(screen.getByRole('radio', { name: 'WhatsApp' }))
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/samad-clients')
    expect(body).toMatchObject({ name: 'ЖК «Навбахор»', sphere: 'Застройка', leadSource: 'WhatsApp' })
  })

  it('дубль — спокойная плашка «Похоже, уже есть» и «Всё равно создать»', async () => {
    mocks.post.mockReset()
      .mockRejectedValueOnce({
        response: { status: 409, data: { message: 'duplicate', duplicates: [{ id: 'D1', name: 'Кафе «Навруз»', status: 'waiting', ownerName: 'Фарход Н.' }] } },
      })
      .mockImplementation(async (_url: string, body: any) => ({ data: { ...body, id: 'L9' } }))
    renderModal()
    fireEvent.change(await screen.findByLabelText('Название *'), { target: { value: 'Кафе «Навруз»' } })
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }))

    expect(await screen.findByText('Похоже, уже есть')).toBeInTheDocument()
    expect(screen.getByText(/ведёт Фарход Н\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Открыть «Кафе «Навруз»»' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Всё равно создать' }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2))
    expect(mocks.post.mock.calls[1][1]).toMatchObject({ force: true })
  })
})

describe('Срок первого шага', () => {
  it('утром — 11:00, днём — ближайший час вперёд', () => {
    expect(defaultStepTime(new Date(2026, 11, 25, 9, 30))).toBe('11:00')
    expect(defaultStepTime(new Date(2026, 11, 25, 14, 20))).toBe('15:00')
  })

  it('прошедшее время «сегодня» сдвигается на ближайший час, поздно вечером — на завтра 11:00', () => {
    const day = new Date(2026, 11, 25, 14, 20)
    expect(new Date(stepAtOf('today', '11:00', day)).getHours()).toBe(15)
    const late = new Date(2026, 11, 25, 22, 40)
    const fixed = new Date(stepAtOf('today', '11:00', late))
    expect(fixed.getDate()).toBe(26)
    expect(fixed.getHours()).toBe(11)
    const tomorrow = new Date(stepAtOf('tomorrow', '11:00', day))
    expect(tomorrow.getDate()).toBe(26)
    expect(tomorrow.getHours()).toBe(11)
  })

  it('stepShifted: «сдвинут» только когда выбранное время прошло', () => {
    const day = new Date(2026, 11, 25, 14, 20)
    expect(stepShifted('today', '11:00', stepAtOf('today', '11:00', day), day)).toBe(true)
    expect(stepShifted('today', '16:00', stepAtOf('today', '16:00', day), day)).toBe(false)
    expect(stepShifted('tomorrow', '11:00', stepAtOf('tomorrow', '11:00', day), day)).toBe(false)
  })
})
