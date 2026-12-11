import { describe, it, expect } from 'vitest'
import { fixtureReleases } from '../../../../tests/fixtures/catalog'
import { catalogTrackIds, dailyTrackId, dayKey, mskDay } from '../daily'
import { isCorrectGuess, pickRandom, poolFor } from '../guess'
import { rankRows, placeOf, roundPoints } from '../scoring'
import { applyGuess, applySkip, currentStep, newRound, roundStatus, shareLine, winAttempt } from '../soloGame'
import { emptyStats, loadProgress, loadStats, recordDay, saveProgress, visibleStreak } from '../dailyStore'
import { STEP_LENGTHS_MS, STEP_OFFSETS_MS, ROUND_MS, cumulativeMs, stepAt, stepLabel } from '../steps'

const releases = fixtureReleases()
const ids = catalogTrackIds(releases)

describe('отрезки', () => {
    it('0,5 · 1 · 2 · 4 · 8 · 15 секунд', () => {
        expect([...STEP_LENGTHS_MS]).toEqual([500, 1000, 2000, 4000, 8000, 15000])
        expect(STEP_LENGTHS_MS.map((_, i) => stepLabel(i))).toEqual(['0,5 с', '1 с', '2 с', '4 с', '8 с', '15 с'])
        expect(cumulativeMs(5)).toBe(30500)
    })
    it('отрезки соревнования не накладываются и укладываются в раунд', () => {
        STEP_OFFSETS_MS.forEach((off, i) => {
            const end = off + STEP_LENGTHS_MS[i]
            if (i < 5) expect(end).toBeLessThan(STEP_OFFSETS_MS[i + 1])
            expect(end).toBeLessThan(ROUND_MS)
        })
    })
    it('stepAt', () => {
        expect([0, 1999, 2000, 4499, 4500, 7999, 8000, 13500, 22999, 23000, 44999].map(stepAt)).toEqual([0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 5])
    })
})

describe('очки', () => {
    it('по отрезкам, бонус скорости и штраф', () => {
        expect([0, 1, 2, 3, 4, 5].map((s) => roundPoints(s, 5, 0))).toEqual([1000, 800, 600, 450, 300, 150])
        expect(roundPoints(0, 0, 0)).toBe(1100)
        expect(roundPoints(0, 1, 0)).toBe(1050)
        expect(roundPoints(0, 2, 0)).toBe(1025)
        expect(roundPoints(2, 3, 0)).toBe(600)
        expect(roundPoints(3, 5, 2)).toBe(350)
        expect(roundPoints(5, 5, 3)).toBe(0)
        expect(roundPoints(9, 0, 0)).toBe(0)
    })
    it('таблица и места с ничьёй', () => {
        const rows = [
            { userId: 'b', points: 500, solved: 2, stepSum: 3 },
            { userId: 'a', points: 500, solved: 2, stepSum: 3 },
            { userId: 'c', points: 900, solved: 1, stepSum: 0 },
            { userId: 'd', points: 500, solved: 3, stepSum: 9 }
        ]
        const s = rankRows(rows)
        expect(s.map((r) => r.userId)).toEqual(['c', 'd', 'a', 'b'])
        expect([0, 1, 2, 3].map((i) => placeOf(s, i))).toEqual([1, 2, 3, 3])
    })
})

describe('трек дня', () => {
    it('московские сутки', () => {
        expect(dayKey(mskDay(Date.UTC(2026, 11, 10, 20, 59)))).toBe('2026-12-10')
        expect(dayKey(mskDay(Date.UTC(2026, 11, 10, 21, 0)))).toBe('2026-12-11')
    })
    it('круг без повторов, одинаков при каждом вызове', () => {
        const n = ids.length
        expect(n).toBeGreaterThan(5)
        const day0 = Math.floor(20000 / n) * n
        const cycle = Array.from({ length: n }, (_, i) => dailyTrackId(ids, day0 + i))
        expect(new Set(cycle).size).toBe(n)
        expect(cycle).toEqual(Array.from({ length: n }, (_, i) => dailyTrackId([...ids].reverse(), day0 + i)))
    })
    it('пустой каталог', () => expect(dailyTrackId([], 5)).toBeNull())
    it('готовящиеся релизы не берутся', () => {
        const r = fixtureReleases()
        const first = Object.keys(r)[0]
        r[first].upcoming = true
        expect(catalogTrackIds(r)).not.toContain(releases[first].tracks[0].id)
    })
})

