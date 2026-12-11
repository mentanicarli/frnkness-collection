// Экран соревнования: каждая фаза показывается, кнопки зовут нужные действия.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, shallowReactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('@/config', () => {
    const track = (n: number, title: string) => ({ id: `a/t${n}`, num: n, title, file: `a${n}.mp3`, lyricsFile: `0${n}-t${n}.txt` })
    return { SUPABASE_URL: '', SUPABASE_ANON_KEY: '', releases: { a: { type: 'album', title: 'Альбом А', year: '2026', cover: 'a.jpg', audioPath: 'audio/a/', lyricsPath: 'l/a/', tracks: [track(1, 'Первый'), track(2, 'Второй')] } } }
})

const GID = '11111111-1111-4111-8111-111111111111'
const me = { id: 'u1', nick: 'Яна', avatar: 'initials:0' }
const peer = { id: 'u2', nick: 'Второй', avatar: 'initials:1' }

const game = shallowReactive({ status: 'ready', view: null as any, error: '', offline: false, audio: 'ready', soundOn: true, lastAnswer: null as any, busy: false })
const games = {
    serverNow: () => Date.now(),
    enableSound: vi.fn(async () => undefined),
    open: vi.fn(async () => true),
    start: vi.fn(async () => true),
    answer: vi.fn(async () => ({ correct: true, step: 0, points: 1100, wrong: 0 })),
    kick: vi.fn(async () => undefined),
    invite: vi.fn(async () => true),
    leave: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    rematch: vi.fn(async () => 'new-room-id')
}
vi.mock('../game', () => ({ game, games, gameLink: () => 'x', pauseMainPlayer: vi.fn() }))
vi.mock('../game/api', () => ({
    gameApi: { info: vi.fn(async () => ({ id: GID, owner: { id: 'u1', nick: 'Яна', avatar: 'initials:0' }, rounds: 5, source: { kind: 'all' }, started: false, finished: false, players: 1, kicked: false })) }
}))
vi.mock('../rooms', () => ({ room: { roomId: null } }))
vi.mock('../session', () => ({ session: { user: { id: 'u1' } } }))
vi.mock('../social/notice', () => ({ showNotice: vi.fn() }))
vi.mock('../social/api', () => ({ api: { friendsList: vi.fn(async () => ({ friends: [] })) }, errorText: () => 'ошибка' }))

const { default: GameRoomPage } = await import('../pages/GameRoomPage.vue')

const member = (u: typeof me, over = {}) => ({ user: u, is_owner: u.id === 'u1', active: true, online: true, points: 0, solved: 0, step_sum: 0, done: false, ...over })
const base = () => ({
    id: GID, owner: me, owner_id: 'u1', rounds: 5, source: { kind: 'all' }, phase: 'lobby', now: Date.now(), cur_round: -1,
    round_start: null, play_start: null, round_end: null, reveal_end: null, track_id: null,
    members: [member(me), member(peer)], history: [], me: { wrong: 0, solved: false, locked_until: null, is_member: true }
})

let app: ReturnType<typeof createApp> | null = null
let host: HTMLElement | null = null
const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
    await nextTick()
}
async function mount() {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/u/:nick', name: 'user', component: { render: () => null } }, { path: '/game', name: 'game', component: { render: () => null } }, { path: '/game/room/:id', name: 'game-room', component: GameRoomPage }] })
    await router.push(`/game/room/${GID}`)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(GameRoomPage) })
    app.use(router)
    app.mount(host)
    await flush()
    return host
}
const click = async (el: HTMLElement, id: string) => {
    el.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click()
    await flush()
}

beforeEach(() => {
    vi.clearAllMocks()
    game.view = null
    game.status = 'ready'
    game.error = ''
})
afterEach(() => {
    app?.unmount()
    host?.remove()
})

