export const TEXT_FIELDS = [
  '姓名', '年龄', '身高', '体重', '性格概述', '立绘', '核心特长', '额外特长', '内心创伤', '魔法', '身世背景',
];
export const ATTRIBUTE_NAMES = ['体能', '知识', '观察', '意志'];

export function readCardFields(data) {
  const fields = Object.fromEntries(TEXT_FIELDS.map((field) => [field, (data.get(field) ?? '').trim()]));
  const attributes = Object.fromEntries(ATTRIBUTE_NAMES.map((name) => [name, Number(data.get(name) ?? 0)]));
  const hobbies = data.getAll('爱好').map((hobby) => hobby.trim()).filter(Boolean);
  return { ...fields, 属性: attributes, 爱好: hobbies };
}

export function cardPoints(card) {
  const available = 180 - (card.额外特长 ? 30 : 0) - 15 * Math.max(0, card.爱好.length - 3);
  const used = Object.values(card.属性).reduce((total, value) => {
    const cost = Math.min(value, 50) + 2 * Math.max(0, Math.min(value, 80) - 50) + 3 * Math.max(0, value - 80);
    return total + cost;
  }, 0);
  return { available, used, remaining: available - used };
}

export function portraitUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function buildCharacterCard(data, previous) {
  const fields = readCardFields(data);
  if (!fields.姓名 || Array.from(fields.姓名).length > 60) throw new Error('请填写 1–60 字的角色名。');
  if (Object.values(fields.属性).some((value) => !Number.isInteger(value) || value < 0)) {
    throw new Error('属性需要填写非负整数。');
  }
  if (fields.爱好.length > 5) throw new Error('最多填写 5 项爱好。');
  if (cardPoints(fields).remaining < 0) throw new Error('属性点数超出可用点数。');
  if (fields.立绘 && !portraitUrl(fields.立绘)) throw new Error('立绘链接需要使用 HTTPS。');

  return {
    ...previous,
    ...fields,
    属性: { ...previous?.属性, ...fields.属性 },
    魔女化进度: previous?.魔女化进度 ?? 0,
  };
}
