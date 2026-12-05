// «Схема» бизнеса — режим правки (v3, 05.12.2026, отзыв владельца п.12: «в Схеме нельзя ничего
// делать»). Этап схемы = здание города, стрелка = дорога: правки идут в тот же черновик мира
// (draftStore) и уходят тем же PUT /game/world — в «Городе» новое видно сразу (дом встаёт на
// свободный участок сам, связь = дорога). У мэра правки «живые» — каждая сразу на сервер.
//
// Что умеет (UX f5): «+ Этап» (N) — новый этап после выбранного или в конце цепочки, сразу поле
// имени; «порт» справа у этапа — тянуть к другому этапу (дорога) или на пустое место (новый этап,
// уже соединённый); точка на связи — «Вставить этап» / «Убрать связь»; двойной клик или F2 —
// переименовать; нажатие на цифры — план; «Соединить с…» (C) — список; Delete — удалить;
// ⌘Z / ⇧⌘Z — отменить / вернуть; ⌘S — сохранить. Раскладка автоматическая (chainOrder), но
// v3.1: этап можно перетащить за тело — место на доске помнит TownSchema (вид, не данные города);
// «Разложить» возвращает авто-раскладку.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type RefObject } from 'react'
import toast from 'react-hot-toast'
import { Check, LayoutGrid, Plus, Redo2, SlidersHorizontal, Trash2, Undo2, Unlink, X } from 'lucide-react'
import { tip } from '@/lib/game/tips'
import type { BoardLayout, BoardNode } from './TownSchema'
import type { BuildingCalc } from './townCalc'
import { num, stageError } from './townLib'

/** Что страница даёт доске для правки. */
export interface SchemaEdit {
  /** Мэр: каждая правка сразу на сервер — без черновика, «Сохранить» и «Отменить». */
  live?: boolean
  /** Идёт запрос (живые правки) или сохранение. */
  busy?: boolean
  /** Удалять этап может только основатель. */
  canRemove?: boolean
  canUndo?: boolean
  canRedo?: boolean
  /** Правок в черновике (кнопка «Сохранить (N)»). */
  count?: number
  /** Новый этап после afterId (null — в конец цепочки); insertTo — вставить в связь afterId—insertTo.
   *  Возвращает id нового этапа — доска сразу открывает поле имени. */
  onAdd: (afterId: string | null, insertTo?: string | null) => string | null | Promise<string | null>
  onConnect: (from: string, to: string) => void
  onDisconnect: (from: string, to: string) => void
  onRename: (bid: string, name: string) => void
  onPlan: (bid: string, plan: number) => void
  /** Выбрали этап (страница переключает панель «Этап», если она открыта). */
  onSelect?: (bid: string | null) => void
  /** Открыть панель «Этап» (EditPanel): единица, источник, вид, режим. */
  onSettings?: (bid: string) => void
  onRemove?: (bid: string) => void
  onUndo?: () => void
  onRedo?: () => void
  onSave?: () => void
  /** «Отменить всё». */
  onCancel?: () => void
}

export type SchemaSel = { kind: 'node'; id: string } | { kind: 'edge'; a: string; b: string } | null

interface Drag { from: string; x1: number; y1: number; x2: number; y2: number }

/** Перетаскивание этапа: страница двигает его на доске (onMove), отпустили — запомнить (onPlace). */
export interface SchemaMover {
  onMove: (id: string, x: number, y: number) => void
  onPlace: (id: string, x: number, y: number) => void
  onCancel: () => void
}

const FOC = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]'
const BTN = `inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 text-[13px] font-medium text-[var(--text)] disabled:opacity-50 lg:h-9 lg:min-w-[36px] ${FOC}`
const ICON_BTN = `inline-flex h-11 w-11 flex-none items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--card)] text-[var(--text)] disabled:opacity-40 lg:h-9 lg:w-9 ${FOC}`
const PRIMARY = `inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-50 lg:h-9 ${FOC}`

const sameRoad = (r: [string, string], a: string, b: string) => (r[0] === a && r[1] === b) || (r[0] === b && r[1] === a)

