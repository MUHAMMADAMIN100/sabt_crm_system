// Реклама проекта в «СММ → Контроль» (09.12.2026, просьба владельца): с
// какого по какой день идёт реклама, на какую сумму запустили, и отчёт —
// сколько потратили и что она дала. Те же записи видит Telegram-помощник.
// Вести рекламу и видеть суммы — те же, кто ставит отметки «Контроля»:
// руководство СММ, SMM-специалист проекта и его менеджер по продажам SMM.
// Остальные видят только даты.
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { Loader2, Plus } from 'lucide-react'
import { Modal } from '@/components/ui'
import { DatePicker } from '@/components/ui/DatePicker'
import { smmControlApi, type SmmAdCampaign, type SmmAdsReport, type SmmProjectAds } from '@/services/api.service'
import { dushanbeDay, money, plural } from '@/pages/sales/salesFormat'
import useNarrow from '@/hooks/useNarrow'

const MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

/** «12 дек» из 'YYYY-MM-DD' — без перевода в часовой пояс браузера. */
export function dayShort(iso?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '')
  return m ? `${Number(m[3])} ${MON_SHORT[Number(m[2]) - 1]}` : ''
}
const period = (a: string, b: string) => (a === b ? dayShort(a) : `${dayShort(a)} – ${dayShort(b)}`)

const PHASE_TXT: Record<SmmAdCampaign['phase'], string> = { running: 'идёт', planned: 'запланирована', finished: 'завершена' }
const PHASE_CLS: Record<SmmAdCampaign['phase'], string> = {
  running: 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400',
  planned: 'border-primary-500/40 bg-primary-500/10 text-primary-700 dark:text-primary-300',
  finished: 'border-surface-200 dark:border-surface-700 text-surface-500 dark:text-surface-400',
}

const errText = (e: any, fallback: string) => {
  const m = e?.response?.data?.message
  return Array.isArray(m) ? m.join(', ') : (typeof m === 'string' && m) || fallback
}

/** Число из поля: «1 500,5» → 1500.5; пусто → null; не число → NaN. */
function num(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

function PhaseChip({ phase }: { phase: SmmAdCampaign['phase'] }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 h-[26px] rounded-lg border px-2 text-[12px] font-semibold whitespace-nowrap', PHASE_CLS[phase])}>
      <span className={clsx('w-[7px] h-[7px] rounded-full', phase === 'running' ? 'bg-green-500' : phase === 'planned' ? 'bg-primary-500' : 'bg-surface-300 dark:bg-surface-600')} />
      {PHASE_TXT[phase]}
    </span>
  )
}

const FIELD = 'text-[12px] font-semibold text-surface-500'

