import { useEffect, useMemo, useState } from 'react'
import { useForm, useWatch, Controller } from 'react-hook-form'
import { DateTimePicker } from '@/components/ui/DatePicker'
import { CollapsibleField } from '@/components/ui/CollapsibleField'
import { useTranslation } from '@/i18n'
import { useAuthStore } from '@/store/auth.store'
import { Check, ChevronDown, ArrowUp, ArrowDown, X as XIcon, Plus } from 'lucide-react'
import clsx from 'clsx'

/** Группировка исполнителей по специализации (роли). Каждая группа —
 *  свой блок с заголовком, чтобы PM видел список структурированно
 *  (1 SMM, 1 видеограф, и т.д.). Порядок задаёт визуальный приоритет.
 *  Имя группы показывается в форме как «🎬 Видеографы».
 *  Монтажёры и дизайнеры — одна группа (роль «Монтажёр-дизайнер», 18.11.2026). */
const ASSIGNEE_GROUPS: Array<{ id: string; label: string; roles: string[] }> = [
  { id: 'smm',        label: '📱 SMM-специалисты',      roles: ['smm_specialist'] },
  { id: 'video',      label: '🎬 Видеографы',           roles: ['videographer'] },
  { id: 'editors',    label: '🎞 Монтажёры-дизайнеры',  roles: ['video_editor'] },
  { id: 'targeting',  label: '🎯 Таргетологи',          roles: ['targetologist'] },
  { id: 'dev',        label: '💻 Разработка',           roles: ['developer', 'pm_dev'] },
  { id: 'sales',      label: '💰 Менеджеры по продажам',roles: ['sales_manager_smm', 'sales_manager_dev'] },
  { id: 'directors',  label: '👔 Руководители направлений', roles: ['smm_director'] },
  { id: 'leadership', label: '👑 Руководство',          roles: ['admin', 'founder'] },
]
const OTHER_GROUP = { id: 'other', label: '👤 Прочие сотрудники' }

/** Срок задачи в форме — «настенное» время Душанбе 'YYYY-MM-DDTHH:MM'
 *  (15.11.2026). Раньше на сервер уходила наивная строка, и колонка
 *  timestamp хранила её как UTC: введённые 18:00 показывались и напоминались
 *  в 23:00. Теперь форма шлёт абсолютный момент (ISO с Z), как быстрая форма
 *  календаря, а при правке показывает срок по Душанбе — так же, как списки. */
