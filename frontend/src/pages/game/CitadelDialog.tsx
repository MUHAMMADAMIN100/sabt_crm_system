// «Игра» v3.1 (владелец 05.12.2026): лист «Своей студии» (Цитадели) — общая цель команды.
// Одна валюта — монеты: Студия растёт от монет всей команды (без денег, сумм, фонда и счетов).
// На экране: уровень, одна полоса до следующего, монеты команды, что откроется, все уровни;
// основателю — его задача уровня и «Улучшить» (только когда всё собрано — сервер проверяет то же).
// Сотруднику кнопки «Улучшить» нет (тесты v3.1: серая кнопка и «Улучшает основатель» на экране) —
// это сказано в подсказке полосы.
// Основателю — «Изменить» у «Все уровни»: сколько монет команды нужно каждому уровню и его задача
// уровня (PUT /game/settings, levels). Пороги по умолчанию — оценка, основатель правит под темп команды.
// Убраны три ресурса, «узкое место» и сроки по каждому ресурсу (аудит A1, A11).
// Лист — GameSheet (справа на компьютере, снизу на телефоне); сам код грузится лениво (GameCityPage).
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ArrowUp, ClipboardCheck, Pencil } from 'lucide-react'
import Citadel from '@/components/game/Citadel'
import { gameApi, gameKeys, type GameSettingsBody } from '@/services/game.api'
import { CountUp } from '@/lib/game/gameMotion'
import type { CitadelLevel, CitadelView } from '@/types/game'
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
  const upNote = !isCeo || !next || canUp ? '' : left ? `Ещё ${fmtN(left)} ${coinsWord(left)}` : 'Ещё не всё собрано'
  const [editing, setEditing] = useState(false)
  // лист закрыли — правка уровней сбрасывается (лист живёт и после закрытия)
  useEffect(() => { if (!open) setEditing(false) }, [open])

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
              <div className="flex items-center gap-3" {...tip(['Монеты команды', `Каждый зарабатывает монеты своими делами в срок. Все монеты команды вместе строят Студию.${isCeo ? '' : ' Когда всё собрано, Студию улучшает основатель.'}`])}>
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

        {isCeo && next != null && (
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
          <div className="flex items-center justify-between gap-2">
            <h3 id="g-cit-levels" className="text-sm font-semibold">Все уровни</h3>
            {isCeo && !editing && c.levels.length >= 2 && (
              <button type="button" onClick={() => setEditing(true)}
                {...tip(['Уровни Студии', 'Сколько монет команды нужно каждому уровню и ваша задача уровня.'])}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-primary-600 hover:bg-surface-100 dark:text-primary-300 dark:hover:bg-surface-700/40 lg:min-h-[32px] ${FOCUS}`}>
                <Pencil aria-hidden="true" className="h-4 w-4" />Изменить
              </button>
            )}
          </div>
          {isCeo && editing && <LevelsEditor levels={c.levels} onDone={() => setEditing(false)} />}
          {!editing && (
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
          )}
        </section>
      </div>
    </GameSheet>
  )
}

/** Уровень для PUT /game/settings (levels) — то, что проверяет сервер (validateCitadelLevels). */
interface LevelInput { level: number; name: string; need: { coins: number }; task: string | null; unlocks: string }

const MAX_COINS = 10_000_000
const INPUT = `min-h-[44px] w-full rounded-lg border border-surface-300 bg-white px-2.5 text-sm text-surface-900 dark:border-surface-600 dark:bg-surface-900 dark:text-surface-50 lg:min-h-[36px] ${FOCUS}`

/**
 * Основатель меняет уровни Студии: монеты команды для каждого уровня и свою задачу уровня.
 * Название и «что открывает» — как были. Монет у уровня — не меньше, чем у предыдущего.
 */
function LevelsEditor({ levels, onDone }: { levels: CitadelLevel[]; onDone: () => void }) {
  const qc = useQueryClient()
  const [rows, setRows] = useState(() => levels.map(l => ({ l, coins: String(levelCoins(l) ?? 0), task: l.task ?? '' })))
  const set = (i: number, patch: Partial<{ coins: string; task: string }>) =>
    setRows(r => r.map((x, k) => (k === i ? { ...x, ...patch } : x)))

  const save = useMutation({
    mutationFn: (body: GameSettingsBody & { levels: LevelInput[] }) => gameApi.saveSettings(body),
    onSuccess: data => {
      qc.setQueryData(gameKeys.city, data)
      qc.invalidateQueries({ queryKey: gameKeys.all, refetchType: 'none' })
      toast.success('Уровни Студии сохранены')
      onDone()
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось сохранить уровни. Попробуйте ещё раз.')),
  })

  const submit = () => {
    let prev = -1
    const out: LevelInput[] = []
    for (const { l, coins, task } of rows) {
      const n = Number(coins.replace(/\s/g, ''))
      if (!coins.trim() || !Number.isInteger(n) || n < 0 || n > MAX_COINS) {
        toast.error(`Ур. ${l.level}: монеты — целое число от 0 до ${fmtN(MAX_COINS)}`)
        return
      }
      if (n < prev) {
        toast.error(`Ур. ${l.level}: монет не меньше, чем у ур. ${l.level - 1}`)
        return
      }
      prev = n
      out.push({ level: l.level, name: l.name, need: { coins: n }, task: task.trim().slice(0, 200) || null, unlocks: l.unlocks ?? '' })
    }
    const body: GameSettingsBody & { levels: LevelInput[] } = { levels: out }
    save.mutate(body)
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); submit() }} aria-label="Уровни Студии">
      <ol className="flex flex-col gap-3">
        {rows.map(({ l, coins, task }, i) => (
          <li key={l.level} className="flex flex-col gap-1.5 rounded-xl border border-surface-200 p-2.5 dark:border-surface-700">
            <b className="text-sm font-semibold">Ур. {l.level} «{l.name}»</b>
            <div className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-2">
              <label className="flex min-w-0 items-center gap-1.5">
                <CoinGlyph size={16} />
                <input type="text" inputMode="numeric" value={coins} onChange={e => set(i, { coins: e.target.value })}
                  aria-label={`Ур. ${l.level}: монет команды`} className={`${INPUT} tabular-nums`} />
              </label>
              <input type="text" value={task} maxLength={200} onChange={e => set(i, { task: e.target.value })}
                placeholder="Ваша задача уровня" aria-label={`Ур. ${l.level}: ваша задача уровня`} className={INPUT} />
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={save.isPending}
          className={`inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-semibold disabled:opacity-60 ${FOCUS}`}
          style={{ background: 'var(--g-gold)', color: 'var(--g-gold-ink)' }}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
        <button type="button" onClick={onDone} disabled={save.isPending}
          className={`inline-flex min-h-[44px] items-center rounded-xl border border-surface-300 px-4 text-sm font-semibold text-surface-700 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700/60 ${FOCUS}`}>
          Отмена
        </button>
      </div>
    </form>
  )
}