/** Состояние редактора: выбор, поле имени, поле плана, перетаскивание связи, подтверждение удаления. */
export function useSchemaEditor(L: BoardLayout, edit: SchemaEdit | null, on: boolean, board: RefObject<HTMLDivElement>, mover: SchemaMover | null = null) {
  const [sel, setSelRaw] = useState<SchemaSel>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [planning, setPlanning] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const connectRef = useRef<HTMLSelectElement>(null)
  const suppressClick = useRef(false)
  const editRef = useRef(edit)
  editRef.current = edit
  const moverRef = useRef(mover)
  moverRef.current = mover

  const nodeIds = L.nodes.filter(n => n.calc).map(n => n.id).join(',')
  const roadKeys = L.edges.filter(e => e.road).map(e => `${e.road![0]}>${e.road![1]}`).join(',')
  // выбранное пропало (отменили шаг, удалили, сервер ответил) — снять выбор
  useEffect(() => {
    if (!sel) return
    const ids = nodeIds.split(',')
    if (sel.kind === 'node' && !ids.includes(sel.id)) { setSelRaw(null); setConfirm(false) }
    if (sel.kind === 'edge' && !L.edges.some(e => e.road && sameRoad(e.road, sel.a, sel.b))) setSelRaw(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeIds, roadKeys])
  useEffect(() => {
    if (on) return
    setSelRaw(null); setRenaming(null); setPlanning(null); setConfirm(false); setDrag(null)
  }, [on])

  const setSel = useCallback((s: SchemaSel) => {
    setSelRaw(s)
    setConfirm(false)
    editRef.current?.onSelect?.(s?.kind === 'node' ? s.id : null)
  }, [])

  const node = (id: string) => L.nodes.find(n => n.id === id && n.calc) ?? null
  const nameOf = (id: string) => node(id)?.calc?.b.name ?? ''

  const add = (afterId?: string | null, insertTo?: string | null) => {
    const e = editRef.current
    if (!e) return
    const after = afterId !== undefined ? afterId : sel?.kind === 'node' ? sel.id : null
    void Promise.resolve(e.onAdd(after, insertTo ?? null)).then(id => {
      if (!id) return
      setSel({ kind: 'node', id })
      setPlanning(null)
      setRenaming(id)
    })
  }
  const connect = (from: string, to: string) => {
    const e = editRef.current
    if (!e || from === to) return
    if (L.edges.some(x => x.road && sameRoad(x.road, from, to))) { toast('Эти этапы уже соединены'); return }
    e.onConnect(from, to)
    setSel({ kind: 'edge', a: from, b: to })
  }
  const disconnect = (a: string, b: string) => {
    editRef.current?.onDisconnect(a, b)
    setSel(null)
  }
  const remove = (id: string) => {
    editRef.current?.onRemove?.(id)
    setSel(null)
  }
  const commitRename = (id: string, name: string): string | null => {
    const err = stageError({ name })
    if (err) return err.text
    if (name.trim() !== nameOf(id)) editRef.current?.onRename(id, name.trim())
    setRenaming(null)
    return null
  }
  const commitPlan = (id: string, text: string): string | null => {
    const n = num(text)
    const err = text.trim() === '' ? { text: 'Целое число от 0' } : stageError({ plan: n })
    if (err) return err.text
    if (n !== num(node(id)?.calc?.b.plan)) editRef.current?.onPlan(id, n)
    setPlanning(null)
    return null
  }

  /** Порт: тянуть к другому этапу — дорога; на пустое место — новый этап после этого. */
  const portDown = (e: RPointerEvent<HTMLElement>, n: BoardNode) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.stopPropagation()
    const el = e.currentTarget
    try { el.setPointerCapture?.(e.pointerId) } catch { /* старый браузер — тянем без захвата */ }
    const sx = e.clientX, sy = e.clientY
    const x1 = n.x + n.w, y1 = n.y + n.h / 2
    let moved = false
    const toBoard = (cx: number, cy: number) => {
      const r = board.current?.getBoundingClientRect()
      const k = r && r.width ? r.width / L.W : 1
      return { x: (cx - (r?.left ?? 0)) / k, y: (cy - (r?.top ?? 0)) / k }
    }
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) moved = true
      if (!moved) return
      const p = toBoard(ev.clientX, ev.clientY)
      setDrag({ from: n.id, x1, y1, x2: p.x, y2: p.y })
    }
    const end = (ev: PointerEvent, ok: boolean) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      setDrag(null)
      if (!moved || !ok) return
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
      const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.clientX, ev.clientY) : null
      const to = hit?.closest?.('[data-stage]')?.getAttribute('data-stage') ?? null
      if (to && to !== n.id) connect(n.id, to)
      else if (!to) add(n.id)
    }
    const up = (ev: PointerEvent) => end(ev, true)
    const cancel = (ev: PointerEvent) => end(ev, false)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
  }
  /** Тело этапа: тянуть — передвинуть по доске; без движения — обычное нажатие (выбор).
   *  v3.1 (тест): слушаем окно, а не этап — быстрый рывок за край этапа тоже двигает; отпустили
   *  вне окна (pointerup не пришёл) — первое же движение без кнопки снимает слушатели. */
  const nodeDown = (e: RPointerEvent<HTMLElement>, n: BoardNode) => {
    if (!moverRef.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    const id = e.pointerId
    const sx = e.clientX, sy = e.clientY, x0 = n.x, y0 = n.y
    const r = board.current?.getBoundingClientRect()
    const k = r && r.width ? r.width / L.W : 1
    let moved = false, last = { x: x0, y: y0 }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      if (ev.pointerType === 'mouse' && ev.buttons === 0) { end(false); return }
      if (!moved) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= 6) return
        moved = true
      }
      last = { x: Math.max(4, x0 + (ev.clientX - sx) / k), y: Math.max(4, y0 + (ev.clientY - sy) / k) }
      moverRef.current?.onMove(n.id, last.x, last.y)
    }
    const end = (ok: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      if (!moved) return
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
      if (ok) moverRef.current?.onPlace(n.id, last.x, last.y)
      else moverRef.current?.onCancel()
    }
    const up = (ev: PointerEvent) => { if (ev.pointerId === id) end(true) }
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === id) end(false) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }
  /** Нажатие на этап (не после перетаскивания) — выбрать. */
  const nodeClick = (id: string) => {
    if (suppressClick.current) return
    setSel({ kind: 'node', id })
  }

  /** Нажатие на порт без перетаскивания (и с клавиатуры) — выбрать этап и открыть «Соединить с…». */
  const portClick = (id: string) => {
    if (suppressClick.current) return
    setSel({ kind: 'node', id })
    window.setTimeout(() => connectRef.current?.focus(), 0)
  }

  /** Клавиши доски (фокус внутри доски или панели правки, не в поле ввода). */
  const onKeyDown = (e: RKeyboardEvent) => {
    const ed = editRef.current
    if (!on || !ed) return
    const t = e.target as HTMLElement
    if (t.closest?.('input, select, textarea')) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      if (ed.live) return
      e.preventDefault()
      if (e.code === 'KeyY' || e.shiftKey) ed.onRedo?.(); else ed.onUndo?.()
      return
    }
    if (mod || e.altKey) return
    if (e.code === 'KeyN') { e.preventDefault(); add(); return }
    if (e.code === 'KeyC' && sel?.kind === 'node') { e.preventDefault(); connectRef.current?.focus(); return }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
      e.preventDefault()
      if (sel.kind === 'edge') disconnect(sel.a, sel.b)
      else if (ed.canRemove) setConfirm(true)
      return
    }
    if (e.key === 'Escape' && sel) { e.stopPropagation(); setSel(null) }
  }

  // ⌘S / Ctrl+S — сохранить черновик (и не открывать «Сохранить страницу» браузера)
  useEffect(() => {
    if (!on || !edit || edit.live) return
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === 'KeyS') {
        e.preventDefault()
        if ((editRef.current?.count ?? 0) > 0 && !editRef.current?.busy) editRef.current?.onSave?.()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [on, edit])

  const allNodes = () => L.nodes.filter(n => n.calc).map(n => ({ id: n.id, name: n.calc!.b.name }))

  return {
    sel, setSel, renaming, setRenaming, planning, setPlanning, confirm, setConfirm, drag, connectRef,
    add, connect, disconnect, remove, commitRename, commitPlan, portDown, portClick, nodeDown, nodeClick, onKeyDown, nameOf, node, allNodes,
    canMove: !!mover,
  }
}

