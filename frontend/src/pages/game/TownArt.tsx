// «Игра» (04.12.2026): мелкие рисунки «Моего города» — перенос из макета
// EmployeeTown.dc.html: Цитадель на горизонте (citadelArt(pct): строится
// только по проценту, суммы сотруднику не нужны), фонтан из сундука и
// пустое место под украшение. Всё декоративное (aria-hidden).
// Плавность (04.12.2026): рисунки в React.memo, геометрия — в useMemo; облака над картами.
import { memo, useMemo } from 'react'
import { prefersReducedMotion } from '@/lib/game/gameMotion'
import '@/lib/game/motion.css'

const P = (x: number, y: number) => Math.round(x * 10) / 10 + ' ' + Math.round(y * 10) / 10
const quad = (pts: [number, number][]) => 'M' + pts.map(q => P(q[0], q[1])).join(' L') + ' Z'

/** Цитадель на горизонте: коробка 240×170, остров с центром 120,128. */
export function horizonCitadelArt(pct: number) {
  const f = Math.max(0.12, Math.min(1, (Number(pct) || 0) / 100))
  const tower = (cx: number, cy: number, a: number, H: number) => {
    const b = a / 2, h = H * f
    return {
      l: quad([[cx - a, cy], [cx, cy + b], [cx, cy + b - h], [cx - a, cy - h]]),
      r: quad([[cx, cy + b], [cx + a, cy], [cx + a, cy - h], [cx, cy + b - h]]),
      t: quad([[cx - a, cy - h], [cx, cy - b - h], [cx + a, cy - h], [cx, cy + b - h]]),
      g: h < H ? 'M' + P(cx - a, cy - h) + ' L' + P(cx - a, cy - H) + ' M' + P(cx, cy + b - h) + ' L' + P(cx, cy + b - H) + ' M' + P(cx + a, cy - h) + ' L' + P(cx + a, cy - H)
        + ' M' + P(cx - a, cy - H) + ' L' + P(cx, cy - b - H) + ' L' + P(cx + a, cy - H) + ' L' + P(cx, cy + b - H) + ' Z' : '',
      top: cy - H, topBuilt: cy - h,
    }
  }
  const keep = tower(120, 122, 32, 66), tl = tower(66, 128, 14, 88), tr = tower(174, 128, 14, 88)
  const cone = (T: { top: number }, cx: number, a: number) => 'M' + P(cx - a - 2, T.top) + ' L' + P(cx, T.top - 24) + ' L' + P(cx + a + 2, T.top) + ' '
  const ghost = keep.g + ' ' + tl.g + ' ' + tr.g + ' ' + cone(tl, 66, 14) + cone(tr, 174, 14) + 'M120 ' + (keep.top - 16) + ' V' + (keep.top - 44) + ' M120 ' + (keep.top - 44) + ' l16 6 l-16 6'
  const kb = keep.topBuilt
  const scaf = 'M84 ' + (kb + 30) + ' V' + (kb - 14) + ' M120 ' + (kb + 46) + ' V' + (kb - 6) + ' M156 ' + (kb + 30) + ' V' + (kb - 14)
    + ' M84 ' + (kb - 6) + ' L120 ' + (kb + 12) + ' L156 ' + (kb - 6) + ' M84 ' + (kb + 10) + ' L120 ' + (kb + 28) + ' L156 ' + (kb + 10)
  const wallH = 18 * Math.max(0.5, f)
  const walls = quad([[78, 128], [102, 136], [102, 136 - wallH], [78, 128 - wallH]]) + ' ' + quad([[138, 136], [162, 128], [162, 128 - wallH], [138, 136 - wallH]])
  return {
    keepL: keep.l, keepR: keep.r, keepT: keep.t, tlL: tl.l, tlR: tl.r, tlT: tl.t, trL: tr.l, trR: tr.r, trT: tr.t,
    walls, ghost, scaf, done: f >= 1,
    crane: 'M198 130 V34 M201 130 V34 M198 118 L201 110 M198 100 L201 92 M198 82 L201 74 M198 64 L201 56 M198 46 L201 40 M150 34 H214 M150 38 H201',
    hook: 'M160 38 V' + (kb - 2),
    pole: 'M120 ' + (kb - 4) + ' V' + (kb - 26),
    flag: 'M120 ' + (kb - 26) + ' l14 4.5 l-14 4.5 Z',
  }
}

export const HorizonCitadel = memo(function HorizonCitadel({ pct, size = 240 }: { pct: number; size?: number }) {
  const a = useMemo(() => horizonCitadelArt(pct), [pct])
  const stone = '#5A6680', stoneD = '#424C62', top = '#7A879F'
  return (
    <svg aria-hidden="true" width={size} height={Math.round(size * 170 / 240)} viewBox="0 0 240 170" style={{ display: 'block', overflow: 'visible' }}>
      <ellipse cx="120" cy="134" rx="118" ry="34" fill="var(--g-sea-hi)" />
      <path d="M8 130 L120 166 L232 130 L232 138 L120 174 L8 138 Z" fill="#0F151E" />
      <path d="M8 130 L120 94 L232 130 L120 166 Z" fill="var(--g-ground-2)" stroke="#243044" strokeWidth={2} />
      <path d={a.walls} fill={stoneD} />
      <path d={a.tlL} fill={stone} /><path d={a.tlR} fill={stoneD} /><path d={a.tlT} fill={top} />
      <path d={a.keepL} fill={stone} /><path d={a.keepR} fill={stoneD} /><path d={a.keepT} fill={top} />
      <path d={a.trL} fill={stone} /><path d={a.trR} fill={stoneD} /><path d={a.trT} fill={top} />
      <path d={a.ghost} fill="none" stroke="rgba(203,213,225,.42)" strokeWidth={1.3} strokeDasharray="3 3" />
      {!a.done && <path d={a.scaf} fill="none" stroke="#B08A55" strokeWidth={2} strokeLinecap="round" />}
      {!a.done && <path d={a.crane} fill="none" stroke="#F59E0B" strokeWidth={1.6} strokeLinecap="round" />}
      {!a.done && <path d={a.hook} fill="none" stroke="#4B5568" strokeWidth={1.2} />}
      <path d={a.pole} fill="none" stroke="#4B5568" strokeWidth={1.6} />
      <path className="flag" d={a.flag} fill="var(--g-gold)" />
    </svg>
  )
})

