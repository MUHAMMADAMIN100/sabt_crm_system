import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { projectsApi } from '@/services/api.service'
import { useTranslation } from '@/i18n'
import { useAuthStore } from '@/store/auth.store'
import { projectTypeLabel } from '@/lib/projectType'
import { PageLoader, EmptyState, ProgressBar } from '@/components/ui'
import { RotateCcw, FolderKanban } from 'lucide-react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import toast from 'react-hot-toast'
import clsx from 'clsx'

const PROJECT_TYPE_FILTERS = [
  { value: '', label: 'Все типы' },
  // value — то, что лежит в БД, label — то, что видит пользователь.
  { value: 'Web сайт', label: projectTypeLabel('Web сайт') },
  { value: 'Дизайн', label: 'Дизайн' },
  { value: 'SMM', label: 'SMM' },
]

export default function ArchivePage() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const user = useAuthStore(s => s.user)
  // У менеджеров продаж «Архив» — личный список скрытых проектов, а не общий
  // архив компании: они прячут проект только у себя (см. project_hidden).
  // Вторая роль dev_director (Сабрина) — общий архив, как у smm_director.
  const isPersonal = (user?.role === 'sales_manager_smm' || user?.role === 'sales_manager_dev')
    && user?.secondaryRole !== 'dev_director'
  const [projectType, setProjectType] = useState('')

  const { data: allProjects, isLoading } = useQuery({
    queryKey: ['projects-archived'],
    queryFn: () => projectsApi.list({ archived: 'true' }),
  })

  const projects = (allProjects || []).filter((p: any) =>
    !projectType || p.projectType === projectType,
  )

  const restoreMut = useMutation({
    mutationFn: projectsApi.restore,
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: ['projects-archived'] })
      const previous = qc.getQueryData(['projects-archived'])
      qc.setQueryData(['projects-archived'], (old: any[]) => old?.filter((p: any) => p.id !== id) ?? [])
      return { previous }
    },
    onError: (err: any, _vars: any, context: any) => {
      qc.setQueryData(['projects-archived'], context?.previous)
      // Причину называет сервер (нет прав, проект уже восстановлен) — 27.11.2026.
      const msg = err?.response?.data?.message
      toast.error(typeof msg === 'string' && msg ? msg : 'Не удалось восстановить проект')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['projects-archived'] })
      qc.invalidateQueries({ queryKey: ['projects'] })
      toast.success(isPersonal ? 'Проект возвращён в ваш список' : t('archive.restored'))
    },
  })

  if (isLoading) return <PageLoader />

  return (
    <div className="space-y-5">
      <h1 className="page-title">{isPersonal ? 'Скрытые проекты' : t('archive.title')}</h1>
      {isPersonal && (
        <p className="text-xs text-surface-500 dark:text-surface-400 -mt-3">
          Это ваш личный список: у команды эти проекты остаются активными.
          «Восстановить» вернёт проект в ваш список проектов.
        </p>
      )}

      {/* Project type filter */}
      {(allProjects?.length ?? 0) > 0 && !isPersonal && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-surface-500 dark:text-surface-400 mr-1">Тип:</span>
          {PROJECT_TYPE_FILTERS.map(pt => (
            <button
              key={pt.value}
              onClick={() => setProjectType(pt.value)}
              className={clsx(
                'px-3 py-1.5 sm:py-1 rounded-full text-xs font-medium transition-colors',
                projectType === pt.value
                  ? 'bg-primary-600 text-white'
                  : 'bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-600',
              )}
            >{pt.label}</button>
          ))}
        </div>
      )}

      {!projects?.length ? (
        <EmptyState
          title={isPersonal ? 'Скрытых проектов нет' : t('archive.noArchived')}
          description={isPersonal
            ? 'Проекты, которые вы уберёте из своего списка кнопкой «Скрыть», появятся здесь.'
            : t('archive.noArchivedDesc')}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p: any) => (
            <div key={p.id} className="card opacity-80 hover:opacity-100 transition-opacity">
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <div className="w-8 h-8 shrink-0 rounded-xl bg-surface-100 dark:bg-surface-700 flex items-center justify-center">
                    <FolderKanban size={16} className="text-surface-400 dark:text-surface-500" />
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 flex-wrap">
                    <Link to={`/projects/${p.id}`} className="min-w-0 break-words font-semibold text-surface-700 dark:text-surface-300 hover:text-primary-600 dark:hover:text-primary-400 text-sm">{p.name}</Link>
                    {p.projectType && (
                      <button
                        type="button"
                        onClick={() => setProjectType(p.projectType)}
                        title={`Показать только "${projectTypeLabel(p.projectType)}"`}
                        className="text-[10px] bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400 hover:bg-primary-200 dark:hover:bg-primary-900/50 px-1.5 py-0.5 rounded-full transition-colors"
                      >{projectTypeLabel(p.projectType)}</button>
                    )}
                  </div>
                </div>
                {/* На экране 320 подпись не помещалась рядом с названием — там только значок. */}
                <button type="button" onClick={() => restoreMut.mutate(p.id)} aria-label={t('common.restore')} title={t('common.restore')}
                  className="btn-secondary shrink-0 text-xs py-1 max-[359px]:!px-2.5 max-[359px]:!py-2">
                  <RotateCcw size={12} /> <span className="max-[359px]:hidden">{t('common.restore')}</span>
                </button>
              </div>
              {p.description && <p className="text-xs text-surface-400 dark:text-surface-500 mb-2 line-clamp-2">{p.description}</p>}
              <div className="mb-2">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-surface-400 dark:text-surface-500">{t('projects.progress')}</span>
                  <span className="text-surface-700 dark:text-surface-300">{p.progress}%</span>
                </div>
                <ProgressBar value={p.progress} />
              </div>
              <p className="text-xs text-surface-400 dark:text-surface-500">
                {p.endDate ? `Срок: ${format(new Date(p.endDate), 'dd.MM.yyyy')}` : `Создан: ${format(new Date(p.createdAt), 'dd.MM.yyyy')}`}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
