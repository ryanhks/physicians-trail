begin;

create schema trail_private;
revoke all on schema trail_private from public, anon, authenticated;

create table trail_private.members (
  student_id uuid primary key references auth.users(id),
  cohort_id text not null,
  role text not null check (role in ('student', 'instructor')),
  nickname text check (char_length(nickname) between 1 and 24)
);

create table trail_private.units (
  cohort_id text not null,
  unit_id text not null,
  title text not null,
  case_ids text[] not null check (cardinality(case_ids) > 0),
  primary key (cohort_id, unit_id)
);

create table trail_private.cases (
  cohort_id text not null,
  unit_id text not null,
  case_id text not null,
  revision integer not null check (revision > 0),
  enabled boolean not null default false,
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 30),
  challenge jsonb check (jsonb_typeof(challenge) = 'object'),
  primary key (cohort_id, unit_id, case_id),
  foreign key (cohort_id, unit_id) references trail_private.units
);

create table trail_private.runs (
  student_id uuid not null references trail_private.members,
  cohort_id text not null,
  unit_id text not null,
  case_id text not null,
  revision integer not null,
  questions jsonb not null,
  challenge jsonb,
  base_result jsonb,
  challenge_result jsonb,
  base_xp integer not null default 0,
  challenge_xp integer not null default 0,
  completed_at timestamptz,
  new_achievements text[] not null default '{}',
  primary key (student_id, unit_id, case_id),
  foreign key (cohort_id, unit_id, case_id) references trail_private.cases
);

create table trail_private.achievements (
  student_id uuid not null references trail_private.members,
  achievement_id text not null,
  earned_at timestamptz not null default now(),
  primary key (student_id, achievement_id)
);

alter table trail_private.members enable row level security;
alter table trail_private.units enable row level security;
alter table trail_private.cases enable row level security;
alter table trail_private.runs enable row level security;
alter table trail_private.achievements enable row level security;
revoke all on all tables in schema trail_private from public, anon, authenticated;

-- No direct API policies. These helpers run only through the scoped RPCs below.
create function trail_private.student() returns trail_private.members
language plpgsql set search_path = '' as $$
declare member trail_private.members;
begin
  select * into member from trail_private.members where student_id = auth.uid() and role = 'student' for update;
  if not found or member.nickname is null then
    raise exception 'A roster-linked student account and nickname are required.' using errcode = '42501';
  end if;
  return member;
end;
$$;

create function trail_private.public_question(q jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', q->'id', 'prompt', q->'prompt', 'type', q->'type', 'xp', q->'xp',
    'choices', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c->'id', 'label', c->'label') order by n)
      from pg_catalog.jsonb_array_elements(q->'choices') with ordinality as options(c,n)),
    'items', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', i->'id', 'label', i->'label') order by n)
      from pg_catalog.jsonb_array_elements(q->'items') with ordinality as prompts(i,n)))
$$;

create function trail_private.grade(q jsonb, submitted jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  kind text := q->>'type';
  options jsonb := q->'choices';
  expected jsonb := q->'answer';
  valid boolean := false;
  correct boolean;
begin
  if submitted is null then raise exception 'Answer every question.' using errcode = '22023'; end if;
  if kind in ('single','image','laboratory','management') then
    valid := jsonb_typeof(submitted) = 'string' and exists (
      select from jsonb_array_elements(options) c where c->'id' = submitted
    );
  elsif kind in ('multi','sequence') and jsonb_typeof(submitted) = 'array' then
    valid := jsonb_array_length(submitted) between 1 and jsonb_array_length(options)
      and (kind <> 'sequence' or jsonb_array_length(submitted) = jsonb_array_length(options))
      and (select count(distinct v) = count(*) from jsonb_array_elements(submitted) as a(v))
      and not exists (select from jsonb_array_elements(submitted) as a(v)
        where not exists (select from jsonb_array_elements(options) c where c->'id' = a.v));
  elsif kind = 'matching' and jsonb_typeof(submitted) = 'object' then
    valid := (select count(*) from jsonb_object_keys(submitted)) = jsonb_array_length(q->'items')
      and not exists (select from jsonb_array_elements(q->'items') i
        where not exists (select from jsonb_array_elements(options) c where c->'id' = submitted->(i->>'id')));
  end if;
  if not valid then raise exception 'One or more answer choices are invalid.' using errcode = '22023'; end if;
  correct := case when kind = 'multi' then submitted @> expected and submitted <@ expected else submitted = expected end;
  return jsonb_build_object('id', q->'id', 'answer', submitted, 'correctAnswer', expected, 'correct', correct,
    'explanation', q->'explanation', 'xp', case when correct then (q->>'xp')::integer else 0 end);
end;
$$;

create function trail_private.run_view(r trail_private.runs) returns jsonb
language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'unitId', r.unit_id, 'caseId', r.case_id,
    'stage', case when r.completed_at is not null then 'complete' when r.base_result is not null then 'challenge' else 'base' end,
    'questions', (select pg_catalog.jsonb_agg(trail_private.public_question(q) order by n)
      from pg_catalog.jsonb_array_elements(r.questions) with ordinality as tasks(q,n)),
    'challenge', case when r.base_result is not null and r.challenge is not null then trail_private.public_question(r.challenge) end,
    'base', r.base_result, 'challengeResult', r.challenge_result, 'baseXp', r.base_xp, 'challengeXp', r.challenge_xp,
    'newAchievements', pg_catalog.to_jsonb(r.new_achievements)
  )