const DUSHANBE_OFFSET = '+05:00' // круглый год, без перевода часов
function deadlineToIso(v: string | undefined | null): string | undefined {
  if (!v) return undefined
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return new Date(`${v}:00${DUSHANBE_OFFSET}`).toISOString()
  // Голая дата (клик по дню календаря без выбора времени) — полдень, как в
  // быстрой форме календаря.
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00${DUSHANBE_OFFSET}`).toISOString()
  const d = new Date(v)
  return isNaN(d.getTime()) ? v : d.toISOString()
}
function isoToDushanbeInput(v: string | Date | undefined | null): string {
  if (!v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dushanbe', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

interface TaskFormProps {
  onSubmit: (data: any) => void
  onClose: () => void
  loading?: boolean
  initial?: any
  projects?: any[]
  employees?: any[]
  /** If set, hides project selector and uses this fixed project id */
  fixedProjectId?: string
  /** Pre-fill deadline (e.g. from calendar date click) */
  initialDeadline?: string
  isAdmin?: boolean
  currentUserId?: string
}

export default function TaskForm({
  onSubmit, onClose, loading, initial, projects, employees,
  fixedProjectId, initialDeadline, isAdmin, currentUserId,
}: TaskFormProps) {
  const { register, handleSubmit, reset, control, formState: { errors } } = useForm()
  const { t } = useTranslation()
  const authUser = useAuthStore(s => s.user)
  // Личные задачи (scope='personal') не привязаны к проекту — поле «Проект»
  // у них необязательное. Применяется ко всем ролям, кто открыл такую задачу
  // в форме (МП открывает auto-задачи из Базы клиентов и т.п.).
  const isPersonalTask = initial?.scope === 'personal'
  // Multi-assignee: список выбранных user-id (исполнителей задачи).
  // Для admin'а — управляется чекбоксами; для не-admin'а — всегда [currentUserId].
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([])
  const toggleAssignee = (uid: string) => {
    setSelectedAssignees(prev =>
      prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid],
    )
  }

  // Watch the selected projectId so we can filter assignees by project members
  const selectedProjectId = useWatch({ control, name: 'projectId' }) || fixedProjectId

  // Исполнителем можно назначить любого действующего сотрудника — список не
  // режется до команды проекта (иначе у проекта, где в команде один менеджер,
  // в дропдауне оставался только он). Участников выбранного проекта помечаем
  // бейджем «команда проекта» и поднимаем наверх внутри своих групп.
  const assignableEmployees = useMemo(() => {
    return (employees || []).filter((e: any) => {
      // Без учётной записи назначать нельзя — assigneeId ссылается на users.
      if (!(e.userId || e.user?.id)) return false
      if ((e.status || 'active') === 'inactive') return false
      if (e.user && (e.user.isBlocked || e.user.isActive === false)) return false
      return true
    })
  }, [employees])

  // Поиск по списку исполнителей — он теперь общекорпоративный, без фильтра
  // легко потерять нужного человека.
  const [assigneeSearch, setAssigneeSearch] = useState('')
  const shownEmployees = useMemo(() => {
    const q = assigneeSearch.trim().toLowerCase()
    if (!q) return assignableEmployees
    return assignableEmployees.filter((e: any) =>
      String(e.fullName || e.name || '').toLowerCase().includes(q) ||
      String(e.position || '').toLowerCase().includes(q),
    )
  }, [assignableEmployees, assigneeSearch])

  const teamIds = useMemo(() => {
    const ids = new Set<string>()
    const project = (projects || []).find((p: any) => p.id === selectedProjectId)
    for (const m of project?.members || []) ids.add(m.id)
    if (project?.managerId) ids.add(project.managerId)
    return ids
  }, [selectedProjectId, projects])

  useEffect(() => {
    if (initial) {
      reset({
        title: initial.title || '',
        description: initial.description || '',
        projectId: initial.projectId || fixedProjectId || '',
        assigneeId: initial.assigneeId || '',
        priority: initial.priority || 'medium',
        deadline: initial.deadline ? isoToDushanbeInput(initial.deadline) : (initialDeadline || ''),
        targetCount: initial.targetCount || '',
        // Wave 17: расширенные поля задач (TZ п.5)
        reviewerId: initial.reviewerId || '',
        estimatedHours: initial.estimatedHours ?? '',
        actualCompletionHours: initial.actualCompletionHours ?? '',
        deliveryType: initial.deliveryType || '',
        qualityScore: initial.qualityScore ?? '',
        acceptedOnFirstTry: !!initial.acceptedOnFirstTry,
      })
      // Multi-assignee: берём из initial.assignees, fallback к одиночному
      // assigneeId для старых задач/совместимости.
      const fromArr: string[] = Array.isArray(initial.assignees)
        ? initial.assignees.map((a: any) => a.userId).filter(Boolean)
        : []
      const fromSingle = initial.assigneeId ? [initial.assigneeId] : []
      setSelectedAssignees(fromArr.length > 0 ? fromArr : fromSingle)
    } else {
      reset({
        title: '',
        description: '',
        projectId: fixedProjectId || '',
        assigneeId: isAdmin ? '' : (currentUserId || ''),
        priority: 'medium',
        deadline: initialDeadline || '',
        reviewerId: '',
        estimatedHours: '',
        actualCompletionHours: '',
        deliveryType: '',
        qualityScore: '',
        acceptedOnFirstTry: false,
      })
      setSelectedAssignees(isAdmin ? [] : (currentUserId ? [currentUserId] : []))
    }
  }, [initial, reset, fixedProjectId, initialDeadline, isAdmin, currentUserId])

  const submit = (data: any) => {
    // Multi-assignee: для admin-а используем чекбокс-список selectedAssignees;
    // для остальных — только сам исполнитель = currentUserId.
    const finalIds = isAdmin
      ? selectedAssignees
      : (currentUserId ? [currentUserId] : [])
    if (isAdmin && finalIds.length === 0) {
      alert('Выберите хотя бы одного исполнителя')
      return
    }
    // Правка: исполнителей шлём, только если их реально поменяли (15.11.2026).
    // Раньше форма всегда отправляла assigneeIds — у не-руководителя это был
    // [он сам], и правка чужой задачи переназначала её на него.
    const isEdit = !!initial?.id
    const initialIds: string[] = Array.isArray(initial?.assignees) && initial.assignees.length > 0
      ? initial.assignees.map((a: any) => a.userId).filter(Boolean)
      : (initial?.assigneeId ? [initial.assigneeId] : [])
    const assigneesChanged = !isEdit || (isAdmin && (
      finalIds.length !== initialIds.length || finalIds.some((id, i) => id !== initialIds[i])
    ))
    onSubmit({
      title: data.title,
      description: data.description || undefined,
      // Для личных задач пустой projectId отправляем как null — иначе бэк
      // примет пустую строку и в БД останется некорректное значение.
      projectId: fixedProjectId || data.projectId || null,
      // Старое поле для совместимости + новый массив
      ...(assigneesChanged ? { assigneeId: finalIds[0], assigneeIds: finalIds } : {}),
      priority: data.priority,
      deadline: deadlineToIso(data.deadline),
      targetCount: data.targetCount ? Number(data.targetCount) : undefined,
      // Wave 17 поля
      reviewerId: data.reviewerId || undefined,
      estimatedHours: data.estimatedHours !== '' ? Number(data.estimatedHours) : undefined,
      actualCompletionHours: data.actualCompletionHours !== '' ? Number(data.actualCompletionHours) : undefined,
      deliveryType: data.deliveryType || undefined,
      qualityScore: data.qualityScore !== '' ? Number(data.qualityScore) : undefined,
      acceptedOnFirstTry: !!data.acceptedOnFirstTry,
    })
  }

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4">
      <div>
        <label className="label">{t('tasks.name')} *</label>
        <input {...register('title', { required: true })} className="input" />
        {errors.title && <p className="text-xs text-red-500 mt-1">{t('tasks.name')} обязательно</p>}
      </div>
      <CollapsibleField
        label={t('tasks.description')}
        defaultOpen={!!initial?.description}
        hint={initial?.description ? 'заполнено' : ''}
      >
        <textarea {...register('description')} className="input resize-none" rows={3} />
      </CollapsibleField>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {!fixedProjectId && projects && (
          <div>
            <label className="label">
              {t('tasks.project')}{!isPersonalTask && ' *'}
              {isPersonalTask && (
                <span className="text-xs text-surface-400 font-normal ml-1">— необязательно</span>
              )}
            </label>
            <select {...register('projectId', { required: !isPersonalTask })} className="input">
              <option value="">{isPersonalTask ? '— Без проекта —' : t('common.selectOption')}</option>
              {projects.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {errors.projectId && !isPersonalTask && (
              <p className="text-xs text-red-500 mt-1">{t('tasks.project')} обязательно</p>
            )}
          </div>
        )}
        {!isAdmin ? (
          <div>
            <label className="label">{t('tasks.assignee')} *</label>
            <input
              type="text"
              value={authUser?.name || ''}
              readOnly
              className="input bg-surface-50 dark:bg-surface-800 cursor-not-allowed"
              title="Сотрудники могут создавать задачи только для себя"
            />
            <input type="hidden" {...register('assigneeId')} value={currentUserId || ''} />
          </div>
        ) : employees && (
          <div className="sm:col-span-2">
            <label className="label">
              Исполнители <span className="text-red-500">*</span>
              <span className="text-[11px] text-surface-400 ml-1">
                (можно выбрать нескольких — задача завершится когда все отметят свою часть)
              </span>
            </label>
            {assignableEmployees.length === 0 ? (
              <p className="text-xs text-surface-600 dark:text-surface-400">Нет доступных сотрудников</p>
            ) : (
              <>
                <input
                  type="text"
                  value={assigneeSearch}
                  onChange={e => setAssigneeSearch(e.target.value)}
                  placeholder="Поиск по имени или должности…"
                  className="input text-sm mb-2"
                />
                <AssigneeGroupedList
                  employees={shownEmployees}
                  selected={selectedAssignees}
                  onToggle={toggleAssignee}
                  teamIds={teamIds}
                />
              </>
            )}
            {selectedAssignees.length > 0 && (
              <AssigneeQueueEditor
                queue={selectedAssignees}
                employees={employees || []}
                setQueue={setSelectedAssignees}
              />
            )}
          </div>
        )}
        <div>
          <label className="label">{t('common.priority')} *</label>
          <select {...register('priority', { required: true })} className="input">
            {['low', 'medium', 'high', 'critical'].map(p => (
              <option key={p} value={p}>{t(`priorities.${p}`)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">{t('tasks.deadline')} *</label>
          <Controller
            name="deadline"
            control={control}
            rules={{ required: true }}
            render={({ field }) => <DateTimePicker value={field.value || ''} onChange={field.onChange} />}
          />
          {errors.deadline && <p className="text-xs text-red-500 mt-1">{t('tasks.deadline')} обязательно</p>}
        </div>
      </div>

      {/* Wave 17: расширенные поля задачи (TZ п.5) — необязательные */}
      {isAdmin && (
        <details className="border border-surface-200 dark:border-surface-700 rounded-lg p-3 bg-surface-50 dark:bg-surface-800/50">
          <summary className="cursor-pointer text-sm font-medium select-none">Доп. поля: проверяющий, тип результата, оценка качества</summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            <div>
              <label className="label">Проверяющий (PM/reviewer)</label>
              <select {...register('reviewerId')} className="input">
                <option value="">— Не назначен —</option>
                {assignableEmployees.map((e: any) => (
                  <option key={e.userId || e.id} value={e.userId || e.id}>{e.fullName || e.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Тип результата (delivery_type)</label>
              <select {...register('deliveryType')} className="input">
                <option value="">— Не указан —</option>
                <option value="post">Post</option>
                <option value="reel">Reel</option>
                <option value="story">Story</option>
                <option value="design">Design</option>
                <option value="ad">Ad</option>
                <option value="video">Video</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="label">Estimated time (часов)</label>
              <input type="number" step="0.25" min="0" {...register('estimatedHours')} className="input" placeholder="0" />
            </div>
            <div>
              <label className="label">Actual completion (часов)</label>
              <input type="number" step="0.25" min="0" {...register('actualCompletionHours')} className="input" placeholder="0" />
            </div>
            <div>
              <label className="label">Quality score (1-10)</label>
              <input type="number" min="1" max="10" step="1" {...register('qualityScore')} className="input" placeholder="—" />
            </div>
            <label className="inline-flex items-center gap-2 mt-6 text-sm cursor-pointer select-none">
              <input type="checkbox" {...register('acceptedOnFirstTry')} className="rounded" />
              Принято с первого раза
            </label>
          </div>
        </details>
      )}

      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onClose} disabled={loading} className="btn-secondary">{t('common.cancel')}</button>
        <button type="submit" disabled={loading} className="btn-primary min-w-[110px] justify-center">
          {loading ? (
            <>
              <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray="32" strokeDashoffset="12" opacity="0.3"/>
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray="10" strokeDashoffset="0"/>
              </svg>
              {initial ? 'Сохранение...' : 'Создание...'}
            </>
          ) : (
            initial ? t('common.save') : t('common.create')
          )}
        </button>
      </div>
    </form>
  )
}

/** Очередь шагов workflow — sequential список выбранных исполнителей.
 *  Каждый шаг: номер, имя, кнопки ↑ ↓ (поменять порядок), + (повторить
 *  этого человека на ещё одном шаге в конце), × (удалить шаг).
 *  Дубликаты разрешены: один сотрудник может быть на нескольких шагах. */
function AssigneeQueueEditor({ queue, employees, setQueue }: {
  queue: string[]
  employees: any[]
  setQueue: (next: string[]) => void
}) {
  const nameOf = (uid: string) => {
    const e = employees.find((x: any) => (x.userId || x.id) === uid)
    return e?.fullName || e?.name || '—'
  }
  const positionOf = (uid: string) => {
    const e = employees.find((x: any) => (x.userId || x.id) === uid)
    return e?.position || ''
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= queue.length) return
    const next = queue.slice()
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    setQueue(next)
  }
  const remove = (idx: number) => {
    const next = queue.slice()
    next.splice(idx, 1)
    setQueue(next)
  }
  const duplicate = (uid: string) => {
    setQueue([...queue, uid])
  }

  return (
    <div className="mt-3 rounded-lg border border-primary-200 dark:border-primary-900/50 bg-primary-50/30 dark:bg-primary-900/10 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-primary-700 dark:text-primary-400 flex items-center gap-1">
          📋 Очередь шагов ({queue.length})
        </span>
        <span className="text-[11px] text-surface-500 dark:text-surface-400">
          Задача пойдёт по этому порядку
        </span>
      </div>
      <ol className="space-y-1.5">
        {queue.map((uid, idx) => (
          <li
            key={`${uid}-${idx}`}
            className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700"
          >
            <span className="w-5 h-5 rounded-full bg-primary-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
              {idx + 1}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{nameOf(uid)}</div>
              {positionOf(uid) && (
                <div className="text-[10px] text-surface-400 truncate">{positionOf(uid)}</div>
              )}
            </div>
            <button type="button" onClick={() => move(idx, idx - 1)} disabled={idx === 0}
              className="p-1 rounded hover:bg-surface-100 dark:hover:bg-surface-700 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Выше">
              <ArrowUp size={13} />
            </button>
            <button type="button" onClick={() => move(idx, idx + 1)} disabled={idx === queue.length - 1}
              className="p-1 rounded hover:bg-surface-100 dark:hover:bg-surface-700 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Ниже">
              <ArrowDown size={13} />
            </button>
            <button type="button" onClick={() => duplicate(uid)}
              className="p-1 rounded hover:bg-green-50 dark:hover:bg-green-900/20 text-green-600 dark:text-green-400"
              title="Повторить (добавить ещё одним шагом в конце)">
              <Plus size={13} />
            </button>
            <button type="button" onClick={() => remove(idx)}
              className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500"
              title="Убрать шаг">
              <XIcon size={13} />
            </button>
          </li>
        ))}
      </ol>
      <p className="text-[10px] text-surface-500 dark:text-surface-400 leading-snug">
        Один и тот же сотрудник может быть на нескольких шагах. Например: SMM пишет промпт →
        Монтажёр-дизайнер делает макет → SMM публикует. Кнопка <Plus className="inline" size={9}/> — повторить.
      </p>
    </div>
  )
}

/** Сгруппированный по специализации список исполнителей.
 *  Каждая группа сворачиваемая, заголовок показывает общий счётчик и
 *  сколько уже выбрано из этой группы. */
function AssigneeGroupedList({ employees, selected, onToggle, teamIds }: {
  employees: any[]
  selected: string[]
  onToggle: (uid: string) => void
  /** Участники выбранного проекта — идут первыми в своей группе и получают
   *  бейдж «в команде». Назначить при этом можно кого угодно. */
  teamIds?: Set<string>
}) {
  // Группируем по user.role (+ secondaryRole — сотрудник с двумя ролями,
  // например «Видеограф / Монтажёр-дизайнер», появляется в ОБЕИХ группах).
  // Если ни одна роль не покрыта — кладём в OTHER.
  const grouped = useMemo(() => {
    const buckets: Record<string, any[]> = {}
    for (const g of ASSIGNEE_GROUPS) buckets[g.id] = []
    buckets[OTHER_GROUP.id] = []
    for (const e of employees) {
      const role = e.user?.role || e.role || ''
      const secondary = e.user?.secondaryRole || e.secondaryRole || ''
      const primaryGroup = ASSIGNEE_GROUPS.find(g => g.roles.includes(role))
      const secondaryGroup = secondary
        ? ASSIGNEE_GROUPS.find(g => g.roles.includes(secondary))
        : undefined
      if (primaryGroup) buckets[primaryGroup.id].push(e)
      if (secondaryGroup && secondaryGroup.id !== primaryGroup?.id) {
        buckets[secondaryGroup.id].push(e)
      }
      if (!primaryGroup && !secondaryGroup) buckets[OTHER_GROUP.id].push(e)
    }
    // Внутри группы: участники проекта сверху, дальше по алфавиту.
    for (const id of Object.keys(buckets)) {
      buckets[id].sort((a: any, b: any) => {
        const at = teamIds?.has(a.userId || a.id) ? 0 : 1
        const bt = teamIds?.has(b.userId || b.id) ? 0 : 1
        if (at !== bt) return at - bt
        return String(a.fullName || a.name || '').localeCompare(String(b.fullName || b.name || ''), 'ru')
      })
    }
    return buckets
  }, [employees, teamIds])

  // По умолчанию все группы развёрнуты
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const toggleGroup = (id: string) => {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const allGroups = [...ASSIGNEE_GROUPS, OTHER_GROUP]
  const visibleGroups = allGroups.filter(g => (grouped[g.id]?.length ?? 0) > 0)

  if (visibleGroups.length === 0) {
    return <p className="text-xs text-surface-400 dark:text-surface-500">Нет доступных сотрудников</p>
  }

  return (
    <div className="rounded-lg border border-surface-200 dark:border-surface-700 max-h-72 overflow-y-auto divide-y divide-surface-100 dark:divide-surface-700">
      {visibleGroups.map(g => {
        const list = grouped[g.id]
        const isCollapsed = collapsed.has(g.id)
        const selectedInGroup = list.filter((e: any) => selected.includes(e.userId || e.id)).length
        return (
          <div key={g.id}>
            <button
              type="button"
              onClick={() => toggleGroup(g.id)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400 bg-surface-50 dark:bg-surface-800/40 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
            >
              <span className="flex items-center gap-2">
                <ChevronDown size={12} className={clsx('transition-transform', isCollapsed && '-rotate-90')} />
                {g.label}
                <span className="text-[10px] text-surface-400 normal-case font-normal">
                  · {list.length}
                </span>
              </span>
              {selectedInGroup > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 normal-case font-medium">
                  выбрано {selectedInGroup}
                </span>
              )}
            </button>
            {!isCollapsed && (
              <ul className="divide-y divide-surface-100 dark:divide-surface-700">
                {list.map((e: any) => {
                  const uid = e.userId || e.id
                  const isSel = selected.includes(uid)
                  return (
                    <li
                      key={e.id}
                      onClick={() => onToggle(uid)}
                      className={clsx(
                        'flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors',
                        isSel ? 'bg-primary-50 dark:bg-primary-900/20' : 'hover:bg-surface-50 dark:hover:bg-surface-800/50',
                      )}
                    >
                      <span className={clsx(
                        'w-4 h-4 rounded border-2 flex items-center justify-center shrink-0',
                        isSel ? 'bg-primary-600 border-primary-600' : 'border-surface-300 dark:border-surface-500',
                      )}>
                        {isSel && <Check size={10} className="text-white" strokeWidth={3} />}
                      </span>
                      <span className="text-sm flex-1 truncate">{e.fullName || e.name}</span>
                      {teamIds?.has(uid) && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 shrink-0"
                          title="Участник выбранного проекта">
                          в команде
                        </span>
                      )}
                      {e.position && <span className="text-xs text-surface-400 truncate">— {e.position}</span>}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}
