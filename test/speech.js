// 演説アダプタ（v0.7.0: 列挙は1つの流れ／情景の畳みかけ／3段の問い／後半つき）＋エンジン機能の検証。
// 使い方: node test/speech.js
const { createChantEngine } = require('../engine.js');
const { speechConfig } = require('../adapters/speech.js');

const DATA = [
  {
    name: '締切', result: '徹夜', fellows: '同僚',
    kinds: ['差し込み案件', '前倒しの納期', '仕様変更', '進捗確認', '深夜の差し戻し', '会議での蒸し返し', '同時多発の締切'],
    places: ['会議室で', 'チャットで', 'メールの件名で', 'カレンダーの赤い枠で', '共有フォルダで', '電話口で', '廊下で', '夢の中で'],
    scenes: ['案件が朝には至急になっているのが好きだ', '赤い期限バッジが並ぶ光景が好きだ', '未読の受信箱を飛ばす瞬間など心がおどる', '最終版が改2になっていく様など感動すら覚える'],
    epithets: ['地獄のような', '逃げ場のない'],
    asks: ['更なる締切を望むか？', '情け容赦のない締切を望むか？', '嵐のような徹夜を望むか？'],
  },
  {
    name: '昼寝', result: '二度寝', fellows: '家族',
    kinds: ['うたた寝', '二度寝', '食後の昼寝'],
    places: ['ソファで', 'こたつで', '縁側で', '芝生の上で'],
    scenes: ['まぶたが重くなる感覚が好きだ', '夢の入り口など心がおどる'],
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

// 1. 初期の型: 宣言・応答・締め・後半が題材と帰結で組み立つ（節は11）
{
  const lines = e.getLines();
  check('節は11', lines.length === 11, String(lines.length));
  check('宣言は題材で3行', Array.isArray(lines[0]) && lines[0][0] === '諸君 私は締切が好きだ' && lines[0][2] === '諸君 私は締切が大好きだ');
  check('群衆の応答は題材の連呼（『』）', lines[4] === '『締切！ 締切！ 締切！』');
  check('締めは帰結', lines[5] === 'よろしい ならば徹夜だ');
  check('声: 群衆だけ crowd', e.getVoices()[4] === 'crowd' && e.getVoices()[0] === 'speaker' && e.unitVoice(5) === 'speaker');
  check('fill が meta を展開', e.fill('私は{subject}が好きで、結末は{result}') === '私は締切が好きで、結末は徹夜');
  check('後半: 大帰結の連呼', lines[7][0] === '大徹夜を！！' && lines[7][1] === '一心不乱の大徹夜を！！');
  check('後半: 号令の最終行', lines[10][lines[10].length - 1] === 'さぁ諸君 地獄の徹夜を作るぞ');
  check('列挙は1節に様態＋場所＋まとめ', Array.isArray(lines[1]) && lines[1][lines[1].length - 1] === 'この世で行われる ありとあらゆる締切が大好きだ' && lines[1].some((l) => l.includes('で　')));
}

// 2. 呼びかけ: 3段の問いが弱→強の順で並ぶ。asks のない題材は既定の問いを補う
{
  const lines = e.getLines();
  check('呼びかけは6行（宣言＋付き従う＋問いかけ＋3段）', Array.isArray(lines[3]) && lines[3].length === 6, lines[3] && String(lines[3].length));
  check('3段の問いが asks の順で並ぶ', lines[3][3] === DATA[0].asks[0] && lines[3][4] === DATA[0].asks[1] && lines[3][5] === DATA[0].asks[2]);
  e.setPack('1');
  const l2 = e.getLines();
  check('asks なしは既定の3段を補う', l2[3].length === 6 && l2[3][3] === '更なる昼寝を望むか？' && l2[3][5] === '嵐のような二度寝を望むか？');
  e.setPack('0');
}

// 3. 可変長列挙: 様態は8件、場所は10件（列挙節は複数枠 repeat）、情景は10〜13件。テスト池は小さいため上限クランプで全件になる、いずれも重複なし
{
  let ok = true, counts = new Set();
  for (let i = 0; i < 60; i++) {
    e.rollUnit(1);
    const v = e.slotValues()[0];
    counts.add(v.length);
    if (!Array.isArray(v) || v.length < 7 || v.length > 7 || new Set(v).size !== v.length) ok = false;
    if (!v.every((t) => DATA[0].kinds.includes(t))) ok = false;
  }
  check('様態の列挙 候補7件では7件（上限クランプ）・重複なし・候補内', ok, 'counts=' + [...counts].join(','));
  ok = true; counts = new Set();
  for (let i = 0; i < 60; i++) {
    e.rollUnit(1);
    const v = e.slotValues()[1];
    counts.add(v.length);
    if (!Array.isArray(v) || v.length < 8 || v.length > 8 || new Set(v).size !== v.length) ok = false;
  }
  check('場所の列挙 候補8件では8件（上限クランプ）・重複なし', ok, 'counts=' + [...counts].join(','));
  ok = true; counts = new Set();
  for (let i = 0; i < 60; i++) {
    e.rollUnit(2);
    const v = e.slotValues()[2];
    counts.add(v.length);
    if (!Array.isArray(v) || v.length < 4 || v.length > 4 || new Set(v).size !== v.length) ok = false;
    if (!v.every((t) => DATA[0].scenes.includes(t))) ok = false;
  }
  check('情景の畳みかけ 候補4件では4件（上限クランプ）・重複なし', ok, 'counts=' + [...counts].join(','));
}

// 4. 共有URLの往復で列挙が保たれる
{
  e.rollAll();
  const before = JSON.stringify(e.slotValues());
  const share = e.encodeShare();
  const e2 = createChantEngine(speechConfig(DATA, { rng: seeded(9) }));
  check('共有URLを復元できる', e2.decodeShare(share) === true);
  check('復元後に列挙が一致', JSON.stringify(e2.slotValues()) === before);
}

// 5. 題材切替で全節が新しい題材・帰結になる（reset 方式）
{
  e.setPack('1');
  const lines = e.getLines();
  check('切替後の宣言', lines[0][0] === '諸君 私は昼寝が好きだ');
  check('切替後の応答', lines[4] === '『昼寝！ 昼寝！ 昼寝！』');
  check('切替後の締め', lines[5] === 'よろしい ならば二度寝だ');
  check('切替後の呼びかけ', lines[3][1] === '諸君 私に付き従う家族諸君');
}

// 6. Undo で列挙も戻る
{
  e.setPack('0');
  e.rollUnit(1);
  const mid = JSON.stringify(e.slotValues()[1]);
  e.rollUnit(1);
  e.undo();
  check('Undo で列挙が戻る', JSON.stringify(e.slotValues()[1]) === mid);
}

// 7. 旧形式（times / scenes1 / scenes2）も正規化される
{
  const OLD = [{ name: '旧題材', result: '旧帰結', fellows: '旧仲間', times: ['甲', '乙', '丙', '丁'], places: ['場所で'], scenes1: ['情景甲が好きだ'], scenes2: ['情景乙など心がおどる'], epithets: ['地獄のような'] }];
  const eo = createChantEngine(speechConfig(OLD, { rng: seeded(5) }));
  const lines = eo.getLines();
  check('旧形式でも11節が立つ', lines.length === 11 && lines[5] === 'よろしい ならば旧帰結だ');
}

// 8. 情景の受けの言葉は1回の生成で重ならない（重い受けは1回まで、それ以外は2回まで。v0.9.0）
{
  const ENDINGS = ['とてもとても悲しいものだ', '屈辱の極みだ', '感動すら覚える', '絶頂すら覚える', '心がおどる', '胸がすく', 'もうたまらない', '最高だ', 'たまらない', '好きだ'];
  const keyOf = (s) => {
    const t = String(s).replace(/[！!。\s]+$/, '');
    for (const en of ENDINGS) if (t.endsWith(en)) return en;
    return t;
  };
  let viol = 0;
  for (let p = 0; p < DATA.length; p++) {
    const ee = createChantEngine(speechConfig(DATA));
    ee.setPack(String(p));
    for (let i = 0; i < 200; i++) {
      ee.rollUnit(2);
      const keys = {};
      ee.getLines()[2].forEach((s) => { const k = keyOf(s); keys[k] = (keys[k] || 0) + 1; });
      if (Object.entries(keys).some(([k, v]) => v > ((k === 'とてもとても悲しいものだ' || k === '屈辱の極みだ') ? 1 : 2))) viol++;
    }
  }
  check('受けの言葉の上限が守られる（全題材×200回）', viol === 0);
}

console.log(failures === 0 ? '\nALL PASS' : '\n' + failures + ' FAILURES');
process.exit(failures ? 1 : 0);
