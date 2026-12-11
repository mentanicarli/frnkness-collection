import { describe, it, expect } from 'vitest'
import { fixtureReleases } from '../../../../tests/fixtures/catalog'
import { catalogTrackIds } from '../daily'
import type { GameApi, GameView } from '../api'
import { createGameController, planSteps, POLL_LOBBY_MS, PLAY_LEAD_MS } from '../gameStore'
import type { SnippetPlayer } from '../snippetPlayer'

const releases = fixtureReleases()
const ids = catalogTrackIds(releases)

/** Ручные часы и таймеры. */
function clock() {
    let t = 1_000_000
    let seq = 0
    const timers = new Map<number, { at: number; fn: () => void }>()
    return {
        now: () => t,
        set(fn: () => void, ms: number) {
            const id = ++seq
            timers.set(id, { at: t + ms, fn })
            return id
        },
        clear(h: unknown) {
            timers.delete(h as number)
        },
        async advance(ms: number) {
            const end = t + ms
            for (;;) {
                const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0]
                if (!next || next[1].at > end) break
                t = Math.max(t, next[1].at)
                timers.delete(next[0])
                next[1].fn()
                await Promise.resolve()
                await Promise.resolve()
            }
            t = end
        },
        pending: () => timers.size
    }
}

function fakePlayer() {
    const calls: { len: number; delay: number }[] = []
    let stops = 0
    const p: SnippetPlayer = {
        status: 'ready',
        unlock: async () => true,
        load: async () => undefined,
        play: (len, delay = 0) => void calls.push({ len, delay }),
        stop: () => void stops++,
        isPlaying: () => false,
        dispose: () => undefined
    }
    return { p, calls, stops: () => stops }
}

const view = (over: Partial<GameView> = {}): GameView => ({
    id: 'g1',
    owner: { id: 'u1', nick: 'A', avatar: 'initials:0' },
    owner_id: 'u1',
    rounds: 5,
    source: { kind: 'all' },
    phase: 'lobby',
    now: 0,
    cur_round: -1,
    round_start: null,
    play_start: null,
    round_end: null,
    reveal_end: null,
    track_id: null,
    members: [],
    history: [],
    me: { wrong: 0, solved: false, locked_until: null, is_member: true },
    ...over
})

describe('planSteps', () => {
    it('показывает только предстоящие отрезки', () => {
        expect(planSteps(10_000, 7_000).map((p) => [p.step, p.delayMs, p.lengthMs])).toEqual([
            [0, 3000, 500], [1, 5000, 1000], [2, 7500, 2000], [3, 11000, 4000], [4, 16500, 8000], [5, 26000, 15000]
        ])
        expect(planSteps(10_000, 10_000 + 4500).map((p) => p.step)).toEqual([2, 3, 4, 5])
        expect(planSteps(10_000, 10_000 + 4501).map((p) => p.step)).toEqual([3, 4, 5])
        expect(planSteps(10_000, 99_000)).toEqual([])
    })
})

