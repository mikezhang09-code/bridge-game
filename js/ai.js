/* bridge-game · 机器人（自然体系叫牌 + PIMC 蒙特卡洛 & 残局双明手 Alpha-Beta 出牌引擎） */
import {
  SUITS, STRAINS, SEATS, partnerOf, sideOf, lhoOf,
  highCardPoints, legalCards, trickLeader, cardBeats,
} from './constants.js';

/* ---------------- 基础牌型工具 ---------------- */

function suitLengths(hand) {
  const len = { C: 0, D: 0, H: 0, S: 0 };
  hand.forEach(c => len[c.suit]++);
  return len;
}

function distributionPoints(hand) {
  const len = suitLengths(hand);
  let pts = 0;
  for (const s of SUITS) {
    if (len[s] === 0) pts += 3;
    else if (len[s] === 1) pts += 2;
    else if (len[s] === 2) pts += 1;
  }
  return pts;
}

function isBalanced(hand) {
  const len = suitLengths(hand);
  const sorted = SUITS.map(s => len[s]).sort((a, b) => b - a);
  return (
    (sorted[0] === 4 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 3) ||
    (sorted[0] === 4 && sorted[1] === 4 && sorted[2] === 3 && sorted[3] === 2) ||
    (sorted[0] === 5 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 2)
  );
}

function hasStopper(hand, suit) {
  const cards = hand.filter(c => c.suit === suit).map(c => c.rank);
  if (cards.includes(14)) return true;
  if (cards.includes(13) && cards.length >= 2) return true;
  if (cards.includes(12) && cards.length >= 3) return true;
  return false;
}

function bestOpeningSuit(hand) {
  const len = suitLengths(hand);
  if (len.S >= 5 || len.H >= 5) return len.S >= len.H ? 'S' : 'H';
  if (len.D > len.C) return 'D';
  if (len.C > len.D) return 'C';
  return len.D >= 4 ? 'D' : 'C';
}

function lastBidEntry(auction) {
  for (let i = auction.length - 1; i >= 0; i--) {
    if (auction[i].call.type === 'bid') return auction[i];
  }
  return null;
}

function lastNonPassEntry(auction) {
  for (let i = auction.length - 1; i >= 0; i--) {
    if (auction[i].call.type !== 'pass') return auction[i];
  }
  return null;
}

function bidVal(call) {
  if (!call || call.type !== 'bid') return -1;
  return (call.level - 1) * 5 + STRAINS.indexOf(call.strain);
}

function cheapestBidFor(strain, minLevel, currentVal) {
  const idx = STRAINS.indexOf(strain);
  for (let lv = Math.max(1, minLevel); lv <= 7; lv++) {
    const v = (lv - 1) * 5 + idx;
    if (v > currentVal) return { type: 'bid', level: lv, strain };
  }
  return null;
}

/* ---------------- 叫牌 AI（自然体系） ---------------- */

/**
 * 机器人叫牌决策
 */
