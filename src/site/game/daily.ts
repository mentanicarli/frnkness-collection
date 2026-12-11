import type { Releases } from '@/types'

/**
 * «Ежедневный»: один и тот же трек у всех в течение суток по Москве.
 * Треки идут перемешанными кругами без повторов внутри круга: порядок
 * круга задаётся числом круга, поэтому он одинаков у всех и не требует
 * сервера. Каталог растёт — круг пересчитывается, это допустимо.
 */

const DAY_MS = 86_400_000
const MSK_OFFSET_MS = 3 * 3_600_000

/** Целый номер суток по Москве. */
export function mskDay(nowMs: number): number {
    return Math.floor((nowMs + MSK_OFFSET_MS) / DAY_MS)
}

/** «2026-12-11» для номера суток. */
export function dayKey(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

function mulberry32(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** Все доступные для игры треки каталога: без готовящихся релизов и без треков без файла. */
export function catalogTrackIds(releases: Releases): string[] {
    const out: string[] = []
    for (const release of Object.values(releases)) {
        if (release.upcoming) continue
        for (const t of release.tracks) if (t.file) out.push(t.id)
    }
    return out
}

/** Трек дня; null, если каталог пуст. */
export function dailyTrackId(ids: readonly string[], day: number): string | null {
    if (!ids.length) return null
    const sorted = [...ids].sort()
    const cycle = Math.floor(day / sorted.length)
    const pos = ((day % sorted.length) + sorted.length) % sorted.length
    const rnd = mulberry32(cycle * 2654435761 + 12345)
    for (let i = sorted.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1))
        ;[sorted[i], sorted[j]] = [sorted[j], sorted[i]]
    }
    return sorted[pos]
}
