// «Мой город» — формат «Список» (04.12.2026, владелец: «чтобы чётче было понятно всё»):
// мои проекты и сделки строками — название, сделано (у сделки — этаж воронки), % и состояние.
// Название открывает окно над строкой (если страница передала onHouse).
import type { House } from '@/types/game'
import { houseColor, houseNums, stateColor } from './TownMap'
import { Bar, FOCUS } from './gameUi'

export default function MyTownList({ houses, onHouse }: {
  houses: House[]
  onHouse?: (id: string, el: HTMLElement) => void
}) {
  if (!houses.length) {
    return <p className="card text-sm text-surface-500 dark:text-surface-400">Проектов пока нет — дом появится, когда вас добавят в проект или сделку.</p>
  }
  return (
    <ul aria-label="Мои проекты и сделки" className="m-0 flex list-none flex-col overflow-hidden rounded-xl border border-surface-200 bg-surface-50 p-0 dark:border-surface-700 dark:bg-surface-800">
      {houses.map((h, i) => {
        const n = houseNums(h)
        return (
          <li key={h.id} className="flex flex-col gap-1 border-t border-surface-200 px-3 py-2 text-[13px] first:border-t-0 dark:border-surface-700">
            <span className="flex min-w-0 items-center gap-2">
              <i aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-sm" style={{ background: houseColor(i) }} />
              {onHouse ? (
                <button type="button" onClick={e => onHouse(h.id, e.currentTarget)}
                  className={`min-w-0 truncate rounded text-left font-semibold text-surface-900 hover:underline dark:text-surface-50 ${FOCUS}`}>
                  {h.name}
                </button>
              ) : (
                <b className="min-w-0 truncate font-semibold text-surface-900 dark:text-surface-50">{h.name}</b>
              )}
              <span className="ml-auto flex-none whitespace-nowrap tabular-nums text-surface-500 dark:text-surface-400">
                <b className="text-surface-900 dark:text-surface-50">{n.num}</b>{n.rest}
              </span>
              <b className="w-10 flex-none text-right tabular-nums text-surface-900 dark:text-surface-50">{h.pct}%</b>
            </span>
            <Bar pct={h.pct} color={houseColor(i)} height={5} label={`${h.name}: ${h.pct}%`} />
            <span className="truncate text-xs font-semibold" style={{ color: stateColor(h) }}>{h.stateText}</span>
          </li>
        )
      })}
    </ul>
  )
}
