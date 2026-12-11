// Экран «Угадай трек» в одиночку: подсказки, попытки, пропуск, итог, прогресс дня.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('@/config', () => {
    const track = (rel: string, n: number, title: string) => ({ id: `${rel}/t${n}`, num: n, title, file: `${rel}${n}.mp3`, lyricsFile: `0${n}-t${n}.txt` })
    return {
        SUPABASE_URL: '',
        SUPABASE_ANON_KEY: '',
        releases: {
            a: { type: 'album', title: 'Альбом А', year: '2026', cover: 'a.jpg', audioPath: 'audio/a/', lyricsPath: 'l/a/', tracks: [track('a', 1, 'Первый'), track('a', 2, 'Второй'), track('a', 3, 'Третий')] }
        }
    }
})

const snippets = {
    status: 'ready',
    unlock: vi.fn(async () => true),
    load: vi.fn(async () => undefined),
    play: vi.fn(),
    stop: vi.fn(),
    isPlaying: () => false,
    dispose: vi.fn()
}
vi.mock('../game', () => ({
    soloSnippets: snippets,
    audioUrlOf: (id: string) => `/audio/${id}.mp3`,
    pauseMainPlayer: vi.fn()
}))
vi.mock('../social/favorites', () => ({ favorites: { ids: new Set<string>(), items: [] } }))
vi.mock('../social/notice', () => ({ showNotice: vi.fn() }))

const { default: GameSoloPage } = await import('../pages/GameSoloPage.vue')
const { mskDay, dailyTrackId, catalogTrackIds } = await import('../game/daily')
const { releases } = await import('@/config')

const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
    await nextTick()
}

let app: ReturnType<typeof createApp> | null = null
let host: HTMLElement | null = null

async function mount(mode: 'daily' | 'free') {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/game', name: 'game', component: { render: () => null } },
            { path: '/game/:mode', name: 'game-solo', component: GameSoloPage },
            { path: '/track/:releaseId/:slug', name: 'track', component: { render: () => null } }
        ]
    })
    await router.push(`/game/${mode}`)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h('div', [h(GameSoloPage)]) })
    app.use(router)
    app.mount(host)
    await flush()
    return host
}

beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('frnk-game-intro', '1')
    vi.clearAllMocks()
})
afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
})

const pick = async (el: HTMLElement, text: string) => {
    const input = el.querySelector<HTMLInputElement>('[data-testid="game-input"]')!
    input.value = text
    input.dispatchEvent(new Event('input'))
    await nextTick()
    const opts = [...el.querySelectorAll<HTMLElement>('[data-testid="game-option"]')]
    return opts
}

