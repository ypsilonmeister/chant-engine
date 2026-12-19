/**
 * 演説ジェネレーター（3作目）用アダプタ。
 * data.js の形式: 題材ごとのオブジェクト
 *   { name, result, fellows, times: [], places: [], scenes1: [], scenes2: [], epithets: [] }
 * name=題材、result=締めの帰結、fellows=「私に付き従う○○諸君」の○○。
 * 節の型: 宣言／時の列挙（可変長）／場所の列挙（可変長）／情景×2／呼びかけ／群衆の応答／締め。
 * 題材と帰結はパック meta に載せ、全節と締めで使い回す（エンジンの fill / getPack 経由）。
 */
(function (global) {
  'use strict';

  function speechConfig(DATA, overrides) {
    const packs = DATA.map((row, k) => ({
      id: String(k),
      name: row.name,
      meta: { subject: row.name, result: row.result, fellows: row.fellows },
      slots: [row.times, row.places, row.scenes1, row.scenes2, row.epithets],
    }));

    const units = [
      { slots: [] }, // 0 宣言（固定文）
      { slots: [0], repeat: { min: 2, max: 3 } }, // 1 時の列挙
      { slots: [1], repeat: { min: 2, max: 5 } }, // 2 場所の列挙
      { slots: [2] }, // 3 情景（心がおどる側）
      { slots: [3] }, // 4 情景（感動すら覚える側）
      { slots: [4] }, // 5 呼びかけ（形容）
      { slots: [], voice: 'crowd' }, // 6 群衆の応答
      { slots: [] }, // 7 締め（固定文）
    ];

    const config = {
      packs,
      units,
      rollPolicy: 'all',
      editLevel: 'line',
      avoidReuse: false,
      onPackSwitch: 'reset',
      historyLimit: 50,
      initialPack: '0',
      template(pack, values) {
        const S = pack.meta.subject, R = pack.meta.result, F = pack.meta.fellows;
        const times = Array.isArray(values[0]) ? values[0] : [values[0]];
        const places = Array.isArray(values[1]) ? values[1] : [values[1]];
        return [
          ['諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が大好きだ'],
          times.map((t) => t + 'が好きだ').join('　'),
          [places.join('　'), 'この世で行われる ありとあらゆる' + S + 'が大好きだ'],
          String(values[2]),
          String(values[3]),
          ['諸君 私は' + S + 'を ' + values[4] + S + 'を望んでいる', '諸君 私に付き従う' + F + '諸君', '君たちは一体 何を望んでいる？'],
          '（' + S + '！ ' + S + '！ ' + S + '！）',
          'よろしい ならば' + R + 'だ',
        ];
      },
      formatCopy(lines) {
        return lines.map((l) => (Array.isArray(l) ? l.join('\n') : String(l))).join('\n\n');
      },
    };
    return Object.assign(config, overrides || {});
  }

  const api = { speechConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SpeechAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis);