export type SchemaEditor = ReturnType<typeof useSchemaEditor>

/** Поле прямо на этапе (имя или план): Enter — да, Esc — нет, ушли — да, если можно. */
function InlineField({ label, initial, numeric, onCommit, onCancel, s, style }: {
  label: string
  initial: string
  numeric?: boolean
  onCommit: (v: string) => string | null
  onCancel: () => void
  s: number
  style: CSSProperties
}) {
  const [v, setV] = useState(initial)
  const [err, setErr] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  const k = 1 / Math.max(0.5, s)
  return (
    <div data-pz-skip="" className="gs-field-wrap" style={{ position: 'absolute', zIndex: 4, ...style }}
      onPointerDown={e => e.stopPropagation()}>
      <input
        ref={ref}
        type="text"
        inputMode={numeric ? 'numeric' : 'text'}
        aria-label={label}
        aria-invalid={err ? true : undefined}
        maxLength={numeric ? 9 : 60}
        value={v}
        className={`gs-field${err ? ' is-bad' : ''}`}
        style={{ fontSize: Math.round(15 * k), height: Math.round(36 * k), padding: `0 ${Math.round(10 * k)}px`, borderRadius: Math.round(9 * k) }}
        onChange={e => { setV(e.target.value); if (err) setErr(null) }}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter') { e.preventDefault(); const r = onCommit(v); if (r) setErr(r); else done.current = true }
          if (e.key === 'Escape') { e.preventDefault(); done.current = true; onCancel() }
        }}
        onBlur={() => {
          if (done.current) return
          const r = onCommit(v)
          if (r) { done.current = true; onCancel() }
        }}
      />
      {err && <span role="alert" className="gs-field-err" style={{ fontSize: Math.round(12 * k) }}>{err}</span>}
    </div>
  )
}

