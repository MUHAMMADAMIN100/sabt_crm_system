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
  toastOk: vi.fn(),
  toastErr: vi.fn(),
}))

vi.mock('@/store/auth.store', () => ({ useAuthStore: (sel: any) => sel({ user: { id: 'm2', role: 'sales_manager_smm' } }) }))
vi.mock('@/lib/api', () => ({
  default: { get: mocks.get, post: mocks.post, patch: mocks.patch, put: vi.fn(), delete: vi.fn() },
  tokenStore: { getAccess: () => null },
}))

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: mocks.toastOk, error: mocks.toastErr, dismiss: vi.fn(), loading: vi.fn() }),
}))
// «Передать в работу» — своё окно со своими запросами; здесь важно лишь,
// что оно открылось и что по его закрытию окно итога сообщает «готово».
vi.mock('./HandoffModal', async () => {
  const { createElement } = await import('react')
  return {
    default: ({ lead, onClose }: { lead: { id: string } | null; onClose: () => void }) =>
      lead
        ? createElement('div', { role: 'dialog', 'aria-label': 'Передать в работу' },
          createElement('button', { type: 'button', onClick: onClose }, 'Закрыть передачу'))
        : null,
  }
})

import ResultSheet from './ResultSheet'

const LEAD = { id: 'L1', name: 'Кафе «Навруз»', status: 'new' as const }

function renderSheet(props: Partial<Parameters<typeof ResultSheet>[0]> = {}) {
  const onClose = vi.fn()
  const onDone = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ResultSheet lead={LEAD} onClose={onClose} onDone={onDone} {...props} />
    </QueryClientProvider>,
  )
  return { onClose, onDone }
}

const radio = (name: string, group?: string) =>
  group ? within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }) : screen.getByRole('radio', { name })

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toDateString() }

/** Ответ сервера с ошибкой — как у axios. */
const httpError = (status: number, message?: string) =>
  Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data: message ? { message } : {} } })
const netError = () => Object.assign(new Error('Network Error'), { isAxiosError: true })

/** Свежий лид с сервера (GET перед сохранением) — с нужными полями. */
const freshLead = (extra: Record<string, unknown>) =>
  mocks.get.mockImplementation(async () => ({ data: { ...LEAD, status: mocks.status, ...extra } }))
const todayAt = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString() }
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString() }