$$;

create function trail_private.finish_case(r trail_private.runs) returns trail_private.runs
language plpgsql set search_path = '' as $$
declare
  badges text[] := array['first-case'];
  unlocked text[];
begin
  update trail_private.runs set completed_at = now()
    where student_id = r.student_id and unit_id = r.unit_id and case_id = r.case_id;
  if exists (select from jsonb_array_elements(r.questions) q where q->'mechanism' = 'true'::jsonb)
    and not exists (select from jsonb_array_elements(r.questions) q
      where q->'mechanism' = 'true'::jsonb and not exists
        (select from jsonb_array_elements(r.base_result) grade where grade->'id' = q->'id' and grade->'correct' = 'true'::jsonb))
    then badges := array_append(badges, 'mechanism-mastery');
  end if;
  if r.challenge_result->'correct' = 'true'::jsonb then badges := array_append(badges, 'challenge-solved'); end if;
  if not exists (
    select from trail_private.units u cross join lateral unnest(u.case_ids) as expected(id)
    where u.cohort_id = r.cohort_id and u.unit_id = r.unit_id and not exists (
      select from trail_private.runs t where t.student_id = r.student_id and t.unit_id = r.unit_id
        and t.case_id = expected.id and t.completed_at is not null
    )
  ) then badges := array_append(badges, 'chapter:' || r.unit_id); end if;
  with added as (
    insert into trail_private.achievements(student_id, achievement_id)
      select r.student_id, badge from unnest(badges) as b(badge)
      on conflict do nothing returning achievement_id
  )
  select coalesce(array_agg(achievement_id order by achievement_id), '{}') into unlocked from added;
  update trail_private.runs set new_achievements = unlocked
    where student_id = r.student_id and unit_id = r.unit_id and case_id = r.case_id returning * into r;
  return r;
end;
$$;

