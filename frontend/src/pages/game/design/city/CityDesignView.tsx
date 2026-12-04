/**
 * «Игра» · Главный город по макету (04.12.2026, владелец: «перенести один в один, как на макете»):
 * собирает экран из biz-design/MainCity.dc.html (компьютер) и MobileCity.dc.html (телефон, < 768 px).
 *
 * Компьютер: полоса клана (герб, строители, золото / кирпичи / кристаллы) → «Подробнее» (свёрнуто:
 * битва месяца, вклад недели) → карта (сцена в usePanZoom: тянуть, колесо, щипок, «+ − как было»),
 * поверх — карточка «Главный город» и «Главный ход» с условными знаками; справа — лента клана
 * (только если в ней что-то есть).
 * Телефон: карта 446 px с ресурсами-процентами сверху → лист: Цитадель (что нужно, узкое место,
 * что откроется), ваш вклад, ваш дом, лента клана (если есть), «Подробнее».
 *
 * Окошки над объектами открывает страница: onPick(kind, id, el); большое окно Цитадели — onOpenCitadel().
 * Без демо-кнопок макета («События из CRM · имитация», «Смотреть глазами», салют по кнопке).
 *
 * Формат «Список» (GameStage на странице): listView встаёт на место карты, полоса клана,
 * «Подробнее», лента и лист телефона остаются. Карта (и её usePanZoom) монтируется только
 * в формате «Город» — второго pan/zoom вокруг вида нет.
 * Телефон: кнопки масштаба — справа сверху под ресурсами (внизу справа они закрывали дома).
 *
 * v3 (05.12.2026): офис и пузыри «чем занят» — в сценах (CityOffice); издалека (масштаб карты < 0.9)
 * у корня карты класс gc-far — названия в пузырях прячутся, остаются значки. Денег нет (п.15):
 * золото Цитадели — штуки (результаты бизнесов) для всех.
 * Панель «Офис и лента» (StageSide id city): «Кто чем занят» открыт сразу (п.8) и лента клана;
 * кнопка скрыть/показать, помнится. Полный экран (п.2, п.6): карта на всю высоту; на компьютере
 * панель — слоем поверх карты; на телефоне — нижний лист (peek «N на смене» / половина / весь),
 * ресурсы — чипами 32 px поверх карты, «как было» — «заполнить» с центром на офисе (основателю)
 * или своём доме (вид помнится отдельно: …:m-full).
 */
import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import useNarrow from '@/hooks/useNarrow'
import PresenceDot, { presenceSummary } from '@/components/game/PresenceDot'
import { useStageFull } from '@/components/game/GameStage'
import StageSide, { useInsetsRef, useSideMode, type SideInsets } from '@/components/game/StageSide'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { tip } from '@/lib/game/tips'
import type { CityHouse, CityView } from '@/types/game'
import { Hint, UTIL_META, fmtN, plural, type UtilKey } from '../../gameUi'
import { CX, CY, MICON, UIC } from './cityArt'
import CityScene, { LineIcon, deskSceneSize, type PickFn } from './CityScene'
import MobileCityScene, { mobileFocusPoint, mobileSceneSize } from './MobileCityScene'
import { OfficeList, officeRows } from './CityOffice'
import CityTopBar, { CityMoreDetails, FeedPanel, MobileResourceChips } from './CityTopBar'
import './city.css'
import '@/lib/game/motion.css'

export interface CityDesignViewProps {
  data: CityView
  isFounder: boolean
  /** Нажали на дом, человечка или Цитадель на карте — страница открывает окошко над el. */
  onPick: PickFn
  /** Большое окно Цитадели (вывеска, ресурсы, карточка на телефоне). */
  onOpenCitadel: () => void
  /** Формат «Список»: показать это вместо карты (полоса клана, «Подробнее» и лента остаются). */
  listView?: ReactNode
  /** Кнопка страницы рядом с ресурсами (сейчас не используется: счёта фонда в игре нет — п.15). */
  hudExtra?: ReactNode
}

/** Издалека: масштаб карты меньше этого — в пузырях только значки (UX f3.3). */
const FAR = 0.9

