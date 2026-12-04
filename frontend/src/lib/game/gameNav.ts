// «Игра» (04.12.2026, владелец: «у Игры своё подменю — всё, что относится только к игре»).
// Один список разделов игры — для подменю бокового меню, шторки «Ещё» на телефоне
// и вкладок на страницах игры (на телефоне). Лёгкий модуль: только иконки и права.
import { BookOpen, CalendarCheck, Castle, Home, Map as MapIcon, Sun, Users } from 'lucide-react'
import { canAccessRoute, canSeeCeo } from '@/lib/permissions'
import type { User } from '@/store/auth.store'

export interface GameNavLink {
  to: string
  label: string
  icon: typeof Castle
  /** Кому пункт: только основателю, только сотрудникам (не основателю) или всем. */
  who?: 'founder' | 'staff'
  /** Вкладка на телефоне (на компьютере всё — в подменю бокового меню). */
  tab?: boolean
  /** Подсвечивать и на вложенных страницах: город бизнеса /game/town/:id — это «Бизнесы». */
  activePrefix?: string
}

/** Пункт игры активен: точный путь или его вложенные страницы (activePrefix). */
export function gameLinkActive(l: Pick<GameNavLink, 'to' | 'activePrefix'>, pathname: string): boolean {
  return pathname === l.to || (!!l.activePrefix && (pathname === l.activePrefix || pathname.startsWith(l.activePrefix + '/')))
}

/** Основателю: Бизнесы · Команда · Главный город · Мой день · Итоги недели · Правила;
 *  сотруднику: Мой город · Главный город · Правила. */
export const GAME_SUBNAV: GameNavLink[] = [
  { to: '/game/world', label: 'Бизнесы', icon: MapIcon, who: 'founder', tab: true, activePrefix: '/game/town' },
  { to: '/game/team', label: 'Команда', icon: Users, who: 'founder', tab: true },
  { to: '/game/me', label: 'Мой город', icon: Home, who: 'staff', tab: true },
  { to: '/game/city', label: 'Главный город', icon: Castle, tab: true },
  { to: '/game/ceo', label: 'Мой день', icon: Sun, who: 'founder' },
  { to: '/game/week', label: 'Итоги недели', icon: CalendarCheck, who: 'founder' },
  { to: '/game/rules', label: 'Правила', icon: BookOpen },
]

/** Поля пользователя, которые смотрят canSeeCeo и гард маршрутов. */
export type GameNavUser = Pick<User, 'role'> & Partial<Pick<User, 'secondaryRole' | 'isActive' | 'isBlocked' | 'impersonator'>>

/** Виден ли пункт: экраны основателя — по canSeeCeo (как сами страницы: «Войти как» их
 *  не открывает), «Мой город» — остальным; плюс общий гард маршрута canAccessRoute. */
export function gameLinkVisible(l: GameNavLink, user: GameNavUser | null | undefined): boolean {
  if (!user) return false
  const founder = canSeeCeo(user)
  if (l.who === 'founder' && !founder) return false
  if (l.who === 'staff' && founder) return false
  return canAccessRoute(user.role, l.to, user.secondaryRole)
}
