// v0.13.0: 複数混合パック（mixedPackIds）と混合プール絞り込み（mixedPoolFor）の検証。
// 使い方: node test/mixpool.js
const { createChantEngine } = require('../engine.js');

let fails = 0;
function check(name, ok, detail = '') {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  if (!ok) fails++;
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

const packs = ['a', 'b', 'c'].map((id) => ({
  id,
  name: id.toUpperCase(),
  meta: {},
  slots: [0, 1].map((s) => [0, 1, 2].map((i) => id + s + '-' + i)),
}));
const groups = { a: 'shop', b: 'shop', c: 'men' };

function makeEngine(extra) {
  return createChantEngine(Object.assign({
    packs,
    rng: seeded(42),
    mixedPackId: 'mix-shop',
    mixedPackIds: ['mix-men'],
    mixedStrategy: 'mixed-uniform',
    mixedPoolFor(baseId) {
      const g = groups[baseId] || 'shop';
      return packs.filter((p) => groups[p.id] === g).map((p) => p.id);
    },
    template(pack, values) { return values.map((v) => [v, v]); },
  }, extra || {}));
}

// 店の闇鍋: 由来は a/b だけ
{
  const e = makeEngine();
  e.setPack('a');
  e.setPack('mix-shop');
  const origins = new Set();
  for (let n = 0; n < 60; n++) { e.rollAll({ full: true }); e.getState().picks.forEach((p) => origins.add(p.pack)); }
  check('店の闇鍋は a/b だけから引く', [...origins].every((id) => id === 'a' || id === 'b'), [...origins].join(','));
  check('店の闇鍋で両店とも出現する', origins.has('a') && origins.has('b'));
}
// 麺の闇鍋: 由来は c だけ
{
  const e = makeEngine();
  e.setPack('c');
  e.setPack('mix-men');
  const origins = new Set();
  for (let n = 0; n < 60; n++) { e.rollAll({ full: true }); e.getState().picks.forEach((p) => origins.add(p.pack)); }
  check('麺の闇鍋は c だけから引く', [...origins].every((id) => id === 'c'), [...origins].join(','));
  check('麺の闇鍋でも状態は混合扱い', e.getState().packId === 'mix-men');
}
// 共有URLの往復（第2混合パックでも basePackId が保たれる）
{
  const e = makeEngine();
  e.setPack('c');
  e.setPack('mix-men');
  e.rollAll({ full: true });
  const code = e.encodeShare();
  const e2 = makeEngine();
  check('共有URLを復元できる', e2.decodeShare(code) === true);
  const st = e2.getState();
  check('復元後も mix-men ＋ 素パック c', st.packId === 'mix-men' && st.basePackId === 'c', JSON.stringify({ p: st.packId, b: st.basePackId }));
}
// mixedPoolFor 未指定なら従来どおり全パック混合
{
  const e = makeEngine({ mixedPoolFor: undefined });
  e.setPack('a');
  e.setPack('mix-shop');
  const origins = new Set();
  for (let n = 0; n < 60; n++) { e.rollAll({ full: true }); e.getState().picks.forEach((p) => origins.add(p.pack)); }
  check('プール未指定時は全パックから引く', origins.has('c'), [...origins].join(','));
}

console.log(fails ? '\n' + fails + ' FAILURES' : '\nALL PASS');
process.exit(fails ? 1 : 0);
