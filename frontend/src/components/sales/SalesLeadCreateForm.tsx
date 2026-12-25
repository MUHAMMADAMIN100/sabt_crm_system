import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { duplicatesOf } from '@/services/sales.api'
import { ACTIVE_STATUSES } from '@/lib/salesStages'
import type { LeadStatus, SalesLead } from '@/types/sales'
import { afterLeadChange } from './salesHooks'
import { CHANNEL_OPTIONS, contactInfoOf, errorText, formatAt } from './leadUtils'
import StageBadge from './StageBadge'
import type { DuplicateItem } from './DuplicateNotice'
import { BASE_FORM, leadApiOf, leadHref, useLeadBase, type LeadBase } from './leadBase'

/**
 * «Новый лид» менеджера продаж. Решение владельца 25.12.2026 (макет «Новый
 * контакт»): обязательно только название; «Откуда» — кнопками, а не списком;
 * первый шаг «Позвонить · сегодня» стоит сразу — новый лид не потеряется;
 * редкое (ЛПР, сумма, email, адрес) свёрнуто. Этапа, интереса и направления
 * у менеджера в окне нет: этап — «Новый», направление ставит сервер по роли.
 * Дубль (409) показываем спокойно, без жёлтого: «Похоже, уже есть».
 */

/** Основные источники кнопками; остальные — под «Другое». В базе Samad
 *  застройщики чаще пишут в WhatsApp — он сразу на виду. */
const MAIN_SOURCES: Record<LeadBase, string[]> = {
  webrand: ['Instagram', 'Рекомендация', 'Холодный обзвон', 'Сайт'],
  samad: ['Instagram', 'WhatsApp', 'Рекомендация', 'Холодный обзвон', 'Сайт'],
}
const OTHER = 'Другое'

const PRESETS = [
  { value: 'today', label: 'Сегодня', days: 0 },
  { value: 'tomorrow', label: 'Завтра', days: 1 },
  { value: 'in3', label: 'Через 3 дня', days: 3 },
] as const
export type StepPreset = typeof PRESETS[number]['value']

const pad = (n: number) => String(n).padStart(2, '0')

/** Ближайший целый час вперёд ('15:00') или null, если уже поздний вечер. */
function nextHour(now: Date): string | null {
  const h = now.getHours() + 1
  return h > 22 ? null : `${pad(h)}:00`
}

/** Время первого шага по умолчанию: 11:00, а если утро прошло — ближайший
 *  час вперёд (сервер не примет срок в прошлом). */
export function defaultStepTime(now = new Date()): string {
  return now.getHours() < 11 ? '11:00' : (nextHour(now) ?? '11:00')
}

/** «Сегодня», а поздно вечером — «Завтра». */
export function defaultStepPreset(now = new Date()): StepPreset {
  return now.getHours() >= 11 && !nextHour(now) ? 'tomorrow' : 'today'
}

/** Срок шага по кнопке и времени. Если окно провисело и время уже прошло —
 *  ближайший час вперёд, а поздно вечером — завтра в 11:00. */
function chosenAt(preset: StepPreset, time: string, now: Date): Date {
  const days = PRESETS.find(p => p.value === preset)?.days ?? 0
  const [hh, mm] = (time || '11:00').split(':').map(Number)
  const at = new Date(now)
  at.setDate(at.getDate() + days)
  at.setHours(Number.isFinite(hh) ? hh : 11, Number.isFinite(mm) ? mm : 0, 0, 0)
  return at
}

export function stepAtOf(preset: StepPreset, time: string, now = new Date()): string {
  const at = chosenAt(preset, time, now)
  if (at.getTime() > now.getTime()) return at.toISOString()
  const soon = nextHour(now)
  const fix = new Date(now)
  if (soon) {
    fix.setHours(Number(soon.slice(0, 2)), 0, 0, 0)
  } else {
    fix.setDate(fix.getDate() + 1)
    fix.setHours(11, 0, 0, 0)
  }
  return fix.toISOString()
}

/** Срок шага сдвинут (выбранное время уже прошло) — менеджеру надо сказать,
 *  на когда он встал, а не молча переносить (проверка 25.12.2026). */
export function stepShifted(preset: StepPreset, time: string, at: string, now = new Date()): boolean {
  return chosenAt(preset, time, now).toISOString() !== at
}

interface Draft {
  name: string
  contactPhone: string
  contactInstagram: string
  leadSource: string
  sphere: string
  stepText: string
  preset: StepPreset | null
  time: string
  contactPerson: string
  contactEmail: string
  problem: string
  dealPotential: string
  channel: string
  address: string
}

