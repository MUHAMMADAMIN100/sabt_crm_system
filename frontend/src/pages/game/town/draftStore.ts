// Черновик правок карты бизнесов (04.12.2026): живёт вне страницы, чтобы уход
// по меню CRM и возврат не теряли несохранённое (в CRM BrowserRouter — useBlocker
// недоступен). Перезагрузку вкладки ловит beforeunload на странице города.
//
// v3 (05.12.2026, п.12): один черновик и для «Города», и для «Схемы» — правка в схеме сразу
// видна в городе. Плюс история для «Отменить / Вернуть» (⌘Z / ⇧⌘Z), до 50 шагов.
// setDraft(null) — «Отменить всё» или «Сохранено»: история тоже сбрасывается.
// Ревью v3: base — карта сервера в момент начала черновика. Если сохранение вернуло 409
// («Карту поменяли»), черновик накладывается на свежую карту (townLib.rebaseDraft) и не теряется.
import { create } from 'zustand'
import type { Town } from '@/types/game'

const HISTORY = 50

interface TownDraftStore {
  /** null — правок нет. */
  draft: Town[] | null
  /** Карта сервера, с которой начат черновик (для слияния после 409); null — неизвестна. */
  base: Town[] | null
  /** Прошлые состояния черновика (последнее — ближайшее). */
  past: (Town[] | null)[]
  /** Отменённые шаги — для «Вернуть». */
  future: (Town[] | null)[]
  /** base — карта сервера сейчас: запоминается, только если черновик начинается с нуля. */
  setDraft: (next: Town[] | null | ((prev: Town[] | null) => Town[] | null), base?: Town[]) => void
  /** Черновик слит со свежей картой (после 409): новая база; старые шаги «Отменить» —
   *  со старой картой, поэтому история сбрасывается. */
  rebase: (draft: Town[], base: Town[]) => void
  undo: () => void
  redo: () => void
}

export const useTownDraft = create<TownDraftStore>()(set => ({
  draft: null,
  base: null,
  past: [],
  future: [],
  setDraft: (next, base) => set(st => {
    const v = typeof next === 'function' ? next(st.draft) : next
    if (v === st.draft) return {}
    if (v === null) return { draft: null, base: null, past: [], future: [] }
    return {
      draft: v,
      ...(st.draft === null ? { base: base ?? null } : {}),
      past: [...st.past, st.draft].slice(-HISTORY), future: [],
    }
  }),
  rebase: (draft, base) => set({ draft, base, past: [], future: [] }),
  undo: () => set(st => (st.past.length
    ? { draft: st.past[st.past.length - 1], past: st.past.slice(0, -1), future: [st.draft, ...st.future].slice(0, HISTORY) }
    : {})),
  redo: () => set(st => (st.future.length
    ? { draft: st.future[0], past: [...st.past, st.draft].slice(-HISTORY), future: st.future.slice(1) }
    : {})),
}))
