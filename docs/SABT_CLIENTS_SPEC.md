# База клиентов Sabt (19.12.2026)

Владелец 19.12.2026: «База клиентов» в меню раскрывается, как «Сотрудники»: «База WeBrand» (нынешняя) и «База Sabt». База Sabt — клиенты-застройщики проекта Sabt; устроена как копия нынешней базы, начинается с нуля. Доступ к ней владелец включает сам одному-двум менеджерам.

## 1. Решения

1. **Одна таблица `client_leads`, новая колонка `base`** — `'webrand'` (по умолчанию, все нынешние клиенты) или `'sabt'`. Миграция `1853000000000-ClientLeadBase`: `ADD COLUMN IF NOT EXISTS base varchar(16) NOT NULL DEFAULT 'webrand'` + индекс по `base`; начинается с `hasTable('client_leads')`. Данные не меняются.
2. **Доступ — одно право `sabt.clients`** («База Sabt — просмотр и работа», раздел «Клиенты» в «Доступах сотрудников»). По умолчанию только у основателя; остальным владелец включает сам. Право даёт всё внутри базы Sabt: смотреть, добавлять, править, удалять, звонки, комментарии, встречи.
3. **В базе Sabt все с доступом видят всех клиентов Sabt.** Ответственным можно поставить основателя или любого человека с правом `sabt.clients` (активного, не заблокированного). Правила «менеджер продаж своего направления» к базе Sabt не применяются.
4. **Направление (СММ / Разработка) в базе Sabt не используется** — `direction` = null, поле в форме скрыто. Этапы воронки, причины отказа, следующее действие, дубли, звонки, встречи — как в базе WeBrand.
5. **Клиенты Sabt нигде не считаются как WeBrand:** аналитика и заявки «Продаж», KPI и план продаж менеджеров, поздравления KPI, «Сегодня»/повестка продаж, «Игра», «Схемы бизнеса» (воронки и итоги WeBrand; область Sabt «Схем» считает только «Базу Sabt» — SCHEMES_SPEC §3.4, 19.12.2026), цели «Компаса», «Директ» (лиды Instagram идут только в базу WeBrand), ИИ-распределение лидов, передача в работу / создание проекта WeBrand (handoff), Telegram-бот продаж. Каждый такой запрос к `client_leads` фильтрует `base = 'webrand'`.
6. **Работает для обеих баз:** личные напоминания ответственному о следующем действии, встречи в календаре ответственного, задачи-встречи.
7. **Нынешние адреса `/api/clients/*` и `/api/sabt-clients/...` не пересекаются:** `/api/clients/*` и `/api/sales/leads/:id/*` видят и меняют только `base = 'webrand'` (клиент Sabt по id → 404). База Sabt — только через `/api/sabt-clients/*`.
8. **«Войти как»** — как везде: действует право того, под кем вошли.

## 2. Сервер `/api/sabt-clients` (все методы: `JwtAuthGuard, PermissionsGuard`, `@RequirePerm('sabt.clients')` на КАЖДОМ методе)

Тела и ответы — те же, что у соответствующих адресов базы WeBrand.

| Метод | Адрес | Как у WeBrand |
|---|---|---|
| GET | `/sabt-clients/list` | `/clients/list` |
| GET | `/sabt-clients/board` | `/clients/board` |
| GET | `/sabt-clients/stats` | `/clients/stats` |
| GET | `/sabt-clients/owners` | новый: `[{ id, name, avatar }]` — кого можно сделать ответственным (основатель + у кого право) |
| GET | `/sabt-clients/settings` | `/sales/settings` (только чтение) |
| GET | `/sabt-clients` | `/clients` |
| POST | `/sabt-clients` | `/clients` (base = 'sabt', direction = null) |
| POST | `/sabt-clients/call-request` | `/clients/call-request` |
| GET | `/sabt-clients/:id` | `/clients/:id` |
| POST | `/sabt-clients/:id/claim` | `/clients/:id/claim` |
| PATCH | `/sabt-clients/:id` | `/clients/:id` |
| DELETE | `/sabt-clients/:id` | `/clients/:id` |
| GET/POST… | `/sabt-clients/leads/:id/calls` · `comments` · `emails` · `events` · `meeting` | `/sales/leads/:id/…` (те же методы и тела) |

Нет в базе Sabt: KPI (`/clients/kpi*`), handoff, `/sales/agenda`, `/sales/analytics`.

## 3. Сайт

- Маршрут `/clients/sabt` — та же страница базы (`ClientsPage`) с базой `sabt`; `/clients` — база WeBrand как сейчас.
- `canAccessRoute('/clients/sabt')` — только с правом `sabt.clients` (правило раньше общего `/clients`).
- Меню: у кого обе базы — «База клиентов» раскрывается: «База WeBrand», «База Sabt». Только Sabt — один пункт «База Sabt». Только WeBrand — как сейчас.
- Все запросы страницы, карточки лида и её окон идут на адреса своей базы; ключи React Query включают базу (кэши не смешиваются).
- В базе Sabt скрыто: направление, KPI, передача в работу (handoff), всё, чего нет на сервере.
- Заголовок страницы: «База Sabt»; пустая база — понятная подсказка, как добавить первого клиента.
