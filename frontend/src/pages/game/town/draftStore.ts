// Черновик правок карты бизнесов (04.12.2026): живёт вне страницы, чтобы уход
// по меню CRM и возврат не теряли несохранённое (в CRM BrowserRouter — useBlocker
// недоступен). Перезагрузку вкладки ловит beforeunload на странице города.
import { create } from 'zustand'
import type { Town } from '@/types/game'

interface TownDraftStore {
  /** null — правок нет. */
  draft: Town[] | null
  setDraft: (next: Town[] | null | ((prev: Town[] | null) => Town[] | null)) => void
}

export const useTownDraft = create<TownDraftStore>()(set => ({
  draft: null,
  setDraft: next => set(st => ({ draft: typeof next === 'function' ? next(st.draft) : next })),
}))