/** Слой правки поверх доски (в той же системе координат, что фигуры): кнопки узлов, порты,
 *  точки связей, поля имени и плана, тянущаяся линия. */
export function SchemaEditLayer({ L, ed, s, idPrefix }: { L: BoardLayout; ed: SchemaEditor; s: number; idPrefix: string }) {
  const hit = Math.round(28 / Math.max(0.5, s))
  const dot = Math.round(12 / Math.max(0.5, s))
  const selEdge = ed.sel?.kind === 'edge' ? L.edges.find(e => e.road && sameRoad(e.road, (ed.sel as { a: string }).a, (ed.sel as { b: string }).b)) ?? null : null
  return (
    <>
      <svg aria-hidden width={L.W} height={L.H} viewBox={`0 0 ${L.W} ${L.H}`}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', fill: 'none' }}>
        {selEdge && <path d={selEdge.d} style={{ stroke: 'var(--ring)', strokeWidth: 4, strokeLinecap: 'round' }} />}
        {ed.drag && (
          <path id={`${idPrefix}-drag`} d={`M ${ed.drag.x1} ${ed.drag.y1} L ${ed.drag.x2} ${ed.drag.y2}`}
            style={{ stroke: 'var(--ring)', strokeWidth: 3, strokeDasharray: '8 6', strokeLinecap: 'round' }} />
        )}
      </svg>
      {L.edges.filter(e => e.road).map(e => {
        const [a, b] = e.road!
        const on = ed.sel?.kind === 'edge' && sameRoad(e.road!, ed.sel.a, ed.sel.b)
        return (
          <button key={`d-${e.key}`} type="button" data-pz-skip="" aria-pressed={on}
            className={`gs-edge-dot${on ? ' is-on' : ''}`}
            style={{ left: e.mx - hit / 2, top: e.my - hit / 2, width: hit, height: hit }}
            aria-label={`Связь «${ed.nameOf(a)}» — «${ed.nameOf(b)}»`}
            {...tip(['Связь', 'Нажмите — убрать связь или вставить в неё этап. В городе это дорога.'])}
            onClick={() => ed.setSel(on ? null : { kind: 'edge', a, b })}>
            <span aria-hidden className="gs-edge-dot-i" style={{ width: dot, height: dot }} />
          </button>
        )
      })}
      {L.nodes.filter(n => n.calc).map(n => <EditNode key={`e-${n.id}`} n={n as BoardNode & { calc: BuildingCalc }} ed={ed} s={s} hit={hit} dot={dot} />)}
    </>
  )
}

