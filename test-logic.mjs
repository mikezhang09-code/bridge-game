/* 逻辑自测：模拟一副牌完整流程（不依赖 DOM） */
import { BridgeEngine } from './js/engine.js';
import { scoreContract, calcIMP } from './js/scoring.js';
import { dealHands, highCardPoints, trickLeader, SEATS } from './js/constants.js';
import { chooseCall, chooseCard } from './js/ai.js';
import { computeStats } from './js/storage.js';

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('  ✗ FAIL:', msg); } }

// ---- 计分测试 ----
console.log('计分测试:');
let s = scoreContract({ level: 3, strain: 'NT', doubled: 0, vulDeclarer: false, tricks: 9 }); // 3NT 完成 = 100+300(成局)=400
ok(s.made && s.declarerScore === 400, `3NT 无局完成应得 400，实际 ${s.declarerScore}`);
s = scoreContract({ level: 4, strain: 'S', doubled: 0, vulDeclarer: true, tricks: 10 }); // 4S 有局 120+500=620
ok(s.made && s.declarerScore === 620, `4S 有局完成应得 620，实际 ${s.declarerScore}`);
s = scoreContract({ level: 1, strain: 'C', doubled: 0, vulDeclarer: false, tricks: 6 }); // 1C 宕1 无局 -50
ok(!s.made && s.defenderScore === 50, `1C 宕1 无局防守方应得 50，实际 ${s.defenderScore}`);
s = scoreContract({ level: 3, strain: 'NT', doubled: 1, vulDeclarer: false, tricks: 7 }); // 3NT X 宕2 无局 100+200=300
ok(!s.made && s.defenderScore === 300, `3NT X 宕2 无局应得 300，实际 ${s.defenderScore}`);
s = scoreContract({ level: 6, strain: 'H', doubled: 0, vulDeclarer: false, tricks: 12 }); // 6H 小满贯无局 180+500+300? base=180>=100 成局奖300 满贯500 => 180+500=680 (满贯替代成局)
ok(s.slam === '小满贯' && s.declarerScore === 680, `6H 小满贯无局应得 680，实际 ${s.declarerScore}`);
s = scoreContract({ level: 7, strain: 'NT', doubled: 0, vulDeclarer: true, tricks: 13 }); // 7NT 大满贯有局 220+1500=1720
ok(s.slam === '大满贯' && s.declarerScore === 1720, `7NT 大满贯有局应得 1720，实际 ${s.declarerScore}`);
s = scoreContract({ level: 2, strain: 'D', doubled: 2, vulDeclarer: false, tricks: 8 }); // 2D XX 完成 = 40*4=160 +50(未完成局?) base40<100 => +50 +100(XX奖)=310
ok(s.made && s.declarerScore === 310, `2D XX 完成应得 310，实际 ${s.declarerScore}`);

// ---- 发牌测试 ----
console.log('发牌测试:');
const hands = dealHands(1);
ok(SEATS.every(x => hands[x].length === 13), '每人应 13 张');
const all = SEATS.flatMap(x => hands[x]);
ok(new Set(all.map(c => c.suit + '-' + c.rank)).size === 52, '共 52 张不重复');
ok(highCardPoints(hands.N) + highCardPoints(hands.E) + highCardPoints(hands.S) + highCardPoints(hands.W) === 40, '总 HCP = 40');

// ---- 引擎流程测试：把人类座位也用 AI 代替，跑完整副 ----
console.log('引擎流程测试:');
const events = [];
const eng = new BridgeEngine({
  onChange: () => {},
  onEvent: e => events.push(e),
});
eng.setSpeed(0);
// 用 AI 代替人类决策：直接覆盖 isHuman，让所有座位都由 AI 走，再手动驱动
// 更简单：用引擎的公有方法，遇到人类 turn 时用 ai 决策并调用 makeCall/playCard
import { legalCards } from './js/constants.js';