export function chooseCall({ hand, auction, seat }) {
  const hcp = highCardPoints(hand);
  const dist = distributionPoints(hand);
  const totalPts = hcp + dist;
  const len = suitLengths(hand);
  const bal = isBalanced(hand);

  const partner = partnerOf(seat);
  const mySide = sideOf(seat);
  const lastBid = lastBidEntry(auction);
  const lastNonPass = lastNonPassEntry(auction);
  const currentVal = lastBid ? bidVal(lastBid.call) : -1;

  const myBids = auction.filter(e => e.seat === seat && e.call.type === 'bid');
  const partnerBids = auction.filter(e => e.seat === partner && e.call.type === 'bid');
  const partnerLastBid = partnerBids.length ? partnerBids[partnerBids.length - 1].call : null;

  // 1. 对方刚加倍我方叫品
  if (lastNonPass && lastNonPass.call.type === 'x' && sideOf(lastNonPass.seat) !== mySide) {
    if (hcp >= 11 && partnerBids.length) return { type: 'xx' };
    if (hcp >= 18) return { type: 'xx' };
  }

  // 2. 开叫逻辑
  if (!lastBid) {
    if (hcp >= 22) return { type: 'bid', level: 2, strain: 'C' };
    if (bal && hcp >= 20 && hcp <= 21) return { type: 'bid', level: 2, strain: 'NT' };
    if (bal && hcp >= 15 && hcp <= 17) return { type: 'bid', level: 1, strain: 'NT' };
    if (hcp >= 12 || (hcp >= 11 && totalPts >= 13)) {
      return { type: 'bid', level: 1, strain: bestOpeningSuit(hand) };
    }
    for (const s of ['S', 'H', 'D']) {
      if (len[s] === 6 && hcp >= 6 && hcp <= 10) {
        return { type: 'bid', level: 2, strain: s };
      }
    }
    return { type: 'pass' };
  }

  const lastWasOpp = sideOf(lastBid.seat) !== mySide;

  // 3. 搭档已叫牌、我方尚未叫过牌：应叫 / 加叫
  if (partnerLastBid && myBids.length === 0) {
    const pStrain = partnerLastBid.strain;
    const pLevel = partnerLastBid.level;

    if (pStrain === 'NT' && pLevel === 1) {
      if (hcp >= 16) return cheapestBidFor('NT', 6, currentVal) || { type: 'pass' };
      if (hcp >= 10) {
        if (len.S >= 5) return cheapestBidFor('S', 2, currentVal) || { type: 'pass' };
        if (len.H >= 5) return cheapestBidFor('H', 2, currentVal) || { type: 'pass' };
        return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
      }
      if (hcp >= 8) return cheapestBidFor('NT', 2, currentVal) || { type: 'pass' };
      for (const s of ['S', 'H', 'D']) {
        if (len[s] >= 5) return cheapestBidFor(s, 2, currentVal) || { type: 'pass' };
      }
      return { type: 'pass' };
    }

    if (hcp < 6) return { type: 'pass' };

    const isMajor = pStrain === 'H' || pStrain === 'S';
    if (pStrain !== 'NT' && ((isMajor && len[pStrain] >= 3) || (!isMajor && len[pStrain] >= 4))) {
      const supportPts = hcp + dist;
      if (supportPts >= 13 && isMajor) return cheapestBidFor(pStrain, 4, currentVal) || { type: 'pass' };
      if (supportPts >= 10 && pLevel < 3) return cheapestBidFor(pStrain, 3, currentVal) || { type: 'pass' };
      if (pLevel < 2) return cheapestBidFor(pStrain, 2, currentVal) || { type: 'pass' };
    }

    const suitsByLen = ['S', 'H', 'D', 'C'].filter(s => s !== pStrain && len[s] >= 4)
      .sort((a, b) => len[b] - len[a]);
    for (const s of suitsByLen) {
      const candidate = cheapestBidFor(s, 1, currentVal);
      if (candidate && (candidate.level === 1 || hcp >= 10)) return candidate;
    }

    if (hcp >= 13) return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
    if (hcp >= 10) return cheapestBidFor('NT', 2, currentVal) || { type: 'pass' };
    if (hcp >= 6 && pLevel === 1) return cheapestBidFor('NT', 1, currentVal) || { type: 'pass' };
    return { type: 'pass' };
  }

  // 4. 对方叫牌且搭档尚未叫过：争叫 / 技术性加倍 / 惩罚性加倍
  if (lastWasOpp && !partnerLastBid) {
    if (lastBid.call.level >= 4 && hcp >= 13 && lastNonPass.call.type === 'bid') {
      return { type: 'x' };
    }
    const oppSuit = lastBid.call.strain;
    if (oppSuit !== 'NT' && lastBid.call.level <= 2 && hcp >= 12 && len[oppSuit] <= 2 && lastNonPass.call.type === 'bid') {
      const unbidMajors = ['S', 'H'].filter(s => s !== oppSuit && len[s] >= 3);
      if (unbidMajors.length >= 1) return { type: 'x' };
    }
    if (bal && hcp >= 15 && hcp <= 18 && (oppSuit === 'NT' || hasStopper(hand, oppSuit))) {
      const nt = cheapestBidFor('NT', 1, currentVal);
      if (nt && nt.level === 1) return nt;
    }
    const bestS = ['S', 'H', 'D', 'C'].filter(s => s !== oppSuit && len[s] >= 5)
      .sort((a, b) => len[b] - len[a])[0];
    if (bestS) {
      const cand = cheapestBidFor(bestS, 1, currentVal);
      if (cand && ((cand.level === 1 && hcp >= 9) || (cand.level === 2 && hcp >= 12))) {
        return cand;
      }
    }
    return { type: 'pass' };
  }

  // 5. 再叫逻辑
  if (partnerLastBid && myBids.length >= 1) {
    const combinedEst = hcp + 12;
    const pStrain = partnerLastBid.strain;
    if (lastWasOpp && lastBid.call.level >= 3 && hcp >= 14 && lastNonPass.call.type === 'bid') {
      return { type: 'x' };
    }
    if (!lastWasOpp) {
      if (hcp >= 17 && lastBid.call.level < 3) {
        if ((pStrain === 'H' || pStrain === 'S') && len[pStrain] >= 3) {
          return cheapestBidFor(pStrain, 4, currentVal) || { type: 'pass' };
        }
        if (bal) return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
      }
      return { type: 'pass' };
    }
    if (lastWasOpp && pStrain !== 'NT' && len[pStrain] >= 3 && combinedEst >= 21) {
      const cand = cheapestBidFor(pStrain, 2, currentVal);
      if (cand && cand.level <= 3) return cand;
    }
  }

  return { type: 'pass' };
}

