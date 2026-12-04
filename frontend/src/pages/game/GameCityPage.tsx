// «Игра» · Главный город (/game/city) — 04.12.2026, docs/GAME_SPEC.md §1, §7, §8.
// Проще (владелец 04.12.2026: «слишком не усложняй»): на виду — Цитадель, дома людей и
// ресурсы; лента клана, вклад недели и битва месяца — в одном блоке «Подробнее» (закрыт).
// Пустая лента не показывается вовсе. Разделы игры — подменю «Игры» в боковом меню,
// на телефоне — вкладки сверху. Карту можно двигать и приближать (usePanZoom).
// Вид — по макетам MainCity (компьютер) и MobileCity (телефон): сверху клан,
// строители и ресурсы; карта с Цитаделью «Своя студия» в центре и домами всех
// сотрудников с «коммуналкой»; справа (на телефоне — ниже) Цитадель, ваш дом,
// лента клана, вклад недели и битва месяца. Все числа — из CRM через
// GET /game/city. Суммы золота сервер присылает только основателю — у
// остальных там null, и мы показываем проценты. Улучшить Цитадель может
// только основатель, когда всё собрано.
//
// Скорость и плавность (04.12.2026, правила владельца «быстрее и без лагов»):
// данные свежие 60 с, при наведении на «Мой город» / «Правила» их данные и код
// грузятся заранее (GameLink), переход — View Transitions; окно Цитадели и форма
// фонда — ленивые (окно подгружается заранее в простое или при наведении);
// карта в memo и не перерисовывается от панели справа; числа докручиваются;
// лента и панели ниже экрана — content-visibility.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Castle } from 'lucide-react'
import ResourceBar from '@/components/game/ResourceBar'
import Npc from '@/components/game/Npc'
import PresenceDot from '@/components/game/PresenceDot'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat } from '@/components/game/GameStage'
import useNarrow from '@/hooks/useNarrow'
import { CountUp } from '@/lib/game/gameMotion'
import { gameApi, gameKeys } from '@/services/game.api'
import { money } from '@/pages/finance/finlib'
import type { CityHouse, CityView, FeedItem } from '@/types/game'
import CityMap from './CityMap'
import CityList from './CityList'
import {
  Bar, FOCUS, GameError, GameSkeleton, GameTabs, More, ResourceIcon, Stars, UTIL_KEYS, UTIL_META, UtilIcon,
  citadelPct, fmtN, plural, utilItems, whenText,
} from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

// Тяжёлые части — отдельными кусками кода: окно Цитадели и форма фонда.
const loadCitadel = () => import('./CitadelDialog')
const CitadelDialog = lazy(loadCitadel)
const loadFundForm = () => import('./FundSettingsForm')
const FundSettingsForm = lazy(loadFundForm)

/** Подгрузить окно Цитадели, когда браузер свободен (или через 2,5 с без requestIdleCallback). */
function useIdlePreload(load: () => Promise<unknown>) {
  useEffect(() => {
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    const run = () => { load().catch(() => undefined) }
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(run, { timeout: 4000 })
      return () => w.cancelIdleCallback?.(id)
    }
    const t = setTimeout(run, 2500)
    return () => clearTimeout(t)
  }, [load])
}

export default function GameCityPage() {
  const q = useQuery({ queryKey: gameKeys.city, queryFn: gameApi.city, staleTime: 60_000, placeholderData: keepPreviousData })
  return (
    <div className="game-root mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-2">
        <GameTabs />
        <h1 className="page-title">Главный город</h1>
      </header>
      {q.isPending
        ? <GameSkeleton label="Загружаем главный город" />
        : q.isError || !q.data
          ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
          : <CityBody city={q.data} />}
    </div>
  )
}

