// «Игра» · Мой город (/game/me) — 04.12.2026, docs/GAME_SPEC.md §1, §4, §7, §8.
// Вид — один в один с одобренных владельцем макетов EmployeeTown (компьютер) и MobileEmployee
// (телефон): design/me/MyTownDesignView. Полоса показателей, карта (свой usePanZoom), «Главный
// ход», квесты дня с сундуком, серия, своя зарплата (видит только сам человек; под «Войти как»
// сервер присылает null — блока нет), «Подробнее» (неделя, коммуналка, награды, звёзды) — внутри вида.
// «Сделано» у квеста ведёт на саму задачу в CRM: игра ничего не закрывает за человека.
//
// Страница отвечает за данные (gameApi.me, свежие 60 с), сундук (gameApi.openChest) и маленькое
// окно над объектом карты: дом-проект (сделано, стадия, части, этапы сделки, «Открыть в CRM»),
// сам человек (смена, энергия с подсказками, главный ход, «Вернуть серию»), свой дом (коммуналка
// и как включить), здание бизнес-стройки (ProjectBuildPop: «Сообщить о результате», мои заявки,
// цифра мэра). Мэру — значок «Заявки N» в шапке (RequestsInbox). Полный экран и формат «Город / Список» — обёртка GameStage (на телефоне только
// «Город»: список проектов и так под мини-картой). Разделы игры — подменю «Игры» в боковом меню,
// на телефоне — вкладки сверху.
import { useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Castle, Check, ExternalLink, Flame } from 'lucide-react'
import EnergyBattery from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat, type StageFormat } from '@/components/game/GameStage'
import GameLink from '@/lib/game/GameLink'
import { gameApi, gameKeys } from '@/services/game.api'
import type { EnergyView, GamePerson, House, MyGameView } from '@/types/game'
import MyTownDesignView from './design/me/MyTownDesignView'
import {
  STAGE_RU, findBuild, firstName, houseColorAt, isSales, mainQuest, questTime, salesFloors, shiftView, taskLink, type PickKind,
} from './design/me/meLogic'
import { useIsPhone } from './design/me/meUi'
import MyTownList from './MyTownList'
import ProjectBuildPop from './ProjectBuildPop'
import { RequestsButton } from './RequestsInbox'
import { Bar, FOCUS, GameError, GameSkeleton, GameTabs, UTIL_META, UtilIcon, errorText, plural, utilItems } from './gameUi'
import './game.css'
import '@/lib/game/motion.css'

export default function MyTownPage() {
  const q = useQuery({ queryKey: gameKeys.me, queryFn: gameApi.me, staleTime: 60_000, placeholderData: keepPreviousData })
  // «Заявки» — мэру бизнеса (и основателю, если он сюда зашёл): ждут решения «сделали результат».
  const toReview = q.data?.requests?.toReview ?? []
  const mayor = (q.data?.projects ?? []).some(p => p.isMayor)
  return (
    <div className="game-root mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-2">
        <GameTabs />
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="page-title">Мой город</h1>
          {/* На компьютере Цитадель — на карте, без ссылки; путь в главный город — здесь
              (на телефоне — кнопка «Главный город» над мини-картой и вкладки сверху). */}
          {(mayor || toReview.length > 0) && <RequestsButton requests={toReview} showEmpty className="ml-auto" />}
          <GameLink to="/game/city"
            className={`${mayor || toReview.length > 0 ? '' : 'ml-auto '}hidden min-h-[36px] items-center gap-1.5 rounded-lg text-sm font-semibold text-primary-600 underline-offset-2 hover:underline dark:text-primary-300 lg:inline-flex ${FOCUS}`}>
            <Castle aria-hidden="true" className="h-4 w-4" />В главный город
          </GameLink>
        </div>
      </header>
      {q.isPending
        ? <GameSkeleton label="Загружаем ваш город" />
        : q.isError || !q.data
          ? <GameError onRetry={() => q.refetch()} retrying={q.isFetching} />
          : <MyBody data={q.data} />}
    </div>
  )
}

/** Что открыто в окне над объектом карты. */
type Picked = { kind: PickKind; id: string }

