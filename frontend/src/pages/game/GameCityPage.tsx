// «Игра» · Главный город (/game/city) — 04.12.2026, docs/GAME_SPEC.md §1, §7, §8.
// Вид — один в один с одобренных владельцем макетов MainCity (компьютер) и MobileCity (телефон):
// design/city/CityDesignView. Внутри вида: полоса клана (герб, строители, золото / кирпичи /
// кристаллы), «Подробнее» (битва месяца и вклад недели, закрыто), карта со своим usePanZoom
// (Цитадель «Своя студия» в центре, дома всех сотрудников с «коммуналкой»), «Главный ход» с
// условными знаками и лента клана (пустая не показывается). На телефоне — карта с ресурсами-
// процентами и лист: Цитадель, ваш вклад, ваш дом, лента, «Подробнее».
//
// Страница отвечает за данные (GET /game/city, свежие 60 с), права и окна:
// - маленькое окно над объектом карты (GamePopover): дом или человечек — имя, статус по «Сменам»,
//   вклад недели, коммуналка; Цитадель — короткая сводка и «Подробнее»;
// - большое окно Цитадели (CitadelDialog): что нужно, все уровни, «Улучшить» — только основатель,
//   когда всё собрано;
// - счёт фонда (FundSettingsForm) — маленькая кнопка «Счёт фонда» у ресурсов, только основателю;
//   пока счёт не выбран, она золотая (05.12.2026: большая форма наверху занимала пол-экрана).
// Суммы золота сервер присылает только основателю — у остальных там null, вид показывает проценты.
// Полный экран и формат «Город / Список» — обёртка GameStage; «Список» (CityList) встаёт в виде
// на место карты. Pan/zoom — только свой у вида. Разделы игры — подменю «Игры» в боковом меню,
// на телефоне — вкладки сверху.
//
// Скорость (04.12.2026, правила владельца «быстрее и без лагов»): окно Цитадели и форма фонда —
// ленивые (окно подгружается заранее в простое или при наведении); onPick / onOpenCitadel
// стабильные (useCallback) — сцены вида в memo и не перерисовываются от окошек страницы.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Castle, Wallet } from 'lucide-react'
import { Modal } from '@/components/ui'
import Npc from '@/components/game/Npc'
import PresenceDot from '@/components/game/PresenceDot'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat, type StageFormat } from '@/components/game/GameStage'
import { gameApi, gameKeys } from '@/services/game.api'
import type { CitadelView, CityHouse, CityView } from '@/types/game'
import CityDesignView from './design/city/CityDesignView'
import type { PickKind } from './design/city/CityScene'
import CityList from './CityList'
import { Bar, FOCUS, GameError, GameSkeleton, GameTabs, UtilIcon, citadelPct, plural, utilItems } from './gameUi'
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

/** Что открыто в окне над объектом карты (дом, человечек или Цитадель). */
type Picked = { kind: PickKind; id: string }

const FORMATS: StageFormat[] = ['city', 'list']