/** Даты и сумма запуска — новая реклама или правка. */
function CampaignForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial: { start: string; end: string; budget: string }
  submitLabel: string
  onSubmit: (v: { start: string; end: string; budget: number }) => Promise<void>
  onCancel?: () => void
}) {
  const [start, setStart] = useState(initial.start)
  const [end, setEnd] = useState(initial.end)
  const [budget, setBudget] = useState(initial.budget)
  const [busy, setBusy] = useState(false)
  const b = num(budget)
  const problem = !start ? 'Укажите, с какого дня'
    : !end ? 'Укажите, до какого дня'
      : end < start ? 'Конец раньше начала'
        : b == null ? 'Укажите сумму запуска'
          : Number.isNaN(b) || b <= 0 ? 'Сумма — числом больше нуля' : null
  const submit = async () => {
    if (problem || busy) return
    setBusy(true)
    try { await onSubmit({ start, end, budget: b as number }) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <span className={FIELD}>Начало</span>
          <DatePicker value={start} onChange={setStart} clearable={false} minimal placeholder="С какого дня" />
        </div>
        <div className="space-y-1.5">
          <span className={FIELD}>Конец</span>
          <DatePicker value={end} onChange={setEnd} clearable={false} minimal minDate={start || undefined} placeholder="До какого дня" />
        </div>
        <label className="block space-y-1.5">
          <span className={FIELD}>Сумма запуска, с.</span>
          <input className="input min-h-[44px] tabular-nums" inputMode="decimal" value={budget}
            onChange={e => setBudget(e.target.value)} placeholder="Например, 1 500" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary min-h-[44px] px-4 disabled:opacity-50" disabled={!!problem || busy} onClick={submit}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : submitLabel}
        </button>
        {onCancel && <button type="button" className="btn-secondary min-h-[44px] px-4" onClick={onCancel}>Отмена</button>}
        {problem && (start !== initial.start || end || budget) && <span className="text-[12px] text-surface-500">{problem}</span>}
      </div>
    </div>
  )
}

/** Одна реклама: даты, сумма, кнопки и отчёт «потрачено / итог». */
function CampaignItem({ c, canEdit, seeMoney, projectId, onChanged }: {
  c: SmmAdCampaign; canEdit: boolean; seeMoney: boolean; projectId: string; onChanged: () => Promise<void>
}) {
  const [edit, setEdit] = useState(false)
  const [spent, setSpent] = useState(c.spent != null ? String(c.spent) : '')
  const [result, setResult] = useState(c.result || '')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const sp = num(spent)
  const dirty = sp !== (c.spent ?? null) || result.trim() !== (c.result || '')
  const badSpent = sp !== null && (Number.isNaN(sp) || sp < 0)

  async function run(fn: () => Promise<unknown>, ok: string, fail: string) {
    setBusy(true)
    try { await fn(); await onChanged(); toast.success(ok) } catch (e) { toast.error(errText(e, fail)) } finally { setBusy(false) }
  }
  const saveReport = () => run(
    () => smmControlApi.updateAd(projectId, c.id, { spent: sp, result: result.trim() || null }),
    'Отчёт сохранён', 'Не удалось сохранить отчёт')
  const stop = () => run(() => smmControlApi.updateAd(projectId, c.id, { stop: true }), 'Реклама остановлена', 'Не удалось остановить')
  const remove = () => run(() => smmControlApi.removeAd(projectId, c.id), 'Запись удалена', 'Не удалось удалить')

  const over = seeMoney && c.budget != null && c.spent != null && c.spent > c.budget ? c.spent - c.budget : 0
  const noReport = seeMoney && c.phase === 'finished' && c.spent == null

  return (
    <div className="rounded-xl border border-surface-200 dark:border-surface-700 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <PhaseChip phase={c.phase} />
        <b className="text-[14px] font-semibold tabular-nums">{period(c.start, c.end)}</b>
        {seeMoney && c.budget != null && <span className="text-[13px] text-surface-500 tabular-nums">запущено {money(c.budget)}</span>}
        {c.companyPays && <span className="text-[12px] font-semibold text-amber-600 dark:text-amber-400" title="Сумма запуска входит в бюджет проекта">платит компания</span>}
        {canEdit && !edit && (
          <span className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
            {c.phase === 'running' && (
              <button type="button" disabled={busy} onClick={stop} className="btn-secondary min-h-[36px] px-3 text-[12.5px]">Остановить сегодня</button>
            )}
            <button type="button" disabled={busy} onClick={() => setEdit(true)} className="btn-secondary min-h-[36px] px-3 text-[12.5px]">Изменить</button>
            {confirmDel ? (
              <span className="inline-flex items-center gap-1.5 text-[12.5px]">
                <span className="text-surface-500">Удалить запись?</span>
                <button type="button" disabled={busy} onClick={remove} className="min-h-[36px] px-3 rounded-lg font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10">Да</button>
                <button type="button" onClick={() => setConfirmDel(false)} className="min-h-[36px] px-3 rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700">Нет</button>
              </span>
            ) : (
              <button type="button" disabled={busy} onClick={() => setConfirmDel(true)}
                className="min-h-[36px] px-3 rounded-lg text-[12.5px] font-semibold text-surface-500 hover:text-red-600 dark:hover:text-red-400">Удалить</button>
            )}
          </span>
        )}
      </div>

      {edit ? (
        <CampaignForm
          initial={{ start: c.start, end: c.end, budget: c.budget != null ? String(c.budget) : '' }}
          submitLabel="Сохранить"
          onCancel={() => setEdit(false)}
          onSubmit={async v => {
            try {
              await smmControlApi.updateAd(projectId, c.id, v)
              await onChanged()
              setEdit(false)
              toast.success('Реклама сохранена')
            } catch (e) { toast.error(errText(e, 'Не удалось сохранить')) }
          }} />
      ) : seeMoney && (canEdit ? (
        <div className="grid gap-2 sm:grid-cols-[150px_1fr_auto] sm:items-end">
          <label className="block space-y-1.5">
            <span className={FIELD}>Потрачено, с.</span>
            <input className={clsx('input min-h-[44px] tabular-nums', badSpent && 'border-red-500')} inputMode="decimal"
              value={spent} onChange={e => setSpent(e.target.value)} placeholder="По факту" />
          </label>
          <label className="block space-y-1.5">
            <span className={FIELD}>Итог</span>
            <input className="input min-h-[44px]" value={result} maxLength={500}
              onChange={e => setResult(e.target.value)} placeholder="Например, 45 сообщений, 6 заявок" />
          </label>
          <button type="button" className="btn-primary min-h-[44px] px-4 disabled:opacity-50"
            disabled={!dirty || busy || badSpent} onClick={saveReport}>Сохранить</button>
        </div>
      ) : (
        <p className="text-[13px] text-surface-600 dark:text-surface-300">
          Потрачено {c.spent != null ? money(c.spent) : '—'}{c.result ? ` · ${c.result}` : ''}
        </p>
      ))}

      {!edit && (noReport || over > 0 || (seeMoney && c.reportedAt)) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {noReport && <span className="font-semibold text-amber-600 dark:text-amber-400">Реклама закончилась — внесите, сколько потрачено</span>}
          {over > 0 && <span className="font-semibold text-amber-600 dark:text-amber-400">потрачено больше суммы запуска на {money(over)}</span>}
          {seeMoney && c.reportedAt && (
            <span className="text-surface-500">отчёт внёс(ла) {c.reportedBy || 'сотрудник'} · {dayShort(c.reportedAt)}</span>
          )}
        </div>
      )}
    </div>
  )
}

