// «Игра» · Мой город (/game/me) — 04.12.2026, docs/GAME_SPEC.md §1, §4, §7, §8.
// Вид — по макетам EmployeeTown (компьютер) и MobileEmployee (телефон).
// Сверху — уровень, звание, опыт, серия, смена и KPI. Карта: дома-проекты
// строятся по стадиям месяца, свой дом с «коммуналкой», Цитадель на
// горизонте (только %). Справа (на телефоне — ниже) — квесты дня и сундук,
// серия, своя зарплата (видит только сам человек; под «Войти как» сервер
// присылает null — блока нет), звёзды от основателя. «Сделано» у квеста
// ведёт на саму задачу в CRM: игра ничего не закрывает за человека.
//
// Скорость и плавность (04.12.2026, правила владельца «быстрее и без лагов»):
// данные свежие 60 с; соседние экраны (главный город, правила) грузятся заранее при
// наведении, переход — View Transitions; карта в memo; опыт и проценты докручиваются,
// прибавка опыта — короткое «+N опыта»; списки ниже экрана — content-visibility.
//
// Проще (владелец 04.12.2026): на виду — уровень, энергия, мои дома и квесты (задачи);
// коммуналка, награды, серия, зарплата, Цитадель и звёзды — в «Подробнее» (закрыто).
// Разделы игры — подменю «Игры» в боковом меню, на телефоне — вкладки сверху.
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Castle, Check, Eye, EyeOff, Flame, Hammer, Lock, Scroll, Star, TrendingDown, TrendingUp, Clock, ExternalLink } from 'lucide-react'
import Npc from '@/components/game/Npc'
import Badge from '@/components/game/Badge'
import EnergyBattery from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat } from '@/components/game/GameStage'
import GameLink from '@/lib/game/GameLink'
import { CountUp, PopUp, useRise } from '@/lib/game/gameMotion'
import { gameApi, gameKeys } from '@/services/game.api'
import { money, monthLabel } from '@/pages/finance/finlib'
import type { CrmStatus, EnergyView, GamePerson, House, MyGameView, QuestTask, SalaryView } from '@/types/game'
import TownMap, { houseColor, houseNums, stateColor } from './TownMap'
import MyTownList from './MyTownList'
import { Bar, FOCUS, GameError, GameSkeleton, GameTabs, More, UTIL_META, UtilIcon, errorText, fmtN, plural, utilItems, whenText } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

export default function MyTownPage() {
  const q = useQuery({ queryKey: gameKeys.me, queryFn: gameApi.me, staleTime: 60_000, placeholderData: keepPreviousData })
  return (
    <div className="game-root mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-2">
        <GameTabs />
        <h1 className="page-title">Мой город</h1>
      </header>
      {q.isPending
        ? <GameSkeleton label="Загружаем ваш город" />
        : q.isError || !q.data
          ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
          : <MyBody data={q.data} />}
    </div>
  )
}

function MyBody({ data }: { data: MyGameView }) {
  const me = data.me
  // Нажали на дом на карте или в списке — маленькое окно прямо над ним (владелец 04.12.2026).
  const hp = useGamePopover<string>()
  const sel = hp.pop?.data ?? null
  const [openId, setOpenId] = useState<string | null>(null)
  const [format, setFormat] = useStageFormat('me', ['city', 'list'], 'city')
  // Окна мерцают в домах, где есть открытый квест дня (по названию проекта).
  const busy = useMemo(() => {
    const names = new Set(data.quests.filter(q => !q.done && q.projectName).map(q => q.projectName as string))
    return new Set(data.houses.filter(h => names.has(h.name)).map(h => h.id))
  }, [data.quests, data.houses])
  // useCallback — карта в memo не перерисовывается от выбора в списке.
  const pick = useCallback((id: string, el: HTMLElement) => hp.toggle(el, id), [hp.toggle])
  const picked = sel ? data.houses.find(h => h.id === sel) ?? null : null
  const pickedIdx = picked ? data.houses.indexOf(picked) : -1

  return (
    <>
      <Hud me={me} builders={data.builders} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_392px]">
        <div className="flex min-w-0 flex-col gap-3">
          <GameStage title="Мой город" formats={['city', 'list']} format={format} onFormat={setFormat}>
            {format === 'list'
              ? <MyTownList houses={data.houses} onHouse={pick} />
              : <TownMap me={me} houses={data.houses} selected={sel} onSelect={pick} decorations={data.decorations}
                  citadelPct={data.citadelPct} bricksWeek={data.bricksWeek} busyHouses={busy} />}
          </GameStage>
          <GamePopover anchor={hp.pop?.el ?? null} onClose={hp.close} className="game-root"
            label={picked ? `${picked.kind === 'sales' ? 'Сделка' : 'Проект'} «${picked.name}»` : 'Проект'}>
            {picked && <HousePop house={picked} color={houseColor(pickedIdx)} />}
          </GamePopover>
          <ProjectsCard houses={data.houses} selected={openId} onSelect={setOpenId} norms={data.norms} />
        </div>
        <aside aria-label="Квесты и энергия" className="flex flex-col gap-3">
          <QuestsCard data={data} />
          {me.energy && <EnergyCard energy={me.energy} />}
        </aside>
      </div>
      <More note={me.salary ? 'зарплата, серия, коммуналка, награды, Цитадель' : 'серия, коммуналка, награды, Цитадель'}
        bodyClassName="grid content-start items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {me.salary && <SalaryCard salary={me.salary} crm={me.crm} />}
        <StreakCard me={me} restore={data.restore} />
        <UtilitiesCard me={me} />
        <CitadelHorizonCard pct={data.citadelPct} bricks={data.bricksWeek} />
        {data.praise.length > 0 && <PraiseCard data={data} />}
        <AwardsShelf data={data} />
      </More>
    </>
  )
}

