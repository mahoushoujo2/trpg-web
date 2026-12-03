import assert from 'node:assert/strict';
import test from 'node:test';
import { emailForPlayerNumber } from '../src/player-login.js';

test('number login reuses the three existing test identities', () => {
  assert.equal(emailForPlayerNumber('01'), 'kp@example.com');
  assert.equal(emailForPlayerNumber('2'), 'player-a@example.com');
  assert.equal(emailForPlayerNumber(' 003 '), 'player-b@example.com');
});

test('new player numbers derive a predictable account address', () => {
  assert.equal(emailForPlayerNumber('4'), 'player-04@example.com');
  assert.equal(emailForPlayerNumber('123'), 'player-123@example.com');
  for (const invalid of ['0', '-1', 'abc', '2@example.com', '1000000']) {
    assert.throws(() => emailForPlayerNumber(invalid), /玩家编号/);
  }
});
