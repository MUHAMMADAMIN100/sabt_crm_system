// «Игра» · Главный город (/game/city) — 04.12.2026, docs/GAME_SPEC.md §1, §7, §8.
// Вид — один в один с одобренных владельцем макетов MainCity (компьютер) и MobileCity (телефон):
// design/city/CityDesignView. Внутри вида: полоса клана (герб, строители, золото / кирпичи /
// кристаллы), «Подробнее» (битва месяца и вклад недели, закрыто), карта со своим usePanZoom
// (Цитадель «Своя студия» в центре, дома всех сотрудников с «коммуналкой», офис), «Главный ход» с
// условными знаками и лента клана (пустая не показывается). На телефоне — карта с ресурсами-
// процентами и лист: Цитадель, ваш вклад, ваш дом, лента, «Подробнее».
//
// v3 (владелец 05.12.2026):
// - п.7–8: главный город соединяет все города — кто на смене, сидит в офисе и «работает», над ним
//   пузырь «чем занят» (задача в работе); дома — спит (zzz). Свежесть — лёгкий опрос
//   GET /game/city/activity раз в 60 с (старый сервер без него — активность из «Смен»).
//   Клик по человечку или дому — окно: имя, статус, где, что сейчас (задача — себе и основателю),
//   с какого времени (себе и основателю); основателю — «Открыть задачу», «Дать задачу», «Похвалить».
//   Клик по офису — кто на смене и чем занят. В окне человека — сцена «человечек за делом» по роли
//   (RoleScene: монтаж, съёмка, СММ, продажи, разработка, управление; перерыв — кофе, дома — спит).
// - п.15: денег в игре нет — кнопки «Счёт фонда» и формы фонда больше нет (фонд — в CRM «Финансы»).
//
// v3.1 (владелец 05.12.2026): игра — на весь экран в оболочке (GameShell): заголовка страницы нет,
// карта на всё место, под картой ничего. Одна валюта — монеты: «Своя студия» (Цитадель) растёт от
// монет всей команды, без сумм. В окне человека — где он, что делает, сцена роли; без кирпичей и
// «коммуналки». Лист Студии (CitadelDialog) — GameSheet.
// Сотруднику в панели оболочки (GameBar) — свои монеты и сундук дня, как в «Моём городе» (данные
// /game/me, тот же кэш); монеты команды — только в подсказке чипа Студии и в её листе.
//
// Страница отвечает за данные, права и окна: маленькое окно над объектом карты (GamePopover)
// и большое окно Цитадели (CitadelDialog: что нужно, все уровни, «Улучшить» — только основатель,
// когда всё собрано). Полный экран и формат «Город / Список» — обёртка GameStage; «Список»
// (CityList) встаёт в виде на место карты. Pan/zoom — только свой у вида.
//
// Скорость (04.12.2026, правила владельца «быстрее и без лагов»): окно Цитадели — ленивое
// (подгружается заранее в простое или при наведении); onPick / onOpenCitadel стабильные
// (useCallback) — сцены вида в memo и не перерисовываются от окошек страницы.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Castle } from 'lucide-react'
import Npc from '@/components/game/Npc'
import { GameBar, useInGameShell } from '@/components/game/GameHud'
import PresenceDot from '@/components/game/PresenceDot'
import RoleScene, { presenceToSceneState } from '@/components/game/roles/RoleScene'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat, type StageFormat } from '@/components/game/GameStage'
import { gameApi, gameKeys } from '@/services/game.api'
import type { CitadelView, CityHouse, CityView } from '@/types/game'
import CityDesignView from './design/city/CityDesignView'
import type { PickKind } from './design/city/CityScene'
import {
  activityOf, cityActivityKey, doingIcon, doingText, fetchCityActivity, mergeActivity, placeWord, sinceText, spotOf, stateWord,
} from './design/city/cityActivity'
import { houseExtra, houseExtraText, studioOf, teamCoins } from './design/city/cityCoins'
import { CoinGlyph, MyCityBar } from './design/city/CityTopBar'
import CityList from './CityList'
import { PraiseDialog, type PraiseTarget } from './founderKit'
import { Bar, FOCUS, GameError, GameSkeleton, GameTabs, fmtN } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

