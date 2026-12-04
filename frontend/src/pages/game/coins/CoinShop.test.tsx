import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Монеты (05.12.2026): магазин зданий — покупка мгновенная, при нехватке монет «Купить» выключена.
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))

vi.mock('@/lib/api', () => ({ default: { get: mocks.get, post: mocks.post, put: vi.fn() } }))

import CoinShop from './CoinShop'

const shop = (over: Record<string, any> = {}) => ({
  buildings: [
    { id: 'b1', name: 'Башня', styleKey: 'tower', price: 100, kind: 'building' },
    { id: 'b2', name: 'Банк', styleKey: 'bank', price: 500, kind: 'building' },
    { id: 'b3', name: 'Офис', styleKey: 'office', price: 50, kind: 'building' },
    { id: 'd1', name: 'Фонтан', styleKey: 'fountain', price: 30, kind: 'decor' },
  ],
  owned: ['b3'],
  balance: 120,
  ...over,
})

function renderShop(props: Record<string, any> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}><CoinShop {...props} /></QueryClientProvider>)
}

describe('CoinShop', () => {
  beforeEach(() => {
    mocks.get.mockReset(); mocks.post.mockReset()
    mocks.get.mockResolvedValue({ data: shop() })
  })

  it('купленное — «Есть», при нехватке монет «Купить» выключена', async () => {
    renderShop()
    expect(await screen.findByRole('button', { name: /Купить «Башня»/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Купить «Банк»/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Купить «Фонтан»/ })).toBeEnabled()
    expect(screen.getByLabelText('«Офис» уже есть')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Купить «Офис»/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Баланс: 120 монет/)).toBeInTheDocument()
  })

  it('«Купить» вызывает API и сразу показывает «Есть»', async () => {
    const onBought = vi.fn()
    mocks.post.mockResolvedValue({ data: shop({ owned: ['b3', 'b1'], balance: 20 }) })
    renderShop({ onBought })
    const btn = await screen.findByRole('button', { name: /Купить «Башня»/ })
    mocks.get.mockResolvedValue({ data: shop({ owned: ['b3', 'b1'], balance: 20 }) })
    await userEvent.click(btn)
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/game/shop/buy', { itemId: 'b1' }))
    expect(await screen.findByLabelText('«Башня» уже есть')).toBeInTheDocument()
    await waitFor(() => expect(onBought).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' })))
    // после покупки осталось 20 — фонтан за 30 уже не по карману
    await waitFor(() => expect(screen.getByRole('button', { name: /Купить «Фонтан»/ })).toBeDisabled())
  })

  it('ошибка покупки — откат: снова «Купить»', async () => {
    mocks.post.mockRejectedValue({ response: { data: { message: 'Мало монет' } } })
    renderShop()
    await userEvent.click(await screen.findByRole('button', { name: /Купить «Башня»/ }))
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: /Купить «Башня»/ })).toBeEnabled())
  })

  it('в листе игры: без своего баланса, без денег и без обмена', async () => {
    const { container } = renderShop({ showBalance: false, compact: true })
    expect(await screen.findByRole('button', { name: /Купить «Башня»/ })).toBeEnabled()
    expect(screen.queryByLabelText(/Баланс:/)).toBeNull()
    expect(container.textContent).not.toMatch(/сомони|с\.|курс|обмен/i)
    expect(mocks.get).toHaveBeenCalledWith('/game/shop')
    expect(mocks.get).not.toHaveBeenCalledWith(expect.stringMatching(/exchange|rate/))
  })
})
