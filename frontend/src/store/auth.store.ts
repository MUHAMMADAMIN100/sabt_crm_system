import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import api, { markJustAuthed, isJustAuthed, tokenStore, impersonationLocal } from '@/lib/api'
import { syncThemeFromServer, resetTheme } from '@/lib/theme'
import { queryClient } from '@/lib/queryClient'
import { wipePersistedCache } from '@/lib/persistCache'
import { clearNavMemory } from '@/lib/navMemory'

/** Сколько ждём ответа сервера на «Выйти» (15.11.2026). Раньше — до общего
 *  таймаута axios в 90 сек: при плохой связи кнопка «висела». Локальный
 *  выход делаем в любом случае. */
const LOGOUT_WAIT_MS = 5000

export type UserRole =
  | 'admin'
  | 'founder'
  | 'smm_director'
  | 'smm_specialist'
  /** Упразднена 18.11.2026: слита с video_editor «Монтажёр-дизайнер». Значение
   *  оставлено ради старых записей; в списках и выборе ролей его нет. */
  | 'designer'
  | 'sales_manager_smm'
  | 'sales_manager_dev'
  | 'dev_director'
  | 'pm_dev'
  | 'developer'
  | 'videographer'
  /** «Монтажёр-дизайнер» (18.11.2026): монтаж рилсов и макеты постов. */
  | 'video_editor'
  /** Продюсер — один на команду, отвечает за съёмки (29.10.2026). */
  | 'producer'
  | 'targetologist'
  /** Проверяющий сторис — только смотрит, кто отметил сторис, а кто нет. */
  | 'stories_checker'
  | 'employee'

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
  /** Вторая (дополнительная) роль — права = объединение обеих. */
  secondaryRole?: UserRole | null
  avatar?: string
  isActive: boolean
  isSubAdmin?: boolean
  /** Сторисмейкер — видит истории всех SMM-проектов, а не только своих. */
  isStoryMaker?: boolean
  /** Персональные доступы поверх роли (выдаёт основатель на «Доступах сотрудников»). */
  extraPermissions?: string[] | null
  /** Персональные запреты — снимают право, которое есть по роли. Сильнее и роли,
   *  и выданного гранта (см. userCan в lib/permissions.ts). */
  deniedPermissions?: string[] | null
  position?: string | null
  department?: string | null
  /** Идёт отпуск (27.10.2026): в CRM открыт только профиль. */
  vacation?: { from: string | null; until: string | null } | null
  isBlocked?: boolean
  blockedAt?: string | null
  blockedByName?: string | null
  blockedByRole?: string | null
  blockReason?: string | null
  /** Включена ли двухфакторная аутентификация. */
  twoFactorEnabled?: boolean
  /** Пароль надо сменить, прежде чем работать (15.11.2026): старый общий
   *  пароль или выданный администратором. Layout закрывает CRM окном смены. */
  mustChangePassword?: boolean
  /** «Войти как»: может ли этот человек входить в кабинеты сотрудников
   *  (основатель/админ по роли из базы — решает сервер). */
  canImpersonate?: boolean
  /** Сейчас это кабинет сотрудника, а работает в нём основатель/админ. */
  impersonator?: { id: string; name: string; role?: string } | null
}

/** Специальная ошибка, которую кидает login() когда бэк ответил 2FA_REQUIRED.
 *  UI ловит её и просит ввести 6-значный код, потом повторяет login(...). */
export class TwoFactorRequiredError extends Error {
  constructor() {
    super('2FA_REQUIRED')
    this.name = 'TwoFactorRequiredError'
  }
}

interface AuthState {
  /** true когда сервер вернул валидный /auth/me — единственный показатель,
   *  что пользователь авторизован. JWT живёт в httpOnly cookie и копией в
   *  localStorage (tokenStore, lib/api.ts) — см. Security note ниже. */
  authenticated: boolean
  user: User | null
  loading: boolean
  login: (email: string, password: string, twoFactorCode?: string) => Promise<void>
  register: (data: {
    name: string
    email: string
    password: string
    role?: string
    position?: string
    phone?: string
    telegram?: string
    instagram?: string
    birthDate?: string
  }) => Promise<void>
  /** local — только забыть вход на устройстве, сервер не спрашиваем: после
   *  смены пароля он уже сам закрыл все входы (27.11.2026). */
  logout: (opts?: { local?: boolean }) => Promise<void>
  fetchMe: () => Promise<void> 
  updateUser: (user: Partial<User>) => void
}