// Тяжёлая часть — отдельным куском кода: окно Цитадели.
const loadCitadel = () => import('./CitadelDialog')
const CitadelDialog = lazy(loadCitadel)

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
  // «Чем занят сейчас» — лёгкий опрос раз в 60 с; нет на сервере (ошибка) — больше не спрашиваем.
  const act = useQuery({
    queryKey: cityActivityKey, queryFn: fetchCityActivity, enabled: !!q.data, retry: false, staleTime: 30_000,
    refetchOnWindowFocus: false, refetchInterval: (query) => (query.state.status === 'error' ? false : 60_000),
  })
  const city = useMemo(
    () => (q.data ? (act.data && act.dataUpdatedAt >= q.dataUpdatedAt ? mergeActivity(q.data, act.data) : q.data) : null),
    [q.data, q.dataUpdatedAt, act.data, act.dataUpdatedAt],
  )
  const shell = useInGameShell()
  return (
    // В оболочке игры — всё место под её панелью (карта на весь экран); вне её — как раньше, с вкладками.
    <div className={shell ? 'game-root flex min-h-0 w-full flex-1 flex-col' : 'game-root mx-auto flex w-full max-w-7xl flex-col gap-4'}>
      <h1 className="sr-only">Главный город</h1>
      {!shell && <GameTabs />}
      {q.isPending
        ? <GameSkeleton label="Загружаем главный город" />
        : q.isError || !city
          ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
          : <CityBody city={city} />}
    </div>
  )
}

/** Что открыто в окне над объектом карты (дом, человечек, офис или Цитадель). */
type Picked = { kind: PickKind; id: string }

const FORMATS: StageFormat[] = ['city', 'list']

function CityBody({ city }: { city: CityView }) {
  const shell = useInGameShell()
  const [dlg, setDlg] = useState(false)
  // Окно Цитадели монтируется при первом открытии (код — отдельный кусок) и дальше живёт.
  const [dlgUsed, setDlgUsed] = useState(false)
  const openDlg = useCallback(() => { setDlgUsed(true); setDlg(true) }, [])
  const closeDlg = useCallback(() => setDlg(false), [])
  const warmDlg = useCallback(() => { loadCitadel().catch(() => undefined) }, [])
  useIdlePreload(loadCitadel)
  // Нажали на объект карты или имя в списке — маленькое окно прямо над ним (владелец 04.12.2026).
  const { pop, open, close: closePop, toggle } = useGamePopover<Picked>()
  const onPick = useCallback((kind: PickKind, id: string, el: HTMLElement) => toggle(el, { kind, id }), [toggle])
  const onHouse = useCallback((id: string, el: HTMLElement) => toggle(el, { kind: 'house', id }), [toggle])
  // «Подробнее» в окошке Цитадели: окошко закрыть, открыть большое окно.
  const citadelMore = useCallback(() => { closePop(); openDlg() }, [closePop, openDlg])
  const [format, setFormat] = useStageFormat('city', FORMATS, 'city')
  const [praise, setPraise] = useState<PraiseTarget | null>(null)
  const closePraise = useCallback(() => setPraise(null), [])
  const isCeo = city.viewer === 'ceo'
  // свои монеты и сундук дня — сотруднику в панели оболочки (у основателя монет нет)
  const myQ = useQuery({ queryKey: gameKeys.me, queryFn: gameApi.me, enabled: shell && !isCeo, staleTime: 60_000 })
  const c = city.citadel
  const byId = useMemo(() => new Map(city.houses.map(h => [h.userId, h])), [city.houses])
  const sel = pop?.data ?? null
  const house = sel && (sel.kind === 'house' || sel.kind === 'npc') ? byId.get(sel.id) ?? null : null
  const list = useMemo(
    () => (format === 'list' ? <CityList city={city} onHouse={onHouse} /> : null),
    [format, city, onHouse],
  )
  // Из списка офиса — к человеку: окно над его человечком на карте (если он там виден), иначе на том же месте.
  const openPerson = useCallback((id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-wk="${id.replace(/["\\]/g, '')}"]`)
    const anchor = el ?? pop?.el
    if (anchor) open(anchor, { kind: 'npc', id })
  }, [open, pop?.el])
  const popLabel = sel?.kind === 'citadel'
    ? c.title || 'Своя студия'
    : sel?.kind === 'office' ? 'Офис'
      : house ? (house.isMe ? 'Вы' : house.name) : 'Человек'

  return (
    <>
      <div className={shell ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'min-w-0'} onPointerEnter={warmDlg}>
        <GameStage title="Главный город" formats={FORMATS} format={format} onFormat={setFormat} className={shell ? 'min-h-0 flex-1' : undefined}>
          <CityDesignView data={city} isFounder={isCeo} onPick={onPick} onOpenCitadel={openDlg} listView={list} />
        </GameStage>
      </div>

      {!isCeo && myQ.data && <GameBar><MyCityBar data={myQ.data} /></GameBar>}

      <GamePopover anchor={pop?.el ?? null} onClose={closePop} className="game-root" label={popLabel} width={sel?.kind === 'office' ? 300 : 280}>
        {sel?.kind === 'citadel'
          ? <CitadelPop citadel={c} coins={teamCoins(city)} onMore={citadelMore} onWarm={warmDlg} />
          : sel?.kind === 'office'
            ? <OfficePop houses={city.houses} onPerson={openPerson} />
            : house && <PersonPop house={house} isCeo={isCeo} onPraise={(t) => { closePop(); setPraise(t) }} />}
      </GamePopover>

      {isCeo && <PraiseDialog target={praise} onClose={closePraise} />}

      {dlgUsed && (
        <Suspense fallback={null}>
          <CitadelDialog citadel={c} viewer={city.viewer} open={dlg} onClose={closeDlg} coins={teamCoins(city)} />
        </Suspense>
      )}
    </>
  )
}

