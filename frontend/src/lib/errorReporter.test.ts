import { beforeEach, describe, expect, it, vi } from 'vitest'

// Журнал ошибок CRM (03.12.2026): что сайт отправляет на сервер.
const mocks = vi.hoisted(() => ({ post: vi.fn(), token: 'tok' as string | null }))

vi.mock('@/lib/api', () => ({
  default: { post: mocks.post },
  tokenStore: { getAccess: () => mocks.token },
}))

import { __resetErrorReporter, isReportNoise, recentClientErrors, reportError } from './errorReporter'

describe('errorReporter', () => {
  beforeEach(() => {
    __resetErrorReporter()
    mocks.post.mockReset()
    mocks.post.mockResolvedValue({})
    mocks.token = 'tok'
  })

  it('шлёт настоящую ошибку с адресом страницы', () => {
    window.history.pushState({}, '', '/finance/expense/salary?ym=2026-11')
    reportError(new TypeError("Cannot read properties of undefined (reading 'amount')"))
    expect(mocks.post).toHaveBeenCalledWith('/crm-errors', expect.objectContaining({
      message: "Cannot read properties of undefined (reading 'amount')",
      path: '/finance/expense/salary?ym=2026-11',
      kind: 'TypeError',
    }))
  })

  it('одну и ту же ошибку не шлёт повторно', () => {
    reportError(new Error('boom'))
    reportError(new Error('boom'))
    expect(mocks.post).toHaveBeenCalledTimes(1)
  })

  it('шум и «новую версию сайта» не шлёт', () => {
    expect(isReportNoise('Network Error')).toBe(true)
    reportError(new Error('Network Error'))
    reportError(new Error('Failed to fetch dynamically imported module: /assets/x.js'))
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it('отказ API (403, 404, обрыв) не шлёт — 5xx сервер пишет сам', () => {
    reportError(Object.assign(new Error('Request failed with status code 403'), { isAxiosError: true, response: { status: 403 } }))
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it('без входа не шлёт, но помнит для отзыва', () => {
    mocks.token = null
    reportError(new Error('boom before login'))
    expect(mocks.post).not.toHaveBeenCalled()
    expect(recentClientErrors()).toContain('boom before login')
  })
})
