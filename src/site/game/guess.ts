import type { Releases } from '@/types'
import { normalizeForSearch } from '@/utils/search'
import { catalogTrackIds } from './daily'

/** Откуда берутся треки для игры. */
export type GameSource = { kind: 'all' } | { kind: 'release'; releaseId: string } | { kind: 'favorites' }

/** Названия, которые в каталоге повторяются (разные релизы): такие считаются одним и тем же ответом. */
const titleOf = (releases: Releases, id: string): string | null => {
    const rel = releases[id.slice(0, id.indexOf('/'))]
    const t = rel?.tracks.find((x) => x.id === id)
    return t ? normalizeForSearch(t.title) : null
}

/** Верный ли ответ: тот же трек или трек с тем же названием. */
export function isCorrectGuess(releases: Releases, guessId: string, targetId: string): boolean {
    if (guessId === targetId) return true
    const a = titleOf(releases, guessId)
    return a !== null && a === titleOf(releases, targetId)
}

/** Пул треков под источник; избранное пересекается с каталогом (недоступные и готовящиеся выпадают). */
export function poolFor(releases: Releases, source: GameSource, favoriteIds: readonly string[] = []): string[] {
    const all = catalogTrackIds(releases)
    if (source.kind === 'all') return all
    if (source.kind === 'release') {
        const rel = releases[source.releaseId]
        if (!rel || rel.upcoming) return []
        return rel.tracks.filter((t) => t.file).map((t) => t.id)
    }
    const set = new Set(all)
    return [...new Set(favoriteIds)].filter((id) => set.has(id))
}

/** Случайный трек из пула, не из `exclude`; null, если выбирать не из чего. */
export function pickRandom(pool: readonly string[], exclude: readonly string[] = [], rnd: () => number = Math.random): string | null {
    const left = pool.filter((id) => !exclude.includes(id))
    const from = left.length ? left : pool
    return from.length ? from[Math.floor(rnd() * from.length)] : null
}