/** Окно над Цитаделью: «Своя студия», полоса до следующего уровня из монет команды — и «Подробнее». */
function CitadelPop({ citadel: c, coins, onMore, onWarm }: { citadel: CitadelView; coins: number | null; onMore: () => void; onWarm: () => void }) {
  const s = studioOf(c)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--g-gold-text)]">
        <Castle aria-hidden="true" className="h-4 w-4" />{s.title} · ур. {s.level}
      </span>
      <b className="text-[15px] font-semibold">{s.next ? `Дальше «${s.nextName ?? ''}»` : `«${s.name}» — построена`}</b>
      {s.next != null && (
        <div className="flex items-center gap-2">
          <Bar pct={s.pct} height={6} label={`К ур. ${s.next}: ${s.pct}%`} className="flex-1" />
          <b className="text-[13px] tabular-nums text-surface-50">{s.pct}%</b>
        </div>
      )}
      {(s.have != null && s.need != null && s.next != null) || coins != null ? (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold tabular-nums text-surface-200">
          <CoinGlyph size={16} />
          {s.have != null && s.need != null && s.next != null ? `${fmtN(s.have)} из ${fmtN(s.need)}` : `${fmtN(coins ?? 0)} у команды`}
        </span>
      ) : null}
      {s.ready && <span className="text-[13px] font-semibold text-[color:var(--g-gold-text)]">Можно улучшать</span>}
      <button type="button" onClick={onMore} onPointerEnter={onWarm} onFocus={onWarm}
        className={`inline-flex min-h-[44px] items-center self-start rounded text-[13px] font-semibold text-primary-300 underline underline-offset-2 lg:min-h-[32px] ${FOCUS}`}>
        Подробнее
      </button>
    </div>
  )
}

const BTN = `inline-flex min-h-[44px] items-center justify-center rounded-lg px-3 text-[13px] font-semibold lg:min-h-[32px] ${FOCUS}`

