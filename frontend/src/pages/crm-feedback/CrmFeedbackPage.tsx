import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { AlertTriangle, Bug, Check, ChevronDown, Copy, HelpCircle, Image as ImageIcon, Lightbulb, RotateCcw } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo, ROLE_LABELS } from '@/lib/permissions'
import { FEEDBACK_STATUS_LABEL } from '@/components/feedback/FeedbackButton'
import {
  crmFeedbackApi, crmKeys, type CrmErrorItem, type FeedbackItem, type FeedbackStatus,
} from '@/services/crmFeedback.api'

/**
 * «Заявки о CRM» (решение владельца 03.12.2026): что пишут сотрудники через
 * кнопку «Сообщить о проблеме или идее» и журнал ошибок сайта и сервера.
 * Владелец раз в день разбирает: берёт в работу, отмечает «Сделано», отвечает,
 * копирует пачку для Claude одной кнопкой. Только основатель.
 * Тексты и разметка — по ux-copy, аудиту доступности и Modern Web Guidance:
 * переключатель «Заявки / Ошибки» — ссылки (это разные адреса, не вкладки),
 * ответ сотруднику — форма с подписью (Enter отправляет без своего кода).
 */

const roleLabel = (r?: string | null) => (r ? ROLE_LABELS[r] ?? r : '')

const KIND_META: Record<string, { label: string; icon: typeof Bug; tone: string }> = {
  bug: { label: 'Ошибка', icon: Bug, tone: 'text-red-300' },
  idea: { label: 'Идея', icon: Lightbulb, tone: 'text-amber-300' },
  question: { label: 'Вопрос', icon: HelpCircle, tone: 'text-sky-300' },
}

/** Фильтры списка с числами (03.12.2026): владелец видит, сколько прислали
 *  и сколько уже сделано. */
const FEEDBACK_FILTERS: Array<{ key: string; label: string }> = [
  { key: 'all', label: 'Все' },
  { key: 'new', label: 'Новые' },
  { key: 'accepted', label: 'В работе' },
  { key: 'done', label: 'Сделано' },
  { key: 'rejected', label: 'Отклонено' },
]

const STATUS_PILL: Record<string, string> = {
  new: 'bg-primary-500/15 text-primary-200',
  accepted: 'bg-amber-500/15 text-amber-300',
  done: 'bg-emerald-500/15 text-emerald-300',
  rejected: 'bg-surface-600/40 text-surface-300',
}

