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
 * переставляем. Ревью 18.12.2026: убираем ТОЛЬКО последнее слово, если это
 * отчество (или «имя отца + угли/оглы/кызы» в конце), иначе оставляем все
 * слова — раньше брались первые два и фамилия терялась:
 *   «Рохила Шоева Сирожиддиновна» → «Рохила Шоева»
 *   «Шоев Сироджиддин Хабибуллоевич» → «Шоев Сироджиддин»
 *   «Рашидов Анвар Акмал угли» → «Рашидов Анвар»
 *   «Мухаммад Амин Бобоев» → как есть (было «Мухаммад Амин»);
 *   «Самад Рустам Мирзозода» → как есть: «-зода» — фамилия, не отчество;
 *   «Сабрина Облокулова» → как есть; «Самад» → «Самад»; пусто → ''.
 * Два слова и меньше не трогаем: «Иван Богданович» может быть и фамилией.
 */
export function firstLastName(full?: string | null): string {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 2) return parts.join(' ')
  const key = (w: string) => w.toLowerCase().replace(/ё/g, 'е').replace(/[’ʻʼ`]/g, "'")
  const last = key(parts[parts.length - 1])
  // «… Акмал угли»: частица и имя отца перед ней; остаться должно хотя бы
  // два слова (имя и фамилия), иначе не трогаем.
  if (PATRONYMIC_PARTICLE.test(last)) return (parts.length >= 4 ? parts.slice(0, -2) : parts).join(' ')
  if (last.length > 4 && PATRONYMIC_END.test(last)) return parts.slice(0, -1).join(' ')
  return parts.join(' ')
}

/** Return "Вы" when the name belongs to the current user, otherwise shortened. */
export function displayName(fullName: string | undefined, isSelf: boolean): string {
  if (isSelf) return 'Вы'
  return shortenName(fullName)
}
