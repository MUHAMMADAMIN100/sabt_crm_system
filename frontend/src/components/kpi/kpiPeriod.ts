/** День границы периода KPI (16.12.2026). Сервер считает в UTC и отдаёт конец
 *  месяца как 31.12 23:59 UTC — в браузере по Душанбе (+5) это было «01.01».
 *  Показываем день так, как его считал сервер. */
export const kpiDay = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'UTC' })
