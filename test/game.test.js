import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {available,bonus,purchase,spend,cents} from '../js/wallet.js';
import {drawCard,grantLimited,makeMatch,pick,settle,remix,solvable,synergy} from '../js/tourEngine.js';
const cards = JSON.parse(readFileSync(new URL('../data/cards.json',import.meta.url))).filter(c=>!c.hidden);
const day='2027-01-01';

test('Discounts cannot yield a net profit on conversion, including stacked deals',()=>{
  for (const [ud,price] of [[5,450],[10,900],[45,4000],[100,9500]]) {
    for(let pct=0;pct<=95;pct++){
      const w={coins:10000,ud:.29,quests:{}};
      const cost=Math.round(price*(100-pct)/100);
      assert(purchase(w,ud,cost));
      assert.equal(available(w),cost+29);
      assert.equal(bonus(w),ud*100-cost);
      assert(!spend(w,ud+.29,false));
      assert(spend(w,(cost+29)/100,false));
      assert.equal(available(w),0);
      assert.equal(w.coins+cost,10000);
      assert(spend(w,w.ud));
      assert.equal(w.ud,0);
    }
  }
});
test('Store debits bonus first and keeps old funds liquid',()=>{
  const w={coins:4000,ud:10,quests:{}};
  assert(purchase(w,45,4000));
  assert(!purchase(w,45,4000));
  assert(spend(w,2));
  assert.equal(bonus(w),300);
  assert.equal(available(w),5000);
  assert(spend(w,5));
  assert.equal(available(w),4800);
  assert(!spend(w,-1));
  assert.equal(cents(.29),29);
});
test('One year of daily hands is solvable, identical regardless of collection and has no repeats',()=>{
  for(let d=1;d<=365;d++){
    const date=new Date(Date.UTC(2027,0,d)).toISOString().slice(0,10);
    const m=makeMatch('daily',cards,[],date);
    assert.deepEqual(m,makeMatch('daily',cards,cards,date));
    assert(solvable(m.hand,m.rounds));
    assert.equal(new Set([...m.hand,m.reserve,...m.rounds.map(r=>r.card)].map(c=>c.id)).size,12);
  }
});
test('Combo precedence, single boost and no extra turn',()=>{
  const m=makeMatch('battle',cards,[],day);
  assert(pick(m,0,true));
  assert.equal(synergy(m,m.log[0].card),4);
  assert(!pick(m,0,true));
  for(let i=0;i<4;i++) assert(pick(m,0));
  assert(!pick(m,0));
});
test('Quiz has four unique options and pays once',()=>{
  const m=makeMatch('quiz',cards,[],day);
  assert.equal(settle(m,{}, {},day),null);
  for(const r of m.rounds) {
    assert.equal(new Set(r.choices).size,4);
    assert(pick(m,r.choices.indexOf(r.card.artist)));
  }
  assert.equal(m.points,5);
  const daily={tourUC:410};
  assert.equal(settle(m,daily,{},day),10);
  assert.equal(settle(m,daily,{},day),null);
  assert.equal(daily.tourUC,420);
});
test('Daily win cannot be claimed twice or after midnight',()=>{
  const m=()=>({mode:'daily',points:3,day,log:Array(5)});
  const daily={}, stats={};
  assert.equal(settle(m(),daily,stats,day),100);
  assert.equal(settle(m(),daily,stats,day),0);
  assert.equal(settle(m(),{},stats,'2027-01-02'),0);
  assert.equal(stats.played,1);
});
test('Time reward clamps the last minute',()=>{
  const daily={timeUC:1179};
  assert.equal(grantLimited(daily,'timeUC',67,1200),21);
  assert.equal(grantLimited(daily,'timeUC',67,1200),0);
});
test('Remix keeps one copy and cannot mint a duplicate',()=>{
  const from=cards.find(c=>c.baseRarity==='common').id, to=cards.find(c=>c.baseRarity==='rare').id;
  const state={coins:300,collection:Array(4).fill(from),quests:{dailyProgress:{}}};
  assert(remix(state,cards,from,to));
  assert.deepEqual(state.collection,[from,to]);
  assert(!remix(state,cards,from,to));
  assert.equal(state.coins,200);
});
test('Discovery draws stay in tier, including complete sets',()=>{
  const pool=cards.slice(0,2);
  const owned=new Map([[pool[0].id,1]]);
  assert.equal(drawCard(pool,owned,()=>0),pool[1]);
  owned.set(pool[1].id,1);
  assert.equal(drawCard(pool,owned,()=>0),pool[0]);
});