function CityBody({ city }: { city: CityView }) {
  const [dlg, setDlg] = useState(false)
  // Окно Цитадели монтируется при первом открытии (код — отдельный кусок) и дальше живёт.
  const [dlgUsed, setDlgUsed] = useState(false)
  const openDlg = useCallback(() => { setDlgUsed(true); setDlg(true) }, [])
  const closeDlg = useCallback(() => setDlg(false), [])
  const warmDlg = useCallback(() => { loadCitadel().catch(() => undefined) }, [])
  useIdlePreload(loadCitadel)
  // Нажали на объект карты или имя в списке — маленькое окно прямо над ним (владелец 04.12.2026).
  const { pop, close: closePop, toggle } = useGamePopover<Picked>()
  const onPick = useCallback((kind: PickKind, id: string, el: HTMLElement) => toggle(el, { kind, id }), [toggle])
  const onHouse = useCallback((id: string, el: HTMLElement) => toggle(el, { kind: 'house', id }), [toggle])
  // «Подробнее» в окошке Цитадели: окошко закрыть, открыть большое окно.
  const citadelMore = useCallback(() => { closePop(); openDlg() }, [closePop, openDlg])
  const [format, setFormat] = useStageFormat('city', FORMATS, 'city')
  const isCeo = city.viewer === 'ceo'
  const c = city.citadel
  const byId = useMemo(() => new Map(city.houses.map(h => [h.userId, h])), [city.houses])
  const sel = pop?.data ?? null
  const house = sel && sel.kind !== 'citadel' ? byId.get(sel.id) ?? null : null
  const list = useMemo(
    () => (format === 'list' ? <CityList city={city} onHouse={onHouse} /> : null),
    [format, city, onHouse],
  )
  const [fundOpen, setFundOpen] = useState(false)
  const closeFund = useCallback(() => setFundOpen(false), [])
  const fundBtn = useMemo(() => (isCeo ? (
    <button type="button" onClick={() => setFundOpen(true)} onPointerEnter={() => { loadFundForm().catch(() => undefined) }}
      title={c.configured
        ? 'Золото Цитадели — баланс этого счёта в «Финансах»'
        : 'Золото Цитадели — баланс счёта «Фонд «Студия»» в «Финансах». Пока счёт не выбран, золото у всех 0%.'}
      className={`inline-flex min-h-[44px] flex-none items-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold lg:min-h-[36px] ${FOCUS}`}
      style={c.configured
        ? { border: '1px solid var(--gc-line)', background: 'transparent', color: 'var(--gc-muted)' }
        : { border: '1px solid var(--gc-gold-line)', background: 'var(--gc-gold-bg)', color: 'var(--gc-gold-text)' }}>
      <Wallet aria-hidden="true" size={16} />Счёт фонда
    </button>
  ) : null), [isCeo, c.configured])
  const popLabel = sel?.kind === 'citadel'
    ? `Цитадель «${c.title || 'Своя студия'}»`
    : house ? (house.isMe ? 'Ваш дом' : `Дом: ${house.name}`) : 'Дом'

  return (
    <>
      <div className="min-w-0" onPointerEnter={warmDlg}>
        <GameStage title="Главный город" formats={FORMATS} format={format} onFormat={setFormat}>
          <CityDesignView data={city} isFounder={isCeo} onPick={onPick} onOpenCitadel={openDlg} listView={list} hudExtra={fundBtn} />
        </GameStage>
      </div>

      <GamePopover anchor={pop?.el ?? null} onClose={closePop} className="game-root" label={popLabel}>
        {sel?.kind === 'citadel'
          ? <CitadelPop citadel={c} onMore={citadelMore} onWarm={warmDlg} />
          : house && <HousePop house={house} isCeo={isCeo} />}
      </GamePopover>

      {isCeo && (
        <Modal open={fundOpen} onClose={closeFund} title="Счёт фонда">
          {fundOpen && (
            <Suspense fallback={<div role="status" aria-label="Загружаем форму фонда" className="skeleton h-[200px]" />}>
              <FundSettingsForm accountName={c.fund?.accountName} need={c.fund?.need} onSaved={closeFund} />
            </Suspense>
          )}
        </Modal>
      )}

      {dlgUsed && (
        <Suspense fallback={null}>
          <CitadelDialog citadel={c} viewer={city.viewer} open={dlg} onClose={closeDlg} />
        </Suspense>
      )}
    </>
  )
}

/** Окно над Цитаделью: уровень, готовность к следующему (только проценты), когда — и «Подробнее». */
function CitadelPop({ citadel: c, onMore, onWarm }: { citadel: CitadelView; onMore: () => void; onWarm: () => void }) {
  const next = c.nextLevel
  const pct = citadelPct(c)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--g-gold-text)]">
        <Castle aria-hidden="true" className="h-4 w-4" />
        {next ? `Цитадель ур. ${c.level} → ${next}` : `Цитадель ур. ${c.level}`}
      </span>
      <b className="text-[15px] font-semibold">{next ? `«${c.name}» → «${c.nextName ?? ''}»` : `«${c.name}» — построена`}</b>
      {next != null && (
        <div className="flex items-center gap-2">
          <Bar pct={pct} height={6} label={`Готовность к ур. ${next}`} className="flex-1" />
          <b className="text-[13px] tabular-nums text-surface-50">{pct}%</b>
        </div>
      )}
      <span className="text-[13px] text-surface-300">
        {!next ? 'Открыта' : c.ready ? 'Всё собрано' : c.etaText}
      </span>
      <button type="button" onClick={onMore} onPointerEnter={onWarm} onFocus={onWarm}
        className={`inline-flex min-h-[44px] items-center self-start rounded text-[13px] font-semibold text-primary-300 underline underline-offset-2 lg:min-h-[32px] ${FOCUS}`}>
        Подробнее
      </button>
    </div>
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
        <b className="text-surface-50">{h.bricksWeek}</b> {plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')} за неделю
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" style={{ color: off.length ? 'var(--g-late)' : 'var(--g-ok)' }}>
        {off.length ? off.map(i => <span key={i.key} className="inline-flex items-center gap-1"><UtilIcon k={i.key} size={13} color="var(--g-late)" />{i.name.toLowerCase()}: нет</span>) : 'Всё подключено'}
      </span>
      {isCeo && !h.isMe && (
        <Link to="/game/team" className={`self-start text-[13px] font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>Подробнее</Link>
      )}
    </div>
  )
}