// ---------- Шапка: уровень, опыт, серия, неделя, смена, строители ----------

function Hud({ me, builders }: { me: GamePerson; builders: MyGameView['builders'] }) {
  const lv = me.level
  const d = me.weekXp - me.lastWeekXp
  const c = me.crm
  // Опыт вырос (квест, сундук, обновление данных) — одно «+N опыта» над шкалой и докрутка чисел.
  const xpUp = useRise(me.xp)
  return (
    <section aria-label="Мои показатели" className="card grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 xl:flex xl:flex-wrap xl:items-center">
      <div className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-3 xl:w-[240px]">
        <span className="flex flex-none flex-col items-center gap-1">
          <span aria-hidden="true" className="flex h-[60px] w-[50px] items-end justify-center rounded-xl border border-surface-200 dark:border-surface-700"
            style={{ background: `radial-gradient(ellipse 70% 24% at 50% 92%, ${me.look.shirt}66, transparent 72%)` }}>
            <Npc look={me.look} size={48} bob label={me.name} />
          </span>
          {/* Поправка владельца 04.12.2026: своя энергия — батарейка у портрета. */}
          {me.energy && (
            <EnergyBattery value={me.energy.value} level={me.energy.level} size={12} label={`Ваша энергия ${me.energy.value}%`} />
          )}
        </span>
        <div className="flex min-w-0 flex-col">
          <b className="truncate text-[17px] font-bold text-surface-900 dark:text-surface-50">{me.name}</b>
          <span className="truncate text-sm text-surface-500 dark:text-surface-400">{lv.title}, ур. {lv.level}</span>
          {/* Свой статус по «Сменам» (владелец 04.12.2026: «видно, кто на работе, на перерыве или дома»). */}
          {c && <PresenceDot presence={presenceFromCrm(c.status)} word text={c.statusText} className="mt-0.5" />}
        </div>
      </div>
      <div className="col-span-2 flex flex-col gap-1 sm:col-span-3 xl:w-[220px]">
        <span className="relative flex items-baseline gap-1.5 text-xs text-surface-500 dark:text-surface-400">
          {/* key = уровень: на новом уровне шкала и число начинаются сразу, без «отката» назад */}
          Опыт<b className="ml-auto text-sm tabular-nums text-surface-900 dark:text-surface-50"><CountUp key={lv.level} value={lv.into} /> из {fmtN(lv.need)}</b>
          {xpUp && <PopUp key={xpUp.key} style={{ right: 0, bottom: '100%' }}>+{fmtN(xpUp.delta)} опыта</PopUp>}
        </span>
        <Bar key={lv.level} pct={lv.pct} height={8} label={`Опыт: ${lv.into} из ${lv.need} до уровня ${lv.level + 1}`} />
        <span className="text-xs text-surface-500 dark:text-surface-400">
          {lv.nextTitle && lv.levelsToNextTitle != null
            ? `до звания «${lv.nextTitle}» — ещё ${lv.levelsToNextTitle} ${plural(lv.levelsToNextTitle, 'уровень', 'уровня', 'уровней')}`
            : 'у вас высшее звание'}
        </span>
      </div>
      <Stat icon={<Flame aria-hidden="true" className="h-[18px] w-[18px]" fill={me.streak > 0 ? 'currentColor' : 'none'} />}
        tone={me.streak > 0 ? 'flame' : 'muted'}
        a={me.streak > 0 ? `${me.streak} ${plural(me.streak, 'день', 'дня', 'дней')} подряд` : 'Серия на паузе'}
        b={`лучшая — ${me.bestStreak} ${plural(me.bestStreak, 'день', 'дня', 'дней')}`} />
      <Stat icon={d >= 0 ? <TrendingUp aria-hidden="true" className="h-[18px] w-[18px]" /> : <TrendingDown aria-hidden="true" className="h-[18px] w-[18px]" />}
        tone={d > 0 ? 'ok' : 'muted'}
        a={<>+<CountUp value={me.weekXp} /> опыта за неделю</>}
        b={d > 0 ? `на ${fmtN(d)} больше, чем на прошлой` : d < 0 ? `на ${fmtN(-d)} меньше, чем на прошлой` : 'как на прошлой неделе'} />
      {c && <ShiftStat c={c} />}
      <Stat icon={<Hammer aria-hidden="true" className="h-[18px] w-[18px]" />} tone="muted"
        a={`Строители ${builders.busy}/${builders.total}`}
        b={builders.busy > builders.total ? 'больше двух задач сразу — фокус теряется' : 'задач в работе одновременно'} />
    </section>
  )
}

