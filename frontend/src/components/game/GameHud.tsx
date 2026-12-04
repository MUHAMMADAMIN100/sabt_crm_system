/**
 * «Игра» v3.1 (05.12.2026, владелец: «под картой ничего — всё лишнее поверх карты»).
 *
 * GameHud — слои поверх карты: topLeft, topRight, bottom (и необязательный center).
 * Корень — absolute inset-0 поверх контейнера карты (у контейнера должен быть position: relative),
 * сам не ловит касания (pointer-events: none) — карту можно таскать «сквозь» HUD; касания ловят
 * только прямые дети слотов (pointer-events: auto). Отступы учитывают safe-area телефона
 * (снизу — var(--game-hud-pb): оболочка ставит 0, когда под картой её нижние вкладки).
 *
 * GameBar — то, что страница кладёт в правую часть верхней панели оболочки игры (монеты, сундук дня).
 * Рисуется порталом в слот GameShell; вне оболочки (или пока слот не готов) — ничего не рисует,
 * если не передан fallback.
 *
 * useInGameShell() — страница внутри оболочки (тогда свои вкладки GameTabs не нужны).
 * Контекст оболочки живёт здесь (лёгкий модуль), GameShell только даёт значение.
 */
import { createContext, useContext, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface GameShellContextValue {
  /** Узел справа в верхней панели оболочки — сюда GameBar рисует монеты/сундук. */
  barEl: HTMLElement | null
  /** Узел в панели оболочки для управления сценой (GameStage: формат, actions, «на весь экран»). */
  stageEl: HTMLElement | null
}

export const GameShellContext = createContext<GameShellContextValue | null>(null)

/** Страница открыта внутри полноэкранной оболочки игры. */
export function useInGameShell(): boolean {
  return useContext(GameShellContext) !== null
}

/** Монеты, сундук дня и т. п. — в правую часть верхней панели оболочки. Коротко: 1–2 чипа. */
export function GameBar({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const ctx = useContext(GameShellContext)
  if (!ctx?.barEl) return <>{fallback}</>
  return createPortal(children, ctx.barEl)
}

export interface GameHudProps {
  /** Сверху слева: название, переключатель формата, фильтр. */
  topLeft?: ReactNode
  /** Сверху справа: колокольчик, «Заявки», кнопки действий. */
  topRight?: ReactNode
  /** Снизу по центру: панель действий, подсказка-полоса, свёрнутый список. */
  bottom?: ReactNode
  /** По центру (редко): пустое состояние, «Загрузка…». */
  center?: ReactNode
  className?: string
  style?: CSSProperties
}

// Слот не ловит касания, его прямые дети — ловят.
const SLOT = 'pointer-events-none absolute flex gap-2 [&>*]:pointer-events-auto'
const PAD_X = 'max(8px, env(safe-area-inset-left))'
const PAD_R = 'max(8px, env(safe-area-inset-right))'

export default function GameHud({ topLeft, topRight, bottom, center, className, style }: GameHudProps) {
  return (
    <div data-game-hud="" className={`pointer-events-none absolute inset-0 z-20 ${className ?? ''}`} style={style}>
      {topLeft != null && topLeft !== false && (
        <div className={`${SLOT} left-0 top-2 max-w-[calc(100%-16px)] flex-wrap items-start`} style={{ paddingLeft: PAD_X }}>
          {topLeft}
        </div>
      )}
      {topRight != null && topRight !== false && (
        <div className={`${SLOT} right-0 top-2 flex-wrap items-start justify-end`} style={{ paddingRight: PAD_R }}>
          {topRight}
        </div>
      )}
      {center != null && center !== false && (
        <div className={`${SLOT} inset-0 items-center justify-center`}>
          {center}
        </div>
      )}
      {bottom != null && bottom !== false && (
        <div className={`${SLOT} inset-x-0 bottom-2 flex-wrap items-end justify-center`}
          style={{ paddingLeft: PAD_X, paddingRight: PAD_R, paddingBottom: 'var(--game-hud-pb, env(safe-area-inset-bottom))' }}>
          {bottom}
        </div>
      )}
    </div>
  )
}
