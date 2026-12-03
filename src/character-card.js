export const CHARACTER_CARD_LIMIT = 128 * 1024;

export function parseCharacterCard(text) {
  let card;
  try {
    card = JSON.parse(text);
  } catch {
    throw new Error('请选择有效的 JSON 角色卡。');
  }

  if (!card || typeof card !== 'object' || Array.isArray(card)) {
    throw new Error('角色卡需要是一个 JSON 对象。');
  }

  const rawName = card.角色名 ?? card.角色名称 ?? card.姓名 ?? card.name;
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || Array.from(name).length > 60) throw new Error('请填写 1–60 字的角色名。');

  const skill = card.侦查 ?? card.spot_hidden ?? card.技能?.侦查 ?? card.skills?.侦查 ?? 50;
  const value = typeof skill === 'object' && skill !== null ? skill.value : skill;
  const spotHidden = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(spotHidden) || spotHidden < 0 || spotHidden > 100) {
    throw new Error('侦查值需要是 0–100 的整数。');
  }

  return { name, spotHidden, card };
}