/** Тёмная тема CRM (класс dark на <html>) — ночные цвета рисунков. */
function useNight(): boolean {
  const get = () => typeof document === 'undefined' || document.documentElement.classList.contains('dark')
  const [night, setNight] = useState(get)
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const mo = new MutationObserver(() => setNight(get()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return night
}

export default function CityDesignView(props: CityDesignViewProps) {
  const mobile = useNarrow(767)
  const night = useNight()
  return mobile ? <MobileView {...props} night={night} /> : <DesktopView {...props} night={night} />
}

// ─────────────────────────── Компьютер (MainCity) ───────────────────────────

const LEGEND = 'Свет — ИИ, вода — Telegram, дым — смена открыта, сад — без переработок'

const DesktopView = memo(function DesktopView({ data, isFounder, onPick, onOpenCitadel, night, listView = null, hudExtra = null }: CityDesignViewProps & { night: boolean }) {
  const [hlOn, setHlOn] = useState(false)
  const noLight = useMemo(() => data.houses.filter((h) => h.util.ai === false), [data.houses])
  const highlight = useMemo(() => (isFounder && hlOn ? new Set(noLight.map((h) => h.userId)) : null), [isFounder, hlOn, noLight])
  const nl = noLight.length
  const meOff = data.houses.find((h) => h.isMe)?.util.ai === false
  const bricks = data.houses.reduce((a, h) => a + (h.bricksWeek || 0), 0)
  // полный экран: карта на всю высоту, панель — слоем поверх (в формате «Список» — колонкой)
  const full = useStageFull()
  const fullMap = full && listView == null
  const [insets, setInsets] = useInsetsRef()
  const onShift = useMemo(() => officeRows(data.houses).length, [data.houses])
  const hasSide = onShift > 0 || data.feed.length > 0
  const side = (
    <>
      <OfficeList houses={data.houses} onPick={onPick} toggle />
      <FeedPanel data={data} isFounder={isFounder} toggle={onShift === 0} />
    </>
  )

  return (
    <div className={'gc-root gc-desk' + (fullMap ? ' gc--full' : '')}>
      <CityTopBar data={data} isFounder={isFounder} onOpenCitadel={onOpenCitadel} extra={hudExtra} />
      <CityMoreDetails data={data} />
      <div className="gc-body">
        <section className="gc-mapwrap" aria-label="Главный город">
          {listView != null ? <div className="gc-list">{listView}</div> : (
            <>
              <DeskMap data={data} night={night} isFounder={isFounder} highlight={highlight} onPick={onPick} onOpenCitadel={onOpenCitadel}
                full={fullMap} insets={hasSide ? insets : null} />

              <div className="gc-card gc-intro" {...tip(['Главный город', isFounder ? 'Общий город клана — его видят все. Слева офис: кто на смене и чем занят.' : 'Общий город клана. Слева офис: кто на смене и чем занят.'])}>
                <p className="gc-h1">Главный город</p>
              </div>

              <div className="gc-card gc-tipcard" style={{ borderColor: isFounder ? 'var(--gc-gold-line)' : 'var(--gc-line)' }}>
                <span className="gc-kicker" style={{ color: 'var(--gc-gold-text)' }}>
                  <LineIcon d={UIC.ai} size={14} w={2.4} />{isFounder ? 'Главный ход' : 'Ваш дом'}
                  <Hint text={LEGEND} style={{ marginLeft: 'auto', color: 'var(--gc-muted)' }} />
                </span>
                <b style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700 }} {...tip('util.ai')}>
                  {isFounder
                    ? (nl ? `${nl} ${plural(nl, 'дом', 'дома', 'домов')} без света` : 'Свет во всех домах')
                    : (meOff ? 'Нет света — подключите ИИ' : 'Свет горит')}
                </b>
                {isFounder && nl > 0 && (
                  <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>{noLight.map((h) => (h.isMe ? 'вы' : h.name)).join(', ')}</span>
                )}
                {isFounder && nl > 0 && (
                  <button type="button" className="gc-btn" onClick={() => setHlOn((v) => !v)} aria-pressed={hlOn} {...tip(['Дома без света', 'Дом загорится, когда подключат ИИ.'])}
                    style={{ alignSelf: 'flex-start', background: 'var(--gc-accent)', color: '#FFFFFF' }}>{hlOn ? 'Скрыть' : 'Показать дома'}</button>
                )}
                {data.houses.length > 0 && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>
                    <PresenceDot presence="working" size={8} />{presenceSummary(data.houses)}
                  </span>
                )}
              </div>
              <span className="sr-only">
                На карте {data.houses.length} {plural(data.houses.length, 'дом', 'дома', 'домов')}; кирпичей за неделю: {fmtN(bricks)}.
              </span>
            </>
          )}
        </section>
        {hasSide && (full && listView != null
          ? <aside className="gc-side" aria-label="Офис и лента">{side}</aside>
          : (
            <StageSide id="city" title="Офис и лента" side="right" width={352} head={false}
              badge={onShift ? `${onShift} на смене` : null} onInsets={setInsets} className="gc-side">
              {side}
            </StageSide>
          ))}
      </div>
    </div>
  )
})

