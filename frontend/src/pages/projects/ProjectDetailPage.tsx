import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { storiesDailyTarget } from '@/pages/smm/smmShared'
import { projectsApi, tasksApi, employeesApi, storiesApi } from '@/services/api.service'
import { invalidateAfterTaskChange, invalidateAfterProjectChange } from '@/lib/invalidateQueries'
import { useAuthStore } from '@/store/auth.store'
import { PageLoader, StatusBadge, PriorityBadge, ProgressBar, Modal, Avatar, EmptyState } from '@/components/ui'
import { ArrowLeft, Plus, Calendar, Users, CheckSquare, Edit, Trash2, Building2, Phone, Mail, MessageCircle, User, Briefcase, Save, X, UserPlus, Download, DollarSign, Check, Camera, Layers } from 'lucide-react'
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, getDay } from 'date-fns'
import { ru } from 'date-fns/locale'
import { shortenName } from '@/lib/name'
import { useTranslation } from '@/i18n'
import TaskForm from '@/components/tasks/TaskForm'
import TaskDrawer from '@/components/tasks/TaskDrawer'
import { isTaskOverdue } from '@/lib/taskStatus'
import { projectTypeLabel } from '@/lib/projectType'
import DeleteWithReasonDialog from '@/components/tasks/DeleteWithReasonDialog'
import { DatePicker } from '@/components/ui/DatePicker'
import { CollapsibleField } from '@/components/ui/CollapsibleField'
import {
  ProjectOverviewTab, ProjectActivityTab,
} from '@/components/projects/ProjectExtraTabs'
import SMM_QUESTIONS from '@/config/smm-questions'
import { downloadSmmBrief } from '@/lib/smmBrief'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { STATUS_LABELS as TASK_STATUS_LABELS } from '@/lib/taskStatus'
import ClientAccessCard from '@/components/projects/ClientAccessCard'
import { userCan } from '@/lib/permissions'
import { useBackTarget, useHistoryOverlay } from '@/lib/navMemory'
import { useUrlState } from '@/lib/urlState'
import { useSocketConnected } from '@/lib/socketState'

