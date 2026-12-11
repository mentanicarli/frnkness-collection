import { shallowReactive } from 'vue'
import { errorText } from '../social/api'
import { estimateOffset, type ClockSample } from '../rooms/sync'
import type { AnswerResult, GameApi, GameView } from './api'
import { isGameUnavailable } from './api'
import { poolFor, type GameSource } from './guess'
import type { SnippetPlayer } from './snippetPlayer'
import { STEP_LENGTHS_MS, STEP_OFFSETS_MS } from './steps'
import type { Releases } from '@/types'

/**
 * Соревнование на сайте: опрос состояния игры, часы сервера, расписание
 * отрезков и ответы. Все внешние вещи (база, звук, таймеры, каталог)
 * приходят через deps — тесты работают на подделках.
 *
 * Опрос, а не Realtime: состояние — функция серверного времени, а раз в пару
 * секунд спросить game_state для двенадцати человек дёшево.
 */

export const POLL_LOBBY_MS = 2000
export const POLL_PLAY_MS = 1000
/** После итогов узнаём, не создал ли кто-то новую игру. */
export const POLL_FINISHED_MS = 4000
export const CLOCK_KEEP = 10
/** За сколько мс до начала отрезка отдаём его звуку (Web Audio запускает точно). */
export const PLAY_LEAD_MS = 120
/** Столько подряд неудачных опросов — показываем «нет связи». */
export const OFFLINE_AFTER = 3

export interface GameDeps {
    api: GameApi
    player: SnippetPlayer
    /** Адрес звука трека; null — трека нет в каталоге. */
    audioUrl(trackId: string): string | null
    releases(): Releases
    favoriteIds(): string[]
    deviceNow(): number
    setTimer(fn: () => void, ms: number): unknown
    clearTimer(handle: unknown): void
}

export type GameStatus = 'idle' | 'loading' | 'ready' | 'closed' | 'error' | 'unavailable'
export type AudioStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface GameState {
    status: GameStatus
    view: GameView | null
    error: string
    offline: boolean
    audio: AudioStatus
    /** Звук разрешён браузером (нужно нажатие). */
    soundOn: boolean
    /** Последний мой ответ в этом раунде — для сообщения «верно / неверно». */
    lastAnswer: (AnswerResult & { round: number }) | null
    busy: boolean
}

/** Какие отрезки ещё предстоят и через сколько мс (серверное время). Чистая функция. */
export function planSteps(playStartMs: number, serverNowMs: number): { step: number; delayMs: number; lengthMs: number }[] {
    const out: { step: number; delayMs: number; lengthMs: number }[] = []
    STEP_OFFSETS_MS.forEach((off, step) => {
        const delayMs = playStartMs + off - serverNowMs
        if (delayMs >= 0) out.push({ step, delayMs, lengthMs: STEP_LENGTHS_MS[step] })
    })
    return out
}

