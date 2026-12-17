import { useEffect, useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Bug, Check, HelpCircle, ImagePlus, Lightbulb, MessageSquarePlus, Send, X } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { BUILD_ID } from '@/lib/persistCache'
import { recentClientErrors } from '@/lib/errorReporter'
import { pushTrail, routeTrail } from '@/lib/routeTrail'
import { crmFeedbackApi, crmKeys, type FeedbackContext, type FeedbackItem, type FeedbackKind } from '@/services/crmFeedback.api'

/**
 * Кнопка «Сообщить о проблеме или идее» на каждой странице (решение владельца
 * 03.12.2026): сотрудник пишет заявку — вместе с текстом сами уходят страница,
 * заголовок, открытое окно, последние страницы, экран и версия сайта.
 * Сотрудник видит статус своих заявок и ответ руководителя, владелец — счётчик
 * новых заявок и ошибок.
 *
 * Устройство по Modern Web Guidance и аудиту доступности (03.12.2026): панель —
 * нативный <dialog popover="manual"> (верхний слой поверх любых окон CRM, без
 * войны z-index; страница остаётся рабочей), без поддержки popover — dialog.show();
 * вкладки — tablist со стрелками; тип — настоящие radio в fieldset; у поля —
 * видимая подпись; контраст и зоны нажатия — по WCAG AA.
 */

const KINDS: Array<{ key: FeedbackKind; label: string; icon: typeof Bug; question: string; example: string }> = [
  { key: 'bug', label: 'Ошибка', icon: Bug, question: 'Что случилось?', example: 'Например: нажимаю «Выплатить», и ничего не происходит' },
  { key: 'idea', label: 'Идея', icon: Lightbulb, question: 'Что улучшить?', example: 'Например: показывать сумму к выплате сразу на телефоне' },
  { key: 'question', label: 'Вопрос', icon: HelpCircle, question: 'Что непонятно?', example: 'Например: где поменять даты отпуска?' },
]

/** Статусы заявки (03.12.2026): «Принят» стал «В работе» — понятнее. */
export const FEEDBACK_STATUS_LABEL: Record<string, string> = {
  new: 'Новая', accepted: 'В работе', done: 'Сделано', rejected: 'Отклонено',
}

const SEEN_KEY = (userId: string) => `crm-feedback-seen:${userId}`
function readSeen(userId: string): string {
  try { return localStorage.getItem(SEEN_KEY(userId)) || '' } catch { return '' }
}
function writeSeen(userId: string, iso: string) {
  try { localStorage.setItem(SEEN_KEY(userId), iso) } catch { /* приватный режим */ }
}

/** Заявки сотрудника с новостями: руководитель сменил статус или ответил
 *  после того, как человек последний раз открывал «Мои заявки». */
export function unseenUpdates(items: FeedbackItem[], seenIso: string): number {
  return items.filter(f => (f.status !== 'new' || !!f.ownerNote)
    && !!f.updatedAt && f.updatedAt > (seenIso || '')).length
}

const shortDay = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : ''

/** Путь заявки: Отправлено → В работе → Сделано (или Отклонено). Статус —
 *  словами и галочкой, не только цветом. */