export function suggestBid({ hand, auction, seat }) {
  return chooseCall({ hand, auction, seat });
}

/* ---------------- 出牌 AI：PIMC + 残局 Alpha-Beta 双明手求解 ---------------- */

function lowestCard(cards) {
  return cards.slice().sort((a, b) => a.rank - b.rank)[0];
}

function highestCard(cards) {
  return cards.slice().sort((a, b) => b.rank - a.rank)[0];
}

function topOfSequenceOrHighest(cards) {
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  let pick = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1].rank - sorted[i].rank === 1) pick = sorted[i];
    else break;
  }
  return pick;
}

function rankMax(hand, suit) {
  const cs = hand.filter(c => c.suit === suit);
  return cs.length ? Math.max(...cs.map(c => c.rank)) : 0;
}

/** 从历史与当前墩推断已知牌、未知牌与各家确切缺门 */
function buildBeliefState({ hand, trick, seat, dummy, dummyHand, trickHistory }) {
  const playedSet = new Set();
  const playedHcp = { N: 0, E: 0, S: 0, W: 0 };
  const voids = {
    N: { C: false, D: false, H: false, S: false },
    E: { C: false, D: false, H: false, S: false },
    S: { C: false, D: false, H: false, S: false },
    W: { C: false, D: false, H: false, S: false },
  };

  const hcpOfCard = c => (c.rank === 14 ? 4 : c.rank === 13 ? 3 : c.rank === 12 ? 2 : c.rank === 11 ? 1 : 0);

  const scanTrick = t => {
    if (!t.length) return;
    const led = t[0].card.suit;
    for (let i = 0; i < t.length; i++) {
      const { seat: s, card } = t[i];
      playedSet.add(card.suit + '-' + card.rank);
      playedHcp[s] += hcpOfCard(card);
      if (i > 0 && card.suit !== led) voids[s][led] = true;
    }
  };

  (trickHistory || []).forEach(scanTrick);
  scanTrick(trick || []);

  const dummyVisible = !!(dummy && dummyHand && ((trickHistory && trickHistory.length > 0) || (trick && trick.length > 0)));
  const knownSeats = new Set([seat]);
  if (dummyVisible) knownSeats.add(dummy);

  const knownCards = new Set(playedSet);
  hand.forEach(c => knownCards.add(c.suit + '-' + c.rank));
  if (dummyVisible && dummy !== seat) {
    dummyHand.forEach(c => knownCards.add(c.suit + '-' + c.rank));
  }

  const unseenCards = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      const k = suit + '-' + rank;
      if (!knownCards.has(k)) unseenCards.push({ suit, rank });
    }
  }

  const unknownSeats = SEATS.filter(s => !knownSeats.has(s));
  const trickNo = (trickHistory ? trickHistory.length : 0);
  const neededCount = {};
  for (const s of unknownSeats) {
    const playedThisTrick = (trick || []).some(x => x.seat === s) ? 1 : 0;
    neededCount[s] = 13 - trickNo - playedThisTrick;
  }

  return { unseenCards, unknownSeats, neededCount, voids, playedHcp, dummyVisible };
}

