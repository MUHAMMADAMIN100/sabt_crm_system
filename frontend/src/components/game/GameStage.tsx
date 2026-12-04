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
 *
 * v3 (05.12.2026, владелец: «открывают на полный экран — ничего не меняется, всё мелко, большие отступы»):
 * шапка полного экрана — одна строка 48 px (+ safe-area сверху): «выйти» значком, название, формат
 * (на телефоне только значки, подписи — в подсказках), слот actions. Тело карты — без отступов, вид сам
 * решает, что прокручивается: он узнаёт о полном экране через useStageFull() (и по классу g-stage-full).
 *
 * v3.1 (05.12.2026, оболочка игры GameShell): внутри оболочки сцена всегда «на весь экран» для видов
 * (useStageFull() = true, StageSide — оверлей/лист), занимает всё место под панелью, своей шапки нет —
 * формат, actions и «На весь экран» уходят порталом в панель оболочки. Нативный полный экран — опция.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Building2, List, Maximize2, Workflow, type LucideIcon } from 'lucide-react'
import { Toaster } from 'react-hot-toast'
import useNarrow from '@/hooks/useNarrow'
import { radioKeyDown, rovingTab } from '@/pages/game/town/townUi'
import { GameShellContext } from './GameHud'

export type StageFormat = 'city' | 'schema' | 'list'

export const FORMAT_LABEL: Record<StageFormat, string> = {
  city: 'Город',
  schema: 'Схема',
  list: 'Список',
}

const FORMAT_ICON: Record<StageFormat, LucideIcon> = { city: Building2, schema: Workflow, list: List }

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'

/** Подсказка игры (слой GameTip): заголовок и одна-две строки. */
const tipOf = (t: string, d: string) => ({ 'data-tip-t': t, 'data-tip': d })

/** Сцена в полном экране? Виды по нему убирают рамки и отступы, карта встаёт на всю высоту. */
const StageCtx = createContext<{ full: boolean }>({ full: false })
export function useStageFull(): boolean {
  return useContext(StageCtx).full
}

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

function FormatSwitch({ formats, format, onFormat, label, icons }: {
  formats: StageFormat[]; format: StageFormat; onFormat: (f: StageFormat) => void; label: string
  /** Только значки (телефон в полном экране): 40×36, подпись — в подсказке и для скринридера. */
  icons?: boolean
}) {
  if (formats.length < 2) return null
  const cur = formats.indexOf(format)
  return (
    <div role="radiogroup" aria-label={label}
      className="inline-flex flex-none items-center gap-0.5 rounded-xl border border-surface-700 bg-surface-800 p-0.5">
      {formats.map((f, i) => {
        const on = f === format
        const Icon = FORMAT_ICON[f]
        return (
          <button key={f} type="button" role="radio" aria-checked={on}
            tabIndex={rovingTab(on, i, cur >= 0)}
            onClick={() => onFormat(f)}
            onKeyDown={e => radioKeyDown(e, i, formats.length, k => onFormat(formats[k]))}
            {...(icons ? tipOf(FORMAT_LABEL[f], `Показать как «${FORMAT_LABEL[f].toLowerCase()}».`) : {})}
            className={`inline-flex items-center justify-center rounded-[10px] text-[13px] font-semibold ${icons ? 'h-9 w-10' : 'min-h-[40px] px-3 lg:min-h-[32px]'} ${on ? 'bg-primary-600 text-white' : 'text-surface-300 hover:text-surface-50'} ${FOCUS}`}>
            {icons ? <><Icon size={18} aria-hidden="true" /><span className="sr-only">{FORMAT_LABEL[f]}</span></> : FORMAT_LABEL[f]}
          </button>
        )
      })}
    </div>
  )
}