function StatusSteps({ item }: { item: FeedbackItem }) {
  const rejected = item.status === 'rejected'
  const steps = [
    { key: 'sent', label: 'Отправлено', on: true, date: shortDay(item.createdAt) },
    { key: 'work', label: 'В работе', on: ['accepted', 'done'].includes(item.status), date: '' },
    rejected
      ? { key: 'end', label: 'Отклонено', on: true, date: shortDay(item.resolvedAt) }
      : { key: 'end', label: 'Сделано', on: item.status === 'done', date: shortDay(item.resolvedAt) },
  ]
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-[12px]" aria-label={`Статус: ${FEEDBACK_STATUS_LABEL[item.status] ?? item.status}`}>
      {steps.map((st, i) => (
        <li key={st.key} className="flex items-center gap-1.5">
          {i > 0 && <span className={clsx('h-px w-3', st.on ? 'bg-surface-400' : 'bg-surface-700')} aria-hidden="true" />}
          <span className={clsx('flex items-center gap-1 rounded-full px-2 py-0.5',
            !st.on ? 'text-surface-500'
              : st.key === 'end' && rejected ? 'bg-surface-700 text-surface-200'
                : st.key === 'end' ? 'bg-emerald-500/15 text-emerald-300'
                  : st.key === 'work' ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-primary-500/15 text-primary-200')}>
            {st.on && st.key === 'end' && !rejected && <Check size={12} aria-hidden="true" />}
            {st.label}{st.on && st.date ? ` ${st.date}` : ''}
          </span>
        </li>
      ))}
    </ol>
  )
}

const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null

/** Где человек сейчас — снимаем ДО открытия панели, чтобы в «окно» не попала
 *  сама панель заявки. */
export function captureContext(): FeedbackContext {
  const dialog = document.querySelector('[role="dialog"]:not([data-feedback-panel]), dialog[open]:not([data-feedback-panel])')
  return {
    path: window.location.pathname,
    search: window.location.search || null,
    title: document.title || null,
    heading: text(document.querySelector('main h1') || document.querySelector('h1')),
    modal: dialog ? text(dialog.querySelector('h1, h2, h3, [id$="-title"]')) : null,
    openedAt: new Date().toISOString(),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    dpr: window.devicePixelRatio || 1,
    userAgent: navigator.userAgent,
    buildId: String(BUILD_ID),
    recentPaths: routeTrail(),
    recentErrors: recentClientErrors(),
  }
}

/** Скриншот → JPEG не больше 1600px по длинной стороне (~200–400 КБ). */
async function compressImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('Не удалось прочитать картинку. Попробуйте другой файл.'))
      i.src = url
    })
    for (const [side, quality] of [[1600, 0.8], [1200, 0.7], [900, 0.6]] as const) {
      const scale = Math.min(1, side / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.length < 1_900_000) return data
    }
    throw new Error('Скриншот слишком большой. Обрежьте его и добавьте снова.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Решение владельца 16.12.2026: на телефоне кнопка закрывала суммы в правом
 * столбце — пока листают вниз, она уезжает за край, при прокрутке вверх, у верха
 * страницы и на новой странице возвращается. По Modern Web Guidance
 * («Hide persistent bars while the user scrolls down»): скрывать только после
 * заметного сдвига, «пружину» прокрутки iPhone не считать за смену направления.
 * Прокручивается не окно, а <main> (и окна внутри) — слушаем scroll на захвате.
 */
export function useHideOnScroll(enabled: boolean, resetKey: string) {
  const [hidden, setHidden] = useState(false)
  useEffect(() => { setHidden(false) }, [resetKey])
  useEffect(() => {
    if (!enabled) return
    const last = new WeakMap<Element, number>()
    // Проверка в Chrome 16.12.2026: первый рывок колесом (0 → 500 одним событием) кнопка
    // только запоминала и оставалась над суммами, а нижнее меню уже пряталось. Начальное
    // положение страницы берём сразу, как нижнее меню (BottomNav).
    for (const el of [document.querySelector('main'), document.scrollingElement]) {
      if (el) last.set(el, el.scrollTop)
    }
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : e.target
      if (!(el instanceof Element)) return
      // Прокрутка внутри окон (и самой панели «Мои заявки») — не про страницу (после ревью 16.12.2026).
      if (el.closest('dialog, [role="dialog"], [role="alertdialog"]')) return
      const max = Math.max(0, el.scrollHeight - el.clientHeight)
      const top = Math.max(0, Math.min(el.scrollTop, max || el.scrollTop))
      const prev = last.get(el)
      if (prev === undefined || top <= 48) { last.set(el, top); if (top <= 48) setHidden(false); return }
      if (Math.abs(top - prev) < 12) return
      last.set(el, top)
      setHidden(top > prev)
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [enabled])
  return hidden
}

const supportsPopover = () => typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover')

/** variant="inline" (оболочка игры, 05.12.2026): кнопка стоит на месте — в панели игры, без плавания
 *  справа внизу поверх карты; className — её вид, label — подпись под значком (вкладка на телефоне). */
export default function FeedbackButton({ variant = 'fab', className, label }: {
  variant?: 'fab' | 'inline'; className?: string; label?: string
} = {}) {
  const location = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  const isOwner = canSeeCeo(user)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'write' | 'mine'>('write')
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [body, setBody] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [seen, setSeen] = useState('')
  /** Что было новым в момент открытия «Мои заявки» — подсветка держится,
   *  пока панель открыта (после ревью 03.12.2026). */
  const [highlightSince, setHighlightSince] = useState<string | null>(null)
  const ctxRef = useRef<FeedbackContext | null>(null)
  const panelRef = useRef<HTMLDialogElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uid = useId()
  const ids = { title: `${uid}-title`, tabWrite: `${uid}-tab-write`, tabMine: `${uid}-tab-mine`, text: `${uid}-text`, hint: `${uid}-hint` }

  // Где был человек — для контекста заявки.
  useEffect(() => {
    const t = window.setTimeout(() => pushTrail(`${location.pathname}${location.search}`, document.title), 300)
    return () => window.clearTimeout(t)
  }, [location.pathname, location.search])

  const counts = useQuery({
    queryKey: crmKeys.counts,
    queryFn: crmFeedbackApi.counts,
    enabled: isOwner,
    refetchInterval: 60_000,
  })
  // Свои заявки — и для вкладки, и для красной точки «есть новости».
  const mine = useQuery({
    queryKey: crmKeys.mine,
    queryFn: crmFeedbackApi.mine,
    enabled: !!user?.id && !user?.impersonator,
    refetchInterval: 5 * 60_000,
  })

  useEffect(() => { if (user?.id) setSeen(readSeen(user.id)) }, [user?.id])

  // Открыли «Мои заявки» — новости просмотрены. «Просмотрено до» — время
  // сервера (самое позднее изменение заявки), а не часы телефона: спешащие
  // часы прятали бы новые ответы.
  useEffect(() => {
    if (!open || tab !== 'mine' || !user?.id || !mine.data) return
    const latest = mine.data.reduce((m, f) => (f.updatedAt && f.updatedAt > m ? f.updatedAt : m), '')
    if (!latest || latest <= seen) return
    setHighlightSince(prev => prev ?? seen)
    writeSeen(user.id, latest)
    setSeen(latest)
  }, [open, tab, user?.id, mine.data, seen])

  useEffect(() => { if (!open) setHighlightSince(null) }, [open])

  // Ссылка из уведомления «Ваша заявка: Сделано» — /?feedback=mine.
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('feedback') !== 'mine') return
    ctxRef.current = captureContext()
    setTab('mine')
    setOpen(true)
    params.delete('feedback')
    const rest = params.toString()
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }, [location.search, location.pathname, navigate])

  // Панель — в верхний слой (popover) или обычным неблокирующим dialog.
  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    try {
      if (open) {
        if (supportsPopover()) { if (!el.matches(':popover-open')) el.showPopover() }
        else if (typeof el.show === 'function') { if (!el.open) el.show() }
        else el.setAttribute('open', '')
      } else if (supportsPopover()) { if (el.matches(':popover-open')) el.hidePopover() }
      else if (typeof el.close === 'function') { if (el.open) el.close() }
      else el.removeAttribute('open')
    } catch { el.toggleAttribute('open', open) }
  }, [open])

  // Esc закрывает: popover="manual" сам этого не делает.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // Новая страница, открытие или закрытие панели — кнопка снова на месте.
  const scrolledAway = useHideOnScroll(variant !== 'inline', `${location.pathname}|${open}`)

  if (!user || user.impersonator) return null

  const updates = unseenUpdates(mine.data ?? [], seen)
  const badge = isOwner ? (counts.data?.feedbackNew ?? 0) + (counts.data?.errorsOpen ?? 0) : updates
  const onDirect = location.pathname.startsWith('/direct')
  const inline = variant === 'inline'
  const current = KINDS.find(k => k.key === kind) ?? KINDS[0]
  const ctxNow = ctxRef.current
  const where = ctxNow?.modal || ctxNow?.heading || ctxNow?.title || ctxNow?.path

  function openPanel(nextTab: 'write' | 'mine' = 'write') {
    ctxRef.current = captureContext()
    setTab(nextTab)
    setOpen(true)
    if (nextTab === 'write') window.setTimeout(() => areaRef.current?.focus(), 50)
  }

  // Открыли скриптом — фокус возвращаем на кнопку сами.
  function close() {
    setOpen(false)
    window.setTimeout(() => fabRef.current?.focus(), 0)
  }

  function onTabKey(e: ReactKeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next = e.key === 'Home' ? 'write' : e.key === 'End' ? 'mine' : tab === 'write' ? 'mine' : 'write'
    setTab(next)
    document.getElementById(next === 'write' ? ids.tabWrite : ids.tabMine)?.focus()
  }

  function onType(e: ChangeEvent<HTMLTextAreaElement>) {
    if (ctxRef.current && !ctxRef.current.startedTypingAt && e.target.value) {
      ctxRef.current = { ...ctxRef.current, startedTypingAt: new Date().toISOString() }
    }
    setBody(e.target.value)
  }

  async function attach(file?: Blob | null) {
    if (!file || !file.type.startsWith('image/')) return
    try { setImage(await compressImage(file)) }
    catch (err: any) { toast.error(err?.message || 'Не удалось добавить скриншот. Попробуйте другой файл.') }
  }

  function onPaste(e: ClipboardEvent) {
    const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith('image/'))
    if (item) { e.preventDefault(); void attach(item.getAsFile()) }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const value = body.trim()
    if (value.length < 3 || busy) return
    setBusy(true)
    try {
      await crmFeedbackApi.create({ text: value, kind, context: ctxRef.current ?? captureContext(), image })
      toast.success('Заявка отправлена. Статус — во вкладке «Мои заявки».')
      setBody('')
      setImage(null)
      qc.invalidateQueries({ queryKey: crmKeys.all })
      setTab('mine')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Заявка не отправилась. Проверьте интернет и нажмите «Отправить заявку» ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  // Открытую панель кнопка не бросает: она же её и закрывает.
  const hideFab = scrolledAway && !open

  // Подпись (разбор текстов 16.12.2026): сначала действие, потом что значит красное число;
  // та же строка — подсказка при наведении, иначе число на кнопке владельца не объяснено.
  const fabLabel = badge
    ? `Сообщить о проблеме или идее. ${isOwner ? `Новых заявок и ошибок: ${badge}` : `Новости по заявкам: ${badge}`}`
    : 'Сообщить о проблеме или идее'

  const fab = (
      <button
        ref={fabRef}
        type="button"
        onClick={() => (open ? close() : openPanel())}
        aria-label={fabLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={fabLabel}
        data-hidden={!inline && hideFab ? 'true' : undefined}
        className={inline ? clsx('relative', className) : clsx(
          // Телефон (решение владельца 18.12.2026): язычок 24×52 у правого края вместо круглой
          // кнопки 40px — та закрывала суммы в правом столбце, пока страницу не прокрутили.
          // Язычок лежит в поле страницы (отступ 16px + поле карточки) и цифр не касается.
          // Зона нажатия — 32×60 невидимым краем (::before): не меньше 24px по WCAG 2.5.8.
          'fixed right-[env(safe-area-inset-right)] z-[35] flex h-[52px] w-6 flex-col items-center justify-center gap-1 rounded-l-xl bg-primary-600 text-white shadow-lg',
          'lg:right-6 lg:h-12 lg:w-12 lg:flex-row lg:gap-0 lg:rounded-full',
          "before:absolute before:-bottom-1 before:-left-2 before:-top-1 before:right-0 before:content-[''] lg:before:content-none",
          'transition-[background-color,transform,opacity] duration-200 motion-reduce:transition-none hover:bg-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-900',
          onDirect ? 'bottom-[calc(10rem+env(safe-area-inset-bottom))] lg:bottom-24' : 'bottom-[calc(6.25rem+env(safe-area-inset-bottom))] lg:bottom-6',
          // Прячем только на телефоне — уезжает за правый край; с фокусом клавиатуры видна всегда.
          hideFab && 'pointer-events-none translate-x-full opacity-0 focus-visible:pointer-events-auto focus-visible:translate-x-0 focus-visible:opacity-100 lg:pointer-events-auto lg:translate-x-0 lg:opacity-100',
        )}
      >
        <MessageSquarePlus size={inline ? 20 : 22} aria-hidden="true" className={inline ? undefined : 'h-4 w-4 shrink-0 lg:h-[22px] lg:w-[22px]'} />
        {inline && label && <span aria-hidden="true">{label}</span>}
        {badge > 0 && (
          <span aria-hidden="true" className={clsx('rounded-full bg-red-600 text-center font-semibold text-white',
            // Красный на синем почти одной яркости (1,08:1) — тёмная обводка отделяет счётчик от кнопки;
            // на телефоне 11px вместо 10 — цифры читаются (аудит доступности 16.12.2026).
            // Телефон (18.12.2026): счётчик внутри язычка, под значком — не торчит на суммы.
            inline ? 'absolute -right-1 -top-1 min-w-[20px] px-1.5 text-[11px] leading-5'
              : 'static min-w-[18px] px-0.5 text-[11px] leading-4 ring-1 ring-surface-900 lg:absolute lg:-right-1 lg:-top-1 lg:min-w-[20px] lg:px-1.5 lg:leading-5 lg:ring-2')}>
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </button>
  )
  const panel = (
      <dialog
        ref={panelRef}
        {...({ popover: 'manual' } as any)}
        aria-labelledby={ids.title}
        data-feedback-panel=""
        className={clsx(
          'fixed inset-auto m-0 max-w-none border border-surface-700 bg-surface-800 p-0 text-surface-100 shadow-2xl',
          'bottom-0 left-0 right-0 w-full rounded-t-2xl',
          'lg:left-auto lg:right-6 lg:w-[400px] lg:rounded-2xl',
          inline ? 'lg:bottom-auto lg:top-14' : onDirect ? 'lg:bottom-40' : 'lg:bottom-20',
          !supportsPopover() && 'z-[60]',
        )}
      >
        {open && (
          <div className="flex max-h-[85vh] flex-col pb-[env(safe-area-inset-bottom)] lg:max-h-[min(640px,80vh)] lg:pb-0">
            <div className="flex items-center justify-between gap-3 border-b border-surface-700 py-1 pl-4 pr-1.5">
              <h2 id={ids.title} className="text-[15px] font-semibold">Сообщить о проблеме или идее</h2>
              <button type="button" onClick={close} aria-label="Закрыть"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-700 hover:text-surface-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300">
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div role="tablist" aria-label="Заявки" className="flex gap-1 px-4 pt-2" onKeyDown={onTabKey}>
              {(['write', 'mine'] as const).map(t => (
                <button key={t} id={t === 'write' ? ids.tabWrite : ids.tabMine} type="button" role="tab"
                  aria-selected={tab === t} tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
                  className={clsx('-mb-px border-b-2 px-3 py-2.5 text-[14px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300',
                    tab === t ? 'border-primary-300 text-surface-50' : 'border-transparent text-surface-400 hover:text-surface-100')}>
                  {t === 'write' ? 'Новая заявка' : `Мои заявки${!isOwner && updates ? ` (${updates})` : ''}`}
                </button>
              ))}
            </div>

            <div role="tabpanel" aria-labelledby={ids.tabWrite} hidden={tab !== 'write'} className="overflow-y-auto border-t border-surface-700">
              <form onSubmit={send} onPaste={onPaste} className="flex flex-col gap-3 px-4 py-3">
                <fieldset>
                  <legend className="mb-1.5 text-[13px] text-surface-400">Что это?</legend>
                  <div className="grid grid-cols-3 gap-1.5">
                    {KINDS.map(k => (
                      <label key={k.key} className={clsx('flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-[14px] font-medium',
                        '[&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-primary-300',
                        kind === k.key ? 'border-primary-300 bg-primary-500/15 text-primary-200' : 'border-surface-500 text-surface-200 hover:border-surface-300')}>
                        <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
                        <k.icon size={16} aria-hidden="true" />{k.label}
                        {kind === k.key && <Check size={14} aria-hidden="true" />}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={ids.text} className="text-[13px] text-surface-300">{current.question}</label>
                  <textarea
                    id={ids.text}
                    ref={areaRef}
                    name="text"
                    value={body}
                    onChange={onType}
                    rows={5}
                    required
                    minLength={3}
                    maxLength={4000}
                    placeholder={current.example}
                    aria-describedby={where ? ids.hint : undefined}
                    className="input min-h-[120px] resize-y text-base lg:text-[14px]"
                  />
                  {where && (
                    <p id={ids.hint} className="text-[12px] leading-snug text-surface-400">
                      Страница прикрепится сама: <span className="text-surface-200">{where}</span>
                    </p>
                  )}
                </div>
                {image ? (
                  <div className="relative w-fit">
                    <img src={image} alt="Скриншот к заявке" className="max-h-32 rounded-lg border border-surface-700" />
                    <button type="button" onClick={() => setImage(null)} aria-label="Убрать скриншот"
                      className="absolute -right-3 -top-3 flex h-9 w-9 items-center justify-center rounded-full bg-surface-900 text-surface-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300">
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="flex min-h-[44px] w-fit items-center gap-1.5 rounded-lg text-[14px] text-primary-300 hover:text-primary-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300">
                    <ImagePlus size={18} aria-hidden="true" /> Добавить скриншот
                    <span className="hidden text-surface-400 lg:inline">или вставьте Ctrl+V</span>
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true"
                  onChange={e => { void attach(e.target.files?.[0]); e.target.value = '' }} />
                <button type="submit" disabled={busy || body.trim().length < 3}
                  className="btn btn-primary flex min-h-[44px] items-center justify-center gap-2 disabled:opacity-50">
                  <Send size={16} aria-hidden="true" />{busy ? 'Отправляю…' : 'Отправить заявку'}
                </button>
              </form>
            </div>

            {/* hidden + класс flex: flex перебивал hidden, и «Мои заявки» были видны
                под формой (проверка в Chrome 04.12.2026) — показ только классом. */}
            <div role="tabpanel" aria-labelledby={ids.tabMine} hidden={tab !== 'mine'} className={clsx('flex-col gap-2 overflow-y-auto border-t border-surface-700 px-4 py-3', tab === 'mine' ? 'flex' : 'hidden')}>
              {mine.isLoading && <p className="text-[13px] text-surface-400">Загружаю…</p>}
              {mine.data && mine.data.length === 0 && (
                <p className="text-[14px] text-surface-300">Заявок пока нет. Если что-то мешает работать — напишите, даже мелочь.</p>
              )}
              {(mine.data ?? []).map((f: FeedbackItem) => {
                const fresh = (f.status !== 'new' || !!f.ownerNote) && !!f.updatedAt && f.updatedAt > (highlightSince ?? seen ?? '')
                return (
                  <article key={f.id} className={clsx('flex flex-col gap-1.5 rounded-xl border px-3 py-2.5', fresh ? 'border-primary-300' : 'border-surface-700')}>
                    <StatusSteps item={f} />
                    <p className="line-clamp-3 whitespace-pre-line text-[14px] text-surface-100">{f.text}</p>
                    {f.ownerNote && <p className="text-[13px] text-amber-200">Ответ руководителя: {f.ownerNote}</p>}
                  </article>
                )
              })}
            </div>

            {isOwner && (
              <nav aria-label="Разбор заявок" className="flex gap-1 border-t border-surface-700 px-2 py-1.5 text-[14px]">
                <Link to="/crm-feedback" onClick={close} className="rounded-lg px-2 py-2 text-primary-300 hover:bg-surface-700 hover:text-primary-200">
                  Все заявки{counts.data?.feedbackNew ? ` (новых ${counts.data.feedbackNew})` : ''}
                </Link>
                <Link to="/crm-errors" onClick={close} className="rounded-lg px-2 py-2 text-primary-300 hover:bg-surface-700 hover:text-primary-200">
                  Ошибки{counts.data?.errorsOpen ? ` (${counts.data.errorsOpen})` : ''}
                </Link>
              </nav>
            )}
          </div>
        )}
      </dialog>
  )
  if (inline) return <>{fab}{createPortal(panel, document.body)}</>
  return createPortal(<>{fab}{panel}</>, document.body)
}