function draftOf(i: Partial<SalesLead> | undefined, sphere: string): Draft {
  return {
    name: i?.name || '',
    contactPhone: i?.contactPhone || '',
    contactInstagram: i?.contactInstagram || '',
    leadSource: i?.leadSource || '',
    sphere: i?.sphere || sphere,
    stepText: i?.nextStep || 'Позвонить',
    preset: defaultStepPreset(),
    time: defaultStepTime(),
    contactPerson: i?.contactPerson || '',
    contactEmail: i?.contactEmail || '',
    problem: i?.problem || '',
    dealPotential: i?.dealPotential != null && i.dealPotential !== '' ? String(i.dealPotential) : '',
    channel: i?.channel || '',
    address: i?.address || '',
  }
}

/** Только заполненные поля — как у полной формы. Этап — «Новый» (или
 *  переданный активный этап), направления нет: у менеджера его ставит сервер. */
function payloadOf(d: Draft, initialStatus?: LeadStatus): Partial<SalesLead> {
  const status: LeadStatus = initialStatus && ACTIVE_STATUSES.includes(initialStatus) ? initialStatus : 'new'
  const out: Partial<SalesLead> = { name: d.name.trim(), status }
  const put = (k: keyof SalesLead, v: string) => { const t = v.trim(); if (t) (out as any)[k] = t }
  put('contactPhone', d.contactPhone)
  put('contactInstagram', d.contactInstagram)
  put('leadSource', d.leadSource)
  put('sphere', d.sphere)
  put('contactPerson', d.contactPerson)
  put('contactEmail', d.contactEmail)
  put('problem', d.problem)
  put('channel', d.channel)
  put('address', d.address)
  if (d.preset) {
    out.nextStep = d.stepText.trim() || 'Позвонить'
    out.nextStepAt = stepAtOf(d.preset, d.time)
  }
  const pot = Number(d.dealPotential.replace(',', '.'))
  if (d.dealPotential && pot > 0) out.dealPotential = pot
  const info = contactInfoOf(out)
  if (info) out.contactInfo = info
  return out
}

/** Стрелки в группе кнопок-выборов — как у радиокнопок: фокус и выбор
 *  переходят на соседнюю; Tab заходит в группу одной остановкой
 *  (проверка доступности 25.12.2026). */
function onChipKeys(e: ReactKeyboardEvent<HTMLDivElement>) {
  const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown'
  const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
  if (!fwd && !back && e.key !== 'Home' && e.key !== 'End') return
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
  const i = items.indexOf(document.activeElement as HTMLButtonElement)
  if (i < 0) return
  e.preventDefault()
  const n = items.length
  const next = items[e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : fwd ? (i + 1) % n : (i - 1 + n) % n]
  next.focus()
  if (next.getAttribute('aria-checked') !== 'true') next.click()
}

/** Одна остановка Tab на группу: выбранная кнопка, а без выбора — первая. */
const tabOf = (checked: boolean, first: boolean, noneChecked: boolean) => (checked || (first && noneChecked) ? 0 : -1)

function Chip({ checked, tabIndex, onClick, children }: {
  checked: boolean
  tabIndex?: number
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      tabIndex={tabIndex}
      onClick={onClick}
      className={clsx(
        'inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors max-lg:min-h-[44px]',
        checked
          ? 'border-primary-600 bg-primary-600 text-white'
          : 'border-surface-300 text-surface-700 hover:border-surface-400 dark:border-surface-600 dark:text-surface-200 dark:hover:border-surface-500',
      )}
    >
      {children}
    </button>
  )
}

