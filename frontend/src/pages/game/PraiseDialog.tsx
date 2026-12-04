// «Игра» (04.12.2026): окно «Похвалить» — грузится лениво (React.lazy) при первом
// нажатии «Похвалить», чтобы не тянуть его в первую загрузку страниц основателя.
import { useEffect, useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Loader2, Star } from 'lucide-react'
import { Modal } from '@/components/ui'
import { errorText } from '@/components/sales/leadUtils'
import { gameApi, gameKeys } from '@/services/game.api'
import { FOCUS, MUTED, type PraiseTarget } from './founderKit'

const PRAISE_MAX = 300

/**
 * «Похвалить» — маленькое окно с текстом → POST /game/praise. Сервер кладёт
 * событие, звонит в колокольчик и пишет в Telegram; в городе человека
 * появляется памятная звезда (+20 опыта ему).
 */
export default function PraiseDialog({ target, onClose, onSent }: {
  target: PraiseTarget | null
  onClose: () => void
  onSent?: (userId: string) => void
}) {
  const qc = useQueryClient()
  const id = useId()
  const [text, setText] = useState('')
  const [err, setErr] = useState<string | null>(null)
  // Новый человек — новый черновик.
  useEffect(() => { setText(''); setErr(null) }, [target?.id])

  const send = useMutation({
    mutationFn: (p: { userId: string; text: string }) => gameApi.praise(p.userId, p.text),
    onSuccess: (_res, p) => {
      toast.success(`Звезда отправлена: ${target?.name ?? ''}`.trim())
      qc.invalidateQueries({ queryKey: gameKeys.team })
      qc.invalidateQueries({ queryKey: gameKeys.city })
      onSent?.(p.userId)
      onClose()
    },
    onError: (e: unknown) => setErr(errorText(e, 'Не удалось отправить. Проверьте связь и попробуйте ещё раз.')),
  })

  const submit = () => {
    const t = text.trim()
    if (t.length < 2) { setErr('Напишите, за что хвалите — хотя бы пару слов'); return }
    if (!target) return
    setErr(null)
    send.mutate({ userId: target.id, text: t })
  }

  return (
    <Modal open={!!target} onClose={onClose} title={target ? `Похвалить: ${target.name}` : 'Похвалить'} size="sm" closeOnBackdropClick={false}>
      <form
        className="flex flex-col gap-3"
        onSubmit={e => { e.preventDefault(); submit() }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-t`} className="label mb-0">За что хвалите</label>
          <textarea
            id={`${id}-t`}
            rows={3}
            maxLength={PRAISE_MAX}
            value={text}
            onChange={e => { setText(e.target.value); if (err) setErr(null) }}
            aria-invalid={!!err}
            aria-describedby={`${id}-h${err ? ` ${id}-e` : ''}`}
            className="input min-h-[88px] resize-y py-2 text-base sm:text-sm"
            placeholder="Например: сдала все рилсы раньше срока"
          />
          <span id={`${id}-h`} className={clsx('text-xs', MUTED)}>
            {target ? `${target.name} увидит это в колокольчике и в Telegram, в городе появится звезда.` : ''} {text.length}/{PRAISE_MAX}
          </span>
          {err && <p id={`${id}-e`} role="alert" className="text-xs text-red-500">{err}</p>}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={clsx('btn-secondary min-h-[44px]', FOCUS)}>Отмена</button>
          <button type="submit" disabled={send.isPending} className={clsx('btn-primary min-h-[44px]', FOCUS)}>
            {send.isPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Star size={16} aria-hidden="true" />}
            Отправить звезду
          </button>
        </div>
      </form>
    </Modal>
  )
}
