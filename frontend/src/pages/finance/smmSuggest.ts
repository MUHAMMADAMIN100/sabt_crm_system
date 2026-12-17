// Подсказки в «Новом проекте» направления SMM (решение владельца 18.12.2026):
// проекты SMM из CRM, у которых ещё нет клиента в «Финансах», — чтобы не
// придумывать название заново. Собственные проекты агентства — не клиенты,
// их не предлагаем.

export type SmmProjectRef = { id: string; name: string; taken?: boolean; hasClient?: boolean }

/** Название без регистра, «ё», знаков и порядка слов — как nameKey на сервере
 *  (smm-payments.logic): по нему «Финансы» сами связывают клиента с проектом. */
export const nameKey = (s?: string | null) => String(s || '').toLowerCase().replace(/ё/g, 'е')
  .replace(/[^a-zа-я0-9]+/gi, ' ').trim().split(' ').filter(Boolean).sort().join(' ')

/** Собственные проекты агентства (решение владельца 18.12.2026: «скрой наши
 *  NAMO, Sabt, SAMAD, Webrand») — в «Финансы» как клиентов их не заводят. */
export const OWN_PROJECTS = ['WeBrand', 'NAMO', 'Sabt', 'SAMAD'] as const
const OWN_KEYS = new Set<string>(OWN_PROJECTS.map((n) => nameKey(n)))

/** Проекты SMM без клиента в «Финансах», по алфавиту, без своих проектов. */
export function freeSmmProjects(projects?: SmmProjectRef[] | null): { id: string; name: string }[] {
  return (projects ?? [])
    // Старый сервер без hasClient — по «уже связан».
    .filter((p) => (p.hasClient === undefined ? !p.taken : !p.hasClient))
    .filter((p) => !OWN_KEYS.has(nameKey(p.name)))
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