/** «Похоже, уже есть» — спокойно, без жёлтого (25.12.2026). */
function SameLeadNotice({ duplicates, onOpen, onForce, forcing }: {
  duplicates: DuplicateItem[]
  onOpen: (id: string) => void
  onForce: () => void
  forcing: boolean
}) {
  return (
    <div role="status" className="rounded-lg border border-surface-300 bg-surface-50 p-3 dark:border-surface-600 dark:bg-surface-800">
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-50">Похоже, уже есть</p>
      <ul className="mt-1 divide-y divide-surface-200 dark:divide-surface-700">
        {duplicates.map(x => (
          <li key={x.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-surface-900 dark:text-surface-50">{x.name}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-surface-600 dark:text-surface-300">
                <StageBadge status={x.status} />
                {x.ownerName ? `ведёт ${x.ownerName}` : 'без ответственного'}
              </p>
            </div>
            <button type="button" onClick={() => onOpen(x.id)} aria-label={`Открыть «${x.name}»`}
              className="btn-secondary min-h-[40px] shrink-0 max-lg:min-h-[44px]">
              Открыть
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onForce} disabled={forcing} className="btn-ghost mt-1 min-h-[40px] w-full max-lg:min-h-[44px]">
        {forcing ? 'Создание…' : 'Всё равно создать'}
      </button>
    </div>
  )
}

export default function SalesLeadCreateForm({ initial, onClose, onCreated }: {
  initial?: Partial<SalesLead>
  onClose: () => void
  onCreated?: (lead: SalesLead) => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const base = useLeadBase()
  const form = BASE_FORM[base]
  const main = MAIN_SOURCES[base]
  const [d, setD] = useState<Draft>(() => draftOf(initial, form.sphere))
  const [more, setMore] = useState(false)
  // Остальные источники; свой источник из переданного лида — тоже здесь.
  const extra = [
    ...form.sources.filter(s => !main.includes(s) && s !== OTHER),
    ...(d.leadSource && !form.sources.includes(d.leadSource) ? [d.leadSource] : []),
  ]
  const otherPicked = d.leadSource === OTHER || extra.includes(d.leadSource)
  const [showOther, setShowOther] = useState(() => otherPicked)
  const [dups, setDups] = useState<DuplicateItem[] | null>(null)
  // Срок первого шага, если его пришлось сдвинуть, — для сообщения «Лид создан».
  const shiftedAt = useRef<string | null>(null)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD(prev => ({ ...prev, [k]: v }))
    if (k === 'name' || k === 'contactPhone' || k === 'contactInstagram') setDups(null)
  }
  // Повторное нажатие на выбранную кнопку снимает выбор.
  const pickSource = (s: string) => set('leadSource', d.leadSource === s ? '' : s)

  const create = useMutation({
    mutationFn: (force: boolean) => {
      const payload = payloadOf(d, initial?.status)
      shiftedAt.current = d.preset && payload.nextStepAt && stepShifted(d.preset, d.time, payload.nextStepAt) ? payload.nextStepAt : null
      return leadApiOf(base).create({ ...payload, ...(force ? { force: true } : {}) })
    },
    onSuccess: lead => {
      afterLeadChange(qc, lead, base)
      const at = shiftedAt.current ? new Date(shiftedAt.current) : null
      toast.success(at ? `Лид создан. Первый шаг — ${formatAt(at)}` : 'Лид создан')
      onCreated?.(lead)
      onClose()
    },
    onError: (e: any) => {
      const found = duplicatesOf(e)
      if (found) { setDups(found); return }
      toast.error(errorText(e, 'Лид не создан'))
    },
  })

  const openDuplicate = (id: string) => {
    onClose()
    navigate(leadHref(base, id))
  }

  return (
    <form onSubmit={e => { e.preventDefault(); if (d.name.trim()) create.mutate(false) }} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="lc-name" className="label">Название *</label>
          <input id="lc-name" autoFocus required className="input" value={d.name} maxLength={255}
            onChange={e => set('name', e.target.value)} placeholder="Кафе «Навруз», @blogger_name" />
        </div>
        <div>
          <label htmlFor="lc-phone" className="label">Телефон</label>
          <input id="lc-phone" type="tel" inputMode="tel" className="input" value={d.contactPhone}
            onChange={e => set('contactPhone', e.target.value)} placeholder="+992 900 00 00 00" />
        </div>
        <div>
          <label htmlFor="lc-ig" className="label">Instagram</label>
          <input id="lc-ig" className="input" value={d.contactInstagram}
            onChange={e => set('contactInstagram', e.target.value)} placeholder="@instagram" />
        </div>
      </div>

      {dups && <SameLeadNotice duplicates={dups} onOpen={openDuplicate} onForce={() => create.mutate(true)} forcing={create.isPending} />}

      <div>
        <p id="lc-source-label" className="label">Откуда</p>
        <div role="radiogroup" aria-labelledby="lc-source-label" onKeyDown={onChipKeys} className="flex flex-wrap gap-2">
          {main.map((s, i) => (
            <Chip key={s} checked={d.leadSource === s} tabIndex={tabOf(d.leadSource === s, i === 0, !d.leadSource)}
              onClick={() => pickSource(s)}>{s}</Chip>
          ))}
          <Chip
            checked={otherPicked}
            tabIndex={tabOf(otherPicked, false, !d.leadSource)}
            onClick={() => {
              // «Другое» — уже выбор; уточнить можно кнопками ниже.
              if (otherPicked) { set('leadSource', ''); setShowOther(false) } else { set('leadSource', OTHER); setShowOther(true) }
            }}
          >
            {OTHER}
            <ChevronDown size={14} aria-hidden="true" className={showOther ? 'rotate-180 transition-transform' : 'transition-transform'} />
          </Chip>
        </div>
        {showOther && extra.length > 0 && (
          <div role="radiogroup" aria-label="Уточнить источник" onKeyDown={onChipKeys} className="mt-2 flex flex-wrap gap-2">
            {extra.map((s, i) => (
              <Chip key={s} checked={d.leadSource === s} tabIndex={tabOf(d.leadSource === s, i === 0, !extra.includes(d.leadSource))} onClick={() => set('leadSource', d.leadSource === s ? OTHER : s)}>{s}</Chip>
            ))}
          </div>
        )}
      </div>

      <div>
        <label htmlFor="lc-sphere" className="label">Сфера</label>
        <input id="lc-sphere" list="lc-sphere-list" className="input" value={d.sphere}
          onChange={e => set('sphere', e.target.value)} placeholder="Ресторан, клиника…" />
        <datalist id="lc-sphere-list">{form.spheres.map(s => <option key={s} value={s} />)}</datalist>
      </div>

      <div>
        <label htmlFor="lc-step" className="label">Первый шаг</label>
        <input id="lc-step" className="input" maxLength={500} value={d.stepText}
          onChange={e => set('stepText', e.target.value)} placeholder="Позвонить" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Когда" onKeyDown={onChipKeys} className="flex flex-wrap gap-2">
            {PRESETS.map((p, i) => (
              <Chip key={p.value} checked={d.preset === p.value} tabIndex={tabOf(d.preset === p.value, i === 0, !d.preset)} onClick={() => set('preset', d.preset === p.value ? null : p.value)}>
                {p.label}
              </Chip>
            ))}
          </div>
          {d.preset && (
            <>
              <label htmlFor="lc-step-time" className="sr-only">Время шага</label>
              <input id="lc-step-time" type="time" className="input !w-auto" value={d.time}
                onChange={e => set('time', e.target.value)} />
            </>
          )}
        </div>
      </div>

      <button type="button" onClick={() => setMore(m => !m)} aria-expanded={more}
        className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline dark:text-primary-300 max-lg:min-h-[44px]">
        <ChevronDown size={16} aria-hidden="true" className={more ? 'rotate-180 transition-transform' : 'transition-transform'} />
        {more ? 'Скрыть поля' : 'Ещё поля: ЛПР, сумма, email, адрес'}
      </button>

      {more && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="lc-person" className="label">ЛПР (кто принимает решение)</label>
            <input id="lc-person" className="input" value={d.contactPerson} onChange={e => set('contactPerson', e.target.value)} placeholder="Иван — директор" />
          </div>
          <div>
            <label htmlFor="lc-potential" className="label">Сумма сделки, с.</label>
            <input id="lc-potential" type="number" inputMode="decimal" min={0} className="input" value={d.dealPotential} onChange={e => set('dealPotential', e.target.value)} placeholder="10000" />
          </div>
          <div>
            <label htmlFor="lc-email" className="label">Email</label>
            <input id="lc-email" type="email" className="input" value={d.contactEmail} onChange={e => set('contactEmail', e.target.value)} placeholder="email@domain.com" />
          </div>
          <div>
            <label htmlFor="lc-address" className="label">Адрес</label>
            <input id="lc-address" className="input" value={d.address} onChange={e => set('address', e.target.value)} placeholder="Душанбе" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="lc-problem" className="label">Что нужно клиенту</label>
            <textarea id="lc-problem" rows={2} className="input resize-none" value={d.problem} onChange={e => set('problem', e.target.value)} placeholder="Сайт, SMM-продвижение…" />
          </div>
          <div>
            <label htmlFor="lc-channel" className="label">Канал общения</label>
            <input id="lc-channel" list="lc-channel-list" className="input" value={d.channel} onChange={e => set('channel', e.target.value)} placeholder="WhatsApp, Telegram…" />
            <datalist id="lc-channel-list">{CHANNEL_OPTIONS.map(s => <option key={s} value={s} />)}</datalist>
          </div>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className="btn-secondary min-h-[40px] max-lg:min-h-[44px]">Отмена</button>
        {!dups && (
          <button type="submit" disabled={!d.name.trim() || create.isPending} className="btn-primary min-h-[40px] max-lg:min-h-[44px]">
            {create.isPending ? 'Создание…' : 'Создать'}
          </button>
        )}
      </div>
    </form>
  )
}
