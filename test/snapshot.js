// No fixture downloads. Optional integration: node test/snapshot.js /path/to/daisuki-speech/data.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {createChantEngine: create} = require('../engine');
const {speechConfig} = require('../adapters/speech');
const {cartConfig} = require('../adapters/cart');
const {test} = require('node:test');

const old = [
  { id: '0', name: '市電', meta: { finish: '到着' }, slots: [['東口','南口'], ['青','緑','赤']] },
  { id: '1', name: '渡船', meta: { finish: '入港' }, slots: [['左岸','右岸'], ['空','川','風']] },
];
const copy = v => JSON.parse(JSON.stringify(v));
const config = (packs=old) => ({
  shareId: 'transit', packs, units: [{slots:[0]}, {slots:[1],repeat:{min:2,max:2}}, {slots:[]}],
  mixedPackId: 'mix', defaultOriginPack:'0', editLevel:'line', rng:()=>0.1,
  template:(p,v)=>[v[0], v[1], p.meta.finish],
});
const corrupt = (token, fn) => {
  const d=JSON.parse(Buffer.from(token.slice(3),'base64url').toString('utf8'));
  fn(d); return 'v2.'+Buffer.from(JSON.stringify(d)).toString('base64url');
};
function unchangedOnFail(engine, token){
  const orig=engine.getState(), depth=engine.historyLength();
  assert.equal(engine.decodeShare(token),false);
  assert.deepEqual(engine.getState(),orig);
  assert.equal(engine.historyLength(),depth);
}

test('v2: mixed origins, base, repeat, locks, free text, edits, unicode and Undo',()=>{
  const src=create(config()), dst=create(config());
  src.decodeShare('v1.mix~0.1:1,0:2+1');
  src.setLock(1,true); src.setEdit(2,['💫 新しい終着駅','改行\n% &/+#']); src.setOverride(0,'🛶');
  const before=dst.getState(), token=src.encodeSnapshot();
  assert.match(token,/^v2\.[a-zA-Z0-9_-]+$/);
  assert.ok(dst.decodeShare(token));
  assert.deepEqual(dst.getState(),src.getState());
  assert.deepEqual(dst.getLines(),src.getLines()); assert.equal(dst.getCopyText(),src.getCopyText());
  assert.ok(dst.undo()); assert.deepEqual(dst.getState(),before);
});

test('candidate removal / rewording / pack reorder: v1 drifts, v2 restores without inventing locks or edits',()=>{
  const src=create(config()), revised=copy(old).reverse();
  revised.forEach((p,i)=>p.id=String(i)); // IDs in actual speech/cart data are array positions.
  revised[1].slots[0]=['追加','南口']; revised[1].slots[1]=['改稿','赤','青'];
  revised[1].meta.finish='終着';
  src.decodeShare('v1.0.0,0+1'); src.setLock(0,true);
  const dst=create(config(revised)), positional=create(config(revised));
  assert.ok(positional.decodeShare(src.encodeShare()));
  assert.notDeepEqual(positional.getLines(),src.getLines());
  assert.ok(dst.decodeShare(src.encodeSnapshot())); assert.equal(dst.getPack().name,'市電');
  assert.deepEqual(dst.getLines(),src.getLines()); assert.equal(dst.getState().packId,'1');
  assert.deepEqual(dst.getState().edits,{}); assert.deepEqual(dst.getState().overrides,{});
  assert.deepEqual(dst.getState().locks,[true,false,false]);
  const again=create(config(revised)); assert.ok(again.decodeShare(dst.encodeSnapshot()));
  assert.deepEqual(again.getLines(),src.getLines());
  assert.ok(dst.rollUnit(1)); assert.equal(dst.slotValues()[0],'東口');
  assert.ok(dst.slotValues()[1].every(x=>revised[1].slots[1].includes(x))); assert.ok(dst.undo());
  dst.reset(); assert.equal(dst.getPack().meta.finish,'終着');
});

test('malformed and oversized tokens do not throw, enter history or corrupt state',()=>{
  const dst=create(config());dst.setEdit(2,'既存の編集'); const good=dst.encodeSnapshot();
  for(const x of [null,'','v1.%GG.0,0+1','v1.0.1oops,0+1','v1.0.1:0:1,0+1','v1.0.1,9999','v2._','v2.%%%%',good+'!','v2.'+'A'.repeat(131072),
     ...[d=>{d.pack=['0','知らない名前']},d=>{d.app='other'},d=>{d.locks.pop()},d=>{d.slots[1][2]={}},d=>{d.edits['3']='x'},d=>{d.overrides['0']={}},d=>{d.slots[0][1]=-1},d=>{d.meta={finish:[]}}].map(fn=>corrupt(good,fn))]) unchangedOnFail(dst,x);
  dst.setEdit(2,'春'.repeat(90000)); assert.throws(()=>dst.encodeSnapshot(),RangeError);
});