function EditNode({ n, ed, s, hit, dot }: { n: BoardNode & { calc: BuildingCalc }; ed: SchemaEditor; s: number; hit: number; dot: number }) {
  const b = n.calc.b
  const selected = ed.sel?.kind === 'node' && ed.sel.id === n.id
  const manual = b.source.type === 'manual'
  const fact = num(b.fact), plan = num(b.plan)
  return (
    <div data-stage={n.id} className={`gs-enode${selected ? ' is-sel' : ''}`}
      style={{ position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h, '--gs-r': n.kind === 'circle' ? '50%' : n.kind === 'rect' ? '24px' : '10px' } as CSSProperties}>
      <button type="button" className="gs-hit" aria-pressed={selected} data-pz-skip={ed.canMove ? '' : undefined}
        aria-label={`Этап «${b.name}»: ${fact} из ${plan}${b.unit ? ` ${b.unit}` : ''}`}
        {...tip(['Этап', ed.canMove ? 'Нажмите — выбрать. Тяните — передвинуть. Двойной клик или F2 — переименовать.' : 'Нажмите — выбрать. Двойной клик или F2 — переименовать.'])}
        style={ed.canMove ? { cursor: 'grab', touchAction: 'none' } : undefined}
        onPointerDown={ed.canMove ? e => ed.nodeDown(e, n) : undefined}
        onClick={() => ed.nodeClick(n.id)}
        onDoubleClick={() => { ed.setSel({ kind: 'node', id: n.id }); ed.setPlanning(null); ed.setRenaming(n.id) }}
        onKeyDown={e => {
          if (e.key === 'F2' || (e.key === 'Enter' && selected)) {
            e.preventDefault()
            ed.setPlanning(null)
            ed.setRenaming(n.id)
          }
        }} />
      {ed.renaming !== n.id && ed.planning !== n.id && (
        <button type="button" data-pz-skip="" className="gs-plan-hit" tabIndex={selected ? 0 : -1}
          style={{ left: '12%', width: '76%', top: '40%', height: '30%' }}
          aria-label={`План «${b.name}»: ${plan}`}
          {...tip(manual ? ['План', 'Нажмите — поменять цель месяца.'] : ['План', 'Нажмите — поменять цель. «Сделано» считает CRM.'])}
          onClick={() => { ed.setSel({ kind: 'node', id: n.id }); ed.setRenaming(null); ed.setPlanning(n.id) }} />
      )}
      <button type="button" data-pz-skip="" className="gs-port"
        style={{ left: n.w - hit / 2, top: n.h / 2 - hit / 2, width: hit, height: hit }}
        aria-label={`Соединить «${b.name}» с другим этапом`}
        {...tip(['Связь', 'Тяните к другому этапу — будет дорога. На пустое место — новый этап.'])}
        onPointerDown={e => ed.portDown(e, n)}
        onClick={() => ed.portClick(n.id)}>
        <span aria-hidden className="gs-port-i" style={{ width: dot, height: dot, borderWidth: Math.max(1.5, 2 / Math.max(0.5, s)) }} />
      </button>
      {ed.renaming === n.id && (
        <InlineField key="name" label="Название этапа" initial={b.name} s={s}
          style={{ left: -20, width: n.w + 40, top: 8 }}
          onCommit={v => ed.commitRename(n.id, v)} onCancel={() => ed.setRenaming(null)} />
      )}
      {ed.planning === n.id && (
        <InlineField key="plan" label={`План «${b.name}»`} initial={String(plan)} numeric s={s}
          style={{ left: 8, width: Math.max(96, n.w - 16), top: n.h / 2 - 18 / Math.max(0.5, s) }}
          onCommit={v => ed.commitPlan(n.id, v)} onCancel={() => ed.setPlanning(null)} />
      )}
    </div>
  )
}