// Wave 11: 4-статусная модель — канбан имеет 4 колонки = 4 статуса.
// Маппер STATUS_TO_COLUMN остаётся для безопасной обработки старых
// данных, которые ещё могли остаться в кэше клиента до миграции.
const TASK_STATUSES = ['new', 'in_progress', 'done', 'cancelled']
const ALL_TASK_STATUSES = TASK_STATUSES
const STATUS_TO_COLUMN: Record<string, string> = {
  new: 'new',
  in_progress: 'in_progress',
  done: 'done',
  cancelled: 'cancelled',
  // Legacy fallbacks (на случай если в кэше осталось)
  accepted: 'in_progress', on_pm_review: 'in_progress', on_rework: 'in_progress',
  review: 'in_progress', on_client_approval: 'in_progress', approved: 'in_progress',
  returned: 'in_progress', rescheduled: 'in_progress', published: 'done',
}
type ProjectTab = 'overview' | 'tasks' | 'about' | 'client' | 'members' | 'activity'
// «Задачи» и «Активность» скрыты — по старой ссылке ?tab=tasks откроется «Обзор».
const PROJECT_TABS: readonly ProjectTab[] = ['overview', 'about', 'client', 'members']
const API_URL = import.meta.env.VITE_API_URL || ''
const fileUrl = (path: string) => path?.startsWith('http') ? path : `${API_URL}${path}`

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // «‹» — на шаг назад; открыли из уведомления в новой вкладке — на «Панель».
  const back = useBackTarget('/', 'Панель')
  // Вкладка в адресе (?tab=, с заменой шага, 08.11.2026): вернулись «Назад» —
  // та же вкладка. В адрес пускаем только видимые вкладки.
  const [activeTab, setActiveTab] = useUrlState<ProjectTab>('tab', 'overview', PROJECT_TABS)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [editingTask, setEditingTask] = useState<any>(null)
  const [deleteTaskId, setDeleteTaskId] = useState<string | null>(null)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  // Шторка задачи — шаг истории: «Назад» закрывает её, а не уходит со страницы.
  useHistoryOverlay('task', openTaskId, setOpenTaskId)
  const [draggedTask, setDraggedTask] = useState<any>(null)
  const [showEditProject, setShowEditProject] = useState(false)
  const [showEditClient, setShowEditClient] = useState(false)
  const [showAddMember, setShowAddMember] = useState(false)
  const [showChangeManager, setShowChangeManager] = useState(false)
  const [newManagerId, setNewManagerId] = useState('')
  const [projectForm, setProjectForm] = useState<any>({})
  const [clientForm, setClientForm] = useState<any>({})
  const [addMemberId, setAddMemberId] = useState('')
  const qc = useQueryClient()
  const { t } = useTranslation()
  const user = useAuthStore(s => s.user)
  // smm_director / dev_director — руководители направлений, имеют те же права
  // что и назначенный менеджер (создавать задачи, редактировать, управлять
  // составом). Бэкенд отдельно проверит направление проекта и вернёт 403 для
  // чужих. Вторая роль тоже даёт право — зеркально RolesGuard бэка.
  const MANAGER_PLUS_ROLES = ['admin', 'founder', 'smm_director', 'dev_director']
  const isManagerPlus = MANAGER_PLUS_ROLES.includes(user?.role || '') || MANAGER_PLUS_ROLES.includes(user?.secondaryRole || '')
  // Данные клиента заполняет тот, кто общается с клиентом, — прежде всего
  // менеджер продаж. Право берём то же, что проверяет сервер на PATCH
  // проекта: список ролей в интерфейсе успел разойтись с бэкендом, и
  // менеджер продаж по СММ видел карточку без кнопки «Добавить».
  const canEditClientInfo = userCan(user as any, 'projects.edit')
  const canManagePayment = user?.role === 'founder'
  const canSeePayment = ['admin', 'founder', 'sales_manager_smm', 'sales_manager_dev'].includes(user?.role || '')
  const canRequestPayment = ['admin', 'founder', 'sales_manager_smm', 'sales_manager_dev'].includes(user?.role || '')
  // Бюджет — может редактировать sales_manager (его прерогатива), а также
  // назначенный менеджер проекта, руководители направлений и top-tier (founder/co_founder/admin).
  const canEditBudget = ['admin', 'founder', 'smm_director', 'sales_manager_smm', 'sales_manager_dev'].includes(user?.role || '')

  // Detect desktop (lg and up) — mobile/tablet use select instead of drag
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const [editingPayment, setEditingPayment] = useState(false)
  const [paymentValue, setPaymentValue] = useState('')
  const [editingBudget, setEditingBudget] = useState(false)
  const [budgetValue, setBudgetValue] = useState('')
  const [showRequestPayment, setShowRequestPayment] = useState(false)
  const [requestMessage, setRequestMessage] = useState('')

  const live = useSocketConnected()
  const { data: project, isLoading } = useQuery({
    queryKey: ['project', id],
    queryFn: () => projectsApi.get(id!),
    // Пока сокет на связи, проект обновляют события projects:/tasks:changed;
    // опрос раз в 30 с — только без сокета (08.11.2026).
    refetchInterval: live ? false : 30000,
  })

  const { data: employees } = useQuery({ queryKey: ['employees'], queryFn: () => employeesApi.list() })

  // Stories for this project — current month, used for heatmap and fact vs plan
  const monthFrom = format(startOfMonth(new Date()), 'yyyy-MM-dd')
  const monthTo = format(endOfMonth(new Date()), 'yyyy-MM-dd')
  const { data: projectStories } = useQuery({
    queryKey: ['project-stories', id, monthFrom, monthTo],
    queryFn: () => storiesApi.all(monthFrom, monthTo),
    enabled: !!id,
    select: (data: any[]) => data.filter((s: any) => (s.projectId || s.project?.id) === id),
  })

  const createTask = useMutation({
    mutationFn: tasksApi.create,
    onMutate: async (dto: any) => {
      setShowTaskForm(false)
      setEditingTask(null)
      await qc.cancelQueries({ queryKey: ['project', id] })
      const previous = qc.getQueryData(['project', id])
      qc.setQueryData(['project', id], (old: any) => {
        if (!old) return old
        const tempTask = { id: `temp-${Date.now()}`, ...dto, status: dto.status || 'new', createdAt: new Date().toISOString() }
        return { ...old, tasks: [...(old.tasks || []), tempTask] }
      })
      return { previous }
    },
    onSuccess: () => {
      invalidateAfterTaskChange(qc, id)
      toast.success(t('tasks.created'))
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['project', id], context?.previous)
      toast.error(t('common.error'))
    },
  })

  const updateTask = useMutation({
    mutationFn: ({ taskId, data }: any) => tasksApi.update(taskId, data),
    onMutate: async ({ taskId, data }: any) => {
      setShowTaskForm(false)
      setEditingTask(null)
      await qc.cancelQueries({ queryKey: ['project', id] })
      const previous = qc.getQueryData(['project', id])
      qc.setQueryData(['project', id], (old: any) => ({
        ...old,
        tasks: old?.tasks?.map((t: any) => t.id === taskId ? { ...t, ...data } : t) ?? [],
      }))
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['project', id], context?.previous)
      toast.error(t('common.error'))
    },
    onSuccess: () => {
      invalidateAfterTaskChange(qc, id)
      toast.success(t('tasks.updated'))
    },
  })

  // Optimistic drag-drop status update (no toast, instant UI)
  const dragStatusUpdate = useMutation({
    mutationFn: ({ taskId, data }: any) => tasksApi.update(taskId, data),
    onMutate: async ({ taskId, data }: any) => {
      await qc.cancelQueries({ queryKey: ['project', id] })
      await qc.cancelQueries({ queryKey: ['projects'] })
      const previous = qc.getQueryData(['project', id])
      const previousProjects = qc.getQueryData(['projects'])

      const statusWeight: Record<string, number> = { new: 0, in_progress: 30, returned: 25, review: 70, done: 100 }

      // Update single project detail with new task status + recalc progress
      qc.setQueryData(['project', id], (old: any) => {
        if (!old) return old
        const updatedTasks = old.tasks?.map((t: any) => t.id === taskId ? { ...t, ...data } : t) || []
        const activeTasks = updatedTasks.filter((t: any) => t.status !== 'cancelled')
        const totalWeight = activeTasks.reduce((sum: number, t: any) => sum + (statusWeight[t.status] ?? 0), 0)
        const progress = activeTasks.length > 0 ? Math.round(totalWeight / activeTasks.length) : 0
        return { ...old, tasks: updatedTasks, progress }
      })

      // Also update projects list — recalc progress for this project
      qc.setQueryData(['projects'], (oldList: any[]) => {
        if (!Array.isArray(oldList)) return oldList
        const projectData = qc.getQueryData(['project', id]) as any
        const newProgress = projectData?.progress
        return oldList.map((p: any) =>
          p.id === id ? { ...p, progress: newProgress ?? p.progress } : p
        )
      })

      return { previous, previousProjects }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['project', id], context?.previous)
      qc.setQueryData(['projects'], context?.previousProjects)
      toast.error(t('common.error'))
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] })
      qc.invalidateQueries({ queryKey: ['projects'] })
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] })
      qc.invalidateQueries({ queryKey: ['analytics-workload'] })
    },
  })

  const deleteTask = useMutation({
    // Wave 17: причина обязательна
    mutationFn: ({ id: taskId, reason }: { id: string; reason: string }) => tasksApi.remove(taskId, reason),
    onMutate: async ({ id: taskId }: { id: string; reason: string }) => {
      setDeleteTaskId(null)
      await qc.cancelQueries({ queryKey: ['project', id] })
      const previous = qc.getQueryData(['project', id])
      qc.setQueryData(['project', id], (old: any) => ({
        ...old,
        tasks: old?.tasks?.filter((t: any) => t.id !== taskId) ?? [],
      }))
      return { previous }
    },
    onError: (_err: any, _vars: any, context: any) => {
      qc.setQueryData(['project', id], context?.previous)
      toast.error(t('common.error'))
    },
    onSuccess: () => {
      invalidateAfterTaskChange(qc, id)
      toast.success(t('tasks.deleted'))
    },
  })

  const updateProject = useMutation({
    mutationFn: (data: any) => projectsApi.update(id!, data),
    onMutate: async (data: any) => {
      setShowEditProject(false)
      setShowEditClient(false)
      setShowAddMember(false)
      setShowChangeManager(false)
      await qc.cancelQueries({ queryKey: ['project', id] })
      const previous = qc.getQueryData(['project', id])
      qc.setQueryData(['project', id], (old: any) => {
        if (!old) return old
        const updated = { ...old, ...data }
        // smmData уходит только изменёнными ключами (15.11.2026) — в кэше
        // сливаем их с прежними, а не заменяем весь объект.
        if (data.smmData && typeof data.smmData === 'object') {
          updated.smmData = { ...(old.smmData || {}), ...data.smmData }
        }
        // Update manager object when managerId changes
        if (data.managerId !== undefined) {
          if (!data.managerId) {
            updated.manager = null
            updated.managerId = null
          } else {
            const emp = (employees || []).find((e: any) => (e.userId || e.id) === data.managerId)
            if (emp) updated.manager = { id: data.managerId, name: emp.fullName || emp.name, avatar: emp.avatar }
            updated.managerId = data.managerId
          }
        }
        // Update members array when memberIds changes
        if (data.memberIds !== undefined) {
          updated.members = data.memberIds.map((mid: string) => {
            const existing = old.members?.find((m: any) => m.id === mid)
            if (existing) return existing
            const emp = (employees || []).find((e: any) => (e.userId || e.id) === mid)
            return emp ? { id: mid, name: emp.fullName || emp.name, role: emp.position, avatar: emp.avatar } : { id: mid, name: '...' }
          })
        }
        return updated
      })
      return { previous }
    },
    onError: (e: any, _vars: any, context: any) => {
      qc.setQueryData(['project', id], context?.previous)
      toast.error(e?.response?.data?.message || 'Ошибка')
    },
    onSuccess: () => {
      invalidateAfterProjectChange(qc)
      qc.invalidateQueries({ queryKey: ['project', id] })
      toast.success('Проект обновлён')
    },
  })

  const requestPaymentMut = useMutation({
    mutationFn: (message?: string) => projectsApi.sendPaymentRequest(id!, message),
    onSuccess: (res: any) => {
      setShowRequestPayment(false)
      toast.success(`Запрос оплаты отправлен на ${res?.to || 'email клиента'}`)
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не удалось отправить'),
  })

  const handleSaveProject = () => {
    // smmData — только изменённые ключи (15.11.2026): форма держит снимок,
    // снятый при открытии, и раньше отправляла его целиком — откатывала цикл,
    // норму и специалистов, которые за это время поменяли в «СММ». Сервер
    // сам сливает присланные ключи с текущими.
    const payload: Record<string, any> = {
      name: projectForm.name,
      projectType: projectForm.projectType,
      description: projectForm.description,
      status: projectForm.status,
      startDate: projectForm.startDate || undefined,
      endDate: projectForm.endDate || undefined,
      budget: projectForm.budget ? Number(projectForm.budget) : undefined,
    }
    if (projectForm.projectType === 'SMM') {
      const before: Record<string, any> = (project?.smmData as any) || {}
      const after: Record<string, any> = projectForm.smmData || {}
      const changed: Record<string, any> = {}
      for (const k of Object.keys(after)) {
        if (JSON.stringify(after[k]) !== JSON.stringify(before[k])) changed[k] = after[k]
      }
      if (Object.keys(changed).length) payload.smmData = changed
    }
    updateProject.mutate(payload)
  }

  const updateSmmField = (key: string, value: string) =>
    setProjectForm((f: any) => ({ ...f, smmData: { ...(f.smmData || {}), [key]: value } }))

  const handleSavePayment = () => {
    const amount = Number(paymentValue)
    if (isNaN(amount) || amount < 0) { toast.error('Введите корректную сумму'); return }
    updateProject.mutate(
      { paidAmount: amount },
      { onSuccess: () => setEditingPayment(false) },
    )
  }

  const handleSaveBudget = () => {
    const amount = Number(budgetValue)
    if (isNaN(amount) || amount < 0) { toast.error('Введите корректный бюджет'); return }
    updateProject.mutate(
      { budget: amount },
      { onSuccess: () => setEditingBudget(false) },
    )
  }

  const handleSaveClient = () => {
    updateProject.mutate({ clientInfo: clientForm })
  }

  const handleAddMember = () => {
    if (!addMemberId) return
    const currentIds = (project?.members || []).map((m: any) => m.id)
    if (currentIds.includes(addMemberId)) return
    updateProject.mutate({ memberIds: [...currentIds, addMemberId] })
    setAddMemberId('')
  }

  const handleRemoveMember = (memberId: string) => {
    const currentIds = (project?.members || []).map((m: any) => m.id).filter((mid: string) => mid !== memberId)
    updateProject.mutate({ memberIds: currentIds })
  }

  if (isLoading) return <PageLoader />
  if (!project) return <div className="text-surface-600 dark:text-surface-400">{t('projects.notFound')}</div>

  const isMember = project.members?.some((m: any) => m.id === user?.id) ?? false
  // Менеджер именно этого проекта — даже если его «глобальная» роль не PM,
  // он управляет проектом как назначенный менеджер.
  const isProjectManagerOfThis = project.managerId === user?.id
  const hasPmPowersHere = isManagerPlus || isProjectManagerOfThis
  const canCreateTask = hasPmPowersHere || isMember

  // Sort active tasks by deadline ASC (closest/overdue first, no-deadline last).
  // Closed statuses (done/cancelled) keep the same logic so recently-finished
  // tasks with soonest deadlines surface above no-deadline items.
  const sortByDeadline = (a: any, b: any) => {
    const da = a.deadline ? new Date(a.deadline).getTime() : Infinity
    const db = b.deadline ? new Date(b.deadline).getTime() : Infinity
    if (da !== db) return da - db
    // tie-breaker: newer createdAt first
    const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0
    const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0
    return cb - ca
  }

  // Wave 17: задачи группируются по канбан-колонке через STATUS_TO_COLUMN.
  const tasksByStatus = TASK_STATUSES.reduce((acc: any, col) => {
    acc[col] = (project.tasks?.filter((t: any) => (STATUS_TO_COLUMN[t.status] || t.status) === col) || []).sort(sortByDeadline)
    return acc
  }, {})

  const participantCount = project.members?.length || 0

  // Drag and drop - for admins/managers and employees own tasks
  const canDrag = (task: any) => hasPmPowersHere || task.assigneeId === user?.id
  const handleDragStart = (e: React.DragEvent, task: any) => {
    if (!canDrag(task)) return
    setDraggedTask(task)
    e.dataTransfer.effectAllowed = 'move'
    ;(e.currentTarget as HTMLElement).classList.add('dragging')
  }
  const handleDragEnd = (e: React.DragEvent) => {
    setDraggedTask(null)
    ;(e.currentTarget as HTMLElement).classList.remove('dragging')
  }
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; (e.currentTarget as HTMLElement).classList.add('drag-over') }
  const handleDragLeave = (e: React.DragEvent) => { (e.currentTarget as HTMLElement).classList.remove('drag-over') }
  const handleDrop = (e: React.DragEvent, newStatus: string) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).classList.remove('drag-over')
    if (draggedTask && draggedTask.status !== newStatus) {
      dragStatusUpdate.mutate({ taskId: draggedTask.id, data: { status: newStatus } })
    }
    setDraggedTask(null)
  }

  // Employee can only change status of own task
  const handleEmployeeStatusChange = (taskId: string, taskAssigneeId: string, newStatus: string) => {
    if (taskAssigneeId === user?.id) {
      updateTask.mutate({ taskId, data: { status: newStatus } })
    }
  }

  // Wave 11: 4-статусная модель.
  const STATUS_LABELS: Record<string, string> = TASK_STATUS_LABELS

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => back.go()} aria-label={`Назад: ${back.label}`} title={back.label} className="p-2 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-xl text-surface-600 dark:text-surface-400">
          <ArrowLeft size={18} />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="page-title">{project.name}</h1>
            <StatusBadge status={project.status} />
          </div>
          {project.description && <p className="text-surface-500 dark:text-surface-400 text-sm mt-1">{project.description}</p>}
        </div>
        {canCreateTask && (
          <button onClick={() => { setEditingTask(null); setShowTaskForm(true) }} className="btn-primary shrink-0">
            <Plus size={16} /> <span className="hidden sm:inline">{t('tasks.task')}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="card text-center">
          <CheckSquare size={18} className="text-primary-600 mx-auto mb-1" />
          <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{project.tasks?.length || 0}</p>
          <p className="text-xs text-surface-500 dark:text-surface-400">{t('projects.tasks')}</p>
        </div>
        <div className="card text-center">
          <Users size={18} className="text-green-500 mx-auto mb-1" />
          <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">{participantCount}</p>
          <p className="text-xs text-surface-500 dark:text-surface-400">{t('projects.participants')}</p>
        </div>
        {/* МП вместо дедлайна проекта видит дату последней оплаты (по просьбе отдела продаж). */}
        {['sales_manager_smm', 'sales_manager_dev'].includes(user?.role || '') ? (
          <div className="card text-center">
            <Calendar size={18} className="text-surface-500 mx-auto mb-1" />
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">{(project as any).lastPaymentAt ? format(new Date((project as any).lastPaymentAt), 'dd.MM.yyyy') : '—'}</p>
            <p className="text-xs text-surface-500 dark:text-surface-400">Дата оплаты</p>
          </div>
        ) : (
          <div className="card text-center">
            <Calendar size={18} className="text-surface-500 mx-auto mb-1" />
            <p className="text-sm font-bold text-surface-900 dark:text-surface-100">{project.endDate ? format(new Date(project.endDate), 'dd.MM.yyyy') : '—'}</p>
            <p className="text-xs text-surface-500 dark:text-surface-400">{t('projects.deadline')}</p>
          </div>
        )}
        <div className="card">
          <div className="flex justify-between mb-1">
            <span className="text-xs text-surface-500 dark:text-surface-400">{t('projects.progress')}</span>
            <span className="text-sm font-bold text-surface-900 dark:text-surface-100">{project.progress}%</span>
          </div>
          <ProgressBar value={project.progress} />
        </div>
      </div>

      {/* Payment block — visible to sales manager, admin, founder.
          Также показываем если пользователь может править бюджет — иначе
          у sales_manager не было бы доступа задать первоначальную сумму. */}
      {(canSeePayment || canEditBudget) && (project.budget > 0 || project.paidAmount > 0 || canEditBudget) && (
        <div className="card flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <DollarSign size={16} className="text-green-500" />
            <span className="text-sm font-semibold text-surface-800 dark:text-surface-200">Оплата проекта</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 flex-1">
            <div className="text-center">
              <p className="text-xs text-surface-400 dark:text-surface-500">Бюджет</p>
              {editingBudget && canEditBudget ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={budgetValue}
                    onChange={e => setBudgetValue(e.target.value)}
                    className="input py-0.5 px-2 text-sm w-32"
                    min={0}
                    autoFocus
                  />
                  <button onClick={handleSaveBudget} className="p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 rounded" title="Сохранить"><Check size={14} /></button>
                  <button onClick={() => setEditingBudget(false)} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded" title="Отмена"><X size={14} /></button>
                </div>
              ) : (
                <div className="flex items-center gap-1 justify-center">
                  <p className="text-sm font-bold text-surface-800 dark:text-surface-200">{(project.budget || 0).toLocaleString('ru-RU')} сомони</p>
                  {canEditBudget && (
                    <button
                      onClick={() => { setBudgetValue(String(project.budget || 0)); setEditingBudget(true) }}
                      className="p-0.5 text-surface-400 hover:text-primary-600"
                      title="Изменить бюджет"
                    >
                      <Edit size={12} />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="text-center">
              <p className="text-xs text-surface-400 dark:text-surface-500">Оплачено</p>
              {editingPayment && canManagePayment ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={paymentValue}
                    onChange={e => setPaymentValue(e.target.value)}
                    className="input py-0.5 px-2 text-sm w-32"
                    min={0}
                    autoFocus
                  />
                  <button onClick={handleSavePayment} className="p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 rounded"><Check size={14} /></button>
                  <button onClick={() => setEditingPayment(false)} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"><X size={14} /></button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <p className="text-sm font-bold text-green-600 dark:text-green-400">{(project.paidAmount || 0).toLocaleString('ru-RU')} сомони</p>
                  {canManagePayment && (
                    <button onClick={() => { setPaymentValue(String(project.paidAmount || 0)); setEditingPayment(true) }} className="p-0.5 text-surface-400 hover:text-primary-600"><Edit size={12} /></button>
                  )}
                </div>
              )}
            </div>
            <div className="text-center">
              <p className="text-xs text-surface-400 dark:text-surface-500">Остаток</p>
              <p className={`text-sm font-bold ${((project.budget || 0) - (project.paidAmount || 0)) > 0 ? 'text-surface-500' : 'text-green-600 dark:text-green-400'}`}>
                {((project.budget || 0) - (project.paidAmount || 0)).toLocaleString('ru-RU')} сомони
              </p>
            </div>
            <div className="flex-1 max-w-xs">
              <div className="w-full bg-surface-100 dark:bg-surface-700 rounded-full h-2">
                <div
                  className="h-2 rounded-full bg-green-500 transition-all"
                  style={{ width: `${Math.min(100, Math.round(((project.paidAmount || 0) / (project.budget || 1)) * 100))}%` }}
                />
              </div>
              <p className="text-xs text-surface-400 dark:text-surface-500 mt-0.5 text-right">
                {Math.min(100, Math.round(((project.paidAmount || 0) / (project.budget || 1)) * 100))}% оплачено
              </p>
            </div>
            {canRequestPayment && ((project.budget || 0) - (project.paidAmount || 0)) > 0 && (
              <button
                onClick={() => {
                  const remaining = (project.budget || 0) - (project.paidAmount || 0)
                  setRequestMessage(
                    `Здравствуйте!\n\nНапоминаем о необходимости оплаты по проекту «${project.name}».\n` +
                    `К оплате: ${remaining.toLocaleString('ru-RU')} сомони.\n\n` +
                    `Если у вас есть вопросы — дайте знать, будем рады помочь.`,
                  )
                  setShowRequestPayment(true)
                }}
                className="btn-primary text-xs flex items-center gap-1.5"
              >
                <Mail size={14} /> Запросить оплату
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-1 border-b border-surface-100 dark:border-surface-700 overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0">
        {PROJECT_TABS
          // Вкладки «Задачи» и «Активность» скрыты: задачи ведутся в Умном календаре.
          .map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className={clsx('px-4 py-3 sm:py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap min-h-[44px]',
                activeTab === tab ? 'border-primary-600 text-primary-600 dark:text-primary-400 dark:border-primary-400' : 'border-transparent text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300')}>
              {tab === 'overview' ? 'Обзор' : t(`tabs.${tab}`)}
            </button>
          ))}
      </div>

      {activeTab === 'overview' && project && <ProjectOverviewTab project={project} />}
      {activeTab === 'activity' && project && <ProjectActivityTab projectId={project.id} />}

      {activeTab === 'tasks' && (
        <div className="flex gap-4 overflow-x-auto pb-3 lg:grid lg:grid-cols-4 lg:overflow-x-visible">
          {TASK_STATUSES.map(status => (
            <div key={status} className="space-y-2 min-w-[260px] w-[260px] shrink-0 lg:min-w-0 lg:w-auto lg:shrink"
              onDragOver={isDesktop ? handleDragOver : undefined}
              onDragLeave={isDesktop ? handleDragLeave : undefined}
              onDrop={isDesktop ? (e) => handleDrop(e, status) : undefined}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-surface-700 dark:text-surface-300">{STATUS_LABELS[status]}</h3>
                <span className="text-xs bg-surface-100 dark:bg-surface-700 text-surface-500 dark:text-surface-400 px-2 py-0.5 rounded-full">{tasksByStatus[status].length}</span>
              </div>
              <div className="space-y-2 min-h-[300px] rounded-xl p-2 border-2 border-dashed border-surface-100 dark:border-surface-700 transition-colors">
                {tasksByStatus[status].map((task: any) => {
                  const isOwnTask = task.assigneeId === user?.id
                  const canChangeStatus = hasPmPowersHere || isOwnTask
                  const dragOn = isDesktop && canDrag(task)
                  return (
                    <div key={task.id}
                      draggable={dragOn}
                      onDragStart={dragOn ? (e) => handleDragStart(e, task) : undefined}
                      onDragEnd={dragOn ? handleDragEnd : undefined}
                      className={clsx('card p-3 hover:shadow-md transition-all', dragOn && 'cursor-grab active:cursor-grabbing')}>
                      <div className="flex items-start justify-between mb-2">
                        <div className="flex items-center gap-1.5 flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setOpenTaskId(task.id) }}
                            className="text-sm font-medium text-surface-900 dark:text-surface-100 hover:text-primary-600 dark:hover:text-primary-400 leading-snug truncate text-left"
                          >{task.title}</button>
                          {task.createdById && task.assigneeId && (task.createdById === task.assigneeId || task.createdBy?.name?.trim()) && (
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                              task.createdById === task.assigneeId
                                ? 'bg-surface-100 dark:bg-surface-700 text-surface-400 dark:text-surface-500'
                                : 'bg-surface-50 dark:bg-surface-900/30 text-surface-700 dark:text-surface-400'
                            }`}>
                              {task.createdById === task.assigneeId ? 'сам' : (task.createdBy?.name?.trim().split(' ')[0] ? `от ${task.createdBy.name.trim().split(' ')[0]}` : `от ${task.createdBy.name.trim().split(' ')[0]}`)}
                            </span>
                          )}
                        </div>
                        {(hasPmPowersHere || isOwnTask) && (
                          <div className="flex gap-0.5 ml-1 shrink-0">
                            <button onClick={(e) => { e.stopPropagation(); setEditingTask(task); setShowTaskForm(true) }} className="p-1 hover:bg-surface-100 dark:hover:bg-surface-700 rounded-lg text-surface-400"><Edit size={12} /></button>
                            {/* Удаляют руководство и автор задачи; исполнитель — только свою (28.11.2026). */}
                            {(hasPmPowersHere || task.createdById === user?.id) && (
                              <button onClick={(e) => { e.stopPropagation(); setDeleteTaskId(task.id) }} className="p-1 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-red-400"><Trash2 size={12} /></button>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <PriorityBadge priority={task.priority} />
                        {task.assignee && (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Avatar name={task.assignee.name} src={task.assignee.avatar} size={22} />
                            <span className="text-[11px] text-surface-500 dark:text-surface-400 truncate max-w-[90px]">
                              {task.assigneeId === user?.id ? 'Вы' : shortenName(task.assignee.name)}
                            </span>
                          </div>
                        )}
                      </div>
                      {task.deadline && (
                        <p className={`text-xs mt-1 ${isTaskOverdue(task) ? 'text-red-500' : 'text-surface-400 dark:text-surface-500'}`}>{format(new Date(task.deadline), 'dd.MM')}</p>
                      )}
                      {task.createdAt && (
                        <p className="text-[10px] text-surface-400 dark:text-surface-500 mt-0.5">
                          🕐 {format(new Date(task.createdAt), 'dd.MM.yyyy HH:mm')}
                        </p>
                      )}
                      {/* Mobile/tablet: select instead of drag */}
                      {!isDesktop && canChangeStatus && (
                        <select
                          value={task.status}
                          onChange={(e) => updateTask.mutate({ taskId: task.id, data: { status: e.target.value } })}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2 w-full text-sm border border-surface-200 dark:border-surface-600 rounded-lg px-2 py-1.5 bg-surface-50 dark:bg-surface-800"
                        >
                          {ALL_TASK_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s] ?? s}</option>)}
                        </select>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}


      {activeTab === 'about' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="card space-y-4">
            <div className="flex items-center justify-between border-b border-surface-100 dark:border-surface-700 pb-3">
              <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-base">Информация о проекте</h3>
              {isManagerPlus && (
                <button onClick={() => { setProjectForm({ name: project.name, projectType: project.projectType || '', description: project.description || '', status: project.status, startDate: project.startDate ? String(project.startDate).slice(0,10) : '', endDate: project.endDate ? String(project.endDate).slice(0,10) : '', budget: project.budget || '', smmData: project.smmData || {} }); setShowEditProject(true) }}
                  className="flex items-center gap-1 text-xs text-primary-600 dark:text-primary-400 hover:underline">
                  <Edit size={13} /> Редактировать
                </button>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <Briefcase size={16} className="text-primary-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">Название</p>
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.name}</p>
                </div>
              </div>
              {project.projectType && (
                <div className="flex items-start gap-3">
                  <Building2 size={16} className="text-surface-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs text-surface-500 dark:text-surface-400">Тип проекта</p>
                    <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{projectTypeLabel(project.projectType)}</p>
                  </div>
                </div>
              )}
              {project.description && (
                <div className="flex items-start gap-3">
                  <div className="w-4 h-4 mt-0.5 shrink-0 text-surface-400">—</div>
                  <div>
                    <p className="text-xs text-surface-500 dark:text-surface-400">Описание</p>
                    <p className="text-sm text-surface-700 dark:text-surface-300 whitespace-pre-line">{project.description}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card space-y-4">
            <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-base border-b border-surface-100 dark:border-surface-700 pb-3">Сроки и статус</h3>
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <Calendar size={16} className="text-green-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">Дата начала</p>
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.startDate ? format(new Date(project.startDate), 'dd.MM.yyyy') : '—'}</p>
                </div>
              </div>
              {/* Дата завершения скрыта от МП — вместе с дедлайном (просьба отдела продаж). */}
              {!['sales_manager_smm', 'sales_manager_dev'].includes(user?.role || '') && (
              <div className="flex items-start gap-3">
                <Calendar size={16} className="text-red-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">Дата завершения</p>
                  <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.endDate ? format(new Date(project.endDate), 'dd.MM.yyyy') : '—'}</p>
                </div>
              </div>
              )}
              <div className="flex items-start gap-3">
                <CheckSquare size={16} className="text-primary-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">Статус</p>
                  <StatusBadge status={project.status} />
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-4 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs text-surface-500 dark:text-surface-400 mb-1">Прогресс</p>
                  <div className="flex items-center gap-2">
                    <ProgressBar value={project.progress} className="flex-1" />
                    <span className="text-sm font-semibold text-surface-900 dark:text-surface-100">{project.progress}%</span>
                  </div>
                </div>
              </div>
              {isManagerPlus && project.budget != null && (
                <div className="flex items-start gap-3">
                  <div className="w-4 h-4 mt-0.5 shrink-0 text-surface-500 font-bold text-xs flex items-center">₸</div>
                  <div>
                    <p className="text-xs text-surface-500 dark:text-surface-400">Бюджет</p>
                    <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{Number(project.budget).toLocaleString()} сомони</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* SMM plan vs fact */}
          {project.projectType === 'SMM' && (
            <SmmPlanFactCard
              storiesPerDay={storiesDailyTarget(project)}
              layoutsPerMonth={Number((project.smmData as any)?.layoutsPerMonth || 0)}
              stories={projectStories || []}
            />
          )}

          {project.smmData && Object.keys(project.smmData).length > 0 && (
            <div className="card md:col-span-2 space-y-3">
              <div className="flex items-center justify-between border-b border-surface-100 dark:border-surface-700 pb-3">
                <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-base">SMM-анкета</h3>
                <button
                  onClick={() => downloadSmmBrief({ name: project.name, smmData: project.smmData as any })}
                  className="flex items-center gap-1.5 text-xs text-primary-600 dark:text-primary-400 hover:underline"
                >
                  <Download size={13} /> Скачать PDF
                </button>
              </div>
              <div className="space-y-2">
                {SMM_QUESTIONS
                  .filter(q => (project.smmData as any)[q.key])
                  .map(q => (
                    <div key={q.key} className="grid grid-cols-1 md:grid-cols-2 gap-1 py-2 border-b border-surface-50 dark:border-surface-700 last:border-0">
                      <p className="text-xs text-surface-500 dark:text-surface-400">{q.label}</p>
                      <p className="text-sm text-surface-800 dark:text-surface-200">{String((project.smmData as any)[q.key]) || '—'}</p>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'client' && (
        <div className="max-w-lg">
          <div className="card space-y-4">
            <div className="flex items-center justify-between border-b border-surface-100 dark:border-surface-700 pb-3">
              <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-base">Данные клиента</h3>
              {canEditClientInfo && (
                <button onClick={() => { setClientForm({ companyName: project.clientInfo?.companyName || '', contactPerson: project.clientInfo?.contactPerson || '', phone: project.clientInfo?.phone || '', email: project.clientInfo?.email || '', whatsapp: project.clientInfo?.whatsapp || '', instagram: project.clientInfo?.instagram || '' }); setShowEditClient(true) }}
                  className="flex items-center gap-1 text-xs text-primary-600 dark:text-primary-400 hover:underline">
                  <Edit size={13} /> {project.clientInfo && Object.keys(project.clientInfo).length > 0 ? 'Редактировать' : 'Добавить'}
                </button>
              )}
            </div>
            {!project.clientInfo || Object.keys(project.clientInfo).length === 0 ? (
              <p className="text-sm text-surface-400 dark:text-surface-500 py-4 text-center">Данные клиента не указаны</p>
            ) : (
              <div className="space-y-3">
                {project.clientInfo.companyName && (
                  <div className="flex items-center gap-3">
                    <Building2 size={16} className="text-primary-600 shrink-0" />
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Компания / Бренд</p>
                      <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.clientInfo.companyName}</p>
                    </div>
                  </div>
                )}
                {project.clientInfo.contactPerson && (
                  <div className="flex items-center gap-3">
                    <User size={16} className="text-surface-500 shrink-0" />
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Контактное лицо</p>
                      <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.clientInfo.contactPerson}</p>
                    </div>
                  </div>
                )}
                {project.clientInfo.phone && (
                  <div className="flex items-center gap-3">
                    <Phone size={16} className="text-green-500 shrink-0" />
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Телефон</p>
                      <a href={`tel:${project.clientInfo.phone}`} className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline">{project.clientInfo.phone}</a>
                    </div>
                  </div>
                )}
                {project.clientInfo.email && (
                  <div className="flex items-center gap-3">
                    <Mail size={16} className="text-primary-500 shrink-0" />
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Email</p>
                      <a href={`mailto:${project.clientInfo.email}`} className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline">{project.clientInfo.email}</a>
                    </div>
                  </div>
                )}
                {project.clientInfo.whatsapp && (
                  <div className="flex items-center gap-3">
                    <MessageCircle size={16} className="text-green-600 shrink-0" />
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">WhatsApp</p>
                      <a href={`https://wa.me/${project.clientInfo.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline">{project.clientInfo.whatsapp}</a>
                    </div>
                  </div>
                )}
                {project.clientInfo.instagram && (
                  <div className="flex items-center gap-3">
                    <div className="w-4 h-4 shrink-0 text-surface-500 font-bold text-xs flex items-center justify-center">IG</div>
                    <div>
                      <p className="text-xs text-surface-500 dark:text-surface-400">Instagram</p>
                      <p className="text-sm font-medium text-surface-900 dark:text-surface-100">{project.clientInfo.instagram}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          {/* Доступы к аккаунтам клиента — компонент сам решает,
              показываться ли: у остальных ролей его нет вовсе. */}
          <ClientAccessCard projectId={id!}
            salesManagerId={(project as any)?.smmData?.salesManagerId ?? null}
            specialistIds={(project as any)?.smmData?.smmSpecialistIds ?? null} />
        </div>
      )}

      {activeTab === 'members' && (
        <div className="space-y-4">
          {isManagerPlus && (
            <div className="flex justify-end">
              <button onClick={() => { setAddMemberId(''); setShowAddMember(true) }}
                className="btn-primary flex items-center gap-2">
                <UserPlus size={15} /> Добавить участника
              </button>
            </div>
          )}

          {/* Менеджер проекта */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider">Менеджер проекта</h3>
              {isManagerPlus && (
                <button
                  onClick={() => { setNewManagerId((project as any).managerId || ''); setShowChangeManager(true) }}
                  className="flex items-center gap-1 text-xs text-primary-600 dark:text-primary-400 hover:underline"
                >
                  <Edit size={12} /> {project.manager ? 'Сменить' : 'Назначить'}
                </button>
              )}
            </div>
            {project.manager ? (
              <div className="card flex items-center gap-3 max-w-xs border-primary-200 dark:border-primary-800 bg-primary-50/50 dark:bg-primary-900/10">
                <Avatar name={project.manager.name} src={project.manager.avatar} size={40} />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-surface-900 dark:text-surface-100">{project.manager.name}</p>
                  <span className="inline-block mt-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300">
                    Менеджер
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-surface-400 dark:text-surface-500 italic">Менеджер не назначен</p>
            )}
          </div>

          {/* Участники */}
          <div>
            {project.manager && (
              <h3 className="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-2">Участники</h3>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(project.members || [])
                .filter((m: any) => m.id !== project.manager?.id)
                .map((m: any) => (
                  <div key={m.id} className="card flex items-center gap-3 group">
                    <Avatar name={m.name} src={m.avatar} size={40} />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-surface-900 dark:text-surface-100">{m.name}</p>
                      <p className="text-xs text-surface-500 dark:text-surface-400 capitalize">{m.role || ''}</p>
                    </div>
                    {isManagerPlus && (
                      <button onClick={() => handleRemoveMember(m.id)}
                        className="hidden group-hover:flex items-center p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-red-400 transition-colors">
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
              {(!project.members || project.members.filter((m: any) => m.id !== project.manager?.id).length === 0) && !project.manager && (
                <div className="col-span-3">
                  <EmptyState title={t('noMembers')} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Project */}
      <Modal open={showEditProject} onClose={() => setShowEditProject(false)} title="Редактировать проект" size="xl">
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          <div>
            <label className="label mb-1">Название *</label>
            <input value={projectForm.name || ''} onChange={e => setProjectForm((f: any) => ({ ...f, name: e.target.value }))} className="input w-full" />
          </div>
          <div>
            <label className="label mb-1">Тип проекта</label>
            <select value={projectForm.projectType || ''} onChange={e => setProjectForm((f: any) => ({ ...f, projectType: e.target.value }))} className="input w-full">
              <option value="">— Не указан —</option>
              {/* value — то, что лежит в БД, текст — то, что видит пользователь. */}
              <option value="Web сайт">{projectTypeLabel('Web сайт')}</option>
              <option value="Дизайн">Дизайн</option>
              <option value="SMM">SMM</option>
            </select>
          </div>
          <CollapsibleField
            label="Описание"
            defaultOpen={!!projectForm.description}
            hint={projectForm.description ? 'заполнено' : ''}
          >
            <textarea value={projectForm.description || ''} onChange={e => setProjectForm((f: any) => ({ ...f, description: e.target.value }))} rows={3} className="input w-full resize-none" />
          </CollapsibleField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label mb-1">Дата начала</label>
              <DatePicker value={projectForm.startDate || ''} onChange={(v) => setProjectForm((f: any) => ({ ...f, startDate: v }))} />
            </div>
            <div>
              <label className="label mb-1">Дата завершения</label>
              <DatePicker value={projectForm.endDate || ''} onChange={(v) => setProjectForm((f: any) => ({ ...f, endDate: v }))} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label mb-1">Статус</label>
              <select value={projectForm.status || ''} onChange={e => setProjectForm((f: any) => ({ ...f, status: e.target.value }))} className="input w-full">
                <option value="planning">Планирование</option>
                <option value="in_progress">В работе</option>
                <option value="completed">Завершён</option>
                <option value="on_hold">На паузе</option>
              </select>
            </div>
            {/* Поле бюджета удалено из формы редактирования по UX-запросу:
                редактируется только inline-карандашом на странице проекта,
                чтобы не дублировать значение в двух местах. */}
          </div>

          {/* SMM-specific fields */}
          {projectForm.projectType === 'SMM' && (
            <CollapsibleField
              label="SMM-параметры и анкета"
              defaultOpen={false}
              hint={projectForm.smmData && Object.keys(projectForm.smmData || {}).length > 0 ? 'заполнено' : ''}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="label mb-1">Историй в день</label>
                  <input
                    type="number" min={0}
                    value={projectForm.smmData?.storiesPerDay || ''}
                    onChange={e => updateSmmField('storiesPerDay', e.target.value)}
                    className="input w-full"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="label mb-1">Макетов в месяц</label>
                  <input
                    type="number" min={0}
                    value={projectForm.smmData?.layoutsPerMonth || ''}
                    onChange={e => updateSmmField('layoutsPerMonth', e.target.value)}
                    className="input w-full"
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="border border-primary-300 dark:border-primary-700 rounded-xl p-4 bg-primary-50 dark:bg-primary-900/10 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-lg">📋</span>
                  <h3 className="font-semibold text-primary-700 dark:text-primary-300 text-sm">SMM-анкета</h3>
                </div>
                {SMM_QUESTIONS.map(q => (
                  <div key={q.key}>
                    <label className="text-xs font-medium text-surface-700 dark:text-surface-300 block mb-1">{q.label}</label>
                    {q.type === 'textarea' ? (
                      <textarea
                        value={projectForm.smmData?.[q.key] || ''}
                        onChange={e => updateSmmField(q.key, e.target.value)}
                        className="input resize-none text-sm"
                        rows={2}
                        placeholder="Введите ответ..."
                      />
                    ) : q.type === 'radio' ? (
                      <div className="flex gap-4">
                        {q.options?.map(opt => (
                          <label key={opt} className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name={`edit-${q.key}`}
                              value={opt}
                              checked={projectForm.smmData?.[q.key] === opt}
                              onChange={() => updateSmmField(q.key, opt)}
                              className="w-3.5 h-3.5 text-primary-600"
                            />
                            <span className="text-xs text-surface-700 dark:text-surface-300">{opt}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={projectForm.smmData?.[q.key] || ''}
                        onChange={e => updateSmmField(q.key, e.target.value)}
                        className="input text-sm"
                        placeholder="Введите ответ..."
                      />
                    )}
                  </div>
                ))}
              </div>
            </CollapsibleField>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <button onClick={() => setShowEditProject(false)} className="btn-secondary">Отмена</button>
            <button onClick={handleSaveProject} disabled={!projectForm.name || updateProject.isPending} className="btn-primary flex items-center gap-2">
              <Save size={15} /> Сохранить
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Edit Client */}
      <Modal open={showEditClient} onClose={() => setShowEditClient(false)} title="Данные клиента">
        <div className="space-y-4">
          <div>
            <label className="label mb-1">Компания / Бренд</label>
            <input value={clientForm.companyName || ''} onChange={e => setClientForm((f: any) => ({ ...f, companyName: e.target.value }))} className="input w-full" placeholder="ООО Компания" />
          </div>
          <div>
            <label className="label mb-1">Контактное лицо</label>
            <input value={clientForm.contactPerson || ''} onChange={e => setClientForm((f: any) => ({ ...f, contactPerson: e.target.value }))} className="input w-full" placeholder="Иван Иванов" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label mb-1">Телефон</label>
              <input value={clientForm.phone || ''} onChange={e => setClientForm((f: any) => ({ ...f, phone: e.target.value }))} className="input w-full" placeholder="+7..." />
            </div>
            <div>
              <label className="label mb-1">Email</label>
              <input type="email" value={clientForm.email || ''} onChange={e => setClientForm((f: any) => ({ ...f, email: e.target.value }))} className="input w-full" placeholder="email@..." />
            </div>
          </div>
          <CollapsibleField
            label="WhatsApp"
            defaultOpen={!!clientForm.whatsapp}
            hint={clientForm.whatsapp || ''}
          >
            <input value={clientForm.whatsapp || ''} onChange={e => setClientForm((f: any) => ({ ...f, whatsapp: e.target.value }))} className="input w-full" placeholder="+7..." />
          </CollapsibleField>
          <CollapsibleField
            label="Instagram"
            defaultOpen={!!clientForm.instagram}
            hint={clientForm.instagram || ''}
          >
            <input value={clientForm.instagram || ''} onChange={e => setClientForm((f: any) => ({ ...f, instagram: e.target.value }))} className="input w-full" placeholder="@username" />
          </CollapsibleField>
          <div className="flex gap-2 justify-end pt-2">
            <button onClick={() => setShowEditClient(false)} className="btn-secondary">Отмена</button>
            <button onClick={handleSaveClient} disabled={updateProject.isPending} className="btn-primary flex items-center gap-2">
              <Save size={15} /> Сохранить
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Add Member */}
      <Modal open={showAddMember} onClose={() => setShowAddMember(false)} title="Добавить участника" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label mb-1">Выбрать сотрудника</label>
            <select value={addMemberId} onChange={e => setAddMemberId(e.target.value)} className="input w-full">
              <option value="">— выберите —</option>
              {(employees || [])
                .filter((e: any) => !(project?.members || []).some((m: any) => m.id === (e.userId || e.id)))
                .map((e: any) => (
                  <option key={e.userId || e.id} value={e.userId || e.id}>{e.fullName}</option>
                ))}
            </select>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowAddMember(false)} className="btn-secondary">Отмена</button>
            <button onClick={handleAddMember} disabled={!addMemberId || updateProject.isPending} className="btn-primary flex items-center gap-2">
              <UserPlus size={15} /> Добавить
            </button>
          </div>
        </div>
      </Modal>

      {showTaskForm && (
        <Modal open={showTaskForm} onClose={() => { setShowTaskForm(false); setEditingTask(null) }} title={editingTask ? t('tasks.editTask') : t('tasks.newTask')}>
          <TaskForm
            onSubmit={data => {
              if (editingTask) updateTask.mutate({ taskId: editingTask.id, data })
              else createTask.mutate({ ...data, projectId: id })
            }}
            onClose={() => { setShowTaskForm(false); setEditingTask(null) }}
            // Исполнителем можно назначить любого сотрудника — команда проекта
            // не ограничивает список (иначе в проекте с одним участником некому
            // ставить задачу). Участники проекта помечаются бейджем «в команде».
            employees={employees || []}
            projects={project ? [project] : []}
            loading={createTask.isPending || updateTask.isPending}
            initial={editingTask}
            fixedProjectId={id}
            isAdmin={hasPmPowersHere}
            currentUserId={user?.id}
          />
        </Modal>
      )}

      <DeleteWithReasonDialog
        open={!!deleteTaskId}
        loading={deleteTask.isPending}
        onClose={() => setDeleteTaskId(null)}
        onConfirm={(reason) => deleteTask.mutate({ id: deleteTaskId!, reason })}
        title={t('tasks.deleteConfirm')}
      />

      <TaskDrawer
        taskId={openTaskId}
        onClose={() => setOpenTaskId(null)}
        onEdit={(task) => { setOpenTaskId(null); setEditingTask(task); setShowTaskForm(true) }}
        onDelete={(taskId) => { setOpenTaskId(null); setDeleteTaskId(taskId) }}
      />

      {/* Modal: Request payment from client */}
      <Modal open={showRequestPayment} onClose={() => setShowRequestPayment(false)} title="Запросить оплату у клиента">
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-primary-50 dark:bg-primary-900/20">
            <Mail size={18} className="text-primary-600 dark:text-primary-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-surface-900 dark:text-surface-100">
                Email будет отправлен на: <span className="text-primary-600 dark:text-primary-400">{(project?.clientInfo as any)?.email || '—'}</span>
              </p>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                Шаблон содержит бюджет, сумму оплачено и к оплате.
              </p>
            </div>
          </div>
          {!(project?.clientInfo as any)?.email && (
            <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-900/20 border border-surface-200 dark:border-surface-800 text-sm text-surface-800 dark:text-surface-300">
              ⚠️ У клиента не указан email. Откройте вкладку "О клиенте" и добавьте его.
            </div>
          )}
          <div>
            <label className="label mb-1">Сообщение (добавится в начало письма)</label>
            <textarea
              value={requestMessage}
              onChange={e => setRequestMessage(e.target.value)}
              rows={6}
              className="input resize-none text-sm"
              placeholder="Ваше личное сообщение клиенту..."
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(requestMessage).then(
                  () => toast.success('Текст скопирован'),
                  () => toast.error('Не удалось скопировать'),
                )
              }}
              className="btn-secondary text-sm"
            >
              Скопировать текст
            </button>
            <button onClick={() => setShowRequestPayment(false)} className="btn-secondary">Отмена</button>
            <button
              onClick={() => requestPaymentMut.mutate(requestMessage)}
              disabled={!((project?.clientInfo as any)?.email) || requestPaymentMut.isPending}
              className="btn-primary flex items-center gap-2"
            >
              <Mail size={15} /> {requestPaymentMut.isPending ? 'Отправка...' : 'Отправить email'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Change Manager */}
      <Modal open={showChangeManager} onClose={() => setShowChangeManager(false)} title="Менеджер проекта" size="sm">
        <div className="space-y-4">
          <div>
            <label className="label mb-1">Выбрать менеджера</label>
            <select value={newManagerId} onChange={e => setNewManagerId(e.target.value)} className="input w-full">
              <option value="">— Не назначен —</option>
              {(employees || [])
                .filter((e: any) => {
                  const role = e.user?.role
                  if (role === 'smm_director' && project?.projectType !== 'SMM') return false
                  return true
                })
                .map((e: any) => (
                  <option key={e.userId || e.id} value={e.userId || e.id}>
                    {e.fullName}{e.user?.role === 'smm_director' ? ' — Руководитель SMM' : ''}
                  </option>
                ))}
            </select>
            {project?.projectType !== 'SMM' && (
              <p className="text-[11px] text-surface-400 dark:text-surface-500 mt-1">
                Руководитель SMM — только для SMM-проектов
              </p>
            )}
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowChangeManager(false)} className="btn-secondary">Отмена</button>
            <button
              onClick={() => { updateProject.mutate({ managerId: newManagerId || null }); setShowChangeManager(false) }}
              disabled={updateProject.isPending}
              className="btn-primary flex items-center gap-2"
            >
              <Save size={15} /> Сохранить
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

/** SMM plan-vs-fact card: target stories/day, target layouts/month, and a month heatmap of stories done */
function SmmPlanFactCard({
  storiesPerDay, layoutsPerMonth, stories,
}: {
  storiesPerDay: number
  layoutsPerMonth: number
  stories: Array<{ date: string; storiesCount?: number; count?: number }>
}) {
  const now = new Date()
  const days = eachDayOfInterval({ start: startOfMonth(now), end: endOfMonth(now) })
  const startPad = (getDay(startOfMonth(now)) + 6) % 7 // Monday-first calendar

  // Sum story counts per date
  const byDate: Record<string, number> = {}
  stories.forEach(s => {
    const key = s.date?.slice(0, 10)
    if (!key) return
    byDate[key] = (byDate[key] || 0) + (s.storiesCount ?? s.count ?? 0)
  })

  const daysElapsed = now.getDate()
  const totalActual = Object.values(byDate).reduce((a, b) => a + b, 0)
  const planMonth = storiesPerDay * days.length
  const planElapsed = storiesPerDay * daysElapsed
  const pct = planElapsed > 0 ? Math.min(100, Math.round((totalActual / planElapsed) * 100)) : 0

  const cellColor = (count: number) => {
    if (!storiesPerDay) return count > 0 ? 'bg-green-400 dark:bg-green-500' : 'bg-surface-100 dark:bg-surface-700'
    if (count === 0) return 'bg-red-200 dark:bg-red-900/40'
    if (count < storiesPerDay) return 'bg-surface-300 dark:bg-surface-500/60'
    if (count === storiesPerDay) return 'bg-green-400 dark:bg-green-500'
    return 'bg-green-600 dark:bg-green-400'
  }

  const weekDays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

  return (
    <div className="card md:col-span-2 space-y-4">
      <h3 className="font-semibold text-surface-900 dark:text-surface-100 text-base border-b border-surface-100 dark:border-surface-700 pb-3">
        План и факт (SMM)
      </h3>

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-900/20">
          <div className="flex items-center gap-2 mb-1">
            <Camera size={14} className="text-surface-500" />
            <p className="text-xs text-surface-500 dark:text-surface-400">План сторисов/день</p>
          </div>
          <p className="text-xl font-bold text-surface-900 dark:text-surface-100">{storiesPerDay || '—'}</p>
        </div>
        <div className="p-3 rounded-xl bg-primary-50 dark:bg-primary-900/20">
          <div className="flex items-center gap-2 mb-1">
            <Layers size={14} className="text-primary-500" />
            <p className="text-xs text-surface-500 dark:text-surface-400">Макетов в месяц</p>
          </div>
          <p className="text-xl font-bold text-surface-900 dark:text-surface-100">{layoutsPerMonth || '—'}</p>
        </div>
        <div className="p-3 rounded-xl bg-green-50 dark:bg-green-900/20">
          <div className="flex items-center gap-2 mb-1">
            <CheckSquare size={14} className="text-green-500" />
            <p className="text-xs text-surface-500 dark:text-surface-400">Сделано сторисов (месяц)</p>
          </div>
          <p className="text-xl font-bold text-surface-900 dark:text-surface-100">
            {totalActual} <span className="text-xs font-normal text-surface-500">/ {planMonth || '—'}</span>
          </p>
        </div>
        <div className="p-3 rounded-xl bg-surface-50 dark:bg-surface-900/20">
          <div className="flex items-center gap-2 mb-1">
            <Calendar size={14} className="text-surface-600" />
            <p className="text-xs text-surface-500 dark:text-surface-400">Выполнение плана</p>
          </div>
          <div className="flex items-center gap-2">
            <p className={clsx(
              'text-xl font-bold',
              pct >= 100 ? 'text-green-600 dark:text-green-400'
              : pct >= 70 ? 'text-surface-600 dark:text-surface-400'
              : 'text-red-500',
            )}>{pct}%</p>
          </div>
          <p className="text-[11px] text-surface-500 dark:text-surface-400 leading-tight">
            {totalActual} из {planElapsed} · план {storiesPerDay}/день
          </p>
          <ProgressBar value={pct} className="mt-1.5" />
        </div>
      </div>

      {/* Heatmap calendar */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-medium text-surface-700 dark:text-surface-200">
            Календарь сторисов — {format(now, 'LLLL yyyy', { locale: ru })}
          </p>
          <div className="flex items-center gap-2 text-[10px] text-surface-500 dark:text-surface-400">
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-red-200 dark:bg-red-900/40" />0</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-surface-300 dark:bg-surface-500/60" />&lt; плана</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-green-400 dark:bg-green-500" />план</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-green-600 dark:bg-green-400" />&gt; плана</span>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map(w => (
            <div key={w} className="text-[10px] font-semibold text-surface-400 dark:text-surface-500 text-center pb-1">{w}</div>
          ))}
          {Array.from({ length: startPad }).map((_, i) => <div key={`pad-${i}`} />)}
          {days.map(day => {
            const key = format(day, 'yyyy-MM-dd')
            const count = byDate[key] || 0
            const isFuture = day > now && !isSameDay(day, now)
            return (
              <div
                key={key}
                title={`${format(day, 'dd.MM')}: ${count} сториса${storiesPerDay ? ` из ${storiesPerDay}` : ''}`}
                className={clsx(
                  'aspect-square rounded-md flex items-center justify-center text-[10px] font-semibold transition-all',
                  isFuture ? 'bg-surface-50 dark:bg-surface-800 text-surface-300 dark:text-surface-600' : cellColor(count),
                  !isFuture && count > 0 && 'text-white',
                  !isFuture && count === 0 && 'text-red-600 dark:text-red-300',
                )}
              >
                {isFuture ? format(day, 'd') : (count || format(day, 'd'))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

