// «Игра» · Мой город (/game/me) — v3.1, 05.12.2026, docs/GAME_SPEC.md §1, §4, §7, §8.
// Игра на весь экран (оболочка GameShell, components/game/SHELL.md): карта на всё место, под картой ничего.
// Вид — design/me/MyTownGame: в шапке только монеты и сундук дня; человечек за своей работой
// (RoleScene, клик — меню «Отметить цель», «Магазин», «Сообщить о результате», «Задачи дня»);
// свой дом — HouseVariant по houseStyleFor(userId), вокруг — дома целей и купленные здания.
// Страница отвечает за данные (gameApi.me — свежие 60 с, цели, магазин), сундук (gameApi.openChest),
// листы (design/me/MyTownSheets) и маленькое окно над объектом карты (дом-проект, свой дом).
// «Открыть» у задачи ведёт на задачу в CRM: игра ничего не закрывает за человека.
// Реальных денег в игре нет: ни сумм, ни зарплаты, ни обмена монет на деньги (решение 05.12).
// Энергии, коммуналки, веса, битвы месяца у сотрудника нет.
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ExternalLink, ShoppingBag } from 'lucide-react'
import { RewardRibbon, useRewards } from './rewards/RewardsShop'
import { coinsWord } from './rewards/rewardUi'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameHud, { useInGameShell } from '@/components/game/GameHud'
import { HOUSE_STYLES, houseStyleFor } from '@/components/game/houses/HouseVariants'
import { gameApi, gameKeys } from '@/services/game.api'
import { useGoals } from '@/services/game-goals.api'
import { useShop } from '@/services/game-coins.api'
import type { House, MyGameView } from '@/types/game'
import MyTownGame, { type MyMenu } from './design/me/MyTownGame'
import { GoalsSheet, ResultSheet, ShopSheet, TodaySheet } from './design/me/MyTownSheets'
import { houseColorAt, isSales, type PickKind } from './design/me/meLogic'
import { RequestsButton } from './RequestsInbox'
import { Bar, FOCUS, GameError, GameSkeleton, errorText } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

export default function MyTownPage() {
  const inShell = useInGameShell()
  const q = useQuery({ queryKey: gameKeys.me, queryFn: gameApi.me, staleTime: 60_000, placeholderData: keepPreviousData })
  // Вне оболочки игры (старый маршрут внутри CRM) — своя высота, чтобы карта не схлопнулась.
  const style = inShell ? undefined : { height: '78dvh', minHeight: 480 }
  return (
    <div className="game-root relative flex min-h-0 w-full flex-1 flex-col" style={style}>
      {q.isPending
        ? <div className="p-4"><GameSkeleton label="Загружаем ваш город" /></div>
        : q.isError || !q.data
          ? <div className="p-4"><GameError onRetry={() => q.refetch()} retrying={q.isFetching} /></div>
          : <MyBody data={q.data} />}
    </div>
  )
}

/** Что открыто в окне над объектом карты. */
type Picked = { kind: PickKind; id: string }

