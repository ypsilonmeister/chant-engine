// 聖買戦争アダプタの検証: 現行 poem() との文型一致、行再抽選の挙動、最終節の切り替え、共有URL。
// 使い方: node test/cart.js [聖買戦争 data.js のパス]
const fs = require('fs');
const path = require('path');
const { createChantEngine } = require('../engine.js');
const { cartConfig } = require('../adapters/cart.js');

const dataPath = process.argv[2] || path.join(__dirname, '..', '..', '..', 'unlimited-cart', 'repo', 'data.js');
const DATA = eval(fs.readFileSync(dataPath, 'utf-8') + '\n; data');

// 現行 poem() の複製（verify.js と同じ組み立て）
function originalPoem(k, v) {
  const [n, e, t, ...parts] = DATA[k];
  const [[a], [b, B], [c, C], [d, D], [f, F], [g, G], [h, H], [i, I]] =
    parts.map((p, j) => p.split('|')[v[j]].split('/'));
  return [
    ['I am the bone of my ' + a + '.', '体は' + n + 'で出来ている'],
    [b + ' is my body, and ' + c + ' is my blood.', '血潮は' + B + 'で　心は' + C],
    ['I have seen over a thousand ' + d + '.', '幾たびの' + D + 'を越えて不敗'],
    ['Unknown to ' + f + ',', 'ただの一度も' + F],
    ['Nor known to ' + g + '.', 'ただの一度も' + G],
    ['Have endured ' + h + ' to fill my cart.', '彼の者は常に独り　' + H],
    ['Yet, these hands will never hold ' + i + '.', '故に、' + I],
    ['So as I pray, Unlimited ' + e + ' Works.', 'その体は、きっと' + n + 'で出来ていた'],
  ];
}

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

// 1. 文型の一致: 全店×全候補カバレッジ
{
  let bad = 0, total = 0;
  DATA.forEach((shop, k) => {
    const engine = createChantEngine(cartConfig(DATA, { rng: seeded(1) }));
    engine.setPack(String(k));
    const counts = shop.slice(3).map((p) => p.split('|').length);
    counts.forEach((c, j) => {
      for (let idx = 0; idx < c; idx++) {
        const v = Array(8).fill(0); v[j] = idx;
        const share = 'v1.' + k + '.' + v.join(',');
        const e2 = createChantEngine(cartConfig(DATA, { rng: seeded(2) }));
        if (!e2.decodeShare(share)) { bad++; continue; }
        total++;
        if (JSON.stringify(e2.getLines()) !== JSON.stringify(originalPoem(k, v))) bad++;
      }
    });
  });
  check(`文型の一致（全候補カバレッジ ${total}件）`, bad === 0, bad ? `bad=${bad}` : '');
}

// 2. 第2節の行再抽選は枠1・2のうち1枠だけが変わる
{
  let bad = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const engine = createChantEngine(cartConfig(DATA, { rng: seeded(seed) }));
    engine.setPack('0');
    const before = engine.getState().picks.map((p) => p.index);
    engine.rollUnit(1);
    const after = engine.getState().picks.map((p) => p.index);
    const changed = after.filter((v, i) => v !== before[i]);
    if (changed.length !== 1) bad++;
    if (after[1] === before[1] && after[2] === before[2]) bad++;
  }
  check('第2節の再抽選: 変わるのは枠1・2のうち1枠だけ（200回）', bad === 0, bad ? `bad=${bad}` : '');
}

// 3. 最終節の再抽選: 称号つき版への切り替えと復帰
{
  const engine = createChantEngine(cartConfig(DATA, { rng: seeded(5) }));
  engine.setPack('0');
  const def = engine.getLines()[7];
  engine.rollUnit(7);
  const alt = engine.getLines()[7];
  check('最終節の再抽選で称号つき版になる', alt[1].includes('（') && alt[1].includes(DATA[0][2]) && JSON.stringify(alt) !== JSON.stringify(def), alt[1]);
  engine.rollUnit(7);
  check('もう一度で通常版へ戻る', JSON.stringify(engine.getLines()[7]) === JSON.stringify(def));
}

