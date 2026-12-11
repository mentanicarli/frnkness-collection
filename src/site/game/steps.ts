/**
 * Угадай трек: отрезки, очки и тайминг раунда. Одни и те же числа
 * использует и одиночная игра, и соревнование; в базе (миграция
 * game_rooms) они продублированы — тест на SQL сверяет обе стороны.
 */

/** Длина отрезка на каждой из шести попыток, мс. */
export const STEP_LENGTHS_MS = [500, 1000, 2000, 4000, 8000, 15000] as const
export const STEP_COUNT = STEP_LENGTHS_MS.length

/** Очки за верный ответ на каждом отрезке. */
export const STEP_POINTS = [1000, 800, 600, 450, 300, 150] as const
/** Бонус за скорость: первый, второй и третий верно ответившие в раунде. */
export const SPEED_BONUS = [100, 50, 25] as const
/** Штраф за неверный ответ (вычитается из очков раунда, ниже нуля не уходит). */
export const WRONG_PENALTY = 50
/** Сколько неверных ответов можно дать в одном раунде. */
export const MAX_WRONG = 3
/** После неверного ответа поле ввода закрыто на столько мс. */
export const WRONG_LOCK_MS = 2000

/** Когда в соревновании начинается каждый отрезок (от начала раунда), мс. */
export const STEP_OFFSETS_MS = [0, 2000, 4500, 8000, 13500, 23000] as const
/** Подготовка перед раундом: сервер раскрывает трек за столько до первого отрезка, звук успевает загрузиться. */
export const COUNTDOWN_MS = 5000
/** Длина раунда соревнования, мс. */
export const ROUND_MS = 45000
/** Пауза с ответом и таблицей между раундами, мс. */
export const REVEAL_MS = 8000
/** Полный цикл раунда: отсчёт + раунд + пауза. */
export const ROUND_CYCLE_MS = COUNTDOWN_MS + ROUND_MS + REVEAL_MS

export const ROUND_OPTIONS = [5, 10, 15] as const
export const MAX_PLAYERS = 12

/** Номер отрезка (0…5), который идёт через elapsedMs после начала раунда. */
export function stepAt(elapsedMs: number): number {
    let step = 0
    for (let i = 0; i < STEP_OFFSETS_MS.length; i++) {
        if (elapsedMs >= STEP_OFFSETS_MS[i]) step = i
    }
    return step
}

/** Раунд идёт: от начала и до конца ROUND_MS. */
export const roundRunning = (elapsedMs: number): boolean => elapsedMs >= 0 && elapsedMs < ROUND_MS

/** Сколько секунд слышно к концу отрезка (для шкалы): накопленная длина. */
export function cumulativeMs(step: number): number {
    return STEP_LENGTHS_MS.slice(0, Math.min(step + 1, STEP_COUNT)).reduce((a, b) => a + b, 0)
}

/** Подпись отрезка: 0,5 · 1 · 2 · 4 · 8 · 15 с. */
export function stepLabel(step: number): string {
    const ms = STEP_LENGTHS_MS[Math.max(0, Math.min(step, STEP_COUNT - 1))]
    return `${String(ms / 1000).replace('.', ',')} с`
}
