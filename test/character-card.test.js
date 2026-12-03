import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCharacterCard } from '../src/character-card.js';

test('a character card preserves custom fields and imports the RP name and spot skill', () => {
  const card = { 角色名: '艾莉 ', 技能: { 侦查: { value: '70' } }, 魔法: { 名称: '静止' } };
  assert.deepEqual(parseCharacterCard(JSON.stringify(card)), { card, name: '艾莉', spotHidden: 70 });
  assert.equal(parseCharacterCard('{"name":"Alice"}').spotHidden, 50);
  assert.equal(parseCharacterCard('{"name":"Alice","spot_hidden":0}').spotHidden, 0);
});

test('invalid files, blank names, and non-integer or out-of-range skill values are rejected', () => {
  for (const text of ['', '[]', 'null', '{"name":" "}', '{"name":"艾莉","侦查":101}', '{"name":"艾莉","侦查":null,"spot_hidden":1.5}']) {
    assert.throws(() => parseCharacterCard(text));
  }
});
