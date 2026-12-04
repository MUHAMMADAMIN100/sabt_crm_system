// «Игра» · Правила (/game/rules) — v3 (владелец 05.12.2026, п.9, п.14: «проще, интереснее, меньше текста»).
// Сотруднику — игровые карточки, а не абзацы: «Как играть» (лид и 4 фразы), «Твоя роль», «Значки на
// карте», «Награды», «Общая цель» и одна строка мелко «Игра только показывает работу из CRM». Подробности
// («как растёт», вес, опыт) — только в подсказках (GameTip: наведение, фокус, долгий тап). Денег в игре
// нет (п.15) — ни сумм, ни фонда. Основателю ниже — свёрнутое «Как считается»: опыт, уровни, звания,
// Цитадель по уровням, энергия и внимание. Фразы, ремёсла и награды — из GET /game/rules (их задаёт
// сервер); если сервер старый — запасные фразы ниже.
import type { CSSProperties, ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import Building from '@/components/game/Building'
import Npc from '@/components/game/Npc'
import Badge from '@/components/game/Badge'
import { gameApi, gameKeys } from '@/services/game.api'
import { ROLE_LABELS, canSeeCeo, currentRole } from '@/lib/permissions'
import { useAuthStore } from '@/store/auth.store'
import GameLink from '@/lib/game/GameLink'
import { TIP, tip, type TipArg } from '@/lib/game/tips'
import type { CraftKind, RewardDef, RewardIcon, RoleCraftRule, RulesView } from '@/types/game'
import { Bar, FOCUS, GameError, GameTabs, More, NEUTRAL_LOOK, ResourceIcon, UtilIcon, fmtN, plural, type UtilKey } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

export default function RulesPage() {
  const q = useQuery({ queryKey: gameKeys.rules, queryFn: gameApi.rules, staleTime: 60_000, placeholderData: keepPreviousData })
  return (
    <div className="game-root mx-auto flex w-full max-w-5xl flex-col gap-4">
      <header className="flex flex-col gap-2">
        <GameTabs />
        <h1 className="page-title">Правила игры</h1>
      </header>
      {q.isPending ? (
        <div role="status" aria-label="Загружаем правила" className="flex flex-col gap-4">
          <div className="skeleton h-40" />
          <div className="grid gap-4 sm:grid-cols-2"><div className="skeleton h-40" /><div className="skeleton h-40" /></div>
        </div>
      ) : q.isError || !q.data
        ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
        : <RulesBody r={q.data} />}
    </div>
  )
}

// ---------- запасные тексты (старый сервер без v3-полей) ----------

const LEAD = 'Работаешь — твой город растёт.'

type SimpleIcon = NonNullable<RulesView['simple']>[number]['icon']
const SIMPLE_FALLBACK: NonNullable<RulesView['simple']> = [
  { icon: 'house', text: LEAD },
  { icon: 'weight', text: 'Каждая работа — дом. Сложная работа приносит больше.' },
  { icon: 'coin', text: 'За работу в срок получаешь монеты, а монеты меняешь на призы.' },
  { icon: 'chest', text: 'Закрыл дела дня — открой сундук.' },
  { icon: 'idea', text: 'Помог бизнесу — отправь результат, идею или то, что изучил.' },
]

/** Карточка «Как играть»: значок, цвет плитки и подсказка «как это работает». */
const SIMPLE_LOOK: Record<SimpleIcon, { emoji: string; bg: string; tip: TipArg }> = {
  house: { emoji: '🏠', bg: 'rgba(96,165,250,.18)', tip: ['Твой город', 'Каждый проект или работа — дом. План месяца выполнен — дом достроен.'] },
  weight: { emoji: '🏗️', bg: 'rgba(251,146,60,.18)', tip: ['Сложность', 'Лёгкая работа ×1, средняя ×2, сложная ×3 — по оценке задачи или типу ролика.'] },
  coin: { emoji: '🪙', bg: 'rgba(251,191,36,.20)', tip: 'coins' },
  chest: { emoji: '🎁', bg: 'rgba(167,139,250,.20)', tip: 'chest' },
  idea: { emoji: '💡', bg: 'rgba(74,222,128,.18)', tip: ['Помочь бизнесу', 'Отправьте заявку: результат, идею или что изучили. Мэр или основатель подтвердит.'] },
}

const CRAFTS_FALLBACK: RoleCraftRule[] = [
  { kind: 'edit', name: 'Мастерская', roles: ['video_editor', 'designer'], line: 'Каждый ролик — стройка на несколько дней. Сдал без правок — бонус.', tips: [] },
  { kind: 'smm', name: 'Лента', roles: ['smm_specialist', 'smm_director', 'stories_checker'], line: 'Каждый клиент — дом. Публикации по плану достраивают его к концу цикла.', tips: [] },
  { kind: 'shoot', name: 'Выезд', roles: ['videographer', 'producer'], line: 'Каждый съёмочный день — выезд. Снял всё по плану — бонус.', tips: [] },
  { kind: 'sales', name: 'Воронка', roles: ['sales_manager_smm', 'sales_manager_dev'], line: 'Каждый лид — башня. Шаг по воронке — этаж, договор — флаг.', tips: [] },
  { kind: 'dev', name: 'Лаборатория', roles: ['developer', 'dev_director'], line: 'Проект растёт этажами. Каждая задача в срок — этаж.', tips: [] },
  { kind: 'pm', name: 'Ратуша', roles: ['pm_dev'], line: 'Твои бизнесы двигаются — ты получаешь бонус.', tips: [] },
  { kind: 'tasks', name: 'Задачи', roles: [], line: 'Каждая задача в срок — кирпич в твой город.', tips: [] },
]

const CRAFT_LOOK: Record<CraftKind, { emoji: string; bg: string }> = {
  edit: { emoji: '🎬', bg: 'rgba(251,113,133,.18)' },
  design: { emoji: '🎨', bg: 'rgba(244,114,182,.18)' },
  smm: { emoji: '📱', bg: 'rgba(45,212,191,.18)' },
  shoot: { emoji: '🎥', bg: 'rgba(96,165,250,.18)' },
  sales: { emoji: '🤝', bg: 'rgba(96,165,250,.18)' },
  dev: { emoji: '🧪', bg: 'rgba(167,139,250,.20)' },
  pm: { emoji: '🏛️', bg: 'rgba(251,191,36,.20)' },
  tasks: { emoji: '🧱', bg: 'rgba(229,122,78,.20)' },
}

const REWARD_EMOJI: Record<RewardIcon, string> = {
  sun: '🌞', clock: '⏰', lunch: '🍽️', book: '📚', pick: '🎯', crown: '👑', chat: '💬', gift: '🎁', star: '⭐', home: '🏡', cup: '🏆', medal: '🏅',
}

// ---------- значки на карте ----------

type Sign = { k: keyof typeof TIP; label: string; util?: UtilKey; glyph?: string; color?: string }
const SIGNS: Sign[] = [
  { k: 'util.ai', label: 'Свет', util: 'ai' },
  { k: 'util.tg', label: 'Вода', util: 'tg' },
  { k: 'util.shift', label: 'Дым', util: 'shift' },
  { k: 'util.rest', label: 'Сад', util: 'rest' },
  { k: 'zzz', label: 'спит', glyph: 'z z z', color: '#BAD0E6' },
  { k: 'st.break', label: 'перерыв', glyph: '☕' },
  { k: 'map.late', label: 'просрочено', glyph: '!', color: '#FB923C' },
  { k: 'map.up', label: 'скоро уровень', glyph: '↑', color: '#FCD34D' },
  { k: 'map.crane', label: 'стройка', glyph: '🏗️' },
  { k: 'map.bridge', label: 'два бизнеса', glyph: '🌉' },
]

// ---------- вёрстка ----------

const H2 = 'm-0 text-lg font-bold text-surface-900 dark:text-surface-50'

function Section({ id, title, children, className, titleTip, cv }: {
  id: string; title: string; children: ReactNode; className?: string; titleTip?: TipArg
  /** Раздел ниже первого экрана: не рисовать, пока не доскроллили; число — высота-заглушка, px. */
  cv?: number
}) {
  return (
    <section aria-labelledby={id} className={['card flex flex-col gap-3', cv ? 'g-cv' : '', className].filter(Boolean).join(' ')}
      style={cv ? ({ '--g-cis': cv + 'px' } as CSSProperties) : undefined}>
      <h2 id={id} className={H2}>
        {titleTip ? <span className="g-term" tabIndex={0} {...tip(titleTip)}>{title}</span> : title}
      </h2>
      {children}
    </section>
  )
}

/** Плитка-значок 56 px с цветным фоном. */
function Tile({ emoji, bg, size = 56, children }: { emoji?: string; bg: string; size?: number; children?: ReactNode }) {
  return (
    <span aria-hidden="true" className="flex flex-none items-center justify-center rounded-2xl"
      style={{ width: size, height: size, background: bg, fontSize: Math.round(size * 0.5), lineHeight: 1 }}>
      {children ?? emoji}
    </span>
  )
}

function RulesBody({ r }: { r: RulesView }) {
  const user = useAuthStore(s => s.user)
  const isCeo = canSeeCeo(user)
  const simple = r.simple?.length ? r.simple : SIMPLE_FALLBACK
  const lead = simple[0]?.text === LEAD ? LEAD : null
  const cards = lead ? simple.slice(1) : simple
  const crafts = r.crafts?.length ? r.crafts : CRAFTS_FALLBACK
  const role = currentRole(user?.role) as string | undefined
  // ремесло смотрящего: с сервера; у старого сервера — по роли (основатель — без ремесла)
  const myCraft: RoleCraftRule | null = r.myCraft !== undefined
    ? r.myCraft
    : isCeo ? null : (crafts.find(c => role && c.roles.includes(role)) ?? crafts.find(c => c.kind === 'tasks') ?? null)
  const others = crafts.filter(c => c.kind !== myCraft?.kind)
  const rewards = (r.rewards ?? []).filter(x => x.active).sort((a, b) => a.order - b.order).slice(0, 3)

  return (
    <>
      {/* 1. Как играть — лид и 4 фразы; подробности в подсказках */}
      <section aria-labelledby="g-r-play" className="card flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="relative hidden h-[64px] w-[120px] flex-none sm:block">
            <span className="absolute left-0 top-0"><Building kind="hall" color="#2DD4BF" level={3} lit ready night size={64} label="Ратуша" /></span>
            <span className="absolute left-[54px] top-[18px]"><Npc look={{ ...NEUTRAL_LOOK, shirt: '#60A5FA', hairStyle: 'bun' }} size={40} bob label="Сотрудник" /></span>
            <span className="absolute left-[84px] top-[4px]"><Badge icon="chest" tier="gold" size={36} label="Сундук" /></span>
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <h2 id="g-r-play" className={H2}>Как играть</h2>
            {lead && <p className="m-0 text-[17px] font-semibold leading-6 text-[color:var(--g-gold-text)]">{lead}</p>}
          </span>
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:gap-3 lg:grid-cols-4">
          {cards.map((c, i) => {
            const look = SIMPLE_LOOK[c.icon] ?? SIMPLE_LOOK.house
            return (
              <li key={c.icon + i} tabIndex={0} {...tip(look.tip)}
                className={`flex flex-col items-start gap-2.5 rounded-2xl bg-surface-100 p-3 dark:bg-surface-700/40 ${FOCUS}`}>
                <Tile emoji={look.emoji} bg={look.bg} />
                <span className="text-[15px] font-semibold leading-5 text-surface-900 dark:text-surface-50">{c.text}</span>
              </li>
            )
          })}
        </ul>
      </section>

      {/* 2. Твоя роль (у основателя — роли команды) */}
      <Section id="g-r-role" title={myCraft ? 'Твоя роль' : 'Роли команды'}>
        {myCraft && <CraftCard c={myCraft} big />}
        {others.length > 0 && (myCraft ? (
          <More label="Другие роли">
            <CraftChips list={others} />
          </More>
        ) : <CraftChips list={others} />)}
      </Section>

      {/* 3. Значки на карте */}
      <Section id="g-r-signs" title="Значки на карте" cv={260}>
        <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
          {SIGNS.map(sg => (
            <li key={sg.k} tabIndex={0} {...tip(sg.k)}
              className={`flex min-h-[52px] items-center gap-2.5 rounded-xl bg-surface-100 px-2.5 py-2 dark:bg-surface-700/40 ${FOCUS}`}>
              <span aria-hidden="true" className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-surface-800 text-[15px] font-bold"
                style={{ color: sg.color ?? '#F3F5F8' }}>
                {sg.util ? <UtilIcon k={sg.util} size={20} /> : sg.glyph}
              </span>
              <span className="text-sm font-semibold text-surface-800 dark:text-surface-100">{sg.label}</span>
            </li>
          ))}
        </ul>
      </Section>

      {/* 4. Награды из каталога основателя — только монеты, без денег */}
      {rewards.length > 0 && (
        <Section id="g-r-rew" title="Награды" titleTip="rewards" cv={200}>
          <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-3">
            {rewards.map(w => <RewardCard key={w.id} w={w} />)}
          </ul>
          <GameLink to={isCeo ? '/game/team' : '/game/me'}
            className={`inline-flex min-h-[44px] items-center self-start text-sm font-semibold text-primary-600 underline-offset-2 hover:underline lg:min-h-[32px] dark:text-primary-300 ${FOCUS}`}>
            Все награды ›
          </GameLink>
        </Section>
      )}

      {/* 5. Общая цель — Цитадель «Своя студия» уровнем и полосой, без сумм */}
      <Goal r={r} />

      <p className="m-0 text-center text-xs text-surface-500 dark:text-surface-400">Игра только показывает работу из CRM. Зарплату и KPI она не меняет.</p>

      {/* 7. Только основателю — как считается (свёрнуто) */}
      {isCeo && (
        <More label="Как считается" note="опыт, уровни, звания, Цитадель, энергия" className="card">
          <HowItCounts r={r} />
        </More>
      )}
    </>
  )
}

function CraftCard({ c, big }: { c: RoleCraftRule; big?: boolean }) {
  const look = CRAFT_LOOK[c.kind] ?? CRAFT_LOOK.tasks
  const more = c.tips.map(([a, b]) => `${a} — ${b}`).join('. ')
  return (
    <div tabIndex={0} {...tip([c.name, more || c.line])}
      className={`flex items-center gap-3 rounded-2xl bg-surface-100 p-3 dark:bg-surface-700/40 ${FOCUS}`}>
      <Tile emoji={look.emoji} bg={look.bg} size={big ? 56 : 44} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="text-[15px] font-semibold leading-5 text-surface-900 dark:text-surface-50">{c.name}</b>
        <span className="text-sm leading-5 text-surface-700 dark:text-surface-200">{c.line}</span>
      </span>
    </div>
  )
}

/** Роли чипами: тап или наведение — подсказка в одну строку. */
function CraftChips({ list }: { list: RoleCraftRule[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
      {list.map(c => {
        const look = CRAFT_LOOK[c.kind] ?? CRAFT_LOOK.tasks
        const who = c.roles.map(x => ROLE_LABELS[x]).filter(Boolean).join(', ')
        return (
          <li key={c.kind}>
            <button type="button" data-tip-toggle="" {...tip([who ? `${c.name} · ${who}` : c.name, c.line])}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-surface-200 bg-surface-50 px-3 text-sm font-semibold text-surface-800 lg:min-h-[36px] dark:border-surface-700 dark:bg-surface-800 dark:text-surface-100 ${FOCUS}`}>
              <span aria-hidden="true">{look.emoji}</span>{c.name}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function RewardCard({ w }: { w: RewardDef }) {
  return (
    <li tabIndex={0} {...tip([w.name, w.note || TIP.rewards[1]])}
      className={`flex items-center gap-3 rounded-2xl bg-surface-100 p-3 dark:bg-surface-700/40 ${FOCUS}`}>
      <Tile emoji={REWARD_EMOJI[w.icon] ?? '🎁'} bg="rgba(251,191,36,.18)" size={44} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <b className="truncate text-sm font-semibold text-surface-900 dark:text-surface-50">{w.name}</b>
        <span className="text-sm font-bold tabular-nums text-[color:var(--g-gold-text)]">{fmtN(w.price)} 🪙</span>
      </span>
    </li>
  )
}

/** «Общая цель»: Цитадель — чип «ур. N», полоса по уровням и три ресурса одной строкой (без чисел). */
function Goal({ r }: { r: RulesView }) {
  const lv = r.citadelLevels
  if (!lv.length) return null
  const cur = lv.find(l => l.current) ?? [...lv].reverse().find(l => l.done) ?? lv[0]
  const max = Math.max(...lv.map(l => l.level))
  const pct = max > 1 ? ((cur.level - 1) / (max - 1)) * 100 : 100
  const res: { k: 'bricks' | 'crystals' | 'gold'; name: string; text: string }[] = [
    { k: 'bricks', name: 'Кирпичи', text: 'задачи в срок' },
    { k: 'crystals', name: 'Кристаллы', text: 'выигранные сделки' },
    { k: 'gold', name: 'Золото', text: 'результаты бизнесов' },
  ]
  return (
    <Section id="g-r-goal" title="Общая цель" cv={220}>
      <div className="flex flex-wrap items-center gap-2" {...tip('level.citadel')}>
        <b className="text-[15px] font-semibold text-surface-900 dark:text-surface-50">Цитадель «Своя студия»</b>
        <span className="rounded-full border px-2 text-xs font-semibold leading-5" style={{ borderColor: 'var(--g-gold-line)', color: 'var(--g-gold-text)' }}>
          ур. {cur.level}
        </span>
      </div>
      <Bar pct={pct} color="#FBBF24" height={8} label={`Цитадель: уровень ${cur.level} из ${max}`} />
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0" {...tip('resources')}>
        {res.map(x => (
          <li key={x.k} className="flex items-center gap-2.5" {...tip(x.k)}>
            <ResourceIcon kind={x.k} size={24} />
            <span className="text-sm text-surface-800 dark:text-surface-100"><b className="font-semibold">{x.name}</b> — {x.text}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// ---------- только основателю: как считается ----------

function HowItCounts({ r }: { r: RulesView }) {
  const lv = r.levels
  const maxFrom = Math.max(1, ...lv.map(l => l.from))
  const roles = Object.keys(r.titles)
  return (
    <div className="flex flex-col gap-5 text-sm text-surface-700 dark:text-surface-200">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Опыт сотрудников</h3>
          <RuleList rows={r.xpRules} label="Опыт сотрудников" />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Опыт основателя</h3>
          <RuleList rows={r.ceoXpRules} label="Опыт основателя" />
        </div>
      </div>

      {(r.crafts ?? []).some(c => c.tips.length > 0) && (
        <div className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Бонусы ремёсел</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {(r.crafts ?? []).filter(c => c.tips.length > 0).map(c => (
              <div key={c.kind} className="flex flex-col gap-1">
                <b className="text-[13px] font-semibold text-surface-900 dark:text-surface-50">{CRAFT_LOOK[c.kind]?.emoji} {c.name}</b>
                <RuleList rows={c.tips} label={`Бонусы: ${c.name}`} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Уровни</h3>
        <ol aria-label="Сколько опыта нужно для уровня" className="m-0 flex list-none items-end gap-1 overflow-x-auto p-0 pb-1">
          {lv.map(l => (
            <li key={l.level} className="flex min-w-[40px] flex-1 flex-col items-center gap-1">
              <span aria-hidden="true" className="block w-full rounded-t-md" style={{ height: Math.round(4 + 36 * l.from / maxFrom), background: 'rgba(125,179,240,.30)' }} />
              <b className="text-xs font-bold text-surface-900 dark:text-surface-50">{l.level}</b>
              <span className="whitespace-nowrap text-xs tabular-nums text-surface-500 dark:text-surface-400">{fmtN(l.from)}</span>
            </li>
          ))}
        </ol>
        <span className="text-xs text-surface-500 dark:text-surface-400">Сверху — уровень, снизу — опыт. Звание: у сотрудников каждые 3 уровня, у основателя — каждые 4.</span>
      </div>

      {roles.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <caption className="sr-only">Звания по ролям</caption>
            <thead>
              <tr className="text-left text-xs text-surface-500 dark:text-surface-400">
                <th scope="col" className="py-1.5 pr-3 font-semibold">Роль</th>
                <th scope="col" className="py-1.5 font-semibold">Звания по порядку</th>
              </tr>
            </thead>
            <tbody>
              {roles.map(role => (
                <tr key={role} className="border-t border-surface-200 align-top dark:border-surface-700">
                  <th scope="row" className="py-2 pr-3 text-left font-semibold">{ROLE_LABELS[role] ?? role}</th>
                  <td className="py-2">
                    <ol className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                      {r.titles[role].map((t, i) => (
                        <li key={t + i} className="inline-flex h-6 items-center rounded-md bg-surface-100 px-2 text-xs text-surface-800 dark:bg-surface-700/60 dark:text-surface-100">{t}</li>
                      ))}
                    </ol>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Цитадель по уровням</h3>
        <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
          {r.citadelLevels.map(l => {
            const parts: string[] = []
            // золото — результаты бизнесов (штуки); старое значение фонда (большие суммы) не показываем
            if (l.need.gold != null && l.need.gold > 0 && l.need.gold <= 1000) parts.push(`${fmtN(l.need.gold)} ${plural(l.need.gold, 'результат', 'результата', 'результатов')}`)
            if (l.need.bricks > 0) parts.push(`${fmtN(l.need.bricks)} ${plural(l.need.bricks, 'кирпич', 'кирпича', 'кирпичей')}`)
            if (l.need.crystals > 0) parts.push(`${fmtN(l.need.crystals)} ${plural(l.need.crystals, 'кристалл', 'кристалла', 'кристаллов')}`)
            return (
              <li key={l.level} aria-current={l.current ? 'step' : undefined} className="flex flex-wrap items-baseline gap-x-2">
                <b className="font-semibold text-surface-900 dark:text-surface-50">Ур. {l.level} «{l.name}»</b>
                <span className="text-xs text-surface-500 dark:text-surface-400">{parts.length ? parts.join(', ') : 'старт'}</span>
                {l.unlocks && <span className="text-xs">· {l.unlocks}</span>}
              </li>
            )
          })}
        </ol>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Энергия</h3>
          <span>Падает: задач на неделю больше 5, больше 45 ч, просрочки, опоздания, несколько бизнесов сразу.</span>
          <span>Растёт: отпуск и ровная неделя. Видят сам человек и основатель.</span>
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-sm font-semibold text-surface-900 dark:text-surface-50">Внимание</h3>
          <span>Ваши действия в CRM по бизнесу против цели: задачи, встречи, приоритеты, комментарии.</span>
        </div>
      </div>
    </div>
  )
}

function RuleList({ rows, label }: { rows: [string, string][]; label: string }) {
  if (!rows.length) return <p className="m-0 text-sm text-surface-500 dark:text-surface-400">Правила появятся, когда сервер их пришлёт.</p>
  return (
    <dl aria-label={label} className="m-0 flex flex-col">
      {rows.map(([text, value], i) => (
        <div key={i} className="flex items-baseline gap-3 border-t border-surface-200 py-1.5 first:border-t-0 dark:border-surface-700">
          <dt className="min-w-0 flex-1 text-sm text-surface-700 dark:text-surface-200">{text}</dt>
          <dd className="m-0 flex-none text-sm font-bold tabular-nums text-[color:var(--g-gold-text)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