/** Окно карты компьютера: сцена в слое usePanZoom (только в формате «Город»). */
function DeskMap({ data, night, isFounder, highlight, onPick, onOpenCitadel, full, insets }: {
  data: CityView; night: boolean; isFounder: boolean; highlight: ReadonlySet<string> | null; onPick: PickFn; onOpenCitadel: () => void
  /** Полный экран: «как было» — Цитадель в середине видимой части, крупнее, если окно большое. */
  full: boolean
  /** Сколько карты закрывает панель (StageSide поверх карты); null — панели нет. */
  insets: MutableRefObject<SideInsets> | null
}) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const size = useMemo(() => deskSceneSize(data.houses.length), [data.houses.length])
  const pz = usePanZoom(vp, layer, {
    storageKey: full ? 'game:view:city-design:full' : 'game:view:city-design',
    bounds: () => ({ x: 0, y: 0, w: size.w, h: size.h }),
    insets: () => insets?.current ?? null,
    // не мельче 1: издалека (< 0.9) названия в пузырях прячутся
    fitZoom: () => {
      const el = vp.current
      if (!full || !el) return 1
      const i = insets?.current
      const w = el.clientWidth - (i?.left ?? 0) - (i?.right ?? 0), h = el.clientHeight - (i?.top ?? 0) - (i?.bottom ?? 0)
      return w > 120 && h > 120 ? Math.max(1, Math.min(1.3, Math.min(w / size.w, h / size.h))) : 1
    },
    fitCenter: () => (full ? { x: CX, y: CY - 40 } : null),
    onFrame: (v) => { vp.current?.classList.toggle('gc-far', v.z < FAR) },
  })
  return (
    <div ref={vp} className="gc-map g-pz" tabIndex={0} role="group" aria-roledescription="карта"
      aria-label={`Карта главного города. ${PZ_HINT}`}>
      <div ref={layer} className="g-pz-layer">
        <CityScene data={data} night={night} isFounder={isFounder} highlight={highlight} onPick={onPick} onOpenCitadel={onOpenCitadel} />
      </div>
      <PanZoomControls api={pz} className="gc-zoom" />
      {!data.houses.length && (
        <p className="gc-note" {...tip(['Домов пока нет', 'Дома появятся, когда команда начнёт работать в CRM.'])} style={{ position: 'absolute', left: 0, right: 0, bottom: 64, textAlign: 'center', fontSize: 14 }}>
          Домов пока нет
        </p>
      )}
    </div>
  )
}

// ─────────────────────────── Телефон (MobileCity) ───────────────────────────

const RES_NEED: Record<'gold' | 'bricks' | 'crystals', string> = {
  gold: 'нужны результаты бизнесов', bricks: 'нужно больше задач в срок', crystals: 'нужны новые договоры',
}
const RES_LINE: Record<'gold' | 'bricks' | 'crystals', { icon: string; color: string }> = {
  gold: { icon: MICON.gold, color: 'var(--gc-gold)' },
  bricks: { icon: MICON.brick, color: 'var(--gc-brick)' },
  crystals: { icon: MICON.crystal, color: 'var(--gc-crystal)' },
}

