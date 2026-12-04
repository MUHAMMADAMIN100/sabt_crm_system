// «Игра» (04.12.2026): окно Цитадели «Своя студия» — по макету MainCity
// (mc-dlg): что нужно для следующего уровня, узкое место, задача основателя,
// что откроется, все уровни. «Улучшить» — только основателю и только когда
// всё собрано (сервер проверяет то же). Суммы золота — только если пришли
// (сотруднику сервер отдаёт null). Родной <dialog>: фокус, Esc и затемнение
// даёт браузер.
//
// Скорость (04.12.2026): само окно грузится лениво (GameCityPage — lazy), форма фонда
// внутри — тоже лениво, по кнопке «Настроить фонд». Окно появляется плавно (g-dialog в
// motion.css), процент готовности докручивается при смене.
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ArrowUp, ClipboardCheck, Settings2, AlertTriangle, X } from 'lucide-react'
import Citadel from '@/components/game/Citadel'
import { gameApi, gameKeys } from '@/services/game.api'
import { money, monthLabel } from '@/pages/finance/finlib'
import { CountUp } from '@/lib/game/gameMotion'
import type { CitadelView } from '@/types/game'
import { Bar, FOCUS, RES_COLOR, ResourceIcon, citadelPct, errorText, fmtN, plural } from './gameUi'

// Средний процент требований — в gameUi (его берут карта и карточка без загрузки окна).
export { citadelPct }

const loadFundForm = () => import('./FundSettingsForm')
const FundSettingsForm = lazy(loadFundForm)

/** Почему тормозит — человеческим языком по ключу узкого места. */
function neckKey(c: CitadelView): 'gold' | 'bricks' | 'crystals' | null {
  const q = c.req.find(r => r.name === c.bottleneck)
  return q ? q.key : null
}
const NECK: Record<'gold' | 'bricks' | 'crystals', string> = {
  gold: 'золото — нужны взносы в фонд',
  bricks: 'кирпичи — закрывайте задачи в срок',
  crystals: 'кристаллы — нужны выигранные сделки',
}

