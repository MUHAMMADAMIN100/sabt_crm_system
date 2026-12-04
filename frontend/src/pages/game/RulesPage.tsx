// «Игра» · Правила (/game/rules) — v3.1 (владелец 05.12.2026: «сотрудникам — максимально просто»).
// Сотруднику — 5 игровых фраз карточками: работаю в срок → монеты; монеты → здания и награды; цель →
// дом растёт; сундук дня; монеты команды строят «Свою студию». Первая карточка — что даёт монеты
// именно его роли (AUDIT.md, раздел C). Подробности — только в подсказках (GameTip: наведение, фокус,
// долгий тап). Основателю ниже — отдельный короткий раздел (4 фразы) и свёрнутое «Монеты по ролям».
// Денег в игре нет: ни сумм, ни фонда, ни обмена монет. Монеты — только игровая валюта.
// Страница без карты: прокручивается внутри оболочки игры (SHELL.md).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { gameApi, gameKeys } from '@/services/game.api'
import { canSeeCeo, currentRole } from '@/lib/permissions'
import { useAuthStore } from '@/store/auth.store'
import { tip, type TipArg } from '@/lib/game/tips'
import type { CraftKind, RulesView } from '@/types/game'
import { GameError, GameTabs, More } from './gameUi'
import './game.css'
import './founder.css'

export default function RulesPage() {
  const q = useQuery({ queryKey: gameKeys.rules, queryFn: gameApi.rules, staleTime: 60_000, placeholderData: keepPreviousData })
  return (
    <div className="game-root mx-auto flex w-full max-w-4xl flex-none flex-col gap-4 p-3 sm:p-4">
      <header className="flex flex-col gap-2">
        <GameTabs />
        <h1 className="page-title" tabIndex={-1}
          {...tip(['Игра', 'Игра только показывает работу из CRM. Сама ничего не пишет ни в финансы, ни в KPI.'])}>
          Правила
        </h1>
      </header>
      {q.isPending ? (
        <div role="status" aria-label="Загружаем правила" className="grid gap-3 sm:grid-cols-2">
          <div className="skeleton h-24" /><div className="skeleton h-24" /><div className="skeleton h-24" /><div className="skeleton h-24" />
        </div>
      ) : q.isError || !q.data
        ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
        : <RulesBody r={q.data} />}
    </div>
  )
}

// ---------- роли: за что монеты (AUDIT.md, раздел C) ----------

const ROLE_GOAL: Record<CraftKind, { emoji: string; name: string; goal: string }> = {
  edit: { emoji: '🎬', name: 'Монтаж', goal: 'ролик сдан к дате без правок' },
  design: { emoji: '🎨', name: 'Дизайн', goal: 'макет принят в срок' },
  smm: { emoji: '📱', name: 'СММ', goal: 'публикации клиента вышли в срок' },
  shoot: { emoji: '🎥', name: 'Съёмка', goal: 'снят весь план съёмочного дня' },
  sales: { emoji: '🤝', name: 'Продажи', goal: 'клиент подписал и оплатил' },
  dev: { emoji: '🧪', name: 'Разработка', goal: 'этап сдан клиенту в срок' },
  pm: { emoji: '🏛️', name: 'Проекты', goal: 'этап проекта принят в срок' },
  tasks: { emoji: '✅', name: 'Задачи', goal: 'задача закрыта в срок' },
}
const ROLE_ORDER: CraftKind[] = ['edit', 'smm', 'shoot', 'sales', 'dev', 'pm', 'tasks']

/** Роль → вид ремесла, если сервер не прислал myCraft. */
const ROLE_KIND: Record<string, CraftKind> = {
  video_editor: 'edit', designer: 'edit',
  smm_specialist: 'smm', smm_director: 'smm', stories_checker: 'smm',
  videographer: 'shoot', producer: 'shoot',
  sales_manager_smm: 'sales', sales_manager_dev: 'sales',
  developer: 'dev', dev_director: 'dev',
  pm_dev: 'pm',
}

interface Rule { key: string; emoji: string; bg: string; text: string; sub?: string; tip: TipArg }

function RuleCards({ list, label }: { list: Rule[]; label: string }) {
  return (
    <ul className="gfd-rules" aria-label={label}>
      {list.map((c, i) => (
        <li key={c.key} tabIndex={0} {...tip(c.tip)} className="gfd-rule" style={{ animationDelay: `${i * 40}ms` }}>
          <span aria-hidden="true" className="gfd-tile" style={{ background: c.bg }}>{c.emoji}</span>
          <span style={{ minWidth: 0 }}>
            <b>{c.text}</b>
            {c.sub && <small>{c.sub}</small>}
          </span>
        </li>
      ))}
    </ul>
  )
}

