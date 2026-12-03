import { createClient } from '@supabase/supabase-js';
import { CHARACTER_CARD_LIMIT, parseCharacterCard } from './character-card.js';
import authorizeKpSql from '../supabase/authorize-kp.sql?raw';

const get = (id) => document.getElementById(id);
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const kpSetup = new URLSearchParams(window.location.search).get('setup') === 'kp';
let client;
let channel;
let peerId;
let player;
let rooms = [];
let contacts = [];
let inbox = new Map();
let composerScope;
const drafts = new Map();
let music;
let musicEnabled = false;
let audioRevision = 0;
let revision = 0;
let moving = false;
const audio = get('audio');
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });

function showError(error) {
  const message = error?.message ?? error ?? '';
  get('notice').textContent = error?.code === 'anonymous_provider_disabled'
    ? '尚未启用匿名登录，请联系 KP。'
    : message;
  get('notice').hidden = !message;
}

function result(response) {
  if (response.error) throw response.error;
  return response.data;
}

async function perform(button, work) {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  showError();
  try {
    await work();
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

function renderCharacter() {
  get('identity').textContent = player.is_kp && player.name !== 'KP' ? player.name + ' · KP' : player.name;
  get('show-card').hidden = player.is_kp;
  get('music-form').hidden = !player.is_kp;
  get('card-title').textContent = player.name;
  get('card-spot').textContent = String(player.spot_hidden);
  get('card-details').hidden = !player.character_card;
  get('card-data').textContent = player.character_card ? JSON.stringify(player.character_card, null, 2) : '';
}

function choice(label, current, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'subtle';
  button.textContent = label;
  button.setAttribute('aria-pressed', String(current));
  button.addEventListener('click', () => perform(button, action));
  return button;
}

function renderMessages(scroll = false) {
  const list = get('messages');
  const scrollToEnd = scroll || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const selection = [...inbox.values()]
    .filter((item) => peerId ? item.peer_id === peerId : item.room_id === player.room_id)
    .sort((first, second) => first.id - second.id);

  const fragment = document.createDocumentFragment();
  for (const item of selection) {
    const row = document.createElement('li');
    if (item.is_roll) row.className = 'roll';
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    const name = document.createElement('strong');
    name.textContent = item.sender_name;
    const time = document.createElement('time');
    time.dateTime = item.created_at;
    time.textContent = clock.format(new Date(item.created_at));
    meta.append(name, time);
    const body = document.createElement('p');
    body.className = 'message-body';
    body.textContent = item.body;
    row.append(meta, body);
    fragment.append(row);
  }
  if (selection.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = '暂无消息';
    fragment.append(empty);
  }
  list.replaceChildren(fragment);
  if (scrollToEnd) list.scrollTop = list.scrollHeight;
}

function renderScope() {
  const room = rooms.find((option) => option.id === player.room_id);
  const peer = contacts.find((person) => person.user_id === peerId);
  const label = peer ? '私聊 · ' + peer.name : room?.name ?? '房间';
  const scope = peer ? 'private:' + peer.user_id : 'room:' + player.room_id;
  if (scope !== composerScope) {
    const input = get('message');
    if (composerScope) drafts.set(composerScope, input.value);
    input.value = drafts.get(scope) ?? '';
    composerScope = scope;
  }
  get('scope').textContent = label;
  get('message').setAttribute('aria-label', '向' + label + '发言');
  get('rooms').replaceChildren(...rooms.map((option) => choice(
    option.name,
    !peerId && player.room_id === option.id,
    () => move(option.id),
  )));
  get('contacts').replaceChildren(...contacts.map((person) => choice(
    person.name,
    peerId === person.user_id,
    () => {
      peerId = person.user_id;
      renderScope();
    },
  )));
  if (contacts.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = '暂无联系人';
    get('contacts').append(empty);
  }
  renderMessages(true);
}

async function move(roomId) {
  if (moving) return;
  moving = true;
  const current = revision;
  try {
    let moved = player;
    if (player.room_id !== roomId) {
      moved = result(await client.rpc('trpg_move', { p_room_id: roomId }));
    }
    if (revision !== current) return;
    if (moved.room_version >= player.room_version) player = moved;
    peerId = undefined;
    renderScope();
  } finally {
    if (revision === current) moving = false;
  }
}

function receivePlayer(updatedPlayer) {
  if (updatedPlayer.room_version <= player.room_version) return;
  player = updatedPlayer;
  renderCharacter();
  renderScope();
}

function mergeInbox(items) {
  for (const item of items) inbox.set(item.id, item);
  if (inbox.size > 300) {
    const ids = [...inbox.keys()].sort((first, second) => first - second);
    for (const id of ids.slice(0, ids.length - 300)) inbox.delete(id);
  }
  renderMessages();
}

function seekToMusicStart() {
  if (!music?.track_url || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
  const elapsed = Math.max(0, (Date.now() - Date.parse(music.started_at)) / 1000);
  if (Number.isFinite(elapsed)) audio.currentTime = elapsed % audio.duration;
}

function renderAudioToggle() {
  get('audio-toggle').setAttribute('aria-pressed', String(musicEnabled));
  get('audio-toggle').textContent = musicEnabled ? '静音' : '开启音乐';
}

function applyMusic() {
  const current = ++audioRevision;
  if (!musicEnabled || !music?.track_url) {
    audio.pause();
    if (audio.hasAttribute('src')) {
      audio.removeAttribute('src');
      audio.load();
    }
    return;
  }
  if (audio.getAttribute('src') !== music.track_url) audio.src = music.track_url;
  seekToMusicStart();
  audio.play().catch(() => {
    if (current !== audioRevision) return;
    musicEnabled = false;
    renderAudioToggle();
    showError('音频无法播放。请确认链接是可访问的音频文件，或再点一次「开启音乐」。');
  });
}

function receiveMusic(row) {
  if (music && Date.parse(row.started_at) < Date.parse(music.started_at)) return;
  if (music?.started_at === row.started_at && music.track_url === row.track_url) return;
  music = row;
  applyMusic();
}

async function synchronize(current) {
  const [messages, track, ownPlayer] = await Promise.all([
    client.from('inbox').select('*').order('id', { ascending: false }).limit(200),
    client.from('music_state').select('*').eq('id', 1).single(),
    client.from('players').select('*').maybeSingle(),
  ]);
  if (current !== revision) return;
  const own = result(ownPlayer);
  if (!own) {
    exitGame();
    showError('这个浏览器的角色记录已失效，请重新导入角色卡。');
    return;
  }
  receivePlayer(own);
  mergeInbox(result(messages));
  receiveMusic(result(track));
}

function subscribe(current) {
  const id = player.user_id;
  channel = client.channel('trpg:' + id);
  channel.on('postgres_changes', {
    event: 'INSERT', schema: 'public', table: 'inbox', filter: 'recipient_id=eq.' + id,
  }, (event) => {
    if (current === revision) mergeInbox([event.new]);
  });
  channel.on('postgres_changes', {
    event: 'UPDATE', schema: 'public', table: 'music_state',
  }, (event) => {
    if (current === revision) receiveMusic(event.new);
  });
  channel.on('postgres_changes', {
    event: 'UPDATE', schema: 'public', table: 'players', filter: 'user_id=eq.' + id,
  }, (event) => {
    if (current === revision) receivePlayer(event.new);
  });
  channel.subscribe((status) => {
    if (current !== revision) return;
    get('connection').textContent = status === 'SUBSCRIBED' ? '已连接' : '正在重连…';
    get('connection').dataset.online = String(status === 'SUBSCRIBED');
    if (status === 'SUBSCRIBED') synchronize(current).catch((error) => {
      if (current === revision) showError(error);
    });
  });
}

function exitGame() {
  ++revision;
  if (channel) void client.removeChannel(channel);
  channel = undefined;
  player = undefined;
  peerId = undefined;
  music = undefined;
  musicEnabled = false;
  moving = false;
  inbox.clear();
  drafts.clear();
  composerScope = undefined;
  applyMusic();
  renderAudioToggle();
  get('messages').replaceChildren();
  get('message').value = '';
  get('track').value = '';
  get('identity').textContent = '';
  get('card-data').textContent = '';
  get('card-details').open = false;
  if (get('character-dialog').open) get('character-dialog').close();
  if (get('kp-dialog').open) get('kp-dialog').close();
  get('session-bar').hidden = true;
  get('game').hidden = true;
  get('entry').hidden = false;
}

async function enterGame({ kpOnly = false } = {}) {
  exitGame();
  const current = revision;
  const [ownPlayer, allRooms, allContacts] = await Promise.all([
    client.from('players').select('*').maybeSingle(),
    client.from('rooms').select('*').order('id'),
    client.rpc('trpg_contacts'),
  ]);
  if (current !== revision) return;
  const own = result(ownPlayer);
  if (!own || (kpOnly && !own.is_kp)) return;
  player = own;
  rooms = result(allRooms);
  contacts = result(allContacts);
  get('session-bar').hidden = false;
  renderCharacter();
  get('connection').textContent = '正在连接…';
  get('connection').dataset.online = 'false';
  get('entry').hidden = true;
  get('game').hidden = false;
  renderScope();
  subscribe(current);
  await synchronize(current);
}

function withBrowserSession(work) {
  const run = async () => {
    const current = result(await client.auth.getSession()).session;
    const session = current ?? result(await client.auth.signInAnonymously()).session;
    if (!session) throw new Error('无法建立浏览器身份，请重试。');
    return work(session);
  };
  return navigator.locks ? navigator.locks.request('trpg-import-character', run) : run();
}

async function importCharacter(file) {
  if (file.size > CHARACTER_CARD_LIMIT) throw new Error('请选择 128 KB 以内的角色卡。');
  const { name, spotHidden, card } = parseCharacterCard(await file.text());
  const saved = await withBrowserSession(async () => result(await client.rpc('trpg_import_character', {
    p_name: name,
    p_spot_hidden: spotHidden,
    p_card: card,
  })));
  if (player) receivePlayer(saved);
  else await enterGame();
}

get('start-kp').addEventListener('click', (event) => {
  void perform(event.currentTarget, async () => {
    const browserId = await withBrowserSession((session) => session.user.id);
    await enterGame({ kpOnly: true });
    if (player) return;
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(browserId)) {
      throw new Error('无法读取浏览器身份，请重试。');
    }
    get('kp-command').value = authorizeKpSql.replace('__BROWSER_USER_ID__', browserId);
    get('kp-copy-status').textContent = '';
    get('kp-dialog').showModal();
  });
});
get('copy-kp-command').addEventListener('click', async () => {
  const command = get('kp-command');
  try {
    await navigator.clipboard.writeText(command.value);
    get('kp-copy-status').textContent = '已复制。';
  } catch {
    command.focus();
    command.select();
    get('kp-copy-status').textContent = '已选中命令，可以手动复制。';
  }
});

get('choose-card').addEventListener('click', () => get('card-file').click());
get('show-card').addEventListener('click', () => get('character-dialog').showModal());
get('replace-card').addEventListener('click', () => {
  get('character-dialog').close();
  get('card-file').click();
});
get('card-file').addEventListener('change', (event) => {
  const [file] = event.currentTarget.files;
  event.currentTarget.value = '';
  if (file) void perform(get(player ? 'show-card' : 'choose-card'), () => importCharacter(file));
});

get('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  void perform(event.submitter, async () => {
    const input = get('message');
    const draft = input.value;
    const scope = composerScope;
    const current = revision;
    if (!draft.trim()) return;
    result(await client.rpc('trpg_send', {
      p_body: draft,
      p_room_id: peerId ? null : player.room_id,
      p_peer_id: peerId ?? null,
    }));
    if (current !== revision) return;
    if (composerScope === scope) {
      if (input.value === draft) input.value = '';
      input.focus();
    } else if (drafts.get(scope) === draft) {
      drafts.delete(scope);
    }
  });
});

