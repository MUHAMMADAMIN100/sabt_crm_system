// «Кабинет CEO» (28.11.2026, docs/CEO_SPEC.md §4, этап 1): личный кабинет
// основателя — «Неделя» (план и чек-ин), «Динамика» и «Настройки».
// Вкладки «Развитие» и «Обзор» появятся на этапах 2–3 — пустыми их не
// показываем. ?checkin=1 (ссылка из пятничного напоминания) сразу открывает
// чек-ин, &week=YYYY-MM-DD выбирает неделю.
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { useUrlState } from '@/lib/urlState'
import { FOCUS } from './ceoUi'
import WeekTab from './WeekTab'
import TrendTab from './TrendTab'
import SettingsTab from './SettingsTab'

const TABS = [
  { key: 'week', label: 'Неделя' },
  { key: 'trend', label: 'Динамика' },
  { key: 'settings', label: 'Настройки' },
] as const
type Tab = typeof TABS[number]['key']
const TAB_KEYS = TABS.map(t => t.key) as readonly Tab[]

export default function CeoPage() {
  const user = useAuthStore(s => s.user)
  const [tab, setTab] = useUrlState<Tab>('tab', 'week', TAB_KEYS)

  // Маршрут пускает основателя по роли, а «Войти как» видно только здесь:
  // сервер всё равно ответит 403 — говорим об этом сразу и по-человечески.
  if (!canSeeCeo(user)) {
    return (
      <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
        <h1 className="font-semibold text-surface-900 dark:text-surface-50">Кабинет CEO личный</h1>
        <p className="text-sm text-surface-500 dark:text-surface-400">
          {user?.impersonator
            ? 'Под чужой учёткой он не открывается. Вернитесь в свой аккаунт.'
            : 'Он доступен только основателю.'}
        </p>
        <Link to="/" className="btn-secondary mt-2 min-h-[44px] lg:min-h-[36px]">На главную</Link>
      </section>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <header className="flex flex-col gap-3">
        <h1 className="page-title">Кабинет CEO</h1>
        <div role="tablist" aria-label="Разделы кабинета" className="flex gap-1 border-b border-surface-200 dark:border-surface-700">
          {TABS.map(t => {
            const on = tab === t.key
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.key)}
                className={clsx(
                  '-mb-px min-h-[44px] border-b-2 px-3 text-sm font-semibold transition-colors lg:min-h-[38px]',
                  on
                    ? 'border-surface-900 text-surface-900 dark:border-surface-50 dark:text-surface-50'
                    : 'border-transparent text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100',
                  FOCUS,
                )}
              >
                {t.label}
              </button>
            )
          })}
        </div>
      </header>
      {tab === 'week' && <WeekTab />}
      {tab === 'trend' && <TrendTab />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  )
}
