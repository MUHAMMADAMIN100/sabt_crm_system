// «Игра» (04.12.2026): дом человека с «коммуналкой» — перенос houseArt() из
// макета MainCity.dc.html (коробка 96×80, «ноги» дома в точке 48,60).
// Свет в окнах = ИИ, вода в колодце = Telegram, дым из трубы = смена,
// сад в цвету = без переработок. Рисунок декоративный (aria-hidden):
// смысл подписывает кнопка или карточка рядом.
// Плавность (04.12.2026): React.memo — домов на карте десятки, рисуем заново только при смене пропсов.
import { memo } from 'react'
import '@/lib/game/motion.css'

export interface UtilityHouseProps {
  /** Цвет крыши — цвет рубашки человека. */
  roof?: string
  light: boolean
  water: boolean
  /** Смена открыта — дым из трубы. */
  heat: boolean
  garden: boolean
  /** В отпуске — ставни закрыты, окна тёмные. */
  away?: boolean
  night?: boolean
  /** Ширина в px (высота = ширина·80/96). По умолчанию 96. */
  size?: number
  /** Без площадки под домом (для карточек). */
  noPad?: boolean
}

const r1 = (v: number) => Math.round(v * 10) / 10
const J = (p: number, q: number, z = 0): [number, number] => [48 + (p - q), 60 + (p + q) * 0.5 - z]
const pt = (a: [number, number]) => r1(a[0]) + ' ' + r1(a[1])
const JP = (list: [number, number, number][]) => 'M' + list.map(a => pt(J(a[0], a[1], a[2]))).join(' L') + ' Z'
const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a: string, b: string, t: number) => {
  const A = rgb(a), B = rgb(b)
  return '#' + [0, 1, 2].map(i => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join('')
}

const A0 = 13, H = 17, RZ = 30, O2 = 15
const D = {
  pad: JP([[-24, -24, 0], [24, -24, 0], [24, 24, 0], [-24, 24, 0]]),
  wallR: JP([[A0, -A0, 0], [A0, A0, 0], [A0, A0, H], [A0, 0, RZ - 1], [A0, -A0, H]]),
  wallL: JP([[-A0, A0, 0], [A0, A0, 0], [A0, A0, H], [-A0, A0, H]]),
  door: JP([[-9, A0, 0], [-4, A0, 0], [-4, A0, 10], [-9, A0, 10]]),
  win: JP([[1, A0, 5], [7, A0, 5], [7, A0, 11], [1, A0, 11]]) + ' ' + JP([[A0, -10, 3], [A0, -5, 3], [A0, -5, 9], [A0, -10, 9]]),
  shut: 'M' + pt(J(4, A0, 5)) + ' L' + pt(J(4, A0, 11)) + ' M' + pt(J(A0, -6, 5)) + ' L' + pt(J(A0, -6, 11)),
  roofB: JP([[-O2, 0, RZ], [O2, 0, RZ], [O2, -O2, H - 1], [-O2, -O2, H - 1]]),
  chL: JP([[4, -6, 20], [8, -6, 20], [8, -6, 34], [4, -6, 34]]),
  chR: JP([[8, -10, 20], [8, -6, 20], [8, -6, 34], [8, -10, 34]]),
  chT: JP([[4, -10, 34], [8, -10, 34], [8, -6, 34], [4, -6, 34]]),
  roofF: JP([[-O2, O2, H - 1], [O2, O2, H - 1], [O2, 0, RZ], [-O2, 0, RZ]]),
  ridge: 'M' + pt(J(-O2, 0, RZ)) + ' L' + pt(J(O2, 0, RZ)),
  wellBody: 'M6 64 V69 A7 3.4 0 0 0 20 69 V64 Z',
  wellTop: 'M6 64 A7 3.4 0 1 0 20 64 A7 3.4 0 1 0 6 64 Z',
  wellIn: 'M8.2 64.1 A4.8 2.2 0 1 0 17.8 64.1 A4.8 2.2 0 1 0 8.2 64.1 Z',
  wellPost: 'M7 64 V51.5 M19 64 V51.5 M13 50 V58',
  wellRoof: 'M4.5 52.5 L13 46.5 L21.5 52.5 Z',
  soil: 'M72 72 L84 66 L96 72 L84 78 Z',
  bush: 'M73.6 71 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0 Z M82.6 66.4 a3.8 3.8 0 1 0 7.6 0 a3.8 3.8 0 1 0 -7.6 0 Z M85.4 74.2 a3.4 3.4 0 1 0 6.8 0 a3.4 3.4 0 1 0 -6.8 0 Z',
  bloom: 'M76.4 68.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M87.4 73 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 Z',
  bloom2: 'M85.2 64.6 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 Z M79.6 72.6 a1.1 1.1 0 1 0 2.2 0 a1.1 1.1 0 1 0 -2.2 0 Z',
  stem: 'M76 75 l-1.6 -4 M86.4 70 l1.8 -3.4 M88.6 77 l1.4 -3',
}

function UtilityHouse({
  roof: roofIn, light, water, heat, garden, away = false, night = true, size = 96, noPad = false,
}: UtilityHouseProps) {
  const roof = /^#[0-9a-fA-F]{6}$/.test(roofIn || '') ? (roofIn as string) : '#60A5FA'
  const lit = light && !away
  const c = {
    wallL: night ? '#D9D1C2' : '#F2ECE1', wallR: night ? '#A99F8D' : '#CFC6B6',
    win: away ? '#7A5A3A' : lit ? '#FCD34D' : (night ? '#2A3140' : '#8FA3B8'),
    roofB: mix(roof, '#000000', 0.32), ridge: mix(roof, '#FFFFFF', 0.35),
    stone: night ? '#A3A9B2' : '#C3C8CE', stoneD: night ? '#7A808A' : '#9AA0A8',
    wellIn: water ? '#5CC3F0' : '#6B5440', soil: night ? '#3A2E24' : '#8A6A4A',
    bush: garden ? (night ? '#2F8A40' : '#4CAF5A') : (night ? '#6E6440' : '#A89868'),
    stem: night ? '#8C7B4F' : '#7A6A40',
  }
  const smoke = heat && !away
  return (
    <svg aria-hidden="true" width={size} height={Math.round(size * 80 / 96)} viewBox="0 0 96 80" style={{ display: 'block', overflow: 'visible' }}>
      {!noPad && <path d={D.pad} fill="var(--g-pad)" stroke="var(--g-pad-line)" strokeWidth={1} />}
      <ellipse cx="49" cy="63" rx="30" ry="12" fill="#000000" opacity={night ? 0.26 : 0.12} />
      <path d={D.wallR} fill={c.wallR} />
      <path d={D.wallL} fill={c.wallL} />
      <path d={D.door} fill="#5A3E2B" />
      {lit && <path d={D.win} fill="none" stroke="#FCD34D" strokeWidth={4} strokeLinejoin="round" opacity={night ? 0.32 : 0.2} />}
      <path className={lit ? 'win-flicker' : undefined} d={D.win} fill={c.win} />
      {away && <path d={D.shut} fill="none" stroke="#4A3626" strokeWidth={1} />}
      <path d={D.roofB} fill={c.roofB} />
      <path d={D.chL} fill="#8A6A55" />
      <path d={D.chR} fill="#6E5242" />
      <path d={D.chT} fill="#A07E66" />
      <path d={D.roofF} fill={roof} />
      <path d={D.ridge} fill="none" stroke={c.ridge} strokeWidth={1.4} strokeLinecap="round" />
      <path d={D.wellBody} fill={c.stoneD} />
      <path d={D.wellTop} fill={c.stone} />
      <path className={water ? 'water' : undefined} d={D.wellIn} fill={c.wellIn} />
      <path d={D.wellPost} fill="none" stroke="#7A5A3A" strokeWidth={1.4} strokeLinecap="round" />
      <path d={D.wellRoof} fill={c.roofB} />
      <path d={D.soil} fill={c.soil} />
      <path d={D.bush} fill={c.bush} />
      {garden ? (
        <>
          <path d={D.bloom} fill="#F9A8D4" />
          <path d={D.bloom2} fill="#FDE68A" />
        </>
      ) : (
        <path d={D.stem} fill="none" stroke={c.stem} strokeWidth={1.2} strokeLinecap="round" />
      )}
      {smoke && (
        <>
          <circle className="smoke" cx="62" cy="21" r="3.4" fill="var(--g-smoke)" />
          <circle className="smoke smoke-2" cx="62.5" cy="20.5" r="3.4" fill="var(--g-smoke)" />
          <circle className="smoke smoke-3" cx="61.5" cy="21" r="3.4" fill="var(--g-smoke)" />
        </>
      )}
    </svg>
  )
}

export default memo(UtilityHouse)
