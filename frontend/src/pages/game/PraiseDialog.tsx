// «Игра» (04.12.2026): окно «Похвалить» — грузится лениво (React.lazy) при первом
// нажатии «Похвалить», чтобы не тянуть его в первую загрузку страниц основателя.
// v3.1: игровой лист (GameSheet) вместо окна CRM; пояснение — в подсказке, на экране — поле и кнопка.
import { useEffect, useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Loader2, Star } from 'lucide-react'
import { errorText } from '@/components/sales/leadUtils'
import { gameApi, gameKeys } from '@/services/game.api'
import type { PraiseTarget } from './founderKit'
import GameSheet from './rewards/GameSheet'
import './founder.css'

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
    <GameSheet open={!!target} onClose={onClose} title={target ? `Похвалить: ${target.name}` : 'Похвалить'} width={420}>
      <form className="gfd gsh-sec" onSubmit={e => { e.preventDefault(); submit() }}>
        <label htmlFor={`${id}-t`} className="gsh-h"
          data-tip-t="Звезда" data-tip={target ? `${target.name} увидит это в колокольчике и в Telegram, в городе появится звезда.` : 'Человек увидит это в колокольчике и в Telegram.'}>
          За что хвалите
        </label>
        <textarea
          id={`${id}-t`}
          rows={3}
          maxLength={PRAISE_MAX}
          value={text}
          data-autofocus=""
          onChange={e => { setText(e.target.value); if (err) setErr(null) }}
          aria-invalid={!!err}
          aria-describedby={`${id}-h${err ? ` ${id}-e` : ''}`}
          className="gsh-input"
          style={{ minHeight: 96, fontSize: 16 }}
          placeholder="Например: сдала все рилсы раньше срока"
        />
        <span id={`${id}-h`} className="gfd-small" style={{ alignSelf: 'flex-end', fontVariantNumeric: 'tabular-nums' }}>{text.length}/{PRAISE_MAX}</span>
        {err && <p id={`${id}-e`} role="alert" className="gfd-small" style={{ margin: 0, color: '#F87171' }}>{err}</p>}
        <div className="gfd-two">
          <button type="button" onClick={onClose} className="gsh-btn">Отмена</button>
          <button type="submit" disabled={send.isPending} aria-busy={send.isPending} className="gsh-btn" data-main="">
            {send.isPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Star size={16} aria-hidden="true" />}
            Отправить звезду
          </button>
        </div>
      </form>
    </GameSheet>
  )
}