function CityBody({ city }: { city: CityView }) {
  const narrow = useNarrow(992)
  const [dlg, setDlg] = useState(false)
  // Окно Цитадели монтируется при первом открытии (код — отдельный кусок) и дальше живёт.
  const [dlgUsed, setDlgUsed] = useState(false)
  const openDlg = useCallback(() => { setDlgUsed(true); setDlg(true) }, [])
  const closeDlg = useCallback(() => setDlg(false), [])
  const warmDlg = useCallback(() => { loadCitadel().catch(() => undefined) }, [])
  useIdlePreload(loadCitadel)
  // Нажали на дом (карта или список) — маленькое окно прямо над ним (владелец 04.12.2026).
  const hp = useGamePopover<string>()
  const sel = hp.pop?.data ?? null
  const onHouse = useCallback((id: string, el: HTMLElement) => hp.toggle(el, id), [hp.toggle])
  const [format, setFormat] = useStageFormat('city', ['city', 'list'], 'city')
  const [hlOn, setHlOn] = useState(false)
  const isCeo = city.viewer === 'ceo'
  const c = city.citadel
  const me = city.houses.find(h => h.isMe) ?? null
  const byId = useMemo(() => new Map(city.houses.map(h => [h.userId, h])), [city.houses])
  const noLight = useMemo(() => city.houses.filter(h => h.util.ai === false), [city.houses])
  const highlight = useMemo(() => (isCeo && hlOn ? new Set(noLight.map(h => h.userId)) : undefined), [isCeo, hlOn, noLight])
  const selected = sel ? byId.get(sel) ?? null : null
  // Стабильные пропсы — ResourceBar и карта в memo не перерисовываются зря.
  const builders = useMemo(
    () => ({ total: city.builders.total, busy: city.builders.busy, text: city.builders.text }),
    [city.builders.total, city.builders.busy, city.builders.text],
  )

  return (
    <>
      <section aria-label="Клан и ресурсы" onPointerEnter={warmDlg} className="card flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <svg aria-hidden="true" width="38" height="42" viewBox="0 0 42 46" className="flex-none">
            <path d="M21 2 L38 8 V23 C38 34 30 40.5 21 44 C12 40.5 4 34 4 23 V8 Z" fill="#1E3550" stroke="#FBBF24" strokeWidth="2" />
            <path d="M11.5 15 L15.5 30 L21 19 L26.5 30 L30.5 15" fill="none" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-[17px] font-bold leading-snug text-surface-900 dark:text-surface-50">{city.clanName}</p>
            <span className="text-xs text-surface-500 dark:text-surface-400">
              Клан · {city.members} {plural(city.members, 'человек', 'человека', 'человек')}
            </span>
          </div>
        </div>
        <ResourceBar
          className="lg:flex-1"
          resources={city.resources}
          builders={builders}
          nextLevel={c.nextLevel}
          onOpen={openDlg}
          compact={narrow}
        />
      </section>

      {isCeo && !c.configured && (
        <section aria-labelledby="g-fund-h" className="card flex flex-col gap-3" style={{ borderColor: 'var(--g-gold-line)' }}>
          <div className="flex flex-col gap-1">
            <h2 id="g-fund-h" className="text-base font-semibold text-surface-900 dark:text-surface-50">Выберите счёт фонда</h2>
            <p className="text-sm text-surface-500 dark:text-surface-400">
              Золото Цитадели — это баланс счёта «Фонд «Студия»» в «Финансах». Пока счёт не выбран, золото у всех 0%.
            </p>
          </div>
          <Suspense fallback={<div role="status" aria-label="Загружаем форму фонда" className="skeleton h-[200px]" />}>
            <FundSettingsForm />
          </Suspense>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_352px]" onPointerEnter={warmDlg}>
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm text-surface-500 dark:text-surface-400">
            {isCeo
              ? 'Общий город клана — его видят все. Нажмите на дом, чтобы увидеть коммуналку, или на Цитадель — что нужно для следующего уровня.'
              : 'Общий город клана. Ваши задачи в срок — кирпичи в стены Цитадели. Нажмите на дом или на Цитадель.'}
          </p>
          <GameStage title="Главный город" formats={['city', 'list']} format={format} onFormat={setFormat}>
            {format === 'list'
              ? <CityList city={city} onHouse={onHouse} />
              : <CityMap city={city} selected={sel} onSelect={onHouse} onOpenCitadel={openDlg} highlight={highlight} />}
          </GameStage>
          <GamePopover anchor={hp.pop?.el ?? null} onClose={hp.close} className="game-root"
            label={selected ? (selected.isMe ? 'Ваш дом' : `Дом: ${selected.name}`) : 'Дом'}>
            {selected && <HousePop house={selected} isCeo={isCeo} />}
          </GamePopover>
          <div className="flex flex-col gap-2 rounded-xl border border-surface-200 p-3 dark:border-surface-700 sm:flex-row sm:items-center sm:gap-4">
            <ul aria-label="Что видно у домов" className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              {UTIL_KEYS.map(k => (
                <li key={k} className="flex items-center gap-1.5 text-xs text-surface-500 dark:text-surface-400">
                  <UtilIcon k={k} size={14} />
                  {k === 'shift' ? 'дым — смена открыта' : `${UTIL_META[k].name.toLowerCase()} — ${UTIL_META[k].what}`}
                </li>
              ))}
            </ul>
            {isCeo && noLight.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-surface-700 dark:text-surface-200">
                  Без света: {noLight.length} {plural(noLight.length, 'дом', 'дома', 'домов')}
                </span>
                <button type="button" onClick={() => setHlOn(v => !v)} aria-pressed={hlOn} className={`btn-secondary min-h-[44px] lg:min-h-[36px] ${FOCUS}`}>
                  {hlOn ? 'Скрыть' : 'Показать дома'}
                </button>
              </div>
            )}
          </div>
          {isCeo && hlOn && noLight.length > 0 && (
            <p className="text-sm text-surface-700 dark:text-surface-200">
              Без света (ИИ-помощник): {noLight.map(h => h.name).join(', ')}.
            </p>
          )}
        </div>

        <aside aria-label="Цитадель и ваш дом" className="grid content-start gap-3 md:grid-cols-2 xl:flex xl:flex-col">
          <CitadelCard city={city} onOpen={openDlg} onWarm={warmDlg} />
          {me && <MyHouseCard house={me} />}
        </aside>
      </div>

      <More note={city.feed.length ? 'лента клана, вклад недели, битва месяца' : 'вклад недели, битва месяца'}
        bodyClassName="grid content-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {city.feed.length > 0 && <FeedPanel city={city} byId={byId} />}
        <DonationsPanel city={city} byId={byId} />
        <WarPanel city={city} />
      </More>

      {dlgUsed && (
        <Suspense fallback={null}>
          <CitadelDialog citadel={c} viewer={city.viewer} open={dlg} onClose={closeDlg} />
        </Suspense>
      )}
    </>
  )
}