describe('ответы и пулы', () => {
    const [a, b] = ids
    it('верный — тот же id', () => expect(isCorrectGuess(releases, a, a)).toBe(true))
    it('другой трек — неверно', () => expect(isCorrectGuess(releases, a, b)).toBe(false))
    it('пулы', () => {
        const rid = Object.keys(releases)[0]
        expect(poolFor(releases, { kind: 'all' })).toEqual(ids)
        expect(poolFor(releases, { kind: 'release', releaseId: rid })).toEqual(releases[rid].tracks.map((t) => t.id))
        expect(poolFor(releases, { kind: 'release', releaseId: 'нет' })).toEqual([])
        expect(poolFor(releases, { kind: 'favorites' }, [a, a, 'x/y'])).toEqual([a])
    })
    it('pickRandom не повторяет исключённые', () => {
        expect(pickRandom([a, b], [a], () => 0)).toBe(b)
        expect(pickRandom([a], [a])).toBe(a)
        expect(pickRandom([])).toBeNull()
    })
})

describe('раунд один', () => {
    const [a, b] = ids
    it('ошибки двигают отрезок, шесть без ответа — проигрыш', () => {
        let r = newRound(a)
        expect(currentStep(r)).toBe(0)
        r = applyGuess(r, b, releases)
        r = applySkip(r)
        expect(currentStep(r)).toBe(2)
        for (let i = 0; i < 4; i++) r = applySkip(r)
        expect(roundStatus(r)).toBe('lost')
        expect(applyGuess(r, a, releases)).toBe(r)
        expect(currentStep(r)).toBe(5)
    })
    it('победа и строка «поделиться»', () => {
        let r = applySkip(newRound(a))
        r = applyGuess(r, a, releases)
        expect(roundStatus(r)).toBe('won')
        expect(winAttempt(r)).toBe(2)
        expect(shareLine(r, 'Угадай трек', 'https://x/#/game')).toBe('Угадай трек: 2/6\n⬛🟩⬜⬜⬜⬜\nhttps://x/#/game')
        expect(applySkip(r)).toBe(r)
    })
})

describe('сохранение ежедневного', () => {
    const mem = () => {
        const m = new Map<string, string>()
        return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
    }
    it('прогресс только за этот день, мусор отбрасывается', () => {
        const s = mem()
        saveProgress(s, { day: 5, attempts: [{ kind: 'skip' }, { kind: 'wrong', guessId: 'x/y' }] })
        expect(loadProgress(s, 5).attempts).toHaveLength(2)
        expect(loadProgress(s, 6).attempts).toEqual([])
        s.setItem('frnk-game-daily', '{плохо')
        expect(loadProgress(s, 5).attempts).toEqual([])
        expect(loadProgress(null, 5).attempts).toEqual([])
        saveProgress({ setItem: () => { throw new Error('quota') } }, { day: 1, attempts: [] })
    })
    it('серия: растёт по дням, рвётся пропуском и поражением', () => {
        let st = emptyStats()
        st = recordDay(st, 10, true)
        st = recordDay(st, 11, true)
        expect(st.streak).toBe(2)
        expect(recordDay(st, 11, false)).toBe(st)
        expect(visibleStreak(st, 12)).toBe(2)
        expect(visibleStreak(st, 13)).toBe(0)
        st = recordDay(st, 13, true)
        expect(st).toMatchObject({ streak: 1, best: 2, played: 3, won: 3 })
        st = recordDay(st, 14, false)
        expect(st.streak).toBe(0)
        expect(loadStats(mem())).toEqual(emptyStats())
    })
})
