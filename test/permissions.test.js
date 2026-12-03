import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const kp = '10000000-0000-0000-0000-000000000001';
const alice = '10000000-0000-0000-0000-000000000002';
const bob = '10000000-0000-0000-0000-000000000003';
const outsider = '10000000-0000-0000-0000-000000000004';

test('room history, KP chats and music remain restricted at the database', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.rooms (id text primary key, name text not null);
      insert into public.rooms values ('study', '书房'), ('hall', '走廊');
      create publication supabase_realtime;
    `);
    const migration = await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    for (const id of [kp, alice, bob, outsider]) {
      await db.query('insert into auth.users values ($1)', [id]);
    }
    const authorizeKp = await readFile(new URL('../supabase/authorize-kp.sql', import.meta.url), 'utf8');
    await db.exec(authorizeKp.replace('__BROWSER_USER_ID__', kp));
    await db.exec(authorizeKp.replace('__BROWSER_USER_ID__', kp));
    assert.deepEqual(
      (await db.query('select user_id, name, character_card from public.players where is_kp')).rows,
      [{ user_id: kp, name: 'KP', character_card: null }],
    );
    await assert.rejects(db.exec(authorizeKp.replace('__BROWSER_USER_ID__', outsider)), /players_one_kp/);
    await db.exec('rollback');
    await db.query(
      `insert into public.players (user_id, name, room_id)
       values ($1, '甲', 'study'), ($2, '乙', 'hall')`,
      [alice, bob],
    );

    async function asPlayer(id) {
      await db.exec('set role authenticated');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    }
    async function messages() {
      const { rows } = await db.query('select body from public.inbox order by id');
      return rows.map(({ body }) => body);
    }
    async function send(body, room = null, peer = null) {
      await db.query('select public.trpg_send($1, $2, $3)', [body, room, peer]);
    }

    await asPlayer(alice);
    await send('进房前的发言', 'study');
    assert.deepEqual(await messages(), ['进房前的发言']);
    const { rows: otherPlayers } = await db.query('select user_id from public.players');
    assert.deepEqual(otherPlayers, [{ user_id: alice }]);

    await asPlayer(bob);
    assert.deepEqual(await messages(), []);
    await assert.rejects(send('越房发言', 'study'), /你已离开该房间/);
    const { rows: moved } = await db.query("select public.trpg_move('study') as player");
    assert.equal(moved[0].player.room_id, 'study');
    assert.equal(moved[0].player.room_version, 1);
    assert.deepEqual(await messages(), []);

    await asPlayer(alice);
    await send('进房后的发言', 'study');
    await send('只给 KP', null, kp);
    await send('.ra 侦查', null, kp);
    await assert.rejects(send('给另一个玩家', null, bob), /私聊只开放/);
    await assert.rejects(db.query('select public.trpg_set_music(null)'), /只有 KP/);
    await assert.rejects(db.query("update public.players set is_kp = true"), /permission denied/);
    await assert.rejects(db.query('insert into public.inbox default values'), /permission denied/);

    await asPlayer(kp);
    const received = await messages();
    assert.deepEqual(received.slice(0, 3), ['进房前的发言', '进房后的发言', '只给 KP']);
    assert.match(received[3], /^侦查 (?:[1-9]\d?|100) \/ 50 · (成功|失败)$/u);
    await db.query("select public.trpg_set_music('https://example.com/track.mp3')");

    await asPlayer(bob);
    assert.deepEqual(await messages(), ['进房后的发言']);
    const { rows: contacts } = await db.query('select user_id from public.trpg_contacts()');
    assert.deepEqual(contacts, [{ user_id: kp }]);
    const { rows: tracks } = await db.query('select track_url from public.music_state');
    assert.deepEqual(tracks, [{ track_url: 'https://example.com/track.mp3' }]);

    await asPlayer(outsider);
    assert.deepEqual(await messages(), []);
    assert.deepEqual((await db.query('select * from public.rooms')).rows, []);
    assert.deepEqual((await db.query('select * from public.music_state')).rows, []);
    await assert.rejects(send('未加入的账号发言', 'study'), /这个账号尚未加入跑团/);

    const forgedCard = { 角色名: '旅人', 魔法: '静止', user_id: kp, is_kp: true };
    const { rows: imported } = await db.query(
      'select public.trpg_import_character($1, $2, $3) as player',
      ['旅人', 70, JSON.stringify(forgedCard)],
    );
    assert.equal(imported[0].player.user_id, outsider);
    assert.equal(imported[0].player.is_kp, false);
    assert.deepEqual(imported[0].player.character_card, forgedCard);
    assert.deepEqual(await messages(), []);
    await assert.rejects(db.query('select public.trpg_set_music(null)'), /只有 KP/);

    await db.query("select public.trpg_move('hall')");
    await db.query('select public.trpg_import_character($1, $2, $3)', ['换名', 40, '{"角色名":"换名"}']);
    assert.deepEqual(
      (await db.query('select user_id, name, spot_hidden, room_id from public.players')).rows,
      [{ user_id: outsider, name: '换名', spot_hidden: 40, room_id: 'hall' }],
    );

    await asPlayer(bob);
    assert.deepEqual(
      (await db.query('select character_card from public.players where user_id = $1', [outsider])).rows,
      [],
    );

    await db.exec('set role anon');
    await assert.rejects(db.query('select * from public.inbox'), /permission denied/);
    await assert.rejects(db.query('select * from public.trpg_contacts()'), /permission denied/);
    await assert.rejects(db.query("select public.trpg_import_character('测试', 50, '{}')"), /permission denied/);
  } finally {
    await db.close();
  }
});
