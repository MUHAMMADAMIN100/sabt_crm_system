// «Куда смотреть» — компактно (владелец 05.12.2026, п.13: «три сообщения мешают играть»).
// Вместо трёх карточек над картой — колокольчик с числом в строке заголовка. Нажатие открывает
// список поверх (на телефоне — нижний лист): одна строка на ход, «Открыть», «Дать задачу» и «×»
// (скрыть до завтра). Шестерёнка — «Что показывать»: виды ходов и режим (колокольчик, строка над
// картой, не показывать). Выбор запоминается в браузере (game:moves:prefs) — только для удобства.
// Число на колокольчике — только включённые виды без скрытых на сегодня; золотая рамка — есть новое.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, BatteryLow, Bell, ChevronLeft, ChevronRight, Eye, PauseCircle, Settings2, UserPlus, X,
} from 'lucide-react'
import type { WorldView } from '@/types/game'
import { tip } from '@/lib/game/tips'
import './town/town.css'

export type Move = WorldView['moves'][number]
export type MoveKind = Move['kind']

export const MOVE_KIND: Record<MoveKind, { word: string; label: string; Icon: typeof Eye; color: string; bg: string }> = {
  stalled: { word: 'проект стоит', label: 'Проект стоит', Icon: PauseCircle, color: 'var(--late)', bg: 'var(--late-soft)' },
  overdue: { word: 'просрочки', label: 'Просрочки', Icon: AlertTriangle, color: 'var(--late)', bg: 'var(--late-soft)' },
  attention: { word: 'нет внимания', label: 'Нет внимания', Icon: Eye, color: 'var(--gold-text)', bg: 'var(--gold-soft)' },
  energy: { word: 'энергия', label: 'Энергия людей', Icon: BatteryLow, color: '#FCA5A5', bg: 'rgba(248,113,113,.14)' },
  free: { word: 'свободные люди', label: 'Свободные люди', Icon: UserPlus, color: 'var(--ok)', bg: 'var(--ok-soft)' },
}
const KINDS: MoveKind[] = ['stalled', 'overdue', 'attention', 'energy', 'free']

export type MovesMode = 'bell' | 'strip' | 'off'
const MODES: { mode: MovesMode; label: string }[] = [
  { mode: 'bell', label: 'Колокольчик' },
  { mode: 'strip', label: 'Строкой над картой' },
  { mode: 'off', label: 'Не показывать' },
]

export interface MovesPrefs {
  mode: MovesMode
  kinds: MoveKind[]
  /** moveKey → день «YYYY-MM-DD», в который ход скрыт («до завтра»). */
  hidden: Record<string, string>
  /** Ходы, которые уже видели в списке (для золотой рамки «есть новое»). */
  seen: string[]
}

export const MOVES_PREFS_KEY = 'game:moves:prefs'
const DEFAULT_PREFS: MovesPrefs = { mode: 'bell', kinds: KINDS, hidden: {}, seen: [] }

export const moveKey = (m: Move) => `${m.kind}:${m.townId ?? '-'}:${m.userId ?? '-'}`

