import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { AlertTriangle, Bug, Check, Copy, HelpCircle, Image as ImageIcon, Lightbulb, RotateCcw } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { FEEDBACK_STATUS_LABEL } from '@/components/feedback/FeedbackButton'
import {
  crmFeedbackApi, crmKeys, type CrmErrorItem, type FeedbackItem, type FeedbackStatus,
} from '@/services/crmFeedback.api'

/**
 * «Отзывы о CRM» (решение владельца 03.12.2026): что пишут сотрудники через
 * кнопку «Сообщить о проблеме» и журнал ошибок сайта и сервера. Владелец
 * раз в день разбирает: принимает, отмечает «Сделано», копирует пачку для
 * Claude одной кнопкой. Только основатель (как «Кабинет CEO»).
 */

const KIND_META: Record<string, { label: string; icon: typeof Bug; tone: string }> = {
  bug: { label: 'Ошибка', icon: Bug, tone: 'text-red-300' },
  idea: { label: 'Идея', icon: Lightbulb, tone: 'text-amber-300' },
  question: { label: 'Вопрос', icon: HelpCircle, tone: 'text-sky-300' },
}

const FEEDBACK_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'new', label: 'Новые' },
  { key: 'accepted', label: 'Приняты' },
  { key: 'done', label: 'Сделано' },
  { key: 'rejected', label: 'Отклонены' },
  { key: 'all', label: 'Все' },
]

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

/** Пачка отзывов текстом — вставить в чат с Claude. */
export function feedbackForClaude(items: FeedbackItem[]): string {
  const lines = [`Отзывы сотрудников о CRM (${items.length}):`, '']
  items.forEach((f, i) => {
    const c = f.context || {}
    lines.push(`${i + 1}. [${KIND_META[f.kind]?.label ?? f.kind}] ${f.userName ?? 'Сотрудник'}${f.userRole ? ` (${f.userRole})` : ''} · ${when(f.createdAt)}`)
    lines.push(`   Текст: ${f.text.replace(/\s+/g, ' ').trim()}`)
    const where = [c.path ? `${c.path}${c.search ?? ''}` : null, c.heading || c.title, c.modal ? `окно «${c.modal}»` : null].filter(Boolean)
    if (where.length) lines.push(`   Где: ${where.join(' · ')}`)
    if (c.recentPaths?.length) lines.push(`   До этого: ${c.recentPaths.slice(-4).map(p => p.path).join(' → ')}`)
    if (c.viewport) lines.push(`   Экран: ${c.viewport.w}×${c.viewport.h}${c.viewport.w < 993 ? ' (телефон/планшет)' : ''}`)
    if (c.recentErrors?.length) lines.push(`   Ошибки на сайте перед этим: ${c.recentErrors.join(' | ')}`)
    if (f.hasImage) lines.push('   Есть скриншот (в CRM, «Отзывы о CRM»).')
    if (f.ownerNote) lines.push(`   Моя заметка: ${f.ownerNote}`)
    lines.push('')
  })
  return lines.join('\n')
}

export function errorsForClaude(items: CrmErrorItem[]): string {
  const lines = [`Ошибки CRM (${items.length}):`, '']
  items.forEach((e, i) => {
    lines.push(`${i + 1}. ${e.source === 'server' ? 'Сервер' : 'Сайт'} · ${e.method ? `${e.method} ` : ''}${e.path ?? ''}${e.status ? ` · ${e.status}` : ''} · ×${e.count} · последняя ${when(e.lastAt)}`)
    lines.push(`   ${e.message}`)
    if (e.stack) lines.push(`   ${e.stack.split('\n').slice(0, 4).join(' | ')}`)
    lines.push('')
  })
  return lines.join('\n')
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done)
  } catch {
    toast.error('Не удалось скопировать — браузер не дал доступ к буферу')
  }
}