/** Значок «чем занят» в цвете бизнеса. */
function DoingIcon({ d, color, size = 14 }: { d: string; color: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      style={{ flex: 'none', fill: 'none', stroke: color, strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <path d={d} />
    </svg>
  )
}

/**
 * Окно человека (п.7–8, UX f3.3): имя, статус словом, где он, что делает сейчас (задача целиком —
 * себе и основателю; остальным — вид работы и бизнес), с какого времени (себе и основателю),
 * уровень дома и дома развития (без названий целей). Без кирпичей и «коммуналки» (v3.1). Основателю — «Открыть задачу», «Дать задачу», «Похвалить».
 */
function PersonPop({ house: h, isCeo, onPraise }: { house: CityHouse; isCeo: boolean; onPraise: (t: PraiseTarget) => void }) {
  const a = activityOf(h)
  const own = h.isMe || isCeo
  const working = a.state === 'work'
  const doing = working ? doingText(a) : null
  const since = own ? sinceText(a.since) : null
  const home = houseExtraText(houseExtra(h))
  const color = a.color || '#8DB0D2'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-surface-700/60">
          <Npc look={h.look} size={30} />
        </span>
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{h.isMe ? 'Вы' : h.name}</b>
        <span className="inline-flex flex-none items-center gap-1.5 text-xs font-semibold">
          <PresenceDot presence={h.presence} vague={!own} />{stateWord(a, own)}
        </span>
      </div>
      {/* человечек за делом по роли; название задачи — только себе и основателю */}
      <RoleScene role={h.role || h.roleLabel} userId={h.userId} name={h.isMe ? 'Вы' : h.name} look={h.look} gender={h.gender}
        state={presenceToSceneState(a.state)} task={own ? a.task?.title ?? null : null} size={200} className="self-center" />
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-surface-400">Где</dt>
        <dd className="m-0">{placeWord(a, own)}</dd>
        {(working || a.state === 'break') && (
          <>
            <dt className="text-surface-400">Сейчас</dt>
            <dd className="m-0 flex min-w-0 flex-col gap-1">
              {doing
                ? (
                  <span className="flex min-w-0 items-start gap-1.5">
                    <span className="mt-0.5"><DoingIcon d={doingIcon(a)} color={color} /></span>
                    <span className="min-w-0 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">{doing}</span>
                  </span>
                )
                : <span className="text-surface-400">{a.state === 'break' ? 'Перерыв' : 'Ничего в работе'}</span>}
              {a.townName && (
                <span className="inline-flex max-w-full items-center gap-1.5 self-start truncate rounded-full border px-2 py-0.5 text-xs font-semibold"
                  style={{ borderColor: color }}>
                  <i aria-hidden="true" className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: color }} />
                  <span className="truncate">{a.townName}</span>
                </span>
              )}
            </dd>
          </>
        )}
        {since && (
          <>
            <dt className="text-surface-400">Смена</dt>
            <dd className="m-0 tabular-nums">{since}</dd>
          </>
        )}
        {home && (
          <>
            <dt className="text-surface-400">Дом</dt>
            <dd className="m-0">{home}</dd>
          </>
        )}
      </dl>
      {(own && a.task) || (isCeo && !h.isMe) ? (
        <div className="flex flex-wrap gap-1.5">
          {own && a.task && (
            <Link to={`/tasks/${a.task.id}`} className={`${BTN} bg-primary-600 text-white hover:bg-primary-500`}>Открыть задачу</Link>
          )}
          {isCeo && !h.isMe && (
            <>
              <Link to={`/employees/week?issue=1&assignee=${encodeURIComponent(h.userId)}`}
                className={`${BTN} border border-surface-600 text-surface-100 hover:bg-surface-700/60`}>Дать задачу</Link>
              <button type="button" onClick={() => onPraise({ id: h.userId, name: h.name, gender: h.gender })}
                className={`${BTN} border border-surface-600 text-surface-100 hover:bg-surface-700/60`}>Похвалить</button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

/** Окно офиса: кто на смене (в офисе, на встрече, на выезде, на перерыве) и чем занят. Строка — к человеку. */
function OfficePop({ houses, onPerson }: { houses: CityHouse[]; onPerson: (id: string) => void }) {
  const rows = houses
    .map(h => ({ h, a: activityOf(h) }))
    .filter(x => x.a.state === 'work' || x.a.state === 'break')
    .map(x => ({ ...x, spot: spotOf(x.a) }))
  return (
    <div className="flex flex-col gap-2">
      <b className="text-[15px] font-semibold">
        Офис · {rows.length ? `${rows.length} на смене` : 'никого'}
      </b>
      {rows.length === 0
        ? <span className="text-[13px] text-surface-400">Сейчас никого нет на смене</span>
        : (
          <ul className="m-0 flex max-h-[320px] list-none flex-col gap-0.5 overflow-y-auto p-0">
            {rows.map(({ h, a, spot }) => {
              const t = doingText(a)
              const color = a.state === 'break' ? '#FBBF24' : a.color || '#8DB0D2'
              const where = spot === 'field' ? 'на выезде' : spot === 'meeting' ? 'на встрече' : spot === 'coffee' ? 'перерыв' : null
              return (
                <li key={h.userId}>
                  <button type="button" onClick={() => onPerson(h.userId)}
                    className={`flex min-h-[44px] w-full items-center gap-2 rounded-lg px-1.5 text-left hover:bg-surface-700/50 lg:min-h-[36px] ${FOCUS}`}>
                    <span aria-hidden="true" className="flex h-7 w-6 flex-none items-end justify-center overflow-hidden">
                      <Npc look={h.look} size={26} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-semibold">{h.isMe ? 'Вы' : h.name}</span>
                      <span className="flex min-w-0 items-center gap-1 text-xs text-surface-400">
                        {(t || where) && <DoingIcon d={doingIcon(a)} color={color} size={12} />}
                        <span className="truncate">{[where, a.state === 'break' ? null : t].filter(Boolean).join(' · ') || 'Ничего в работе'}</span>
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
    </div>
  )
}