/** 结合叫牌信息给采样世界打权重（Bayesian PIMC） */
function worldWeight(hands, unknownSeats, playedHcp, auction) {
  if (!auction || !auction.length) return 1;
  let w = 1;
  for (const s of unknownSeats) {
    const totalHcp = playedHcp[s] + highCardPoints(hands[s]);
    const firstBid = auction.find(e => e.seat === s && e.call.type === 'bid');
    const openedFirst = auction.findIndex(e => e.call.type === 'bid');
    const sIdx = auction.findIndex(e => e.seat === s);
    if (firstBid) {
      const c = firstBid.call;
      const remHcp = highCardPoints(hands[s]);
      if (c.level === 1 && c.strain === 'NT') {
        if (totalHcp >= 14 && totalHcp <= 18) w *= 2.5;
        else if (playedHcp[s] < 12) w *= Math.pow(1.25, remHcp);
        else w *= 0.25;
      } else if (c.level === 2 && c.strain === 'NT') {
        if (totalHcp >= 19 && totalHcp <= 22) w *= 2.5;
        else if (playedHcp[s] < 16) w *= Math.pow(1.25, remHcp);
        else w *= 0.25;
      } else if (c.level === 1) {
        if (totalHcp < 10 && playedHcp[s] < 8) w *= Math.pow(1.15, remHcp) * 0.4;
      }
    } else if (sIdx >= 0 && (openedFirst < 0 || sIdx < openedFirst)) {
      // 该家曾作为开叫机会 Pass 过，通常 < 12 点
      if (totalHcp >= 13) w *= 0.3;
    }
  }
  return w;
}

/** 生成一个满足已知牌与缺门约束的可能世界 */
function sampleWorld({ hand, seat, dummy, dummyHand, belief, auction }) {
  const { unseenCards, unknownSeats, neededCount, voids, playedHcp, dummyVisible } = belief;

  for (let attempt = 0; attempt < 12; attempt++) {
    const pool = unseenCards.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    // 受限最紧的花色优先分配（避免死胡同）
    pool.sort((a, b) => {
      const ca = unknownSeats.filter(s => !voids[s][a.suit]).length;
      const cb = unknownSeats.filter(s => !voids[s][b.suit]).length;
      return ca - cb;
    });

    const dealt = { N: [], E: [], S: [], W: [] };
    dealt[seat] = hand.map(c => ({ ...c }));
    if (dummyVisible && dummy !== seat) dealt[dummy] = dummyHand.map(c => ({ ...c }));

    let ok = true;
    for (const card of pool) {
      const elig = unknownSeats.filter(s => !voids[s][card.suit] && dealt[s].length < neededCount[s]);
      if (!elig.length) { ok = false; break; }
      const pick = elig[Math.floor(Math.random() * elig.length)];
      dealt[pick].push(card);
    }
    if (ok) {
      return {
        hands: dealt,
        weight: worldWeight(dealt, unknownSeats, playedHcp, auction),
      };
    }
  }

  // 兜底：忽略缺门约束随机分配，保证永不失败
  const pool = unseenCards.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const dealt = { N: [], E: [], S: [], W: [] };
  dealt[seat] = hand.map(c => ({ ...c }));
  if (dummyVisible && dummy !== seat) dealt[dummy] = dummyHand.map(c => ({ ...c }));
  let ptr = 0;
  for (const s of unknownSeats) {
    for (let k = 0; k < neededCount[s]; k++) dealt[s].push(pool[ptr++]);
  }
  return { hands: dealt, weight: 1 };
}