/**
 * Security note (сверено с кодом 15.11.2026):
 *  - JWT ставится бэком в httpOnly cookie (login/register, чистится на
 *    logout) И приходит в теле ответа: access/refresh-токены лежат в
 *    localStorage (tokenStore, lib/api.ts) как Bearer-фоллбэк для браузеров
 *    без сторонних cookie и ради постоянного входа. «Выйти» их стирает.
 *  - user / role в localStorage не храним. Подмена user.role через
 *    DevTools ничего не даёт — фронт каждый раз тянет /auth/me
 *    при старте и берёт роль оттуда, права проверяет сервер.
 *  - Из стора в localStorage (auth-storage) уходит ТОЛЬКО флаг
 *    authenticated, чтобы при F5 не мигал экран логина, пока идёт /auth/me.
 *    Даже если кто-то выставит его в true — реальный fetch свалится 401 и
 *    состояние сбросится.
 */
/** Состояние загрузки /auth/me. Живут вне стора, потому что это не данные,
 *  а защита от шторма: один запрос за раз (mePending), нарастающая пауза
 *  между неудачами (meAttempt) и единственный отложенный повтор
 *  (meRetryTimer). */
let mePending: Promise<void> | null = null
let meRetryTimer: ReturnType<typeof setTimeout> | null = null
let meAttempt = 0

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      authenticated: false,
      user: null,
      loading: false,

      login: async (email, password, twoFactorCode) => {
        // Backend ставит httpOnly cookie + возвращает токены в теле ответа.
        // Токены из тела сохраняем в localStorage (tokenStore, lib/api.ts) как
        // Bearer-фоллбэк — нужно для Chrome/incognito, где third-party cookies
        // блокируются; localStorage — ради постоянного входа на устройстве.
        // Cookie и Bearer работают в параллель, backend принимает любой источник.
        let resp: any
        try {
          resp = await api.post('/auth/login', { email, password, twoFactorCode })
        } catch (e: any) {
          const msg = e?.response?.data?.message
          if (typeof msg === 'string' && msg.includes('2FA_REQUIRED')) {
            throw new TwoFactorRequiredError()
          }
          throw e
        }
        tokenStore.set(resp?.data?.token, resp?.data?.refreshToken)
        // Грейс-окно: interceptor не выкинет на /auth ближайшие 8 сек.
        markJustAuthed()
        set({ authenticated: true })
        await get().fetchMe()
      },

      register: async (regData) => {
        const resp = await api.post('/auth/register', regData)
        tokenStore.set(resp?.data?.token, resp?.data?.refreshToken)
        markJustAuthed()
        set({ authenticated: true })
        await get().fetchMe()
      },

      logout: async (opts) => {
        // Из кабинета сотрудника «Выйти» возвращает в свой аккаунт: выходить
        // из системы целиком основатель не просил, а сессии сотрудника
        // трогать нельзя вовсе.
        if (get().user?.impersonator || impersonationLocal.get()) {
          const { stopImpersonation } = await import('@/lib/impersonation')
          await stopImpersonation('/employees')
          return
        }
        // Снимок данных на устройстве (08.11.2026) стираем первым делом: если
        // запрос выхода повиснет, а приложение закроют, данные не останутся.
        wipePersistedCache()
        // Ждём сервер не дольше LOGOUT_WAIT_MS (15.11.2026): и таймаут самого
        // запроса, и общий предел — 401 запускает продление с повторами, оно
        // само может идти дольше.
        // После смены пароля (local) запрос не шлём (27.11.2026): старый токен
        // уже не действует, и отказ запускал продление входа отозванным
        // токеном — с лишней тревожной записью в журнале безопасности.
        if (!opts?.local) {
          try {
            await Promise.race([
              api.post('/auth/logout', undefined, { timeout: LOGOUT_WAIT_MS }).catch(() => {}),
              new Promise<void>(resolve => setTimeout(resolve, LOGOUT_WAIT_MS)),
            ])
          } catch {}
        }
        // Сносим всё локальное — даже если cookie не очистилась (другой домен,
        // ошибка сети), пользователь должен видеть экран логина.
        try { localStorage.removeItem('auth-storage') } catch {}
        try { localStorage.removeItem('token') } catch {} // legacy ключ
        // Последний подраздел «Разработки» (BottomNav) и память шагов «Назад»
        // (sessionStorage) — личное, следующему вошедшему не достаются.
        try { localStorage.removeItem('last-dev-route') } catch {}
        try { clearNavMemory() } catch {}
        tokenStore.clear()
        // React Query кэш ОБЯЗАТЕЛЬНО чистим: иначе следующий пользователь
        // на этом же устройстве увидит из кэша чужие приватные данные
        // (личные заметки, финансы) до завершения своих refetch'ей.
        try { queryClient.clear() } catch {}
        resetTheme()
        set({ authenticated: false, user: null })
      },

      fetchMe: async () => {
        if (mePending) return mePending
        if (meRetryTimer) { clearTimeout(meRetryTimer); meRetryTimer = null }
        mePending = (async () => {
        set({ loading: true })
        try {
          const { data } = await api.get('/auth/me')
          const oldRole = get().user?.role
          meAttempt = 0
          // Заметка о входе за сотрудника осталась, а сервер говорит «вы у
          // себя» (кука входа истекла) — возвращаем свои токены на место.
          if (!data?.impersonator && impersonationLocal.get()) impersonationLocal.restore()
          set({ user: data, authenticated: true, loading: false })
          // Персональный цвет интерфейса: значение с сервера — источник
          // истины, применяется мгновенно (ездит между устройствами).
          syncThemeFromServer(data?.themeColor)
          // Если роль реально сменилась (промоут / демоут / blockUser) —
          // полный reload, чтобы все React Query кеши/sidebar/routes сбросились.
          if (oldRole && data.role && oldRole !== data.role) {
            window.location.reload()
          }
        } catch (e: any) {
          // Нет связи / сервер перезапускается — состояние НЕ трогаем:
          // сессия жива, просто сейчас не достучались. Иначе моргнувший
          // Wi-Fi выбрасывал сотрудника на экран входа посреди работы.
          const st = e?.response?.status
          if (st === undefined || st >= 500 || st === 408 || st === 429) {
            // Пауза растёт: 3с, 6с, 12с, 24с, дальше раз в 30с. При 429
            // (лимит запросов) частый повтор только продлевал бы блокировку.
            set({ loading: false })
            const wait = Math.min(30000, 3000 * 2 ** meAttempt)
            meAttempt += 1
            meRetryTimer = setTimeout(() => {
              meRetryTimer = null
              const s = get()
              if (s.authenticated && !s.user) s.fetchMe().catch(() => {})
            }, wait)
            return
          }
          // КРИТИЧНО: грейс после login. Иначе если /auth/me случайно
          // вернётся с 401 в первые секунды после входа (тайминг cookie,
          // первый запрос ещё не успел донести Set-Cookie), мы сами себя
          // выкидывали обратно на /auth. Не сбрасываем state, пытаемся ещё
          // раз через секунду — куки уже точно будут.
          if (isJustAuthed()) {
            set({ loading: false })
            meRetryTimer = setTimeout(() => {
              meRetryTimer = null
              const st = get()
              if (st.authenticated && !st.user) {
                st.fetchMe().catch(() => {})
              }
            }, 1000)
            return
          }
          // 401 = cookie протухла или подделана. Чистим всё — и снимок
          // данных на устройстве (08.11.2026).
          try { localStorage.removeItem('auth-storage') } catch {}
          try { localStorage.removeItem('token') } catch {}
          try { localStorage.removeItem('last-dev-route') } catch {}
          try { clearNavMemory() } catch {}
          tokenStore.clear()
          wipePersistedCache()
          set({ authenticated: false, user: null, loading: false })
        }
        })()
        try { await mePending } finally { mePending = null }
      },

      updateUser: (updates) => {
        set(s => ({ user: s.user ? { ...s.user, ...updates } : null }))
      },
    }),
    {
      name: 'auth-storage',
      // ВАЖНО: НЕ персистим user и token. Сохраняем только флаг — это
      // подсказка для splash-загрузки, не доверенное значение.
      partialize: (s) => ({ authenticated: s.authenticated }),
    },
  ),
)

// Хуки ролей (useRole, useIsAdmin, useIsFounder, useIsPM, useIsWorker,
// useCanManageTasks) удалены 15.11.2026: их никто не импортировал, а списки
// ролей в них давно разошлись с lib/permissions.ts.
