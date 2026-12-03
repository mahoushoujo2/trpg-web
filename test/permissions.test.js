import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const kp = '10000000-0000-0000-0000-000000000001';
const alice = '10000000-0000-0000-0000-000000000002';
const bob = '10000000-0000-0000-0000-000000000003';
const outsider = '10000000-0000-0000-0000-000000000004';
const late = '10000000-0000-0000-0000-000000000005';

test('room history, KP controls and character locks are enforced at the database', async () => {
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
      create function public.trpg_import_character(text, integer, jsonb) returns integer
        language sql as $$ select 0 $$;
    `);
    const migration = await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    for (const id of [kp, alice, bob, outsider, late]) {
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
    function card(name, eye) {
      return { 姓名: name, 爱好: [], 属性: { 体能: 0, 知识: 0, 观察: eye, 意志: 0 } };
    }
    async function save(value) {
      const { rows } = await db.query('select public.trpg_save_character($1) as player', [JSON.stringify(value)]);
      return rows[0].player;
    }
    async function startCampaign() {
      const { rows } = await db.query('select public.trpg_start_campaign() as state');
      return rows[0].state;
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
    await assert.rejects(startCampaign(), /只有 KP/);
    await assert.rejects(db.query('update public.campaign_state set started_at = now()'), /permission denied/);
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

    const forgedCard = { ...card('旅人', 70), 魔法: '静止', user_id: kp, is_kp: true };
    const created = await save(forgedCard);
    assert.equal(created.user_id, outsider);
    assert.equal(created.is_kp, false);
    assert.deepEqual(created.character_card, forgedCard);
    assert.deepEqual(await messages(), []);
    await assert.rejects(db.query('select public.trpg_set_music(null)'), /只有 KP/);

    await db.query("select public.trpg_move('hall')");
    await save(card('换名', 40));
    await assert.rejects(save({ ...card('换名', 95), 额外特长: '园艺', 爱好: ['一', '二', '三', '四', '五'] }), /超出/);
    assert.deepEqual(
      (await db.query('select user_id, name, spot_hidden, room_id from public.players')).rows,
      [{ user_id: outsider, name: '换名', spot_hidden: 40, room_id: 'hall' }],
    );

    await asPlayer(bob);
    assert.deepEqual(
      (await db.query('select character_card from public.players where user_id = $1', [outsider])).rows,
      [],
    );

    await asPlayer(kp);
    const started = await startCampaign();
    assert.ok(started.started_at);
    assert.deepEqual(await startCampaign(), started);
    await asPlayer(outsider);
    await assert.rejects(save(card('开团后改名', 65)), { code: 'PT409' });
    assert.equal((await db.query('select name from public.players')).rows[0].name, '换名');
    const stateRow = (await db.query('select * from public.campaign_state')).rows[0];
    assert.equal(stateRow.id, started.id);
    assert.equal(stateRow.started_at.getTime(), Date.parse(started.started_at));
    await assert.rejects(db.query("select public.trpg_import_character('测试', 50, '{}')"), /does not exist/);

    await asPlayer(late);
    assert.equal((await save(card('迟到的调查员', 30))).name, '迟到的调查员');
    await db.exec('reset role');
    await db.exec(migration);
    await asPlayer(late);
    await assert.rejects(save(card('再改名', 31)), { code: 'PT409' });

    await db.exec('set role anon');
    await assert.rejects(db.query('select * from public.inbox'), /permission denied/);
    await assert.rejects(db.query('select * from public.trpg_contacts()'), /permission denied/);
    await assert.rejects(save(card('测试', 50)), /permission denied/);
    await assert.rejects(startCampaign(), /permission denied/);
  } finally {
    await db.close();
  }
});
