import type { Releases } from '@/types'
import { isCorrectGuess } from './guess'
import { STEP_COUNT } from './steps'

/** Одна попытка: пропуск, неверный или верный ответ. */
export type Attempt = { kind: 'skip' } | { kind: 'wrong'; guessId: string } | { kind: 'right'; guessId: string }

export type RoundStatus = 'playing' | 'won' | 'lost'

export interface SoloRound {
    targetId: string
    attempts: Attempt[]
}

export const newRound = (targetId: string, attempts: Attempt[] = []): SoloRound => ({ targetId, attempts })

export function roundStatus(round: SoloRound): RoundStatus {
    if (round.attempts.some((a) => a.kind === 'right')) return 'won'
    return round.attempts.length >= STEP_COUNT ? 'lost' : 'playing'
}

/** Номер текущего отрезка (0…5); после конца раунда — последний. */
export const currentStep = (round: SoloRound): number => Math.min(round.attempts.length, STEP_COUNT - 1)

/** Ответ. Возвращает новый раунд; после конца ничего не меняет. */
export function applyGuess(round: SoloRound, guessId: string, releases: Releases): SoloRound {
    if (roundStatus(round) !== 'playing') return round
    const kind = isCorrectGuess(releases, guessId, round.targetId) ? 'right' : 'wrong'
    return { ...round, attempts: [...round.attempts, { kind, guessId }] }
}

export function applySkip(round: SoloRound): SoloRound {
    if (roundStatus(round) !== 'playing') return round
    return { ...round, attempts: [...round.attempts, { kind: 'skip' }] }
}

/** Попытка, на которой угадали (1…6), или null. */
export function winAttempt(round: SoloRound): number | null {
    const i = round.attempts.findIndex((a) => a.kind === 'right')
    return i < 0 ? null : i + 1
}

/** Строка для «поделиться»: 🟥 неверно, ⬛ пропуск, 🟩 угадал, ⬜ не использовано. Без названия трека. */
export function shareLine(round: SoloRound, title: string, url: string): string {
    const squares = Array.from({ length: STEP_COUNT }, (_, i) => {
        const a = round.attempts[i]
        return !a ? '⬜' : a.kind === 'right' ? '🟩' : a.kind === 'wrong' ? '🟥' : '⬛'
    }).join('')
    const won = winAttempt(round)
    return `${title}: ${won ? `${won}/${STEP_COUNT}` : `X/${STEP_COUNT}`}\n${squares}\n${url}`
}