describe('контроллер соревнования', () => {
    function setup(states: GameView[], extra: Partial<GameApi> = {}) {
        const c = clock()
        const pl = fakePlayer()
        let i = 0
        const calls: string[] = []
        const api = {
            join: async () => states[0],
            state: async () => {
                calls.push('state')
                return states[Math.min(++i, states.length - 1)]
            },
            answer: async (_r: string, round: number, g: string) => {
                calls.push(`answer:${round}:${g}`)
                return { correct: true, step: 1, points: 850, wrong: 0 }
            },
            leave: async () => void calls.push('leave'),
            close: async () => void calls.push('close'),
            start: async (_r: string, pool: string[]) => {
                calls.push(`start:${pool.length}`)
                return states[0]
            },
            ...extra
        } as unknown as GameApi
        const ctl = createGameController({
            api,
            player: pl.p,
            audioUrl: (id) => (id.startsWith('nope') ? null : `/audio/${id}.mp3`),
            releases: () => releases,
            favoriteIds: () => [],
            deviceNow: c.now,
            setTimer: (fn, ms) => c.set(fn, ms),
            clearTimer: c.clear
        })
        return { c, pl, ctl, calls }
    }

    it('вход, опрос каждые 2 секунды, закрытая игра останавливает опрос', async () => {
        const closed = Object.assign(new Error('Игра закрыта'), { code: 'P0002' })
        const { c, ctl, calls } = setup([view()], {
            state: async () => {
                throw closed
            }
        })
        expect(await ctl.open('g1')).toBe(true)
        expect(ctl.state.status).toBe('ready')
        await c.advance(POLL_LOBBY_MS + 1)
        expect(ctl.state.status).toBe('closed')
        expect(ctl.state.view).toBeNull()
        expect(c.pending()).toBe(0)
        expect(calls).toEqual([])
    })

    it('нет связи после трёх сбоев подряд, возвращается после успеха', async () => {
        let fail = true
        const { c, ctl } = setup([view()], {
            state: async () => {
                if (fail) throw new Error('net')
                return view()
            }
        })
        await ctl.open('g1')
        for (let k = 0; k < 3; k++) await c.advance(2100)
        expect(ctl.state.offline).toBe(true)
        fail = false
        await c.advance(2100)
        expect(ctl.state.offline).toBe(false)
    })

    it('часы сервера: сдвиг берётся из ответов', async () => {
        const c0 = clock()
        const base = c0.now()
        const { ctl } = setup([view({ now: base + 5000 })])
        await ctl.open('g1')
        expect(Math.abs(ctl.serverNow() - (base + 5000))).toBeLessThan(5)
    })

    it('отрезки ставятся по серверному расписанию и только при включённом звуке', async () => {
        const c = clock()
        const base = c.now()
        const playing = view({ phase: 'countdown', cur_round: 0, track_id: ids[0], round_start: base, play_start: base + 3000, round_end: base + 48000, reveal_end: base + 56000, now: base })
        const pl = fakePlayer()
        const api = { join: async () => playing, state: async () => playing } as unknown as GameApi
        const ctl = createGameController({
            api, player: pl.p, audioUrl: (id) => `/audio/${id}.mp3`, releases: () => releases, favoriteIds: () => [],
            deviceNow: c.now, setTimer: (fn, ms) => c.set(fn, ms), clearTimer: c.clear
        })
        await ctl.open('g1')
        await ctl.enableSound()
        await Promise.resolve()
        await c.advance(3000 - PLAY_LEAD_MS + 5)
        expect(pl.calls).toEqual([{ len: 500, delay: PLAY_LEAD_MS }])
        await c.advance(2000)
        expect(pl.calls.map((x) => x.len)).toEqual([500, 1000])
        await ctl.leave()
        const before = pl.calls.length
        await c.advance(60_000)
        expect(pl.calls.length).toBe(before)
    })

    it('ответ уходит с номером раунда, звук останавливается при верном', async () => {
        const c = clock()
        const base = c.now()
        const playing = view({ phase: 'playing', cur_round: 2, track_id: ids[0], round_start: base - 5000, play_start: base - 2000, round_end: base + 43000, now: base })
        const { ctl, calls, pl } = setup([playing])
        void c
        await ctl.open('g1')
        const before = pl.stops()
        const r = await ctl.answer(ids[1])
        expect(r).toMatchObject({ correct: true, points: 850 })
        expect(calls).toContain(`answer:2:${ids[1]}`)
        expect(pl.stops()).toBeGreaterThan(before)
        expect(ctl.state.lastAnswer).toMatchObject({ round: 2, points: 850 })
    })

    it('ответ вне раунда не отправляется', async () => {
        const { ctl, calls } = setup([view()])
        await ctl.open('g1')
        expect(await ctl.answer('a/b')).toBeNull()
        expect(calls.filter((x) => x.startsWith('answer'))).toEqual([])
    })

    it('старт отправляет пул каталога под источник', async () => {
        const { ctl, calls } = setup([view()])
        await ctl.open('g1')
        await ctl.start({ kind: 'all' })
        expect(calls).toContain(`start:${ids.length}`)
    })

    it('миграция не применена — «недоступно»', async () => {
        const { ctl } = setup([view()], {
            join: async () => {
                throw Object.assign(new Error('x'), { code: 'PGRST202' })
            }
        })
        expect(await ctl.open('g1')).toBe(false)
        expect(ctl.state.status).toBe('unavailable')
    })

    it('выход и закрытие чистят таймеры', async () => {
        const { c, ctl, calls } = setup([view()])
        await ctl.open('g1')
        await ctl.leave()
        expect(calls).toContain('leave')
        expect(c.pending()).toBe(0)
        await ctl.open('g1')
        await ctl.close()
        expect(calls).toContain('close')
        expect(c.pending()).toBe(0)
    })
})

describe('после итогов', () => {
    function mk(states: GameView[], rematch: () => Promise<GameView>) {
        const c = clock()
        let i = 0
        const api = { join: async () => states[0], state: async () => states[Math.min(++i, states.length - 1)], rematch } as unknown as GameApi
        const ctl = createGameController({
            api, player: fakePlayer().p, audioUrl: () => null, releases: () => releases, favoriteIds: () => [],
            deviceNow: c.now, setTimer: (fn, ms) => c.set(fn, ms), clearTimer: c.clear
        })
        return { c, ctl }
    }
    it('опрос идёт реже и узнаёт о новой игре', async () => {
        const fin = view({ phase: 'finished', cur_round: 4 })
        const { c, ctl } = mk([fin, fin, { ...fin, rematch: 'g2' }], async () => view())
        await ctl.open('g1')
        await c.advance(3900)
        expect(ctl.state.view?.rematch).toBeUndefined()
        await c.advance(10_000)
        expect(ctl.state.view?.rematch).toBe('g2')
    })
    it('«ещё раз» переключает контроллер на новую игру', async () => {
        const fin = view({ phase: 'finished', cur_round: 4 })
        const { ctl } = mk([fin], async () => view({ id: 'g2' }))
        await ctl.open('g1')
        expect(await ctl.rematch()).toBe('g2')
        expect(ctl.state.view?.id).toBe('g2')
        expect(ctl.state.view?.phase).toBe('lobby')
    })
})
