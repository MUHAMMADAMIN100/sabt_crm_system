import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { AlertTriangle, Bot, ChevronDown } from 'lucide-react'
import { directApi, type DirectAiSettings } from '@/services/direct.api'

const timeRu = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * ИИ-ассистент Директа (23.11.2026): выключатель по аккаунту, текст
 * «О компании и услугах» и журнал передач. Основатель и админ.
 */
export default function AiPanel() {
  const qc = useQueryClient()
  const { data, isLoading, isError } = useQuery({ queryKey: ['direct', 'ai', 'settings'], queryFn: directApi.aiSettings })
  const [about, setAbout] = useState('')
  const [showLog, setShowLog] = useState(false)
  useEffect(() => { if (data) setAbout(data.about) }, [data?.about])

  const save = useMutation({
    mutationFn: (dto: { accountId?: string; enabled?: boolean; about?: string }) => directApi.saveAiSettings(dto),
    onSuccess: (next: DirectAiSettings, dto) => {
      qc.setQueryData(['direct', 'ai', 'settings'], next)
      if (dto.about !== undefined) toast.success('Описание для ИИ сохранено')
      else if (dto.accountId) {
        const acc = next.accounts.find(a => a.accountId === dto.accountId)
        toast.success(`ИИ для @${acc?.username || 'аккаунта'} ${dto.enabled ? 'включён' : 'выключен'}`)
      }
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не сохранилось'),
  })

  const log = useQuery({ queryKey: ['direct', 'ai', 'handovers'], queryFn: () => directApi.aiHandovers(20), enabled: showLog })

  if (isLoading) return <p className="text-[13px] text-surface-400">Загружаю настройки ИИ…</p>
  if (isError || !data) return <p className="text-[13px] text-red-600 dark:text-red-400">Настройки ИИ не загрузились</p>

  const aboutChanged = about.trim() !== data.about.trim()

  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <Bot size={15} className="text-surface-500" />
        <h3 className="text-xs font-semibold uppercase tracking-wide text-surface-500">ИИ-ассистент</h3>
      </div>
      <p className="mb-2 text-[12.5px] leading-snug text-surface-500">
        Отвечает новым клиентам первым, берёт имя и номер телефона и передаёт клиента менеджеру продаж
        нужного направления, который сейчас на смене. Цены не называет.
      </p>

      {!data.hasKey && (
        <div className="mb-2 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          На сервере нет ключа OpenAI (OPENAI_API_KEY) — ИИ не сможет отвечать, клиенты сразу уйдут менеджерам.
        </div>
      )}
      {data.status.ok === false && (
        <div className="mb-2 flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>ИИ не отвечает{data.status.error ? `: ${data.status.error}` : ''}{data.status.at ? ` (${timeRu(data.status.at)})` : ''}. Клиентов сразу получают менеджеры.</span>
        </div>
      )}

      <ul className="divide-y divide-surface-100 rounded-xl border border-surface-200 dark:divide-surface-700 dark:border-surface-700" aria-label="ИИ по аккаунтам">
        {data.accounts.length === 0 && <li className="px-3 py-2.5 text-[13px] text-surface-500">Нет подключённых аккаунтов</li>}
        {data.accounts.map(a => (
          <li key={a.accountId} className="flex items-center gap-3 px-3 py-2.5">
            <button type="button" role="switch" aria-checked={a.enabled} aria-label={`ИИ для @${a.username || a.accountId}`}
              disabled={save.isPending}
              onClick={() => save.mutate({ accountId: a.accountId, enabled: !a.enabled })}
              className={clsx('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60',
                a.enabled ? 'bg-primary-600' : 'bg-surface-300 dark:bg-surface-600')}>
              <span className={clsx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', a.enabled ? 'left-[22px]' : 'left-0.5')} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-medium text-surface-900 dark:text-white">@{a.username || a.accountId}</div>
              <div className="text-[12px] text-surface-500">{a.enabled ? 'ИИ отвечает новым клиентам' : 'Выключен — отвечают менеджеры'}</div>
            </div>
          </li>
        ))}
      </ul>

      <label className="mt-3 block text-[12.5px] font-medium text-surface-700 dark:text-surface-200" htmlFor="ai-about">
        Что ИИ знает о компании и услугах
      </label>
      <p className="mb-1 text-[12px] text-surface-500">Без цен — их ИИ не называет. На это описание он опирается в ответах.</p>
      <textarea id="ai-about" value={about} onChange={e => setAbout(e.target.value)} rows={8} maxLength={4000}
        className="input resize-y !text-[13px] leading-snug" />
      <div className="mt-1.5 flex items-center gap-2">
        <span className="text-[11.5px] text-surface-400">{about.length} / 4000</span>
        <button type="button" className="ml-auto text-[12px] text-surface-500 hover:text-surface-700 dark:hover:text-surface-300"
          onClick={() => setAbout(data.defaultAbout)}>Вернуть исходный текст</button>
        <button type="button" className="btn-primary !py-1.5 !text-[13px]" disabled={!aboutChanged || save.isPending}
          onClick={() => save.mutate({ about })}>
          {save.isPending ? 'Сохраняю…' : 'Сохранить'}
        </button>
      </div>

      <button type="button" onClick={() => setShowLog(v => !v)} aria-expanded={showLog}
        className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-medium text-primary-700 hover:underline dark:text-primary-300">
        <ChevronDown size={14} className={clsx('transition-transform', showLog && 'rotate-180')} />
        Кому ИИ передал клиентов
      </button>
      {showLog && (
        <div className="mt-2">
          {log.isLoading && <p className="text-[12.5px] text-surface-400">Загружаю…</p>}
          {log.data && log.data.length === 0 && <p className="text-[12.5px] text-surface-500">ИИ ещё никого не передавал.</p>}
          {log.data && log.data.length > 0 && (
            <ul className="divide-y divide-surface-100 rounded-xl border border-surface-200 text-[12.5px] dark:divide-surface-700 dark:border-surface-700">
              {log.data.map(h => (
                <li key={h.id} className="px-3 py-2">
                  <div className="flex items-baseline gap-2">
                    <Link to={`/direct?c=${h.conversationId}`} className="min-w-0 truncate font-medium text-surface-900 hover:underline dark:text-white">{h.client}</Link>
                    <span className="ml-auto shrink-0 text-[11.5px] text-surface-400">{timeRu(h.at)}</span>
                  </div>
                  <div className="text-surface-500">
                    {h.manager ? `→ ${h.manager}` : h.reason === 'not_sales' ? 'без менеджера' : '→ менеджер не найден'}
                    {' · '}{h.reasonText}{h.topic ? ` (${h.topic})` : ''}
                    {h.alertedAt && !h.contactedAt && <span className="text-amber-700 dark:text-amber-300"> · не связался за 30 мин</span>}
                    {h.contactedAt && <span> · связался</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
