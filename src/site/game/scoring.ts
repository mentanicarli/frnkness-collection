import { MAX_WRONG, SPEED_BONUS, STEP_COUNT, STEP_POINTS, WRONG_PENALTY } from './steps'

/**
 * Очки раунда: верный ответ на отрезке `step` (0…5) даёт STEP_POINTS[step],
 * плюс бонус за скорость, если ты среди первых троих верно ответивших
 * (`rank` — сколько человек ответили верно до тебя). Каждый неверный ответ
 * до верного снимает WRONG_PENALTY. Меньше нуля очки раунда не бывают.
 */
export function roundPoints(step: number, rank: number, wrongBefore: number): number {
    if (!Number.isInteger(step) || step < 0 || step >= STEP_COUNT) return 0
    const bonus = rank >= 0 && rank < SPEED_BONUS.length ? SPEED_BONUS[rank] : 0
    const wrong = Math.max(0, Math.min(wrongBefore, MAX_WRONG))
    return Math.max(0, STEP_POINTS[step] + bonus - WRONG_PENALTY * wrong)
}

export interface ScoreRow {
    userId: string
    points: number
    /** Сколько раундов угадано. */
    solved: number
    /** Сумма отрезков угаданных раундов — для ничьей: меньше — выше. */
    stepSum: number
}

/** Таблица: больше очков — выше; при равенстве — больше угадано, затем быстрее; затем по id (стабильно). */
export function rankRows<T extends ScoreRow>(rows: readonly T[]): T[] {
    return [...rows].sort(
        (a, b) => b.points - a.points || b.solved - a.solved || a.stepSum - b.stepSum || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0)
    )
}

/** Места с учётом ничьих: равные очки, угадано и скорость — одно место (1, 1, 3…). */
export function placeOf<T extends ScoreRow>(sorted: readonly T[], i: number): number {
    let p = i
    while (p > 0 && sorted[p - 1].points === sorted[i].points && sorted[p - 1].solved === sorted[i].solved && sorted[p - 1].stepSum === sorted[i].stepSum) p--
    return p + 1
}
