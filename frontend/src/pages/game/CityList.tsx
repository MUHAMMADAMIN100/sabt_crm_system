// «Главный город» — формат «Список» (04.12.2026, владелец: «чтобы чётче было понятно всё»):
// люди строками — имя (только имя), статус по «Сменам» и чем занят сейчас (задача в работе;
// название — себе и основателю). Имя открывает окно над строкой (если страница передала onHouse).
// v3.1 (05.12.2026): без кирпичей и «коммуналки» (одна валюта — монеты, коммуналка — не для игры);
// справа — дом: уровень и дома развития, если сервер их отдаёт. На телефоне — без прокрутки вбок.
// Чужим (не себе и не основателю) отпуск и больничный — «отдыхает», как в окне человека.
import PresenceDot from '@/components/game/PresenceDot'
import type { CityView } from '@/types/game'
import { activityOf, doingText } from './design/city/cityActivity'
import { houseExtra, houseExtraText } from './design/city/cityCoins'
import { FOCUS } from './gameUi'

const GRID = 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)]'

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
        <span>Кто</span><span>Сейчас</span><span>Дом</span>
      </div>
      <ul aria-label="Люди" className="m-0 flex list-none flex-col p-0">
        {houses.map(h => {
          const name = h.isMe ? 'Вы' : h.name
          const a = activityOf(h)
          const t = a.state === 'work' ? doingText(a) : null
          const home = houseExtraText(houseExtra(h))
          return (
            <li key={h.userId}
              className={`grid min-h-[44px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-surface-200 px-3 py-2 text-[13px] first:border-t-0 dark:border-surface-700 ${GRID}`}>
              <span className="min-w-0">
                {onHouse ? (
                  <button type="button" onClick={e => onHouse(h.userId, e.currentTarget)}
                    className={`min-h-[36px] max-w-full truncate rounded text-left font-semibold text-surface-900 hover:underline dark:text-surface-50 ${FOCUS}`}>
                    {name}
                  </button>
                ) : (
                  <b className="block truncate font-semibold text-surface-900 dark:text-surface-50">{name}</b>
                )}
              </span>
              <span className="flex min-w-0 flex-col items-end gap-0.5 justify-self-end md:items-start md:justify-self-stretch">
                <PresenceDot presence={h.presence} word vague={!h.isMe && city.viewer !== 'ceo'} />
                {t && <span className="max-w-full truncate text-xs text-surface-500 dark:text-surface-400">{t}</span>}
              </span>
              <span className="col-span-2 min-w-0 truncate text-xs text-surface-500 dark:text-surface-400 md:col-span-1 md:text-[13px]">
                {home}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