export function createGameController(deps: GameDeps) {
    const state: GameState = shallowReactive({
        status: 'idle',
        view: null,
        error: '',
        offline: false,
        audio: 'idle',
        soundOn: false,
        lastAnswer: null,
        busy: false
    })
    let roomId: string | null = null
    let samples: ClockSample[] = []
    let offset = 0
    let pollTimer: unknown = null
    let stepTimers: unknown[] = []
    let failures = 0
    let epoch = 0 // растёт при каждом входе и выходе: старые ответы игнорируются
    let scheduledKey = ''
    let loadedTrack = ''

    const serverNow = (): number => deps.deviceNow() + offset

    function clearSteps() {
        for (const t of stepTimers) deps.clearTimer(t)
        stepTimers = []
        scheduledKey = ''
    }

    function stopAll() {
        if (pollTimer) deps.clearTimer(pollTimer)
        pollTimer = null
        clearSteps()
        deps.player.stop()
    }

    function addSample(sentAt: number, receivedAt: number, serverMs: number) {
        samples = [...samples, { sentAt, receivedAt, serverMs }].slice(-CLOCK_KEEP)
        const est = estimateOffset(samples)
        if (est) offset = est.offsetMs
    }

    async function loadAudio(trackId: string) {
        if (loadedTrack === trackId) return
        loadedTrack = trackId
        const url = deps.audioUrl(trackId)
        if (!url) {
            state.audio = 'error'
            return
        }
        state.audio = 'loading'
        try {
            await deps.player.load(url)
            if (loadedTrack === trackId) {
                state.audio = 'ready'
                // Звук догрузился посреди раунда: ставим оставшиеся отрезки.
                scheduledKey = ''
                if (state.view) schedule(state.view)
            }
        } catch {
            if (loadedTrack === trackId) state.audio = 'error'
        }
    }

    /** Подготовить звук и расписание отрезков для текущего раунда. */
    function schedule(view: GameView) {
        if ((view.phase !== 'countdown' && view.phase !== 'playing') || !view.track_id || view.play_start === null) {
            clearSteps()
            if (view.phase !== 'playing') deps.player.stop()
            return
        }
        void loadAudio(view.track_id)
        const key = `${view.id}:${view.cur_round}:${view.play_start}`
        if (key === scheduledKey) return
        clearSteps()
        scheduledKey = key
        const forEpoch = epoch
        const now = serverNow()
        for (const p of planSteps(view.play_start, now)) {
            const wait = Math.max(0, p.delayMs - PLAY_LEAD_MS)
            const lead = p.delayMs - wait
            stepTimers.push(
                deps.setTimer(() => {
                    if (forEpoch !== epoch || state.audio !== 'ready' || !state.soundOn) return
                    deps.player.play(p.lengthMs, lead)
                }, wait)
            )
        }
    }

    function apply(view: GameView) {
        state.view = view
        state.status = 'ready'
        state.error = ''
        if (state.lastAnswer && state.lastAnswer.round !== view.cur_round) state.lastAnswer = null
        schedule(view)
    }

    async function poll() {
        const id = roomId
        if (!id) return
        const forEpoch = epoch
        if (pollTimer) deps.clearTimer(pollTimer)
        pollTimer = null
        const sentAt = deps.deviceNow()
        try {
            const view = await deps.api.state(id)
            if (forEpoch !== epoch) return
            addSample(sentAt, deps.deviceNow(), view.now)
            failures = 0
            state.offline = false
            apply(view)
        } catch (e) {
            if (forEpoch !== epoch) return
            const code = (e as { code?: string }).code
            if (code === 'P0002' || code === '42501') {
                // Игру закрыли или нас выгнали.
                state.view = null
                state.status = 'closed'
                state.error = errorText(e)
                stopAll()
                roomId = null
                return
            }
            if (++failures >= OFFLINE_AFTER) state.offline = true
        }
        const phase = state.view?.phase
        if (forEpoch === epoch && roomId) {
            const wait = phase === 'finished' ? POLL_FINISHED_MS : phase === 'lobby' || !phase ? POLL_LOBBY_MS : POLL_PLAY_MS
            pollTimer = deps.setTimer(() => void poll(), wait)
        }
    }

    function begin(view: GameView) {
        epoch++
        stopAll()
        roomId = view.id
        samples = []
        offset = 0
        failures = 0
        loadedTrack = ''
        state.audio = 'idle'
        state.lastAnswer = null
        state.offline = false
        // Грубая оценка часов по ответу входа, пока не пришли пробы опроса.
        offset = view.now - deps.deviceNow()
        apply(view)
        pollTimer = deps.setTimer(() => void poll(), POLL_LOBBY_MS)
    }

    async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
        state.busy = true
        state.error = ''
        try {
            return await fn()
        } catch (e) {
            if (isGameUnavailable(e)) state.status = 'unavailable'
            state.error = errorText(e)
            return undefined
        } finally {
            state.busy = false
        }
    }

    return {
        state,
        serverNow,
        /** Нажатие кнопки: браузер разрешает звук только после него. */
        async enableSound(): Promise<void> {
            state.soundOn = await deps.player.unlock()
            if (state.view) schedule(state.view)
        },
        /** Открыть игру: войти по id (или вернуться в свою). */
        async open(id: string): Promise<boolean> {
            state.status = 'loading'
            state.error = ''
            const view = await run(() => deps.api.join(id))
            if (!view) {
                if ((state.status as GameStatus) !== 'unavailable') state.status = 'error'
                return false
            }
            begin(view)
            return true
        },
        async create(rounds: number, source: GameSource): Promise<string | null> {
            const view = await run(() => deps.api.create(rounds, source))
            if (!view) return null
            begin(view)
            return view.id
        },
        async start(source: GameSource): Promise<boolean> {
            const v = state.view
            if (!v) return false
            const pool = poolFor(deps.releases(), source, deps.favoriteIds())
            const view = await run(() => deps.api.start(v.id, pool))
            if (!view) return false
            apply(view)
            return true
        },
        /** Ответ; null — не принято (текст ошибки в state.error). */
        async answer(guessId: string): Promise<AnswerResult | null> {
            const v = state.view
            if (!v || v.phase !== 'playing') return null
            const res = await run(() => deps.api.answer(v.id, v.cur_round, guessId))
            if (!res) {
                void poll()
                return null
            }
            state.lastAnswer = { ...res, round: v.cur_round }
            if (res.correct) deps.player.stop()
            if (pollTimer) deps.clearTimer(pollTimer)
            void poll()
            return res
        },
        /** «Сыграть ещё раз»: новая игра с теми же настройками или заход в уже созданную. Возвращает её id. */
        async rematch(): Promise<string | null> {
            const v = state.view
            if (!v) return null
            const view = await run(() => deps.api.rematch(v.id))
            if (!view) return null
            begin(view)
            return view.id
        },
        async kick(userId: string) {
            const v = state.view
            if (v) await run(() => deps.api.kick(v.id, userId))
            void poll()
        },
        async invite(userId: string): Promise<boolean> {
            const v = state.view
            if (!v) return false
            return (await run(() => deps.api.invite(v.id, userId).then(() => true))) === true
        },
        async leave(): Promise<void> {
            const v = state.view
            epoch++
            stopAll()
            roomId = null
            state.view = null
            state.status = 'idle'
            if (v) await run(() => deps.api.leave())
        },
        async close(): Promise<void> {
            const v = state.view
            epoch++
            stopAll()
            roomId = null
            state.view = null
            state.status = 'idle'
            if (v) await run(() => deps.api.close(v.id))
        },
        /** Страница закрыта без выхода из игры: игра идёт дальше, мы просто перестаём слушать. */
        detach(): void {
            epoch++
            stopAll()
            roomId = null
            state.view = null
            state.status = 'idle'
            state.error = ''
        },
        refresh: () => poll()
    }
}

export type GameController = ReturnType<typeof createGameController>
