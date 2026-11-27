import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useForm, Controller } from 'react-hook-form'
import { DatePicker } from '@/components/ui/DatePicker'
import { CollapsibleField } from '@/components/ui/CollapsibleField'
import { useAuthStore, TwoFactorRequiredError } from '@/store/auth.store'
import { useTranslation } from '@/i18n'
import { Mail, Lock, User, Eye, EyeOff, Briefcase, Send, AtSign } from 'lucide-react'
import { Spinner } from '@/components/ui'
import toast from 'react-hot-toast'
import api from '@/lib/api'
import { loginTransportFailure, LOGIN_TRANSPORT_TEXT } from '@/lib/loginError'

const ROLES: { value: string; label: string; position: string }[] = [
  { value: 'smm_specialist',   label: 'SMM специалист',       position: 'SMM специалист' },
  { value: 'videographer',     label: 'Видеограф',            position: 'Видеограф' },
  // «Монтажёр-дизайнер» (18.11.2026): отдельных «Дизайнера» и «Монтажёра» нет.
  { value: 'video_editor',     label: 'Монтажёр-дизайнер',    position: 'Монтажёр-дизайнер' },
  { value: 'producer',         label: 'Продюсер',             position: 'Продюсер' },
  { value: 'sales_manager_smm', label: 'Менеджер продаж (СММ)',        position: 'Менеджер продаж (СММ)' },
  { value: 'sales_manager_dev', label: 'Менеджер продаж (Разработка)', position: 'Менеджер продаж (Разработка)' },
  { value: 'developer',        label: 'Разработчик',          position: 'Разработчик' },
  { value: 'admin',            label: 'Администратор',        position: 'Администратор' },
  { value: 'founder',          label: 'Основатель',           position: 'Основатель' },
]