eng.newDeal(1);
let guard = 0;
function stepHuman() {
  const st = eng.getState();
  if (st.phase === 'bidding' && eng.isHuman(st.turn)) {
    const call = chooseCall({ hand: st.hands[st.turn], auction: st.auction, seat: st.turn });
    eng.makeCall(eng.legalCall(call) ? call : { type: 'pass' });
    return true;
  }
  if (st.phase === 'playing' && eng.isHuman(st.turn)) {
    const trump = st.contract.strain === 'NT' ? null : st.contract.strain;
    const card = chooseCard({
      hand: st.hands[st.turn],
      trick: st.trick,
      trump,
      seat: st.turn,
      dummy: st.dummy,
      dummyHand: st.hands[st.dummy],
      declarer: st.contract.declarer,
      trickHistory: st.trickHistory,
      auction: st.auction,
    });
    eng.playCard(card);
    return true;
  }
  return false;
}
// 由于 AI 用 setTimeout，这里用异步等待驱动
await new Promise(resolve => {
  const tick = () => {
    const st = eng.getState();
    if (st.phase === 'finished') return resolve();
    if (stepHuman()) { setTimeout(tick, 0); }
    else { setTimeout(tick, 3); }
    if (++guard > 20000) { console.log('  ✗ 流程未结束，guard 超限'); resolve(); }
  };
  tick();
});
const finalState = eng.getState();
ok(finalState.phase === 'finished', `一副牌应能正常结束，实际 phase=${finalState.phase}`);
ok(finalState.trickHistory.length === 13, `应打满 13 墩，实际 ${finalState.trickHistory.length}`);
ok(finalState.result && typeof finalState.result.declarerScore === 'number', '应产生计分结果');
ok(finalState.tricksWon.NS + finalState.tricksWon.EW === 13, '双方墩数合计应为 13');
console.log(`  事件序列(前12): ${events.slice(0, 12).join(', ')}`);
console.log(`  结果: ${finalState.contract ? finalState.contract.level + finalState.contract.strain : '?'} by ${finalState.contract?.declarer}, 庄家得 ${finalState.result?.declarerTricks} 墩`);

// ---- 新增逻辑测试：IMP、3NT 成局统计、自然叫牌、不垫小将牌 ----
console.log('新增设计与 AI 测试:');
ok(calcIMP(0) === 0 && calcIMP(400) === 9 && calcIMP(-400) === -9, `IMP 换算应准确，实际 400=>${calcIMP(400)}`);

const st3nt = computeStats([
  { contract: { level: 3, strain: 'NT', side: 'NS' }, made: true, declarerScore: 400, defenderScore: 0, imp: 0 },
  { contract: { level: 4, strain: 'C', side: 'NS' }, made: true, declarerScore: 130, defenderScore: 0, imp: 0 },
  { contract: { level: 5, strain: 'D', side: 'NS' }, made: true, declarerScore: 400, defenderScore: 0, imp: 0 },
]);
ok(st3nt.games === 2, `3NT 与 5D 应计入成局，4C 不应计入，实际 games=${st3nt.games}`);

// 16 点均型无叫牌应开叫 1NT，而非旧版的 3 阶
const hand16bal = [
  { suit: 'S', rank: 14 }, { suit: 'S', rank: 10 }, { suit: 'S', rank: 4 }, { suit: 'S', rank: 2 },
  { suit: 'H', rank: 13 }, { suit: 'H', rank: 9 }, { suit: 'H', rank: 5 },
  { suit: 'D', rank: 12 }, { suit: 'D', rank: 11 }, { suit: 'D', rank: 3 },
  { suit: 'C', rank: 14 }, { suit: 'C', rank: 12 }, { suit: 'C', rank: 6 },
];
const openCall = chooseCall({ hand: hand16bal, auction: [], seat: 'N' });
ok(openCall.type === 'bid' && openCall.level === 1 && openCall.strain === 'NT',
  `16 点均型应开叫 1NT，实际 ${JSON.stringify(openCall)}`);

// 缺门时若对手已出更大的将牌，不应再垫更小的将牌（避免无效低将牌被盖）
const ruffHand = [
  { suit: 'S', rank: 2 }, { suit: 'S', rank: 14 }, // 将牌 S
  { suit: 'C', rank: 3 },
];
const pick = chooseCard({
  hand: ruffHand,
  trick: [{ seat: 'N', card: { suit: 'H', rank: 10 } }, { seat: 'E', card: { suit: 'S', rank: 13 } }],
  trump: 'S',
  seat: 'S',
});
ok(pick.suit === 'S' && pick.rank === 14, `对手已用 ♠K 将吃，应出 ♠A 盖吃而非垫 ♠2，实际 ${pick.suit}${pick.rank}`);

console.log(`\n总计: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
