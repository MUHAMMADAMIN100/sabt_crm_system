// «Игра» v3.1 (владелец 05.12.2026): лист «Своей студии» (Цитадели) — общая цель команды.
// Одна валюта — монеты: Студия растёт от монет всей команды (без денег, сумм, фонда и счетов).
// На экране: уровень, одна полоса до следующего, монеты команды, что откроется, все уровни;
// основателю — его задача уровня и «Улучшить» (только когда всё собрано — сервер проверяет то же).
// Убраны три ресурса, «узкое место» и сроки по каждому ресурсу (аудит A1, A11).
// Лист — GameSheet (справа на компьютере, снизу на телефоне); сам код грузится лениво (GameCityPage).
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ArrowUp, ClipboardCheck } from 'lucide-react'
import Citadel from '@/components/game/Citadel'
import { gameApi, gameKeys } from '@/services/game.api'
import { CountUp } from '@/lib/game/gameMotion'
import type { CitadelView } from '@/types/game'
import { coinsWord, levelCoins, studioOf } from './design/city/cityCoins'
import { CoinGlyph } from './design/city/CityTopBar'
import GameSheet from './rewards/GameSheet'
import { Bar, FOCUS, citadelPct, errorText, fmtN, tip } from './gameUi'

// Средний процент требований — в gameUi (его берут карта и карточка без загрузки окна).
export { citadelPct }