export default function CitadelDialog({ citadel: c, viewer, open, onClose }: {
  citadel: CitadelView
  viewer: 'ceo' | 'employee'
  open: boolean
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const qc = useQueryClient()
  const [settings, setSettings] = useState(false)
  const isCeo = viewer === 'ceo'

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      // jsdom и старые браузеры без showModal — просто показываем.
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  const upgrade = useMutation({
    mutationFn: () => gameApi.upgradeCitadel(),
    onSuccess: data => {
      qc.setQueryData(gameKeys.city, data)
      qc.invalidateQueries({ queryKey: gameKeys.all, refetchType: 'none' })
      toast.success(`Цитадель улучшена до ур. ${data.citadel.level} «${data.citadel.name}»`)
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось улучшить Цитадель. Обновите страницу и попробуйте ещё раз.')),
  })

  const next = c.nextLevel
  const pct = citadelPct(c)
  const nk = neckKey(c)
  const canUp = isCeo && c.ready && !!next
  const bricksPct = c.req.find(r => r.key === 'bricks')?.pct ?? 100
  const lacking = c.req.filter(q => q.days > 0).map(q => {
    if (q.key === 'gold') return q.have != null && q.need != null ? `${money(q.need - q.have)} золота` : 'золото'
    if (q.have == null || q.need == null) return q.name.toLowerCase()
    const n = q.need - q.have
    return `${fmtN(n)} ${q.key === 'bricks' ? plural(n, 'кирпич', 'кирпича', 'кирпичей') : plural(n, 'кристалл', 'кристалла', 'кристаллов')}`
  })
  const upNote = !next ? '' : canUp ? 'Всем в клане придёт сообщение'
    : !isCeo ? (c.ready ? 'Всё собрано — улучшает основатель' : 'Улучшает основатель, когда всё собрано')
    : lacking.length ? `Ещё нужно: ${lacking.join(', ')}` : 'Ещё не всё собрано'

  return (
    <dialog
      ref={ref}
      className="g-dialog"
      aria-labelledby="g-cit-title"
      onClose={onClose}
    >
      {open && (
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">
            <div aria-hidden="true" className="hidden flex-none items-end justify-center overflow-hidden rounded-2xl border border-surface-200 dark:border-surface-700 sm:flex"
              style={{ width: 200, height: 180, background: 'radial-gradient(ellipse 70% 55% at 50% 70%, var(--g-warm), transparent 75%), var(--g-ground)' }}>
              <Citadel level={c.level} wallsPct={bricksPct} size={190} night />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-xs font-semibold text-[color:var(--g-gold-text)]">
                    Цитадель «{c.title}» · сейчас ур. {c.level} «{c.name}»
                  </span>
                  <h2 id="g-cit-title" className="text-xl font-bold leading-tight sm:text-2xl">
                    {next ? `Улучшение до ур. ${next} «${c.nextName}»` : 'Цитадель построена'}
                  </h2>
                </div>
                <button type="button" autoFocus onClick={onClose} aria-label="Закрыть окно Цитадели"
                  className={`btn-ghost min-h-[44px] min-w-[44px] px-2 ${FOCUS}`}>
                  <X aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
              <p className="text-sm text-surface-500 dark:text-surface-400">
                {next
                  ? `Общая цель компании — ${c.title.toLowerCase()}. Золото — взносы в фонд, кирпичи — задачи в срок, кристаллы — выигранные сделки.${isCeo ? '' : ' Суммы фонда видит основатель.'}`
                  : 'Своя студия открыта. Спасибо всему клану!'}
              </p>
              {next && (
                <>
                  <div className="flex items-center gap-3">
                    <Bar pct={pct} height={10} label={`Готовность к ур. ${next}: ${pct}%`} className="flex-1" />
                    <b className="text-base tabular-nums"><CountUp value={pct} />%</b>
                  </div>
                  <span className="text-sm font-semibold" style={{ color: c.ready ? 'var(--g-ok)' : 'var(--g-late)' }}>
                    {c.ready ? 'Всё собрано — можно улучшать' : c.etaText}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_290px]">
            <div className="flex min-w-0 flex-col gap-3">
              {next && c.req.length > 0 && (
                <section aria-labelledby="g-cit-req" className="flex flex-col gap-2">
                  <h3 id="g-cit-req" className="text-sm font-semibold">Что нужно для ур. {next}</h3>
                  <ul className="flex flex-col gap-2">
                    {c.req.map(q => {
                      const ready = q.days === 0
                      const neck = !ready && q.name === c.bottleneck
                      const nums = q.have != null && q.need != null
                        ? (q.key === 'gold' ? `${money(q.have)} из ${money(q.need)}` : `${fmtN(q.have)} из ${fmtN(q.need)}`)
                        : `${q.pct}% собрано`
                      return (
                        <li key={q.key} className="grid grid-cols-[30px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-xl bg-surface-100 p-2.5 dark:bg-surface-700/50 sm:grid-cols-[30px_minmax(0,1fr)_auto]"
                          style={{ boxShadow: `inset 3px 0 0 ${ready ? 'var(--g-ok)' : neck ? 'var(--g-late)' : 'transparent'}` }}>
                          <ResourceIcon kind={q.key} size={28} />
                          <span className="flex min-w-0 flex-col gap-1">
                            <span className="flex flex-wrap items-baseline gap-x-2">
                              <b className="text-sm font-semibold">{q.name}</b>
                              <span className="text-sm tabular-nums text-surface-500 dark:text-surface-400">{nums}</span>
                            </span>
                            <Bar pct={q.pct} color={RES_COLOR[q.key]} label={`${q.name}: ${q.pct}%`} height={7} />
                          </span>
                          <span className="col-start-2 flex items-center gap-2 sm:col-start-auto sm:flex-col sm:items-end sm:gap-0.5">
                            <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold"
                              style={{
                                background: ready ? 'var(--g-ok-soft)' : neck ? 'var(--g-late-soft)' : 'rgb(var(--surf-800) / .6)',
                                color: ready ? 'var(--g-ok)' : neck ? 'var(--g-late)' : 'inherit',
                              }}>
                              {ready ? 'готово' : q.etaText}
                            </span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              {next && !c.ready && c.bottleneck && (
                <div className="flex flex-col gap-1.5 rounded-2xl border-[1.5px] p-3" style={{ borderColor: 'var(--g-late-line)', background: 'var(--g-late-soft)' }}>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--g-late)]">
                    <AlertTriangle aria-hidden="true" className="h-4 w-4" />Что тормозит
                  </span>
                  <b className="text-[15px] font-bold">Узкое место: {nk ? NECK[nk] : c.bottleneck.toLowerCase()}</b>
                </div>
              )}

              {c.task && (
                <div className="flex items-start gap-2.5 rounded-xl border border-surface-200 p-3 dark:border-surface-700">
                  <ClipboardCheck aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none text-[color:var(--g-accent-text)]" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs text-surface-500 dark:text-surface-400">Задача основателя</span>
                    <b className="text-sm font-semibold">{c.task}</b>
                  </span>
                </div>
              )}

              {c.unlocks && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-surface-500 dark:text-surface-400">Что откроется всем на ур. {next ?? c.level}</span>
                  <ul className="flex flex-wrap gap-1.5">
                    {c.unlocks.split(', ').map(t => (
                      <li key={t} className="inline-flex h-7 items-center rounded-full px-2.5 text-xs font-semibold"
                        style={{ background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}

              {isCeo && c.fund && (
                <section aria-labelledby="g-cit-fund" className="flex flex-col gap-1.5 rounded-xl border p-3" style={{ borderColor: 'var(--g-gold-line)' }}>
                  <h3 id="g-cit-fund" className="text-sm font-semibold">Фонд: «{c.fund.accountName}»</h3>
                  <p className="text-sm">
                    Накоплено <b className="tabular-nums">{money(c.fund.saved)}</b> из <b className="tabular-nums">{money(c.fund.need)}</b>,
                    осталось <b className="tabular-nums">{money(c.fund.left)}</b>.
                  </p>
                  {c.fund.months.length > 0 && (
                    <ul aria-label="Взносы по месяцам" className="flex flex-wrap gap-1.5">
                      {c.fund.months.map(m => (
                        <li key={m.ym} className="rounded-lg bg-surface-100 px-2 py-1 text-xs dark:bg-surface-700/50">
                          за {monthLabel(m.ym)} — <b className="tabular-nums">{money(m.amount)}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                  {c.fund.etaPlan && <span className="text-xs text-surface-500 dark:text-surface-400">{c.fund.etaPlan}</span>}
                </section>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {next ? (
                  <button
                    type="button"
                    onClick={() => upgrade.mutate()}
                    disabled={!canUp || upgrade.isPending}
                    aria-describedby="g-cit-upnote"
                    className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 text-[15px] font-semibold disabled:cursor-not-allowed ${FOCUS}`}
                    style={canUp
                      ? { background: 'var(--g-gold)', color: 'var(--g-gold-ink)' }
                      : { background: 'rgb(var(--surf-700) / .6)', color: 'rgb(var(--surf-300))' }}
                  >
                    <ArrowUp aria-hidden="true" className="h-5 w-5" />
                    {upgrade.isPending ? 'Улучшаем…' : `Улучшить до ур. ${next}`}
                  </button>
                ) : (
                  <span className="inline-flex min-h-[46px] items-center rounded-xl px-5 text-[15px] font-semibold"
                    style={{ background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>Построено</span>
                )}
                {upNote && <span id="g-cit-upnote" className="text-sm text-surface-500 dark:text-surface-400">{upNote}</span>}
              </div>

              {isCeo && (
                <div className="flex flex-col gap-3 border-t border-surface-200 pt-3 dark:border-surface-700">
                  <button type="button" onClick={() => setSettings(v => !v)} aria-expanded={settings}
                    onPointerEnter={() => { void loadFundForm() }} onFocus={() => { void loadFundForm() }}
                    className={`btn-ghost min-h-[44px] self-start ${FOCUS}`}>
                    <Settings2 aria-hidden="true" className="h-4 w-4" />
                    {settings ? 'Скрыть настройки фонда' : 'Настроить фонд'}
                  </button>
                  {settings && (
                    <Suspense fallback={<div role="status" aria-label="Загружаем настройки фонда" className="skeleton h-[188px]" />}>
                      <div className="g-appear">
                        <FundSettingsForm accountName={c.fund?.accountName} need={c.fund?.need} onSaved={() => setSettings(false)} />
                      </div>
                    </Suspense>
                  )}
                </div>
              )}
            </div>

            <section aria-labelledby="g-cit-levels" className="flex min-w-0 flex-col gap-2.5">
              <h3 id="g-cit-levels" className="text-sm font-semibold">Все уровни Цитадели</h3>
              <ol className="flex flex-col">
                {c.levels.map((l, i) => {
                  const isNext = l.level === next
                  const nd = l.need
                  const parts: string[] = []
                  if (nd.gold != null && nd.gold > 0) parts.push(`золото ${money(nd.gold)}`)
                  if (nd.bricks > 0) parts.push(`${fmtN(nd.bricks)} ${plural(nd.bricks, 'кирпич', 'кирпича', 'кирпичей')}`)
                  if (nd.crystals > 0) parts.push(`${fmtN(nd.crystals)} ${plural(nd.crystals, 'кристалл', 'кристалла', 'кристаллов')}`)
                  const needText = parts.length ? parts.join(', ') : 'без требований'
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
                        <span>{needText}{nd.gold == null && l.level > 1 ? ' и золото — сумму видит основатель' : ''}</span>
                        {l.unlocks && <span className="text-surface-800 dark:text-surface-100">{l.unlocks}</span>}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </section>
          </div>
        </div>
      )}
    </dialog>
  )
}
