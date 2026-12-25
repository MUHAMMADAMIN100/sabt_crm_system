import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import toast from 'react-hot-toast'
import { Bot, Check, ChevronDown, ChevronLeft, MessageCircle, MoreHorizontal, Phone, X } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui'
import { FUNNEL_STAGES, isActive, normalizeStatus, stageMeta } from '@/lib/salesStages'
import { useAuthStore } from '@/store/auth.store'
import type { LeadStatus, SalesLead } from '@/types/sales'
import ResultSheet from '../ResultSheet'
import LostReasonModal from '../LostReasonModal'
import HandoffModal from '../HandoffModal'
import { ClientForm } from '../ClientForm'
import { afterLeadChange, useIsDesktop, useLeadUpdate } from '../salesHooks'
import { errorText, formatAt, formatMoney, nextUpcomingActionOf, phoneHref } from '../leadUtils'
import { BASE_FEATURES, canWorkLeadIn, leadApiOf, leadHref, useLeadBase } from '../leadBase'
import OwnerControl, { canTransferLeadIn } from './OwnerControl'
import { meetingNeedsResult, useLeadDirectChat } from './LeadActions'
import LeadDeal from './LeadDeal'
import LeadContacts from './LeadContacts'
import LeadHistory from './LeadHistory'

/** Пять этапов полосы (без «Выиграно» — он виден как заполненная полоса). */
const BAR_STAGES = FUNNEL_STAGES.slice(0, 5)

const KIND_WORD = { meeting: 'Встреча', callback: 'Перезвонить', step: 'Шаг' } as const

type Sheet = 'result' | 'lost' | 'handoff' | 'form' | 'transfer' | 'delete' | null
type MenuItem = { key: string; label: string; danger?: boolean; onSelect: () => void }

const QUIET_BADGE = 'inline-flex items-center gap-1 rounded-md bg-surface-200 px-2 py-0.5 text-[11px] font-semibold text-surface-700 dark:bg-surface-700 dark:text-surface-200'

/**
 * Карточка клиента у менеджера продаж (решение владельца 25.12.2026, макет
 * «Станет: карточка клиента», docs: CARD_SPEC). Менеджер делает одно и то же:
 * связалась → отметила, что было → следующий шаг. Поэтому вместо четырёх
 * кнопок действий, лесенки этапов и блока шага — одна главная кнопка
 * «Записать итог»; этап и следующий шаг ставятся сами по итогу. Лесенка
 * только показывает этап. Редкое — в меню «⋯»: передать коллеге, пауза,
 * сменить этап (исправить руками), изменить данные, проиграно, удалить.
 * Ничего красного и жёлтого: прошедший или пустой шаг — «Не определено».
 * У основателя и руководителей — прежняя карточка (LeadDrawer).
 */