/** Окно «Реклама — проект»: запустить, остановить, отчёт, история и итог. */
export default function SmmAdsModal({ projectId, name, ym, onClose }: {
  projectId: string; name: string; ym: string; onClose: () => void
}) {
  const qc = useQueryClient()
  const key = ['smm-ads', projectId]
  const { data, isLoading, isError, refetch } = useQuery<SmmProjectAds>({
    queryKey: key,
    queryFn: () => smmControlApi.ads(projectId),
  })
  // Таблицу «Контроля» пересчитываем при закрытии, если что-то меняли
  // (как окно публикаций): после каждой правки весь список не перезапрашиваем.
  const changed = useRef(false)
  const onChanged = async () => {
    changed.current = true
    await qc.invalidateQueries({ queryKey: key })
  }
  const close = () => {
    if (changed.current) {
      qc.invalidateQueries({ queryKey: ['smm-control'] })
      qc.invalidateQueries({ queryKey: ['smm-ads-report'] })
    }
    onClose()
  }

  const campaigns = data?.campaigns ?? []
  const active = campaigns.some(c => c.phase !== 'finished')
  const [formOpen, setFormOpen] = useState<boolean | null>(null)
  const showForm = !!data?.canEdit && (formOpen ?? !active)
  const today = data?.today || dushanbeDay()

  const create = async (v: { start: string; end: string; budget: number }) => {
    try {
      await smmControlApi.createAd(projectId, v)
      await onChanged()
      setFormOpen(false)
      toast.success('Реклама запущена')
    } catch (e) { toast.error(errText(e, 'Не удалось сохранить рекламу')) }
  }
  const dropLegacy = async () => {
    try {
      await smmControlApi.update(projectId, { ym, ads: false })
      await onChanged()
    } catch (e) { toast.error(errText(e, 'Не удалось снять отметку')) }
  }

  return (
    <Modal open onClose={close} title={`Реклама — ${name}`} size="lg">
      {isLoading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-surface-400" /></div>
      ) : isError || !data ? (
        <div className="py-6 text-center space-y-3">
          <p className="text-[13.5px] text-surface-500">Не удалось загрузить рекламу проекта.</p>
          <button type="button" className="btn-secondary min-h-[44px] px-4" onClick={() => refetch()}>Повторить</button>
        </div>
      ) : (
        <div className="space-y-4">
          {data.legacy && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-[13px] text-amber-800 dark:text-amber-200 space-y-2">
              <p>
                Отмечено «реклама идёт»{data.legacy.since ? ` с ${dayShort(data.legacy.since)}` : ''}, но без дат и суммы.
                {data.canEdit ? ' Укажите их ниже — отметка заменится.' : ''}
              </p>
              {data.canEdit && (
                <button type="button" onClick={dropLegacy} className="btn-secondary min-h-[36px] px-3 text-[12.5px]">Реклама не идёт — снять отметку</button>
              )}
            </div>
          )}

          {showForm ? (
            <div className="rounded-xl border border-surface-200 dark:border-surface-700 p-3.5 space-y-3 bg-white/60 dark:bg-surface-900/30">
              <b className="block text-[14px] font-semibold">Запустить рекламу</b>
              <CampaignForm initial={{ start: data.legacy?.since || today, end: '', budget: '' }} submitLabel="Запустить"
                onSubmit={create} onCancel={campaigns.length ? () => setFormOpen(false) : undefined} />
            </div>
          ) : data.canEdit && (
            <button type="button" onClick={() => setFormOpen(true)} className="btn-secondary min-h-[44px] px-4 inline-flex items-center gap-1.5">
              <Plus size={16} /> Запустить рекламу
            </button>
          )}

          {campaigns.length === 0 ? (
            !data.canEdit && <p className="text-[13.5px] text-surface-500">Рекламы у проекта ещё не было.</p>
          ) : (
            <div className="space-y-2">
              {campaigns.map(c => (
                <CampaignItem key={`${c.id}:${c.spent ?? ''}:${c.result ?? ''}`} c={c} canEdit={data.canEdit} seeMoney={data.seeMoney}
                  projectId={projectId} onChanged={onChanged} />
              ))}
            </div>
          )}

          {data.seeMoney && campaigns.length > 0 && (
            <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-surface-100 dark:border-surface-700 pt-3 text-[13px] text-surface-500">
              <span>Всего: <b className="text-surface-900 dark:text-white">{campaigns.length}</b> {plural(campaigns.length, 'реклама', 'рекламы', 'реклам')}</span>
              <span>запущено <b className="text-surface-900 dark:text-white tabular-nums">{money(data.totals.budget)}</b></span>
              <span>потрачено <b className="text-surface-900 dark:text-white tabular-nums">{money(data.totals.spent)}</b></span>
            </div>
          )}
          {!data.seeMoney && campaigns.length > 0 && (
            <p className="text-[12px] text-surface-500">Суммы видят руководство СММ, SMM-специалист проекта и его менеджер.</p>
          )}
        </div>
      )}
    </Modal>
  )
}

