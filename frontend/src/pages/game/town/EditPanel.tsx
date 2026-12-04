// «Настройка здания» (04.12.2026, GAME_SPEC §5): основатель меняет название,
// план, источник цифры, вид, место и дороги. Всё идёт в черновик мира и
// сохраняется одной кнопкой «Сохранить изменения» (PUT /game/world).
// «Сделано» основатель пишет только у source=manual — у остальных цифру
// подставляет CRM, поле только для чтения.
//
// v3 (05.12.2026, п.12, п.15): та же панель — «Этап» в редакторе схемы. Проверка полей: имя 1–40,
// единица до 12 символов и не деньги (с., сомони, $ — нельзя), план — целое ≥ 0. Вид цифры:
// «счётчик» (сделано из плана) или «уровни» (дом-продукт, только с ручной цифрой).
// Источника «Выручка» больше нет — вместо него «Оплатили (клиентов)».
import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Route, Trash2, X } from 'lucide-react'
import type { BuildingSource, Town, TownBuilding } from '@/types/game'
import Building from '@/components/game/Building'
import {
  BUILDING_COLORS, BUILDING_KINDS, DIRECTION_OPTIONS, SOURCE_OPTIONS, UNIT_OPTIONS, kindInfo, num, sourceNeedsDirection,
  sourceType, stageError,
} from './townLib'
import { tip } from '@/lib/game/tips'
import { radioKeyDown, rovingTab } from './townUi'
import { Hint } from '../gameUi'

interface Props {
  town: Town
  b: TownBuilding
  /** Сохранённая на сервере версия здания — «сделано» из CRM берём оттуда. */
  saved: TownBuilding | null
  onPatch: (fields: Partial<TownBuilding>) => void
  onSource: (type: BuildingSource['type']) => void
  onMove: (dx: number, dy: number) => void
  onRoadStart: () => void
  onRoadRemove: (otherId: string) => void
  onRemove: () => void
  onClose: () => void
}

/** Поле-число: пока человек печатает, держим строку; в черновик — число. */
function NumField({ id, value, onChange, label }: { id: string; value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      aria-label={label}
      className="gm-field text-base font-bold"
      value={text ?? String(value)}
      onChange={e => { setText(e.target.value); onChange(num(e.target.value)) }}
      onBlur={() => setText(null)}
    />
  )
}

