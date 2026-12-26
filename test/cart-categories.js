// Synthetic catalog: no network, no app data required.
// The optional argument is the pre-rail real catalog, which verifies all old outputs on existing data.
'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { createChantEngine: create } = require('../engine');
const { cartConfig } = require('../adapters/cart');

const titleSuffix = [ ' to fill my cart.', ' to fill my bowl.', ' to reach my destination.' ];
const row = (id, name, en) => [name,en,'複数便',
  'ticket'+id+'|stamp'+id,'a'+id+'/語Ａ|aa'+id+'/語Ａ２','b'+id+'/語Ｂ|bb'+id+'/語Ｂ２',
  'c'+id+'/語Ｃ|cc'+id+'/語Ｃ２','d'+id+'/語Ｄ|dd'+id+'/語Ｄ２','e'+id+'/語Ｅ|ee'+id+'/語Ｅ２',
  'f'+id+'/語Ｆ|ff'+id+'/語Ｆ２','g'+id+'/語Ｇ|gg'+id+'/語Ｇ２'];
const data = [row(0,'文具店','Shop'),row(1,'そば店','Bowl'),row(2,'架空鉄道','Rail'),row(3,'架空電気軌道','Tram')];
const options = {railPackIds:['2','3'],bowlPackIds:['1'],mixedPackIds:['men-mix','rail-mix'],
  mixedPoolFor: base=>['2','3'].includes(base)?['2','3']:[base||'0'],
  shortNames:{'架空電気軌道':'軌道'}};
const from = (rows=data,o=options) => create(cartConfig(rows,o));

function expectedEnd(row, index, cat) {
  const [en,ja] = row[9].split('|')[index].split('/');
  return ['Have endured '+en+titleSuffix[cat],'彼の者は常に独り　'+ja];
}
function mutation(token, update) {
  const obj=JSON.parse(Buffer.from(token.slice(3),'base64url'));
  update(obj); return 'v2.'+Buffer.from(JSON.stringify(obj)).toString('base64url');
}

test('three categories: every slot-6 choice and all other lines match default syntax',()=>{
  for(let pack=0;pack<data.length;pack++){
    const category=pack<2?pack:2, e=from();
    const old=from(data,{shortNames:options.shortNames,bowlPackIds:options.bowlPackIds});
    for(let i=0;i<2;i++){
      const indices=Array(8).fill(i), token='v1.'+pack+'.'+indices.join(',');
      assert.ok(e.decodeShare(token)); assert.ok(old.decodeShare(token));
      const lines=e.getLines(); assert.deepEqual(lines[5],expectedEnd(data[pack],i,category));
      if(category!==2) assert.deepEqual(lines,old.getLines());
      else lines.forEach((line,j)=>{if(j!==5)assert.deepEqual(line,old.getLines()[j])});
      // Non-rail needs no opt-in nor a new URL version.
      const restored=from(); assert.ok(restored.decodeShare(e.encodeSnapshot()));
      assert.deepEqual(restored.getLines(),lines);
    }
  }
});

test('previous shop and noodle snapshots retain all lines, edits, locks and v1 behavior after appending rails',()=>{
  const oldRows=data.slice(0,2), oldOptions={bowlPackIds:['1'],mixedPackIds:['men-mix'],mixedPoolFor:base=>[base||'0']};
  for(const [id,mix,cat] of [['0','yaminabe',0],['1','men-mix',1]]){
    const old=from(oldRows,oldOptions);old.setPack(id);old.setPack(mix);old.rollAll({full:true});
    const next=from(); assert.ok(next.decodeShare(old.encodeShare()));
    assert.deepEqual(next.getLines()[5],expectedEnd(oldRows[Number(id)],old.getState().picks[6].index,cat));
    old.setEdit(2,['A changed line','編集した行']);old.setLock(5,true);
    assert.ok(next.decodeShare(old.encodeSnapshot()));
    assert.deepEqual(next.getLines(),old.getLines());assert.equal(next.getCopyText(),old.getCopyText());
    assert.deepEqual(next.getState(),old.getState());
  }
});

test('rail mixed: stays in rail pool; saved lines endure candidate and metadata changes',()=>{
  let state=451;const rng=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32);
  const e=from(data,{...options,rng});e.setPack('2');e.setPack('rail-mix');
  const origins=new Set();
  for(let i=0;i<30;i++){
    e.rollAll({full:true});
    e.getState().picks.forEach(p=>{assert.ok(options.railPackIds.includes(p.pack));origins.add(p.pack)});
    assert.match(e.getLines()[5][0],/ to reach my destination\.$/);
  }
  assert.ok(origins.size===2);
  e.setEdit(0,['user title','手編集']);e.setLock(6,true);
  const original=e.getCopyText(), snapshot=e.encodeSnapshot();
  const revised=JSON.parse(JSON.stringify(data));
  revised[2][1]='New Rail';revised[2][2]='改称';
  revised[2][9]='new/改稿';revised[3][9]='new/改稿';
  const dest=from(revised);
  assert.ok(dest.decodeShare(snapshot));assert.equal(dest.getCopyText(),original);
  assert.equal(dest.getPack().meta.en,'Rail');assert.equal(dest.getPack().meta.title,'複数便');
  assert.deepEqual(dest.getState().locks,e.getState().locks);
  const before=dest.getState(),depth=dest.historyLength();
  assert.equal(dest.decodeShare(mutation(snapshot,d=>{d.slots[0][0]=['0','文具店']})),false);
  assert.deepEqual(dest.getState(),before);assert.equal(dest.historyLength(),depth);
});

if(process.argv[2])test('real catalog: selecting rail ids appended after all previous packs leaves previous lines byte-identical',()=>{
  const catalog=JSON.parse(vm.runInNewContext(fs.readFileSync(process.argv[2],'utf-8')+'\n;JSON.stringify({data, packCat})'));
  const oldData=catalog.data.filter(r=>catalog.packCat[r[0]]!=='rail');
  const firstRail=oldData.length; const nextData=oldData.concat(data.slice(2));
  const bowls=oldData.map((r,i)=>catalog.packCat[r[0]]==='men'?String(i):null).filter(x=>x!==null);
  const old=from(oldData,{bowlPackIds:bowls}), next=from(nextData,{bowlPackIds:bowls,railPackIds:[String(firstRail),String(firstRail+1)]});
  let n=0;
  oldData.forEach((row,id)=>{
    const slots=row.slice(3).map(pool=>pool.split('|').length);
    for(let s=0;s<8;s++)for(let i=0;i<slots[s];i++){
      const a=new Array(8).fill(0);a[s]=i;
      assert.ok(old.decodeShare('v1.'+id+'.'+a.join(',')));
      assert.ok(next.decodeShare(old.encodeSnapshot()));
      assert.equal(next.getCopyText(),old.getCopyText());n++;
    }
  });
  console.log('all pre-rail data: '+n+' selections');
});