/** Фонтан из сундука (коробка 120×80). */
export const Fountain = memo(function Fountain({ size = 120 }: { size?: number }) {
  const stone = '#4B5563', stoneD = '#374151', water = '#3B82F6'
  return (
    <svg aria-hidden="true" width={size} height={Math.round(size * 80 / 120)} viewBox="0 0 120 80" style={{ display: 'block', overflow: 'visible' }}>
      <ellipse cx="60" cy="64" rx="54" ry="18" fill="var(--g-tree-shadow)" />
      <path d="M12 56 A48 21 0 0 0 108 56 V63 A48 21 0 0 1 12 63 Z" fill={stoneD} />
      <ellipse cx="60" cy="56" rx="48" ry="21" fill={stone} />
      <ellipse cx="60" cy="55" rx="40" ry="16" fill={water} />
      <ellipse cx="52" cy="52" rx="15" ry="4.5" fill="#FFFFFF" opacity={0.2} />
      <rect x="55" y="26" width="10" height="28" fill={stone} />
      <rect x="60" y="26" width="5" height="28" fill={stoneD} />
      <path d="M44 26 A16 6 0 0 0 76 26 V29 A16 6 0 0 1 44 29 Z" fill={stoneD} />
      <ellipse cx="60" cy="26" rx="16" ry="6" fill={stone} />
      <ellipse cx="60" cy="25.5" rx="12" ry="4" fill={water} />
      <path className="water" d="M60 24 V6 M60 8 Q50 8 46 22 M60 8 Q70 8 74 22 M58 14 Q46 20 44 28 M62 14 Q74 20 76 28" fill="none" stroke="#BFDBFE" strokeWidth={2} strokeLinecap="round" />
      <path d="M22 50 a2 2 0 1 1 0.1 0 Z M98 50 a2 2 0 1 1 0.1 0 Z M34 66 a2 2 0 1 1 0.1 0 Z M86 66 a2 2 0 1 1 0.1 0 Z" fill="#F9A8D4" />
    </svg>
  )
})

/** Пустое место под украшение (коробка 120×80). */
export const EmptyLot = memo(function EmptyLot({ size = 120 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={Math.round(size * 80 / 120)} viewBox="0 0 120 80" style={{ display: 'block', overflow: 'visible' }}>
      <ellipse cx="60" cy="56" rx="46" ry="20" fill="rgba(255,255,255,.04)" stroke="rgb(var(--surf-400))" strokeWidth={1.5} strokeDasharray="5 5" />
      <path d="M60 44 v10 M55 49 h10" fill="none" stroke="rgb(var(--surf-400))" strokeWidth={2} strokeLinecap="round" />
    </svg>
  )
})

/**
 * Облако с тенью над картой (04.12.2026, «больше жизни, без мельтешения»): слой во всю ширину
 * доски медленно едет слева направо (класс cloud — 90 с, slow — 130 с). Движется только transform,
 * слой на GPU (will-change в motion.css); тень — заранее нарисованные эллипсы, без filter.
 * Облако начинает и заканчивает путь за краем доски. При «меньше движения» облаков нет.
 */
export const Cloud = memo(function Cloud({ boardW, top, slow = false, delay = 0, zIndex = 5000 }: {
  /** Ширина доски карты (облако проходит её целиком). */
  boardW: number
  /** Высота над доской, px в координатах доски. */
  top: number
  /** Медленное облако (130 с вместо 90). */
  slow?: boolean
  /** Сдвиг фазы, с (отрицательный — облако уже в пути при открытии страницы). */
  delay?: number
  zIndex?: number
}) {
  if (prefersReducedMotion()) return null
  return (
    <div aria-hidden="true" className={slow ? 'cloud cloud-2' : 'cloud'}
      style={{ position: 'absolute', left: 0, top, width: boardW, height: 160, pointerEvents: 'none', zIndex, animationDelay: `${delay}s` }}>
      <svg width="170" height="160" viewBox="0 0 170 160" style={{ position: 'absolute', left: -80, top: 0, overflow: 'visible' }}>
        <g opacity={0.12} fill="var(--g-cloud-shadow)">
          <ellipse cx="98" cy="136" rx="58" ry="14" />
          <ellipse cx="126" cy="131" rx="32" ry="11" />
        </g>
        <g opacity={0.1} fill="var(--g-cloud)">
          <ellipse cx="60" cy="34" rx="38" ry="17" />
          <ellipse cx="95" cy="25" rx="30" ry="20" />
          <ellipse cx="124" cy="36" rx="30" ry="15" />
          <ellipse cx="86" cy="42" rx="56" ry="12" />
        </g>
      </svg>
    </div>
  )
})
