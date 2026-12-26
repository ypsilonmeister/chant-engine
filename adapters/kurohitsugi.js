/**
 * 黒棺詠唱ジェネレーター用アダプタ（参照実装）。
 * 既存 data.js（SLOT_META / THEME_PACKS）を chant-engine の config へ変換する。
 * 黒棺本体への組み込みは Phase 2 で行う。本ファイルは Phase 1 の同等性検証用。
 */
(function (global) {
  'use strict';

  function kurohitsugiConfig(THEME_PACKS, SLOT_META, overrides) {
    const realKeys = Object.keys(THEME_PACKS).filter((k) => k !== 'yaminabe' && THEME_PACKS[k].words);
    const packs = realKeys.map((key) => ({
      id: key,
      name: THEME_PACKS[key].name,
      meta: {},
      slots: THEME_PACKS[key].words,
    }));

    // 現行の初期スロット（テーマ work の初期語）
    const initialWords = ['過労', '査定', '定時', '物価', '目減り', '紙', '急騰', '反発', '市場価値', '昇給'];

    const config = {
      shareId: 'kurohitsugi',
      validateShareEdit: v => typeof v === 'string',
      packs,
      units: SLOT_META.map((m) => ({ slots: [m.id], label: m.label, hint: m.hint })),
      mixedPackId: 'yaminabe',
      defaultOriginPack: 'work',
      mixedStrategy: 'mixed-markov',
      markov: true,
      chaos: 35,
      avoidReuse: true,
      onPackSwitch: 'reroll', // テーマ切替: 固定枠は保ち、未固定枠を引き直す
      rollPolicy: 'all',
      editLevel: 'slot',
      historyLimit: 50,
      initialPack: 'work',
      initialPicks(packId) {
        const origin = packId === 'yaminabe' ? 'work' : packId;
        const pack = packs.find((p) => p.id === origin);
        return SLOT_META.map((m, slot) => {
          const idx = packId === 'work' || packId === 'yaminabe'
            ? pack.slots[slot].indexOf(initialWords[slot])
            : 0;
          return { pack: origin, index: idx < 0 ? 0 : idx };
        });
      },
      inferOrigin(slot, value, allPacks) {
        const hits = allPacks.filter((p) => p.slots[slot].includes(value));
        return hits.length === 1 ? hits[0].id : null;
      },
      // 現行 getPlainIncantationLines と同一の文型
      template(pack, s) {
        const v = s.map((x) => String(x).trim() || '　');
        return [
          `滲み出す${v[0]}の紋章　不遜なる${v[1]}の器`,
          `湧き上がり・否定し・痺れ・瞬き・${v[2]}を妨げる`,
          `爬行する${v[3]}の王女　絶えず${v[4]}する${v[5]}の人形`,
          `${v[6]}せよ　${v[7]}せよ`,
          `地に満ち　己の${v[8]}を知れ`,
          ``,
          `破道の九十『${v[9]}』`,
        ];
      },
      formatCopy(lines, pack, state) {
        const name = state.packId === 'yaminabe' ? '闇鍋' : pack.name;
        const tag = '#' + name.replace(/[・\s]/g, '').replace(/（.*）/, '');
        return lines.join('\n') + '\n\n' + ['#破道の九十', '#黒棺', '#黒棺詠唱ジェネレーター', tag].join(' ');
      },
    };
    return Object.assign(config, overrides || {});
  }

  const api = { kurohitsugiConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.KurohitsugiAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis);