export default function GameStage({ title, formats, format, onFormat, children, className, actions }: {
  title: string
  formats: StageFormat[]
  format: StageFormat
  onFormat: (f: StageFormat) => void
  children: ReactNode
  className?: string
  /** Справа в шапке (колокольчик «Куда смотреть», «Заявки») — и в обычном, и в полноэкранном режиме. */
  actions?: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const [native, setNative] = useState(false)
  const [fake, setFake] = useState(false)
  const shellCtx = useContext(GameShellContext)
  const shell = shellCtx !== null
  // настоящий полный экран (свой или запасной) — тогда своя шапка с «выйти»
  const own = native || fake
  // для видов: внутри оболочки сцена всегда на весь экран
  const full = own || shell
  // управление сценой — в панели оболочки
  const inBar = shell && !own && !!shellCtx?.stageEl
  const phone = useNarrow(767)

  useEffect(() => {
    const sync = () => setNative(!!root.current && document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  // Запасной полный экран: страница под сценой не прокручивается, Esc — выйти
  // (если открыто маленькое окно объекта — сначала закрывается оно).
  useEffect(() => {
    if (!fake) return
    const bs = document.body.style
    const prev = bs.overflow, prevOver = bs.overscrollBehavior
    bs.overflow = 'hidden'
    // iPhone: страница под сценой не «пружинит» и не прокручивается пальцем
    bs.overscrollBehavior = 'none'
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.g-popover')) return
      setFake(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      bs.overflow = prev
      bs.overscrollBehavior = prevOver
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
  // одно значение на режим — виды не перерисовываются зря
  const ctx = useMemo(() => ({ full }), [full])

  const switcher = <FormatSwitch formats={formats} format={format} onFormat={onFormat} label={`Вид: ${title}`} icons={(own || shell) && phone} />
  const btnBase = `inline-flex min-h-[44px] flex-none items-center justify-center gap-1.5 rounded-xl border border-surface-700 bg-surface-800 text-[13px] font-semibold text-surface-100 hover:bg-surface-700 lg:min-h-[36px] ${FOCUS}`

  return (
    <div ref={root}
      data-full={full ? '' : undefined}
      // свой полный экран закрывает нижние вкладки оболочки — HUD снова отступает от «полоски Домой»
      style={own ? { ['--game-hud-pb' as string]: 'env(safe-area-inset-bottom)' } as CSSProperties : undefined}
      className={[
        'g-stage flex min-w-0 flex-col',
        // виды смотрят на g-stage-full (или useStageFull)
        full ? 'g-stage-full w-full gap-0 bg-surface-900 text-surface-50' : 'gap-2',
        // в оболочке — всё место под её панелью
        shell && !own ? 'relative min-h-0 flex-1' : '',
        native ? 'h-full' : '',
        // z-45: выше меню CRM (z-40), но ниже окон Modal (z-50) — «Дать задачу» видно и тут.
        // 100dvh — без прыжков от адресной строки iPhone.
        fake ? 'fixed inset-0 z-[45] h-[100dvh]' : '',
        className,
      ].filter(Boolean).join(' ')}>
      {/* Один и тот же div-шапка в обоих режимах — содержимое ниже не перемонтируется.
          В оболочке шапки нет: управление — порталом в её панель (тело остаётся на своём месте). */}
      {inBar ? createPortal(
        <>
          {switcher}
          {actions}
          <button type="button" onClick={() => { void enter() }} aria-label="На весь экран" {...tipOf('На весь экран', 'Esc — выйти.')}
            className={`${btnBase} w-11 lg:w-10`}>
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        </>,
        shellCtx!.stageEl!,
      ) : shell && !own ? null : (
      <div className={own
        ? 'box-content flex min-h-[48px] flex-none items-center gap-2 border-b border-surface-700 bg-surface-900 pl-[max(4px,env(safe-area-inset-left))] pr-[max(8px,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)]'
        : 'flex min-w-0 flex-wrap items-center gap-2'}>
        {own && (
          <button type="button" onClick={exit} aria-label="Выйти из полного экрана" {...tipOf('Выйти', 'Вернуться к обычному виду. Esc — тоже.')}
            className={`inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl text-surface-100 hover:bg-surface-800 ${FOCUS}`}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        )}
        {own && <b className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5">{title}</b>}
        {switcher}
        {actions && <div className={`flex flex-none items-center gap-1.5 ${own ? '' : 'ml-auto'}`}>{actions}</div>}
        {!own && (
          <button type="button" onClick={() => { void enter() }} aria-label="На весь экран" {...tipOf('На весь экран', 'Esc — выйти.')}
            className={`${actions ? '' : 'ml-auto'} ${btnBase} w-11 lg:w-9`}>
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      )}
      {/* Тело: карта — без отступов (вид сам решает, что прокручивать), схема и список — с отступом. */}
      <div className={own
        ? `g-stage-body relative flex min-h-0 flex-1 flex-col overflow-auto ${format === 'city' ? 'p-0' : 'p-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:p-3'}`
        : shell
          ? `g-stage-body relative flex min-h-0 flex-1 flex-col overflow-auto ${format === 'city' ? 'p-0' : 'p-2 sm:p-3'}`
          : 'min-w-0'}>
        <StageCtx.Provider value={ctx}>
          {children}
        </StageCtx.Provider>
      </div>
      {/* В настоящем полном экране общий Toaster (в body) не виден — свой, только на это время. */}
      {native && <Toaster position="top-right" toastOptions={{ style: { borderRadius: '12px', fontSize: '14px' } }} />}
    </div>
  )
}

