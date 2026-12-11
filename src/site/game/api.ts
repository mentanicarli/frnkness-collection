import { type Profile, rpc } from '../social/api'
import type { GameSource } from './guess'

/**
 * Обращения сайта к соревнованию (supabase/migrations/20261213120000_game_rooms.sql).
 * Только RPC: права, лимиты и ошибки (готовым русским текстом) — на стороне базы.
 */

export type GamePhase = 'lobby' | 'countdown' | 'playing' | 'reveal' | 'finished'

export interface GameMember {
    user: Profile
    is_owner: boolean
    /** false — вышел из идущей игры; очки остаются в таблице. */
    active: boolean
    online: boolean
    points: number
    solved: number
    step_sum: number
    /** Угадал текущий раунд. */
    done: boolean
}

export interface RoundAnswer {
    user_id: string
    step: number
    points: number
    elapsed_ms: number
}

export interface RoundHistory {
    round: number
    track_id: string
    answers: RoundAnswer[]
}

export interface GameView {
    id: string
    owner: Profile
    owner_id: string
    rounds: number
    source: GameSource
    phase: GamePhase
    /** Серверное время (мс) в момент ответа. */
    now: number
    cur_round: number
    round_start: number | null
    play_start: number | null
    round_end: number | null
    reveal_end: number | null
    /** Трек текущего раунда: известен с начала отсчёта. */
    track_id: string | null
    members: GameMember[]
    history: RoundHistory[]
    me: { wrong: number; solved: boolean; locked_until: number | null; is_member: boolean }
    /** Новая игра «ещё раз», пока она собирает игроков (после итогов). */
    rematch?: string | null
}

export type GameInfo = {
    id: string
    owner: Profile
    rounds: number
    source: GameSource
    started: boolean
    finished: boolean
    players: number
    kicked: boolean
}

export interface GameMine {
    room_id: string
    owner: Profile
    rounds: number
    started: boolean
    finished: boolean
}

export interface GameInvite {
    room_id: string
    rounds: number
    from: Profile
    created_at: string
}

export interface AnswerResult {
    correct: boolean
    step: number
    points: number
    wrong: number
}

export interface GameApi {
    create(rounds: number, source: GameSource): Promise<GameView>
    info(roomId: string): Promise<GameInfo>
    join(roomId: string): Promise<GameView>
    leave(): Promise<void>
    close(roomId: string): Promise<void>
    my(): Promise<GameMine | null>
    state(roomId: string): Promise<GameView>
    start(roomId: string, pool: string[]): Promise<GameView>
    rematch(roomId: string): Promise<GameView>
    answer(roomId: string, round: number, guessId: string): Promise<AnswerResult>
    kick(roomId: string, userId: string): Promise<void>
    invite(roomId: string, userId: string): Promise<void>
    invitesList(): Promise<GameInvite[]>
    invitesCount(): Promise<number>
    inviteDismiss(roomId: string): Promise<void>
}

export const gameApi: GameApi = {
    create: (rounds, source) => rpc<GameView>('game_create', { p_rounds: rounds, p_source: source }),
    info: (roomId) => rpc<GameInfo>('game_info', { p_room: roomId }),
    join: (roomId) => rpc<GameView>('game_join', { p_room: roomId }),
    leave: async () => {
        await rpc<null>('game_leave')
    },
    close: async (roomId) => {
        await rpc<null>('game_close', { p_room: roomId })
    },
    my: () => rpc<GameMine | null>('game_my'),
    state: (roomId) => rpc<GameView>('game_state', { p_room: roomId }),
    start: (roomId, pool) => rpc<GameView>('game_start', { p_room: roomId, p_pool: pool }),
    rematch: (roomId) => rpc<GameView>('game_rematch', { p_room: roomId }),
    answer: (roomId, round, guessId) => rpc<AnswerResult>('game_answer', { p_room: roomId, p_round: round, p_guess: guessId }),
    kick: async (roomId, userId) => {
        await rpc<null>('game_kick', { p_room: roomId, p_user: userId })
    },
    invite: async (roomId, userId) => {
        await rpc<null>('game_invite', { p_room: roomId, p_user: userId })
    },
    invitesList: async () => (await rpc<GameInvite[]>('game_invites_list')) ?? [],
    invitesCount: async () => Number(await rpc<number>('game_invites_count')) || 0,
    inviteDismiss: async (roomId) => {
        await rpc<null>('game_invite_dismiss', { p_room: roomId })
    }
}

/** Миграция игры не применена: функций в базе ещё нет — соревнование «пока недоступно». */
export function isGameUnavailable(e: unknown): boolean {
    const x = e as { code?: string; message?: string } | null
    return !!x && (x.code === 'PGRST202' || x.code === '42883')
}