test('batch commits only changed state; nesting, rollback and history remain independent',()=>{
  const e=create(config()), start=e.getState();
  assert.equal(e.batch(()=>{e.setPack('1');e.batch(()=>e.setLock(0,true));return 7}),7);
  assert.equal(e.historyLength(),1);assert.ok(e.undo());assert.deepEqual(e.getState(),start);
  e.batch(()=>{ e.toggleLock(1);e.toggleLock(1); }); assert.equal(e.historyLength(),0);
  assert.throws(()=>e.batch(()=>{e.setPack('1');throw Error('stop')}));assert.deepEqual(e.getState(),start);
  assert.equal(e.historyLength(),0);
  e.batch(()=>{e.setLock(1,true);assert.throws(()=>e.batch(()=>{e.setPack('1');throw Error('stop')}));});
  assert.equal(e.isLocked(1),true);assert.equal(e.getState().packId,'0');assert.equal(e.historyLength(),1);
  assert.throws(()=>e.batch(async()=>{}),TypeError);
});

test('cart bilingual edits and special closing survive, malformed pairs rejected',()=>{
  const data=[['青空屋','Blue','開店','sky','A/あ','B/い','C/う','D/え','E/お','F/か','G/き']];
  const e=create(cartConfig(data)), dst=create(cartConfig(data));e.rollUnit(7); e.setEdit(0,['updated','更新']);
  const t=e.encodeSnapshot();assert.ok(dst.decodeShare(t));assert.deepEqual(dst.getState(),e.getState());
  assert.equal(dst.getCopyText(),e.getCopyText());unchangedOnFail(dst,corrupt(t,d=>{d.edits['3']={}}));
});

if(process.argv[2]) test('real speech data: all subjects, several rolls, measured token sizes',()=>{
  const data=vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8')+'\n;JSON.stringify(data)');
  const corpus=JSON.parse(data); let count=0, max=0;
  let seed=123456; const rng=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  const cfg=speechConfig(corpus,{rng}), src=create(cfg), dst=create(cfg);
  for(const p of cfg.packs){src.setPack(p.id);for(let i=0;i<8;i++){
    src.rollAll();const t=src.encodeSnapshot();assert.ok(dst.decodeShare(t));assert.deepEqual(dst.getLines(),src.getLines());assert.deepEqual(dst.getState(),src.getState());count++;max=Math.max(max,t.length);
  }}
  console.log('speech: '+count+' snapshots, max observed '+max+' characters');
});

if(process.argv[2]) test('retains speech result and fellows after source metadata edit',()=>{
  const data=JSON.parse(vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8')+'\n;JSON.stringify(data)'));
  const revised=copy(data); revised[0].result+='・改稿'; revised[0].fellows+='・新呼称';
  const src=create(speechConfig(data)), dst=create(speechConfig(revised));
  assert.notEqual(src.getCopyText(),dst.getCopyText()); assert.ok(dst.decodeShare(src.encodeSnapshot()));
  assert.deepEqual(dst.getLines(),src.getLines());assert.equal(dst.getCopyText(),src.getCopyText());
});
if(process.argv[3]) test('shop / noodle mixed templates preserve historical English name and title',()=>{
  const data=JSON.parse(vm.runInNewContext(fs.readFileSync(process.argv[3],'utf8')+'\n;JSON.stringify(data)'));
  const noodles=data.findIndex(row=>row[0].includes('ラーメン二郎'));assert.ok(noodles>0);
  const options={bowlPackIds:[String(noodles)],mixedPackIds:['bowl-mix'],mixedPoolFor:id=>[id],shortNames:{[data[noodles][0]]:'二郎'}};
  for(const [id,mix] of [['0','yaminabe'],[String(noodles),'bowl-mix']]){
    const revised=copy(data);revised[Number(id)][1]+=' NEW';revised[Number(id)][2]+='新版';
    const src=create(cartConfig(data,options)), dst=create(cartConfig(revised,options));
    src.setPack(id);src.setPack(mix);src.rollAll({full:true});src.setEdit(2,['test','本文']);src.setLock(4,true);
    assert.ok(dst.decodeShare(src.encodeSnapshot()));assert.deepEqual(dst.getLines(),src.getLines());
    assert.equal(dst.getPack().meta.title,src.getPack().meta.title);
    assert.equal(dst.getCopyText(),src.getCopyText());assert.deepEqual(dst.getState().locks,src.getState().locks);
    const outside=id==='0'?String(noodles):'0';
    unchangedOnFail(dst,corrupt(src.encodeSnapshot(),d=>{d.slots[0][0]=[outside,data[+outside][0]]}));
  }
});
if(process.argv[4]) test('black coffin: mixed origin and unlocked literal input persist',()=>{
  const {kurohitsugiConfig}=require('../adapters/kurohitsugi');
  const [themes,slots]=JSON.parse(vm.runInNewContext(fs.readFileSync(process.argv[4],'utf8')+'\n;JSON.stringify([THEME_PACKS,SLOT_META])'));
  const cfg=kurohitsugiConfig(themes,slots);const src=create(cfg), dst=create(cfg);
  src.setPack('yaminabe');src.rollAll();src.setOverride(0,'<星>と & 雲');src.setLock(1,true);
  assert.ok(dst.decodeShare(src.encodeSnapshot()));assert.deepEqual(dst.getState(),src.getState());
  assert.deepEqual(dst.slotValues(),src.slotValues());assert.equal(dst.getCopyText(),src.getCopyText());assert.ok(!dst.isLocked(0));
});