/** «ждёт 3 дн.» для открытых, «сделано 5 дек.» для закрытых. */
export function feedbackAge(f: FeedbackItem, now = Date.now()): string {
  if (f.status === 'done' || f.status === 'rejected') {
    const d = f.resolvedAt ? new Date(f.resolvedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : ''
    return `${f.status === 'done' ? 'сделано' : 'отклонено'}${d ? ` ${d}` : ''}`
  }
  // Календарные дни, а не полные сутки: вчерашняя заявка в 18:00 утром
  // показывалась «сегодня».
  const startOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((startOf(now) - startOf(new Date(f.createdAt).getTime())) / 86_400_000)
  return days <= 0 ? 'сегодня' : days === 1 ? 'вчера' : `ждёт ${days} дн.`
}

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

/** Пачка отзывов текстом — вставить в чат с Claude. */
export function feedbackForClaude(items: FeedbackItem[]): string {
  const lines = [`Заявки сотрудников о CRM (${items.length}):`, '']
  items.forEach((f, i) => {
    const c = f.context || {}
    lines.push(`${i + 1}. [${KIND_META[f.kind]?.label ?? f.kind}] ${f.userName ?? 'Сотрудник'}${f.userRole ? ` (${roleLabel(f.userRole)})` : ''}, ${when(f.createdAt)}, статус: ${FEEDBACK_STATUS_LABEL[f.status] ?? f.status}`)
    lines.push(`   Текст: ${f.text.replace(/\s+/g, ' ').trim()}`)
    const where = [c.path ? `${c.path}${c.search ?? ''}` : null, c.heading || c.title, c.modal ? `окно «${c.modal}»` : null].filter(Boolean)
    if (where.length) lines.push(`   Где: ${where.join(' · ')}`)
    if (c.recentPaths?.length) lines.push(`   До этого: ${c.recentPaths.slice(-4).map(p => p.path).join(' → ')}`)
    if (c.viewport) lines.push(`   Экран: ${c.viewport.w}×${c.viewport.h}${c.viewport.w < 993 ? ' (телефон/планшет)' : ''}`)
    if (c.recentErrors?.length) lines.push(`   Ошибки на сайте перед этим: ${c.recentErrors.join(' | ')}`)
    if (f.hasImage) lines.push('   Есть скриншот (в CRM, «Заявки о CRM»).')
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
    <div className="flex flex-col gap-2.5 border-t border-surface-700 px-4 pb-4 pt-3">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-surface-400">
        <span className={clsx('inline-flex items-center gap-1 font-medium', meta.tone)}><meta.icon size={14} aria-hidden="true" />{meta.label}</span>
        <span className="text-surface-200">{item.userName ?? 'Сотрудник'}</span>
        {item.userRole && <span>{roleLabel(item.userRole)}</span>}
        <span>{when(item.createdAt)}</span>
      </p>
      <p className="whitespace-pre-line text-[14px] leading-relaxed text-surface-50">{item.text}</p>
      <div className="flex flex-col gap-0.5 text-[12px] text-surface-400">
        {c.path && (
          <span>
            Страница:{' '}
            <button type="button" className="text-primary-300 hover:underline" onClick={() => navigate(`${c.path}${c.search ?? ''}`)}>
              {c.heading || c.title || c.path}
            </button>
            {c.modal ? `, окно «${c.modal}»` : ''}
            {c.viewport ? `, экран ${c.viewport.w}×${c.viewport.h}${c.viewport.w < 993 ? ' (телефон)' : ''}` : ''}
          </span>
        )}
        {!!c.recentPaths?.length && <span>До этого: {c.recentPaths.slice(-4).map(p => p.path).join(' → ')}</span>}
        {!!c.recentErrors?.length && <span className="text-red-300">Ошибки перед этим: {c.recentErrors.join(' | ')}</span>}
      </div>
      {item.hasImage && (img
        ? <a href={img} target="_blank" rel="noreferrer"><img src={img} alt="Скриншот сотрудника" className="max-h-72 rounded-lg border border-surface-700" /></a>
        : <button type="button" onClick={showImage} className="flex w-fit items-center gap-1.5 text-[13px] text-primary-300 hover:text-primary-200"><ImageIcon size={15} aria-hidden="true" />Показать скриншот</button>)}
      <form className="flex flex-col gap-1" onSubmit={e => { e.preventDefault(); if (note !== (item.ownerNote ?? '')) void save({ ownerNote: note }, 'Ответ отправлен сотруднику') }}>
        <label htmlFor={`note-${item.id}`} className="text-[13px] text-surface-300">Ответ сотруднику</label>
        <div className="flex flex-wrap items-center gap-2">
          <input id={`note-${item.id}`} name="ownerNote" className="input min-w-[200px] flex-1 text-base lg:text-[14px]" value={note} maxLength={2000}
            placeholder="Он увидит ответ в «Мои заявки» и получит уведомление" onChange={e => setNote(e.target.value)} />
          {note !== (item.ownerNote ?? '') && (
            <button type="submit" className="btn btn-secondary min-h-[40px] text-[13px]" disabled={busy}>Отправить ответ</button>
          )}
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        {item.status !== 'accepted' && item.status !== 'done' && (
          <button type="button" className="btn btn-secondary text-[13px]" disabled={busy} onClick={() => save({ status: 'accepted' }, 'Взято в работу')}>Взять в работу</button>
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
      <p className="text-[12px] text-surface-400">Сотрудник получит уведомление в CRM и в Telegram, когда вы смените статус или ответите.</p>
    </div>
  )
}

/** Строка списка: кто, что, статус, сколько ждёт; нажатие — подробности. */
function FeedbackRow({ item }: { item: FeedbackItem }) {
  const [open, setOpen] = useState(false)
  const meta = KIND_META[item.kind] ?? KIND_META.idea
  return (
    <li className="card overflow-hidden p-0">
      <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-700/40">
        <meta.icon size={16} className={clsx('shrink-0', meta.tone)} aria-label={meta.label} />
        <span className="w-28 shrink-0 truncate text-[13px] text-surface-200 sm:w-36">{item.userName ?? 'Сотрудник'}</span>
        <span className="min-w-0 flex-1 truncate text-[14px] text-surface-50">{item.text}</span>
        <span className="hidden shrink-0 text-[12px] text-surface-400 sm:inline">{feedbackAge(item)}</span>
        <span className={clsx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_PILL[item.status])}>{FEEDBACK_STATUS_LABEL[item.status] ?? item.status}</span>
        <ChevronDown size={16} className={clsx('shrink-0 text-surface-400 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <FeedbackCard item={item} />}
    </li>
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
        <span className="ml-auto text-surface-400">{item.count > 1 ? `${item.count} раз, ` : ''}последняя {when(item.lastAt)}</span>
      </header>
      <p className="break-words font-mono text-[13px] text-surface-50">{item.message}</p>
      <div className="text-[12px] text-surface-400">
        Впервые {when(item.firstAt)}{item.userName ? `, ${item.userName}` : ''}{item.notifiedAt ? '. Сообщено в Telegram' : ''}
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
  const [fStatus, setFStatus] = useState('all')
  const [person, setPerson] = useState('')
  const [eStatus, setEStatus] = useState<'open' | 'resolved' | 'all'>('open')
  const allowed = canSeeCeo(user)

  const counts = useQuery({ queryKey: crmKeys.counts, queryFn: crmFeedbackApi.counts, enabled: allowed })
  // Все отзывы разом (до 500) — числа по статусам и фильтры считаются здесь.
  const feedback = useQuery({
    queryKey: crmKeys.feedback('all'),
    queryFn: () => crmFeedbackApi.list('all'),
    enabled: allowed && tab === 'feedback',
  })
  const errors = useQuery({
    queryKey: crmKeys.errors(eStatus),
    queryFn: () => crmFeedbackApi.errors(eStatus),
    enabled: allowed && tab === 'errors',
  })
  const people = useMemo(() => [...new Set((feedback.data ?? []).map(f => f.userName || 'Сотрудник'))].sort((a, b) => a.localeCompare(b, 'ru')), [feedback.data])
  const byPerson = useMemo(() => (feedback.data ?? []).filter(f => !person || (f.userName || 'Сотрудник') === person), [feedback.data, person])
  const statusCount = useMemo(() => {
    const c: Record<string, number> = { all: byPerson.length, new: 0, accepted: 0, done: 0, rejected: 0 }
    for (const f of byPerson) c[f.status] = (c[f.status] ?? 0) + 1
    return c
  }, [byPerson])
  const feedbackItems = useMemo(() => byPerson.filter(f => fStatus === 'all' || f.status === fStatus), [byPerson, fStatus])
  const errorItems = useMemo(() => errors.data ?? [], [errors.data])

  if (!allowed) {
    return <div className="card p-6 text-surface-300">Заявки и журнал ошибок видит только основатель.</div>
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-semibold text-surface-50">Заявки о CRM</h1>
        <p className="mt-1 text-[14px] text-surface-400">
          Что пишут сотрудники через кнопку справа внизу и какие ошибки случились на сайте и сервере.
        </p>
      </div>

      <nav aria-label="Разделы" className="flex gap-1 border-b border-surface-700">
        <Link to="/crm-feedback" aria-current={tab === 'feedback' ? 'page' : undefined}
          className={clsx('-mb-px border-b-2 px-3 py-2.5 text-[14px] font-medium', tab === 'feedback' ? 'border-primary-300 text-surface-50' : 'border-transparent text-surface-400 hover:text-surface-100')}>
          Заявки{counts.data?.feedbackNew ? ` (новых ${counts.data.feedbackNew})` : ''}
        </Link>
        <Link to="/crm-errors" aria-current={tab === 'errors' ? 'page' : undefined}
          className={clsx('-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[14px] font-medium', tab === 'errors' ? 'border-primary-300 text-surface-50' : 'border-transparent text-surface-400 hover:text-surface-100')}>
          <AlertTriangle size={15} aria-hidden="true" />Ошибки{counts.data?.errorsOpen ? ` (${counts.data.errorsOpen})` : ''}
        </Link>
      </nav>

      {tab === 'feedback' ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-label="Статусы">
            {FEEDBACK_FILTERS.map(f => (
              <button key={f.key} type="button" onClick={() => setFStatus(f.key)} aria-pressed={fStatus === f.key}
                className={clsx('flex flex-col items-start rounded-xl px-3 py-2 text-left',
                  fStatus === f.key ? 'border-2 border-primary-300 bg-primary-500/10' : 'border border-surface-600 hover:border-surface-400')}>
                <span className="text-[12px] text-surface-400">{f.label}</span>
                <b className="text-[20px] leading-tight text-surface-50">{statusCount[f.key] ?? 0}</b>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto text-[13px]" value={person} onChange={e => setPerson(e.target.value)} aria-label="Сотрудник">
              <option value="">Все сотрудники</option>
              {people.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            {feedbackItems.length > 0 && (
              <button type="button" className="btn btn-secondary ml-auto flex items-center gap-1.5 text-[13px]"
                onClick={() => copy(feedbackForClaude(feedbackItems), `Скопировано: ${feedbackItems.length} — вставьте в чат с Claude`)}>
                <Copy size={14} aria-hidden="true" />Скопировать для Claude
              </button>
            )}
          </div>
          {feedback.isLoading && <p className="text-surface-400">Загружаю…</p>}
          {feedback.isError && <p className="text-red-300">Заявки не загрузились. Обновите страницу.</p>}
          {feedback.data && feedbackItems.length === 0 && (
            <div className="card p-6 text-surface-300">{fStatus === 'all' && !person ? 'Заявок пока нет. Когда сотрудник нажмёт кнопку справа внизу и напишет, заявка появится здесь.' : 'С такими условиями заявок нет.'}</div>
          )}
          {feedbackItems.length > 0 && <ul className="flex flex-col gap-2">{feedbackItems.map(f => <FeedbackRow key={f.id} item={f} />)}</ul>}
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
            О каждой новой ошибке приходит сообщение в Telegram, не больше 10 в час. Повторы одной ошибки считаются здесь.
          </p>
          {errors.isLoading && <p className="text-surface-400">Загружаю…</p>}
          {errors.isError && <p className="text-red-300">Журнал не загрузился. Обновите страницу.</p>}
          {errors.data && errorItems.length === 0 && <div className="card p-6 text-surface-300">{eStatus === 'open' ? 'Открытых ошибок нет.' : 'Здесь пусто.'}</div>}
          {errorItems.map(e => <ErrorCard key={e.id} item={e} />)}
        </>
      )}
    </div>
  )
}