beforeEach(() => {
  mocks.status = 'new'
  mocks.toastOk.mockReset()
  mocks.toastErr.mockReset()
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

  // ── Передача в работу, встреча «на сегодня» и перенос (25.12.2026) ──

  it('WeBrand: «Готовы работать» — POST /meeting без PATCH этапа, дальше окно «Передать в работу»', async () => {
    freshLead({ nextContactAt: todayAt(9) })
    const { onClose, onDone } = renderSheet({ lead: { ...LEAD, status: 'meeting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Да', 'Встреча состоялась?'))
    fireEvent.click(radio('Готовы работать'))
    fireEvent.click(screen.getByRole('button', { name: 'Дальше: передать в работу' }))

    expect(await screen.findByRole('dialog', { name: 'Передать в работу' })).toBeInTheDocument()
    expect(mocks.post).toHaveBeenCalledTimes(1)
    expect(mocks.post.mock.calls[0][0]).toBe('/sales/leads/L1/meeting')
    expect(mocks.post.mock.calls[0][1]).toMatchObject({ held: true })
    expect(mocks.post.mock.calls[0][1].next).toBeUndefined()
    expect(mocks.patch).not.toHaveBeenCalled()
    // Пока окно передачи открыто, родителю не говорим «готово» — иначе он
    // закрыл бы всё вместе с окном передачи.
    expect(onDone).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть передачу' }))
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Samad: «Готовы работать» — передачи нет, сразу этап «Выиграно»', async () => {
    freshLead({ nextContactAt: todayAt(9) })
    const { onClose } = renderSheet({ base: 'samad', lead: { ...LEAD, status: 'meeting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Да', 'Встреча состоялась?'))
    fireEvent.click(radio('Готовы работать'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    expect(mocks.post.mock.calls[0][0]).toBe('/samad-clients/leads/L1/meeting')
    expect(mocks.patch).toHaveBeenCalledTimes(1)
    expect(mocks.patch).toHaveBeenCalledWith('/samad-clients/L1', { status: 'won' })
    expect(screen.queryByRole('dialog', { name: 'Передать в работу' })).not.toBeInTheDocument()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('встреча уже сегодня (по свежему лиду): «Да» — только POST /meeting, время не трогаем', async () => {
    // В карточке времени встречи нет (календарь его не передаёт) — сервер знает.
    freshLead({ nextContactAt: todayAt(9) })
    renderSheet({ lead: { ...LEAD, status: 'waiting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Да', 'Встреча состоялась?'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    expect(mocks.get).toHaveBeenCalledWith('/clients/L1')
    expect(mocks.post.mock.calls[0][0]).toBe('/sales/leads/L1/meeting')
    expect(mocks.post.mock.calls[0][1].held).toBe(true)
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('встреча сегодня, «Нет, перенесли» — POST /meeting {held:false} с новой встречей', async () => {
    freshLead({ nextContactAt: todayAt(9) })
    renderSheet({ lead: { ...LEAD, status: 'meeting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Нет, перенесли'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.post).toHaveBeenCalled())
    const [url, body] = mocks.post.mock.calls[0]
    expect(url).toBe('/sales/leads/L1/meeting')
    expect(body.held).toBe(false)
    expect(body.next.kind).toBe('meeting')
    expect(mocks.patch).not.toHaveBeenCalled()
  })

  it('встреча не назначена, «Нет, перенесли» — только PATCH новой встречи, без POST /meeting', async () => {
    renderSheet({ lead: { ...LEAD, status: 'waiting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Нет, перенесли'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    expect(mocks.post).not.toHaveBeenCalled()
    const [url, body] = mocks.patch.mock.calls[0]
    expect(url).toBe('/clients/L1')
    expect(Object.keys(body)).toEqual(['nextContactAt'])
    expect(new Date(body.nextContactAt).toDateString()).toBe(tomorrow())
  })

  it('«Нет, перенесли» без нового времени и без комментария — сохранить нельзя', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Нет, перенесли'))
    fireEvent.click(screen.getByRole('button', { name: 'Без следующего шага' }))
    const save = screen.getByRole('button', { name: 'Сохранить' })
    expect(save).toBeDisabled()
    expect(screen.getByText(/Укажите новое время встречи/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Комментарий/), { target: { value: 'Клиент заболел' } })
    expect(save).toBeEnabled()
    expect(screen.queryByText(/Укажите новое время встречи/)).not.toBeInTheDocument()
  })

  // ── Сбои при сохранении (25.12.2026) ──────────────────────────────

  it('звонок записан, а этап — нет: тост об этом, повтор не пишет звонок второй раз', async () => {
    const { onClose } = renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Да, поговорили'))
    fireEvent.click(radio('Отказ'))
    fireEvent.click(radio('Дорого', 'Почему?'))
    mocks.patch.mockRejectedValueOnce(httpError(400, 'Этап сейчас сменить нельзя.'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.toastErr).toHaveBeenCalled())
    expect(mocks.toastErr.mock.calls[0][0]).toBe('Звонок записан, но этап или шаг не сохранился: Этап сейчас сменить нельзя. Нажмите «Сохранить» ещё раз')
    expect(mocks.post).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    // Что было — уже записано: менять нельзя, причину — можно.
    expect(radio('Звонок')).toBeDisabled()
    expect(radio('Отказ')).toBeDisabled()
    expect(radio('Дорого', 'Почему?')).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.post).toHaveBeenCalledTimes(1)
    expect(mocks.get).toHaveBeenCalledTimes(1)
    expect(mocks.patch).toHaveBeenCalledTimes(2)
    expect(mocks.patch.mock.calls[1]).toEqual(['/clients/L1', { status: 'lost', lostReason: 'price', rejectionReason: null }])
  })

  it('нет связи — говорим об этом прямо, окно не закрываем', async () => {
    const { onClose } = renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Не взял'))
    mocks.post.mockRejectedValueOnce(netError())
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.toastErr).toHaveBeenCalled())
    expect(mocks.toastErr.mock.calls[0][0]).toMatch(/^Нет связи с сервером\. Часть могла сохраниться/)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeEnabled()
  })

  it('502 от сервера (перезапуск) — тоже «нет связи»', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Письмо' }))
    mocks.post.mockRejectedValueOnce(httpError(502))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(mocks.toastErr).toHaveBeenCalled())
    expect(mocks.toastErr.mock.calls[0][0]).toMatch(/^Нет связи с сервером/)
  })

  it('встреча «Да»: сервер отказал в итоге — прежнее время встречи возвращаем', async () => {
    const prev = new Date(Date.now() + 5 * 86400_000).toISOString()
    freshLead({ nextContactAt: prev })
    // В карточке времени нет (календарь его не передаёт) — берём со свежего лида.
    renderSheet({ lead: { ...LEAD, status: 'waiting' } })
    fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
    fireEvent.click(radio('Да', 'Встреча состоялась?'))
    mocks.post.mockRejectedValueOnce(httpError(400, 'Итог уже записан'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.toastErr).toHaveBeenCalledWith('Итог уже записан'))
    expect(mocks.patch).toHaveBeenCalledTimes(2)
    expect(mocks.patch.mock.calls[0][1]).toHaveProperty('nextContactAt')
    expect(mocks.patch.mock.calls[1]).toEqual(['/clients/L1', { nextContactAt: prev }])
    // Ничего не записано — «Что было?» можно поменять.
    expect(radio('Встреча', 'Что было?')).toBeEnabled()
  })

  it('пока идёт сохранение — «Отмена» недоступна, Escape окно не закрывает', async () => {
    let finish: (v: unknown) => void = () => undefined
    mocks.post.mockImplementationOnce(() => new Promise(res => { finish = res }))
    const { onClose } = renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Не взял'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    expect(await screen.findByRole('button', { name: 'Сохранение…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Отмена' })).toBeDisabled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()

    finish({ data: { ...LEAD } })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('просроченный шаг у лида снимается, когда записан новый перезвон', async () => {
    freshLead({ nextStep: 'Отправить КП', nextStepAt: yesterday() })
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Не взял'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    expect(mocks.post.mock.calls[0][1].next.kind).toBe('callback')
    expect(mocks.patch).toHaveBeenCalledWith('/clients/L1', { nextStep: null, nextStepAt: null })
  })

  it('письмо: просроченный шаг снимается тем же PATCH, что ставит перезвон', async () => {
    freshLead({ nextStep: 'Отправить КП', nextStepAt: yesterday() })
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Письмо' }))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => expect(mocks.patch).toHaveBeenCalled())
    expect(mocks.patch).toHaveBeenCalledTimes(1)
    const body = mocks.patch.mock.calls[0][1]
    expect(body).toMatchObject({ nextStep: null, nextStepAt: null })
    expect(body.repeatCallAt).toBeTruthy()
  })

  it('шаг, время которого прошло, пока окно было открыто, не теряется молча', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 25, 10, 59, 30))
      renderSheet()
      fireEvent.click(await screen.findByRole('radio', { name: 'Встреча' }))
      fireEvent.click(radio('Нет, перенесли'))
      fireEvent.click(radio('Сегодня', 'Когда'))
      const save = screen.getByRole('button', { name: 'Сохранить' })
      expect(save).toBeEnabled()

      vi.setSystemTime(new Date(2026, 11, 25, 11, 5))
      fireEvent.click(save)
      await waitFor(() => expect(mocks.toastErr).toHaveBeenCalledWith('Это время уже прошло — выберите позже'))
      expect(mocks.get).not.toHaveBeenCalled()
      expect(mocks.post).not.toHaveBeenCalled()
      expect(mocks.patch).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('тост успеха — по шагу, который ушёл на сервер', async () => {
    renderSheet()
    fireEvent.click(await screen.findByRole('radio', { name: 'Звонок' }))
    fireEvent.click(radio('Не взял'))
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(mocks.toastOk).toHaveBeenCalled())
    expect(mocks.toastOk.mock.calls[0][0]).toMatch(/^Сохранено\. Дальше: перезвонить завтра, 11:00$/)
  })

  // ── Клавиатура (25.12.2026, доступность) ──────────────────────────

  it('радио-группа: Tab только на выбранный вариант, стрелки и Home/End выбирают', async () => {
    renderSheet()
    const call = await screen.findByRole('radio', { name: 'Звонок' })
    const meeting = radio('Встреча', 'Что было?')
    // Ничего не выбрано — в группу попадаем на первый вариант.
    expect(call).toHaveAttribute('tabindex', '0')
    expect(meeting).toHaveAttribute('tabindex', '-1')

    call.focus()
    fireEvent.keyDown(call, { key: 'ArrowRight' })
    expect(radio('Встреча', 'Что было?')).toHaveAttribute('aria-checked', 'true')
    expect(radio('Встреча', 'Что было?')).toHaveFocus()
    expect(radio('Встреча', 'Что было?')).toHaveAttribute('tabindex', '0')
    expect(radio('Звонок')).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(radio('Встреча', 'Что было?'), { key: 'End' })
    expect(radio('КП отправлено')).toHaveAttribute('aria-checked', 'true')
    expect(radio('КП отправлено')).toHaveFocus()

    fireEvent.keyDown(radio('КП отправлено'), { key: 'ArrowRight' })
    expect(radio('Звонок')).toHaveAttribute('aria-checked', 'true')

    fireEvent.keyDown(radio('Звонок'), { key: 'ArrowLeft' })
    expect(radio('КП отправлено')).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(radio('КП отправлено'), { key: 'Home' })
    expect(radio('Звонок')).toHaveAttribute('aria-checked', 'true')

    // То же в чипах ответа.
    fireEvent.keyDown(radio('Звонок'), { key: 'ArrowDown' })
    fireEvent.keyDown(radio('Встреча', 'Что было?'), { key: 'ArrowUp' })
    const yes = radio('Да, поговорили')
    expect(yes).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(yes, { key: 'ArrowRight' })
    expect(radio('Не взял')).toHaveAttribute('aria-checked', 'true')
  })
})