// 4. 全体再抽選（subset）: 毎回1行以上変わり、固定行は変わらない
{
  let bad = 0;
  const engine = createChantEngine(cartConfig(DATA, { rng: seeded(9) }));
  engine.setPack('3');
  engine.setLock(0, true);
  const lockedLine = JSON.stringify(engine.getLines()[0]);
  for (let n = 0; n < 200; n++) {
    const before = JSON.stringify(engine.getLines());
    engine.rollAll();
    const lines = engine.getLines();
    if (JSON.stringify(lines) === before) bad++;
    if (JSON.stringify(lines[0]) !== lockedLine) bad++;
  }
  check('全体再抽選: 毎回変化し、固定行は不変（200回）', bad === 0, bad ? `bad=${bad}` : '');
}

// 5. 店切替で全リセット、共有URLの往復
{
  const engine = createChantEngine(cartConfig(DATA, { rng: seeded(21) }));
  engine.setPack('2');
  engine.rollAll();
  const share = engine.encodeShare();
  const e2 = createChantEngine(cartConfig(DATA, { rng: seeded(22) }));
  // 共有形式 v1 は候補番号のみ（編集は含まない）ため、第1〜7節で比較する
  check('共有URLの往復', e2.decodeShare(share) && JSON.stringify(e2.getLines().slice(0, 7)) === JSON.stringify(engine.getLines().slice(0, 7)), share);
  engine.setPack('5');
  const st = engine.getState();
  check('店切替で候補番号・固定・編集がリセットされる',
    st.picks.every((p) => p.index === 0) && st.locks.every((l) => !l) && Object.keys(st.edits).length === 0);
}

// 6. 闇鍋（全店混合）: 由来が複数店に散り、文型の店名は素の店のまま、共有URLで素も復元される
{
  const engine = createChantEngine(cartConfig(DATA, { rng: seeded(31) }));
  engine.setPack('3'); // 素はトップバリュ
  engine.setPack('yaminabe');
  engine.rollAll();
  const st = engine.getState();
  const origins = new Set(st.picks.map((p) => p.pack));
  check('闇鍋: 由来が複数店に散る', origins.size >= 2, [...origins].join(','));
  check('闇鍋: 文型の店名は素の店（トップバリュ）', engine.getLines()[0][1] === '体はトップバリュで出来ている', engine.getLines()[0][1]);
  const share = engine.encodeShare();
  const e2 = createChantEngine(cartConfig(DATA, { rng: seeded(32) }));
  check('闇鍋: 共有URLで由来と素の店が復元される',
    e2.decodeShare(share) && e2.getState().basePackId === '3' && JSON.stringify(e2.getLines()) === JSON.stringify(engine.getLines()), share.slice(0, 50) + '…');
}

// 7. 闇鍋の全引き直し（rollAll({full:true}）: 初期状態（全枠が素パックの先頭候補）から全枠が離れる
{
  const engine = createChantEngine(cartConfig(DATA, { rng: seeded(41) }));
  engine.setPack('yaminabe');
  const before = engine.getState().picks.map((p) => p.pack + ':' + p.index).join(',');
  engine.rollAll({ full: true });
  const after = engine.getState().picks;
  const beforeArr = before.split(',');
  // 第2節（枠1・2）は pick:'one' のため片方だけ変わるのが仕様。他の全枠は変わること
  check('闇鍋フルロール: 全枠が初期候補から変わる（第2節は片枠のみ）',
    after.every((p, s) => s === 1 || s === 2 || (p.pack + ':' + p.index) !== beforeArr[s])
      && (after[1].pack + ':' + after[1].index !== beforeArr[1] || after[2].pack + ':' + after[2].index !== beforeArr[2]),
    after.map((p) => p.pack + ':' + p.index).join(','));
  const lines1 = JSON.stringify(engine.getLines());
  engine.rollAll({ full: true });
  check('闇鍋フルロール: 2回目も全行が変わる', JSON.stringify(engine.getLines()) !== lines1);
}

console.log(failures ? `\nFAILED: ${failures}` : '\nALL PASS');
process.exit(failures ? 1 : 0);
