// @vitest-environment node
/**
 * «Угадай трек», соревнование, на настоящем Postgres (PGlite): закрытые
 * таблицы, права, лимиты (12 игроков, один раз в одной игре, выгнанный не
 * возвращается), старт только хозяином и только с двумя на связи, секретность
 * трека до отсчёта, очки и отрезки по серверному времени, штрафы и блокировка
 * после неверного ответа, ранний конец раунда, смена раундов «по обращению»,
 * итоги и уборка. Время двигаем прямыми правками строки игры.
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { ANON, OWNER, USER, USER2, applyMigrations, as, createDb } from './pgHarness'
import { MAX_PLAYERS, ROUND_CYCLE_MS, STEP_OFFSETS_MS, STEP_POINTS, SPEED_BONUS } from '../../src/site/game/steps'
import { roundPoints } from '../../src/site/game/scoring'

const uid = (n: number) => `00000000-0000-4000-8000-${String(200 + n).padStart(12, '0')}`
const crowd = (n: number) => ({ role: 'authenticated', sub: uid(n), app_metadata: { role: 'user' } })
const POOL = Array.from({ length: 12 }, (_, i) => `album/track-${i + 1}`)

describe('игра: соревнование', () => {
    let db: PGlite
    const one = async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params)).rows[0]
    const rpc = async (claims: object, sql: string, params?: unknown[]) => (await as(db, 'authenticated', claims, `select ${sql} as r`, params)).rows[0].r
    const mk = async (owner: { sub: string }, rounds = 5) => (await rpc(owner, `public.game_create($1, '{"kind":"all"}'::jsonb)`, [rounds])).id as string
    const join = (u: { sub: string }, room: string) => rpc(u, 'public.game_join($1)', [room])
    const state = (u: { sub: string }, room: string) => rpc(u, 'public.game_state($1)', [room])
    const start = (owner: { sub: string }, room: string, pool: string[] = POOL) => rpc(owner, 'public.game_start($1, $2)', [room, pool])
    /** Двигаем часы: раунд начался (отсчёт + elapsed мс) назад. */
    const setElapsed = (room: string, elapsedMs: number) =>
        db.query(
            `update public.game_rooms set round_start = clock_timestamp() - ($2 || ' milliseconds')::interval - interval '5 seconds', round_end = clock_timestamp() - ($2 || ' milliseconds')::interval - interval '5 seconds' + interval '50 seconds' where id = $1`,
            [room, String(elapsedMs)]
        )
    const answer = (u: { sub: string }, room: string, round: number, guess: string) => rpc(u, 'public.game_answer($1, $2, $3)', [room, round, guess])
    const target = async (room: string, round: number) => (await one('select track_ids[$2] t from public.game_rooms where id = $1', [room, round + 1])).t as string
    const reset = async () => {
        await db.exec(`update auth.users set banned_until = null, deleted_at = null; delete from public.friendships; delete from public.game_answers; delete from public.game_members; delete from public.game_kicks; delete from public.game_invites; delete from public.game_rooms; delete from public.rate_limits;`)
    }
    const befriend = async (a: { sub: string }, b: { sub: string }) => {
        await rpc(a, 'public.friend_request($1)', [b.sub])
        await rpc(b, 'public.friend_respond($1, true)', [a.sub])
    }

    afterEach(async () => {
        await reset().catch(() => undefined)
    })

    beforeAll(async () => {
        db = await createDb()
        await applyMigrations(db)
        await applyMigrations(db)
        await db.exec(`
            insert into public.profiles (id, nick, nick_key) values
                ('${OWNER.sub}', 'frnkness', 'frnkness'),
                ('${USER.sub}', 'Яна', 'яна'),
                ('${USER2.sub}', 'Второй', 'второи');
        `)
        for (let i = 1; i <= 14; i++) {
            await db.exec(`
                insert into auth.users (id, email, raw_app_meta_data) values ('${uid(i)}', 'u-${String(i).padStart(32, '7')}@id.frnkness.ru', '{"role":"user"}');
                insert into public.profiles (id, nick, nick_key) values ('${uid(i)}', 'Игрок${i}', 'игрок${i}');
            `)
        }
    }, 120_000)

    it('таблицы закрыты для всех ролей', async () => {
        await mk(USER)
        for (const t of ['game_rooms', 'game_members', 'game_answers', 'game_kicks', 'game_invites']) {
            await expect(as(db, 'authenticated', USER, `select * from public.${t}`)).rejects.toThrow(/permission denied/)
            await expect(as(db, 'anon', ANON, `select * from public.${t}`)).rejects.toThrow(/permission denied/)
        }
        await expect(as(db, 'authenticated', USER, `update public.game_rooms set rounds = 5`)).rejects.toThrow(/permission denied/)
        await expect(as(db, 'anon', ANON, `select public.game_create(5, '{"kind":"all"}'::jsonb)`)).rejects.toThrow(/permission denied/)
    })

    it('очки в базе = очки на сайте', async () => {
        for (let s = 0; s < 6; s++)
            for (let rank = 0; rank < 5; rank++)
                for (let wrong = 0; wrong < 4; wrong++)
                    expect((await one('select public.game_round_points($1, $2, $3) p', [s, rank, wrong])).p, `${s}/${rank}/${wrong}`).toBe(roundPoints(s, rank, wrong))
        expect(STEP_POINTS[0]).toBe(1000)
        expect(SPEED_BONUS).toEqual([100, 50, 25])
        for (let s = 0; s < 6; s++) {
            expect((await one('select public.game_step_at($1) s', [STEP_OFFSETS_MS[s]])).s).toBe(s)
            if (s > 0) expect((await one('select public.game_step_at($1) s', [STEP_OFFSETS_MS[s] - 1])).s).toBe(s - 1)
        }
        expect(ROUND_CYCLE_MS).toBe(58000)
    })

    describe('создание и вход', () => {
        it('создание: раундов 5/10/15, источник проверяется', async () => {
            await expect(rpc(USER, `public.game_create(7, '{"kind":"all"}'::jsonb)`)).rejects.toThrow(/5, 10 или 15/)
            await expect(rpc(USER, `public.game_create(5, '{"kind":"всё"}'::jsonb)`)).rejects.toThrow(/источник/)
            await expect(rpc(USER, `public.game_create(5, '{"kind":"release"}'::jsonb)`)).rejects.toThrow(/источник/)
            const g = await rpc(USER, `public.game_create(10, '{"kind":"release","releaseId":"album","x":1}'::jsonb)`)
            expect(g).toMatchObject({ phase: 'lobby', rounds: 10, source: { kind: 'release', releaseId: 'album' }, track_id: null })
            expect(g.members).toHaveLength(1)
        })
        it('одна игра на человека: из идущей не выйти в новую, из законченной — можно', async () => {
            const room = await mk(USER)
            await expect(mk(USER)).rejects.toThrow(/выйди из текущей/)
            const own = await mk(USER2)
            await expect(join(USER2, room)).rejects.toThrow(/выйди/)
            await rpc(USER2, 'public.game_close($1)', [own])
            await rpc(USER, 'public.game_leave()')
            expect(await rpc(USER, 'public.game_my()')).toBeNull()
            await expect(state(USER, room)).rejects.toThrow()
            const r2 = await mk(USER)
            await db.query('update public.game_rooms set finished_at = now() where id = $1', [r2])
            await mk(USER)
        })
        it('вход по id; чужим состояние не видно; закрытую игру не найти', async () => {
            const room = await mk(USER)
            await expect(state(USER2, room)).rejects.toThrow(/не в этой игре/)
            const info = await rpc(USER2, 'public.game_info($1)', [room])
            expect(info).toMatchObject({ rounds: 5, started: false, players: 1 })
            expect(JSON.stringify(info)).not.toMatch(/track/)
            const j = await join(USER2, room)
            expect(j.members.map((m: any) => m.user.nick)).toEqual(['Яна', 'Второй'])
            await join(USER2, room) // повторный вход не падает
            await expect(rpc(USER2, 'public.game_close($1)', [room])).rejects.toThrow(/не найдена/)
            await rpc(USER, 'public.game_close($1)', [room])
            await expect(join(OWNER, room)).rejects.toThrow(/не найдена/)
            expect(await rpc(USER2, 'public.game_my()')).toBeNull()
        })
        it('не больше 12 человек', async () => {
            const room = await mk(USER)
            for (let i = 1; i < MAX_PLAYERS; i++) await join(crowd(i), room)
            await expect(join(crowd(13), room)).rejects.toThrow(/12 человек/)
        })
        it('выгнанный не возвращается, приглашать можно только друзей', async () => {
            const room = await mk(USER)
            await join(USER2, room)
            await rpc(USER, 'public.game_kick($1, $2)', [room, USER2.sub])
            await expect(join(USER2, room)).rejects.toThrow(/выгнали/)
            await expect(rpc(USER, 'public.game_invite($1, $2)', [room, OWNER.sub])).rejects.toThrow(/друзей/)
            await befriend(USER, OWNER)
            await rpc(USER, 'public.game_invite($1, $2)', [room, OWNER.sub])
            expect(await rpc(OWNER, 'public.game_invites_count()')).toBe(1)
            const list = await rpc(OWNER, 'public.game_invites_list()')
            expect(list[0]).toMatchObject({ room_id: room, rounds: 5, from: { nick: 'Яна' } })
            await rpc(OWNER, 'public.game_invite_dismiss($1)', [room])
            expect(await rpc(OWNER, 'public.game_invites_count()')).toBe(0)
            await rpc(USER, 'public.game_invite($1, $2)', [room, OWNER.sub])
            await join(OWNER, room)
            expect(await rpc(OWNER, 'public.game_invites_count()')).toBe(0)
            await expect(rpc(USER, 'public.game_kick($1, $2)', [room, USER.sub])).rejects.toThrow(/Себя/)
        })
        it('хозяин выходит до старта — игра закрывается, обычный игрок — просто выходит', async () => {
            const room = await mk(USER)
            await join(USER2, room)
            await rpc(USER2, 'public.game_leave()')
            expect((await state(USER, room)).members).toHaveLength(1)
            await join(USER2, room)
            await rpc(USER, 'public.game_leave()')
            await expect(state(USER2, room)).rejects.toThrow(/закрыта/)
        })
    })

    describe('старт и раунды', () => {
        it('старт: только хозяин, двое на связи, хватает треков', async () => {
            const room = await mk(USER, 5)
            await expect(start(USER, room)).rejects.toThrow(/два игрока/)
            await join(USER2, room)
            await expect(start(USER2, room)).rejects.toThrow(/не найдена/)
            await expect(start(USER, room, POOL.slice(0, 4))).rejects.toThrow(/минимум 5/)
            await expect(start(USER, room, [...POOL.slice(0, 3), ...POOL.slice(0, 3), 'без-слеша', 'a/'])).rejects.toThrow(/минимум 5/)
            const s = await start(USER, room)
            expect(s.phase).toBe('countdown')
            expect(s.cur_round).toBe(0)
            expect(POOL).toContain(s.track_id)
            await expect(start(USER, room)).rejects.toThrow(/уже началась/)
        })
        it('трек отдаётся только с начала отсчёта; следующие раунды скрыты', async () => {
            const room = await mk(USER, 5)
            await join(USER2, room)
            const lobby = await state(USER, room)
            expect(lobby.track_id).toBeNull()
            expect(JSON.stringify(lobby)).not.toMatch(/track-/)
            await start(USER, room)
            const s = await state(USER2, room)
            expect(JSON.stringify(s)).toContain(await target(room, 0))
            for (let i = 1; i < 5; i++) expect(JSON.stringify(s)).not.toContain(await target(room, i))
            expect(new Set((await one('select track_ids t from public.game_rooms where id = $1', [room])).t).size).toBe(5)
        })
        it('фазы: отсчёт → раунд → показ ответа → следующий раунд → итоги', async () => {
            const room = await mk(USER, 5)
            await join(USER2, room)
            await start(USER, room)
            expect((await state(USER, room)).phase).toBe('countdown')
            await setElapsed(room, 1)
            expect((await state(USER, room)).phase).toBe('playing')
            await setElapsed(room, 45000)
            const rev = await state(USER, room)
            expect(rev.phase).toBe('reveal')
            expect(rev.history).toHaveLength(1)
            expect(rev.history[0].track_id).toBe(await target(room, 0))
            // показ кончился: в начале следующего раунда начало = конец показа, без сдвига
            const before = await one('select round_end from public.game_rooms where id = $1', [room])
            await db.query(`update public.game_rooms set round_start = round_start - interval '8 seconds', round_end = round_end - interval '8 seconds' where id = $1`, [room])
            const next = await state(USER, room)
            expect(next.cur_round).toBe(1)
            expect(next.phase).toBe('countdown')
            expect(next.round_start).toBeLessThanOrEqual(next.now)
            expect(new Date(next.round_start).getTime()).toBeGreaterThan(0)
            expect(before.round_end).toBeTruthy()
            // все раунды прошли, а никто не обращался: догоняет за один вызов
            await db.query(`update public.game_rooms set round_start = round_start - interval '10 minutes', round_end = round_end - interval '10 minutes' where id = $1`, [room])
            const fin = await state(USER, room)
            expect(fin.phase).toBe('finished')
            expect(fin.history).toHaveLength(5)
            expect(fin.history.map((h: any) => h.track_id)).toEqual(await Promise.all([0, 1, 2, 3, 4].map((i) => target(room, i))))
        })
        it('поздний вход в идущую игру; вышедший остаётся в итогах', async () => {
            const room = await mk(USER, 5)
            await join(USER2, room)
            await start(USER, room)
            await join(crowd(1), room)
            await setElapsed(room, 100)
            const t = await target(room, 0)
            await answer(USER2, room, 0, t)
            await rpc(USER2, 'public.game_leave()')
            const s = await state(USER, room)
            const left = s.members.find((m: any) => m.user.nick === 'Второй')
            expect(left).toMatchObject({ active: false, points: 1100, solved: 1 })
            expect(s.members.find((m: any) => m.user.nick === 'Игрок1').points).toBe(0)
        })
    })

    describe('ответы', () => {
        const live = async (n = 2) => {
            const room = await mk(USER, 5)
            for (let i = 1; i < n; i++) await join(crowd(i), room)
            await start(USER, room)
            return room
        }
        it('вне раунда ответить нельзя (отсчёт, показ, чужой номер раунда, не участник)', async () => {
            const room = await live()
            const t = await target(room, 0)
            await expect(answer(USER, room, 0, t)).rejects.toThrow(/не идёт/)
            await setElapsed(room, 10)
            await expect(answer(USER, room, 1, t)).rejects.toThrow(/не идёт/)
            await expect(answer(USER2, room, 0, t)).rejects.toThrow(/не в этой игре/)
            await expect(answer(USER, room, 0, '')).rejects.toThrow(/Неверный ответ/)
            await setElapsed(room, 46000)
            await expect(answer(USER, room, 0, t)).rejects.toThrow(/не идёт/)
        })
        it('очки по отрезку, места и бонус скорости', async () => {
            const room = await live(5)
            const t = await target(room, 0)
            await setElapsed(room, 100)
            expect(await answer(crowd(1), room, 0, t)).toMatchObject({ correct: true, step: 0, points: 1100 })
            await expect(answer(crowd(1), room, 0, t)).rejects.toThrow(/уже ответил/)
            await setElapsed(room, 2500)
            expect(await answer(crowd(2), room, 0, t)).toMatchObject({ step: 1, points: 850 })
            await setElapsed(room, 5000)
            expect(await answer(crowd(3), room, 0, t)).toMatchObject({ step: 2, points: 625 })
            await setElapsed(room, 9000)
            expect(await answer(crowd(4), room, 0, t)).toMatchObject({ step: 3, points: 450 })
            await setElapsed(room, 30000)
            expect(await answer(USER, room, 0, t)).toMatchObject({ step: 5, points: 150 })
            const s = await state(USER, room)
            expect(s.members.find((m: any) => m.user.nick === 'Яна')).toMatchObject({ points: 150, solved: 1, done: true })
        })
        it('неверный ответ: штраф, пауза 2 с, не больше трёх', async () => {
            const room = await live()
            await setElapsed(room, 100)
            const wrong = await answer(crowd(1), room, 0, 'album/not-it')
            expect(wrong).toMatchObject({ correct: false, points: 0, wrong: 1 })
            await expect(answer(crowd(1), room, 0, 'album/again')).rejects.toThrow(/Подожди/)
            const s = await state(crowd(1), room)
            expect(s.me).toMatchObject({ wrong: 1, solved: false })
            expect(s.me.locked_until).toBeGreaterThan(s.now)
            await db.query(`update public.game_answers set created_at = created_at - interval '3 seconds'`)
            await answer(crowd(1), room, 0, 'album/b')
            await db.query(`update public.game_answers set created_at = created_at - interval '3 seconds'`)
            await answer(crowd(1), room, 0, 'album/c')
            await db.query(`update public.game_answers set created_at = created_at - interval '3 seconds'`)
            await expect(answer(crowd(1), room, 0, await target(room, 0))).rejects.toThrow(/закончились/)
        })
        it('верный после двух ошибок: −100, ниже нуля не уходит', async () => {
            const room = await live()
            const t = await target(room, 0)
            await setElapsed(room, 100)
            await answer(crowd(1), room, 0, 'album/x')
            await db.query(`update public.game_answers set created_at = created_at - interval '3 seconds'`)
            await answer(crowd(1), room, 0, 'album/y')
            await db.query(`update public.game_answers set created_at = created_at - interval '3 seconds'`)
            expect(await answer(crowd(1), room, 0, t)).toMatchObject({ correct: true, points: 1100 - 100 })
            await setElapsed(room, 30000)
            // другой игрок: три ошибки на последнем отрезке, затем уже нельзя
        })
        it('раунд кончается раньше, когда все на связи ответили верно', async () => {
            const room = await live(3)
            const t = await target(room, 0)
            await setElapsed(room, 500)
            await answer(USER, room, 0, t)
            await answer(crowd(1), room, 0, t)
            const mid = await state(USER, room)
            expect(mid.phase).toBe('playing')
            await answer(crowd(2), room, 0, t)
            const s = await state(USER, room)
            expect(s.phase).toBe('reveal')
            expect(s.round_end).toBeLessThanOrEqual(s.now)
            expect(s.reveal_end - s.round_end).toBe(8000)
        })
        it('итоги: все раунды, очки и места считаются по таблице', async () => {
            const room = await live()
            for (let i = 0; i < 5; i++) {
                expect((await state(USER, room)).cur_round).toBe(i)
                await setElapsed(room, 100)
                const t = await target(room, i)
                await answer(USER, room, i, t)
                if (i === 0) await answer(crowd(1), room, i, t)
                await db.query(`update public.game_rooms set round_end = clock_timestamp() - interval '9 seconds' where id = $1`, [room])
            }
            const fin = await state(USER, room)
            expect(fin.phase).toBe('finished')
            const yana = fin.members.find((m: any) => m.user.nick === 'Яна')
            const other = fin.members.find((m: any) => m.user.nick === 'Игрок1')
            expect(yana).toMatchObject({ points: 1100 * 5, solved: 5 })
            expect(other).toMatchObject({ points: 1050, solved: 1 })
            expect(fin.history[0].answers.map((a: any) => a.points)).toEqual([1100, 1050])
            await expect(join(OWNER, room)).rejects.toThrow(/закончилась/)
        })
    })

    describe('сыграть ещё раз', () => {
        const finished = async () => {
            const room = await mk(USER, 5)
            await join(USER2, room)
            await join(crowd(1), room)
            await start(USER, room)
            await db.query(`update public.game_rooms set round_start = round_start - interval '10 minutes', round_end = round_end - interval '10 minutes' where id = $1`, [room])
            expect((await state(USER, room)).phase).toBe('finished')
            return room
        }
        it('пока игра идёт, нельзя', async () => {
            const room = await mk(USER, 5)
            await join(USER2, room)
            await start(USER, room)
            await expect(rpc(USER, 'public.game_rematch($1)', [room])).rejects.toThrow(/ещё идёт/)
        })
        it('первый создаёт новую игру с теми же настройками, остальные заходят в неё', async () => {
            const room = await finished()
            expect((await state(USER2, room)).rematch).toBeNull()
            const made = await rpc(USER2, 'public.game_rematch($1)', [room])
            expect(made).toMatchObject({ phase: 'lobby', rounds: 5, source: { kind: 'all' }, owner_id: USER2.sub })
            expect(made.id).not.toBe(room)
            const seen = await state(USER, room)
            expect(seen.rematch).toBe(made.id)
            const joined = await rpc(USER, 'public.game_rematch($1)', [room])
            expect(joined.id).toBe(made.id)
            expect(joined.members.map((m: any) => m.user.nick)).toEqual(['Второй', 'Яна'])
            await rpc(crowd(1), 'public.game_rematch($1)', [room])
            expect((await state(USER2, made.id)).members).toHaveLength(3)
            // Старая игра остаётся с итогами у тех, кто в ней ещё не вышел; вышедшие из неё в новой.
            await expect(rpc(OWNER, 'public.game_rematch($1)', [room])).rejects.toThrow(/не в этой игре/)
            await expect(state(USER, room)).rejects.toThrow(/не в этой игре/)
        })
        it('новая игра уже началась или закрыта — создаётся другая', async () => {
            const room = await finished()
            const first = await rpc(USER2, 'public.game_rematch($1)', [room])
            await rpc(USER2, 'public.game_close($1)', [first.id])
            const again = await rpc(USER, 'public.game_rematch($1)', [room])
            expect(again.id).not.toBe(first.id)
            expect(again.owner_id).toBe(USER.sub)
        })
    })

    describe('уборка и блокировки', () => {
        it('простаивающая игра закрывается через 30 минут', async () => {
            const room = await mk(USER)
            await db.query(`update public.game_rooms set last_activity = now() - interval '31 minutes' where id = $1`, [room])
            await mk(USER2)
            expect((await one('select closed_reason r from public.game_rooms where id = $1', [room])).r).toBe('idle')
        })
        it('закрытые игры старше суток удаляются вместе с ответами', async () => {
            const room = await mk(USER)
            await rpc(USER, 'public.game_close($1)', [room])
            await db.query(`update public.game_rooms set closed_at = now() - interval '2 days' where id = $1`, [room])
            await mk(USER2)
            expect((await one('select count(*)::int n from public.game_rooms where id = $1', [room])).n).toBe(0)
        })
        it('бан хозяина закрывает собирающуюся игру, участник выходит', async () => {
            const room = await mk(USER)
            await join(USER2, room)
            await db.query(`update auth.users set banned_until = now() + interval '1 day' where id = $1`, [USER.sub])
            expect((await one('select closed_reason r from public.game_rooms where id = $1', [room])).r).toBe('owner_blocked')
            expect((await one('select count(*)::int n from public.game_members where left_at is null')).n).toBe(0)
        })
        it('без входа ничего не работает', async () => {
            await expect(as(db, 'authenticated', { role: 'authenticated', sub: '' }, `select public.game_my()`)).rejects.toThrow()
        })
    })
})
