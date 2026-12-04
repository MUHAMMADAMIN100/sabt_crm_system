// «Игра» · Правила (/game/rules) — 04.12.2026, docs/GAME_SPEC.md §2–§4, §7, §10.
// Вид — по макету GameRules: что откуда берётся, клан и Цитадель,
// коммуналка, опыт, серии, уровни и звания, квесты и сундук, награды,
// кто что видит, опоздания и «честно о деньгах». Числа опыта, уровни,
// звания, награды и уровни Цитадели — из GET /game/rules (их считает
// сервер), остальное — описание правил из ТЗ. Правила открыты всем.
//
// Скорость (04.12.2026): данные свежие 60 с; соседние экраны грузятся заранее при
// наведении (GameLink), переход — View Transitions; страница длинная — разделы ниже
// первого экрана браузер не рисует, пока до них не доскроллили (content-visibility).
import type { CSSProperties, ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { BatteryFull, BatteryLow, Castle, Home, Lock } from 'lucide-react'
import Building from '@/components/game/Building'
import Npc from '@/components/game/Npc'
import Badge from '@/components/game/Badge'
import GameLink from '@/lib/game/GameLink'
import { gameApi, gameKeys } from '@/services/game.api'
import { money } from '@/pages/finance/finlib'
import { ROLE_LABELS } from '@/lib/permissions'
import type { BuildingKind, RulesView } from '@/types/game'
import UtilityHouse from './UtilityHouse'
import { FOCUS, GameError, NEUTRAL_LOOK, ResourceIcon, UTIL_KEYS, UTIL_META, UtilIcon, fmtN, plural } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

export default function RulesPage() {
  const q = useQuery({ queryKey: gameKeys.rules, queryFn: gameApi.rules, staleTime: 60_000, placeholderData: keepPreviousData })
  return (
    <div className="game-root mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="page-title">Правила игры</h1>
        <nav aria-label="Разделы игры" className="ml-auto flex flex-wrap gap-2">
          <GameLink to="/game" className={`btn-secondary min-h-[44px] lg:min-h-[38px] ${FOCUS}`}>
            <Castle aria-hidden="true" className="h-4 w-4" />Главный город
          </GameLink>
          <GameLink to="/game/me" className={`btn-secondary min-h-[44px] lg:min-h-[38px] ${FOCUS}`}>
            <Home aria-hidden="true" className="h-4 w-4" />Мой город
          </GameLink>
        </nav>
      </header>
      {q.isPending ? (
        <div role="status" aria-label="Загружаем правила" className="flex flex-col gap-4">
          <div className="skeleton h-40" />
          <div className="grid gap-4 lg:grid-cols-2"><div className="skeleton h-64" /><div className="skeleton h-64" /></div>
        </div>
      ) : q.isError || !q.data
        ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
        : <RulesBody r={q.data} />}
    </div>
  )
}

function Section({ id, title, children, className, lead, cv }: {
  id: string; title: string; children: ReactNode; className?: string; lead?: string
  /** Раздел ниже первого экрана: не рисовать, пока не доскроллили; число — высота-заглушка, px. */
  cv?: number
}) {
  return (
    <section aria-labelledby={id} className={['card flex flex-col gap-3', cv ? 'g-cv' : '', className].filter(Boolean).join(' ')}
      style={cv ? ({ '--g-cis': cv + 'px' } as CSSProperties) : undefined}>
      <h2 id={id} className="text-lg font-bold text-surface-900 dark:text-surface-50">{title}</h2>
      {lead && <p className="max-w-[70ch] text-sm text-surface-600 dark:text-surface-300">{lead}</p>}
      {children}
    </section>
  )
}

const SOURCES: { kind: BuildingKind; color: string; title: string; text: string }[] = [
  { kind: 'tower', color: '#2DD4BF', title: 'Дом СММ-специалиста', text: 'Это СММ-проект: сколько проектов, столько домов. План месяца — нормы рилсов и постов проекта (или тариф), стройка — опубликованные рилсы и посты в цикле. Каждый месяц дом строится заново: котлован → фундамент → стены → крыша. Уровень дома — месяцы подряд по плану.' },
  { kind: 'studio', color: '#2DD4BF', title: 'Дом видеографа и монтажёра-дизайнера', text: 'Это проект из контент-плана: карточки месяца на вашей стадии (съёмка, монтаж или дизайн). План — карточки месяца, сделано — опубликованные.' },
  { kind: 'office', color: '#60A5FA', title: 'Дом менеджера продаж', text: 'Это сделка. Этажи — этапы воронки: новая заявка, ждём ответа, встреча, КП, договор, выиграна. Выигранная сделка — кристалл в клан.' },
  { kind: 'lab', color: '#A78BFA', title: 'Дом разработчика', text: 'Это проект разработки, где вы менеджер или участник. Этажи — этапы проекта в CRM.' },
  { kind: 'workshop', color: '#FB7185', title: 'Остальные роли', text: 'Дом — проект с вашими задачами. План и сделано — задачи месяца.' },
]

const ROLE_KEYS_CEO = new Set(['founder', 'Основатель', 'Губернатор'])

function RulesBody({ r }: { r: RulesView }) {
  const lv = r.levels
  const maxFrom = Math.max(1, ...lv.map(l => l.from))
  const roles = Object.keys(r.titles)
  const awardsAll = r.achievements.filter(a => a.who === 'all').length
  const awardsCeo = r.achievements.length - awardsAll

  return (
    <>
      <section aria-label="Коротко об игре" className="card flex flex-col gap-4 md:flex-row md:items-center">
        <div aria-hidden="true" className="relative mx-auto h-[150px] w-[300px] flex-none">
          <span className="absolute left-0 top-0"><Building kind="hall" color="#2DD4BF" level={3} lit ready night size={132} label="Ратуша" /></span>
          <span className="absolute left-[130px] top-[72px]"><Npc look={{ ...NEUTRAL_LOOK, shirt: '#60A5FA', hairStyle: 'bun', tie: true }} size={60} bob label="Сотрудник" /></span>
          <span className="absolute left-[200px] top-[20px]"><Badge icon="star" tier="gold" size={72} label="Награда" /></span>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="max-w-[68ch] text-[15px] text-surface-800 dark:text-surface-100">
            Игра показывает вашу работу в CRM как город: задачи в срок — кирпичи, проекты — дома, команда — клан с общей
            Цитаделью «Своя студия». Игра ничего не выдумывает: каждое число на экране — из CRM или из настройки основателя.
          </p>
          <p className="text-sm text-surface-500 dark:text-surface-400">Эти правила открыты всем: каждый видит, за что и сколько опыта получает.</p>
        </div>
      </section>

      <Section id="g-r-src" title="Что откуда берётся">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {SOURCES.map(s => (
            <li key={s.title} className="flex gap-3 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
              <span aria-hidden="true" className="flex-none"><Building kind={s.kind} color={s.color} level={2} lit night size={52} label={s.title} /></span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <h3 className="text-sm font-semibold text-surface-900 dark:text-surface-50">{s.title}</h3>
                <p className="text-sm text-surface-600 dark:text-surface-300">{s.text}</p>
              </span>
            </li>
          ))}
          <li className="flex gap-3 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
            <span aria-hidden="true" className="flex h-[52px] w-[52px] flex-none items-end justify-center"><Npc look={NEUTRAL_LOOK} size={50} label="Персонаж" /></span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <h3 className="text-sm font-semibold text-surface-900 dark:text-surface-50">Персонаж</h3>
              <p className="text-sm text-surface-600 dark:text-surface-300">Это сам сотрудник. Пришёл, опоздал, в отпуске — из «Смен». KPI — из раздела KPI, зарплата — из «Финансов».</p>
            </span>
          </li>
        </ul>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="g-r-clan" cv={620} title="Клан и Цитадель" lead="Вся команда — один клан. Общая цель — своя студия: Цитадель в центре главного города. Её строят три ресурса.">
          <ul className="flex flex-col gap-2">
            <ResRow k="gold" name="Золото" text="Баланс счёта фонда «Студия» в «Финансах». Сотрудники видят только проценты, суммы — основатель." />
            <ResRow k="bricks" name="Кирпичи" text="Задачи всей команды, закрытые в срок, с начала игры. Задача с опозданием — 0 кирпичей, без штрафа." />
            <ResRow k="crystals" name="Кристаллы" text="Выигранные сделки из «Продаж». Продления пока не считаются." />
          </ul>
          <h3 className="mt-1 text-sm font-semibold text-surface-900 dark:text-surface-50">Уровни Цитадели</h3>
          <ol className="flex flex-col gap-2">
            {r.citadelLevels.map(l => {
              const parts: string[] = []
              if (l.need.gold != null && l.need.gold > 0) parts.push(`золото ${money(l.need.gold)}`)
              else if (l.level > 1) parts.push('золото (сумму видит основатель)')
              if (l.need.bricks > 0) parts.push(`${fmtN(l.need.bricks)} ${plural(l.need.bricks, 'кирпич', 'кирпича', 'кирпичей')}`)
              if (l.need.crystals > 0) parts.push(`${fmtN(l.need.crystals)} ${plural(l.need.crystals, 'кристалл', 'кристалла', 'кристаллов')}`)
              return (
                <li key={l.level} aria-current={l.current ? 'step' : undefined} className="flex gap-2.5">
                  <span aria-hidden="true" className="flex h-7 w-7 flex-none items-center justify-center rounded-full border-2 text-xs font-bold"
                    style={{ background: l.done ? 'var(--g-gold)' : 'transparent', color: l.done ? 'var(--g-gold-ink)' : 'rgb(var(--surf-300))', borderColor: l.done || l.current ? 'var(--g-gold)' : 'rgb(var(--surf-600))' }}>
                    {l.level}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <b className="text-sm font-semibold text-surface-900 dark:text-surface-50">Ур. {l.level} «{l.name}»</b>
                      {l.current && <span className="rounded-full border px-2 text-xs font-semibold" style={{ borderColor: 'var(--g-gold-line)', color: 'var(--g-gold-text)' }}>сейчас</span>}
                    </span>
                    <span className="text-xs text-surface-500 dark:text-surface-400">{parts.length ? `Нужно: ${parts.join(', ')}` : 'Старт: ничего не нужно'}</span>
                    {l.unlocks && <span className="text-sm text-surface-700 dark:text-surface-200">{l.unlocks}</span>}
                  </span>
                </li>
              )
            })}
          </ol>
          <h3 className="mt-1 text-sm font-semibold text-surface-900 dark:text-surface-50">Строители</h3>
          <p className="text-sm text-surface-700 dark:text-surface-200"><b className="font-semibold">Основатель: 3</b> — это три приоритета недели.</p>
          <p className="text-sm text-surface-700 dark:text-surface-200">
            <b className="font-semibold">Сотрудник: 2</b> — задачи «в работе» одновременно. Больше двух — фокус теряется, но запрета нет. Цитадель ур. 3 даёт третьего строителя.
          </p>
          <h3 className="mt-1 text-sm font-semibold text-surface-900 dark:text-surface-50">Битва месяца</h3>
          <p className="text-sm text-surface-700 dark:text-surface-200">Районы клана (бизнесы) соревнуются по плану месяца. Каждый район получает до трёх звёзд — чем ближе к плану, тем больше.</p>
        </Section>

        <div className="flex flex-col gap-4">
          <Section id="g-r-util" cv={520} title="Коммуналка дома" lead="У каждого дома четыре «услуги». Всё подключено — дом живой: свет в окнах, вода в колодце, дым из трубы, сад в цвету.">
            <ul className="grid gap-2 sm:grid-cols-2">
              {UTIL_KEYS.map(k => {
                const m = UTIL_META[k]
                return (
                  <li key={k} className="flex flex-col gap-1 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-surface-900 dark:text-surface-50">
                      <UtilIcon k={k} size={16} />{m.name} — {m.what}
                    </span>
                    <span className="text-xs text-surface-500 dark:text-surface-400">Нет — {m.off}</span>
                    <span className="text-sm text-surface-700 dark:text-surface-200">{m.src}</span>
                    <span className="text-sm text-surface-700 dark:text-surface-200">Как включить: {m.fix.charAt(0).toLowerCase() + m.fix.slice(1)}</span>
                  </li>
                )
              })}
            </ul>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="flex-none"><UtilityHouse light water heat garden roof="#60A5FA" size={72} /></span>
              <p className="text-sm text-surface-700 dark:text-surface-200"><b className="font-semibold">За переработку опыт не даётся.</b> Сад — это забота о себе: если за неделю больше 45 часов, сад вянет. Отдохните — и он зацветёт снова.</p>
            </div>
          </Section>

          <Section id="g-r-streak" cv={200} title="Серии" lead="Серия — рабочие дни подряд по графику (без отсутствий и отпуска), когда у вас не было пропущенного дедлайна. Пропущенный дедлайн — задача с дедлайном в этот день, не закрытая до конца дня.">
            <h3 className="text-sm font-semibold text-surface-900 dark:text-surface-50">Если серия прервалась</h3>
            <p className="text-sm text-surface-700 dark:text-surface-200">Бывает. Закройте просрочку за 24 часа — день засчитается, серия вернётся. Так можно раз в неделю. Лучшая серия всё равно остаётся в профиле.</p>
          </Section>
        </div>
      </div>

      {/* Поправка владельца 04.12.2026: энергия — чтобы распределять нагрузку, а не ругать. */}
      <Section id="g-r-energy" cv={380} title="Энергия"
        lead="Батарейка у персонажа показывает, сколько сил осталось на неделю. Она считается из CRM и нужна, чтобы основатель вовремя распределял нагрузку, а не ругал.">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="flex flex-col gap-1.5 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-surface-900 dark:text-surface-50">
              <BatteryLow aria-hidden="true" className="h-4 w-4 text-[color:var(--g-late)]" />Что снижает
            </h3>
            <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm text-surface-700 dark:text-surface-200">
              <li>задач на неделю больше 5;</li>
              <li>переработки — больше 45 ч за неделю;</li>
              <li>просрочки;</li>
              <li>опоздания;</li>
              <li>работа в нескольких бизнесах сразу.</li>
            </ul>
          </div>
          <div className="flex flex-col gap-1.5 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-surface-900 dark:text-surface-50">
              <BatteryFull aria-hidden="true" className="h-4 w-4 text-[color:var(--g-ok)]" />Что заряжает
            </h3>
            <p className="text-sm text-surface-700 dark:text-surface-200">Отпуск. И ровная неделя: задачи по силам, без переработок и просрочек.</p>
          </div>
          <div className="flex flex-col gap-1.5 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-surface-900 dark:text-surface-50">
              <Lock aria-hidden="true" className="h-4 w-4 text-surface-400" />Кто видит
            </h3>
            <p className="text-sm text-surface-700 dark:text-surface-200">Сам человек и основатель. Коллеги чужую энергию не видят.</p>
          </div>
        </div>
        <p className="text-sm text-surface-700 dark:text-surface-200">
          Низкая энергия — не оценка работы. Это сигнал: пора сдвинуть сроки, снять лишний проект или дать помощника. На зарплату и KPI она не влияет.
        </p>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="g-r-xp" cv={420} title="Опыт сотрудников">
          <RuleList rows={r.xpRules} label="Опыт сотрудников" />
        </Section>
        <Section id="g-r-xpc" cv={420} title="Опыт основателя">
          <RuleList rows={r.ceoXpRules} label="Опыт основателя" />
        </Section>
      </div>

      <Section id="g-r-lvl" cv={420} title="Уровни и звания"
        lead={`Порог уровня n — 100·n(n−1)/2 опыта, поэтому каждый следующий уровень дольше. Новое звание у сотрудников — каждые 3 уровня, у основателя — каждые 4.`}>
        <ol aria-label="Сколько опыта нужно для уровня" className="flex items-end gap-1 overflow-x-auto pb-1">
          {lv.map(l => (
            <li key={l.level} className="flex min-w-[46px] flex-1 flex-col items-center gap-1">
              <span aria-hidden="true" className="block w-full rounded-t-md" style={{ height: Math.round(4 + 36 * l.from / maxFrom), background: 'rgba(125,179,240,.30)' }} />
              <b className="text-xs font-bold text-surface-900 dark:text-surface-50">{l.level}</b>
              <span className="whitespace-nowrap text-xs tabular-nums text-surface-500 dark:text-surface-400">{fmtN(l.from)}</span>
            </li>
          ))}
        </ol>
        <span className="text-xs text-surface-500 dark:text-surface-400">Сверху — уровень, снизу — сколько опыта нужно, чтобы на него выйти.</span>
        {roles.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-sm">
              <caption className="sr-only">Звания по ролям и с какого уровня</caption>
              <thead>
                <tr className="text-left text-xs text-surface-500 dark:text-surface-400">
                  <th scope="col" className="py-1.5 pr-3 font-semibold">Роль</th>
                  <th scope="col" className="py-1.5 font-semibold">Звания по порядку</th>
                </tr>
              </thead>
              <tbody>
                {roles.map(role => {
                  const ceo = ROLE_KEYS_CEO.has(role)
                  const step = ceo ? 4 : 3
                  return (
                    <tr key={role} className="border-t border-surface-200 align-top dark:border-surface-700">
                      <th scope="row" className="py-2 pr-3 text-left font-semibold" style={{ color: ceo ? 'var(--g-gold-text)' : undefined }}>
                        {ROLE_LABELS[role] ?? role}
                      </th>
                      <td className="py-2">
                        <ol className="flex flex-wrap gap-1.5">
                          {r.titles[role].map((t, i) => (
                            <li key={t + i} className="inline-flex h-6 items-center rounded-md bg-surface-100 px-2 text-xs text-surface-800 dark:bg-surface-700/60 dark:text-surface-100">
                              {t} <span className="ml-1 text-surface-500 dark:text-surface-400">с {i * step + 1}-го</span>
                            </li>
                          ))}
                        </ol>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="g-r-quest" cv={360} title="Квесты дня и сундук">
          <p className="text-sm text-surface-700 dark:text-surface-200">Каждый день — до трёх задач-квестов, в таком порядке:</p>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-surface-700 dark:text-surface-200">
            <li>просроченные;</li>
            <li>задачи с дедлайном сегодня;</li>
            <li>указы основателя.</li>
          </ol>
          <div className="flex items-center gap-3 rounded-xl p-3" style={{ background: 'var(--g-gold-soft)' }}>
            <span aria-hidden="true" className="flex-none"><Badge icon="chest" tier="gold" size={40} label="Сундук" /></span>
            <p className="text-sm text-surface-800 dark:text-surface-100">
              Все три закрыты сегодня — откройте сундук: <b className="font-semibold">+20 опыта</b> и украшение для вашего города
              (фонтан, сад, фонари, памятник). Только для красоты: на зарплату, KPI и деньги не влияет.
            </p>
          </div>
          <p className="text-xs text-surface-500 dark:text-surface-400">«Сделано» у квеста открывает саму задачу в CRM — закрывается она там, как обычно.</p>
        </Section>

        <Section id="g-r-see" cv={360} title="Кто что видит">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Кто что видит в игре</caption>
              <thead>
                <tr className="text-left text-xs text-surface-500 dark:text-surface-400">
                  <th scope="col" className="py-1.5 pr-2 font-semibold">Что</th>
                  <th scope="col" className="py-1.5 pr-2 font-semibold">Сам человек</th>
                  <th scope="col" className="py-1.5 pr-2 font-semibold">Основатель</th>
                  <th scope="col" className="py-1.5 font-semibold">Коллеги</th>
                </tr>
              </thead>
              <tbody className="text-surface-800 dark:text-surface-100">
                <SeeRow what="Зарплата" self="видит" ceo="видит" team="не видят" />
                <SeeRow what="Цитадель" self="в процентах" ceo="в суммах" team="в процентах" />
                <SeeRow what="Опоздания и KPI" self="видит" ceo="видит" team="не видят" />
                <SeeRow what="Энергия" self="видит" ceo="видит" team="не видят" />
                <SeeRow what="Коммуналка дома" self="видит" ceo="видит" team="видят, без причин" />
              </tbody>
            </table>
          </div>
          <p className="text-xs text-surface-500 dark:text-surface-400">Под «Войти как» чужая зарплата не показывается.</p>
        </Section>
      </div>

      <Section id="g-r-aw" cv={420} title="Награды"
        lead={`${r.achievements.length} ${plural(r.achievements.length, 'награда', 'награды', 'наград')} за реальные дела: ${awardsAll} — для всех${awardsCeo ? `, ${awardsCeo} — только для основателя` : ''}.`}>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {r.achievements.map(a => (
            <li key={a.id} className="flex items-center gap-2.5 rounded-xl border p-2.5"
              style={{ borderColor: a.who === 'ceo' ? 'var(--g-gold-line)' : 'rgb(var(--surf-700))', background: a.who === 'ceo' ? 'rgba(251,191,36,.07)' : undefined }}>
              <span className="flex-none"><Badge icon={a.icon} tier={a.tier} size={44} label={`${a.name}, ${a.tier === 'gold' ? 'золото' : a.tier === 'silver' ? 'серебро' : 'бронза'}`} /></span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <b className="text-[13px] font-semibold text-surface-900 dark:text-surface-50">{a.name}</b>
                  {a.who === 'ceo' && <span className="text-xs font-semibold text-[color:var(--g-gold-text)]">основатель</span>}
                </span>
                <span className="text-xs text-surface-500 dark:text-surface-400">{a.rule}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="g-r-late" cv={180} title="Опоздания и штрафы">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="flex-none"><Npc look={NEUTRAL_LOOK} size={52} label="Персонаж" /></span>
            <p className="text-sm text-surface-700 dark:text-surface-200">
              Игра только показывает опоздание — себе и основателю. Решение «штраф или простить» принимает основатель в «Финансах»,
              игра штраф не назначает. Если вы предупредили заранее, это тоже видно.
            </p>
          </div>
        </Section>
        <section aria-labelledby="g-r-money" className="flex flex-col gap-2 rounded-xl border p-4" style={{ borderColor: 'var(--g-gold-line)', background: 'var(--g-gold-soft)' }}>
          <h2 id="g-r-money" className="text-lg font-bold text-surface-900 dark:text-surface-50">Честно о деньгах</h2>
          <p className="text-[15px] text-surface-900 dark:text-surface-50">
            Игра сама не меняет зарплату, KPI и деньги. Награды — звания, украшения и признание. Связать уровни с премией может только основатель.
          </p>
        </section>
      </div>
    </>
  )
}

function ResRow({ k, name, text }: { k: 'gold' | 'bricks' | 'crystals'; name: string; text: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <ResourceIcon kind={k} size={28} />
      <span className="flex min-w-0 flex-col">
        <b className="text-sm font-semibold text-surface-900 dark:text-surface-50">{name}</b>
        <span className="text-sm text-surface-600 dark:text-surface-300">{text}</span>
      </span>
    </li>
  )
}

function RuleList({ rows, label }: { rows: [string, string][]; label: string }) {
  if (!rows.length) return <p className="text-sm text-surface-500 dark:text-surface-400">Правила появятся, когда сервер их пришлёт.</p>
  return (
    <dl aria-label={label} className="flex flex-col">
      {rows.map(([text, value], i) => (
        <div key={i} className="flex items-baseline gap-3 border-t border-surface-200 py-2 first:border-t-0 dark:border-surface-700">
          <dt className="min-w-0 flex-1 text-sm text-surface-700 dark:text-surface-200">{text}</dt>
          <dd className="flex-none text-sm font-bold tabular-nums text-[color:var(--g-gold-text)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function SeeRow({ what, self, ceo, team }: { what: string; self: string; ceo: string; team: string }) {
  const cell = (v: string) => (
    <td className="py-2 pr-2 text-xs sm:text-sm" style={{ color: v.startsWith('не ') ? 'rgb(var(--surf-400))' : undefined }}>{v}</td>
  )
  return (
    <tr className="border-t border-surface-200 dark:border-surface-700">
      <th scope="row" className="py-2 pr-2 text-left text-xs font-semibold sm:text-sm">{what}</th>
      {cell(self)}{cell(ceo)}{cell(team)}
    </tr>
  )
}
