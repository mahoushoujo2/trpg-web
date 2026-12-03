begin;

create unique index if not exists players_one_kp
  on public.players (is_kp) where is_kp;

insert into public.players (user_id, name, is_kp)
values ('__BROWSER_USER_ID__', 'KP', true)
on conflict (user_id) do update
  set is_kp = true, room_version = players.room_version + 1
  where not players.is_kp;

commit;