/** 等价牌归约：同花色在剩余全部未出牌中相邻的牌完全等价，只保留代表牌 */
function distinctMoves(allowed, allRemainingBySuit) {
  if (allowed.length <= 1) return allowed;
  const res = [];
  const bySuit = {};
  for (const c of allowed) (bySuit[c.suit] ||= []).push(c);

  for (const suit of Object.keys(bySuit)) {
    const cs = bySuit[suit].slice().sort((a, b) => b.rank - a.rank);
    const rem = allRemainingBySuit[suit]; // 已按降序排列
    let prevIdx = -2;
    for (const c of cs) {
      const idx = rem.indexOf(c.rank);
      if (idx !== prevIdx + 1) res.push(c);
      prevIdx = idx;
    }
  }
  return res;
}

function buildRemainingBySuit(hands, trick) {
  const map = { C: [], D: [], H: [], S: [] };
  for (const s of SEATS) {
    for (const c of hands[s]) map[c.suit].push(c.rank);
  }
  for (const t of trick) map[t.card.suit].push(t.card.rank);
  for (const s of SUITS) map[s].sort((a, b) => b - a);
  return map;
}

/* ---------------- 残局 Alpha-Beta 双明手求解器 (剩余 <= 5 墩) ---------------- */

function solveDDS(hands, trick, turn, trump, mySide, alpha, beta, ctx) {
  if (ctx.nodes++ > ctx.maxNodes) return 0;
  if (hands[turn].length === 0 && trick.length === 0) return 0;

  // 若当前墩已满 4 张（仅在递归入口处理完一墩时）
  const ledSuit = trick.length ? trick[0].card.suit : null;
  const allowed = legalCards(hands[turn], ledSuit);
  const remBySuit = buildRemainingBySuit(hands, trick);
  const moves = distinctMoves(allowed, remBySuit);

  // 简单走法排序：能赢/大牌优先，提升 Alpha-Beta 剪枝率
  if (moves.length > 1) {
    moves.sort((a, b) => {
      const ta = a.suit === trump ? 1 : 0;
      const tb = b.suit === trump ? 1 : 0;
      if (ta !== tb) return tb - ta;
      return b.rank - a.rank;
    });
  }

  const isMax = sideOf(turn) === mySide;
  let best = isMax ? -1 : 99;

  for (const card of moves) {
    const h = hands[turn];
    const idx = h.findIndex(c => c.suit === card.suit && c.rank === card.rank);
    h.splice(idx, 1);
    trick.push({ seat: turn, card });

    let val;
    if (trick.length === 4) {
      const win = trickLeader(trick, trump);
      const winPoint = sideOf(win.seat) === mySide ? 1 : 0;
      if (hands[win.seat].length === 0) {
        val = winPoint;
      } else {
        val = winPoint + solveDDS(hands, [], win.seat, trump, mySide, alpha - winPoint, beta - winPoint, ctx);
      }
    } else {
      val = solveDDS(hands, trick, lhoOf(turn), trump, mySide, alpha, beta, ctx);
    }

    trick.pop();
    h.splice(idx, 0, card);

    if (isMax) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
  }
  return best;
}

/* ---------------- 前中局快速策略推演（Rollout） ---------------- */

