// «Игра» (04.12.2026): настройка фонда Цитадели — только основателю.
// Счёт «Фонд «Студия»» заводится в «Финансах»; здесь пока вписывается его
// id или название (выбор из списка счетов — позже). PUT /game/settings.
import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { gameApi, gameKeys, type GameSettingsBody } from '@/services/game.api'
import { Hint, errorText } from './gameUi'

export default function FundSettingsForm({ accountName, need, onSaved }: {
  accountName?: string | null
  need?: number | null
  onSaved?: () => void
}) {
  const qc = useQueryClient()
  const id = useId()
  const [account, setAccount] = useState(accountName ?? '')
  const [sum, setSum] = useState(need ? String(need) : '')
  const [start, setStart] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (body: GameSettingsBody) => gameApi.saveSettings(body),
    onSuccess: data => {
      qc.setQueryData(gameKeys.city, data)
      // Цитадель видна и в «Моём городе», и в городе основателя — пусть перечитаются.
      qc.invalidateQueries({ queryKey: gameKeys.all, refetchType: 'none' })
      toast.success('Фонд Цитадели сохранён')
      onSaved?.()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось сохранить фонд. Проверьте счёт и попробуйте ещё раз.')),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const acc = account.trim()
    if (!acc) { setErr('Впишите id или название счёта из «Финансов»'); return }
    const n = sum.trim() ? Number(sum.replace(/\s/g, '').replace(',', '.')) : undefined
    if (n !== undefined && (!Number.isFinite(n) || n <= 0)) { setErr('Сумма — положительное число в сомони'); return }
    setErr(null)
    // В теле — только заполненные поля: сервер отклоняет лишние (forbidNonWhitelisted).
    const body: GameSettingsBody = { accountId: acc }
    if (n !== undefined) body.need = Math.round(n)
    if (start) body.startDate = start
    save.mutate(body)
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3" aria-describedby={err ? `${id}-err` : undefined}>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-acc`} className="inline-flex items-center gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-200">
          Счёт фонда <Hint text="id или название счёта из «Финансов»" />
        </label>
        <input
          id={`${id}-acc`}
          className="input min-h-[44px]"
          value={account}
          onChange={e => setAccount(e.target.value)}
          placeholder="Фонд «Студия»"
          aria-invalid={!!err && !account.trim()}
          autoComplete="off"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-need`} className="text-sm font-medium text-surface-700 dark:text-surface-200">
            Сколько нужно на студию, с.
          </label>
          <input
            id={`${id}-need`}
            className="input no-spin min-h-[44px]"
            inputMode="numeric"
            value={sum}
            onChange={e => setSum(e.target.value)}
            placeholder="необязательно"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-start`} className="inline-flex items-center gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-200">
            Начало игры <Hint text="С какого дня считать кирпичи. По умолчанию 1 октября 2026." />
          </label>
          <input id={`${id}-start`} type="date" className="input min-h-[44px]" value={start} onChange={e => setStart(e.target.value)} />
        </div>
      </div>
      {err && <p id={`${id}-err`} role="alert" className="text-sm text-[color:var(--g-late)]">{err}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary min-h-[44px]" disabled={save.isPending}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить фонд'}
        </button>
      </div>
    </form>
  )
}