export default function SalesLeadCard({ lead, titleId, onClose }: {
  lead: SalesLead
  titleId: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const me = useAuthStore(s => s.user)
  const base = useLeadBase()
  const features = BASE_FEATURES[base]
  const desktop = useIsDesktop()
  const update = useLeadUpdate()
  const chat = useLeadDirectChat(lead)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [resultKind, setResultKind] = useState<'call' | 'meeting' | undefined>(undefined)
  const [menu, setMenu] = useState<null | 'main' | 'stage'>(null)
  const [more, setMore] = useState(false)
  const menuBtn = useRef<HTMLButtonElement>(null)
  const menuBox = useRef<HTMLDivElement>(null)

  const canAct = canWorkLeadIn(base, me, lead)
  const status = normalizeStatus(lead.status)
  const handoffAt = lead.handoffAt ? new Date(lead.handoffAt) : null
  const handedOff = !!handoffAt && !isNaN(handoffAt.getTime())
  const working = canAct && isActive(status) && !handedOff
  const meta = [lead.sphere, lead.leadSource].filter(Boolean).join(' · ')
  const phone = (lead.contactPhone || '').trim()
  const waDigits = phone.replace(/\D/g, '')
  const closeSheet = () => setSheet(null)

  const remove = useMutation({
    mutationFn: () => leadApiOf(base).remove(lead.id),
    onSuccess: () => { afterLeadChange(qc, null, base); toast.success('Лид удалён'); onClose() },
    onError: (e: any) => toast.error(errorText(e, 'Не удалось удалить')),
  })

  // Пока этап или пауза сохраняются — пункты меню недоступны, чтобы второй
  // щелчок не ушёл следом (замечание проверки 25.12.2026).
  const busy = update.isPending
  const setStage = (s: LeadStatus) => update.mutate(
    { id: lead.id, data: { status: s } },
    { onSuccess: () => toast.success(`Этап: ${stageMeta(s).label}`) },
  )
  const toggleHold = () => update.mutate(
    { id: lead.id, data: { onHold: !lead.onHold } },
    { onSuccess: saved => toast.success(saved.onHold ? 'Лид на паузе' : 'Пауза снята') },
  )
  const pickStage = (s: LeadStatus) => {
    setMenu(null)
    if (s === status) return
    // «Выиграно» в WeBrand — через «Передать в работу»: команде нужны данные
    // о продаже. В базе Samad передачи нет — сразу этап.
    if (s === 'won' && features.handoff && !handedOff) { setSheet('handoff'); return }
    setStage(s)
  }

  // «Изменить данные»: «Выиграно» из формы — тоже через «Передать в работу».
  const submitForm = async (data: Partial<SalesLead>) => {
    const wantsWon = features.handoff && data.status === 'won' && status !== 'won' && !lead.handoffAt
    const payload = { ...data }
    if (wantsWon) delete payload.status
    await update.mutateAsync({ id: lead.id, data: payload })
    toast.success('Сохранено')
    setSheet(wantsWon ? 'handoff' : null)
  }

  const openResult = (kind?: 'call' | 'meeting') => {
    // Встреча сегодня или прошла без итога — окно сразу про встречу.
    setResultKind(kind ?? (meetingNeedsResult(lead) ? 'meeting' : undefined))
    setSheet('result')
  }
  // Набрали номер — вернулись из разговора, итог звонка уже открыт.
  const onDial = () => { if (working) window.setTimeout(() => openResult('call'), 400) }

  const menuItems: MenuItem[] = []
  if (canAct && canTransferLeadIn(base === 'samad', me, lead)) {
    menuItems.push({ key: 'transfer', label: 'Передать коллеге', onSelect: () => setSheet('transfer') })
  }
  if (canAct && isActive(status) && !handedOff) {
    menuItems.push({ key: 'hold', label: lead.onHold ? 'Снять с паузы' : 'На паузу', onSelect: toggleHold })
  }
  if (canAct && !handedOff) {
    menuItems.push({ key: 'stage', label: 'Сменить этап', onSelect: () => setMenu('stage') })
  }
  if (canAct) menuItems.push({ key: 'edit', label: 'Изменить данные', onSelect: () => setSheet('form') })
  if (canAct && status !== 'lost' && !handedOff) {
    menuItems.push({ key: 'lost', label: 'Проиграно', onSelect: () => setSheet('lost') })
  }
  if (canAct) menuItems.push({ key: 'delete', label: 'Удалить', danger: true, onSelect: () => setSheet('delete') })

  // Меню: щелчок мимо закрывает; при открытии фокус на первом пункте.
  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (menuBox.current?.contains(t) || menuBtn.current?.contains(t)) return
      setMenu(null)
    }
    document.addEventListener('mousedown', onDown)
    const raf = requestAnimationFrame(() => {
      menuBox.current?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus()
    })
    return () => { document.removeEventListener('mousedown', onDown); cancelAnimationFrame(raf) }
  }, [menu])

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // Escape закрывает меню, а не всю карточку.
      e.preventDefault(); e.stopPropagation()
      setMenu(null); menuBtn.current?.focus()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(menuBox.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])
    if (!items.length) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
    items[next]?.focus()
  }

  // Следующий шаг: прошедший или пустой — «Не определено» (без красного).
  const action = nextUpcomingActionOf(lead)
  const stepKnown = action.tone === 'today' || action.tone === 'wait'
  const stepWhat = action.kind ? (action.kind === 'step' && action.text ? action.text : KIND_WORD[action.kind]) : null
  const stepWhen = action.at ? formatAt(action.at) : null

  const stageIdx = status === 'won' ? BAR_STAGES.length : BAR_STAGES.findIndex(s => s.value === status)

  const callLink = (cls: string, withNumber: boolean) => (
    <a href={phoneHref(phone)} onClick={onDial} className={cls}>
      <Phone size={16} aria-hidden="true" />
      <span>Позвонить</span>
      {withNumber && <span className="font-normal text-surface-500 dark:text-surface-400">{phone}</span>}
    </a>
  )

  return (
    <>
      <header className="relative flex shrink-0 items-start gap-1 px-4 pb-3 pt-3 sm:px-5">
        <div className="min-w-0 flex-1 pt-1">
          <h2 id={titleId} className="break-words text-lg font-semibold leading-snug text-surface-900 dark:text-surface-50">{lead.name}</h2>
          {meta && <p className="mt-0.5 text-sm text-surface-500 dark:text-surface-400">{meta}</p>}
        </div>
        {menuItems.length > 0 && (
          <button
            ref={menuBtn}
            type="button"
            onClick={() => setMenu(m => (m ? null : 'main'))}
            aria-label="Действия с клиентом"
            aria-haspopup="menu"
            aria-expanded={!!menu}
            aria-busy={busy || undefined}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700"
          >
            <MoreHorizontal size={18} aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Закрыть карточку" title="Закрыть"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700">
          <X size={18} aria-hidden="true" />
        </button>

        {menu && (
          <div
            ref={menuBox}
            role="menu"
            aria-label={menu === 'stage' ? 'Сменить этап' : 'Действия с клиентом'}
            onKeyDown={onMenuKey}
            className="absolute right-4 top-14 z-20 w-60 rounded-xl border border-surface-200 bg-white p-1.5 shadow-xl dark:border-surface-600 dark:bg-surface-800 sm:right-5"
          >
            {menu === 'main' ? menuItems.map(it => (
              <div key={it.key}>
                {it.danger && <div className="my-1 h-px bg-surface-200 dark:bg-surface-700" aria-hidden="true" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy && (it.key === 'hold' || it.key === 'stage')}
                  onClick={() => { if (it.key !== 'stage') setMenu(null); it.onSelect() }}
                  className={clsx(
                    'flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-sm hover:bg-surface-100 focus:bg-surface-100 focus:outline-none disabled:opacity-50 dark:hover:bg-surface-700 dark:focus:bg-surface-700 max-lg:min-h-[44px]',
                    it.danger ? 'text-red-600 dark:text-red-300' : 'text-surface-800 dark:text-surface-100',
                  )}
                >
                  {it.label}
                </button>
              </div>
            )) : (
              <>
                <button type="button" role="menuitem" onClick={() => setMenu('main')}
                  className="flex min-h-[40px] w-full items-center gap-1.5 rounded-lg px-2 text-left text-sm text-surface-500 hover:bg-surface-100 focus:bg-surface-100 focus:outline-none dark:text-surface-400 dark:hover:bg-surface-700 dark:focus:bg-surface-700 max-lg:min-h-[44px]">
                  <ChevronLeft size={15} aria-hidden="true" /> Назад
                </button>
                {FUNNEL_STAGES.map(s => (
                  <button
                    key={s.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={s.value === status}
                    disabled={busy}
                    onClick={() => pickStage(s.value)}
                    className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 text-left text-sm text-surface-800 hover:bg-surface-100 focus:bg-surface-100 focus:outline-none disabled:opacity-50 dark:text-surface-100 dark:hover:bg-surface-700 dark:focus:bg-surface-700 max-lg:min-h-[44px]"
                  >
                    {s.label}
                    {s.value === status && <Check size={15} aria-hidden="true" className="text-primary-600 dark:text-primary-300" />}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ WebkitOverflowScrolling: 'touch' }}>
        <div className="px-4 pb-4 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={QUIET_BADGE}>{stageMeta(status).label}</span>
            {lead.onHold && <span className={QUIET_BADGE}>На паузе</span>}
            {lead.callRequested && (
              <span className={QUIET_BADGE} title={lead.callRequestedByName ? `Отметил: ${lead.callRequestedByName}` : undefined}>
                <Phone size={11} aria-hidden="true" /> Позвонить
              </span>
            )}
            {lead.fromAi && (
              <span className={QUIET_BADGE} title="Клиент написал в Instagram, ИИ-ассистент взял номер и передал лид">
                <Bot size={11} aria-hidden="true" /> От ИИ из Директа
              </span>
            )}
          </div>
          {sheet === 'transfer'
            ? <OwnerControl lead={lead} me={me} pickOnly onDone={closeSheet} />
            : <OwnerControl lead={lead} me={me} compact />}
          {lead.previousLeadId && (
            <Link to={leadHref(base, lead.previousLeadId)} className="mt-1 inline-flex min-h-[32px] items-center text-[12.5px] font-medium text-primary-700 hover:underline dark:text-primary-300 max-lg:min-h-[44px]">
              Уже был клиентом — прошлый лид
            </Link>
          )}

          {(phone || chat || lead.contactInstagram) && (
            <div className="mt-3">
              {(phone || lead.contactInstagram) && (
                <p className="text-sm text-surface-700 dark:text-surface-200">
                  {[phone, lead.contactInstagram].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {phone && (desktop || !working) && callLink('btn-secondary min-h-[40px] max-lg:min-h-[44px]', false)}
                {waDigits.length >= 7 && (
                  <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-[40px] max-lg:min-h-[44px]">
                    <MessageCircle size={16} aria-hidden="true" /> WhatsApp
                  </a>
                )}
                {chat && (
                  <Link to={`/direct?c=${encodeURIComponent(chat.id)}`} className="btn-secondary min-h-[40px] max-lg:min-h-[44px]">
                    <MessageCircle size={16} aria-hidden="true" /> Директ
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>

        {handedOff && (
          <div className="mx-4 mb-4 rounded-lg border border-green-300 bg-green-50 px-3 py-2.5 text-sm text-green-900 dark:border-green-800/60 dark:bg-green-900/25 dark:text-green-200 sm:mx-5">
            <p className="font-semibold">Передано в работу {format(handoffAt!, 'd MMMM yyyy', { locale: ru })}</p>
            {lead.handoffData && (
              <p className="mt-0.5 text-[13px] opacity-90">
                {[lead.handoffData.product, lead.handoffData.amount ? formatMoney(lead.handoffData.amount) : null].filter(Boolean).join(' · ')}
              </p>
            )}
            {lead.projectId ? (
              <Link to={`/projects/${lead.projectId}`} className="mt-1 inline-flex min-h-[36px] items-center font-medium underline underline-offset-2 hover:no-underline">
                Открыть проект
              </Link>
            ) : (
              <p className="mt-1 text-[13px]">Проект создаётся</p>
            )}
          </div>
        )}

        {isActive(status) && !handedOff && (
          <section aria-label="Следующий шаг" className="mx-4 mb-4 rounded-xl border border-surface-200 bg-white p-3.5 dark:border-surface-700 dark:bg-surface-900/40 sm:mx-5">
            <p className="text-xs text-surface-500 dark:text-surface-400">Следующий шаг</p>
            {stepKnown && stepWhat ? (
              <p className="mt-1 text-[15px] text-surface-900 dark:text-surface-50">
                <span className="font-semibold">{stepWhat}</span>
                {stepWhen && <span className="text-surface-600 dark:text-surface-300"> · {stepWhen}</span>}
              </p>
            ) : (
              <p className="mt-1 text-[15px] text-surface-500 dark:text-surface-400">Не определено</p>
            )}
            {working && desktop && (
              <button type="button" onClick={() => openResult()} className="btn-primary mt-3 min-h-[44px] w-full">
                Записать итог
              </button>
            )}
          </section>
        )}

        <section aria-label="Этап" className="px-4 pb-4 sm:px-5">
          {status === 'lost' ? (
            <p className="text-sm text-surface-600 dark:text-surface-300">Этап: <span className="font-medium">Проиграно</span></p>
          ) : (
            <>
              <ol className="grid grid-cols-5 gap-1.5" aria-label={`Этап: ${stageMeta(status).label}`}>
                {BAR_STAGES.map((s, i) => (
                  <li key={s.value} aria-current={i === stageIdx ? 'step' : undefined}>
                    <span className={clsx('block h-1.5 rounded-full',
                      i < stageIdx ? 'bg-primary-400/70 dark:bg-primary-400/60'
                        : i === stageIdx ? 'bg-primary-500 dark:bg-primary-300'
                          : 'bg-surface-200 dark:bg-surface-700')} />
                    <span className={clsx('mt-1 block truncate text-[11px]',
                      i === stageIdx ? 'font-semibold text-surface-900 dark:text-surface-50' : 'text-surface-500 dark:text-surface-400')}>
                      {s.label}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-1.5 text-xs text-surface-500 dark:text-surface-400">Этап меняется сам по итогам</p>
            </>
          )}
        </section>

        <LeadHistory leadId={lead.id} canAct={canAct} compact />

        <div className="border-t border-surface-200 px-4 py-3 dark:border-surface-700 sm:px-5">
          <button type="button" onClick={() => setMore(v => !v)} aria-expanded={more}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-sm font-medium text-surface-700 dark:text-surface-200">
            Подробнее: сумма, ЛПР, адрес, источник
            <ChevronDown size={16} aria-hidden="true" className={clsx('shrink-0 transition-transform', more && 'rotate-180')} />
          </button>
        </div>
        {more && (
          <div>
            <LeadDeal lead={lead} canAct={canAct} />
            <LeadContacts lead={lead} canAct={canAct} />
          </div>
        )}
      </div>

      {/* Телефон: главные действия закреплены внизу — под большим пальцем. */}
      {!desktop && working && (
        <div className="flex shrink-0 gap-2 border-t border-surface-200 bg-surface-50 px-4 py-3 dark:border-surface-700 dark:bg-surface-800">
          {phone && callLink('btn-secondary min-h-[48px] flex-1', false)}
          <button type="button" onClick={() => openResult()} className="btn-primary min-h-[48px] flex-1">
            Записать итог
          </button>
        </div>
      )}

      {sheet === 'result' && (
        <ResultSheet lead={lead} base={base} initialKind={resultKind} onClose={closeSheet} />
      )}
      <LostReasonModal lead={sheet === 'lost' ? lead : null} onClose={closeSheet} />
      {features.handoff && <HandoffModal lead={sheet === 'handoff' ? lead : null} onClose={closeSheet} />}
      {sheet === 'form' && (
        <ClientForm initial={lead} onClose={closeSheet} onSubmit={submitForm} loading={update.isPending} />
      )}
      <ConfirmDialog
        open={sheet === 'delete'}
        onClose={closeSheet}
        onConfirm={() => remove.mutate()}
        title="Удалить лид?"
        message={`«${lead.name}» и его история будут удалены безвозвратно.`}
        danger
      />
    </>
  )
}