const MobileView = memo(function MobileView({ data, isFounder, onPick, onOpenCitadel, night, listView = null, hudExtra = null }: CityDesignViewProps & { night: boolean }) {
  const me = data.houses.find((h) => h.isMe) ?? null
  // полный экран: карта на весь экран, всё остальное — в нижнем листе (тянется пальцем)
  const full = useStageFull()
  const mode = useSideMode()
  const fullMap = full && listView == null
  const sheet = fullMap && mode === 'sheet'
  const [insets, setInsets] = useInsetsRef()
  const onShift = useMemo(() => officeRows(data.houses).length, [data.houses])
  const office = <OfficeList houses={data.houses} onPick={onPick} />
  const content = (
    <>
      {!fullMap && <span aria-hidden="true" style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, background: 'var(--gc-line)' }} />}
      {hudExtra}
      {/* основателю «кто чем занят» — первым (п.8) */}
      {isFounder && office}
      <CitadelCard data={data} isFounder={isFounder} onOpenCitadel={onOpenCitadel} />
      {me && <MyContribution house={me} />}
      {me && <MyHouse house={me} />}
      {!isFounder && office}
      <FeedPanel data={data} isFounder={isFounder} />
      <CityMoreDetails data={data} mobile />
    </>
  )
  const peek = (
    <span className="g-sheet-peek-row" aria-live="polite">
      <i aria-hidden="true" style={{ alignSelf: 'center', flex: 'none', width: 8, height: 8, borderRadius: '50%', background: onShift ? 'var(--gc-ok)' : 'var(--gc-muted)' }} />
      <b>{onShift ? `${onShift} на смене` : 'Никого на смене'}</b>
      <span className="g-sheet-peek-sub">Цитадель ур. {data.citadel.level}</span>
    </span>
  )
  return (
    <div className={'gc-root gc-mob' + (fullMap ? ' gc--full' : '')}>
      {listView != null
        ? <div className="gc-list">{listView}</div>
        : <MobileMap data={data} isFounder={isFounder} night={night} onPick={onPick} full={fullMap} sheet={sheet}
            insets={insets} focus={isFounder ? 'office' : me ? 'me' : 'citadel'} />}
      {fullMap
        ? <StageSide id="city-m" title="Главный город" side="right" width={300} peek={peek} onInsets={setInsets} className="gc-mside">{content}</StageSide>
        : <div className="gc-sheet">{content}</div>}
    </div>
  )
})

/**
 * Карта телефона 446 px: сцена в слое usePanZoom, ресурсы-проценты поверх (только в формате «Город»).
 * Полный экран: карта на весь экран, ресурсы — чипами 32 px, кнопки масштаба — над листом;
 * «как было» — «заполнить» (не мельче 1) с центром на офисе / своём доме / Цитадели.
 */
