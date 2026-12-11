-- «Угадай трек»: «сыграть ещё раз». После итогов любой игрок нажимает кнопку:
-- первый создаёт новую игру с теми же раундами и источником, остальные
-- заходят в неё одной кнопкой (дружить для этого не нужно — они уже играли
-- вместе). Миграция только добавляет колонку и функцию; game_json получает
-- поле rematch (id новой игры, пока она собирает игроков).

alter table public.game_rooms add column if not exists rematch_room uuid;

-- Игра для сайта (как в 20261213120000_game_rooms.sql, плюс rematch).
create or replace function public.game_json(r public.game_rooms, uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    n timestamptz := clock_timestamp();
    phase text;
    play_start timestamptz;
    reveal_end timestamptz;
    cur text := null;
    shown integer;
    members jsonb;
    hist jsonb;
    me jsonb;
begin
    if r.started_at is null then
        phase := 'lobby';
    elsif r.finished_at is not null then
        phase := 'finished';
    else
        play_start := r.round_start + interval '5 seconds';
        reveal_end := r.round_end + interval '8 seconds';
        phase := case when n < play_start then 'countdown' when n < r.round_end then 'playing' else 'reveal' end;
    end if;
    shown := case phase when 'lobby' then 0 when 'finished' then r.rounds when 'reveal' then r.cur_round + 1 else r.cur_round end;
    if phase in ('countdown', 'playing', 'reveal') then
        cur := r.track_ids[r.cur_round + 1];
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
        'user', public.profile_card(m.user_id),
        'is_owner', m.user_id = r.owner_id,
        'active', m.left_at is null,
        'online', m.left_at is null and m.last_seen > now() - interval '30 seconds',
        'points', coalesce(s.points, 0),
        'solved', coalesce(s.solved, 0),
        'step_sum', coalesce(s.step_sum, 0),
        'done', exists (select 1 from public.game_answers a where a.room_id = r.id and a.round_idx = r.cur_round and a.user_id = m.user_id and a.correct)
    ) order by m.joined_at, m.user_id), '[]'::jsonb) into members
    from public.game_members m
    left join lateral (
        select sum(a.points)::int as points,
               (count(*) filter (where a.correct))::int as solved,
               (coalesce(sum(a.step) filter (where a.correct), 0))::int as step_sum
        from public.game_answers a where a.room_id = r.id and a.user_id = m.user_id
    ) s on true
    where m.room_id = r.id and (m.left_at is null or r.started_at is not null);

    select coalesce(jsonb_agg(jsonb_build_object(
        'round', g.i,
        'track_id', r.track_ids[g.i + 1],
        'answers', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'step', a.step, 'points', a.points, 'elapsed_ms', a.elapsed_ms) order by a.elapsed_ms, a.user_id)
            from public.game_answers a where a.room_id = r.id and a.round_idx = g.i and a.correct), '[]'::jsonb)
    ) order by g.i), '[]'::jsonb) into hist
    from generate_series(0, shown - 1) g(i);

    select jsonb_build_object(
        'wrong', (select count(*) from public.game_answers a where a.room_id = r.id and a.round_idx = r.cur_round and a.user_id = uid and not a.correct),
        'solved', exists (select 1 from public.game_answers a where a.room_id = r.id and a.round_idx = r.cur_round and a.user_id = uid and a.correct),
        'locked_until', (select public.epoch_ms(max(a.created_at) + interval '2 seconds') from public.game_answers a where a.room_id = r.id and a.round_idx = r.cur_round and a.user_id = uid and not a.correct),
        'is_member', exists (select 1 from public.game_members m where m.room_id = r.id and m.user_id = uid and m.left_at is null)
    ) into me;

    return jsonb_build_object(
        'id', r.id,
        'owner', public.profile_card(r.owner_id),
        'owner_id', r.owner_id,
        'rounds', r.rounds,
        'source', r.source,
        'phase', phase,
        'now', public.epoch_ms(n),
        'cur_round', r.cur_round,
        'round_start', public.epoch_ms(r.round_start),
        'play_start', public.epoch_ms(play_start),
        'round_end', public.epoch_ms(r.round_end),
        'reveal_end', public.epoch_ms(reveal_end),
        'track_id', cur,
        'members', members,
        'history', hist,
        'me', me,
        'rematch', (select x.id from public.game_rooms x where x.id = r.rematch_room and x.closed_at is null and x.started_at is null)
    );
end;
$$;

create or replace function public.game_rematch(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := public.require_active_user();
    r public.game_rooms;
    n public.game_rooms;
begin
    select * into r from public.game_rooms x where x.id = p_room and x.closed_at is null for update;
    if not found then
        raise exception 'Игра не найдена' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.game_members m where m.room_id = r.id and m.user_id = uid and m.left_at is null) then
        raise exception 'Ты не в этой игре' using errcode = '42501';
    end if;
    r := public.game_advance(r.id);
    if r.finished_at is null then
        raise exception 'Игра ещё идёт' using errcode = '22023';
    end if;
    -- Новую игру уже создал кто-то из участников: заходим в неё.
    if r.rematch_room is not null and exists (
        select 1 from public.game_rooms x where x.id = r.rematch_room and x.closed_at is null and x.started_at is null
    ) then
        return public.game_join(r.rematch_room);
    end if;
    if not public.rate_limit_hit('game-create', uid::text, 20, interval '1 hour') then
        raise exception 'Слишком много игр — попробуй позже' using errcode = '54000';
    end if;
    perform public.game_release_user(uid);
    insert into public.game_rooms (owner_id, rounds, source) values (uid, r.rounds, r.source) returning * into n;
    insert into public.game_members (room_id, user_id) values (n.id, uid);
    update public.game_rooms x set rematch_room = n.id where x.id = r.id;
    return public.game_json(n, uid);
end;
$$;

revoke all on function public.game_rematch(uuid) from public, anon;
grant execute on function public.game_rematch(uuid) to authenticated;