const DESK_FORMATS: StageFormat[] = ['city', 'list']
const PHONE_FORMATS: StageFormat[] = ['city']

function MyBody({ data }: { data: MyGameView }) {
  const qc = useQueryClient()
  const phone = useIsPhone()
  // Нажали на объект карты или строку списка — маленькое окно прямо над ним (владелец 04.12.2026).
  const { pop, close, toggle } = useGamePopover<Picked>()
  // useCallback — вид в memo не перерисовывается от каждого рендера страницы.
  const pick = useCallback((kind: PickKind, id: string, el: HTMLElement) => toggle(el, { kind, id }), [toggle])
  const pickHouse = useCallback((id: string, el: HTMLElement) => toggle(el, { kind: 'house', id }), [toggle])
  const formats = phone ? PHONE_FORMATS : DESK_FORMATS
  const [format, setFormat] = useStageFormat('me', formats, 'city')

  const chest = useMutation({
    mutationFn: () => gameApi.openChest(),
    onSuccess: d => {
      qc.setQueryData(gameKeys.me, d)
      toast.success(`Сундук открыт: +${d.questBonus} опыта и украшение для города`)
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось открыть сундук. Обновите страницу и попробуйте ещё раз.')),
  })
  const { mutate: openChestNow, isPending: chestPending } = chest
  const openChest = useCallback(() => openChestNow(), [openChestNow])

  const list = useMemo(
    () => (format === 'list' ? <MyTownList houses={data.houses} onHouse={pickHouse} /> : null),
    [format, data.houses, pickHouse],
  )
  const sel = pop?.data ?? null

  return (
    <>
      <GameStage title="Мой город" formats={formats} format={format} onFormat={setFormat}>
        <MyTownDesignView data={data} onPick={pick} selected={sel}
          onOpenChest={openChest} chestPending={chestPending} listView={list} />
      </GameStage>
      <GamePopover anchor={pop?.el ?? null} onClose={close} className="game-root" label={popLabel(sel, data)}
        width={sel?.kind === 'house' || sel?.kind === 'build' ? 296 : 280}>
        {sel && <PopBody sel={sel} data={data} />}
      </GamePopover>
    </>
  )
}

function popLabel(sel: Picked | null, data: MyGameView): string {
  if (!sel) return 'Мой город'
  if (sel.kind === 'home') return 'Мой дом: коммуналка'
  if (sel.kind === 'npc') return `${firstName(data.me.name)}: смена, энергия и главный ход`
  if (sel.kind === 'build') {
    const f = findBuild(data, sel.id)
    return f ? `${f.town.name}: «${f.b.name}»` : 'Бизнес-стройка'
  }
  const h = data.houses.find(x => x.id === sel.id)
  return h ? `${isSales(h) ? 'Сделка' : 'Проект'} «${h.name}»` : 'Проект'
}

function PopBody({ sel, data }: { sel: Picked; data: MyGameView }) {
  if (sel.kind === 'home') return <HomePop me={data.me} />
  if (sel.kind === 'npc') return <NpcPop data={data} />
  if (sel.kind === 'build') {
    const f = findBuild(data, sel.id)
    return f ? <ProjectBuildPop town={f.town} b={f.b} mine={data.requests?.mine ?? []} /> : null
  }
  const i = data.houses.findIndex(h => h.id === sel.id)
  if (i < 0) return null
  return <HousePop house={data.houses[i]} color={houseColorAt(i)} norms={data.norms} />
}

// ---------- Окно над домом-проектом ----------

/** Цвет строки состояния (окно — вне .gm-root, поэтому переменные игры --g-*). */
function popStateColor(h: House): string {
  return h.state === 'late' || h.state === 'risk' ? 'var(--g-late)'
    : h.state === 'behind' ? 'var(--g-gold-text)'
    : h.state === 'slow' ? 'rgb(var(--surf-400))' : 'var(--g-ok)'
}

/**
 * Дом-проект: «сделано N из M» (у сделки — этаж воронки) с полосой и %, состояние и темп,
 * стадия месяца, части плана, этапы сделки, риск, нормы продаж и ссылка в CRM.
 */
function HousePop({ house: h, color, norms }: { house: House; color: string; norms: MyGameView['norms'] }) {
  const sales = isSales(h)
  const floors = sales && !!h.funnel?.length
  const sf = salesFloors(h)
  return (
    <div className="flex flex-col gap-1.5">
      <b className="truncate text-[15px] font-semibold">{h.name}</b>
      <span className="flex items-baseline gap-1 text-[13px] text-surface-300">
        {floors
          ? <>Этаж <b className="text-surface-50">{sf.floors}</b> из {sf.max}</>
          : <>Сделано <b className="text-surface-50">{h.done}</b> из {h.plan}</>}
        <span className="ml-auto font-semibold text-surface-50">{h.pct}%</span>
      </span>
      <Bar pct={h.pct} color={color} height={6} label={`${h.name}: ${h.pct}%`} />
      <span className="text-[13px]">
        <b className="font-semibold" style={{ color: popStateColor(h) }}>{h.stateText}</b>
        {h.paceText && <span className="text-surface-300"> · {h.paceText}</span>}
      </span>
      {!sales && (
        <span className="text-xs text-surface-300">
          Стадия: <b className="text-surface-50">{STAGE_RU[h.stage]}</b>
          {h.isNew ? ' · первый месяц' : h.level > 0 ? ` · ${h.level} ${plural(h.level, 'месяц', 'месяца', 'месяцев')} подряд по плану` : ''}
        </span>
      )}
      {h.parts.length > 0 && (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {h.parts.map(p => {
            const pct = p.plan ? Math.min(100, Math.round(p.done / p.plan * 100)) : 0
            return (
              <li key={p.name} className="flex min-w-0 flex-col gap-1">
                <span className="flex gap-1 whitespace-nowrap text-xs text-surface-300">
                  <span className="min-w-0 truncate">{p.name}</span><b className="ml-auto text-surface-50">{p.done} из {p.plan}</b>
                </span>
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
      {sales && norms && norms.length > 0 && (
        <span className="text-xs text-surface-300">
          Нормы месяца: {norms.map(n => `${n.label.toLowerCase()} ${n.value}/${n.target}`).join(' · ')}
        </span>
      )}
      {h.link && (
        <Link to={h.link} className={`inline-flex min-h-[36px] items-center gap-1.5 self-start text-[13px] font-semibold text-primary-300 underline underline-offset-2 ${FOCUS}`}>
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />Открыть в CRM
        </Link>
      )}
    </div>
  )
}

// ---------- Окно над персонажем: смена, энергия, главный ход ----------

/** Мягкая подсказка к причине усталости: что можно сделать, без упрёка. */
export function energyTip(reason: string): string {
  const r = reason.toLowerCase()
  if (r.includes('задач')) return 'попросите руководителя сдвинуть сроки или забрать часть'
  if (/\d+\s*ч(?![а-яё])/.test(r) || r.includes('переработ')) return 'отдохните — переработки забирают силы, а опыт за них не даётся'
  if (r.includes('просроч')) return 'начните с самой старой — станет легче'
  if (r.includes('опозд')) return 'если что-то мешает приходить вовремя, скажите руководителю'
  if (r.includes('бизнес') || r.includes('проект')) return 'обсудите с руководителем, что можно отдать'
  return ''
}

/** Пояснение к энергии — подсказкой при наведении (05.12.2026: текстов-объяснений в игре нет). */
const ENERGY_HINT = 'Видите вы и основатель. Энергия — не оценка, а сигнал распределить нагрузку; на зарплату и KPI не влияет'

const ENERGY_HEAD: Record<EnergyView['level'], string> = {
  high: 'сил хватает — держите темп',
  mid: 'держите неделю ровной',
  low: 'пора разгрузиться',
}

function NpcPop({ data }: { data: MyGameView }) {
  const me = data.me
  const c = me.crm
  const sh = shiftView(me)
  const e = me.energy
  const main = mainQuest(data)
  const restore = data.restore
  return (
    <div className="flex flex-col gap-2">
      <span className="flex min-w-0 flex-col">
        <b className="truncate text-[15px] font-semibold">{firstName(me.name)}</b>
        <span className="truncate text-xs text-surface-300">{me.level.title}, ур. {me.level.level}</span>
      </span>
      {c && (
        <span className="flex min-w-0 flex-col gap-0.5">
          <PresenceDot presence={presenceFromCrm(c.status)} word text={c.statusText} className="text-[13px]" />
          <span className="text-xs text-surface-300">
            {c.statusText}{sh?.sub ? ` · ${sh.sub}` : ''}{c.lateNotice ? ' · предупредили заранее' : ''}
          </span>
        </span>
      )}
      {e && (
        <section aria-label={`Ваша энергия ${e.value}%`} title={ENERGY_HINT} className="flex flex-col gap-1 border-t border-surface-700 pt-2">
          <span className="flex items-center gap-2 text-[13px] font-semibold">
            <span className="min-w-0 flex-1">Энергия {e.value}% <span className="font-normal text-surface-300">— {ENERGY_HEAD[e.level]}</span></span>
            <EnergyBattery value={e.value} level={e.level} size={12} />
          </span>
          {e.reasons.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {e.reasons.map(r => {
                const tip = energyTip(r)
                return <li key={r} title={tip || undefined} aria-label={tip ? `${r} — ${tip}` : undefined} className="text-xs text-surface-100">{r}</li>
              })}
            </ul>
          ) : (
            <p title="Отпуск и ровная неделя заряжают батарейку" className="text-xs text-surface-100">Нагрузка в норме</p>
          )}
        </section>
      )}
      <section aria-label="Главный ход" className="flex flex-col gap-1 border-t border-surface-700 pt-2">
        <span className="text-xs font-semibold text-[color:var(--g-gold-text)]">Главный ход{main ? ` · ${questTime(main)}` : ''}</span>
        {main ? (
          <>
            <b className="line-clamp-2 text-[13px] font-semibold">{main.title}</b>
            <Link to={taskLink(main.taskId)} aria-label={`Сделано: открыть задачу «${main.title}» в CRM и закрыть её там`}
              className={`btn-primary min-h-[36px] self-start px-3 ${FOCUS}`}>
              <Check aria-hidden="true" className="h-4 w-4" />Сделано · +{main.xp}
            </Link>
          </>
        ) : (
          <span className="text-xs text-surface-300">Квестов нет</span>
        )}
      </section>
      {restore && (!main || main.taskId !== restore.taskId) && (
        <Link to={taskLink(restore.taskId)} className={`inline-flex min-h-[36px] items-center gap-1.5 self-start text-[13px] font-semibold text-[color:var(--g-late)] underline underline-offset-2 ${FOCUS}`}>
          <Flame aria-hidden="true" className="h-3.5 w-3.5" fill="currentColor" />Вернуть серию: «{restore.title}»
        </Link>
      )}
    </div>
  )
}

// ---------- Окно над своим домом: коммуналка ----------

function HomePop({ me }: { me: GamePerson }) {
  const items = utilItems(me.util)
  const allOn = items.every(i => i.state !== false)
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-2">
        <b className="flex-1 text-[15px] font-semibold">Мой дом</b>
        <span className="inline-flex h-5 max-w-[65%] items-center truncate rounded-full px-2 text-xs font-semibold"
          style={{ background: allOn ? 'var(--g-ok-soft)' : 'var(--g-gold-soft)', color: allOn ? 'var(--g-ok)' : 'var(--g-gold-text)' }}>
          {me.util.summary}
        </span>
      </span>
      <ul className="flex flex-col gap-1.5">
        {items.map(i => {
          const m = UTIL_META[i.key]
          const off = i.state === false
          return (
            <li key={i.key} title={off ? m.fix : undefined} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-[13px] text-surface-100">
                <UtilIcon k={i.key} size={16} color={i.state ? undefined : 'rgb(var(--surf-400))'} />
                {i.text}
                {i.state === true && <Check aria-label="есть" className="ml-auto h-4 w-4 flex-none text-[color:var(--g-ok)]" />}
              </span>
              {off && m.link && (
                <span className="pl-[22px] text-xs text-[color:var(--g-gold-text)]">
                  <Link to={m.link.to} title={m.fix} aria-label={`${m.link.label}. ${m.fix}`} className={`font-semibold underline underline-offset-2 ${FOCUS}`}>{m.link.label}</Link>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