const H2 = 'm-0 text-lg font-bold text-surface-900 dark:text-surface-50'

function RulesBody({ r }: { r: RulesView }) {
  const user = useAuthStore(s => s.user)
  const isCeo = canSeeCeo(user)
  const role = currentRole(user?.role) as string | undefined
  // своё ремесло: с сервера; у старого сервера — по роли; у основателя — нет
  const kind: CraftKind | null = r.myCraft !== undefined
    ? (r.myCraft?.kind ?? null)
    : isCeo ? null : (role && ROLE_KIND[role]) || 'tasks'
  const mine = kind ? ROLE_GOAL[kind] ?? ROLE_GOAL.tasks : null

  const play: Rule[] = [
    {
      key: 'coins', emoji: '🪙', bg: 'rgba(251,191,36,.20)', text: 'Работай в срок — получай монеты',
      sub: mine ? `${mine.name}: ${mine.goal}` : undefined,
      tip: ['Монеты', 'Монеты дают за свой результат в срок. Это игровая валюта, не деньги.'],
    },
    {
      key: 'shop', emoji: '🏗️', bg: 'rgba(96,165,250,.18)', text: 'Монеты — на здания и награды',
      sub: 'выходной, обед с командой, курс',
      tip: ['Магазин', 'Здания покупаешь для своего города. Награду подтверждает основатель.'],
    },
    {
      key: 'goal', emoji: '🌱', bg: 'rgba(74,222,128,.18)', text: 'Поставь цель — дом растёт',
      sub: 'отмечайся каждый день',
      tip: ['Цели', 'Цель одобряет основатель. Каждая отметка «Сделал сегодня» строит дом: участок, фундамент, стены, крыша, флаг.'],
    },
    { key: 'chest', emoji: '🎁', bg: 'rgba(167,139,250,.20)', text: 'Закрыл дела дня — открой сундук', tip: 'chest' },
    {
      key: 'studio', emoji: '🏰', bg: 'rgba(251,146,60,.18)', text: 'Монеты команды строят «Свою студию»',
      tip: ['Своя студия', 'Цитадель в главном городе растёт от монет всей команды.'],
    },
  ]

  const founder: Rule[] = [
    { key: 'biz', emoji: '🗺️', bg: 'rgba(45,212,191,.18)', text: 'Видите все бизнесы', sub: 'движение и цифры этапов', tip: ['Бизнесы', 'Схема и города бизнесов: этапы, цифры, кто чем занят по «Сменам».'] },
    { key: 'goals', emoji: '✅', bg: 'rgba(74,222,128,.18)', text: 'Одобряете цели команды', sub: '«Команда» → «Цели»', tip: ['Цели команды', 'После одобрения у человека начинает строиться дом цели.'] },
    { key: 'shop', emoji: '🛍️', bg: 'rgba(251,191,36,.20)', text: 'Задаёте магазин', sub: 'здания и награды за монеты', tip: ['Магазин команды', 'В «Команде». Только неденежные награды: выходной, обед, курс, выбор задачи, звание.'] },
    { key: 'give', emoji: '🎁', bg: 'rgba(167,139,250,.20)', text: 'Вручаете награды', sub: 'отказ — монеты вернутся', tip: ['Заявки на награды', 'Человек выбирает награду за монеты, вы вручаете или отказываете с причиной.'] },
  ]

  return (
    <>
      <section aria-labelledby="g-r-play" className="flex flex-col gap-3">
        <h2 id="g-r-play" className={H2}>Как играть</h2>
        <RuleCards list={play} label="Как играть" />
      </section>

      {isCeo && (
        <section aria-labelledby="g-r-ceo" className="flex flex-col gap-3">
          <h2 id="g-r-ceo" className={H2}>Для основателя</h2>
          <RuleCards list={founder} label="Для основателя" />
          <More label="Монеты по ролям" className="card">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {ROLE_ORDER.map(k => {
                const g = ROLE_GOAL[k]
                return (
                  <li key={k} className="flex items-baseline gap-2 text-sm text-surface-800 dark:text-surface-100">
                    <span aria-hidden="true">{g.emoji}</span>
                    <b className="font-semibold">{g.name}</b>
                    <span className="text-surface-600 dark:text-surface-300">— {g.goal}</span>
                  </li>
                )
              })}
            </ul>
          </More>
        </section>
      )}
    </>
  )
}
