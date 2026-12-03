import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCharacterCard, cardPoints } from '../src/character-card.js';

function fields(values) {
  const data = new FormData();
  for (const [name, value] of values) data.append(name, value);
  return data;
}

test('the character form preserves earlier data and charges staged attribute costs and extras', () => {
  const previous = { 魔女化进度: 10, 备注: '旧卡备注' };
  const card = buildCharacterCard(fields([
    ['姓名', ' 艾莉 '], ['额外特长', '园艺'], ['观察', '51'],
    ['爱好', '读书'], ['爱好', '发呆'], ['爱好', '烹饪'], ['爱好', '散步'], ['爱好', '绘画'],
  ]), previous);
  assert.equal(card.姓名, '艾莉');
  assert.deepEqual(card.属性, { 体能: 0, 知识: 0, 观察: 51, 意志: 0 });
  assert.equal(card.魔女化进度, 10);
  assert.equal(card.备注, '旧卡备注');
  assert.deepEqual(cardPoints(card), { available: 120, used: 52, remaining: 68 });
  assert.deepEqual(cardPoints({ ...card, 属性: { 体能: 50, 知识: 51, 观察: 80, 意志: 81 } }),
    { available: 120, used: 325, remaining: -205 });
});

test('invalid drafts are rejected while a named draft with unspent points can be saved', () => {
  const card = buildCharacterCard(fields([['姓名', '艾莉']]));
  assert.equal(card.魔女化进度, 0);
  assert.equal(cardPoints(card).remaining, 180);
  assert.throws(() => buildCharacterCard(fields([['姓名', ' ']])), /角色名/);
  assert.throws(() => buildCharacterCard(fields([['姓名', '艾莉'], ['观察', '1.5']])), /整数/);
  assert.throws(() => buildCharacterCard(fields([['姓名', '艾莉'], ['观察', '104']])), /超出/);
  assert.throws(() => buildCharacterCard(fields([['姓名', '艾莉'], ['立绘', 'http://example.org/image.png']])), /HTTPS/);
});
