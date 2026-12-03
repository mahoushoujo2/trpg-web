begin;

create table if not exists public.rooms (
  id text primary key,
  name text not null
);

insert into public.rooms (id, name)
values ('study', '书房'), ('hall', '走廊')
on conflict (id) do nothing;

create table if not exists public.players (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  room_id text not null default 'study' references public.rooms (id),
  room_version bigint not null default 0,
  is_kp boolean not null default false,
  spot_hidden integer not null default 50 check (spot_hidden between 0 and 100)
);

alter table public.players add column if not exists character_card jsonb;

create table if not exists public.inbox (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references public.players (user_id) on delete cascade,
  sender_id uuid not null,
  sender_name text not null,
  room_id text references public.rooms (id),
  peer_id uuid,
  body text not null,
  is_roll boolean not null,
  created_at timestamptz not null default clock_timestamp(),
  check ((room_id is null) <> (peer_id is null))
);

create index if not exists inbox_recipient_id on public.inbox (recipient_id, id desc);

create table if not exists public.music_state (
  id integer primary key check (id = 1),
  track_url text,
  started_at timestamptz not null default clock_timestamp()
);

insert into public.music_state (id) values (1)
on conflict (id) do nothing;

alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.inbox enable row level security;
alter table public.music_state enable row level security;

revoke all on public.rooms, public.players, public.inbox, public.music_state
from public, anon, authenticated;
grant select on public.rooms, public.players, public.inbox, public.music_state
to authenticated;

drop policy if exists trpg_read_own_player on public.players;
create policy trpg_read_own_player on public.players for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists trpg_read_rooms on public.rooms;
create policy trpg_read_rooms on public.rooms for select to authenticated
  using (exists (select 1 from public.players where user_id = (select auth.uid())));

drop policy if exists trpg_read_inbox on public.inbox;
create policy trpg_read_inbox on public.inbox for select to authenticated
  using (recipient_id = (select auth.uid()));

drop policy if exists trpg_read_music on public.music_state;
create policy trpg_read_music on public.music_state for select to authenticated
  using (exists (select 1 from public.players where user_id = (select auth.uid())));