/** Панель правки над доской: «+ Этап», отменить / вернуть, сохранить; ниже — действия с выбранным. */
export function SchemaEditBar({ ed, edit, onDone, roads, onResetLayout = null }: {
  ed: SchemaEditor; edit: SchemaEdit; onDone: () => void; roads: [string, string][]
  /** Есть передвинутые руками этапы — «Разложить» вернёт авто-раскладку. */
  onResetLayout?: (() => void) | null
}) {
  const count = edit.count ?? 0
  const sel = ed.sel
  return (
    <div data-pz-skip="" role="toolbar" aria-label="Правка схемы" className="gs-editbar flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={PRIMARY} onClick={() => ed.add()} disabled={edit.busy}
          aria-keyshortcuts="N" {...tip(['Новый этап', 'После выбранного этапа или в конце цепочки. В городе встанет новый дом. Клавиша N.'])}>
          <Plus size={16} aria-hidden />Этап
        </button>
        {!edit.live && (
          <>
            <button type="button" className={ICON_BTN} onClick={edit.onUndo} disabled={!edit.canUndo || edit.busy}
              aria-label="Отменить шаг" aria-keyshortcuts="Control+Z Meta+Z" {...tip(['Отменить', 'Вернуть, как было шаг назад. ⌘Z / Ctrl+Z.'])}>
              <Undo2 size={16} aria-hidden />
            </button>
            <button type="button" className={ICON_BTN} onClick={edit.onRedo} disabled={!edit.canRedo || edit.busy}
              aria-label="Вернуть шаг" aria-keyshortcuts="Shift+Control+Z Shift+Meta+Z" {...tip(['Вернуть', 'Повторить отменённый шаг. ⇧⌘Z.'])}>
              <Redo2 size={16} aria-hidden />
            </button>
          </>
        )}
        {onResetLayout && (
          <button type="button" className={ICON_BTN} onClick={onResetLayout} aria-label="Разложить этапы заново"
            {...tip(['Разложить', 'Вернуть этапы по местам цепочкой. Город не меняется.'])}>
            <LayoutGrid size={16} aria-hidden />
          </button>
        )}
        <span className="min-w-0 flex-1" />
        {!edit.live && count > 0 && (
          <button type="button" className={BTN} onClick={edit.onCancel} disabled={edit.busy}
            {...tip(['Отменить всё', 'Убрать все несохранённые правки схемы и города.'])}>
            Отменить всё
          </button>
        )}
        {!edit.live && (
          <button type="button" onClick={edit.onSave} disabled={!count || edit.busy}
            aria-keyshortcuts="Control+S Meta+S" {...tip(['Сохранить', 'Схема и город сохраняются вместе. ⌘S / Ctrl+S.'])}
            className={`inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-[10px] bg-[var(--gold)] px-4 text-[13px] font-semibold text-[var(--gold-btn-ink)] disabled:opacity-50 lg:h-9 ${FOC}`}>
            {edit.busy ? 'Сохраняю…' : `Сохранить (${count})`}
          </button>
        )}
        <button type="button" className={BTN} onClick={onDone} {...tip(['Готово', 'Выйти из правки схемы.'])}>
          <Check size={16} aria-hidden />Готово
        </button>
      </div>
      {sel && <SelectionBar ed={ed} edit={edit} roads={roads} />}
    </div>
  )
}

