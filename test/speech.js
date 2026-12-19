// 演説アダプタ＋エンジン v0.5.0 新機能（repeat列挙 / meta変数 / 声）の検証。
// 使い方: node test/speech.js
const { createChantEngine } = require('../engine.js');
const { speechConfig } = require('../adapters/speech.js');

const DATA = [
  {
    name: '締切', result: '徹夜', fellows: '同僚',
    times: ['月曜の朝', '金曜の夜', '月末', '年度末', '入稿前夜'],
    places: ['会議室で', 'チャットで', 'メールの件名で', 'カレンダーの赤い枠で', '共有フォルダで', '電話口で'],
    scenes1: ['案件が朝には至急になっているのが好きだ', '赤い期限バッジが並ぶ光景が好きだ'],
    scenes2: ['未読の受信箱を飛ばす瞬間など心がおどる', '最終版が改2になっていく様など感動すら覚える'],
    epithets: ['地獄のような', '逃げ場のない'],
  },
  {
    name: '昼寝', result: '二度寝', fellows: '家族',
    times: ['休日の午後', '雨の日', '食後'],
    places: ['ソファで', 'こたつで', '縁側で', '芝生の上で'],
    scenes1: ['まぶたが重くなる感覚が好きだ'],
    scenes2: ['夢の入り口など心がおどる'],
    epithets: ['抗えない'],
  },
];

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

const e = createChantEngine(speechConfig(DATA, { rng: seeded(7) }));

// 1. 初期の型: 宣言・応答・締めが題材と帰結で組み立つ
{
  const lines = e.getLines();
  check('宣言は題材で3行', Array.isArray(lines[0]) && lines[0][0] === '諸君 私は締切が好きだ' && lines[0][2] === '諸君 私は締切が大好きだ');
  check('群衆の応答は題材の連呼', lines[6] === '（締切！ 締切！ 締切！）');
  check('締めは帰結', lines[7] === 'よろしい ならば徹夜だ');
  check('声: 群衆だけ crowd', e.getVoices()[6] === 'crowd' && e.getVoices()[0] === 'speaker' && e.unitVoice(7) === 'speaker');
  check('fill が meta を展開', e.fill('私は{subject}が好きで、結末は{result}') === '私は締切が好きで、結末は徹夜');
}

// 2. 可変長列挙: 時の列挙は2〜3件・重複なし、場所は2〜5件・重複なし
{
  let ok = true, counts = new Set();
  for (let i = 0; i < 60; i++) {
    e.rollUnit(1);
    const v = e.slotValues()[0];
    counts.add(v.length);
    if (!Array.isArray(v) || v.length < 2 || v.length > 3 || new Set(v).size !== v.length) ok = false;
    if (!v.every((t) => DATA[0].times.includes(t))) ok = false;
  }
  check('時の列挙 2〜3件・重複なし・候補内', ok, 'counts=' + [...counts].join(','));
  ok = true; counts = new Set();
  for (let i = 0; i < 60; i++) {
    e.rollUnit(2);
    const v = e.slotValues()[1];
    counts.add(v.length);
    if (!Array.isArray(v) || v.length < 2 || v.length > 5 || new Set(v).size !== v.length) ok = false;
  }
  check('場所の列挙 2〜5件・重複なし', ok, 'counts=' + [...counts].join(','));
}

// 3. 共有URLの往復で列挙が保たれる
{
  e.rollAll();
  const before = JSON.stringify(e.slotValues());
  const share = e.encodeShare();
  const e2 = createChantEngine(speechConfig(DATA, { rng: seeded(9) }));
  check('共有URLを復元できる', e2.decodeShare(share) === true);
  check('復元後に列挙が一致', JSON.stringify(e2.slotValues()) === before);
}

// 4. 題材切替で全節が新しい題材・帰結になる（reset 方式）
{
  e.setPack('1');
  const lines = e.getLines();
  check('切替後の宣言', lines[0][0] === '諸君 私は昼寝が好きだ');
  check('切替後の応答', lines[6] === '（昼寝！ 昼寝！ 昼寝！）');
  check('切替後の締め', lines[7] === 'よろしい ならば二度寝だ');
  check('切替後の呼びかけ', lines[5][1] === '諸君 私に付き従う家族諸君');
}

// 5. Undo で列挙も戻る
{
  e.setPack('0');
  e.rollUnit(2);
  const mid = JSON.stringify(e.slotValues()[1]);
  e.rollUnit(2);
  e.undo();
  check('Undo で列挙が戻る', JSON.stringify(e.slotValues()[1]) === mid);
}

console.log(failures === 0 ? '\nALL PASS' : '\n' + failures + ' FAILURES');
process.exit(failures ? 1 : 0);