create or replace function public.trpg_import_character(p_name text, p_spot_hidden integer, p_card jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  character_name text := pg_catalog.btrim(p_name);
  saved public.players%rowtype;
begin
  if owner_id is null then
    raise exception '浏览器身份已失效，请刷新后重试';
  end if;

  if character_name is null or pg_catalog.char_length(character_name) not between 1 and 60 then
    raise exception '角色名需要在 1 到 60 字之间';
  end if;

  if p_spot_hidden is null or p_spot_hidden not between 0 and 100 then
    raise exception '侦查值需要在 0 到 100 之间';
  end if;

  if p_card is null or pg_catalog.jsonb_typeof(p_card) <> 'object'
      or pg_catalog.octet_length(p_card::text) > 131072 then
    raise exception '请上传 128 KB 以内的 JSON 角色卡';
  end if;

  insert into public.players (user_id, name, spot_hidden, character_card)
  values (owner_id, character_name, p_spot_hidden, p_card)
  on conflict (user_id) do update
    set name = excluded.name, spot_hidden = excluded.spot_hidden,
        character_card = excluded.character_card, room_version = players.room_version + 1
  returning * into saved;

  return pg_catalog.to_jsonb(saved);
end;
$$;

revoke execute on function public.trpg_import_character(text, integer, jsonb)
from public, anon, authenticated;
grant execute on function public.trpg_import_character(text, integer, jsonb) to authenticated;

create or replace function public.trpg_contacts()
returns table (user_id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select peer.user_id, peer.name
  from public.players as actor
  join public.players as peer on (actor.is_kp or peer.is_kp)
  where actor.user_id = (select auth.uid()) and peer.user_id <> actor.user_id
  order by peer.name, peer.user_id;
$$;

create or replace function public.trpg_move(p_room_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  moved public.players;
begin
  -- Resolve moves and room messages in the same order across player connections.
  perform pg_catalog.pg_advisory_xact_lock(7419821);

  if not exists (select 1 from public.rooms where id = p_room_id) then
    raise exception '这个房间不存在';
  end if;

  update public.players
  set room_id = p_room_id, room_version = room_version + 1
  where user_id = auth.uid()
  returning * into moved;
  if not found then
    raise exception '这个账号尚未加入跑团';
  end if;
  return pg_catalog.to_jsonb(moved);
end;
$$;

create or replace function public.trpg_send(
  p_body text,
  p_room_id text default null,
  p_peer_id uuid default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor public.players%rowtype;
  peer public.players%rowtype;
  message_body text := pg_catalog.btrim(p_body);
  dice integer;
begin
  if message_body is null or pg_catalog.char_length(message_body) not between 1 and 1000 then
    raise exception '消息长度需要在 1 到 1000 字之间';
  end if;

  if (p_room_id is null) = (p_peer_id is null) then
    raise exception '请选择一个房间或一个私聊对象';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(7419821);
  select * into actor from public.players where user_id = auth.uid();
  if not found then
    raise exception '这个账号尚未加入跑团';
  end if;

  if p_room_id is not null and actor.room_id <> p_room_id then
    raise exception '你已离开该房间，请重新选择聊天对象';
  end if;

  if p_peer_id is not null then
    select * into peer from public.players where user_id = p_peer_id;
    if not found or peer.user_id = actor.user_id or not (actor.is_kp or peer.is_kp) then
      raise exception '私聊只开放给 KP 和单个玩家';
    end if;
  end if;

  if message_body ~ '^\.ra([[:space:]]|$)' then
    if message_body !~ '^\.ra[[:space:]]+侦查$' then
      raise exception '目前支持 .ra 侦查';
    end if;
    dice := 1 + pg_catalog.floor(pg_catalog.random() * 100)::integer;
    message_body := pg_catalog.format('侦查 %s / %s · %s', dice, actor.spot_hidden,
      case when dice <= actor.spot_hidden then '成功' else '失败' end);
  end if;

  insert into public.inbox (recipient_id, sender_id, sender_name, room_id, peer_id, body, is_roll)
    select recipient.user_id, actor.user_id, actor.name, p_room_id,
      case when p_peer_id is not null then
        case when recipient.user_id = actor.user_id then peer.user_id else actor.user_id end
      end,
      message_body, dice is not null
    from public.players as recipient
    where (p_room_id is not null and recipient.room_id = p_room_id)
       or (p_peer_id is not null and recipient.user_id in (actor.user_id, peer.user_id));
end;
$$;

create or replace function public.trpg_set_music(p_track_url text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.players where user_id = auth.uid() and is_kp) then
    raise exception '只有 KP 可以控制音乐';
  end if;

  if p_track_url is not null and (pg_catalog.char_length(p_track_url) > 2048
      or p_track_url !~ '^https://[^/@[:space:]]+(/[^[:space:]]*)?$') then
    raise exception '请输入 HTTPS 音频直链';
  end if;

  update public.music_state
  set track_url = p_track_url, started_at = clock_timestamp()
  where id = 1;
end;
$$;

revoke execute on function public.trpg_contacts(), public.trpg_move(text),
  public.trpg_send(text, text, uuid), public.trpg_set_music(text)
from public, anon, authenticated;
grant execute on function public.trpg_contacts(), public.trpg_move(text),
  public.trpg_send(text, text, uuid), public.trpg_set_music(text)
to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'inbox') then
    alter publication supabase_realtime add table public.inbox;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'music_state') then
    alter publication supabase_realtime add table public.music_state;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'players') then
    alter publication supabase_realtime add table public.players;
  end if;
end;
$$;

commit;

select id, name from public.rooms order by id;