describe('одиночная игра', () => {
    it('ежедневный: трек дня, неверный ответ двигает отрезок и сохраняется, верный заканчивает день', async () => {
        const ids = catalogTrackIds(releases)
        const target = dailyTrackId(ids, mskDay(Date.now()))!
        const other = ids.find((i) => i !== target)!
        const titleOf = (id: string) => releases.a.tracks.find((t) => t.id === id)!.title
        const el = await mount('daily')
        expect(snippets.load).toHaveBeenCalledWith(`/audio/${target}.mp3`)
        expect(el.querySelectorAll('[data-testid="game-row"]')).toHaveLength(6)

        const opts = await pick(el, titleOf(other).slice(0, 3))
        expect(opts.map((o) => o.textContent)).toEqual([expect.stringContaining(titleOf(other))])
        opts[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        await flush()
        const rows = [...el.querySelectorAll('[data-testid="game-row"]')]
        expect(rows[0].getAttribute('data-kind')).toBe('wrong')
        expect(rows[1].classList.contains('current')).toBe(true)
        expect(snippets.play).toHaveBeenLastCalledWith(1000, 0, expect.any(Function))
        expect(JSON.parse(localStorage.getItem('frnk-game-daily')!).attempts).toHaveLength(1)

        // Неверный ответ не предлагается повторно.
        expect((await pick(el, titleOf(other).slice(0, 3))).length).toBe(0)

        const right = await pick(el, titleOf(target).slice(0, 3))
        right[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        await flush()
        expect(el.querySelector('[data-testid="game-verdict"]')!.textContent).toContain('попытки 2 из 6')
        expect(el.querySelector('[data-testid="game-answer"]')!.textContent).toBe(titleOf(target))
        expect(JSON.parse(localStorage.getItem('frnk-game-daily-stats')!)).toMatchObject({ streak: 1, played: 1, won: 1 })
        expect(el.querySelector('[data-testid="game-share"]')).toBeTruthy()
    })

    it('ежедневный: после перезагрузки сохранённые попытки на месте, законченный день не сбрасывается', async () => {
        const ids = catalogTrackIds(releases)
        const day = mskDay(Date.now())
        const target = dailyTrackId(ids, day)!
        localStorage.setItem('frnk-game-daily', JSON.stringify({ day, attempts: [{ kind: 'skip' }, { kind: 'right', guessId: target }] }))
        const el = await mount('daily')
        expect(el.querySelector('[data-testid="game-result"]')).toBeTruthy()
        expect(el.querySelector('[data-testid="game-verdict"]')!.textContent).toContain('попытки 2 из 6')
        // Вчерашний прогресс не подхватывается.
        app?.unmount(); host?.remove()
        localStorage.setItem('frnk-game-daily', JSON.stringify({ day: day - 1, attempts: [{ kind: 'skip' }] }))
        const el2 = await mount('daily')
        expect([...el2.querySelectorAll('[data-testid="game-row"]')].every((r) => r.getAttribute('data-kind') === 'empty')).toBe(true)
    })

    it('шесть пропусков — трек не угадан, показывается ответ', async () => {
        const el = await mount('daily')
        for (let i = 0; i < 6; i++) {
            el.querySelector<HTMLButtonElement>('[data-testid="game-skip"]')!.click()
            await flush()
        }
        expect(el.querySelector('[data-testid="game-verdict"]')!.textContent).toContain('Не угадано')
        expect(JSON.parse(localStorage.getItem('frnk-game-daily-stats')!)).toMatchObject({ streak: 0, played: 1, won: 0 })
    })

    it('свободная игра стартует сразу, без отдельного экрана настройки', async () => {
        const el = await mount('free')
        expect(el.querySelector('[data-testid="free-setup"]')).toBeNull()
        expect(el.querySelectorAll('[data-testid="game-row"]')).toHaveLength(6)
        expect(el.querySelectorAll('.gm-seg')).toHaveLength(6)
        for (let i = 0; i < 6; i++) {
            el.querySelector<HTMLButtonElement>('[data-testid="game-skip"]')!.click()
            await flush()
        }
        expect(el.querySelector('[data-testid="game-next"]')).toBeTruthy()
        expect(localStorage.getItem('frnk-game-daily')).toBeNull()
        el.querySelector<HTMLButtonElement>('[data-testid="game-next"]')!.click()
        await flush()
        expect(el.querySelector('[data-testid="game-result"]')).toBeNull()
    })

    it('избранное пустое — понятное сообщение', async () => {
        const el = await mount('free')
        const select = el.querySelector<HTMLSelectElement>('[data-testid="free-source-select"]')!
        select.value = 'favorites'
        select.dispatchEvent(new Event('change'))
        await flush()
        expect(el.querySelector('[data-testid="free-error"]')!.textContent).toContain('избранном')
    })

    it('правила показываются один раз', async () => {
        localStorage.removeItem('frnk-game-intro')
        await mount('free')
        expect(document.querySelector('[data-testid="game-intro"]')).toBeTruthy()
        document.querySelector<HTMLButtonElement>('[data-testid="game-intro-ok"]')!.click()
        await flush()
        expect(localStorage.getItem('frnk-game-intro')).toBe('1')
        app?.unmount()
        host?.remove()
        document.body.querySelectorAll('[data-testid="modal-backdrop"]').forEach((n) => n.remove())
        await mount('free')
        expect(document.querySelector('[data-testid="game-intro"]')).toBeNull()
    })
})
