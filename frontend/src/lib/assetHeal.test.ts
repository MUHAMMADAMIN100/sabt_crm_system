import { waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import code from '../../public/asset-heal.js?raw'

// Самолечение первого запуска (16.12.2026): браузер запомнил 404 на файл сборки —
// CRM открывалась белым экраном. public/asset-heal.js — обычный скрипт, гоняем его текст.
type HealApi = { reload: ReturnType<typeof vi.fn>; heal: (url?: string) => void; onError: EventListener }

let listener: EventListener | null = null
const fetchMock = vi.fn((..._args: unknown[]) => Promise.resolve({ status: 200 }))

function load(): HealApi {
  new Function(code)()
  const api = (window as unknown as { sabtAssetHeal: HealApi }).sabtAssetHeal
  listener = api.onError
  api.reload = vi.fn()
  return api
}

function addAsset(tag: 'script' | 'link', url: string): HTMLElement {
  const el = document.createElement(tag)
  if (tag === 'script') el.setAttribute('src', url)
  else { el.setAttribute('rel', 'modulepreload'); el.setAttribute('href', url) }
  document.head.appendChild(el)
  return el
}

const fail = (el: HTMLElement) => el.dispatchEvent(new Event('error'))

describe('asset-heal.js — первый запуск CRM', () => {
  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    document.body.innerHTML = '<div id="root"></div>'
  })
  afterEach(() => {
    if (listener) window.removeEventListener('error', listener, true)
    listener = null
    sessionStorage.clear()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('файл сборки не загрузился — скачиваем файлы мимо кеша и один раз перезагружаемся', async () => {
    const api = load()
    addAsset('script', '/assets/index-9739d524.js')
    const broken = addAsset('link', '/assets/vendor-query-0ee0a2c3.js')
    fail(broken)
    await waitFor(() => expect(api.reload).toHaveBeenCalledTimes(1))
    const urls = fetchMock.mock.calls.map(c => String((c as unknown[])[0]))
    expect(urls.some(u => u.endsWith('/assets/vendor-query-0ee0a2c3.js'))).toBe(true)
    expect(urls.some(u => u.endsWith('/assets/index-9739d524.js'))).toBe(true)
    expect(fetchMock.mock.calls.every(c => ((c as unknown[])[1] as RequestInit).cache === 'reload')).toBe(true)
    fail(broken) // вторая ошибка той же загрузки — второй перезагрузки нет
    expect(api.reload).toHaveBeenCalledTimes(1)
  })

  it('CRM уже на экране — ошибка файла страницу не перезагружает (лечит PageErrorBoundary)', async () => {
    const api = load()
    document.getElementById('root')!.appendChild(document.createElement('div'))
    fail(addAsset('script', '/assets/FinancePlanningPage-1a2b3c4d.js'))
    await new Promise(r => setTimeout(r, 0))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(api.reload).not.toHaveBeenCalled()
  })

  it('картинки и чужие файлы не трогаем', async () => {
    const api = load()
    const img = document.createElement('img')
    img.setAttribute('src', '/assets/logo-12345678.png')
    document.body.appendChild(img)
    fail(img)
    fail(addAsset('script', '/preconnect.js'))
    await new Promise(r => setTimeout(r, 0))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(api.reload).not.toHaveBeenCalled()
  })

  it('снова не загрузилось в ту же минуту — без перезагрузки по кругу, вместо белого экрана надпись', () => {
    vi.useFakeTimers()
    sessionStorage.setItem('sabt-asset-heal-at', String(Date.now()))
    const api = load()
    fail(addAsset('link', '/assets/vendor-query-0ee0a2c3.js'))
    expect(api.reload).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    vi.advanceTimersByTime(3000)
    expect(document.getElementById('sabt-boot-failed')).toHaveTextContent('CRM не загрузилась')
  })
})