export default function EditPanel({ town, b, saved, onPatch, onSource, onMove, onRoadStart, onRoadRemove, onRemove, onClose }: Props) {
  const [confirmRemove, setConfirmRemove] = useState(false)
  const manual = b.source.type === 'manual'
  const fromCrmChanged = !manual && saved && (saved.source.type !== b.source.type || saved.source.direction !== b.source.direction)
  const roads = town.roads
    .filter(r => r[0] === b.id || r[1] === b.id)
    .map(r => (r[0] === b.id ? r[1] : r[0]))
    .map(id => town.buildings.find(x => x.id === id))
    .filter((x): x is TownBuilding => !!x)
  const ids = (s: string) => `gm-edit-${b.id}-${s}`
  const nameErr = stageError({ name: b.name })
  const unitErr = stageError({ unit: b.unit })
  const level = b.mode === 'level'
  const badCls = 'border-[var(--late)]'

  return (
    <aside aria-label="Настройка здания" className="gm-panel-in flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-4 shadow-[0_16px_40px_rgba(0,0,0,.38)]">
      <div className="flex items-center gap-2">
        <h2 className="m-0 flex-1 text-[15px] font-semibold leading-5">Настройка здания</h2>
        <button type="button" onClick={onClose} aria-label="Закрыть настройку" className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--card-2)] lg:h-8 lg:w-8">
          <X size={16} aria-hidden />
        </button>
      </div>

      <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]" htmlFor={ids('name')}>
        Название
        <input id={ids('name')} type="text" className={`gm-field text-[15px] font-semibold ${nameErr ? badCls : ''}`} value={b.name}
          maxLength={60} aria-invalid={nameErr ? true : undefined} aria-describedby={nameErr ? ids('name-err') : undefined}
          onChange={e => onPatch({ name: e.target.value })} />
        {nameErr && <span id={ids('name-err')} role="alert" className="text-xs font-semibold text-[var(--late)]">{nameErr.text}</span>}
      </label>

      <section aria-label="Цифры" className="flex flex-col gap-2.5">
        <h3 className="m-0 text-sm font-semibold">Цифры месяца</h3>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
            <label htmlFor={ids('fact')}>Сделано</label>
            {manual ? (
              <NumField id={ids('fact')} label="Сделано" value={num(b.fact)} onChange={n => onPatch({ fact: n })} />
            ) : (
              <input id={ids('fact')} type="text" readOnly aria-readonly="true" aria-describedby={ids('fact-note')}
                className="gm-field text-base font-bold" value={String(num(saved?.fact ?? b.fact))} />
            )}
          </div>
          <div className="flex flex-col gap-1.5 text-xs text-[var(--muted)]">
            <label htmlFor={ids('plan')}>План</label>
            <NumField id={ids('plan')} label="План" value={num(b.plan)} onChange={n => onPatch({ plan: Math.max(0, Math.round(n)) })} />
          </div>
        </div>
        {!manual && (
          <p id={ids('fact-note')} className="m-0 self-start text-xs leading-4 text-[var(--muted)]"
            {...tip(['Из CRM', fromCrmChanged ? 'Пересчитается после сохранения.' : 'Цифру считает CRM — вписывать не нужно.'])}>
            из CRM
          </p>
        )}
        <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]" htmlFor={ids('unit')}>
          Подпись единиц
          <input id={ids('unit')} type="text" className={`gm-field ${unitErr ? badCls : ''}`} value={b.unit} placeholder="например, роликов"
            list={ids('units')} maxLength={20} aria-invalid={unitErr ? true : undefined} aria-describedby={unitErr ? ids('unit-err') : undefined}
            onChange={e => onPatch({ unit: e.target.value })} />
          <datalist id={ids('units')}>{UNIT_OPTIONS.map(u => <option key={u} value={u} />)}</datalist>
          {unitErr && <span id={ids('unit-err')} role="alert" className="text-xs font-semibold text-[var(--late)]">{unitErr.text}</span>}
        </label>
        <div className={sourceNeedsDirection(b.source.type) ? 'grid grid-cols-[minmax(0,1fr)_120px] gap-2.5' : 'grid'}>
          <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]" htmlFor={ids('src')}>
            Откуда цифра
            <select id={ids('src')} className="gm-field" value={sourceType(b.source.type)}
              onChange={e => {
                const t = e.target.value as BuildingSource['type']
                onSource(t)
                // дом-продукт (уровни) — только с ручной цифрой
                if (t !== 'manual' && level) onPatch({ mode: undefined })
              }}>
              {SOURCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {sourceNeedsDirection(b.source.type) && (
            <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]" htmlFor={ids('dir')}>
              Направление
              <select id={ids('dir')} className="gm-field" value={b.source.direction ?? 'smm'}
                onChange={e => onPatch({ source: { type: sourceType(b.source.type), direction: e.target.value as 'smm' | 'development' } })}>
                {DIRECTION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
        </div>
        <div role="radiogroup" aria-label="Вид цифры" className="grid grid-cols-2 gap-1.5">
          {([['count', 'Счётчик', 'Сделано из плана: штуки за месяц.'], ['level', 'Уровни', 'Дом-продукт: каждое подтверждённое улучшение — новый уровень. Только с ручной цифрой.']] as const).map(([v, label, text], i) => {
            const on = (v === 'level') === level
            const off = v === 'level' && !manual
            return (
              <button key={v} type="button" role="radio" aria-checked={on} disabled={off}
                tabIndex={on ? 0 : -1}
                onKeyDown={e => radioKeyDown(e, i, 2, n => { if (n === 1 && !manual) return; onPatch({ mode: n === 1 ? 'level' : undefined }) })}
                onClick={() => onPatch({ mode: v === 'level' ? 'level' : undefined })}
                {...tip([label, off ? 'Сначала выберите «Вручную» в «Откуда цифра».' : text])}
                className="h-11 rounded-[10px] border-[1.5px] text-[13px] font-semibold disabled:opacity-50 lg:h-9"
                style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--card-2)' : 'transparent' }}>
                {label}
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label="Вид здания" className="flex flex-col gap-2.5">
        <h3 className="m-0 text-sm font-semibold">Вид здания</h3>
        <div role="radiogroup" aria-label="Тип здания" className="grid grid-cols-5 gap-1.5">
          {BUILDING_KINDS.map((k, i) => {
            const on = b.type === k.kind
            return (
              <button key={k.kind} type="button" role="radio" aria-checked={on} onClick={() => onPatch({ type: k.kind })}
                tabIndex={rovingTab(on, i, BUILDING_KINDS.some(x => x.kind === b.type))}
                onKeyDown={e => radioKeyDown(e, i, BUILDING_KINDS.length, n => onPatch({ type: BUILDING_KINDS[n].kind }))}
                aria-label={`${k.name} — ${k.what}`} {...tip([k.name, k.what])}
                className="flex h-14 items-end justify-center overflow-hidden rounded-[10px] border-[1.5px] pb-1"
                style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--ground)' : 'transparent' }}>
                <Building kind={k.kind} color={b.color} level={2} lit size={40} label={k.name} />
              </button>
            )
          })}
        </div>
        <span className="text-xs text-[var(--muted)]">{kindInfo(b.type).name} — {kindInfo(b.type).what}</span>
        <div role="radiogroup" aria-label="Цвет здания" className="flex flex-wrap gap-2">
          {BUILDING_COLORS.map(([hex, label], i) => {
            const on = b.color.toUpperCase() === hex
            return (
              <button key={hex} type="button" role="radio" aria-checked={on} aria-label={label} {...tip(label)}
                tabIndex={rovingTab(on, i, BUILDING_COLORS.some(c => c[0] === b.color.toUpperCase()))}
                onKeyDown={e => radioKeyDown(e, i, BUILDING_COLORS.length, n => onPatch({ color: BUILDING_COLORS[n][0] }))}
                onClick={() => onPatch({ color: hex })}
                className="h-11 w-11 rounded-full border-2 p-1 lg:h-8 lg:w-8"
                style={{ borderColor: on ? 'var(--text)' : 'transparent' }}>
                <span aria-hidden className="block h-full w-full rounded-full" style={{ background: hex }} />
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label="Место и дороги" className="flex flex-col gap-2.5">
        <h3 className="m-0 text-sm font-semibold">Место и дороги</h3>
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[var(--muted)]"><Hint text="Перетащите здание на карте или сдвиньте кнопками" /></span>
          <div role="group" aria-label="Сдвинуть здание" className="grid grid-cols-4 gap-1">
            {([
              ['Сдвинуть влево', -16, 0, ArrowLeft], ['Сдвинуть вверх', 0, -16, ArrowUp],
              ['Сдвинуть вниз', 0, 16, ArrowDown], ['Сдвинуть вправо', 16, 0, ArrowRight],
            ] as const).map(([label, dx, dy, Icon]) => (
              <button key={label} type="button" aria-label={label} {...tip(label)} onClick={() => onMove(dx, dy)}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--text)] hover:bg-[var(--card-2)] lg:h-8 lg:w-8">
                <Icon size={15} aria-hidden />
              </button>
            ))}
          </div>
        </div>
        {roads.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {roads.map(o => (
              <li key={o.id} className="flex items-center gap-2 text-[13px]">
                <Route size={14} aria-hidden className="text-[var(--muted)]" />
                <span className="min-w-0 flex-1 truncate">Дорога к «{o.name}»</span>
                <button type="button" onClick={() => onRoadRemove(o.id)} aria-label={`Убрать дорогу к «${o.name}»`}
                  className="h-11 rounded-lg px-2.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--card-2)] lg:h-8">
                  Убрать
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={onRoadStart}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[var(--line)] text-[13px] font-semibold text-[var(--accent-text)] lg:h-9">
          <Route size={14} aria-hidden />Провести дорогу
        </button>
      </section>

      <section aria-label="Удалить" className="flex flex-col gap-2 border-t border-[var(--line)] pt-3">
        {!confirmRemove ? (
          <button type="button" onClick={() => setConfirmRemove(true)}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] text-[13px] font-semibold text-[var(--late)] lg:h-9">
            <Trash2 size={14} aria-hidden />Удалить
          </button>
        ) : (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-[var(--late)] p-3">
            <p className="m-0 text-[13px] leading-[18px]" {...tip(['Удалить', 'Дом пропадёт из города и схемы, дороги к нему тоже. Задачи, закреплённые за ним, останутся в CRM.'])}>
              Удалить «{b.name}»? Связи тоже уйдут. Задачи в CRM останутся.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={onRemove} className="h-11 flex-1 rounded-lg bg-[var(--late)] text-[13px] font-semibold text-[var(--late-ink)] lg:h-9">Удалить</button>
              <button type="button" onClick={() => setConfirmRemove(false)} className="h-11 flex-1 rounded-lg border border-[var(--line)] text-[13px] lg:h-9">Нет</button>
            </div>
          </div>
        )}
      </section>
    </aside>
  )
}