function SelectionBar({ ed, edit, roads }: { ed: SchemaEditor; edit: SchemaEdit; roads: [string, string][] }) {
  const sel = ed.sel
  if (!sel) return null
  if (sel.kind === 'edge') {
    return (
      <div role="group" aria-label="Связь" className="gs-selbar flex flex-wrap items-center gap-1.5">
        <span className="min-w-0 max-w-full truncate px-1 text-[13px] font-semibold">«{ed.nameOf(sel.a)}» — «{ed.nameOf(sel.b)}»</span>
        <button type="button" className={BTN} disabled={edit.busy} onClick={() => ed.add(sel.a, sel.b)}
          {...tip(['Вставить этап', 'Новый этап встанет между этими двумя.'])}>
          <Plus size={15} aria-hidden />Вставить этап
        </button>
        <button type="button" className={BTN} disabled={edit.busy} onClick={() => ed.disconnect(sel.a, sel.b)}
          aria-keyshortcuts="Delete" {...tip(['Убрать связь', 'В городе пропадёт дорога. Этапы останутся.'])}>
          <Unlink size={15} aria-hidden />Убрать связь
        </button>
        <button type="button" className={ICON_BTN} onClick={() => ed.setSel(null)} aria-label="Снять выбор"><X size={15} aria-hidden /></button>
      </div>
    )
  }
  const n = ed.node(sel.id)
  if (!n || !n.calc) return null
  const b = n.calc.b
  const linked = new Set(roads.filter(r => r[0] === b.id || r[1] === b.id).map(r => (r[0] === b.id ? r[1] : r[0])))
  if (ed.confirm) {
    const people = n.calc.jobs.length > 0
    return (
      <div role="alert" className="gs-selbar flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--late)] px-2 py-1.5">
        <span className="min-w-0 flex-1 text-[13px] leading-[18px]">
          Удалить «{b.name}»? Связи тоже уйдут.{people && ' Их задачи в CRM останутся.'}
        </span>
        <button type="button" onClick={() => ed.remove(b.id)} disabled={edit.busy}
          className={`h-11 rounded-[10px] bg-[var(--late)] px-3 text-[13px] font-semibold text-[var(--late-ink)] lg:h-9 ${FOC}`}>Удалить</button>
        <button type="button" className={BTN} onClick={() => ed.setConfirm(false)}>Нет</button>
      </div>
    )
  }
  return (
    <div role="group" aria-label={`Этап «${b.name}»`} className="gs-selbar flex flex-wrap items-center gap-1.5">
      <span className="min-w-0 max-w-[40%] truncate px-1 text-[13px] font-semibold">{b.name}</span>
      <button type="button" className={BTN} onClick={() => { ed.setPlanning(null); ed.setRenaming(b.id) }} aria-keyshortcuts="F2">
        Переименовать
      </button>
      <button type="button" className={BTN} onClick={() => { ed.setRenaming(null); ed.setPlanning(b.id) }}
        {...tip(['План', b.source.type === 'manual' ? 'Цель месяца этапа.' : 'Цель месяца. «Сделано» считает CRM.'])}>
        План {num(b.plan)}
      </button>
      <ConnectSelect ed={ed} from={b.id} linked={linked} disabled={!!edit.busy} />
      {edit.onSettings && (
        <button type="button" className={BTN} onClick={() => edit.onSettings!(b.id)}
          {...tip(['Настроить', 'Единица, откуда цифра, вид дома, счётчик или уровни.'])}>
          <SlidersHorizontal size={15} aria-hidden />Настроить
        </button>
      )}
      {edit.canRemove && edit.onRemove && (
        <button type="button" className={`${BTN} text-[var(--late)]`} onClick={() => ed.setConfirm(true)} disabled={edit.busy}
          aria-keyshortcuts="Delete" aria-label="Удалить этап">
          <Trash2 size={15} aria-hidden />Удалить
        </button>
      )}
      <button type="button" className={ICON_BTN} onClick={() => ed.setSel(null)} aria-label="Снять выбор"><X size={15} aria-hidden /></button>
    </div>
  )
}

/** «Соединить с…» — список других этапов (клавиатура: C; телефон: обычный список). */
function ConnectSelect({ ed, from, linked, disabled }: { ed: SchemaEditor; from: string; linked: Set<string>; disabled: boolean }) {
  const [v, setV] = useState('')
  useEffect(() => { setV('') }, [from])
  return (
    <label className="inline-flex flex-none items-center">
      <span className="sr-only">Соединить с…</span>
      <select ref={ed.connectRef} value={v} disabled={disabled} aria-keyshortcuts="C"
        className={`gm-field h-11 max-w-[200px] py-0 text-[13px] lg:h-9 ${FOC}`}
        onChange={e => {
          const to = e.target.value
          setV('')
          if (to) ed.connect(from, to)
        }}>
        <option value="">Соединить с…</option>
        {ed.allNodes().filter(n => n.id !== from && !linked.has(n.id)).map(n => (
          <option key={n.id} value={n.id}>{n.name}</option>
        ))}
      </select>
    </label>
  )
}
