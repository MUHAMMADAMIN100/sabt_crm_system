import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Bug, HelpCircle, ImagePlus, Lightbulb, MessageSquarePlus, Send, X } from 'lucide-react'
import clsx from 'clsx'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { BUILD_ID } from '@/lib/persistCache'
import { recentClientErrors } from '@/lib/errorReporter'
import { pushTrail, routeTrail } from '@/lib/routeTrail'
import { crmFeedbackApi, crmKeys, type FeedbackContext, type FeedbackItem, type FeedbackKind } from '@/services/crmFeedback.api'

/**
 * Кнопка «Сообщить о проблеме» на каждой странице (решение владельца
 * 03.12.2026): сотрудник пишет, что не так или что улучшить, — вместе с
 * текстом сами уходят страница, заголовок, открытое окно, последние
 * страницы, размер экрана и версия сайта, чтобы было понятно, о чём речь.
 * Основатель видит на кнопке, сколько новых отзывов и открытых ошибок.
 */

const KINDS: Array<{ key: FeedbackKind; label: string; icon: typeof Bug; placeholder: string }> = [
  { key: 'bug', label: 'Ошибка', icon: Bug, placeholder: 'Что не работает? Что вы делали перед этим?' },
  { key: 'idea', label: 'Идея', icon: Lightbulb, placeholder: 'Что улучшить, чтобы работать было быстрее и удобнее?' },
  { key: 'question', label: 'Вопрос', icon: HelpCircle, placeholder: 'Что непонятно на этой странице?' },
]

export const FEEDBACK_STATUS_LABEL: Record<string, string> = {
  new: 'Новый', accepted: 'Принят', done: 'Сделано', rejected: 'Отклонён',
}

const STATUS_TONE: Record<string, string> = {
  new: 'bg-primary-500/15 text-primary-300',
  accepted: 'bg-amber-500/15 text-amber-300',
  done: 'bg-emerald-500/15 text-emerald-300',
  rejected: 'bg-surface-500/20 text-surface-300',
}

const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null

/** Где человек сейчас — снимаем ДО открытия окна, чтобы в «окно» не попало
 *  само окно отзыва. */
