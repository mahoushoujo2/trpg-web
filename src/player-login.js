const testAccounts = {
  '01': 'kp@example.com',
  '02': 'player-a@example.com',
  '03': 'player-b@example.com',
};

export function emailForPlayerNumber(value) {
  const input = value.trim();
  if (!/^[0-9]{1,6}$/.test(input) || Number(input) === 0) {
    throw new Error('请输入 1 到 999999 之间的玩家编号。');
  }
  const number = String(Number(input)).padStart(2, '0');
  return testAccounts[number] ?? 'player-' + number + '@example.com';
}
