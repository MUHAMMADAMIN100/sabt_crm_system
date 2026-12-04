/**
 * «Мой город» v3 (05.12.2026, п.5): ребята развивают бизнес, в команде которого они есть.
 * Две короткие заявки мэру (или основателю): «Идея» — что можно сделать; «Изучил» — что
 * разобрали (конкуренты, урок, кейс). Поля: коротко (до 120), подробнее (до 300), ссылка,
 * здание — по желанию. Опыт — после подтверждения (не больше 3 в неделю каждого вида — сервер).
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { gameApiV3, gameKeys } from '@/services/game.api'
import type { FactRequestKind, MyProjectTown } from '@/types/game'
import { errorText } from '../../gameUi'
import GameSheet from '../../rewards/GameSheet'

export type NoteKind = Exclude<FactRequestKind, 'result'>

const META: Record<NoteKind, { title: string; ph: string; ok: string }> = {
  idea: { title: 'Идея', ph: 'Что предлагаете', ok: 'Идея отправлена' },
  learning: { title: 'Изучил', ph: 'Что изучили', ok: 'Отправлено' },
}

export default function BusinessNote({ town: open, kind, onClose }: { town: MyProjectTown | null; kind: NoteKind; onClose: () => void }) {
  const qc = useQueryClient()
  // Бизнес остаётся в листе, пока тот уезжает.
  const last = useRef<MyProjectTown | null>(null)
  if (open) last.current = open
  const town = open ?? last.current
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [link, setLink] = useState('')
  const [bid, setBid] = useState('')
  useEffect(() => { setTitle(''); setNote(''); setLink(''); setBid('') }, [town?.townId, kind])
  const m = META[kind]
  const linkOk = !link.trim() || /^https?:\/\/\S+$/i.test(link.trim())
  const ok = title.trim().length > 0 && linkOk
  const send = useMutation({
    mutationFn: () => gameApiV3.request({
      townId: town!.townId, kind, title: title.trim(), note: note.trim() || undefined, link: link.trim() || undefined, buildingId: bid || undefined,
    }),
    onSuccess: () => {
      toast.success(`${m.ok} — решит ${town?.mayorName ?? 'основатель'}`)
      qc.invalidateQueries({ queryKey: gameKeys.me })
      qc.invalidateQueries({ queryKey: gameKeys.world })
      onClose()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отправить')),
  })
  return (
    <GameSheet open={!!open} onClose={onClose} title={town ? `${m.title} · ${town.name}` : m.title} width={420}>
      {town && (
        <form aria-label={`${m.title}: ${town.name}`} style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={e => { e.preventDefault(); if (ok) send.mutate() }}>
          <input className="gsh-input" data-autofocus="" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={m.ph} aria-label={m.ph} />
          <textarea className="gsh-input" value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Подробнее" aria-label="Подробнее" />
          <input className="gsh-input" value={link} onChange={e => setLink(e.target.value)} maxLength={500} inputMode="url" placeholder="Ссылка" aria-label="Ссылка на материал"
            aria-invalid={!linkOk || undefined} />
          {!linkOk && <span style={{ fontSize: 12, color: 'var(--g-late)' }}>Ссылка начинается с http:// или https://</span>}
          {town.buildings.length > 0 && (
            <div className="gsh-seg" role="group" aria-label="К какому этапу">
              <button type="button" aria-pressed={!bid} onClick={() => setBid('')}>Весь бизнес</button>
              {town.buildings.map(b => (
                <button key={b.id} type="button" aria-pressed={bid === b.id} onClick={() => setBid(b.id)}>{b.name}</button>
              ))}
            </div>
          )}
          <button type="submit" className="gsh-btn" data-main="" disabled={!ok || send.isPending} aria-busy={send.isPending}>Отправить</button>
        </form>
      )}
    </GameSheet>
  )
}