export default function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [animKey, setAnimKey] = useState(0)
  const [founderExists, setFounderExists] = useState(false)
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null)
  /** Обычное завершение сессии — спокойная подсказка, а не красная тревога:
   *  «Доступ заблокирован» пугало сотрудников, хотя их никто не блокировал. */
  const [sessionMessage, setSessionMessage] = useState<string | null>(null)
  const [needs2FA, setNeeds2FA] = useState(false)
  const { login, register: doRegister } = useAuthStore()
  const { t } = useTranslation()

  // Check if redirected here due to a block (set by api interceptor)
  useEffect(() => {
    const blockMsg = sessionStorage.getItem('blocked-message')
    if (blockMsg) {
      setBlockedMessage(blockMsg)
      sessionStorage.removeItem('blocked-message')
    }
    const sessMsg = sessionStorage.getItem('session-message')
    if (sessMsg) {
      setSessionMessage(sessMsg)
      sessionStorage.removeItem('session-message')
    }
  }, [])

  useEffect(() => {
    if (mode === 'register') {
      api.get('/auth/founder-exists')
        .then(r => setFounderExists(!!r.data?.exists))
        .catch(() => {})
    }
  }, [mode])
  const {
    register: reg,
    handleSubmit,
    formState: { errors },
    reset,
    setValue,
    setError,
    clearErrors,
    control,
  } = useForm<any>()

  const switchMode = (m: 'login' | 'register') => {
    if (m === mode) return
    setMode(m)
    reset(m === 'register' ? { telegram: '@' } : {})
    clearErrors()
    setAnimKey(k => k + 1)
  }

  const onSubmit = async (data: any) => {
    setLoading(true)
    try {
      if (mode === 'login') {
        await login(data.email, data.password, data.twoFactorCode)
        setNeeds2FA(false)
      } else {
        const selectedRole = ROLES.find(r => r.value === data.role)
        await doRegister({
          name: data.name,
          email: data.email,
          password: data.password,
          role: data.role,
          position: selectedRole?.position || data.role || 'Сотрудник',
          phone: data.phone ? '+992' + data.phone.replace(/\D/g, '') : undefined,
          telegram: data.telegram,
          instagram: data.instagram || undefined,
          birthDate: data.birthDate || undefined,
        })
      }
    } catch (e: any) {
      const msg: string = e?.response?.data?.message || ''
      if (e instanceof TwoFactorRequiredError) {
        setNeeds2FA(true)
        toast('Введите 6-значный код из приложения-аутентификатора', { icon: '🔐' })
      } else if (mode === 'login') {
        const transport = loginTransportFailure(e)
        if (msg.includes('Слишком много неудачных попыток')) {
          toast.error(msg, { duration: 8000 })
          setError('password', { message: ' ' })
          setError('email', { message: ' ' })
        } else if (transport) {
          // Сервер не ответил или ограничил частоту (27.11.2026) — пароль тут
          // ни при чём, поля красным не подсвечиваем.
          toast.error(LOGIN_TRANSPORT_TEXT[transport], { duration: 8000 })
        } else if (msg.includes('заблокировал') || msg.toLowerCase().includes('blocked')) {
          setBlockedMessage(msg.replace(/^BLOCKED:\s*/i, ''))
        } else if (msg.toLowerCase().includes('2fa')) {
          setError('twoFactorCode', { message: 'Неверный код 2FA' })
        } else if (
          msg.toLowerCase().includes('invalid') ||
          msg.toLowerCase().includes('credentials') ||
          msg.toLowerCase().includes('password')
        ) {
          setError('password', { message: 'Неверный email или пароль' })
          setError('email', { message: ' ' })
        } else if (msg.toLowerCase().includes('deactivated')) {
          setError('email', { message: 'Аккаунт деактивирован администратором' })
        } else {
          setError('password', { message: 'Неверный email или пароль' })
          setError('email', { message: ' ' })
        }
      } else {
        if (msg.toLowerCase().includes('email') || msg.toLowerCase().includes('conflict')) {
          setError('email', { message: 'Этот email уже зарегистрирован' })
        } else {
          toast.error(msg || t('common.error'))
        }
      }
    } finally {
      setLoading(false)
    }
  }

  const handleEmailBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    // Только подчищаем пробелы. Домен НЕ дописываем: можно войти по логину или
    // по полному email любого домена (gmail/icloud/…) — это разрешает сервер.
    const val = e.target.value.trim()
    if (val !== e.target.value) setValue('email', val, { shouldValidate: true })
  }

  const handleTelegramChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value
    if (!val.startsWith('@')) val = '@' + val.replace(/@/g, '')
    setValue('telegram', val, { shouldValidate: true })
  }

  // Поле логина: свой onBlur (подчистка пробелов) раньше ЗАМЕНЯЛ onBlur
  // react-hook-form, и форма не знала, что поле покинули (15.11.2026).
  // Теперь зовём оба.
  const emailField = reg('email', {
    required: 'Введите логин или email',
    // Логин (без пробелов/@) ИЛИ полный email любого домена.
    pattern: { value: /^([^\s@]+|\S+@\S+\.\S+)$/, message: 'Введите логин или email' },
  })

  const handlePhoneKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const allowed = ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
    if (allowed.includes(e.key)) return
    if (!/^\d$/.test(e.key)) e.preventDefault()
  }

  return (
    <div className="min-h-screen auth-page-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md auth-card-enter">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          {/* Цвет логотипа — от темы: почти чёрный на тёмном фоне не был виден. */}
          <div className="flex items-end gap-0 leading-none select-none text-surface-900 dark:text-surface-50">
            <span
              className="font-black tracking-tight"
              style={{ fontSize: 42, fontFamily: "'Arial Black', Arial, sans-serif" }}
            >
              sabt
            </span>
            <svg width="18" height="20" viewBox="0 0 12 14" fill="none" className="ml-1 mb-1.5" aria-hidden="true">
              <path
                d="M1 1L1 11L3.8 8.2L5.6 12.5L7 11.9L5.2 7.6L9 7.6L1 1Z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="0.5"
                strokeLinejoin="round"
              />
            </svg>
            <div className="w-3 h-3 rounded-full bg-red-500 mb-5 ml-0.5 shrink-0" />
          </div>
        </div>

        <div className="bg-surface-50 dark:bg-surface-800 rounded-3xl shadow-modal border border-surface-100 dark:border-surface-700 p-8">
          {/* Только вход. Регистрация убрана — новых сотрудников добавляет
              администратор / основатель / сооснователь через раздел
              «Сотрудники». */}
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{t('auth.login')}</h2>
          </div>

          {/* Blocked alert */}
          {blockedMessage && mode === 'login' && (
            <div className="mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 flex items-start gap-2 animate-fade-in">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-500 shrink-0 mt-0.5">
                <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
              </svg>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-red-700 dark:text-red-300">Доступ заблокирован</p>
                <p className="text-xs text-red-600 dark:text-red-400 mt-0.5 whitespace-pre-line">{blockedMessage}</p>
              </div>
              <button onClick={() => setBlockedMessage(null)} className="text-red-400 hover:text-red-600 shrink-0">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          )}

          {/* Обычное истечение сессии — нейтральная подсказка */}
          {sessionMessage && !blockedMessage && mode === 'login' && (
            <div className="mb-3 p-3 rounded-xl bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 flex items-start gap-2 animate-fade-in">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-surface-400 shrink-0 mt-0.5">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
              </svg>
              <p className="flex-1 min-w-0 text-xs text-surface-600 dark:text-surface-300">{sessionMessage}</p>
              <button onClick={() => setSessionMessage(null)} className="text-surface-400 hover:text-surface-600 shrink-0">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          )}

          {/* Form — key changes on tab switch to trigger animation */}
          <form key={animKey} onSubmit={handleSubmit(onSubmit)} className="space-y-3 auth-form-animate">
            {mode === 'register' && (
              <>
                {/* ФИО */}
                <div className="auth-field" style={{ animationDelay: '0ms' }}>
                  <label className="label">ФИО *</label>
                  <div className="relative">
                    <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                    <input
                      {...reg('name', { required: 'ФИО обязательно' })}
                      placeholder="Введите ФИО"
                      className={`input pl-9 ${errors.name ? 'border-red-400 focus:ring-red-400' : ''}`}
                    />
                  </div>
                  {errors.name && <p className="auth-error">{String(errors.name.message)}</p>}
                </div>

                {/* Роль */}
                <div className="auth-field" style={{ animationDelay: '50ms' }}>
                  <label className="label">Роль *</label>
                  <div className="relative">
                    <Briefcase size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                    <select
                      {...reg('role', { required: 'Роль обязательна' })}
                      className={`input pl-9 ${errors.role ? 'border-red-400 focus:ring-red-400' : ''}`}
                    >
                      <option value="">{t('common.selectOption')}</option>
                      {ROLES
                        .filter(r => !(r.value === 'founder' && founderExists))
                        .map(r => <option key={r.value} value={r.value}>{r.label}</option>)
                      }
                    </select>
                  </div>
                  {errors.role && <p className="auth-error">{String(errors.role.message)}</p>}
                </div>

                {/* Телефон */}
                <div className="auth-field" style={{ animationDelay: '100ms' }}>
                  <label className="label">Телефон *</label>
                  <div className="relative">
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-surface-500 text-sm pointer-events-none">
                      <span className="text-base">🇹🇯</span>
                      <span className="font-medium">+992</span>
                    </div>
                    <input
                      {...reg('phone', {
                        required: 'Телефон обязателен',
                        minLength: { value: 9, message: 'Минимум 9 цифр' },
                      })}
                      type="tel"
                      inputMode="numeric"
                      placeholder="901234567"
                      className={`input pl-[100px] ${errors.phone ? 'border-red-400 focus:ring-red-400' : ''}`}
                      maxLength={9}
                      onKeyDown={handlePhoneKeyDown}
                    />
                  </div>
                  {errors.phone && <p className="auth-error">{String(errors.phone.message)}</p>}
                </div>

                {/* Telegram */}
                <div className="auth-field" style={{ animationDelay: '150ms' }}>
                  <label className="label">Telegram *</label>
                  <div className="relative">
                    <Send size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                    <input
                      {...reg('telegram', { required: 'Telegram обязателен' })}
                      onChange={handleTelegramChange}
                      placeholder="@username"
                      className={`input pl-9 ${errors.telegram ? 'border-red-400 focus:ring-red-400' : ''}`}
                    />
                  </div>
                  {errors.telegram && <p className="auth-error">{String(errors.telegram.message)}</p>}
                </div>

                {/* Instagram (свёрнуто) */}
                <CollapsibleField label="Instagram" defaultOpen={false}>
                  <div className="relative">
                    <AtSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                    <input {...reg('instagram')} placeholder="@username" className="input pl-9" />
                  </div>
                </CollapsibleField>

                {/* День рождения (свёрнуто) */}
                <CollapsibleField label="День рождения" defaultOpen={false}>
                  <Controller name="birthDate" control={control}
                    render={({ field }) => <DatePicker value={field.value || ''} onChange={field.onChange} startYear={1940} />} />
                </CollapsibleField>
              </>
            )}

            {/* Email. Подпись связана с полем (htmlFor/id), autocomplete —
                чтобы менеджер паролей подставлял логин (15.11.2026). */}
            <div className="auth-field" style={{ animationDelay: mode === 'register' ? '250ms' : '0ms' }}>
              <label className="label" htmlFor="auth-email">Логин или email *</label>
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                <input
                  {...emailField}
                  id="auth-email"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="логин или email"
                  onBlur={e => { emailField.onBlur(e); handleEmailBlur(e) }}
                  className={`input pl-9 ${errors.email && String(errors.email.message ?? '').trim() ? 'border-red-400 focus:ring-red-400' : ''}`}
                />
              </div>
              {errors.email && String(errors.email.message ?? '').trim() && (
                <p className="auth-error">{String(errors.email.message)}</p>
              )}
            </div>

            {/* Пароль */}
            <div className="auth-field" style={{ animationDelay: mode === 'register' ? '300ms' : '60ms' }}>
              <label className="label" htmlFor="auth-password">{t('auth.password')} *</label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                <input
                  id="auth-password"
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  {...reg('password', {
                    required: 'Пароль обязателен',
                    ...(mode === 'register' && {
                      minLength: { value: 8, message: 'Минимум 8 символов' },
                    }),
                  })}
                  type={showPass ? 'text' : 'password'}
                  placeholder="••••••••"
                  className={`input pl-9 pr-12 ${errors.password ? 'border-red-400 focus:ring-red-400' : ''}`}
                />
                {/* Кнопка 40×40 — на телефоне по глазу размером 16 px было не попасть. */}
                <button
                  type="button"
                  onClick={() => setShowPass(p => !p)}
                  aria-label={showPass ? 'Скрыть пароль' : 'Показать пароль'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 grid place-items-center rounded-lg text-surface-400 hover:text-surface-600 dark:hover:text-surface-300 transition-colors"
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {errors.password && <p className="auth-error">{String(errors.password.message)}</p>}
            </div>

            {/* 2FA код — показывается только когда бэк попросил */}
            {needs2FA && mode === 'login' && (
              <div className="auth-field" style={{ animationDelay: '0ms' }}>
                <label className="label" htmlFor="auth-2fa">Код 2FA *</label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                  <input
                    id="auth-2fa"
                    {...reg('twoFactorCode', {
                      required: 'Введите 6-значный код',
                      pattern: { value: /^\d{6,8}$/, message: 'Код состоит из цифр' },
                    })}
                    inputMode="numeric"
                    maxLength={8}
                    autoComplete="one-time-code"
                    placeholder="123456"
                    className={`input pl-9 font-mono tracking-widest text-center ${errors.twoFactorCode ? 'border-red-400 focus:ring-red-400' : ''}`}
                  />
                </div>
                <p className="auth-error text-xs text-surface-500">
                  Код из Google Authenticator / Authy / 1Password
                </p>
                {errors.twoFactorCode && <p className="auth-error">{String(errors.twoFactorCode.message)}</p>}
              </div>
            )}

            {/* Submit */}
            <div className="auth-field" style={{ animationDelay: mode === 'register' ? '350ms' : '120ms' }}>
              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full justify-center py-2.5 mt-2"
              >
                {loading ? (
                  <Spinner size={16} className="text-white" />
                ) : mode === 'login' ? (
                  t('auth.login')
                ) : (
                  'Регистрация'
                )}
              </button>
            </div>
          </form>

        </div>

        {/* Публичная ссылка: Google Play требует, чтобы политика была доступна
            без авторизации, — проверяющий открывает её прямо с экрана входа. */}
        <div className="mt-5 flex flex-col items-center gap-1.5 text-center">
          <Link
            to="/privacy-policy"
            className="text-xs font-medium text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 hover:underline underline-offset-4 transition-colors"
          >
            Политика конфиденциальности
          </Link>
          <p className="text-[11px] text-surface-400">
            © {new Date().getFullYear()} WeBrand · Sabt CRM
          </p>
        </div>
      </div>
    </div>
  )
}