function fastPolicyCard(hand, trick, trump, seat, hands) {
  const ledSuit = trick.length ? trick[0].card.suit : null;
  const allowed = legalCards(hand, ledSuit);
  if (allowed.length === 1) return allowed[0];

  const mySide = sideOf(seat);

  // 领出：若将牌未清且己方将牌比对手多，优先清将；否则兑现赢张或长套
  if (!trick.length) {
    if (trump) {
      const myTrumps = allowed.filter(c => c.suit === trump);
      const oppTrumps = SEATS.filter(s => sideOf(s) !== mySide)
        .reduce((n, s) => n + hands[s].filter(c => c.suit === trump).length, 0);
      if (myTrumps.length > 0 && oppTrumps > 0 && myTrumps.length >= oppTrumps) {
        return highestCard(myTrumps);
      }
    }
    // 检查是否有绝对顶张赢牌（高于两家对手该花色最大牌）
    for (const c of allowed) {
      if (c.suit === trump) continue;
      const oppMax = Math.max(
        ...SEATS.filter(s => sideOf(s) !== mySide).map(s => rankMax(hands[s], c.suit))
      );
      if (c.rank > oppMax) return c;
    }
    const len = suitLengths(allowed);
    const suits = SUITS.filter(s => len[s] > 0 && s !== trump);
    const pool = suits.length ? suits : SUITS.filter(s => len[s] > 0);
    pool.sort((a, b) => len[b] - len[a] || rankMax(allowed, b) - rankMax(allowed, a));
    const cs = allowed.filter(c => c.suit === pool[0]).sort((a, b) => b.rank - a.rank);
    return cs.length >= 4 ? cs[3] : cs[cs.length - 1];
  }

  const leader = trickLeader(trick, trump);
  const needWin = sideOf(leader.seat) !== mySide;
  const follows = allowed[0].suit === ledSuit;
  const pos = trick.length;

  if (follows) {
    if (!needWin) return lowestCard(allowed);
    const winners = allowed.filter(c => cardBeats(c, leader.card, ledSuit, trump)).sort((a, b) => a.rank - b.rank);
    if (!winners.length) return lowestCard(allowed);
    if (pos === 3) return winners[0];
    if (pos === 2) return topOfSequenceOrHighest(winners);
    if (trick[0].card.rank >= 12) return winners[0];
    const nonHonor = winners.filter(c => c.rank <= 10);
    return nonHonor.length ? nonHonor[0] : lowestCard(allowed);
  }

  if (trump && needWin) {
    const winTrumps = allowed
      .filter(c => c.suit === trump && cardBeats(c, leader.card, ledSuit, trump))
      .sort((a, b) => a.rank - b.rank);
    if (winTrumps.length) return winTrumps[0];
  }

  const nonTrumps = trump ? allowed.filter(c => c.suit !== trump) : allowed;
  return lowestCard(nonTrumps.length ? nonTrumps : allowed);
}

function rolloutPlayout(hands, trick, turn, trump, mySide) {
  let myTricks = 0;
  let curTrick = trick.slice();
  let curTurn = turn;

  while (hands[curTurn].length > 0) {
    const card = fastPolicyCard(hands[curTurn], curTrick, trump, curTurn, hands);
    if (!card) break;
    const idx = hands[curTurn].findIndex(c => c.suit === card.suit && c.rank === card.rank);
    hands[curTurn].splice(idx, 1);
    curTrick.push({ seat: curTurn, card });

    if (curTrick.length === 4) {
      const win = trickLeader(curTrick, trump);
      if (sideOf(win.seat) === mySide) myTricks++;
      curTrick = [];
      curTurn = win.seat;
    } else {
      curTurn = lhoOf(curTurn);
    }
  }
  return myTricks;
}

/* ---------------- 首攻策略与主入口 ---------------- */

function openingLeadBonus(card, hand, trump, partner, auction) {
  let bonus = 0;
  const cs = hand.filter(c => c.suit === card.suit).sort((a, b) => b.rank - a.rank);

  // 搭档叫过的花色加分
  const pBid = (auction || []).find(e => e.seat === partner && e.call.type === 'bid' && e.call.strain !== 'NT');
  if (pBid && card.suit === pBid.call.strain) bonus += 0.35;

  // AK 连张或 KQJ/QJT 连张顶张
  if (cs.length >= 2 && cs[0].rank === 14 && cs[1].rank === 13 && card.rank === 14) bonus += 0.3;
  if (cs.length >= 3 && cs[0].rank - cs[1].rank === 1 && cs[1].rank - cs[2].rank === 1 && cs[0].rank >= 11 && card.rank === cs[0].rank) {
    bonus += 0.25;
  }
  // 4th-best 长套
  if (cs.length >= 4 && card.rank === cs[3].rank && card.suit !== trump) bonus += 0.18;
  // 有将定约单张边花首攻（盼将吃）
  if (trump && cs.length === 1 && card.suit !== trump && card.rank < 13) bonus += 0.15;
  // 避免在有将定约下无 K 垫领出孤 A（除非是 AK）或主动吊小将
  if (card.rank === 14 && (cs.length < 2 || cs[1].rank !== 13)) bonus -= 0.25;
  if (trump && card.suit === trump) bonus -= 0.15;

  return bonus;
}