function Stat({ icon, a, b, tone }: { icon: ReactNode; a: ReactNode; b: ReactNode; tone: 'flame' | 'ok' | 'muted' | 'work' }) {
  const col = tone === 'flame' ? 'var(--g-late)' : tone === 'ok' ? 'var(--g-ok)' : tone === 'work' ? '#7DB3F0' : 'rgb(var(--surf-300))'
  const bg = tone === 'flame' ? 'var(--g-late-soft)' : tone === 'ok' ? 'var(--g-ok-soft)' : 'rgb(var(--surf-700) / .5)'
  return (
    <div className="flex min-w-0 items-center gap-2 xl:w-auto xl:min-w-[160px] xl:border-l xl:border-surface-200 xl:pl-4 dark:xl:border-surface-700">
      <span aria-hidden="true" className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[10px]" style={{ background: bg, color: col }}>{icon}</span>
      <span className="flex min-w-0 flex-col">
        <b className="truncate text-sm font-bold text-surface-900 dark:text-surface-50">{a}</b>
        <span className="truncate text-xs text-surface-500 dark:text-surface-400">{b}</span>
      </span>
    </div>
  )
}

function ShiftStat({ c }: { c: CrmStatus }) {
  const chip = c.mood === 'late' && c.lateMin ? `+${c.lateMin} мин` : c.mood === 'ok' && c.status === 'working' ? 'вовремя' : ''
  const kpi = c.kpiPct == null ? 'KPI: нет оценки' : `KPI ${c.kpiPct}%`
  const late = c.lateMonth ? `опозданий за месяц: ${c.lateMonth}` : 'без опозданий'
  return (
    <Stat icon={<Clock aria-hidden="true" className="h-[18px] w-[18px]" />} tone={c.mood === 'late' ? 'flame' : 'work'}
      a={<span className="inline-flex items-center gap-1.5">
        <span className="truncate">{c.statusText}</span>
        {chip && <span className="inline-flex h-5 flex-none items-center rounded-full px-1.5 text-xs font-bold"
          style={{ background: c.mood === 'late' ? 'var(--g-late-soft)' : 'var(--g-ok-soft)', color: c.mood === 'late' ? 'var(--g-late)' : 'var(--g-ok)' }}>{chip}</span>}
      </span>}
      b={`${kpi} · ${late}${c.lateNotice ? ' · предупредили заранее' : ''}`} />
  )
}

// ---------- Проекты ----------

