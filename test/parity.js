// Phase 1 検証: 黒棺アダプタ＋エンジンが現行黒棺と同等の挙動を持つことを確認する。
// 使い方: node test/parity.js [黒棺 data.js のパス]
// 検証内容:
//  1. 文型の一致: 同じ語の並びを与えたとき、現行 getPlainIncantationLines と完全一致
//  2. 抽選の不変条件（固定シード）: 現在と同じ語を引かない／同一詠唱内で語が重複しない／語が正しいプール由来
//  3. 闇鍋＋マルコフ: 混沌度0では固定枠（アンカー）のテーマから全枠がそのテーマになる
//  4. Undo と共有URLの往復
const fs = require('fs');
const path = require('path');
const { createChantEngine } = require('../engine.js');
const { kurohitsugiConfig } = require('../adapters/kurohitsugi.js');

const dataPath = process.argv[2] || path.join(__dirname, '..', '..', '..', 'kurohitsugi', 'data.js');
const src = fs.readFileSync(dataPath, 'utf-8');
const { THEME_PACKS, SLOT_META } = eval(src + '; ({ THEME_PACKS, SLOT_META })');

// 現行の文型（kurohitsugi-generator index.html の getPlainIncantationLines の複製）
function originalLines(slots) {
  const s = slots.map((v) => v.trim() || '　');
  return [
    `滲み出す${s[0]}の紋章　不遜なる${s[1]}の器`,
    `湧き上がり・否定し・痺れ・瞬き・${s[2]}を妨げる`,
    `爬行する${s[3]}の王女　絶えず${s[4]}する${s[5]}の人形`,
    `${s[6]}せよ　${s[7]}せよ`,
    `地に満ち　己の${s[8]}を知れ`,
    ``,
    `破道の九十『${s[9]}』`,
  ];
}

// 決定的 RNG（mulberry32）
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!cond) failures++;
}

// 1. 文型の一致: 全テーマ×各枠の代表語で比較
{
  const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(1) }));
  let bad = 0, total = 0;
  for (const key of Object.keys(THEME_PACKS)) {
    if (key === 'yaminabe') continue;
    engine.setPack(key);
    for (let slot = 0; slot < 10; slot++) {
      for (let idx = 0; idx < 20; idx += 7) {
        // 対象枠だけ編集で固定し、他枠は初期値のまま文型出力を比較する
        const e2 = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(2) }));
        e2.setPack(key);
        e2.setEdit(slot, THEME_PACKS[key].words[slot][idx]);
        const words = e2.slotValues();
        const expected = originalLines(words);
        const actual = e2.getLines();
        total++;
        if (JSON.stringify(expected) !== JSON.stringify(actual)) bad++;
      }
    }
  }
  check(`文型の一致（${total}件）`, bad === 0, bad ? `bad=${bad}` : '');
}

// 2. 抽選の不変条件: 各テーマで 200 回 rollAll
{
  let badRepeat = 0, badDup = 0, badPool = 0, rolls = 0;
  for (const key of Object.keys(THEME_PACKS)) {
    if (key === 'yaminabe') continue;
    const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(42) }));
    engine.setPack(key);
    for (let n = 0; n < 200; n++) {
      const before = engine.slotValues();
      engine.rollAll();
      const after = engine.slotValues();
      rolls++;
      for (let s = 0; s < 10; s++) if (after[s] === before[s]) badRepeat++;
      if (new Set(after).size !== after.length) badDup++;
      for (let s = 0; s < 10; s++) if (!THEME_PACKS[key].words[s].includes(after[s])) badPool++;
    }
  }
  check(`抽選: 現在と同じ語を引かない（${rolls}回）`, badRepeat === 0, badRepeat ? `bad=${badRepeat}` : '');
  check('抽選: 同一詠唱内で語が重複しない', badDup === 0, badDup ? `bad=${badDup}` : '');
  check('抽選: 語が正しいプール由来', badPool === 0, badPool ? `bad=${badPool}` : '');
}

// 3. 闇鍋＋マルコフ: 混沌度0＋アンカー固定で全枠がアンカーのテーマに揃う
{
  const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(7), chaos: 0 }));
  engine.setPack('yaminabe');
  // 枠0で cooking にだけ現れる語をアンカーにする
  const anchorWord = THEME_PACKS['cooking'].words[0].find((w) =>
    Object.keys(THEME_PACKS).every((k) => k === 'cooking' || k === 'yaminabe' || !THEME_PACKS[k].words[0].includes(w)));
  engine.setEdit(0, anchorWord); // 枠0を cooking 由来の語で固定（アンカー）
  engine.rollAll();
  const st = engine.getState();
  const origins = st.picks.map((p) => p.pack);
  check('闇鍋アンカー: 混沌度0で未固定枠の由来がアンカー（cooking）に揃う', origins.slice(1).every((o) => o === 'cooking'), origins.join(','));
  const vals = engine.slotValues();
  check('闇鍋アンカー: 固定枠の語は変わらない', vals[0] === anchorWord);
}

// 4. Undo と共有URL
{
  const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(99) }));
  engine.setPack('work');
  const v0 = engine.slotValues().join('|');
  engine.rollAll();
  const v1 = engine.slotValues().join('|');
  check('rollAll で詠唱が変わる', v0 !== v1);
  check('Undo で戻る', engine.undo() && engine.slotValues().join('|') === v0);
  engine.rollAll();
  const share = engine.encodeShare();
  const e2 = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(3) }));
  check('共有URLの往復', e2.decodeShare(share) && e2.slotValues().join('|') === engine.slotValues().join('|'), share.slice(0, 60) + '…');
}

// 5. テーマ切替（reroll方式）: 固定枠の値は保たれ、未固定枠は新しいテーマから引かれる
{
  const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(11) }));
  engine.setPack('work');
  const lockedWord = engine.slotValues()[3];
  engine.setLock(3, true);
  engine.setPack('cooking');
  const vals = engine.slotValues();
  check('テーマ切替: 固定枠の語が保たれる', vals[3] === lockedWord, vals[3]);
  let badPool = 0;
  for (let s = 0; s < 10; s++) {
    if (s === 3) continue;
    if (!THEME_PACKS['cooking'].words[s].includes(vals[s])) badPool++;
  }
  check('テーマ切替: 未固定枠は新テーマのプールから引かれる', badPool === 0, badPool ? `bad=${badPool}` : '');
}

// 6. 手動編集（override）: プールに無い語も置け、固定にはならず、再抽選で消える
{
  const engine = createChantEngine(kurohitsugiConfig(THEME_PACKS, SLOT_META, { rng: seeded(13) }));
  engine.setPack('work');
  engine.setOverride(2, '手書きの語');
  check('override: 値が反映される', engine.slotValues()[2] === '手書きの語');
  check('override: 固定にはならない', engine.isLocked(2) === false);
  engine.rollUnit(2);
  check('override: 再抽選で消えてプールの語になる', THEME_PACKS['work'].words[2].includes(engine.slotValues()[2]));
  // setSlotValues: 共有URL復元（プール外の語は override として保持）
  const words = THEME_PACKS['cat'].words.map((w) => w[0]);
  words[5] = 'プール外の語';
  check('setSlotValues: 復元できる', engine.setSlotValues('cat', words) && engine.slotValues()[5] === 'プール外の語' && engine.slotValues()[0] === words[0]);
}

console.log(failures ? `\nFAILED: ${failures}` : '\nALL PASS');
process.exit(failures ? 1 : 0);