function MyBody({ data }: { data: MyGameView }) {
  const qc = useQueryClient()
  const { pop, close, toggle } = useGamePopover<Picked>()
  const [sheet, setSheet] = useState<MyMenu | null>(null)
  const founder = data.me.role === 'founder'

  // Дома целей и купленные здания — вокруг своего дома.
  const goalsQ = useGoals()
  const shopQ = useShop()
  const owned = useMemo(() => {
    const s = shopQ.data
    if (!s) return []
    const have = new Set(s.owned)
    return s.buildings.filter(b => have.has(b.id))
  }, [shopQ.data])
  const goals = goalsQ.data?.mine

  // Дом цели на карте — сразу лист целей; дом-проект и свой дом — окошко над ним.
  const pick = useCallback((kind: PickKind, id: string, el: HTMLElement) => {
    if (kind === 'goal') { close(); setSheet('goals'); return }
    toggle(el, { kind, id })
  }, [toggle, close])
  const openMenu = useCallback((m: MyMenu) => { close(); setSheet(m) }, [close])

  const chest = useMutation({
    mutationFn: () => gameApi.openChest(),
    onSuccess: d => {
      const before = qc.getQueryData<MyGameView>(gameKeys.me)?.coins?.balance
      const got = d.coins && before != null ? d.coins.balance - before : 0
      qc.setQueryData(gameKeys.me, d)
      toast.success(got > 0 ? `Сундук: +${got} ${coinsWord(got)} и украшение для города` : 'Сундук открыт: украшение для города', { icon: '🎁' })
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось открыть сундук. Обновите страницу и попробуйте ещё раз.')),
  })
  const { mutate: openChestNow, isPending: chestPending } = chest
  const openChest = useCallback(() => openChestNow(), [openChestNow])

  const sel = pop?.data ?? null
  // Награды: лента «Награда ваша», когда основатель подтвердил.
  const rewards = useRewards(!founder)
  // «Заявки» — мэру бизнеса: ждут решения «сделали результат».
  const toReview = data.requests?.toReview ?? []
  const mayor = data.projects.some(p => p.isMayor)
  const shut = () => setSheet(null)

  return (
    <>
      <RewardRibbon view={rewards.data} />
      <MyTownGame data={data} onPick={pick} selected={sel} goals={goals} owned={owned} onMenu={openMenu} />
      {(mayor || toReview.length > 0) && (
        <GameHud topLeft={<RequestsButton requests={toReview} showEmpty className="!min-h-[44px] bg-surface-900/90 text-surface-50" />} />
      )}
      <GamePopover anchor={pop?.el ?? null} onClose={close} className="game-root" label={popLabel(sel, data)} width={sel?.kind === 'house' ? 288 : 264}>
        {sel?.kind === 'home' && <HomePop data={data} onShop={() => openMenu('shop')} />}
        {sel?.kind === 'house' && <HousePopById data={data} id={sel.id} />}
      </GamePopover>

      <TodaySheet open={sheet === 'today'} onClose={shut} data={data} onOpenChest={openChest} chestPending={chestPending} />
      <ShopSheet open={sheet === 'shop'} onClose={shut} balance={data.coins?.balance ?? data.me.coins ?? 0} canClaim={!founder} />
      <GoalsSheet open={sheet === 'goals'} onClose={shut} />
      <ResultSheet open={sheet === 'result'} onClose={shut} data={data} />
    </>
  )
}

function popLabel(sel: Picked | null, data: MyGameView): string {
  if (!sel) return 'Мой город'
  if (sel.kind === 'home') return 'Мой дом'
  const h = data.houses.find(x => x.id === sel.id)
  return h ? `${isSales(h) ? 'Сделка' : 'Проект'} «${h.name}»` : 'Проект'
}

// ---------- Окно над домом-проектом: коротко, цифры — в подсказке ----------

/** Цвет строки состояния (окно — вне .gm-root, поэтому переменные игры --g-*). */
function popStateColor(h: House): string {
  return h.state === 'late' || h.state === 'risk' ? 'var(--g-late)'
    : h.state === 'behind' ? 'var(--g-gold-text)'
    : h.state === 'slow' ? 'rgb(var(--surf-400))' : 'var(--g-ok)'
}

function HousePopById({ data, id }: { data: MyGameView; id: string }) {
  const i = data.houses.findIndex(h => h.id === id)
  if (i < 0) return null
  return <HousePop house={data.houses[i]} color={houseColorAt(i)} />
}

/** Дом-проект: название, полоса месяца (сколько — в подсказке), состояние, этап сделки, «Открыть в CRM». */
function HousePop({ house: h, color }: { house: House; color: string }) {
  const sales = isSales(h)
  const step = sales ? h.funnel?.find(f => f.now)?.name ?? null : null
  const nums = sales ? `${h.pct}%` : `Сделано ${h.done} из ${h.plan}`
  return (
    <div className="flex flex-col gap-2">
      <b className="truncate text-[15px] font-semibold">{h.name}</b>
      <span data-tip-t="Месяц" data-tip={`${nums}. Цифры считает CRM.`} tabIndex={0} className="rounded">
        <Bar pct={h.pct} color={color} height={8} label={`${h.name}: ${h.pct}%`} />
      </span>
      <span className="text-[13px]">
        <b className="font-semibold" style={{ color: popStateColor(h) }}>{h.stateText}</b>
        {step && <span className="text-surface-300"> · {step}</span>}
      </span>
      {h.risk && <span className="text-xs font-semibold text-[color:var(--g-late)]">Риск: {h.risk}</span>}
      {h.link && (
        <Link to={h.link} className={`inline-flex min-h-[44px] items-center gap-1.5 self-start text-[14px] font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>
          <ExternalLink aria-hidden="true" className="h-4 w-4" />Открыть в CRM
        </Link>
      )}
    </div>
  )
}

// ---------- Окно над своим домом ----------

function HomePop({ data, onShop }: { data: MyGameView; onShop: () => void }) {
  const me = data.me
  const style = HOUSE_STYLES.find(s => s.id === houseStyleFor(me.id, me.role))
  return (
    <div className="flex flex-col gap-2">
      <b className="text-[15px] font-semibold">Мой дом</b>
      <span className="text-[13px] text-surface-300" data-tip-t="Уровень" data-tip={`Ур. ${me.level.level}. Дом растёт с уровнем.`}>
        {style?.name ?? 'Дом'} · {me.level.title}
      </span>
      <button type="button" onClick={onShop} className={`btn-primary min-h-[44px] self-start px-4 ${FOCUS}`}
        data-tip-t="Магазин" data-tip="Здания для города и награды за монеты.">
        <ShoppingBag aria-hidden="true" className="h-4 w-4" />Магазин
      </button>
    </div>
  )
}