create function public.trail_set_nickname(display_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  display_name := pg_catalog.regexp_replace(display_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if display_name is null or char_length(display_name) not between 1 and 24 or display_name ~ '[[:cntrl:]]' then
    raise exception 'Enter a nickname of 1 to 24 characters.' using errcode = '22023';
  end if;
  update trail_private.members set nickname = display_name where student_id = auth.uid();
  if not found then raise exception 'This account is not on the roster.' using errcode = '42501'; end if;
end;
$$;

create function public.trail_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m trail_private.members;
begin
  select * into m from trail_private.members where student_id = auth.uid();
  if not found then raise exception 'This account is not on the roster.' using errcode = '42501'; end if;
  return jsonb_build_object('role', m.role, 'nickname', m.nickname,
    'units', coalesce((select jsonb_agg(jsonb_build_object(
      'unitId', u.unit_id, 'title', u.title, 'baseXp', coalesce(score.base,0),
      'challengeXp', coalesce(score.bonus,0), 'totalXp', coalesce(score.base,0) + coalesce(score.bonus,0)) order by u.unit_id)
      from trail_private.units u left join lateral (
        select sum(r.base_xp) as base, sum(r.challenge_xp) as bonus from trail_private.runs r
        where r.student_id = m.student_id and r.unit_id = u.unit_id and r.completed_at is not null
      ) score on true where u.cohort_id = m.cohort_id), '[]'::jsonb),
    'cases', coalesce((select jsonb_agg(jsonb_build_object('unitId', c.unit_id, 'caseId', c.case_id,
      'stage', case when r.completed_at is not null then 'complete' when r.base_result is not null then 'challenge'
        when r.student_id is not null then 'base' else 'available' end,
      'newAchievements', case when r.completed_at is not null then to_jsonb(r.new_achievements) end) order by c.unit_id, c.case_id)
      from trail_private.cases c left join trail_private.runs r on
        r.student_id = m.student_id and r.unit_id = c.unit_id and r.case_id = c.case_id
      where c.cohort_id = m.cohort_id and m.role = 'student' and (c.enabled or r.completed_at is not null)), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(a.achievement_id order by a.earned_at, a.achievement_id)
      from trail_private.achievements a where a.student_id = m.student_id), '[]'::jsonb)
  );
end;
$$;

create function public.trail_open_case(p_unit text, p_case text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m trail_private.members := trail_private.student();
  r trail_private.runs;
begin
  insert into trail_private.runs(student_id,cohort_id,unit_id,case_id,revision,questions,challenge)
    select m.student_id,c.cohort_id,c.unit_id,c.case_id,c.revision,c.questions,c.challenge
    from trail_private.cases c join trail_private.units u using (cohort_id,unit_id)
    where c.cohort_id = m.cohort_id and c.unit_id = p_unit and c.case_id = p_case and c.enabled and c.case_id = any(u.case_ids)
    on conflict do nothing;
  select * into r from trail_private.runs where student_id = m.student_id and cohort_id = m.cohort_id and unit_id = p_unit and case_id = p_case;
  if not found then raise exception 'This ranked case is unavailable.' using errcode = '42501'; end if;
  return trail_private.run_view(r);
end;
$$;

create function public.trail_submit_base(p_unit text, p_case text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m trail_private.members := trail_private.student();
  r trail_private.runs;
  results jsonb;
  xp integer;
begin
  select * into r from trail_private.runs where student_id = m.student_id and cohort_id = m.cohort_id and unit_id = p_unit and case_id = p_case for update;
  if not found then raise exception 'Open the ranked case first.' using errcode = '42501'; end if;
  if r.base_result is not null then return trail_private.run_view(r); end if;
  if not exists (select from trail_private.cases c where (c.cohort_id,c.unit_id,c.case_id) = (r.cohort_id,r.unit_id,r.case_id) and c.enabled)
    then raise exception 'This ranked case is closed.' using errcode = '42501'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Submit a set of answers.' using errcode = '22023';
  end if;
  if exists (select from jsonb_object_keys(p_answers) as submitted(id)
    where not exists (select from jsonb_array_elements(r.questions) q where q->>'id' = submitted.id))
    then raise exception 'Unknown question in this case.' using errcode = '22023'; end if;
  select jsonb_agg(result order by n), sum((result->>'xp')::integer) into results, xp
    from jsonb_array_elements(r.questions) with ordinality as tasks(q,n)
    cross join lateral (select case when q->'optional' = 'true'::jsonb and not p_answers ? (q->>'id')
      then jsonb_build_object('id', q->'id', 'correct', false, 'skipped', true, 'xp', 0)
      else trail_private.grade(q, p_answers->(q->>'id')) end as result) as grades;
  update trail_private.runs set base_result = results, base_xp = xp
    where student_id = r.student_id and unit_id = r.unit_id and case_id = r.case_id returning * into r;
  if r.challenge is null then r := trail_private.finish_case(r); end if;
  return trail_private.run_view(r);
end;
$$;

create function public.trail_submit_challenge(p_unit text, p_case text, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m trail_private.members := trail_private.student();
  r trail_private.runs;
  result jsonb;
begin
  select * into r from trail_private.runs where student_id = m.student_id and cohort_id = m.cohort_id and unit_id = p_unit and case_id = p_case for update;
  if not found or r.base_result is null or r.challenge is null then
    raise exception 'This Challenge is not available.' using errcode = '42501';
  end if;
  if r.challenge_result is not null then return trail_private.run_view(r); end if;
  if not exists (select from trail_private.cases c where (c.cohort_id,c.unit_id,c.case_id) = (r.cohort_id,r.unit_id,r.case_id) and c.enabled)
    then raise exception 'This ranked case is closed.' using errcode = '42501'; end if;
  result := trail_private.grade(r.challenge, to_jsonb(p_answer));
  update trail_private.runs set challenge_result = result, challenge_xp = (result->>'xp')::integer
    where student_id = r.student_id and unit_id = r.unit_id and case_id = r.case_id returning * into r;
  r := trail_private.finish_case(r);
  return trail_private.run_view(r);
end;
$$;

create function public.trail_standings(p_unit text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m trail_private.members;
begin
  select * into m from trail_private.members where student_id = auth.uid() and role = 'instructor';
  if not found then raise exception 'Instructor access is required.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'nickname', scores.nickname, 'baseXp', scores.base, 'challengeXp', scores.bonus, 'totalXp', scores.base + scores.bonus)
    order by (scores.base + scores.bonus) desc, scores.nickname, scores.student_id) from (
    select s.student_id, s.nickname, coalesce(sum(r.base_xp),0) as base, coalesce(sum(r.challenge_xp),0) as bonus
    from trail_private.members s left join trail_private.runs r
      on r.student_id = s.student_id and r.cohort_id = m.cohort_id and r.unit_id = p_unit and r.completed_at is not null
    where s.cohort_id = m.cohort_id and s.role = 'student' and exists (
      select from trail_private.units u where u.cohort_id = m.cohort_id and u.unit_id = p_unit
    ) group by s.student_id
  ) scores), '[]'::jsonb);
end;
$$;

revoke all on all functions in schema trail_private from public, anon, authenticated;
revoke all on function public.trail_set_nickname(text), public.trail_dashboard(), public.trail_open_case(text,text),
  public.trail_submit_base(text,text,jsonb), public.trail_submit_challenge(text,text,text), public.trail_standings(text)
  from public, anon, authenticated;
grant execute on function public.trail_set_nickname(text), public.trail_dashboard(), public.trail_open_case(text,text),
  public.trail_submit_base(text,text,jsonb), public.trail_submit_challenge(text,text,text), public.trail_standings(text)
  to authenticated;

commit;