function MobileMap({ data, isFounder, night, onPick, full, sheet, insets, focus }: {
  data: CityView; isFounder: boolean; night: boolean; onPick: PickFn
  full: boolean; sheet: boolean; insets: MutableRefObject<SideInsets>; focus: 'me' | 'office' | 'citadel'
}) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const size = useMemo(() => mobileSceneSize(data.houses.length), [data.houses.length])
  // «Как было» — как в макете: центр Цитадели на 39 px ниже середины окна карты (262 из 446).
  // Рамка симметрична вокруг этой точки, поэтому usePanZoom.fit ставит её в середину.
  const pz = usePanZoom(vp, layer, {
    storageKey: full ? 'game:view:city-design-m:m-full' : 'game:view:city-design-m',
    onFrame: (v) => { vp.current?.classList.toggle('gc-far', v.z < FAR) },
    bounds: () => {
      if (full) return { x: 0, y: 0, w: size.w, h: size.h }
      const fx = size.cx, fy = size.cy - 39
      const hx = Math.max(fx, size.w - fx), hy = Math.max(fy, size.h - fy)
      return { x: fx - hx, y: fy - hy, w: 2 * hx, h: 2 * hy }
    },
    // лист снизу (peek) закрывает низ карты — «как было» считается по видимой части
    insets: () => (full ? insets.current : null),
    fitZoom: () => {
      const el = vp.current
      if (!full || !el) return 1
      const i = insets.current
      const w = el.clientWidth - i.left - i.right, h = el.clientHeight - i.top - i.bottom
      return w > 120 && h > 120 ? Math.max(1, Math.min(1.3, Math.max(w / size.w, h / size.h) * 0.9)) : 1
    },
    fitCenter: () => (full ? mobileFocusPoint(data.houses, focus) : null),
  })
  return (
    <div className="gc-mmap">
      <div ref={vp} className="g-pz" tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта главного города. ${PZ_HINT}`}>
        <div ref={layer} className="g-pz-layer">
          <MobileCityScene data={data} night={night} isFounder={isFounder} onPick={onPick} />
        </div>
        <div className="gc-vignette" aria-hidden="true" />
        {/* Справа сверху, под ресурсами (8 + 52 + 8 px), с краем как у ресурсов: внизу справа кнопки
            закрывали дома. Слой ниже пояснения ресурса (z 4) — его «Закрыть» не перекрывают.
            Полный экран: справа над листом (лист — peek 72 px); пейзаж — слева внизу (справа панель). */}
        <PanZoomControls api={pz} className={sheet ? 'gc-zoom-sheet' : full ? '!bottom-3 !left-3 !right-auto !top-auto !z-[2]' : '!bottom-auto !right-3 !top-[68px] !z-[2]'} />
      </div>
      <div className="gc-scrim" aria-hidden="true" />
      <MobileResourceChips data={data} isFounder={isFounder} />
    </div>
  )
}

/** Карточка Цитадели телефона: уровень, что нужно, узкое место, что откроется. */
function CitadelCard({ data, isFounder, onOpenCitadel }: { data: CityView; isFounder: boolean; onOpenCitadel: () => void }) {
  const c = data.citadel
  const next = c.nextLevel
  const worst = c.req.reduce<CityView['citadel']['req'][number] | null>((w, q) => (!w || q.days > w.days ? q : w), null)
  const res = (k: string) => data.resources.find((r) => r.key === k)
  const ready = (q: CityView['citadel']['req'][number]) => q.days === 0 || q.pct >= 100
  const bottle = !c.ready && c.bottleneck && worst ? worst : null
  const unl = String(c.unlocks || '').split(/,\s*/).filter(Boolean)
  const bm = /(\d+)\s*строител\S*\s*вместо\s*(\d+)/i.exec(c.unlocks || '') || /(\d+)\s*→\s*(\d+)/.exec(c.unlocks || '')
  const bNext = bm ? Number(bm[1]) : 0, bNow = bm ? Number(bm[2]) : 0
  const more = bm ? unl.filter((x) => !/строител/i.test(x)) : unl.slice(1)
  const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
  return (
    <section aria-labelledby="gc-mcit-h" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 48, height: 48, boxSizing: 'border-box', borderRadius: 14, border: '1px solid var(--gc-gold-line)', background: 'var(--gc-gold-bg)', color: 'var(--gc-gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <LineIcon d={MICON.castle} size={26} w={1.9} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 id="gc-mcit-h" style={{ margin: 0, fontSize: 18, lineHeight: '24px', fontWeight: 600 }}>
            {next ? `Цитадель ур. ${next} «${c.nextName ?? ''}»` : `Цитадель ур. ${c.level} «${c.name}» — построена`}
          </h2>
          <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gc-muted)' }}>
            {next ? `Сейчас ур. ${c.level} «${c.name}» · ${c.ready ? 'можно улучшать' : 'улучшение ' + (worst && worst.days > 0 ? worst.etaText : 'ждёт: ' + (c.bottleneck || '').toLowerCase())}` : `${c.title || 'Своя студия'} открыта`}
          </span>
        </div>
      </div>
      {next && c.req.length > 0 && (
        <ul aria-label={`Что нужно для ур. ${next}`} style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {c.req.map((q) => {
            const s = RES_LINE[q.key], ok = ready(q), isWorst = !ok && worst?.key === q.key
            // v3: золото — штуки (результаты бизнесов), числа видят все; денег нет
            const detail = q.have != null && q.need != null ? `${fmtN(q.have)} из ${fmtN(q.need)}` : ''
            const pct = Math.max(0, Math.min(100, Math.round(Number(q.pct) || 0)))
            return (
              <li key={q.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, lineHeight: '19px' }}>
                  <LineIcon d={s.icon} size={18} w={2.1} color={s.color} />
                  <b style={{ flex: 'none', fontWeight: 600 }}>{q.name}</b>
                  <span style={{ minWidth: 0, fontSize: 13, color: 'var(--gc-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{detail}</span>
                  <b style={{ marginLeft: 'auto', flex: 'none', fontWeight: 700 }}>{pct}%</b>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span aria-hidden="true" style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--gc-track)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', borderRadius: 3, background: s.color, transform: `translateX(${pct - 100}%)` }} />
                  </span>
                  <span style={{ flex: 'none', minWidth: 96, display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, fontSize: 13, lineHeight: '18px', fontWeight: 600, whiteSpace: 'nowrap', color: ok ? 'var(--gc-ok)' : isWorst ? 'var(--gc-late)' : 'var(--gc-muted)' }}>
                    <LineIcon d={ok ? MICON.check : MICON.clock} size={14} w={2.4} />{ok ? 'готово' : q.etaText}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {bottle && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 14, border: '1px solid var(--gc-late-line)', background: 'var(--gc-late-bg)' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: '50%', background: 'var(--gc-late)', color: 'var(--gc-late-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LineIcon d={MICON.hourglass} size={16} w={2.2} />
          </span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: '19px' }}
            {...tip(['Узкое место', `${RES_NEED[bottle.key]}. ${bottle.name}${res(bottle.key)?.what ? ' — ' + res(bottle.key)!.what : ''}${res(bottle.key)?.rateText ? ', сейчас ' + res(bottle.key)!.rateText : ''}.`])}>
            <b style={{ fontWeight: 700 }}>Узкое место:</b> {(c.bottleneck || '').toLowerCase()}
          </span>
        </div>
      )}
      {next && unl.length > 0 && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 14, border: '1px solid var(--gc-gold-line)', background: 'var(--gc-gold-bg)' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: '50%', background: 'var(--gc-gold)', color: 'var(--gc-gold-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LineIcon d={MICON.unlock} size={16} w={2.2} />
          </span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--gc-gold-text)' }}>Что откроется на ур. {next}</span>
            <span style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>
              {bm ? `${bNext} ${plural(bNext, 'строитель', 'строителя', 'строителей')} вместо ${bNow}` : unl[0]}
            </span>
            {bm && (
              <span role="img" aria-label={`Строители: сейчас ${bNow}, станет ${bNext}`} {...tip(['Строители', `До ${bNext} задач в работе одновременно.`])} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {Array.from({ length: Math.min(8, bNext) }, (_, i) => {
                  const isNew = i >= bNow
                  return (
                    <span key={i} style={{ flex: 'none', width: 28, height: 28, boxSizing: 'border-box', borderRadius: 9, border: `1.5px ${isNew ? 'dashed' : 'solid'} ${isNew ? 'var(--gc-gold)' : 'var(--gc-line)'}`, background: isNew ? 'transparent' : 'var(--gc-card)', color: isNew ? 'var(--gc-gold-text)' : 'var(--gc-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <LineIcon d={isNew ? MICON.plus : MICON.hammer} size={15} w={2.2} />
                    </span>
                  )
                })}
              </span>
            )}
            {more.length > 0 && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>Ещё: {more.map(lc).join(', ')}</span>}
          </span>
        </div>
      )}
      <button type="button" onClick={onOpenCitadel}
        style={{ minHeight: 44, borderRadius: 12, border: '1px solid var(--gc-line)', background: 'var(--gc-card-2)', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
        {next ? 'Что нужно и все уровни' : 'Все уровни Цитадели'}
      </button>
    </section>
  )
}

/** «Ваш вклад»: кирпичи недели стеной (кнопки «Сдать задачу» из макета нет — кирпичи приходят из CRM). */
function MyContribution({ house }: { house: CityHouse }) {
  const n = Math.max(0, house.bricksWeek || 0)
  return (
    <section aria-labelledby="gc-mine-h" {...tip('bricks')} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 16, border: '1px solid var(--gc-line)', background: 'var(--gc-card-2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h3 id="gc-mine-h" style={{ margin: 0, flex: 1, fontSize: 15, lineHeight: '20px', fontWeight: 600 }}>Ваш вклад</h3>
        <span style={{ flex: 'none', fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>эта неделя</span>
      </div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: '21px' }}>
        <b style={{ fontWeight: 700, color: 'var(--gc-brick-text)' }}>{fmtN(n)} {plural(n, 'кирпич', 'кирпича', 'кирпичей')}</b>
      </p>
      {n > 0 && (
        <div aria-hidden="true" style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
          {Array.from({ length: Math.min(n, 32) }, (_, i) => (
            <span key={i} style={{ flex: 'none', width: 18, height: 9, borderRadius: 2, background: 'var(--gc-brick)', boxShadow: 'inset 0 -2px 0 rgba(0,0,0,.2)' }} />
          ))}
        </div>
      )}
    </section>
  )
}

const MUK: Record<UtilKey, { icon: string; color: string; card: [string, string] }> = {
  ai: { icon: MICON.bulb, color: 'var(--gc-light-c)', card: ['ИИ подключён', 'нет ИИ'] },
  tg: { icon: MICON.drop, color: 'var(--gc-water-c)', card: ['Telegram есть', 'нет Telegram'] },
  shift: { icon: MICON.flame, color: 'var(--gc-heat)', card: ['смена открыта', 'смена закрыта'] },
  rest: { icon: MICON.leaf, color: 'var(--gc-leaf)', card: ['цветёт', 'завял'] },
}

/** «Ваш дом»: четыре «услуги» и как включить первую недостающую. */
function MyHouse({ house }: { house: CityHouse }) {
  const u = house.util
  const keys: UtilKey[] = ['ai', 'tg', 'shift', 'rest']
  const hours = u.weekHours != null ? Math.round(u.weekHours) : null
  const fix = keys.find((k) => u[k] === false) ?? null
  return (
    <section aria-labelledby="gc-home-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h3 id="gc-home-h" style={{ margin: 0, fontSize: 15, lineHeight: '20px', fontWeight: 600 }}>Ваш дом</h3>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gc-muted)' }}>{u.summary}</span>
      </div>
      <ul aria-label="Коммуналка вашего дома" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
        {keys.map((k) => {
          const v = u[k], off = v === false, s = MUK[k]
          const state = v == null ? 'не сегодня' : v ? s.card[0] : s.card[1] + (k === 'rest' && hours ? ` · ${hours} ч` : '')
          return (
            <li key={k} style={{ minWidth: 0, boxSizing: 'border-box', padding: '8px 4px 7px', borderRadius: 12, border: `1px solid ${off ? 'var(--gc-care-line)' : 'var(--gc-line)'}`, background: off ? 'var(--gc-care-bg)' : 'var(--gc-card-2)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
              <LineIcon d={s.icon} size={20} w={2} color={off || v == null ? 'var(--gc-muted)' : s.color} />
              <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{UTIL_META[k].name}</b>
              <span style={{ fontSize: 12, lineHeight: '15px', color: off ? 'var(--gc-care)' : 'var(--gc-muted)' }}>{state}</span>
            </li>
          )
        })}
      </ul>
      {fix && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 14, border: '1px solid var(--gc-care-line)', background: 'var(--gc-care-bg)' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: '50%', background: 'var(--gc-track)', color: 'var(--gc-leaf)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <LineIcon d={MUK[fix].icon} size={16} w={2.2} />
          </span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}
            {...tip([UTIL_META[fix].name, fix === 'rest'
              ? `За неделю ${hours ?? 'больше 45'} ч. Сад зацветёт, когда неделя будет до 45 ч.`
              : UTIL_META[fix].src])}>
            <b style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{fix === 'rest' ? 'Отдохните' : UTIL_META[fix].fix}</b>
            {fix !== 'rest' && UTIL_META[fix].link && (
              <Link to={UTIL_META[fix].link!.to} style={{ alignSelf: 'flex-start', fontSize: 13, lineHeight: '18px', fontWeight: 600, color: 'var(--gc-accent-text)', textDecoration: 'underline', textUnderlineOffset: 2 }}>{UTIL_META[fix].link!.label}</Link>
            )}
          </span>
        </div>
      )}
    </section>
  )
}