describe('страница соревнования', () => {
    it('не в игре: карточка и «Войти в игру»', async () => {
        const el = await mount()
        await click(el, 'room-join')
        expect(games.enableSound).toHaveBeenCalled()
        expect(games.open).toHaveBeenCalledWith(GID)
    })

    it('сбор: хозяин запускает, кнопка закрыта без двоих на связи', async () => {
        game.view = base()
        const el = await mount()
        expect(el.querySelector('[data-testid="room-title"]')!.textContent).toContain('Яна')
        await click(el, 'room-start')
        expect(games.start).toHaveBeenCalledWith({ kind: 'all' })
        game.view = { ...base(), members: [member(me)] }
        await flush()
        expect(el.querySelector<HTMLButtonElement>('[data-testid="room-start"]')!.disabled).toBe(true)
    })

    it('сбор: гость видит «Выйти», а не «Старт»', async () => {
        game.view = { ...base(), owner: peer, owner_id: 'u2', members: [member(peer, { is_owner: true }), member(me, { is_owner: false })] }
        const el = await mount()
        expect(el.querySelector('[data-testid="room-start"]')).toBeNull()
        await click(el, 'room-leave')
        expect(games.leave).toHaveBeenCalled()
    })

    it('отсчёт, раунд, показ ответа, итоги', async () => {
        const t0 = Date.now()
        game.view = { ...base(), phase: 'countdown', cur_round: 0, round_start: t0, play_start: t0 + 3000, round_end: t0 + 48000, reveal_end: t0 + 56000, track_id: 'a/t1' }
        const el = await mount()
        expect(el.querySelector('[data-testid="game-countdown"]')).toBeTruthy()

        game.view = { ...game.view, phase: 'playing', round_start: t0 - 5000, play_start: t0 - 2000 }
        await flush()
        expect(el.querySelector('[data-testid="game-timer"]')).toBeTruthy()
        expect(JSON.stringify(el.innerHTML)).not.toContain('Первый')
        const input = el.querySelector<HTMLInputElement>('[data-testid="game-input"]')!
        input.value = 'Втор'
        input.dispatchEvent(new Event('input'))
        await nextTick()
        el.querySelector('[data-testid="game-option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        await flush()
        expect(games.answer).toHaveBeenCalledWith('a/t2')

        game.view = { ...game.view, me: { wrong: 1, solved: false, locked_until: Date.now() + 60_000, is_member: true } }
        await flush()
        expect(el.querySelector<HTMLInputElement>('[data-testid="game-input"]')!.disabled).toBe(true)
        expect(el.querySelector('[data-testid="game-verdict"]')!.textContent).toContain('Подожди')

        game.view = { ...game.view, phase: 'reveal', history: [{ round: 0, track_id: 'a/t1', answers: [{ user_id: 'u2', step: 0, points: 1100, elapsed_ms: 400 }] }] }
        await flush()
        expect(el.querySelector('[data-testid="game-answer"]')!.textContent).toBe('Первый')

        game.view = {
            ...game.view, phase: 'finished',
            members: [member(me, { points: 300, solved: 1 }), member(peer, { points: 1100, solved: 1 })]
        }
        await flush()
        const rows = [...el.querySelectorAll('[data-testid="scoreboard-row"]')]
        expect(rows.map((r) => r.querySelector('[data-testid="scoreboard-points"]')!.textContent)).toEqual(['1100', '300'])
        expect(el.querySelectorAll('[data-testid="history-item"]')).toHaveLength(1)
        expect(el.querySelectorAll('[data-testid="podium-slot"]')).toHaveLength(2)
        await click(el, 'results-leave')
        expect(games.leave).toHaveBeenCalled()
    })

    it('в раунде видно, кто уже ответил', async () => {
        const t0 = Date.now()
        game.view = { ...base(), phase: 'playing', cur_round: 0, round_start: t0 - 5000, play_start: t0 - 2000, round_end: t0 + 40000, reveal_end: t0 + 48000, track_id: 'a/t1', members: [member(me), member(peer, { done: true })] }
        const el = await mount()
        const chips = [...el.querySelectorAll('[data-testid="answer-chip"]')]
        expect(chips.map((c) => c.getAttribute('data-done'))).toEqual(['0', '1'])
        expect(el.querySelector('[data-testid="answer-progress"]')!.textContent).toContain('1 из 2')
    })

    it('после итогов: «Сыграть ещё раз» создаёт новую игру и переходит в неё', async () => {
        game.view = { ...base(), phase: 'finished', members: [member(me, { points: 10 }), member(peer, { points: 20 })] }
        const el = await mount()
        expect(el.querySelector('[data-testid="results-again"]')!.textContent).toContain('Сыграть ещё раз')
        await click(el, 'results-again')
        expect(games.rematch).toHaveBeenCalled()
    })

    it('если кто-то уже создал новую игру — кнопка зовёт войти', async () => {
        game.view = { ...base(), phase: 'finished', rematch: 'x', members: [member(me), member(peer)] }
        const el = await mount()
        expect(el.querySelector('[data-testid="results-again"]')!.textContent).toContain('Войти в новую игру')
    })
})