function ProjectsCard({ houses, selected, onSelect, norms }: {
  houses: House[]; selected: string | null; onSelect: (id: string | null) => void; norms: MyGameView['norms']
}) {
  const sales = houses.some(h => h.kind === 'sales')
  return (
    <section aria-labelledby="g-proj-h" className="card flex flex-col gap-1">
      <div className="flex items-baseline gap-2">
        <h2 id="g-proj-h" className="text-[15px] font-semibold text-surface-900 dark:text-surface-50">{sales ? 'Мои сделки' : 'Мои проекты'}</h2>
        <span className="text-xs text-surface-500 dark:text-surface-400">
          {sales ? 'дом — сделка, этажи — этапы от заявки до оплаты' : 'каждый месяц дом строится заново по плану'}
        </span>
      </div>
      {houses.length === 0 && (
        <p className="py-2 text-sm text-surface-500 dark:text-surface-400">Проектов пока нет — дом появится, когда вас добавят в проект или сделку.</p>
      )}
      <ul className="flex flex-col">
        {houses.map((h, i) => {
          const open = selected === h.id
          const n = houseNums(h)
          return (
            <li key={h.id} id={`g-house-${h.id}`} className="g-cv flex flex-col gap-1.5 border-t border-surface-200 py-2.5 first:border-t-0 dark:border-surface-700"
              style={{ '--g-cis': '84px' } as CSSProperties}>
              <button type="button" onClick={() => onSelect(open ? null : h.id)} aria-expanded={open}
                className={`flex min-h-[44px] w-full flex-col gap-1.5 rounded-lg text-left ${FOCUS}`}>
                <span className="flex w-full items-center gap-2">
                  <i aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-sm" style={{ background: houseColor(i) }} />
                  <b className="min-w-0 truncate text-sm font-semibold text-surface-900 dark:text-surface-50">{h.name}</b>
                  {h.isNew && <Chip bg="rgb(var(--prim-600))" fg="#FFFFFF">первый месяц</Chip>}
                  {!h.isNew && h.kind !== 'sales' && h.level > 0 && <Chip bg="var(--g-gold-soft)" fg="var(--g-gold-text)">ур. {h.level}</Chip>}
                  {h.risk && <Chip bg="var(--g-late-soft)" fg="var(--g-late)">риск</Chip>}
                  <span className="ml-auto flex-none whitespace-nowrap text-[13px] font-bold text-surface-900 dark:text-surface-50">{n.num}{n.rest}</span>
                </span>
                <Bar pct={h.pct} color={houseColor(i)} height={6} label={`${h.name}: ${h.pct}%`} />
                <span className="text-xs">
                  <b className="font-bold" style={{ color: stateColor(h) }}>{h.stateText}</b>
                  {h.paceText && <span className="text-surface-500 dark:text-surface-400"> · {h.paceText}</span>}
                </span>
              </button>
              {open && <HouseDetails house={h} color={houseColor(i)} norms={norms} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const STAGE: Record<House['stage'], string> = { pit: 'котлован', foundation: 'фундамент', walls: 'стены', roof: 'крыша', done: 'готов' }

/** Окно над домом-проектом: «сделано N из M» с полосой и %, состояние и ссылка в CRM. */
function HousePop({ house: h, color }: { house: House; color: string }) {
  const n = houseNums(h)
  return (
    <div className="flex flex-col gap-1.5">
      <b className="truncate text-[15px] font-semibold">{h.name}</b>
      <span className="flex items-baseline gap-1 text-[13px] text-surface-300">
        Сделано <b className="text-surface-50">{n.num}</b>{n.rest}
        <span className="ml-auto font-semibold text-surface-50">{h.pct}%</span>
      </span>
      <Bar pct={h.pct} color={color} height={6} label={`${h.name}: ${h.pct}%`} />
      <span className="text-[13px] font-semibold" style={{ color: stateColor(h) }}>{h.stateText}{h.risk ? ` · риск: ${h.risk}` : ''}</span>
      {h.link && (
        <Link to={h.link} className={`inline-flex min-h-[36px] items-center gap-1.5 self-start text-[13px] font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />Открыть в CRM
        </Link>
      )}
    </div>
  )
}

function HouseDetails({ house: h, color, norms }: { house: House; color: string; norms: MyGameView['norms'] }) {
  return (
    <div className="g-appear flex flex-col gap-2 rounded-xl bg-surface-100 p-3 dark:bg-surface-700/40">
      {h.kind !== 'sales' && (
        <span className="text-xs text-surface-500 dark:text-surface-400">
          Стадия: <b className="text-surface-900 dark:text-surface-50">{STAGE[h.stage]}</b>
          {h.level > 0 ? ` · ${h.level} ${plural(h.level, 'месяц', 'месяца', 'месяцев')} подряд по плану` : ''}
        </span>
      )}
      {h.parts.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {h.parts.map(p => {
            const pct = p.plan ? Math.min(100, Math.round(p.done / p.plan * 100)) : 0
            return (
              <li key={p.name} className="flex flex-col gap-1">
                <span className="flex gap-1 whitespace-nowrap text-xs text-surface-500 dark:text-surface-400">{p.name}<b className="ml-auto text-surface-900 dark:text-surface-50">{p.done} из {p.plan}</b></span>
                <Bar pct={pct} color={color} height={5} label={`${p.name}: ${p.done} из ${p.plan}`} />
              </li>
            )
          })}
        </ul>
      )}
      {h.funnel && h.funnel.length > 0 && (
        <ol aria-label="Этапы сделки" className="flex flex-wrap gap-1">
          {h.funnel.map(f => (
            <li key={f.name} aria-current={f.now ? 'step' : undefined}
              className="inline-flex h-6 items-center rounded-full border px-2 text-xs"
              style={{
                borderColor: f.now ? color : 'rgb(var(--surf-600))', background: f.now ? color : f.done ? 'rgb(var(--surf-700))' : 'transparent',
                color: f.now ? '#0B1220' : f.done ? 'rgb(var(--surf-50))' : 'rgb(var(--surf-300))', fontWeight: f.now ? 700 : 500,
              }}>
              {f.done && !f.now && <Check aria-hidden="true" className="mr-0.5 h-3 w-3" />}{f.name}
            </li>
          ))}
        </ol>
      )}
      {h.risk && <span className="text-xs font-semibold text-[color:var(--g-late)]">Риск: {h.risk}</span>}
      {h.kind === 'sales' && norms && norms.length > 0 && (
        <span className="text-xs text-surface-500 dark:text-surface-400">
          Нормы месяца: {norms.map(n => `${n.label.toLowerCase()} ${n.value}/${n.target}`).join(' · ')}
        </span>
      )}
      {h.link && (
        <Link to={h.link} className={`btn-secondary min-h-[44px] self-start lg:min-h-[36px] ${FOCUS}`}>
          <ExternalLink aria-hidden="true" className="h-4 w-4" />Открыть в CRM
        </Link>
      )}
    </div>
  )
}

function Chip({ bg, fg, children }: { bg: string; fg: string; children: ReactNode }) {
  return <span className="inline-flex h-5 flex-none items-center whitespace-nowrap rounded-full px-2 text-xs font-semibold" style={{ background: bg, color: fg }}>{children}</span>
}

// ---------- Коммуналка ----------

function UtilitiesCard({ me }: { me: GamePerson }) {
  const items = utilItems(me.util)
  const allOn = items.every(i => i.state !== false)
  return (
    <section aria-labelledby="g-util-h" className="card g-cv flex flex-col gap-2" style={{ '--g-cis': '240px' } as CSSProperties}>
      <div className="flex items-center gap-2">
        <h2 id="g-util-h" className="flex-1 text-[15px] font-semibold text-surface-900 dark:text-surface-50">Коммуналка дома</h2>
        <span className="inline-flex h-5 max-w-[60%] items-center truncate rounded-full px-2 text-xs font-semibold"
          style={{ background: allOn ? 'var(--g-ok-soft)' : 'var(--g-gold-soft)', color: allOn ? 'var(--g-ok)' : 'var(--g-gold-text)' }}>
          {me.util.summary}
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map(i => {
          const m = UTIL_META[i.key]
          const off = i.state === false
          return (
            <li key={i.key} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-sm text-surface-800 dark:text-surface-100">
                <UtilIcon k={i.key} size={16} color={i.state ? undefined : 'rgb(var(--surf-400))'} />
                {i.text}
                {i.state === true && <Check aria-label="есть" className="ml-auto h-4 w-4 text-[color:var(--g-ok)]" />}
              </span>
              {off && (
                <span className="pl-[22px] text-xs text-[color:var(--g-gold-text)]">
                  {m.fix}{' '}
                  {m.link && <Link to={m.link.to} className={`font-semibold underline underline-offset-2 ${FOCUS}`}>{m.link.label}</Link>}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ---------- Полка наград ----------

function AwardsShelf({ data }: { data: MyGameView }) {
  const list = data.achievements.filter(a => a.who === 'all')
  const got = list.filter(a => a.unlocked).length
  return (
    <section aria-labelledby="g-shelf-h" className="card g-cv flex flex-col gap-2" style={{ '--g-cis': '280px' } as CSSProperties}>
      <div className="flex items-baseline gap-2">
        <h2 id="g-shelf-h" className="flex-1 text-[15px] font-semibold text-surface-900 dark:text-surface-50">Полка наград</h2>
        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">получено {got} из {list.length}</span>
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-2">
        {list.map(a => (
          <li key={a.id} title={`${a.name} — ${a.rule}`} className="flex min-w-0 items-center gap-2">
            <span className="flex h-[34px] w-[34px] flex-none items-center justify-center">
              <Badge icon={a.icon} tier={a.tier} locked={!a.unlocked} size={32} label={a.unlocked ? `${a.name}: получена` : `${a.name}: пока закрыта`} />
            </span>
            <span className="flex min-w-0 flex-col">
              <b className={`truncate text-xs font-bold ${a.unlocked ? 'text-surface-900 dark:text-surface-50' : 'text-surface-500 dark:text-surface-400'}`}>{a.name}</b>
              <span className="line-clamp-2 text-xs text-surface-500 dark:text-surface-400">{a.unlocked ? 'получена' : a.rule}</span>
            </span>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="text-sm text-surface-500 dark:text-surface-400">Награды появятся, когда основатель их включит.</p>}
    </section>
  )
}

// ---------- Квесты дня и сундук ----------

function QuestsCard({ data }: { data: MyGameView }) {
  const qc = useQueryClient()
  const quests = data.quests
  const done = quests.filter(q => q.done).length
  const chest = useMutation({
    mutationFn: () => gameApi.openChest(),
    onSuccess: d => {
      qc.setQueryData(gameKeys.me, d)
      toast.success('Сундук открыт: +20 опыта и украшение для города')
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось открыть сундук. Обновите страницу и попробуйте ещё раз.')),
  })
  const restoreId = data.restore?.taskId ?? null
  return (
    <section aria-labelledby="g-q-h" className="card flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <h2 id="g-q-h" className="text-base font-bold text-surface-900 dark:text-surface-50">Квесты дня</h2>
        <span className="ml-auto text-xs font-semibold text-surface-500 dark:text-surface-400">сделано {done} из {quests.length}</span>
      </div>
      {quests.length === 0 && (
        <p className="text-sm text-surface-500 dark:text-surface-400">На сегодня квестов нет: ни просрочек, ни дедлайнов. Хороший день, чтобы взять новую задачу.</p>
      )}
      <ul className="flex flex-col gap-2">
        {quests.map(q => <QuestRow key={q.taskId} q={q} restore={q.taskId === restoreId} />)}
      </ul>
      {quests.length > 0 && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border-[1.5px] p-2.5"
          style={{ borderColor: data.chestOpened || data.chestAvailable ? 'var(--g-gold)' : 'var(--g-gold-line)', background: data.chestOpened ? 'var(--g-gold-soft)' : undefined }}>
          <ChestArt open={data.chestOpened} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b className="text-[13px] font-bold text-surface-900 dark:text-surface-50">
              {data.chestOpened ? 'Сундук открыт!' : data.chestAvailable ? 'Все квесты сделаны — сундук ваш' : `Все три — +${data.questBonus} и украшение`}
            </b>
            <span className="text-xs text-surface-500 dark:text-surface-400">
              {data.chestOpened ? '+20 опыта и украшение в вашем городе' : `сделано ${done} из ${quests.length}`}
            </span>
            <span aria-hidden="true" className="mt-1 flex gap-1">
              {quests.map(q => <i key={q.taskId} className="h-1.5 flex-1 rounded-full" style={{ background: q.done ? 'var(--g-gold)' : 'var(--g-track)' }} />)}
            </span>
          </span>
          {data.chestAvailable && !data.chestOpened && (
            <button type="button" onClick={() => chest.mutate()} disabled={chest.isPending}
              className={`inline-flex min-h-[44px] flex-none items-center rounded-xl px-3 text-sm font-semibold ${FOCUS}`}
              style={{ background: 'var(--g-gold)', color: 'var(--g-gold-ink)' }}>
              {chest.isPending ? 'Открываем…' : 'Открыть сундук'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function deadlineText(q: QuestTask): string {
  if (!q.deadline) return q.late ? 'просрочено' : 'без срока'
  const d = new Date(q.deadline)
  if (Number.isNaN(d.getTime())) return q.late ? 'просрочено' : ''
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return q.late ? `просрочено · ${whenText(q.deadline)}` : `до ${hm}`
}

function QuestRow({ q, restore }: { q: QuestTask; restore: boolean }) {
  const tag = restore ? { text: 'вернёт серию', icon: <Flame aria-hidden="true" className="h-3 w-3" fill="currentColor" />, fg: 'var(--g-late)', bg: 'var(--g-late-soft)' }
    : q.fromFounder ? { text: 'указ основателя', icon: <Scroll aria-hidden="true" className="h-3 w-3" />, fg: 'var(--g-gold-text)', bg: 'var(--g-gold-soft)' }
    : q.projectName ? { text: q.projectName, icon: null, fg: 'var(--g-accent-text)', bg: 'rgba(125,179,240,.10)' } : null
  return (
    <li className="relative flex min-h-[62px] items-center gap-2.5 overflow-hidden rounded-2xl border py-2 pl-3.5 pr-2.5"
      style={{ borderColor: q.done ? 'rgb(var(--surf-700))' : q.late ? 'var(--g-late)' : 'rgb(var(--surf-700))', opacity: q.done ? 0.8 : 1 }}>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: q.done ? 'var(--g-ok)' : q.late ? 'var(--g-late)' : q.fromFounder ? 'var(--g-gold)' : 'rgb(var(--prim-500))' }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <b className={`line-clamp-2 text-sm font-semibold ${q.done ? 'text-surface-500 line-through dark:text-surface-400' : 'text-surface-900 dark:text-surface-50'}`}>{q.title}</b>
        {!q.done && (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex h-5 items-center rounded-full px-2 text-xs font-bold" style={{ background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>+{q.xp} опыта</span>
            <span className="inline-flex h-5 items-center rounded-full px-2 text-xs font-bold"
              style={q.late ? { background: 'var(--g-late)', color: 'var(--g-late-ink)' } : { background: 'rgb(var(--surf-700) / .6)', color: 'rgb(var(--surf-100))' }}>
              {deadlineText(q)}
            </span>
            {tag && (
              <span className="inline-flex h-5 max-w-[170px] items-center gap-1 truncate rounded-full px-2 text-xs font-semibold" style={{ background: tag.bg, color: tag.fg }}>
                {tag.icon}<span className="truncate">{tag.text}</span>
              </span>
            )}
          </span>
        )}
      </div>
      {q.done ? (
        <span className="inline-flex flex-none items-center gap-1 text-[13px] font-bold text-[color:var(--g-ok)]">
          <Check aria-hidden="true" className="h-4 w-4" />Сделано · +{q.xp}
        </span>
      ) : (
        <Link to={`/tasks/${q.taskId}`} aria-label={`Сделано: открыть задачу «${q.title}» в CRM и закрыть её там`}
          className={`btn-primary min-h-[44px] flex-none px-3.5 ${FOCUS}`}>
          Сделано
        </Link>
      )}
    </li>
  )
}

function ChestArt({ open }: { open: boolean }) {
  return open ? (
    <svg aria-hidden="true" width="44" height="38" viewBox="0 0 48 40" className="flex-none" style={{ overflow: 'visible' }}>
      <circle className="bld-glow" cx="24" cy="15" r="17" fill="#FBBF24" opacity={0.3} />
      <ellipse cx="24" cy="37" rx="18" ry="3" fill="#000000" opacity={0.25} />
      <rect x="6" y="17" width="36" height="18" rx="3" fill="#92591B" />
      <path d="M6 17 L10 5 Q24 1 38 5 L42 17 Z" fill="#B8792A" />
      <circle cx="24" cy="14" r="5" fill="#FDE68A" />
      <rect x="21" y="22" width="6" height="7" rx="1.5" fill="#FBBF24" />
    </svg>
  ) : (
    <svg aria-hidden="true" width="44" height="38" viewBox="0 0 48 40" className="flex-none">
      <ellipse cx="24" cy="37" rx="18" ry="3" fill="#000000" opacity={0.25} />
      <rect x="6" y="17" width="36" height="18" rx="3" fill="#92591B" />
      <path d="M6 18 Q6 7 24 7 Q42 7 42 18 Z" fill="#B8792A" />
      <rect x="6" y="16" width="36" height="3" fill="#FBBF24" />
      <rect x="21" y="19" width="6" height="8" rx="1.5" fill="#FBBF24" />
    </svg>
  )
}

// ---------- Серия ----------

function StreakCard({ me, restore }: { me: GamePerson; restore: MyGameView['restore'] }) {
  const lit = me.streak > 0
  return (
    <section aria-labelledby="g-streak-h" className="card flex items-start gap-2.5">
      <span aria-hidden="true" className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px]"
        style={{ background: lit ? 'var(--g-late-soft)' : 'rgb(var(--surf-700) / .5)', color: lit ? 'var(--g-late)' : 'rgb(var(--surf-400))' }}>
        <Flame className="h-5 w-5" fill={lit ? 'currentColor' : 'none'} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 id="g-streak-h" className="text-sm font-bold text-surface-900 dark:text-surface-50">
          {restore ? 'Серия на паузе'
            : lit ? `Серия ${me.streak} ${plural(me.streak, 'день', 'дня', 'дней')} без просрочек`
            : 'Серия начнётся с первой задачи в срок'}
        </h2>
        <p className="text-xs text-surface-700 dark:text-surface-200">
          {restore ? `Так бывает. ${restore.text}` : `Лучшая — ${me.bestStreak} ${plural(me.bestStreak, 'день', 'дня', 'дней')}. Серия — рабочие дни подряд без пропущенного дедлайна.`}
        </p>
        {restore && (
          <Link to={`/tasks/${restore.taskId}`} className={`btn-secondary mt-1 min-h-[44px] self-start lg:min-h-[36px] ${FOCUS}`}>
            Вернуть серию: «{restore.title}»
          </Link>
        )}
      </div>
    </section>
  )
}

// ---------- Энергия (поправка владельца 04.12.2026) ----------

/** Мягкая подсказка к причине: что можно сделать, без упрёка. */
export function energyTip(reason: string): string {
  const r = reason.toLowerCase()
  if (r.includes('задач')) return 'попросите руководителя сдвинуть сроки или забрать часть'
  if (/\d+\s*ч(?![а-яё])/.test(r) || r.includes('переработ')) return 'отдохните — переработки забирают силы, а опыт за них не даётся'
  if (r.includes('просроч')) return 'начните с самой старой — станет легче'
  if (r.includes('опозд')) return 'если что-то мешает приходить вовремя, скажите руководителю'
  if (r.includes('бизнес') || r.includes('проект')) return 'обсудите с руководителем, что можно отдать'
  return ''
}

const ENERGY_HEAD: Record<EnergyView['level'], string> = {
  high: 'сил хватает — держите темп',
  mid: 'держите неделю ровной',
  low: 'пора разгрузиться',
}

function EnergyCard({ energy: e }: { energy: EnergyView }) {
  return (
    <section aria-labelledby="g-energy-h" className="card flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 id="g-energy-h" className="flex-1 text-[15px] font-bold text-surface-900 dark:text-surface-50">
          Ваша энергия <span className="font-normal text-surface-500 dark:text-surface-400">— {ENERGY_HEAD[e.level]}</span>
        </h2>
        <EnergyBattery value={e.value} level={e.level} size={14} />
      </div>
      {e.reasons.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {e.reasons.map(r => {
            const tip = energyTip(r)
            return (
              <li key={r} className="text-sm text-surface-700 dark:text-surface-200">
                {r}{tip ? ` — ${tip}` : ''}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-surface-700 dark:text-surface-200">Нагрузка в норме. Отпуск и ровная неделя заряжают батарейку.</p>
      )}
      <p className="text-xs text-surface-500 dark:text-surface-400">Видите вы и основатель. Энергия — не оценка, а сигнал распределить нагрузку; на зарплату и KPI не влияет.</p>
    </section>
  )
}

// ---------- Своя зарплата ----------

const HIDE_KEY = 'game.salary.hidden'
function readHidden(): boolean {
  try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false }
}

function SalaryCard({ salary: s, crm }: { salary: SalaryView; crm: CrmStatus | null }) {
  const [hidden, setHidden] = useState(readHidden)
  useEffect(() => {
    try { localStorage.setItem(HIDE_KEY, hidden ? '1' : '0') } catch { /* приватный режим — просто не запоминаем */ }
  }, [hidden])
  const v = (n: number) => (hidden ? '•••' : money(n))
  const rows: [string, number][] = [['Оклад', s.salary], ['Бонусы', s.bonus], ['Штрафы', s.fine], ['Аванс', s.advance], ['Выплачено', s.paid]]
  const lateNote = crm
    ? [
        crm.lateMonth ? `опозданий за месяц: ${crm.lateMonth}` : 'без опозданий за месяц',
        crm.forgiven ? `основатель простил: ${crm.forgiven}` : '',
        crm.fined ? `со штрафом: ${crm.fined}` : '',
      ].filter(Boolean).join(', ')
    : ''
  return (
    <section aria-labelledby="g-sal-h" className="card flex flex-col gap-2.5">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id="g-sal-h" className="text-[15px] font-bold text-surface-900 dark:text-surface-50">Моя зарплата за {monthLabel(s.ym, true).replace(/\s\d{4}$/, '')}</h2>
          <span className="inline-flex items-center gap-1 text-xs text-surface-500 dark:text-surface-400">
            <Lock aria-hidden="true" className="h-3 w-3" />видите только вы
          </span>
        </div>
        <button type="button" onClick={() => setHidden(h => !h)} aria-pressed={hidden}
          className={`btn-secondary min-h-[44px] flex-none px-3 ${FOCUS}`}>
          {hidden ? <Eye aria-hidden="true" className="h-4 w-4" /> : <EyeOff aria-hidden="true" className="h-4 w-4" />}
          {hidden ? 'Показать суммы' : 'Скрыть суммы'}
        </button>
      </div>
      <div className="flex flex-col gap-0.5 rounded-xl bg-surface-100 p-2.5 dark:bg-surface-700/40">
        <span className="text-xs text-surface-500 dark:text-surface-400">К выплате</span>
        <b className="text-xl font-bold tabular-nums text-surface-900 dark:text-surface-50" aria-label={hidden ? 'К выплате: скрыто' : undefined}>{v(s.toPay)}</b>
      </div>
      <dl className="grid grid-cols-2 gap-1.5">
        {rows.map(([label, n]) => (
          <div key={label} className="flex items-baseline gap-1.5 rounded-lg bg-surface-100 px-2 py-1 dark:bg-surface-700/40">
            <dt className="text-xs text-surface-500 dark:text-surface-400">{label}</dt>
            <dd className="ml-auto text-[13px] font-semibold tabular-nums text-surface-900 dark:text-surface-50">{v(n)}</dd>
          </div>
        ))}
      </dl>
      {lateNote && <p className="text-xs text-surface-500 dark:text-surface-400">{lateNote.charAt(0).toUpperCase() + lateNote.slice(1)}.</p>}
      <p className="text-xs text-surface-500 dark:text-surface-400">Игра не меняет зарплату: цифры из «Финансов», штрафы решает основатель.</p>
    </section>
  )
}

// ---------- Цитадель на горизонте и звёзды ----------

function CitadelHorizonCard({ pct, bricks }: { pct: number; bricks: number }) {
  return (
    <section aria-labelledby="g-hz-h" className="card flex items-center gap-3" style={{ borderColor: 'var(--g-gold-line)' }}>
      <span aria-hidden="true" className="flex h-12 w-12 flex-none items-center justify-center rounded-xl bg-surface-100 text-[color:var(--g-gold-text)] dark:bg-surface-700/50">
        <Castle className="h-7 w-7" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">Наша общая цель — своя студия</span>
        <h2 id="g-hz-h" className="text-[15px] font-bold text-surface-900 dark:text-surface-50">Цитадель построена на <CountUp value={pct} />%</h2>
        <Bar pct={pct} height={6} label={`Цитадель: ${pct}%`} />
        <span className="text-xs text-surface-500 dark:text-surface-400">
          Ваш вклад за неделю: {bricks} {plural(bricks, 'кирпич', 'кирпича', 'кирпичей')}.{' '}
          <GameLink to="/game/city" className={`font-semibold underline underline-offset-2 ${FOCUS}`}>В главный город</GameLink>
        </span>
      </div>
    </section>
  )
}

function PraiseCard({ data }: { data: MyGameView }) {
  return (
    <section aria-labelledby="g-praise-h" className="card g-cv flex flex-col gap-2" style={{ '--g-cis': '260px' } as CSSProperties}>
      <h2 id="g-praise-h" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-surface-900 dark:text-surface-50">
        <Star aria-hidden="true" className="h-4 w-4 text-[color:var(--g-gold)]" fill="currentColor" />Звёзды от основателя
      </h2>
      <ul className="flex flex-col gap-2">
        {data.praise.slice(0, 5).map(p => (
          <li key={p.id} className="flex flex-col gap-0.5 rounded-xl bg-surface-100 p-2.5 dark:bg-surface-700/40">
            <span className="text-sm text-surface-900 dark:text-surface-50">{p.text}</span>
            <span className="text-xs text-surface-500 dark:text-surface-400">{p.fromName} · {whenText(p.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