export function captureContext(): FeedbackContext {
  const dialog = document.querySelector('[role="dialog"]:not([data-feedback-panel])')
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
      i.onerror = () => reject(new Error('Не удалось прочитать картинку'))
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
    throw new Error('Скриншот слишком большой')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function FeedbackButton() {
  const location = useLocation()
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  const isOwner = canSeeCeo(user)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'write' | 'mine'>('write')
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [body, setBody] = useState('')
  const [image, setImage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ctxRef = useRef<FeedbackContext | null>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Где был человек — для контекста отзыва.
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
  const mine = useQuery({
    queryKey: crmKeys.mine,
    queryFn: crmFeedbackApi.mine,
    enabled: open && tab === 'mine',
  })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!user || user.impersonator) return null

  const badge = isOwner ? (counts.data?.feedbackNew ?? 0) + (counts.data?.errorsOpen ?? 0) : 0
  const onDirect = location.pathname.startsWith('/direct')
  const current = KINDS.find(k => k.key === kind) ?? KINDS[0]
  const ctxNow = ctxRef.current

  function openPanel() {
    ctxRef.current = captureContext()
    setTab('write')
    setOpen(true)
    window.setTimeout(() => areaRef.current?.focus(), 50)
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
    catch (err: any) { toast.error(err?.message || 'Не удалось прикрепить скриншот') }
  }

  function onPaste(e: ClipboardEvent) {
    const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith('image/'))
    if (item) { e.preventDefault(); void attach(item.getAsFile()) }
  }

  async function send() {
    const value = body.trim()
    if (value.length < 3 || busy) return
    setBusy(true)
    try {
      await crmFeedbackApi.create({ text: value, kind, context: ctxRef.current ?? captureContext(), image })
      toast.success('Спасибо! Отзыв отправлен')
      setBody('')
      setImage(null)
      qc.invalidateQueries({ queryKey: crmKeys.all })
      setTab('mine')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Не удалось отправить — попробуйте ещё раз')
    } finally {
      setBusy(false)
    }
  }

  const where = ctxNow?.modal || ctxNow?.heading || ctxNow?.title || ctxNow?.path

  return createPortal(
    <>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        aria-label={isOwner && badge ? `Сообщить о проблеме · новых: ${badge}` : 'Сообщить о проблеме или идее'}
        title="Сообщить о проблеме или идее"
        className={clsx(
          'fixed right-4 z-[35] flex h-12 w-12 items-center justify-center rounded-full bg-primary-500 text-white shadow-lg',
          'transition hover:bg-primary-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 lg:right-6',
          onDirect ? 'bottom-[calc(10rem+env(safe-area-inset-bottom))] lg:bottom-24' : 'bottom-[calc(6.25rem+env(safe-area-inset-bottom))] lg:bottom-6',
        )}
      >
        <MessageSquarePlus size={22} aria-hidden="true" />
        {isOwner && badge > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-red-500 px-1.5 text-center text-[11px] font-semibold leading-5 text-white">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Сообщить о проблеме"
          data-feedback-panel=""
          className={clsx(
            'fixed z-[60] flex flex-col overflow-hidden border border-surface-700 bg-surface-800 text-surface-100 shadow-2xl',
            'inset-x-0 bottom-0 max-h-[85vh] rounded-t-2xl pb-[env(safe-area-inset-bottom)]',
            'lg:inset-x-auto lg:right-6 lg:w-[400px] lg:rounded-2xl lg:pb-0',
            onDirect ? 'lg:bottom-40' : 'lg:bottom-20',
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-surface-700 px-4 py-3">
            <b className="text-[15px]">Сообщить о проблеме</b>
            <button type="button" onClick={() => setOpen(false)} aria-label="Закрыть" className="rounded-lg p-1.5 text-surface-400 hover:bg-surface-700 hover:text-surface-100">
              <X size={18} />
            </button>
          </div>

          <div className="flex gap-1 px-4 pt-3" role="tablist">
            {(['write', 'mine'] as const).map(t => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={clsx('rounded-lg px-3 py-1.5 text-[13px] font-medium',
                  tab === t ? 'bg-surface-700 text-surface-50' : 'text-surface-400 hover:text-surface-100')}>
                {t === 'write' ? 'Написать' : 'Мои отзывы'}
              </button>
            ))}
          </div>

          {tab === 'write' ? (
            <div className="flex flex-col gap-3 overflow-y-auto px-4 py-3" onPaste={onPaste}>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Что это">
                {KINDS.map(k => (
                  <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} onClick={() => setKind(k.key)}
                    className={clsx('flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[13px] font-medium',
                      kind === k.key ? 'border-primary-400 bg-primary-500/15 text-primary-200' : 'border-surface-700 text-surface-300 hover:border-surface-500')}>
                    <k.icon size={15} aria-hidden="true" />{k.label}
                  </button>
                ))}
              </div>
              <textarea
                ref={areaRef}
                value={body}
                onChange={onType}
                rows={5}
                maxLength={4000}
                placeholder={current.placeholder}
                aria-label="Текст отзыва"
                className="input min-h-[120px] resize-y text-[14px]"
              />
              {where && (
                <p className="text-[12px] leading-snug text-surface-400">
                  Мы увидим, где вы были: <span className="text-surface-200">{where}</span>
                </p>
              )}
              {image ? (
                <div className="relative w-fit">
                  <img src={image} alt="Скриншот к отзыву" className="max-h-32 rounded-lg border border-surface-700" />
                  <button type="button" onClick={() => setImage(null)} aria-label="Убрать скриншот"
                    className="absolute -right-2 -top-2 rounded-full bg-surface-900 p-1 text-surface-300 hover:text-white">
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()}
                  className="flex w-fit items-center gap-1.5 text-[13px] text-primary-300 hover:text-primary-200">
                  <ImagePlus size={16} aria-hidden="true" /> Прикрепить скриншот
                  <span className="text-surface-500">или Ctrl+V</span>
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={e => { void attach(e.target.files?.[0]); e.target.value = '' }} />
              <button type="button" onClick={send} disabled={busy || body.trim().length < 3}
                className="btn btn-primary flex items-center justify-center gap-2 disabled:opacity-50">
                <Send size={16} aria-hidden="true" />{busy ? 'Отправляю…' : 'Отправить'}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 overflow-y-auto px-4 py-3">
              {mine.isLoading && <p className="text-[13px] text-surface-400">Загружаю…</p>}
              {mine.data && mine.data.length === 0 && (
                <p className="text-[13px] text-surface-400">Вы ещё ничего не отправляли. Любая мелочь, которая мешает, — пишите.</p>
              )}
              {(mine.data ?? []).map((f: FeedbackItem) => (
                <div key={f.id} className="rounded-xl border border-surface-700 px-3 py-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[12px] text-surface-400">{new Date(f.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</span>
                    <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_TONE[f.status])}>{FEEDBACK_STATUS_LABEL[f.status] ?? f.status}</span>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-line text-[13px] text-surface-100">{f.text}</p>
                  {f.ownerNote && <p className="mt-1.5 text-[12px] text-amber-200">Ответ: {f.ownerNote}</p>}
                </div>
              ))}
            </div>
          )}

          {isOwner && (
            <div className="flex gap-4 border-t border-surface-700 px-4 py-2.5 text-[13px]">
              <Link to="/crm-feedback" onClick={() => setOpen(false)} className="text-primary-300 hover:text-primary-200">
                Все отзывы{counts.data?.feedbackNew ? ` · новых ${counts.data.feedbackNew}` : ''}
              </Link>
              <Link to="/crm-errors" onClick={() => setOpen(false)} className="text-primary-300 hover:text-primary-200">
                Ошибки{counts.data?.errorsOpen ? ` · ${counts.data.errorsOpen}` : ''}
              </Link>
            </div>
          )}
        </div>
      )}
    </>,
    document.body,
  )
}