export default function CitadelDialog({ citadel: c, viewer, open, onClose, coins = null }: {
  citadel: CitadelView
  viewer: 'ceo' | 'employee'
  open: boolean
  onClose: () => void
  /** Монеты всей команды (null — сервер ещё не считает). */
  coins?: number | null
}) {
  const qc = useQueryClient()
  const isCeo = viewer === 'ceo'
  const s = studioOf(c)
  const next = s.next

  const upgrade = useMutation({
    mutationFn: () => gameApi.upgradeCitadel(),
    onSuccess: data => {
      qc.setQueryData(gameKeys.city, data)
      qc.invalidateQueries({ queryKey: gameKeys.all, refetchType: 'none' })
      toast.success(`${s.title}: ур. ${data.citadel.level} «${data.citadel.name}»`)
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось улучшить. Обновите страницу и попробуйте ещё раз.')),
  })

  const canUp = isCeo && s.ready
  const left = s.have != null && s.need != null ? Math.max(0, s.need - s.have) : null
  const upNote = !next || canUp ? '' : !isCeo ? 'Улучшает основатель' : left ? `Ещё ${fmtN(left)} ${coinsWord(left)}` : 'Ещё не всё собрано'

  return (
    <GameSheet open={open} onClose={onClose} title={s.title} label={`${s.title}, уровень ${s.level}`}
      head={<span className="text-xs font-semibold text-[color:var(--g-gold-text)]">ур. {s.level}</span>}>
      <div className="flex flex-col gap-4">
        <div aria-hidden="true" className="flex items-end justify-center overflow-hidden rounded-2xl border border-surface-200 dark:border-surface-700"
          style={{ height: 170, background: 'radial-gradient(ellipse 70% 55% at 50% 70%, var(--g-warm), transparent 75%), var(--g-ground)' }}>
          <Citadel level={c.level} wallsPct={next ? s.pct : 100} size={180} night />
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-bold leading-tight">
            {next ? `Ур. ${s.level} «${s.name}» → «${s.nextName ?? ''}»` : `«${s.name}» — построена`}
          </h2>
          {next != null && (
            <>
              <div className="flex items-center gap-3" {...tip(['Монеты команды', 'Каждый зарабатывает монеты своими делами в срок. Все монеты команды вместе строят Студию.'])}>
                <Bar pct={s.pct} height={10} label={`К ур. ${next}: ${s.pct}%`} className="flex-1" />
                <b className="text-base tabular-nums"><CountUp value={s.pct} />%</b>
              </div>
              {s.have != null && s.need != null && (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                  <CoinGlyph size={18} />{fmtN(s.have)} из {fmtN(s.need)}
                </span>
              )}
            </>
          )}
          {coins != null && (s.have == null || !next) && (
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums"
              {...tip(['Монеты команды', 'Все монеты, заработанные командой за сезон.'])}>
              <CoinGlyph size={18} />{fmtN(coins)} {coinsWord(coins)} у команды
            </span>
          )}
        </div>

        {s.unlocks && next != null && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-surface-500 dark:text-surface-400">Откроется на ур. {next}</span>
            <ul className="flex flex-wrap gap-1.5">
              {s.unlocks.split(/,\s*/).filter(Boolean).map(t => (
                <li key={t} className="inline-flex min-h-[28px] items-center rounded-full px-2.5 text-xs font-semibold"
                  style={{ background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>{t}</li>
              ))}
            </ul>
          </div>
        )}

        {isCeo && c.task && next != null && (
          <div className="flex items-start gap-2.5 rounded-xl border border-surface-200 p-3 dark:border-surface-700">
            <ClipboardCheck aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none text-[color:var(--g-accent-text)]" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-xs text-surface-500 dark:text-surface-400">Ваша задача уровня</span>
              <b className="text-sm font-semibold">{c.task}</b>
            </span>
          </div>
        )}

        {next != null && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => upgrade.mutate()} disabled={!canUp || upgrade.isPending}
              aria-describedby={upNote ? 'g-cit-upnote' : undefined}
              {...(canUp ? tip(['Улучшить', 'Всей команде придёт сообщение.']) : {})}
              className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-[15px] font-semibold disabled:cursor-not-allowed ${FOCUS}`}
              style={canUp
                ? { background: 'var(--g-gold)', color: 'var(--g-gold-ink)' }
                : { background: 'rgb(var(--surf-700) / .6)', color: 'rgb(var(--surf-300))' }}>
              <ArrowUp aria-hidden="true" className="h-5 w-5" />
              {upgrade.isPending ? 'Улучшаем…' : `Улучшить до ур. ${next}`}
            </button>
            {upNote && <span id="g-cit-upnote" className="text-sm text-surface-500 dark:text-surface-400">{upNote}</span>}
          </div>
        )}

        <section aria-labelledby="g-cit-levels" className="flex min-w-0 flex-col gap-2.5">
          <h3 id="g-cit-levels" className="text-sm font-semibold">Все уровни</h3>
          <ol className="flex flex-col">
            {c.levels.map((l, i) => {
              const isNext = l.level === next
              const need = levelCoins(l)
              const nextDone = c.levels[i + 1]?.done
              return (
                <li key={l.level} aria-current={l.current ? 'step' : undefined} className="relative flex gap-2.5 pb-3 last:pb-0">
                  {i < c.levels.length - 1 && (
                    <span aria-hidden="true" className="absolute bottom-0 left-[14px] top-[30px] w-0.5"
                      style={{ background: l.done && nextDone ? 'var(--g-gold)' : 'rgb(var(--surf-700))' }} />
                  )}
                  <span aria-hidden="true" className="relative z-[1] flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full border-2 text-[13px] font-bold"
                    style={{
                      background: l.done ? 'var(--g-gold)' : 'rgb(var(--surf-800))',
                      color: l.done ? 'var(--g-gold-ink)' : isNext ? 'var(--g-gold-text)' : 'rgb(var(--surf-400))',
                      borderColor: l.done || isNext ? 'var(--g-gold)' : 'rgb(var(--surf-700))',
                    }}>{l.level}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-surface-500 dark:text-surface-400">
                    <b className="text-sm font-semibold text-surface-900 dark:text-surface-50">
                      <span className="sr-only">Уровень {l.level}: </span>{l.name}{' '}
                      {(l.current || l.done || isNext) && (
                        <span className="text-xs font-semibold" style={{ color: l.current ? 'var(--g-gold-text)' : l.done ? 'var(--g-ok)' : 'var(--g-accent-text)' }}>
                          {l.current ? 'сейчас' : l.done ? 'построено' : 'следующий'}
                        </span>
                      )}
                    </b>
                    {need != null && need > 0 && (
                      <span className="inline-flex items-center gap-1 tabular-nums"><CoinGlyph size={13} />{fmtN(need)} {coinsWord(need)}</span>
                    )}
                    {l.unlocks && <span className="text-surface-800 dark:text-surface-100">{l.unlocks}</span>}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      </div>
    </GameSheet>
  )
}