/** Отчёт по рекламе за месяц: какие рекламы шли, сколько запустили и потратили. */
export function SmmAdsReportModal({ ym, monthLabel, onClose, onOpenProject }: {
  ym: string; monthLabel: string; onClose: () => void; onOpenProject: (id: string, name: string) => void
}) {
  const narrow = useNarrow()
  const { data, isLoading, isError, refetch } = useQuery<SmmAdsReport>({
    queryKey: ['smm-ads-report', ym],
    queryFn: () => smmControlApi.adsReport(ym),
  })
  const items = data?.items ?? []
  const undated = data?.undated ?? []
  const cols = 'minmax(140px,1.3fr) 130px 110px 110px minmax(160px,1.6fr)'
  // 11.12.2026: старые отметки «идёт» без дат — отдельным списком, иначе отчёт врал «рекламы не было».
  const undatedBlock = undated.length > 0 && (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
      <p className="text-[13px] text-surface-600 dark:text-surface-300">
        Реклама идёт без дат и суммы — {undated.length} {plural(undated.length, 'проект', 'проекта', 'проектов')}.
        Укажите даты и сумму — тогда она попадёт в отчёт.
      </p>
      <div className="flex flex-wrap gap-2">
        {undated.map(u => (
          <button key={u.projectId} type="button" onClick={() => onOpenProject(u.projectId, u.project)}
            className="btn-secondary min-h-[40px] px-3 text-[13px]" title="Открыть рекламу проекта">
            <b className="font-semibold">{u.project}</b>
            <span className="ml-1.5 text-surface-500">{u.since ? `с ${dayShort(u.since)}` : 'дата не указана'}</span>
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <Modal open onClose={onClose} title={`Реклама — ${monthLabel.toLowerCase()}`} size="xl">
      {isLoading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-surface-400" /></div>
      ) : isError || !data ? (
        <div className="py-6 text-center space-y-3">
          <p className="text-[13.5px] text-surface-500">Не удалось загрузить отчёт.</p>
          <button type="button" className="btn-secondary min-h-[44px] px-4" onClick={() => refetch()}>Повторить</button>
        </div>
      ) : items.length === 0 && undated.length === 0 ? (
        <p className="py-6 text-center text-[13.5px] text-surface-500">
          {data.scope === 'mine' ? 'В этом месяце рекламы по вашим проектам не было.' : 'В этом месяце рекламы не было.'}
        </p>
      ) : items.length === 0 ? (
        <div className="space-y-3">
          <p className="text-[13.5px] text-surface-500">Реклам с датами и суммой в этом месяце нет.</p>
          {undatedBlock}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-8 gap-y-2">
            <span className="flex items-baseline gap-2">
              <b className="text-[22px] font-bold leading-none tabular-nums">{data.totals.count}</b>
              <span className="text-[13px] text-surface-500">
                {plural(data.totals.count, 'реклама', 'рекламы', 'реклам')} · {data.totals.projects} {plural(data.totals.projects, 'проект', 'проекта', 'проектов')}
              </span>
            </span>
            <span className="flex items-baseline gap-2">
              <b className="text-[22px] font-bold leading-none tabular-nums">{money(data.totals.budget)}</b>
              <span className="text-[13px] text-surface-500">запущено</span>
            </span>
            <span className="flex items-baseline gap-2">
              <b className="text-[22px] font-bold leading-none tabular-nums">{money(data.totals.spent)}</b>
              <span className="text-[13px] text-surface-500">потрачено</span>
            </span>
            {data.totals.noReport > 0 && (
              <span className="self-center text-[12.5px] font-semibold text-amber-600 dark:text-amber-400">
                без отчёта: {data.totals.noReport}
              </span>
            )}
          </div>

          {narrow ? (
            <div className="space-y-2">
              {items.map(i => (
                <button key={i.id} type="button" onClick={() => onOpenProject(i.projectId, i.project)}
                  className="w-full text-left rounded-xl border border-surface-200 dark:border-surface-700 p-3 space-y-1.5 hover:border-surface-400">
                  <span className="flex items-center gap-2">
                    <b className="text-[14px] font-semibold truncate">{i.project}</b>
                    <span className="ml-auto"><PhaseChip phase={i.phase} /></span>
                  </span>
                  <span className="block text-[12.5px] text-surface-500 tabular-nums">
                    {period(i.start, i.end)} · запущено {money(i.budget)} · потрачено {i.spent != null ? money(i.spent) : '—'}
                  </span>
                  {i.result && <span className="block text-[12.5px] text-surface-600 dark:text-surface-300">{i.result}</span>}
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-surface-200 dark:border-surface-700 overflow-x-auto">
              <div className="min-w-[720px]">
                <div className="grid gap-x-3 px-3.5 py-2 border-b border-surface-200 dark:border-surface-700 text-[11px] font-semibold uppercase tracking-wide text-surface-400"
                  style={{ gridTemplateColumns: cols }}>
                  <span>Проект</span><span>Даты</span><span className="text-right">Запущено</span><span className="text-right">Потрачено</span><span>Итог</span>
                </div>
                {items.map(i => {
                  const missing = i.phase === 'finished' && i.spent == null
                  return (
                    <button key={i.id} type="button" onClick={() => onOpenProject(i.projectId, i.project)}
                      className="w-full grid items-center gap-x-3 px-3.5 min-h-[48px] text-left border-b last:border-b-0 border-surface-100 dark:border-surface-700/70 hover:bg-surface-100/70 dark:hover:bg-surface-800/70"
                      style={{ gridTemplateColumns: cols }} title="Открыть рекламу проекта">
                      <b className="text-[13.5px] font-semibold truncate">{i.project}</b>
                      <span className="text-[13px] tabular-nums">
                        {period(i.start, i.end)}
                        {i.phase !== 'finished' && <span className={clsx('ml-1.5 text-[11.5px] font-semibold', i.phase === 'running' ? 'text-green-600 dark:text-green-400' : 'text-primary-600 dark:text-primary-400')}>{PHASE_TXT[i.phase]}</span>}
                      </span>
                      <span className="text-[13px] tabular-nums text-right">{money(i.budget)}</span>
                      <span className={clsx('text-[13px] tabular-nums text-right', missing && 'font-semibold text-amber-600 dark:text-amber-400')}>
                        {i.spent != null ? money(i.spent) : missing ? 'внести' : '—'}
                      </span>
                      <span className="text-[13px] text-surface-600 dark:text-surface-300 truncate" title={i.result || undefined}>{i.result || '—'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {undatedBlock}
          <p className="text-[12px] text-surface-500">
            Рекламы, которые шли хотя бы день месяца. Суммы — целиком по рекламе, без деления по месяцам.
            {data.scope === 'mine' ? ' Показаны проекты, которые вы ведёте.' : ''}
          </p>
        </div>
      )}
    </Modal>
  )
}
