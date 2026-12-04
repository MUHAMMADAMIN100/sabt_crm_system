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
 *
 * v3.1 правки после тестов: на телефоне (оболочка или свой полный экран) формат — одна кнопка 44×44
 * (значок текущего), по нажатию — меню: «Город / Схема / Список» и «На весь экран» (панель оболочки
 * не прокручивается вбок). Кнопки формата на компьютере и планшете — не ниже 44 px до lg.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Building2, List, Maximize2, Workflow, type LucideIcon } from 'lucide-react'
import { Toaster } from 'react-hot-toast'
import useNarrow from '@/hooks/useNarrow'
import { radioKeyDown, rovingTab } from '@/pages/game/town/townUi'
import GamePopover, { useGamePopover } from './GamePopover'
import { GameShellContext } from './GameHud'

export type StageFormat = 'city' | 'schema' | 'list'

export const FORMAT_LABEL: Record<StageFormat, string> = {
  city: 'Город',
  schema: 'Схема',
  list: 'Список',
}

const FORMAT_ICON: Record<StageFormat, LucideIcon> = { city: Building2, schema: Workflow, list: List }

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'

/** Уведомление в игре — тёмное, как панели игры (то же — AppToaster в App.tsx). */
const GAME_TOAST: CSSProperties = {
  borderRadius: '12px', fontSize: '14px', background: 'rgb(var(--surf-800))', color: 'rgb(var(--surf-50))',
  border: '1px solid rgb(var(--surf-600))', boxShadow: '0 12px 32px rgba(0, 0, 0, .45)',
}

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
            className={`inline-flex min-h-[44px] items-center justify-center rounded-[10px] px-3 text-[13px] font-semibold lg:min-h-[32px] ${on ? 'bg-primary-600 text-white' : 'text-surface-300 hover:text-surface-50'} ${FOCUS}`}>
            {FORMAT_LABEL[f]}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Телефон: формат — одна кнопка 44×44 со значком текущего, меню — форматы (radiogroup со стрелками)
 * и «На весь экран» (onFull; в своём полном экране его нет — там «Выйти» слева).
 */
function FormatMenu({ formats, format, onFormat, label, onFull }: {
  formats: StageFormat[]; format: StageFormat; onFormat: (f: StageFormat) => void; label: string
  onFull?: () => void
}) {
  const pop = useGamePopover<true>()
  const Icon = FORMAT_ICON[format]
  const cur = formats.indexOf(format)
  const item = `flex min-h-[44px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[14px] font-semibold ${FOCUS}`
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={!!pop.pop}
        aria-label={`${label}: ${FORMAT_LABEL[format].toLowerCase()}`}
        {...tipOf('Вид', `Сейчас — «${FORMAT_LABEL[format].toLowerCase()}». Город, схема или список.`)}
        onClick={e => pop.toggle(e.currentTarget, true)}
        className={`inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-surface-700 bg-surface-800 text-surface-100 hover:bg-surface-700 ${FOCUS}`}>
        <Icon size={18} aria-hidden="true" />
      </button>
      {pop.pop && (
        <GamePopover anchor={pop.pop.el} onClose={pop.close} label={label} width={216}>
          <div role="radiogroup" aria-label={label} className="flex flex-col gap-0.5">
            {formats.map((f, i) => {
              const on = f === format
              const FIcon = FORMAT_ICON[f]
              return (
                <button key={f} type="button" role="radio" aria-checked={on}
                  tabIndex={rovingTab(on, i, cur >= 0)}
                  onClick={() => { onFormat(f); pop.close() }}
                  onKeyDown={e => radioKeyDown(e, i, formats.length, k => onFormat(formats[k]))}
                  className={`${item} ${on ? 'bg-primary-600 text-white' : 'text-surface-100 hover:bg-surface-700'}`}>
                  <FIcon size={18} aria-hidden="true" />{FORMAT_LABEL[f]}
                </button>
              )
            })}
          </div>
          {onFull && (
            <button type="button" onClick={() => { pop.close(); onFull() }} {...tipOf('На весь экран', 'Esc — выйти.')}
              className={`${item} mt-1 border-t border-surface-700 text-surface-100 hover:bg-surface-700`}>
              <Maximize2 size={18} aria-hidden="true" />На весь экран
            </button>
          )}
        </GamePopover>
      )}
    </>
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

  // телефон: формат и «На весь экран» — одной кнопкой с меню (панель не прокручивается вбок)
  const menu = phone && (own || shell) && formats.length > 1
  const switcher = menu
    ? <FormatMenu formats={formats} format={format} onFormat={onFormat} label={`Вид: ${title}`} onFull={own ? undefined : () => { void enter() }} />
    : <FormatSwitch formats={formats} format={format} onFormat={onFormat} label={`Вид: ${title}`} />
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
          {!menu && (
            <button type="button" onClick={() => { void enter() }} aria-label="На весь экран" {...tipOf('На весь экран', 'Esc — выйти.')}
              className={`${btnBase} w-11 lg:w-10`}>
              <Maximize2 size={16} aria-hidden="true" />
            </button>
          )}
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
      {/* В настоящем полном экране общий Toaster (в body) не виден — свой, только на это время:
          тёмный, сверху по центру под шапкой (справа в ней — кнопки). */}
      {native && <Toaster position="top-center" containerStyle={{ top: 'calc(56px + env(safe-area-inset-top))' }} toastOptions={{ style: GAME_TOAST }} />}
    </div>
  )
}

