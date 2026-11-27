import { describe, it, expect } from 'vitest'
import { loginTransportFailure, LOGIN_TRANSPORT_TEXT } from './loginError'

const withStatus = (status: number) => ({ response: { status, data: { message: 'x' } } })

describe('loginTransportFailure — вход не удался не из-за пароля', () => {
  it('нет ответа сервера (сеть, таймаут) — «нет связи»', () => {
    expect(loginTransportFailure(new Error('Network Error'))).toBe('offline')
    expect(loginTransportFailure({ code: 'ECONNABORTED' })).toBe('offline')
    expect(loginTransportFailure(null)).toBe('offline')
  })

  it('сервер перезапускается (5xx) или не успел ответить (408) — «нет связи»', () => {
    expect(loginTransportFailure(withStatus(500))).toBe('offline')
    expect(loginTransportFailure(withStatus(502))).toBe('offline')
    expect(loginTransportFailure(withStatus(503))).toBe('offline')
    expect(loginTransportFailure(withStatus(408))).toBe('offline')
  })

  it('лимит запросов (429) — «слишком много попыток»', () => {
    expect(loginTransportFailure(withStatus(429))).toBe('throttled')
  })

  it('ответ по существу (неверный пароль, блокировка, ошибка формы) — null', () => {
    expect(loginTransportFailure(withStatus(401))).toBeNull()
    expect(loginTransportFailure(withStatus(400))).toBeNull()
    expect(loginTransportFailure(withStatus(403))).toBeNull()
  })

  it('у каждого случая есть текст для человека', () => {
    expect(LOGIN_TRANSPORT_TEXT.offline).toContain('Нет связи')
    expect(LOGIN_TRANSPORT_TEXT.throttled).toContain('Слишком много попыток')
  })
})
