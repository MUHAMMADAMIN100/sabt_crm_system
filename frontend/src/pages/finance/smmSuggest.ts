// Подсказки в «Новом проекте» направления SMM (решение владельца 18.12.2026):
// проекты SMM из CRM, у которых ещё нет клиента в «Финансах», — чтобы не
// придумывать название заново. Свои проекты агентства владелец просто не
// выбирает.

export type SmmProjectRef = { id: string; name: string; taken?: boolean; hasClient?: boolean }

/** Название без регистра, «ё», знаков и порядка слов — как nameKey на сервере
 *  (smm-payments.logic): по нему «Финансы» сами связывают клиента с проектом. */
export const nameKey = (s?: string | null) => String(s || '').toLowerCase().replace(/ё/g, 'е')
  .replace(/[^a-zа-я0-9]+/gi, ' ').trim().split(' ').filter(Boolean).sort().join(' ')

/** Проекты SMM без клиента в «Финансах», по алфавиту. */
export function freeSmmProjects(projects?: SmmProjectRef[] | null): { id: string; name: string }[] {
  return (projects ?? [])
    // Старый сервер без hasClient — по «уже связан».
    .filter((p) => (p.hasClient === undefined ? !p.taken : !p.hasClient))
    .map((p) => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** Какие подсказки показать под набранным названием: пусто — все. */
export function suggestFor<T extends { name: string }>(free: T[], typed: string): T[] {
  const q = typed.trim().toLowerCase()
  if (!q) return free
  const k = nameKey(typed)
  return free.filter((p) => p.name.toLowerCase().includes(q) || nameKey(p.name) === k)
}

/** Проект SMM, с которым связать нового клиента: название совпало ровно с
 *  одним свободным проектом. Два с одним названием — не угадываем. */
export function exactSmmProject<T extends { name: string }>(free: T[], typed: string): T | null {
  const k = nameKey(typed)
  if (!k) return null
  const hits = free.filter((p) => nameKey(p.name) === k)
  return hits.length === 1 ? hits[0] : null
}