const pad = (n: number) => String(n).padStart(2, '0')
export function todayYmd(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function readMovesPrefs(): MovesPrefs {
  try {
    const raw = window.localStorage.getItem(MOVES_PREFS_KEY)
    if (!raw) return DEFAULT_PREFS
    const v = JSON.parse(raw) as Partial<MovesPrefs> | null
    if (!v || typeof v !== 'object') return DEFAULT_PREFS
    const mode = MODES.some(x => x.mode === v.mode) ? (v.mode as MovesMode) : 'bell'
    const kinds = Array.isArray(v.kinds) ? KINDS.filter(k => (v.kinds as unknown[]).includes(k)) : KINDS
    const hidden: Record<string, string> = {}
    if (v.hidden && typeof v.hidden === 'object') {
      for (const [k, d] of Object.entries(v.hidden)) if (typeof d === 'string') hidden[k] = d
    }
    const seen = Array.isArray(v.seen) ? v.seen.filter((x): x is string => typeof x === 'string').slice(0, 50) : []
    return { mode, kinds, hidden, seen }
  } catch {
    return DEFAULT_PREFS
  }
}

function writeMovesPrefs(p: MovesPrefs) {
  try { window.localStorage.setItem(MOVES_PREFS_KEY, JSON.stringify(p)) } catch { /* приватный режим — без запоминания */ }
}

/** Видимые ходы: включённые виды, без скрытых на сегодня. */
export function visibleMoves(moves: Move[], p: MovesPrefs, day = todayYmd()): Move[] {
  return moves.filter(m => p.kinds.includes(m.kind) && p.hidden[moveKey(m)] !== day)
}

/** Состояние «Куда смотреть» одной страницы: выбор человека, видимые ходы, открыт ли список. */
export function useMoves(moves: Move[]) {
  const [prefs, setPrefs] = useState<MovesPrefs>(readMovesPrefs)
  const [open, setOpen] = useState(false)
  const day = todayYmd()
  const list = useMemo(() => visibleMoves(moves, prefs, day), [moves, prefs, day])
  const update = useCallback((fn: (p: MovesPrefs) => MovesPrefs) => {
    setPrefs(p => {
      const n = fn(p)
      // старые «скрыть до завтра» больше не нужны
      const hidden: Record<string, string> = {}
      for (const [k, d] of Object.entries(n.hidden)) if (d === day) hidden[k] = d
      const next = { ...n, hidden }
      writeMovesPrefs(next)
      return next
    })
  }, [day])
  const seen = new Set(prefs.seen)
  const fresh = list.some(m => !seen.has(moveKey(m)))
  const count = prefs.mode === 'off' ? 0 : list.length
  return { prefs, update, list, count, fresh: count > 0 && fresh, open, setOpen }
}
export type MovesState = ReturnType<typeof useMoves>

/** Что делать с ходом на этой странице: куда ведёт «Открыть» и можно ли «Дать задачу». */
export interface MoveAction { href: string; canGive: boolean; color?: string }

const ROW_BTN = 'inline-flex h-11 flex-none items-center gap-1 rounded-[10px] px-2.5 text-[13px] font-semibold lg:h-8'

function MoveIcon({ k, size = 28 }: { k: MoveKind; size?: number }) {
  const meta = MOVE_KIND[k] ?? MOVE_KIND.attention
  return (
    <span aria-hidden="true" className="flex flex-none items-center justify-center rounded-lg"
      style={{ width: size, height: size, background: meta.bg, color: meta.color }}>
      <meta.Icon size={Math.round(size * 0.54)} />
    </span>
  )
}

/** Колокольчик «Куда смотреть · N» и список ходов поверх страницы. */
export function MovesBell({ s, action, onGive, className }: {
  s: MovesState
  action: (m: Move) => MoveAction
  onGive?: (m: Move) => void
  className?: string
}) {
  const id = useId()
  const panelId = `${id}-moves`
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const [gear, setGear] = useState(false)
  const { open, setOpen, update, list, count, fresh, prefs } = s

  const close = useCallback((focus = true) => {
    setOpen(false)
    setGear(false)
    if (focus) btn.current?.focus()
  }, [setOpen])

  // открыли — отмечаем ходы как просмотренные (золотая рамка гаснет), фокус — в список
  const listRef = useRef(list)
  listRef.current = list
  useEffect(() => {
    if (!open) return
    update(p => ({ ...p, seen: listRef.current.map(moveKey).slice(0, 50) }))
    panel.current?.focus()
  }, [open, update])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) close(false)
    }
    const onKey = (e: KeyboardEvent) => {
      // подсказка забрала Esc себе (defaultPrevented) — список не закрываем; полный экран не трогаем
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      close()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])

  const hideMove = (m: Move) => update(p => ({ ...p, hidden: { ...p.hidden, [moveKey(m)]: todayYmd() } }))
  const toggleKind = (k: MoveKind) => update(p => ({
    ...p, kinds: p.kinds.includes(k) ? p.kinds.filter(x => x !== k) : KINDS.filter(x => x === k || p.kinds.includes(x)),
  }))
  const setMode = (mode: MovesMode) => update(p => ({ ...p, mode }))
  const off = prefs.mode === 'off'

  return (
    <div ref={wrap} className={['gm relative flex-none', className].filter(Boolean).join(' ')}>
      <button ref={btn} type="button" aria-expanded={open} aria-controls={panelId}
        aria-label={count ? `Куда смотреть: ${count}` : 'Куда смотреть'}
        onClick={() => (open ? close(false) : setOpen(true))}
        {...tip('moves')}
        className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] bg-[var(--panel)] px-3 text-[13px] font-semibold lg:h-9"
        style={{ borderColor: fresh ? 'var(--gold-line)' : 'var(--line)', color: count ? 'var(--text)' : 'var(--muted)' }}>
        <Bell size={15} aria-hidden="true" style={{ color: count ? 'var(--gold-text)' : undefined }} />
        {/* на телефоне — значок и число (слова — в подсказке и для скринридера) */}
        <span className="max-sm:sr-only">Куда смотреть</span>
        {count > 0 && <b className="font-bold tabular-nums" style={{ color: 'var(--gold-text)' }}><span className="max-sm:hidden">· </span>{count}</b>}
      </button>

      {open && (
        <>
          <div aria-hidden="true" onClick={() => close(false)} className="fixed inset-0 z-[60] bg-black/40 sm:hidden" />
          <section ref={panel} id={panelId} role="dialog" aria-label="Куда смотреть" tabIndex={-1}
            className="g-appear fixed inset-x-0 bottom-0 z-[61] flex max-h-[60dvh] flex-col overflow-hidden rounded-t-2xl border border-[var(--line)] bg-[var(--panel)] pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none sm:absolute sm:pb-0 sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-[calc(100%+8px)] sm:max-h-[min(70vh,520px)] sm:w-[420px] sm:max-w-[calc(100vw-16px)] sm:rounded-2xl">
            <div className="flex flex-none items-center gap-1 border-b border-[var(--line)] bg-[var(--panel-head)] py-1 pl-3.5 pr-1">
              <h2 className="m-0 flex-1 text-sm font-semibold leading-5 text-[var(--gold-text)]">{gear ? 'Что показывать' : 'Куда смотреть'}</h2>
              <button type="button" aria-pressed={gear} aria-label="Что показывать" onClick={() => setGear(v => !v)}
                {...tip(['Что показывать', 'Какие ходы считать и где их держать: колокольчик или строка над картой.'])}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)] lg:h-9 lg:w-9"
                style={gear ? { color: 'var(--gold-text)' } : undefined}>
                <Settings2 size={17} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Закрыть" onClick={() => close()}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)] lg:h-9 lg:w-9">
                <X size={17} aria-hidden="true" />
              </button>
            </div>

            <div className="gm-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {gear ? (
                <div className="flex flex-col gap-3 p-3.5 text-[13px]">
                  <fieldset className="m-0 flex flex-col gap-0.5 border-0 p-0">
                    <legend className="mb-1 p-0 text-xs font-semibold text-[var(--muted)]">Какие ходы</legend>
                    {KINDS.map(k => (
                      <label key={k} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 lg:min-h-[36px]">
                        <input type="checkbox" checked={prefs.kinds.includes(k)} onChange={() => toggleKind(k)} className="h-4 w-4 accent-amber-400" />
                        <MoveIcon k={k} size={24} />
                        <span>{MOVE_KIND[k].label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset className="m-0 flex flex-col gap-0.5 border-0 p-0">
                    <legend className="mb-1 p-0 text-xs font-semibold text-[var(--muted)]">Где</legend>
                    {MODES.map(x => (
                      <label key={x.mode} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 lg:min-h-[36px]">
                        <input type="radio" name={`${id}-mode`} checked={prefs.mode === x.mode} onChange={() => setMode(x.mode)} className="h-4 w-4 accent-amber-400" />
                        <span>{x.label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <button type="button" onClick={() => setGear(false)}
                    className="inline-flex h-11 items-center justify-center self-start rounded-[10px] bg-[var(--accent)] px-4 text-[13px] font-semibold text-white lg:h-9">
                    Готово
                  </button>
                </div>
              ) : off ? (
                <p className="m-0 px-3.5 py-3 text-[13px] text-[var(--muted)]">Ходы выключены — включите в ⚙.</p>
              ) : list.length === 0 ? (
                <p className="m-0 px-3.5 py-3 text-[13px] text-[var(--muted)]">Срочных ходов нет.</p>
              ) : (
                <ul className="m-0 flex list-none flex-col p-0">
                  {list.map((m, i) => {
                    const a = action(m)
                    const meta = MOVE_KIND[m.kind] ?? MOVE_KIND.attention
                    return (
                      <li key={moveKey(m) + i} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2"
                        style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                        <MoveIcon k={m.kind} />
                        <span className="flex min-w-0 flex-1 basis-[150px] items-center gap-1.5 text-[13px] font-semibold leading-[18px]"
                          {...tip([meta.label, m.text])}>
                          {a.color && <i aria-hidden="true" className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: a.color }} />}
                          <span className="min-w-0 truncate">{m.text}</span>
                        </span>
                        <span className="ml-auto flex flex-none items-center gap-1">
                          <Link to={a.href} onClick={() => close(false)} className={`${ROW_BTN} border border-[var(--line)] bg-[var(--card)] text-[var(--accent-text)]`}>
                            Открыть<ChevronRight size={14} aria-hidden="true" />
                          </Link>
                          {a.canGive && onGive && (
                            <button type="button" onClick={() => { close(false); onGive(m) }} className={`${ROW_BTN} bg-[var(--accent)] text-white`}>
                              <UserPlus size={14} aria-hidden="true" />Дать задачу
                            </button>
                          )}
                          <button type="button" aria-label={`Скрыть до завтра: ${m.text}`} onClick={() => hideMove(m)}
                            {...tip(['Скрыть до завтра', 'Завтра ход вернётся, если всё ещё нужен.'])}
                            className="inline-flex h-11 w-9 flex-none items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)] lg:h-8 lg:w-8">
                            <X size={15} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

/** Режим «Строкой над картой»: самый важный ход, ‹ › и «Все (N)». Высота строки — до 44 px. */
export function MovesStrip({ s, action, className }: { s: MovesState; action: (m: Move) => MoveAction; className?: string }) {
  const [i, setI] = useState(0)
  const { list, prefs, setOpen } = s
  if (prefs.mode !== 'strip' || list.length === 0) return null
  const k = Math.min(i, list.length - 1)
  const m = list[k]
  const a = action(m)
  const meta = MOVE_KIND[m.kind] ?? MOVE_KIND.attention
  const step = (d: number) => setI((k + d + list.length) % list.length)
  return (
    <div role="region" aria-label="Куда смотреть"
      className={['gm flex h-11 min-w-0 items-center gap-2 rounded-xl border border-[var(--gold-line)] bg-[var(--panel)] pl-1.5 pr-1 lg:h-10', className].filter(Boolean).join(' ')}>
      <MoveIcon k={m.kind} size={28} />
      <Link to={a.href} className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-[18px] text-[var(--text)]" {...tip([meta.label, m.text])}>
        {m.text}
      </Link>
      {list.length > 1 && (
        <>
          <button type="button" aria-label="Предыдущий ход" onClick={() => step(-1)}
            className="inline-flex h-11 w-9 flex-none items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)] lg:h-8 lg:w-8">
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Следующий ход" onClick={() => step(1)}
            className="inline-flex h-11 w-9 flex-none items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--text)] lg:h-8 lg:w-8">
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex h-11 flex-none items-center rounded-lg px-2 text-xs font-semibold text-[var(--accent-text)] lg:h-8">
        Все ({list.length})
      </button>
    </div>
  )
}
