/**
 * Abbreviate a full name: "Иванов Иван Иванович" → "Иванов И. И."
 * Keeps first token (usually surname) full, abbreviates the rest to initials.
 * Single-word names are returned as-is.
 */
export function shortenName(fullName?: string | null): string {
  if (!fullName) return ''
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return parts[0] || ''
  const [first, ...rest] = parts
  const initials = rest.map(w => `${w.charAt(0).toUpperCase()}.`).join(' ')
  return `${first} ${initials}`
}

// Отчество узнаём по окончанию: -ович/-евич/-ич, -овна/-евна/-ична (и
// -инична), плюс латиница из паспортов (-ovich, -ovna…).
const PATRONYMIC_END = /(ич|овна|евна|ична|ovich|evich|ovna|evna|ichna)$/
// «угли/оглы/кызы/кизи» — вторая часть отчества («Акмал угли»): убираем и её,
// и имя отца перед ней.
const PATRONYMIC_PARTICLE = /^(угли|оглы|огли|кызы|кизи|ugli|ogli|o'g'li|qizi|kizi)$/

/**
 * Имя без отчества (решение владельца 18.12.2026: «у менеджеров не обязательно
 * полное имя: только имя и фамилию»). Порядок слов в базе бывает разный —
 * «Имя Фамилия Отчество» и «Фамилия Имя Отчество», — поэтому слова не
 * переставляем: убираем отчество и оставляем первые два слова.
 *   «Рохила Шоева Сирожиддиновна» → «Рохила Шоева»
 *   «Шоев Сироджиддин Хабибуллоевич» → «Шоев Сироджиддин»
 *   «Сабрина Облокулова» → как есть; «Самад» → «Самад»; пусто → ''.
 * Два слова и меньше не трогаем: «Иван Богданович» может быть и фамилией.
 * Первое слово отчеством не считаем никогда.
 */
export function firstLastName(full?: string | null): string {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 2) return parts.join(' ')
  const key = (w: string) => w.toLowerCase().replace(/ё/g, 'е').replace(/[’ʻʼ`]/g, "'")
  const drop = new Set<number>()
  parts.forEach((w, i) => {
    if (i === 0) return
    const k = key(w)
    if (PATRONYMIC_PARTICLE.test(k)) {
      drop.add(i)
      if (i - 1 > 0) drop.add(i - 1)
    } else if (k.length > 4 && PATRONYMIC_END.test(k)) {
      drop.add(i)
    }
  })
  const kept = parts.filter((_, i) => !drop.has(i))
  // Почти всё похоже на отчество (странная запись) — просто первые два слова.
  return (kept.length >= 2 ? kept : parts).slice(0, 2).join(' ')
}

/** Return "Вы" when the name belongs to the current user, otherwise shortened. */
export function displayName(fullName: string | undefined, isSelf: boolean): string {
  if (isSelf) return 'Вы'
  return shortenName(fullName)
}
