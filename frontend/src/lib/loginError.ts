/** Вход не удался не из-за пароля (27.11.2026): сервер не ответил или
 *  ограничил частоту запросов. Раньше всё это показывалось как «Неверный
 *  email или пароль» — люди думали, что забыли пароль, и просили сброс. */
export type LoginTransportFailure = 'offline' | 'throttled'

export const LOGIN_TRANSPORT_TEXT: Record<LoginTransportFailure, string> = {
  offline: 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.',
  throttled: 'Слишком много попыток входа. Подождите минуту и попробуйте ещё раз.',
}

/** null — сервер ответил по существу (неверный пароль, блокировка, 2FA…):
 *  такие ответы форма входа разбирает сама по тексту. */
export function loginTransportFailure(error: unknown): LoginTransportFailure | null {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  // Ответа нет вовсе (сеть, таймаут) или сервер перезапускается.
  if (status === undefined || status >= 500 || status === 408) return 'offline'
  if (status === 429) return 'throttled'
  return null
}
