/**
 * «Игра» (04.12.2026, владелец: «кнопка, при нажатии игра открывается на весь экран, и чтобы я мог
 * выбрать формат: как схема и другие варианты, чтобы чётче было понятно всё»).
 *
 * Обёртка над картой или видом: сверху — переключатель формата («Город» / «Схема» / «Список»,
 * radiogroup со стрелками) и кнопка «На весь экран». Полный экран — Fullscreen API на корне
 * сцены; где его нет (iPhone Safari) — запасной вариант: сцена встаёт поверх CRM (fixed inset-0),
 * страница под ней не прокручивается, Esc закрывает. В полном экране сверху тонкая панель:
 * название, формат, «Выйти». Содержимое при входе и выходе НЕ перемонтируется (то же дерево,
 * меняются только классы) — вид карты не сбрасывается.
 * Выбор формата запоминается (localStorage `game:format:<ключ>`, чтение и запись в try/catch).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
import { Toaster } from 'react-hot-toast'
import { radioKeyDown, rovingTab } from '@/pages/game/town/townUi'

export type StageFormat = 'city' | 'schema' | 'list'

export const FORMAT_LABEL: Record<StageFormat, string> = {
  city: 'Город',
  schema: 'Схема',
  list: 'Список',
}

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'

/** Формат вида для экрана key: сохранённый выбор (если он среди formats) или def. */
export function useStageFormat(key: string, formats: StageFormat[], def: StageFormat): [StageFormat, (f: StageFormat) => void] {
  const storeKey = `game:format:${key}`
  const allowed = formats.join(',')
  const read = useCallback((): StageFormat => {
    try {
      const v = localStorage.getItem(storeKey) as StageFormat | null
      return v && allowed.split(',').includes(v) ? v : def
    } catch { return def }
  }, [storeKey, allowed, def])
  const [f, setF] = useState<StageFormat>(read)
  // Другой экран (ключ) — свой сохранённый выбор.
  useEffect(() => { setF(read()) }, [read])
  const set = useCallback((n: StageFormat) => {
    setF(n)
    try { localStorage.setItem(storeKey, n) } catch { /* приватный режим — просто не запоминаем */ }
  }, [storeKey])
  return [allowed.split(',').includes(f) ? f : def, set]
}

function FormatSwitch({ formats, format, onFormat, label }: {
  formats: StageFormat[]; format: StageFormat; onFormat: (f: StageFormat) => void; label: string
}) {
  if (formats.length < 2) return null
  const cur = formats.indexOf(format)
  return (
    <div role="radiogroup" aria-label={label}
      className="inline-flex flex-none items-center gap-0.5 rounded-xl border border-surface-700 bg-surface-800 p-0.5">
      {formats.map((f, i) => {
        const on = f === format
        return (
          <button key={f} type="button" role="radio" aria-checked={on}
            tabIndex={rovingTab(on, i, cur >= 0)}
            onClick={() => onFormat(f)}
            onKeyDown={e => radioKeyDown(e, i, formats.length, k => onFormat(formats[k]))}
            className={`inline-flex min-h-[40px] items-center rounded-[10px] px-3 text-[13px] font-semibold lg:min-h-[32px] ${on ? 'bg-primary-600 text-white' : 'text-surface-300 hover:text-surface-50'} ${FOCUS}`}>
            {FORMAT_LABEL[f]}
          </button>
        )
      })}
    </div>
  )
}

export default function GameStage({ title, formats, format, onFormat, children, className }: {
  title: string
  formats: StageFormat[]
  format: StageFormat
  onFormat: (f: StageFormat) => void
  children: ReactNode
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const [native, setNative] = useState(false)
  const [fake, setFake] = useState(false)
  const full = native || fake

  useEffect(() => {
    const sync = () => setNative(!!root.current && document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  // Запасной полный экран: страница под сценой не прокручивается, Esc — выйти
  // (если открыто маленькое окно объекта — сначала закрывается оно).
  useEffect(() => {
    if (!fake) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.g-popover')) return
      setFake(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
    }
  }, [fake])

  const enter = async () => {
    const el = root.current
    if (el && typeof el.requestFullscreen === 'function' && document.fullscreenEnabled !== false) {
      try {
        await el.requestFullscreen()
        return
      } catch { /* не дали — запасной вариант */ }
    }
    setFake(true)
  }
  const exit = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
    setFake(false)
  }

  const switcher = <FormatSwitch formats={formats} format={format} onFormat={onFormat} label={`Вид: ${title}`} />
  const btnBase = `inline-flex min-h-[44px] flex-none items-center justify-center gap-1.5 rounded-xl border border-surface-700 bg-surface-800 text-[13px] font-semibold text-surface-100 hover:bg-surface-700 lg:min-h-[36px] ${FOCUS}`

  return (
    <div ref={root}
      className={[
        'g-stage flex min-w-0 flex-col',
        full ? 'h-full w-full gap-0 bg-surface-900 text-surface-50' : 'gap-2',
        // z-45: выше меню CRM (z-40), но ниже окон Modal (z-50) — «Дать задачу» видно и тут.
        fake ? 'fixed inset-0 z-[45]' : '',
        className,
      ].filter(Boolean).join(' ')}>
      {/* Один и тот же div-шапка в обоих режимах — содержимое ниже не перемонтируется. */}
      <div className={full
        ? 'flex flex-none flex-wrap items-center gap-2 border-b border-surface-700 bg-surface-900 px-3 py-1.5 pt-[max(6px,env(safe-area-inset-top))]'
        : 'flex min-w-0 flex-wrap items-center gap-2'}>
        {full && <b className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</b>}
        {switcher}
        {full ? (
          <button type="button" onClick={exit} className={`${btnBase} px-3`}>
            <Minimize2 size={16} aria-hidden="true" />Выйти
          </button>
        ) : (
          <button type="button" onClick={() => { void enter() }} aria-label="На весь экран" title="На весь экран" className={`ml-auto ${btnBase} w-11 lg:w-9`}>
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={full ? 'min-h-0 flex-1 overflow-auto p-2 sm:p-3' : 'min-w-0'}>
        {children}
      </div>
      {/* В настоящем полном экране общий Toaster (в body) не виден — свой, только на это время. */}
      {native && <Toaster position="top-right" toastOptions={{ style: { borderRadius: '12px', fontSize: '14px' } }} />}
    </div>
  )
}
