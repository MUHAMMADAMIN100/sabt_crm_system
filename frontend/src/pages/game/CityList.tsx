// «Главный город» — формат «Список» (04.12.2026, владелец: «чтобы чётче было понятно всё»):
// люди клана строками — имя (только имя) со статусом по «Сменам», кирпичи за неделю
// (вклад в Цитадель) и коммуналка дома. Имя открывает окно над строкой (если страница
// передала onHouse). На телефоне — строки без прокрутки вбок.
// v3 (05.12.2026, п.8): в «Сейчас» — ещё и чем занят (задача в работе; себе и основателю — название).
import PresenceDot from '@/components/game/PresenceDot'
import type { CityView } from '@/types/game'
import { activityOf, doingText } from './design/city/cityActivity'
import { FOCUS, fmtN, plural } from './gameUi'

const GRID = 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_90px_minmax(0,1.2fr)]'

export default function CityList({ city, onHouse }: {
  city: CityView
  onHouse?: (userId: string, el: HTMLElement) => void
}) {
  const houses = city.houses
  if (!houses.length) {
    return <p className="card text-sm text-surface-500 dark:text-surface-400">Домов пока нет</p>
  }
  return (
    <div className="overflow-hidden rounded-xl border border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800">
      <div aria-hidden="true" className={`hidden gap-3 bg-surface-100 px-3 py-2 text-xs font-semibold text-surface-500 dark:bg-surface-700/40 dark:text-surface-400 md:grid ${GRID}`}>
        <span>Кто</span><span>Сейчас</span><span className="text-right">Кирпичи</span><span>Коммуналка</span>
      </div>
      <ul aria-label="Люди клана" className="m-0 flex list-none flex-col p-0">
        {houses.map(h => {
          const name = h.isMe ? 'Вы' : h.name
          return (
            <li key={h.userId}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-surface-200 px-3 py-2 text-[13px] first:border-t-0 dark:border-surface-700 ${GRID}`}>
              <span className="min-w-0">
                {onHouse ? (
                  <button type="button" onClick={e => onHouse(h.userId, e.currentTarget)}
                    className={`max-w-full truncate rounded text-left font-semibold text-surface-900 hover:underline dark:text-surface-50 ${FOCUS}`}>
                    {name}
                  </button>
                ) : (
                  <b className="block truncate font-semibold text-surface-900 dark:text-surface-50">{name}</b>
                )}
              </span>
              <span className="flex min-w-0 flex-col items-end gap-0.5 justify-self-end md:items-start md:justify-self-stretch">
                <PresenceDot presence={h.presence} word />
                {(() => {
                  const a = activityOf(h)
                  const t = a.state === 'work' ? doingText(a) : null
                  return t ? <span className="max-w-full truncate text-xs text-surface-500 dark:text-surface-400">{t}</span> : null
                })()}
              </span>
              <span className="text-xs text-surface-500 dark:text-surface-400 md:text-right md:text-[13px]">
                <b className="tabular-nums" style={{ color: 'var(--g-brick)' }}>{fmtN(h.bricksWeek)}</b>{' '}
                <span className="md:hidden">{plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')} за неделю</span>
              </span>
              <span className="min-w-0 truncate text-xs md:text-[13px]"
                style={{ color: h.util.summary === 'всё подключено' ? 'var(--g-ok)' : 'rgb(var(--surf-400))' }}>
                {h.util.summary}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