function FeedbackCard({ item }: { item: FeedbackItem }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [note, setNote] = useState(item.ownerNote ?? '')
  const [img, setImg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const meta = KIND_META[item.kind] ?? KIND_META.idea
  const c = item.context || {}

  async function save(body: { status?: FeedbackStatus; ownerNote?: string }, done: string) {
    if (busy) return
    setBusy(true)
    try {
      await crmFeedbackApi.update(item.id, body)
      toast.success(done)
      qc.invalidateQueries({ queryKey: crmKeys.all })
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  async function showImage() {
    try { setImg(await crmFeedbackApi.image(item.id)) }
    catch { toast.error('Скриншот не загрузился') }
  }

  return (
    <article className="card flex flex-col gap-2.5 p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className={clsx('flex items-center gap-1 font-medium', meta.tone)}><meta.icon size={15} aria-hidden="true" />{meta.label}</span>
        <b className="text-surface-100">{item.userName ?? 'Сотрудник'}</b>
        <span className="text-surface-400">{when(item.createdAt)}</span>
        <span className="ml-auto rounded-full bg-surface-700 px-2 py-0.5 text-[11px] text-surface-200">{FEEDBACK_STATUS_LABEL[item.status] ?? item.status}</span>
      </header>
      <p className="whitespace-pre-line text-[14px] leading-relaxed text-surface-50">{item.text}</p>
      <div className="flex flex-col gap-0.5 text-[12px] text-surface-400">
        {c.path && (
          <span>
            Где:{' '}
            <button type="button" className="text-primary-300 hover:underline" onClick={() => navigate(`${c.path}${c.search ?? ''}`)}>
              {c.heading || c.title || c.path}
            </button>
            {c.modal ? ` · окно «${c.modal}»` : ''}
            {c.viewport ? ` · экран ${c.viewport.w}×${c.viewport.h}` : ''}
          </span>
        )}
        {!!c.recentPaths?.length && <span>До этого: {c.recentPaths.slice(-4).map(p => p.path).join(' → ')}</span>}
        {!!c.recentErrors?.length && <span className="text-red-300">Ошибки перед этим: {c.recentErrors.join(' | ')}</span>}
      </div>
      {item.hasImage && (img
        ? <a href={img} target="_blank" rel="noreferrer"><img src={img} alt="Скриншот сотрудника" className="max-h-72 rounded-lg border border-surface-700" /></a>
        : <button type="button" onClick={showImage} className="flex w-fit items-center gap-1.5 text-[13px] text-primary-300 hover:text-primary-200"><ImageIcon size={15} aria-hidden="true" />Показать скриншот</button>)}
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-[200px] flex-1 text-[13px]" value={note} maxLength={2000}
          placeholder="Ответ сотруднику (он увидит его в «Мои отзывы»)" onChange={e => setNote(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && note !== (item.ownerNote ?? '')) void save({ ownerNote: note }, 'Ответ сохранён') }} />
        {note !== (item.ownerNote ?? '') && (
          <button type="button" className="btn btn-secondary text-[13px]" disabled={busy} onClick={() => save({ ownerNote: note }, 'Ответ сохранён')}>Сохранить</button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {item.status !== 'accepted' && item.status !== 'done' && (
          <button type="button" className="btn btn-secondary text-[13px]" disabled={busy} onClick={() => save({ status: 'accepted' }, 'Принято в работу')}>Принять</button>
        )}
        {item.status !== 'done' && (
          <button type="button" className="btn btn-primary text-[13px]" disabled={busy} onClick={() => save({ status: 'done' }, 'Отмечено: сделано')}><Check size={14} className="mr-1 inline" aria-hidden="true" />Сделано</button>
        )}
        {item.status !== 'rejected' && item.status !== 'done' && (
          <button type="button" className="btn btn-ghost text-[13px]" disabled={busy} onClick={() => save({ status: 'rejected' }, 'Отклонено')}>Отклонить</button>
        )}
        {(item.status === 'done' || item.status === 'rejected') && (
          <button type="button" className="btn btn-ghost text-[13px]" disabled={busy} onClick={() => save({ status: 'new' }, 'Снова новый')}><RotateCcw size={14} className="mr-1 inline" aria-hidden="true" />Вернуть в новые</button>
        )}
      </div>
    </article>
  )
}

function ErrorCard({ item }: { item: CrmErrorItem }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function resolve(resolved: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await crmFeedbackApi.resolveError(item.id, resolved)
      toast.success(resolved ? 'Отмечено: решено' : 'Снова открыта')
      qc.invalidateQueries({ queryKey: crmKeys.all })
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="card flex flex-col gap-2 p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span className={clsx('font-medium', item.source === 'server' ? 'text-red-300' : 'text-amber-300')}>
          {item.source === 'server' ? 'Сервер' : 'Сайт'}
        </span>
        <span className="font-mono text-surface-200">{item.method ? `${item.method} ` : ''}{item.path}{item.status ? ` · ${item.status}` : ''}</span>
        <span className="ml-auto text-surface-400">×{item.count} · последняя {when(item.lastAt)}</span>
      </header>
      <p className="break-words font-mono text-[13px] text-surface-50">{item.message}</p>
      <div className="text-[12px] text-surface-400">
        Впервые {when(item.firstAt)}{item.userName ? ` · ${item.userName}` : ''}{item.notifiedAt ? ' · сообщено в Telegram' : ''}
      </div>
      {item.stack && (
        <div>
          <button type="button" className="text-[12px] text-primary-300 hover:underline" onClick={() => setOpen(v => !v)}>
            {open ? 'Скрыть подробности' : 'Подробности'}
          </button>
          {open && <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-900 p-3 text-[11px] leading-snug text-surface-300">{item.stack}</pre>}
        </div>
      )}
      <div>
        {item.resolvedAt
          ? <button type="button" className="btn btn-ghost text-[13px]" disabled={busy} onClick={() => resolve(false)}>Открыть снова</button>
          : <button type="button" className="btn btn-secondary text-[13px]" disabled={busy} onClick={() => resolve(true)}><Check size={14} className="mr-1 inline" aria-hidden="true" />Решено</button>}
      </div>
    </article>
  )
}

export default function CrmFeedbackPage() {
  const location = useLocation()
  const user = useAuthStore(s => s.user)
  const tab: 'feedback' | 'errors' = location.pathname.startsWith('/crm-errors') ? 'errors' : 'feedback'
  const [fStatus, setFStatus] = useState('new')
  const [eStatus, setEStatus] = useState<'open' | 'resolved' | 'all'>('open')
  const allowed = canSeeCeo(user)

  const counts = useQuery({ queryKey: crmKeys.counts, queryFn: crmFeedbackApi.counts, enabled: allowed })
  const feedback = useQuery({
    queryKey: crmKeys.feedback(fStatus),
    queryFn: () => crmFeedbackApi.list(fStatus),
    enabled: allowed && tab === 'feedback',
  })
  const errors = useQuery({
    queryKey: crmKeys.errors(eStatus),
    queryFn: () => crmFeedbackApi.errors(eStatus),
    enabled: allowed && tab === 'errors',
  })
  const feedbackItems = useMemo(() => feedback.data ?? [], [feedback.data])
  const errorItems = useMemo(() => errors.data ?? [], [errors.data])

  if (!allowed) {
    return <div className="card p-6 text-surface-300">Отзывы и журнал ошибок видит только основатель.</div>
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-surface-50">Отзывы о CRM</h1>
        <p className="mt-1 text-[14px] text-surface-400">
          Что пишут сотрудники через кнопку справа внизу и какие ошибки случились на сайте и сервере.
        </p>
      </div>

      <div className="flex gap-1" role="tablist">
        <Link to="/crm-feedback" role="tab" aria-selected={tab === 'feedback'}
          className={clsx('rounded-lg px-3 py-2 text-[14px] font-medium', tab === 'feedback' ? 'bg-surface-700 text-surface-50' : 'text-surface-400 hover:text-surface-100')}>
          Отзывы{counts.data?.feedbackNew ? ` · ${counts.data.feedbackNew} новых` : ''}
        </Link>
        <Link to="/crm-errors" role="tab" aria-selected={tab === 'errors'}
          className={clsx('flex items-center gap-1.5 rounded-lg px-3 py-2 text-[14px] font-medium', tab === 'errors' ? 'bg-surface-700 text-surface-50' : 'text-surface-400 hover:text-surface-100')}>
          <AlertTriangle size={15} aria-hidden="true" />Ошибки{counts.data?.errorsOpen ? ` · ${counts.data.errorsOpen}` : ''}
        </Link>
      </div>

      {tab === 'feedback' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {FEEDBACK_FILTERS.map(f => (
              <button key={f.key} type="button" onClick={() => setFStatus(f.key)}
                className={clsx('rounded-full border px-3 py-1 text-[13px]', fStatus === f.key ? 'border-primary-400 bg-primary-500/15 text-primary-200' : 'border-surface-700 text-surface-300 hover:border-surface-500')}>
                {f.label}
              </button>
            ))}
            {feedbackItems.length > 0 && (
              <button type="button" className="btn btn-secondary ml-auto flex items-center gap-1.5 text-[13px]"
                onClick={() => copy(feedbackForClaude(feedbackItems), `Скопировано: ${feedbackItems.length} — вставьте в чат с Claude`)}>
                <Copy size={14} aria-hidden="true" />Скопировать для Claude
              </button>
            )}
          </div>
          {feedback.isLoading && <p className="text-surface-400">Загружаю…</p>}
          {feedback.isError && <p className="text-red-300">Не удалось загрузить отзывы.</p>}
          {feedback.data && feedbackItems.length === 0 && <div className="card p-6 text-surface-400">Здесь пока пусто.</div>}
          {feedbackItems.map(f => <FeedbackCard key={f.id} item={f} />)}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {([['open', 'Открытые'], ['resolved', 'Решённые'], ['all', 'Все']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setEStatus(k)}
                className={clsx('rounded-full border px-3 py-1 text-[13px]', eStatus === k ? 'border-primary-400 bg-primary-500/15 text-primary-200' : 'border-surface-700 text-surface-300 hover:border-surface-500')}>
                {label}
              </button>
            ))}
            {errorItems.length > 0 && (
              <button type="button" className="btn btn-secondary ml-auto flex items-center gap-1.5 text-[13px]"
                onClick={() => copy(errorsForClaude(errorItems), `Скопировано: ${errorItems.length} — вставьте в чат с Claude`)}>
                <Copy size={14} aria-hidden="true" />Скопировать для Claude
              </button>
            )}
          </div>
          <p className="text-[13px] text-surface-400">
            О каждой новой ошибке приходит сообщение в Telegram (не больше 10 в час). Повторы считаются здесь — «×N».
          </p>
          {errors.isLoading && <p className="text-surface-400">Загружаю…</p>}
          {errors.isError && <p className="text-red-300">Не удалось загрузить журнал.</p>}
          {errors.data && errorItems.length === 0 && <div className="card p-6 text-surface-400">Ошибок нет.</div>}
          {errorItems.map(e => <ErrorCard key={e.id} item={e} />)}
        </>
      )}
    </div>
  )
}