/**
 * 机器人出牌决策：
 * - 剩余 <= 5 墩：PIMC + 精确 Alpha-Beta 双明手求解
 * - 剩余 > 5 墩：贝叶斯 PIMC 蒙特卡洛推演 + 首攻/序列启发式
 */
export function chooseCard({
  hand, trick, trump, seat,
  dummy = null, dummyHand = null, declarer = null, trickHistory = [], auction = [],
}) {
  const ledSuit = trick.length ? trick[0].card.suit : null;
  const allowed = legalCards(hand, ledSuit);
  if (allowed.length === 1) return allowed[0];

  const mySide = sideOf(seat);
  const partner = partnerOf(seat);
  const remainingTricks = hand.length;
  const belief = buildBeliefState({ hand, trick, seat, dummy, dummyHand, trickHistory });

  // 用全部剩余牌做等价牌归约（如果只有极少差异，只评估代表牌）
  const remBySuit = { C: [], D: [], H: [], S: [] };
  hand.forEach(c => remBySuit[c.suit].push(c.rank));
  if (belief.dummyVisible && dummy !== seat && dummyHand) {
    dummyHand.forEach(c => remBySuit[c.suit].push(c.rank));
  }
  belief.unseenCards.forEach(c => remBySuit[c.suit].push(c.rank));
  for (const s of SUITS) remBySuit[s].sort((a, b) => b - a);

  const candidates = distinctMoves(allowed, remBySuit);
  if (candidates.length === 1) return candidates[0];

  const isEndgame = remainingTricks <= 5;
  const numWorlds = isEndgame ? 12 : 18;
  const worlds = [];
  for (let i = 0; i < numWorlds; i++) {
    worlds.push(sampleWorld({ hand, seat, dummy, dummyHand, belief, auction }));
  }

  const isOpeningLead = (!trickHistory || trickHistory.length === 0) && trick.length === 0 && declarer && sideOf(seat) !== sideOf(declarer);

  let bestCard = candidates[0];
  let bestScore = -Infinity;

  for (const card of candidates) {
    let weightedTricks = 0;
    let totalWeight = 0;

    for (const w of worlds) {
      // 深拷贝 sampled hands 供本次模拟
      const simHands = {
        N: w.hands.N.map(c => ({ ...c })),
        E: w.hands.E.map(c => ({ ...c })),
        S: w.hands.S.map(c => ({ ...c })),
        W: w.hands.W.map(c => ({ ...c })),
      };
      const idx = simHands[seat].findIndex(c => c.suit === card.suit && c.rank === card.rank);
      simHands[seat].splice(idx, 1);
      const simTrick = trick.map(t => ({ seat: t.seat, card: { ...t.card } }));
      simTrick.push({ seat, card });

      let tricksWon;
      if (simTrick.length === 4) {
        const win = trickLeader(simTrick, trump);
        const winPt = sideOf(win.seat) === mySide ? 1 : 0;
        if (simHands[win.seat].length === 0) {
          tricksWon = winPt;
        } else if (isEndgame) {
          tricksWon = winPt + solveDDS(simHands, [], win.seat, trump, mySide, -1, 14, { nodes: 0, maxNodes: 2500 });
        } else {
          tricksWon = winPt + rolloutPlayout(simHands, [], win.seat, trump, mySide);
        }
      } else if (isEndgame) {
        tricksWon = solveDDS(simHands, simTrick, lhoOf(seat), trump, mySide, -1, 14, { nodes: 0, maxNodes: 2500 });
      } else {
        tricksWon = rolloutPlayout(simHands, simTrick, lhoOf(seat), trump, mySide);
      }

      weightedTricks += tricksWon * w.weight;
      totalWeight += w.weight;
    }

    let avg = totalWeight > 0 ? weightedTricks / totalWeight : 0;
    if (isOpeningLead) {
      avg += openingLeadBonus(card, hand, trump, partner, auction);
    }

    if (avg > bestScore) {
      bestScore = avg;
      bestCard = card;
    }
  }

  return bestCard;
}
