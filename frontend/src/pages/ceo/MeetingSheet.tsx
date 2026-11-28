// «Запланировать 1:1» (CEO_SPEC §4.2): встреча календаря (kind=meeting) с
// одним сотрудником через тот же POST /tasks, что и форма календаря. CRM
// сама посчитает её в «1:1 запланировано».
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui'
import { errorText } from '@/components/sales/leadUtils'
import { tasksApi } from '@/services/api.service'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { dushanbeIso, shortDay } from '@/lib/ceo'
import type { CeoWeekView } from '@/types/ceo'

export default function MeetingSheet({ open, onClose, week }: { open: boolean; onClose: () => void; week: CeoWeekView }) {
  return (
    <Modal open={open} onClose={onClose} title="Встреча 1:1" size="md">
      <MeetingForm key={week.weekStart} week={week} onClose={onClose} />
    </Modal>
  )
}

function MeetingForm({ week, onClose }: { week: CeoWeekView; onClose: () => void }) {
  const qc = useQueryClient()
  const opts = useQuery({
    queryKey: ceoKeys.options(week.weekStart),
    queryFn: () => ceoApi.options(week.weekStart),
    staleTime: 60_000,
  })
  const inWeek = week.today >= week.weekStart && week.today <= week.weekEnd
  const [personId, setPersonId] = useState('')
  const [date, setDate] = useState(inWeek ? week.today : week.weekStart)
  const [time, setTime] = useState('15:00')
  const [location, setLocation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const people = opts.data?.people ?? []
  const person = people.find(p => p.id === personId)

  const save = async () => {
    setError(null)
    if (!person) { setError('Выберите сотрудника'); return }
    if (!date || !/^\d{2}:\d{2}$/.test(time)) { setError('Укажите день и время'); return }
    setSaving(true)
    try {
      await tasksApi.create({
        title: `1:1 с ${person.name}`,
        kind: 'meeting',
        scope: 'business',
        priority: 'medium',
        assigneeId: person.id,
        assigneeIds: [person.id],
        deadline: dushanbeIso(date, time),
        location: location.trim() || undefined,
      })
      qc.invalidateQueries({ queryKey: ceoKeys.all })
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['tasks'] })
      toast.success('Встреча 1:1 запланирована')
      onClose()
    } catch (e: unknown) {
      setError(errorText(e, 'Не удалось создать встречу'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void save() }} className="flex flex-col gap-4">
      <div>
        <label htmlFor="ceo-1on1-who" className="label">С кем</label>
        <select id="ceo-1on1-who" className="input min-h-[44px] w-full text-base sm:text-sm" value={personId}
          onChange={e => setPersonId(e.target.value)} disabled={opts.isPending}>
          <option value="">{opts.isPending ? 'Загружаем сотрудников…' : 'Выберите сотрудника'}</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {opts.isError && <p className="mt-1 text-xs text-red-500">{errorText(opts.error, 'Не удалось загрузить сотрудников.')}</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ceo-1on1-date" className="label">День</label>
          <input id="ceo-1on1-date" type="date" className="input min-h-[44px] w-full text-base sm:text-sm" value={date}
            onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label htmlFor="ceo-1on1-time" className="label">Время</label>
          <input id="ceo-1on1-time" type="time" className="input min-h-[44px] w-full text-base sm:text-sm" value={time}
            onChange={e => setTime(e.target.value)} />
        </div>
      </div>
      <div>
        <label htmlFor="ceo-1on1-where" className="label">Где (необязательно)</label>
        <input id="ceo-1on1-where" className="input min-h-[44px] w-full text-base sm:text-sm" value={location} maxLength={200}
          placeholder="Офис, Zoom…" onChange={e => setLocation(e.target.value)} />
      </div>
      <p className="text-xs text-surface-500 dark:text-surface-400">
        Встреча появится в календаре у вас и у сотрудника. В неделю {shortDay(week.weekStart)} – {shortDay(week.weekEnd)} она попадёт, если день — в её пределах.
      </p>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <button type="submit" disabled={saving} className="btn-primary min-h-[48px]">
        {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Запланировать
      </button>
    </form>
  )
}
