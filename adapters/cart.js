/**
 * 聖買戦争 ｜ Unlimited Cart Works 用アダプタ。
 * 既存 data.js（店ごとの配列: [店名, 英名, 称号, 枠0...枠7]、候補は '|' 区切り、
 * 枠1以降は 'EN/JA'）を chant-engine の config へ変換する。
 */
(function (global) {
  'use strict';

  const LINE_SLOTS = [[0], [1, 2], [3], [4], [5], [6], [7], []]; // 行（節）→枠の対応

  function cartConfig(DATA, overrides) {
    // overrides.bowlPackIds: 第6節の英語を 'to fill my bowl.' にするパックIDの配列
    // （麺の大項目用。未指定なら既定の買い物用末尾）
    // overrides.railPackIds: 鉄道用 'to reach my destination.'。混合時も素パックの分類で決まる。
    const endingByPack = new Map();
    for (const [ids, ending] of [
      [(overrides && overrides.bowlPackIds) || [], ' to fill my bowl.'],
      [(overrides && overrides.railPackIds) || [], ' to reach my destination.'],
    ]) {
      for (const id of ids) endingByPack.set(id, ending);
    }
    // overrides.shortNames: { 店名: 通称 }。詠唱本文（第1節・最終節）で店名の
    // 代わりに通称を使う（例: ラーメン二郎→二郎）。ボタンや印の表示名は不変。
    const shortNames = (overrides && overrides.shortNames) || {};
    const chantName = (p) => shortNames[p.name] || p.name;
    const packs = DATA.map((row, k) => ({
      id: String(k),
      name: row[0],
      meta: { en: row[1], title: row[2] },
      slots: row.slice(3).map((p) => p.split('|')),
    }));

    const units = LINE_SLOTS.map((slots, j) => {
      if (j === 7) {
        // 最終節は店名・英名・称号から生成される特殊行。
        // 再抽選は「称号つき版」との切り替え（現行の挙動をそのまま移植）。
        return {
          slots: [],
          reroll(api) {
            if (api.peekEdit(7) !== undefined) { api.deleteEdit(7); return; }
            const p = api.getPack();
            api.putEdit(7, [
              'So as I pray, Unlimited ' + p.meta.en + ' Works.',
              'その体は、きっと' + chantName(p) + 'で出来ていた　（' + p.meta.title + '）',
            ]);
          },
        };
      }
      if (j === 1) return { slots, pick: 'one' }; // 第2節は枠1・2のうち1枠だけ引き直す
      return { slots };
    });

    const config = {
      shareId: 'unlimited-cart',
      validateShareEdit: v => Array.isArray(v) && v.length === 2 && v.every(t => typeof t === 'string'),
      packs,
      units,
      mixedPackId: 'yaminabe', // 全店混合（文型の店名は素の店＝直前に選んでいた店を使う）
      defaultOriginPack: '0',
      mixedStrategy: 'mixed-uniform',
      rollPolicy: 'subset',
      editLevel: 'line',
      avoidReuse: false,
      onPackSwitch: 'reset',
      historyLimit: 50,
      initialPack: '0',
      // 文型: 現行 poem() と同一の組み立て。values は枠ごとの候補文字列（'EN/JA'）
      template(pack, values) {
        const pair = (s) => { const [en, ja] = String(s).split('/'); return [en, ja]; };
        const a = values[0];
        const [b, B] = pair(values[1]);
        const [c, C] = pair(values[2]);
        const [d, D] = pair(values[3]);
        const [f, F] = pair(values[4]);
        const [g, G] = pair(values[5]);
        const [h, H] = pair(values[6]);
        const [i, I] = pair(values[7]);
        const n = chantName(pack), e = pack.meta.en;
        return [
          ['I am the bone of my ' + a + '.', '体は' + n + 'で出来ている'],
          [b + ' is my body, and ' + c + ' is my blood.', '血潮は' + B + 'で　心は' + C],
          ['I have seen over a thousand ' + d + '.', '幾たびの' + D + 'を越えて不敗'],
          ['Unknown to ' + f + ',', 'ただの一度も' + F],
          ['Nor known to ' + g + '.', 'ただの一度も' + G],
          ['Have endured ' + h + (endingByPack.get(pack.id) || ' to fill my cart.'), '彼の者は常に独り　' + H],
          ['Yet, these hands will never hold ' + i + '.', '故に、' + I],
          ['So as I pray, Unlimited ' + e + ' Works.', 'その体は、きっと' + n + 'で出来ていた'],
        ];
      },
      formatCopy(lines) {
        return lines.map(([a, b]) => a + '\n――' + b).join('\n\n');
      },
    };
    return Object.assign(config, overrides || {});
  }

  const api = { cartConfig, LINE_SLOTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CartAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis);
