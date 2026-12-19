/**
 * 演説ジェネレーター（3作目）用アダプタ。v0.6.0 で構造を原典の型へ寄せた。
 * data.js の形式: 題材ごとのオブジェクト
 *   { name, result, fellows, kinds: [], places: [], scenes: [], epithets: [], asks: [] }
 * name=題材、result=締めの帰結、fellows=「私に付き従う○○諸君」の○○、
 * asks=呼びかけの3段の問い（弱→強→最強の順に3件）。
 * 節の型: 宣言／様態の列挙（可変長）／場所の列挙（可変長）／情景の畳みかけ（可変長）／
 *         呼びかけ（宣言＋3段の問い）／群衆の応答／締め。
 * 題材・帰結・問いはパック meta に載せ、全節で使い回す（エンジンの fill / getPack 経由）。
 * 旧形式（times / scenes1 / scenes2、asks なし）も正規化して受け付ける。
 */
(function (global) {
  'use strict';

  function normalize(row) {
    const kinds = row.kinds || row.times || [];
    const scenes = row.scenes || [].concat(row.scenes1 || [], row.scenes2 || []);
    const asks = row.asks || [
      '更なる' + row.name + 'を望むか？',
      '情け容赦のない' + row.name + 'を望むか？',
      '嵐のような' + row.result + 'を望むか？',
    ];
    return { kinds, scenes, asks };
  }

  function speechConfig(DATA, overrides) {
    const packs = DATA.map((row, k) => {
      const n = normalize(row);
      return {
        id: String(k),
        name: row.name,
        meta: { subject: row.name, result: row.result, fellows: row.fellows, asks: n.asks },
        slots: [n.kinds, row.places, n.scenes, row.epithets],
      };
    });

    const units = [
      { slots: [] }, // 0 宣言（固定文）
      { slots: [0], repeat: { min: 4, max: 6 } }, // 1 様態の列挙
      { slots: [1], repeat: { min: 4, max: 7 } }, // 2 場所の列挙
      { slots: [2], repeat: { min: 3, max: 4 } }, // 3 情景の畳みかけ
      { slots: [3] }, // 4 呼びかけ（形容＋3段の問い）
      { slots: [], voice: 'crowd' }, // 5 群衆の応答
      { slots: [] }, // 6 締め（固定文）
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
        const asks = pack.meta.asks || [];
        const kinds = Array.isArray(values[0]) ? values[0] : [values[0]];
        const places = Array.isArray(values[1]) ? values[1] : [values[1]];
        const scenes = Array.isArray(values[2]) ? values[2] : [values[2]];
        return [
          ['諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が大好きだ'],
          kinds.map((t) => t + 'が好きだ').join('　'),
          [places.join('　'), 'この世で行われる ありとあらゆる' + S + 'が大好きだ'],
          scenes.map((s) => String(s)),
          ['諸君 私は' + S + 'を ' + values[3] + S + 'を望んでいる', '諸君 私に付き従う' + F + '諸君', '君たちは一体 何を望んでいる？'].concat(asks),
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
