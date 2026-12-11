import { releases } from '@/config'
import { buildAssetUrl } from '@/utils/helpers'
import { findTrackById } from '@/utils/trackIds'
import { togglePlay } from '../player/engine'
import { player } from '../player/state'
import { favorites } from '../social/favorites'
import { gameApi } from './api'
import { createGameController } from './gameStore'
import { createSnippetPlayer } from './snippetPlayer'

/**
 * Соревнование этой вкладки: настоящие зависимости (Supabase, звук отрезков,
 * каталог сайта) для контроллера из ./gameStore.ts. Экраны читают `game`,
 * действия вызывают у `games`. Игра не касается главного плеера, статистики
 * и «сейчас слушает» — отрезки не считаются прослушиванием.
 */

const snippets = createSnippetPlayer()

export function audioUrlOf(trackId: string): string | null {
    const ref = findTrackById(releases, trackId)
    if (!ref) return null
    const release = releases[ref.releaseId]
    return buildAssetUrl(release.audioPath, release.tracks[ref.trackIndex].file)
}

export const games = createGameController({
    api: gameApi,
    player: snippets,
    audioUrl: audioUrlOf,
    releases: () => releases,
    favoriteIds: () => [...favorites.ids],
    deviceNow: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
})

export const game = games.state

/** Звук отрезков для одиночной игры. */
export const soloSnippets = createSnippetPlayer()

/** Музыка сайта уступает игре: на время игры главный плеер на паузе. */
export function pauseMainPlayer(): void {
    if (player.isPlaying) togglePlay()
}

/** Ссылка на игру, которую можно отправить друзьям. */
export function gameLink(id: string, resolveHref: (id: string) => string): string {
    return new URL(resolveHref(id), window.location.href).href
}