get('audio-toggle').addEventListener('click', () => {
  musicEnabled = !musicEnabled;
  renderAudioToggle();
  applyMusic();
});
audio.addEventListener('loadedmetadata', seekToMusicStart);

get('music-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void perform(event.submitter, async () => {
    const link = new URL(get('track').value.trim());
    if (link.protocol !== 'https:' || link.username || link.password) {
      throw new Error('请输入 HTTPS 音频直链。');
    }
    result(await client.rpc('trpg_set_music', { p_track_url: link.href }));
  });
});

get('stop-music').addEventListener('click', (event) => {
  void perform(event.currentTarget, async () => {
    result(await client.rpc('trpg_set_music', { p_track_url: null }));
    get('track').value = '';
  });
});

async function start() {
  if (!url || !key || url.includes('your-project') || key.includes('your_key')) {
    get('setup').hidden = false;
    return;
  }
  get('player-entry-actions').hidden = kpSetup;
  get('start-kp').hidden = !kpSetup;
  client = createClient(url, key, {
    auth: {
      storage: window.localStorage,
      storageKey: 'trpg-browser-character:' + new URL(url).host,
      detectSessionInUrl: false,
    },
  });
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') exitGame();
  });
  const current = result(await client.auth.getSession()).session;
  if (current) await enterGame({ kpOnly: kpSetup });
  else exitGame();
}

start().catch(showError);
