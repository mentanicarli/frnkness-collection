import type { Attempt } from './soloGame'
import { STEP_COUNT } from './steps'

/**
 * Прогресс «Ежедневного» в этом браузере: сегодняшние попытки и серия дней.
 * localStorage бывает недоступен или пуст — читаем и пишем с try/catch, при
 * сбое игра работает без сохранения.
 */
export interface DailyProgress {
    day: number
    attempts: Attempt[]
}

export interface DailyStats {
    /** Сколько дней подряд угадано (серия обрывается, если вчера не играли или не угадали). */
    streak: number
    best: number
    played: number
    won: number
    /** Последний сыгранный день и угадан ли он. */
    lastDay: number | null
    lastWon: boolean
}

export const DAILY_KEY = 'frnk-game-daily'
export const STATS_KEY = 'frnk-game-daily-stats'

export const emptyStats = (): DailyStats => ({ streak: 0, best: 0, played: 0, won: 0, lastDay: null, lastWon: false })

function read<T>(storage: Pick<Storage, 'getItem'> | null, key: string): T | null {
    try {
        const raw = storage?.getItem(key)
        return raw ? (JSON.parse(raw) as T) : null
    } catch {
        return null
    }
}

function write(storage: Pick<Storage, 'setItem'> | null, key: string, value: unknown): void {
    try {
        storage?.setItem(key, JSON.stringify(value))
    } catch {
        /* хранилища нет или оно переполнено — игра идёт без сохранения */
    }
}

const isAttempt = (a: unknown): a is Attempt => {
    const x = a as Attempt | null
    if (!x || typeof x !== 'object') return false
    if (x.kind === 'skip') return true
    return (x.kind === 'wrong' || x.kind === 'right') && typeof (x as { guessId?: unknown }).guessId === 'string'
}

export function loadProgress(storage: Pick<Storage, 'getItem'> | null, day: number): DailyProgress {
    const saved = read<DailyProgress>(storage, DAILY_KEY)
    if (!saved || saved.day !== day || !Array.isArray(saved.attempts)) return { day, attempts: [] }
    const attempts = saved.attempts.filter(isAttempt).slice(0, STEP_COUNT)
    return { day, attempts }
}

export const saveProgress = (storage: Pick<Storage, 'setItem'> | null, p: DailyProgress): void => write(storage, DAILY_KEY, p)

export function loadStats(storage: Pick<Storage, 'getItem'> | null): DailyStats {
    const s = read<Partial<DailyStats>>(storage, STATS_KEY)
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
    if (!s) return emptyStats()
    return {
        streak: num(s.streak),
        best: num(s.best),
        played: num(s.played),
        won: num(s.won),
        lastDay: typeof s.lastDay === 'number' ? s.lastDay : null,
        lastWon: s.lastWon === true
    }
}

/** Учесть законченный день. Повторный вызов за тот же день ничего не меняет. */
export function recordDay(stats: DailyStats, day: number, won: boolean): DailyStats {
    if (stats.lastDay === day) return stats
    const continues = stats.lastDay === day - 1 && stats.lastWon
    const streak = won ? (continues ? stats.streak + 1 : 1) : 0
    return { streak, best: Math.max(stats.best, streak), played: stats.played + 1, won: stats.won + (won ? 1 : 0), lastDay: day, lastWon: won }
}

/** Серия для показа: если вчера не играли — она уже оборвана. */
export function visibleStreak(stats: DailyStats, today: number): number {
    if (stats.lastDay === today) return stats.streak
    return stats.lastDay === today - 1 && stats.lastWon ? stats.streak : 0
}

export const saveStats = (storage: Pick<Storage, 'setItem'> | null, s: DailyStats): void => write(storage, STATS_KEY, s)
