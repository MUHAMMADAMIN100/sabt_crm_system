/**
 * «Игра» (04.12.2026): земля города бизнеса — перенос из макета Town.dc.html (svg под картой):
 * плиты по краю, ромб земли с градиентом, сетка, кварталы пунктиром, пруд и дороги в три слоя
 * (бордюр 26, полотно 18, разметка 1.6 пунктиром). Здания, людей и вывески кладёт страница
 * поверх, в тех же координатах доски BOARD_W × BOARD_H (точки — iso() из lib/game/iso).
 */
import { memo, useId, useMemo, type CSSProperties } from 'react'
import type { Town } from '@/types/game'
import {
  BOARD_H, BOARD_W, GROUND_COLORS, TOWN_H, TOWN_W,
  groundGeometry, iso, townDistricts, townRoads,
  type DistrictArea, type GroundPoint,
} from '@/lib/game/iso'
import '@/lib/game/motion.css'

export interface IsoGroundProps {
  /** Город целиком: дороги и кварталы посчитаются сами (можно переопределить ниже). */
  town?: Pick<Town, 'buildings' | 'roads' | 'districts'>
  /** d дорог (townRoads(town).d или своя сборка из roadPath). */
  roads?: string
  /** Кварталы (townDistricts(town)); рисуются первые четыре. */
  districts?: DistrictArea[]
  /** Центр пруда в координатах земли; null/не задан — без пруда. */
  pond?: GroundPoint | null
  /** Ночь — цвета тёмной темы (в CRM тёмная тема всегда, по умолчанию true). */
  night?: boolean
  /** Размер земли в координатах земли (по умолчанию 1264×740, как в макете). */
  width?: number
  height?: number
  className?: string
  style?: CSSProperties
}

// Плавность (04.12.2026): React.memo — земля не перерисовывается, пока не сменились пропсы.
function IsoGround({
  town, roads, districts, pond = null, night = true, width = TOWN_W, height = TOWN_H, className, style,
}: IsoGroundProps) {
  // id градиента уникален на странице (две карты рядом не делят заливку); двоеточия из useId — не для url(#…)
  const gid = 'game-ground-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const K = night ? GROUND_COLORS.night : GROUND_COLORS.day
  const geo = useMemo(() => groundGeometry(width, height), [width, height])
  const roadD = useMemo(() => roads ?? (town ? townRoads(town).d : 'M0 0'), [roads, town])
  const dz = useMemo(() => districts ?? (town ? townDistricts(town, width, height) : []), [districts, town, width, height])
  const pondP = useMemo(() => (pond ? iso(pond.x, pond.y) : null), [pond])

  return (
    <svg
      aria-hidden="true"
      width={BOARD_W}
      height={BOARD_H}
      viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
      className={className}
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', ...style }}
    >
      <defs>
        <radialGradient id={gid} cx="50%" cy="46%" r="62%">
          <stop offset="0%" stopColor={K.ground2} />
          <stop offset="100%" stopColor={K.ground} />
        </radialGradient>
      </defs>
      <polygon points={geo.slabL} fill={K.slabL} />
      <polygon points={geo.slabR} fill={K.slabR} />
      <polygon points={geo.ground} fill={`url(#${gid})`} stroke={K.dzLine} strokeWidth={1} />
      <path d={geo.grid} fill="none" stroke={K.tile} strokeWidth={1} />
      {dz.slice(0, 4).map((d) => (
        <path
          key={d.index}
          d={d.path}
          fill={K.dz[d.index % 4]}
          stroke={K.dzLine}
          strokeWidth={1.5}
          strokeDasharray="7 7"
        />
      ))}
      {pondP && (
        <>
          <ellipse cx={pondP.X} cy={pondP.Y} rx={72} ry={37} fill={K.waterRim} />
          <ellipse cx={pondP.X} cy={pondP.Y} rx={67} ry={33} fill={K.water} />
        </>
      )}
      <path d={roadD} fill="none" stroke={K.curb} strokeWidth={26} strokeLinecap="round" strokeLinejoin="round" />
      <path d={roadD} fill="none" stroke={K.road} strokeWidth={18} strokeLinecap="round" strokeLinejoin="round" />
      <path d={roadD} fill="none" stroke={K.roadLine} strokeWidth={1.6} strokeDasharray="8 10" strokeLinecap="round" />
    </svg>
  )
}

export default memo(IsoGround)
