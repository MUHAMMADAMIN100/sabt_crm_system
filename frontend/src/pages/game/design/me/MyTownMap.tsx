/**
 * «Мой город» v3 (05.12.2026, владелец п.2, п.6): окно карты своего города — одно на все режимы.
 * v3.1: игра всегда на весь экран — используются 'desk-full' (компьютер) и 'phone-full' (телефон);
 * goals / owned — дома целей и купленные здания вокруг своего дома (MyTownScene).
 * - 'desk'       — обычный экран компьютера: сцена вписана по ширине окна, высота — по сцене;
 * - 'desk-full'  — полный экран компьютера: окно на всю высоту, панель «Задачи и награды» слоем поверх;
 *                  «как было» — вся сцена в видимой части (без панели), центр — свой дом;
 * - 'phone-full' — полный экран телефона: та же большая сцена, «как было» — «заполнить» (0.62–1.3),
 *                  центр — свой дом; лист снизу не закрывает объект (insets).
 * Вид запоминается отдельно для каждого режима (game:view:me:design / …:full / …:m-full).
 * Двигается только transform (usePanZoom), без перерисовки React во время жеста.
 */
import { useMemo, useRef, type CSSProperties, type MutableRefObject, type ReactNode } from 'react'
import type { SideInsets } from '@/components/game/StageSide'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { MyGameView } from '@/types/game'
import { useFitScale } from '../../gameUi'
import MyTownScene, { SCENE_H, SCENE_W, homeCenter, mapGoals, type SceneExtras } from './MyTownScene'
import type { PickFn, PickKind } from './meLogic'

export type MyMapMode = 'desk' | 'desk-full' | 'phone-full'

const KEY: Record<MyMapMode, string> = {
  desk: 'game:view:me:design',
  'desk-full': 'game:view:me:design:full',
  'phone-full': 'game:view:me:m-full',
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export default function MyTownMap({ data, onPick, selected, mode, insets, children, zoomClassName, zoomStyle, goals, owned }: SceneExtras & {
  data: MyGameView
  onPick: PickFn
  selected: { kind: PickKind; id: string } | null | undefined
  mode: MyMapMode
  /** Сколько окна закрыто панелью или листом (StageSide → useInsetsRef). */
  insets?: MutableRefObject<SideInsets>
  /** Поверх карты, не двигается (главный ход, подпись). */
  children?: ReactNode
  zoomClassName?: string
  zoomStyle?: CSSProperties
}) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const full = mode !== 'desk'
  // Компьютер: сцена 976×694 вписана по ширине окна (не мельче 0,62). Телефон в полном экране — масштаб 1,
  // дальше «как было» сам выбирает «заполнить».
  const { scale: fitS } = useFitScale(vp, SCENE_W, 0.62)
  const scale = mode === 'phone-full' ? 1 : fitS
  const nExtras = mapGoals(goals).length + Math.min(8, owned?.length ?? 0)
  const home = useMemo(() => homeCenter(data, nExtras), [data, nExtras])
  const pz = usePanZoom(vp, layer, {
    storageKey: KEY[mode],
    bounds: () => ({ x: 0, y: 0, w: SCENE_W * scale, h: SCENE_H * scale }),
    insets: insets ? () => insets.current : undefined,
    fitZoom: full ? () => {
      const el = vp.current
      if (!el) return 1
      const i = insets?.current
      const w = el.clientWidth - (i ? i.left + i.right : 0), h = el.clientHeight - (i ? i.top + i.bottom : 0)
      const W = SCENE_W * scale, H = SCENE_H * scale
      if (!(w > 0) || !(h > 0)) return 1
      // телефон — «заполнить» (подписи не мельче 0,62), компьютер — вся сцена в видимой части
      return mode === 'phone-full' ? clamp(Math.max(w / W, h / H) * 0.9, 0.62, 1.3) : clamp(Math.min(w / W, h / H), 0.6, 1.3)
    } : undefined,
    fitCenter: full ? () => ({ x: home.x * scale, y: home.y * scale }) : undefined,
  })
  return (
    <div ref={vp} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта моего города. ${PZ_HINT}`}
      className={['gm-map g-pz', full ? 'gm-map--full' : ''].filter(Boolean).join(' ')}
      style={full ? undefined : { height: Math.round(SCENE_H * scale) }}>
      <div ref={layer} className="g-pz-layer">
        <div style={{ position: 'absolute', left: 0, top: 0, width: SCENE_W, height: SCENE_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          <MyTownScene data={data} onPick={onPick} selected={selected} goals={goals} owned={owned} />
        </div>
      </div>
      {children}
      <PanZoomControls api={pz} className={zoomClassName} style={zoomStyle} />
    </div>
  )
}