/** Карточка Цитадели: уровень, готовность, узкое место — и вход в окно. */
function CitadelCard({ city, onOpen, onWarm }: { city: CityView; onOpen: () => void; onWarm: () => void }) {
  const c = city.citadel
  const pct = citadelPct(c)
  const next = c.nextLevel
  return (
    <section aria-labelledby="g-cit-card" className="card flex flex-col gap-2.5" style={{ borderColor: 'var(--g-gold-line)' }}>
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--g-gold-text)]">
        <Castle aria-hidden="true" className="h-4 w-4" />
        {next ? `Цитадель ур. ${c.level} → ${next}` : `Цитадель ур. ${c.level}`}
      </span>
      <h2 id="g-cit-card" className="text-base font-bold text-surface-900 dark:text-surface-50">
        {next ? `«${c.name}» → «${c.nextName}»` : `«${c.name}» — построена`}
      </h2>
      <div className="flex items-center gap-2">
        <Bar pct={pct} height={8} label={next ? `Готовность к ур. ${next}` : 'Цитадель построена'} className="flex-1" />
        <b className="text-sm tabular-nums text-surface-900 dark:text-surface-50"><CountUp value={pct} />%</b>
      </div>
      {next && (
        <ul aria-label={`Что нужно для ур. ${next}`} className="flex flex-col gap-1.5">
          {c.req.map(r => (
            <li key={r.key} className="flex items-center gap-2 text-sm">
              <ResourceIcon kind={r.key} size={18} />
              <span className="flex-none font-medium text-surface-800 dark:text-surface-100">{r.name}</span>
              <span className="min-w-0 truncate text-xs text-surface-500 dark:text-surface-400">
                {r.have != null && r.need != null
                  ? (r.key === 'gold' ? `${money(r.have)} из ${money(r.need)}` : `${fmtN(r.have)} из ${fmtN(r.need)}`)
                  : `${r.pct}%`}
              </span>
              <span className="ml-auto flex-none text-xs font-semibold" style={{ color: r.days === 0 ? 'var(--g-ok)' : r.name === c.bottleneck ? 'var(--g-late)' : 'inherit' }}>
                {r.days === 0 ? 'готово' : r.etaText}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={`text-xs ${c.ready && next ? 'font-semibold text-[color:var(--g-gold-text)]' : 'text-surface-500 dark:text-surface-400'}`}>
        {!next ? 'Своя студия открыта.' : c.ready ? 'Всё собрано — можно улучшать!' : c.bottleneck ? `Узкое место: ${c.bottleneck.toLowerCase()}.` : c.etaText}
      </p>
      {!c.configured && city.viewer !== 'ceo' && (
        <p className="text-xs text-surface-500 dark:text-surface-400">Фонд Цитадели ещё не выбран основателем — золото пока 0%.</p>
      )}
      <button type="button" onClick={onOpen} onPointerEnter={onWarm} onFocus={onWarm} className={`btn-secondary min-h-[44px] ${FOCUS}`}>
        {next ? 'Что нужно и все уровни' : 'Все уровни Цитадели'}
      </button>
    </section>
  )
}

/** «Ваш дом»: четыре услуги и как включить недостающую. */
function MyHouseCard({ house }: { house: CityHouse }) {
  const items = utilItems(house.util)
  const fix = items.find(i => i.state === false) ?? null
  const meta = fix ? UTIL_META[fix.key] : null
  return (
    <section aria-labelledby="g-myhouse-h" className="card flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <h2 id="g-myhouse-h" className="text-[15px] font-semibold text-surface-900 dark:text-surface-50">Ваш дом</h2>
        <span className="min-w-0 truncate text-xs text-surface-500 dark:text-surface-400">{house.util.summary}</span>
      </div>
      <ul aria-label="Коммуналка вашего дома" className="grid grid-cols-4 gap-1.5">
        {items.map(i => (
          <li key={i.key} className="flex min-w-0 flex-col items-center gap-0.5 rounded-xl border px-1 py-2 text-center"
            style={{ borderColor: i.state === false ? 'var(--g-gold-line)' : 'rgb(var(--surf-700))' }}>
            <UtilIcon k={i.key} size={20} color={i.state ? undefined : 'rgb(var(--surf-400))'} />
            <b className="text-[13px] font-semibold text-surface-900 dark:text-surface-50">{i.name}</b>
            <span className="text-xs" style={{ color: i.state === false ? 'var(--g-gold-text)' : 'rgb(var(--surf-400))' }}>
              {i.state == null ? 'не сегодня' : i.state ? 'есть' : 'нет'}
            </span>
          </li>
        ))}
      </ul>
      {fix && meta && (
        <p className="text-sm text-surface-700 dark:text-surface-200">
          {meta.fix}{' '}
          {meta.link && <Link to={meta.link.to} className={`font-semibold underline underline-offset-2 ${FOCUS}`}>{meta.link.label}</Link>}
        </p>
      )}
      <p className="text-sm text-surface-700 dark:text-surface-200">
        Ваш вклад за неделю: <b style={{ color: 'var(--g-brick)' }}><CountUp value={house.bricksWeek} /> {plural(house.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}</b>
      </p>
      <p className="text-xs text-surface-500 dark:text-surface-400">Кирпич — задача, закрытая в срок. С опозданием — 0, без штрафа.</p>
    </section>
  )
}

/** Окно дома над ним: имя, статус по «Сменам», вклад недели и коммуналка; основателю — «Подробнее». */
function HousePop({ house: h, isCeo }: { house: CityHouse; isCeo: boolean }) {
  const off = utilItems(h.util).filter(i => i.state === false)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-surface-700/60">
          <Npc look={h.look} size={30} />
        </span>
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{h.isMe ? 'Ваш дом' : h.name}</b>
        <PresenceDot presence={h.presence} word />
      </div>
      <span className="text-[13px] text-surface-300">
        Вклад недели: <b className="text-surface-50">{h.bricksWeek}</b> {plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" style={{ color: off.length ? 'var(--g-late)' : 'var(--g-ok)' }}>
        {off.length ? off.map(i => <span key={i.key} className="inline-flex items-center gap-1"><UtilIcon k={i.key} size={13} color="var(--g-late)" />{i.name.toLowerCase()}: нет</span>) : 'Коммуналка: всё подключено'}
      </span>
      {isCeo && !h.isMe && (
        <Link to="/game/team" className={`self-start text-[13px] font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>Подробнее</Link>
      )}
    </div>
  )
}

function panelHead(id: string, title: string, note?: string) {
  return (
    <div className="flex items-center gap-2 border-b border-surface-200 bg-surface-100 px-3 py-2 dark:border-surface-700 dark:bg-surface-700/40">
      <h2 id={id} className="flex-1 text-xs font-bold text-surface-500 dark:text-surface-300">{title}</h2>
      {note && <span className="whitespace-nowrap text-xs text-surface-500 dark:text-surface-400">{note}</span>}
    </div>
  )
}

const BRICK_C = 'var(--g-brick)', CRYSTAL_C = 'var(--g-crystal)', GOLD_C = 'var(--g-gold-text)'

/** Что показать в строке ленты рядом с именем. Сумму золота — только основателю. */
function feedAmount(f: FeedItem, isCeo: boolean): { text: string; color: string; zero?: boolean } | null {
  if (f.kind === 'late' || ((f.kind === 'brick' || f.kind === 'crystal') && !f.amount)) return { text: '0', color: '', zero: true }
  if (f.kind === 'brick') return { text: `+${fmtN(f.amount)} ${plural(f.amount, 'кирпич', 'кирпича', 'кирпичей')}`, color: BRICK_C }
  if (f.kind === 'crystal') return { text: `+${fmtN(f.amount)} ${plural(f.amount, 'кристалл', 'кристалла', 'кристаллов')}`, color: CRYSTAL_C }
  if (f.kind === 'gold') return { text: isCeo && f.amount ? `+${money(f.amount)}` : '+ золото в фонд', color: GOLD_C }
  return null
}

function FeedPanel({ city, byId }: { city: CityView; byId: Map<string, CityHouse> }) {
  const isCeo = city.viewer === 'ceo'
  const items = city.feed.slice(0, 8)
  if (!items.length) return null
  return (
    <section aria-labelledby="g-feed-h" className="g-cv overflow-hidden rounded-xl border border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800"
      style={{ '--g-cis': '460px' } as CSSProperties}>
      {panelHead('g-feed-h', 'Лента клана', 'кто что принёс')}
      <ul className="flex flex-col">
          {items.map((f, i) => {
            const h = f.userId ? byId.get(f.userId) : undefined
            const amt = feedAmount(f, isCeo)
            const res = f.kind === 'brick' ? 'bricks' : f.kind === 'crystal' ? 'crystals' : f.kind === 'gold' ? 'gold' : null
            return (
              <li key={`${f.at}-${i}`} className="flex items-start gap-2 border-t border-surface-200 px-3 py-2 first:border-t-0 dark:border-surface-700">
                <span aria-hidden="true" className="flex h-9 w-[30px] flex-none items-end justify-center overflow-hidden rounded-lg bg-surface-100 dark:bg-surface-700/60">
                  {h ? <Npc look={h.look} size={32} label={h.name} /> : <Castle className="mb-1.5 h-5 w-5 text-[color:var(--g-gold-text)]" />}
                </span>
                <span className="min-w-0 flex-1 text-[13px] leading-[18px] text-surface-800 dark:text-surface-100">
                  <b className="font-semibold">{h?.isMe ? 'Вы' : f.name}</b>{' '}
                  {amt?.zero && <span className="inline-flex h-[18px] items-center rounded px-1.5 text-xs font-bold text-surface-500 dark:bg-surface-700 dark:text-surface-300">0</span>}
                  {amt && !amt.zero && <span className="whitespace-nowrap font-bold" style={{ color: amt.color }}>{amt.text}</span>}
                  {amt ? ' — ' : ''}{f.text}
                  <small className="block text-xs text-surface-500 dark:text-surface-400">{whenText(f.at)}</small>
                </span>
                {res && <ResourceIcon kind={res} size={18} />}
              </li>
            )
          })}
      </ul>
    </section>
  )
}

function DonationsPanel({ city, byId }: { city: CityView; byId: Map<string, CityHouse> }) {
  const max = Math.max(1, ...city.donations.map(d => d.bricks))
  const sum = city.donations.reduce((a, d) => a + d.bricks, 0)
  return (
    <section aria-labelledby="g-don-h" className="g-cv overflow-hidden rounded-xl border border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800"
      style={{ '--g-cis': '220px' } as CSSProperties}>
      {panelHead('g-don-h', 'Вклад недели', `${fmtN(sum)} ${plural(sum, 'кирпич', 'кирпича', 'кирпичей')}`)}
      <div className="flex flex-col gap-2 px-3 py-2.5">
        {city.donations.length === 0
          ? <p className="text-sm text-surface-500 dark:text-surface-400">На этой неделе кирпичей ещё нет.</p>
          : (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {city.donations.map(d => {
                const h = byId.get(d.userId)
                const name = h?.isMe ? 'Вы' : d.name
                return (
                  <li key={d.userId} className="flex min-w-0 items-center gap-1.5">
                    <span aria-hidden="true" className="flex h-8 w-[26px] flex-none items-end justify-center overflow-hidden rounded-lg bg-surface-100 dark:bg-surface-700/60">
                      <Npc look={h?.look ?? null} size={28} label={d.name} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex justify-between gap-1 text-xs">
                        <span className="truncate text-surface-800 dark:text-surface-100">{name}</span>
                        <b className="tabular-nums text-surface-900 dark:text-surface-50">{d.bricks}</b>
                      </span>
                      <Bar pct={Math.round(d.bricks / max * 100)} color="#E57A4E" height={5} label={`${name}: ${d.bricks} ${plural(d.bricks, 'кирпич', 'кирпича', 'кирпичей')}`} />
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        <p className="text-xs text-surface-500 dark:text-surface-400">Кирпич — задача, закрытая в срок. С опозданием — 0, без штрафа.</p>
      </div>
    </section>
  )
}

function WarPanel({ city }: { city: CityView }) {
  return (
    <section aria-labelledby="g-war-h" className="g-cv overflow-hidden rounded-xl border border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800"
      style={{ '--g-cis': '180px' } as CSSProperties}>
      {panelHead('g-war-h', 'Битва месяца', `${city.warTotal} из ${city.warMax} ★`)}
      <div className="flex flex-col gap-2 px-3 py-2.5">
        {city.war.length === 0
          ? <p className="text-sm text-surface-500 dark:text-surface-400">Районы появятся, когда основатель настроит бизнесы.</p>
          : (
            <ul className="flex flex-col gap-2">
              {city.war.map(w => (
                <li key={w.townId} className="flex items-center gap-2 text-[13px]">
                  <i aria-hidden="true" className="inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: w.color }} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold text-surface-900 dark:text-surface-50">{w.name}</span>
                    <small className="text-xs text-surface-500 dark:text-surface-400">план {w.planPct}%{w.nextText ? ` · ${w.nextText}` : ''}</small>
                  </span>
                  <Stars n={w.stars} />
                </li>
              ))}
            </ul>
          )}
        <p className="text-xs text-surface-500 dark:text-surface-400">Звёзды — за план месяца у каждого района, до трёх.</p>
      </div>
    </section>
  )
}
