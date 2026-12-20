/**
 * 演説ジェネレーター（3作目）用アダプタ。v0.8.0 で原文の構成と量に合わせ、池を広げて抽選の幅も両立させた。
 * data.js の形式: 題材ごとのオブジェクト
 *   { name, result, fellows, kinds: [], places: [], scenes: [], epithets: [], asks: [],
 *     endure, troops: [], remind: [], finale2: [] }
 * name=題材、result=締めの帰結、fellows=「私に付き従う○○諸君」の○○、
 * asks=呼びかけの3段の問い（弱→強→最強）。endure=後半「堪え続けてきた」行（全文）、
 * troops=精鋭紹介の3行、remind=「連中に〜を思い出させよう」の〜（2件）、
 * finale2=最後の号令の3行（最終行はアダプタが付ける）。
 * 節の型（全11節）: 宣言／列挙（様態＋場所を1つの流れで）／情景の畳みかけ／呼びかけ／
 *   群衆の応答／締め／握り拳と堪え続けた件／大帰結の連呼／精鋭紹介／思い出させよう／号令。
 * 題材・帰結・後半の文はパック meta に載せる（エンジンの fill / getPack 経由）。
 * 旧形式（times / scenes1 / scenes2、後半なし）も正規化して受け付ける。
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
    const endureRaw = row.endure || ('だがこの日々の底で 長いこと堪え続けてきた我々に ただの' + row.name + 'ではもはや足りない！！');
    const endure = Array.isArray(endureRaw) ? endureRaw : [endureRaw];
    const troops = row.troops || [
      '我らはわずかに数人の集まりに過ぎない',
      'だが諸君は一騎当千の古強者だと私は信仰している',
      'ならば我らは諸君と私で 大きな軍集団となる',
    ];
    const remind = row.remind || ['恐怖の味', '軍靴の音'];
    const finale2 = row.finale2 || ['諸君と共に戦場へ征く', '目標 目の前の戦場 全員へ伝達', '作戦 状況を開始せよ 征くぞ諸君'];
    return { kinds, scenes, asks, endure, troops, remind, finale2 };
  }

  // 情景の受けの言葉（末尾の決まり文句）。同じ受けが1回の演説に重ならないよう、
  // エンジンの keyOf / maxPerKey で上限を付ける（重い受けは1回まで、それ以外は2回まで）。
  const SCENE_ENDINGS = ['とてもとても悲しいものだ', '屈辱の極みだ', '感動すら覚える', '絶頂すら覚える', '心がおどる', '胸がすく', 'もうたまらない', '最高だ', 'たまらない', '好きだ'];
  function sceneKey(text) {
    const t = String(text).replace(/[！!。\s]+$/, '');
    for (const e of SCENE_ENDINGS) if (t.endsWith(e)) return e;
    return t;
  }
  function sceneCap(key) {
    return (key === 'とてもとても悲しいものだ' || key === '屈辱の極みだ') ? 1 : 2;
  }

  function speechConfig(DATA, overrides) {
    const packs = DATA.map((row, k) => {
      const n = normalize(row);
      return {
        id: String(k),
        name: row.name,
        meta: {
          subject: row.name, result: row.result, fellows: row.fellows,
        },
        slots: [n.kinds, row.places, n.scenes, row.epithets, n.asks, n.endure, n.troops, n.remind, n.finale2],
      };
    });

    const units = [
      { slots: [] }, // 0 宣言（固定文）
      { slots: [0, 1], repeat: [{ min: 8, max: 8 }, { min: 10, max: 10 }] }, // 1 列挙（様態＋場所・1つの流れ）
      { slots: [2], repeat: { min: 10, max: 13, keyOf: sceneKey, maxPerKey: sceneCap } }, // 2 情景の畳みかけ（受けの言葉の重なりを抑える）
      { slots: [3, 4], repeat: [null, { min: 3, max: 3 }] }, // 3 呼びかけ（形容＋問い3件を抽選）
      { slots: [], voice: 'crowd' }, // 4 群衆の応答
      { slots: [] }, // 5 締め（固定文）
      { slots: [5], repeat: { min: 1, max: 1 } }, // 6 握り拳／堪え続けてきた件（1件を抽選）
      { slots: [] }, // 7 大帰結の連呼
      { slots: [6], repeat: { min: 3, max: 3 } }, // 8 精鋭紹介（3行を抽選）
      { slots: [7], repeat: { min: 2, max: 2 } }, // 9 思い出させよう（2件を抽選）
      { slots: [8], repeat: { min: 3, max: 3 } }, // 10 号令（3行を抽選）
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
        const asks = Array.isArray(values[4]) ? values[4] : [values[4]];
        const endure = Array.isArray(values[5]) ? values[5] : [values[5]];
        const troops = Array.isArray(values[6]) ? values[6] : [values[6]];
        const remind = Array.isArray(values[7]) ? values[7] : [values[7]];
        const finale2 = Array.isArray(values[8]) ? values[8] : [values[8]];
        const kinds = Array.isArray(values[0]) ? values[0] : [values[0]];
        const places = Array.isArray(values[1]) ? values[1] : [values[1]];
        const scenes = Array.isArray(values[2]) ? values[2] : [values[2]];
        const placePairs = [];
        for (let i = 0; i < places.length; i += 2) placePairs.push(places.slice(i, i + 2).join('　'));
        return [
          ['諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が好きだ', '諸君 私は' + S + 'が大好きだ'],
          kinds.map((t) => t + 'が好きだ').concat(placePairs, ['この世で行われる ありとあらゆる' + S + 'が大好きだ']),
          scenes.map((s) => String(s)),
          ['諸君 私は' + S + 'を ' + values[3] + S + 'を望んでいる', '諸君 私に付き従う' + F + '諸君', '君たちは一体 何を望んでいる？'].concat(asks),
          '『' + S + '！ ' + S + '！ ' + S + '！』',
          'よろしい ならば' + R + 'だ',
          ['我々は渾身の力をこめて 今まさに振り下ろさんとする握り拳だ'].concat(endure),
          ['大' + R + 'を！！', '一心不乱の大' + R + 'を！！'],
          troops.slice(),
          ['我々を忘却の彼方へと追いやり 眠りこけている連中を叩き起こそう',
            '髪の毛をつかんで引きずり降ろし 眼を開けさせ思い出させよう']
            .concat(remind.map((r) => '連中に' + r + 'を思い出させよう'))
            .concat(['天と地のはざまには 奴らの哲学では思いもよらない事があることを思い出させよう']),
          finale2.concat(['さぁ諸君 地獄の' + R + 'を作るぞ']),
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
