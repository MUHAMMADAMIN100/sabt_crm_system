/** Короткий кэш тяжёлых ответов сервера (08.11.2026, третья волна).
 *
 *  Живёт в памяти процесса (на Railway одна реплика; станет больше — каждая
 *  держит свой, сбрасывается так же). Сбрасывается ЦЕЛИКОМ при любом событии
 *  изменения: AppGateway.broadcast вызывает clearResponseCache() до рассылки,
 *  поэтому клиенты, которые сразу после события перезапрашивают данные,
 *  получают свежие, а не закэшированные до записи.
 *
 *  Одинаковые одновременные запросы ждут один расчёт. Ключ обязан включать
 *  всё, от чего зависит ответ (период, проект, роль/пользователь, если ответ
 *  зависит от прав). Финансы и зарплаты между пользователями не делить. */

type Entry = { at: number; ttl: number; value: unknown }

const MAX_ENTRIES = 300
const store = new Map<string, Entry>()
const inflight = new Map<string, Promise<unknown>>()
let generation = 0

/** Записи, которые общий сброс НЕ стирает (28.11.2026): только для данных
 *  закрытых периодов, где задержка правки задним числом до TTL допустима.
 *  Живут ровно свой TTL; текущий месяц и деньги сюда не класть. */
const keepStore = new Map<string, Entry>()
const keepInflight = new Map<string, Promise<unknown>>()

export async function cachedResponse<T>(
  key: string, ttlMs: number, compute: () => Promise<T>, opts?: { keepOnChange?: boolean },
): Promise<T> {
  if (opts?.keepOnChange) return cachedKept(key, ttlMs, compute)
  const hit = store.get(key)
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value as T
  const running = inflight.get(key)
  if (running) return running as Promise<T>
  const gen = generation
  const p = compute()
    .then((value) => {
      // Пока считали, данные поменялись — такой ответ не кладём.
      if (gen === generation) {
        if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string)
        store.set(key, { at: Date.now(), ttl: ttlMs, value })
      }
      return value
    })
    .finally(() => { if (inflight.get(key) === p) inflight.delete(key) })
  inflight.set(key, p)
  return p
}

async function cachedKept<T>(key: string, ttlMs: number, compute: () => Promise<T>): Promise<T> {
  const hit = keepStore.get(key)
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value as T
  const running = keepInflight.get(key)
  if (running) return running as Promise<T>
  const p = compute()
    .then((value) => {
      // Просроченные чистим при записи, чтобы карта не копила старых людей.
      if (keepStore.size >= MAX_ENTRIES) {
        const now = Date.now()
        for (const [k, e] of keepStore) if (now - e.at >= e.ttl) keepStore.delete(k)
        if (keepStore.size >= MAX_ENTRIES) keepStore.delete(keepStore.keys().next().value as string)
      }
      keepStore.set(key, { at: Date.now(), ttl: ttlMs, value })
      return value
    })
    .finally(() => { if (keepInflight.get(key) === p) keepInflight.delete(key) })
  keepInflight.set(key, p)
  return p
}

/** Сбросить всё (кроме keepOnChange): вызывается при каждом событии изменения данных. */
export function clearResponseCache() {
  generation++
  store.clear()
  inflight.clear()
}
