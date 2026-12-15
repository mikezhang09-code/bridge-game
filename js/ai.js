/* bridge-game · 机器人（自然体系叫牌 + 记牌/明手感知出牌策略） */
import {
  SUITS, STRAINS, partnerOf, sideOf,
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
  if (cards.includes(14)) return true; // A
  if (cards.includes(13) && cards.length >= 2) return true; // Kx
  if (cards.includes(12) && cards.length >= 3) return true; // Qxx
  return false;
}

function bestOpeningSuit(hand) {
  const len = suitLengths(hand);
  // 5 张以上高花优先（长者优先，同长 ♠ > ♥）
  if (len.S >= 5 || len.H >= 5) {
    return len.S >= len.H ? 'S' : 'H';
  }
  // 无 5 张高花：较长低花（同长 3-3 开 ♣，4-4 开 ♦）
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
 * @param {object} ctx
 * @param {Array}  ctx.hand
 * @param {Array}  ctx.auction [{seat, call}]
 * @param {string} ctx.seat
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
  const oppBids = auction.filter(e => sideOf(e.seat) !== mySide && e.call.type === 'bid');
  const partnerLastBid = partnerBids.length ? partnerBids[partnerBids.length - 1].call : null;

  // 1. 对方刚加倍我方叫品：大牌点强且无更好的逃叫则再加倍
  if (lastNonPass && lastNonPass.call.type === 'x' && sideOf(lastNonPass.seat) !== mySide) {
    if (hcp >= 11 && partnerBids.length) return { type: 'xx' };
    if (hcp >= 18) return { type: 'xx' };
  }

  // 2. 尚未有人开叫：开叫逻辑
  if (!lastBid) {
    if (hcp >= 22) return { type: 'bid', level: 2, strain: 'C' };
    if (bal && hcp >= 20 && hcp <= 21) return { type: 'bid', level: 2, strain: 'NT' };
    if (bal && hcp >= 15 && hcp <= 17) return { type: 'bid', level: 1, strain: 'NT' };
    if (hcp >= 12 || (hcp >= 11 && totalPts >= 13)) {
      return { type: 'bid', level: 1, strain: bestOpeningSuit(hand) };
    }
    // 阻击弱二开叫（6 张套 6–10 HCP，非梅花）
    for (const s of ['S', 'H', 'D']) {
      if (len[s] === 6 && hcp >= 6 && hcp <= 10) {
        return { type: 'bid', level: 2, strain: s };
      }
    }
    return { type: 'pass' };
  }

  const lastWasOpp = sideOf(lastBid.seat) !== mySide;

  // 3. 搭档已叫牌、我方尚未叫过牌：应叫 / 加叫逻辑
  if (partnerLastBid && myBids.length === 0) {
    const pStrain = partnerLastBid.strain;
    const pLevel = partnerLastBid.level;

    // 搭档开叫 1NT (15-17)
    if (pStrain === 'NT' && pLevel === 1) {
      if (hcp >= 16) return cheapestBidFor('NT', 6, currentVal) || { type: 'pass' };
      if (hcp >= 10) {
        if (len.S >= 5) return cheapestBidFor('S', 2, currentVal) || { type: 'pass' };
        if (len.H >= 5) return cheapestBidFor('H', 2, currentVal) || { type: 'pass' };
        return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
      }
      if (hcp >= 8) return cheapestBidFor('NT', 2, currentVal) || { type: 'pass' };
      // 弱牌 5+ 长套逃叫
      for (const s of ['S', 'H', 'D']) {
        if (len[s] >= 5) return cheapestBidFor(s, 2, currentVal) || { type: 'pass' };
      }
      return { type: 'pass' };
    }

    if (hcp < 6) return { type: 'pass' };

    // 有 3+ 张支持搭档高花（或 4+ 张支持低花）
    const isMajor = pStrain === 'H' || pStrain === 'S';
    if (pStrain !== 'NT' && ((isMajor && len[pStrain] >= 3) || (!isMajor && len[pStrain] >= 4))) {
      const supportPts = hcp + dist;
      if (supportPts >= 13 && isMajor) return cheapestBidFor(pStrain, 4, currentVal) || { type: 'pass' };
      if (supportPts >= 10 && pLevel < 3) return cheapestBidFor(pStrain, 3, currentVal) || { type: 'pass' };
      if (pLevel < 2) return cheapestBidFor(pStrain, 2, currentVal) || { type: 'pass' };
    }

    // 10+ HCP 或 6+ HCP 叫新花色（二盖一 / 一盖一）
    const suitsByLen = ['S', 'H', 'D', 'C'].filter(s => s !== pStrain && len[s] >= 4)
      .sort((a, b) => len[b] - len[a]);
    for (const s of suitsByLen) {
      const candidate = cheapestBidFor(s, 1, currentVal);
      if (candidate && (candidate.level === 1 || hcp >= 10)) return candidate;
    }

    // 均型无配合：1NT / 2NT / 3NT
    if (hcp >= 13) return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
    if (hcp >= 10) return cheapestBidFor('NT', 2, currentVal) || { type: 'pass' };
    if (hcp >= 6 && pLevel === 1) return cheapestBidFor('NT', 1, currentVal) || { type: 'pass' };
    return { type: 'pass' };
  }

  // 4. 对方叫牌且搭档尚未叫过：争叫 / 技术性加倍 / 惩罚性加倍
  if (lastWasOpp && !partnerLastBid) {
    // 惩罚性加倍：对手叫太高且我方大牌多
    if (lastBid.call.level >= 4 && hcp >= 13 && lastNonPass.call.type === 'bid') {
      return { type: 'x' };
    }
    // 技术性加倍：12+ 点，对手花色短（<=2张），其他花色有支持
    const oppSuit = lastBid.call.strain;
    if (oppSuit !== 'NT' && lastBid.call.level <= 2 && hcp >= 12 && len[oppSuit] <= 2 && lastNonPass.call.type === 'bid') {
      const unbidMajors = ['S', 'H'].filter(s => s !== oppSuit && len[s] >= 3);
      if (unbidMajors.length >= 1) return { type: 'x' };
    }
    // 1NT 争叫 (15-18 且有对方花色止张)
    if (bal && hcp >= 15 && hcp <= 18 && (oppSuit === 'NT' || hasStopper(hand, oppSuit))) {
      const nt = cheapestBidFor('NT', 1, currentVal);
      if (nt && nt.level === 1) return nt;
    }
    // 花色争叫：5+ 张好套，10+ 点（1阶）或 12+ 点（2阶）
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

  // 5. 再叫逻辑（我方与搭档都已有叫品，且未到成局）
  if (partnerLastBid && myBids.length >= 1) {
    const combinedEst = hcp + 12; // 估算联手最低点力
    const pStrain = partnerLastBid.strain;
    // 如果最后是对方加叫/争叫太高，考虑惩罚性加倍
    if (lastWasOpp && lastBid.call.level >= 3 && hcp >= 14 && lastNonPass.call.type === 'bid') {
      return { type: 'x' };
    }
    // 如果最后是搭档叫牌，通常尊重搭档不乱加叫；只有大牌很强（17+）才推进成局
    if (!lastWasOpp) {
      if (hcp >= 17 && lastBid.call.level < 3) {
        if (pStrain === 'H' || pStrain === 'S') {
          if (len[pStrain] >= 3) return cheapestBidFor(pStrain, 4, currentVal) || { type: 'pass' };
        }
        if (bal) return cheapestBidFor('NT', 3, currentVal) || { type: 'pass' };
      }
      return { type: 'pass' };
    }
    // 对方争叫抢走定约：若有配合且点力够，竞争到 3 阶以内
    if (lastWasOpp && pStrain !== 'NT' && len[pStrain] >= 3 && combinedEst >= 21) {
      const cand = cheapestBidFor(pStrain, 2, currentVal);
      if (cand && cand.level <= 3) return cand;
    }
  }

  return { type: 'pass' };
}

/**
 * 为人类玩家提供叫牌建议（供 UI 可选提示使用）
 */
export function suggestBid({ hand, auction, seat }) {
  return chooseCall({ hand, auction, seat });
}

/* ---------------- 出牌 AI（明手感知 + 正确将吃 + 合理首攻） ---------------- */

/**
 * 机器人出牌决策
 * @param {object} ctx
 * @param {Array}  ctx.hand
 * @param {Array}  ctx.trick        当前墩 [{seat, card}]
 * @param {string} ctx.trump        将牌花色或 null
 * @param {string} ctx.seat
 * @param {string} [ctx.dummy]      明手座位
 * @param {Array}  [ctx.dummyHand]  明手剩余牌
 * @param {string} [ctx.declarer]   庄家座位
 * @param {Array}  [ctx.auction]    叫牌历史
 */
export function chooseCard({
  hand, trick, trump, seat,
  dummy = null, dummyHand = null, declarer = null, auction = [],
}) {
  const ledSuit = trick.length ? trick[0].card.suit : null;
  const allowed = legalCards(hand, ledSuit);
  if (allowed.length === 1) return allowed[0];

  const mySide = sideOf(seat);
  const partner = partnerOf(seat);

  // 1. 首攻 / 领出（trick.length === 0）
  if (!trick.length) {
    return chooseLead({ hand: allowed, trump, seat, partner, auction, dummy, dummyHand, declarer });
  }

  const leader = trickLeader(trick, trump);
  const needWin = sideOf(leader.seat) !== mySide;
  const followsSuit = allowed.every(c => c.suit === ledSuit);
  const pos = trick.length; // 1=第二家, 2=第三家, 3=第四家

  // 2. 能跟出领出花色
  if (followsSuit) {
    if (!needWin) {
      // 同伴已领先：跟最小牌（除非是第2家且确定同伴会被后面盖过，这里保守垫小牌）
      return lowestCard(allowed);
    }
    const winners = allowed
      .filter(c => cardBeats(c, leader.card, ledSuit, trump))
      .sort((a, b) => a.rank - b.rank);

    if (!winners.length) return lowestCard(allowed);

    // 第四家（最后出牌）：用刚好赢墩的最小牌
    if (pos === 3) return winners[0];

    // 第三家：同伴领出，若无把握小赢则第三家出大牌（若持连张则出连张中最小）
    if (pos === 2) {
      return topOfSequenceOrHighest(winners);
    }

    // 第二家：尽量第二家出小牌，除非能用非大牌轻松盖过或对方出了高牌（Q/K/A）
    if (pos === 1) {
      if (trick[0].card.rank >= 12) return winners[0]; // 盖过 Q/K/A
      const nonHonorWinners = winners.filter(c => c.rank <= 10);
      if (nonHonorWinners.length) return nonHonorWinners[0];
      return lowestCard(allowed);
    }

    return winners[0];
  }

  // 3. 缺门（无法跟出领出花色）
  if (trump && needWin) {
    // 只选择能严格击败当前赢家的将牌，避免无意义的"低将牌垫给已将吃的对手"
    const winningTrumps = allowed
      .filter(c => c.suit === trump && cardBeats(c, leader.card, ledSuit, trump))
      .sort((a, b) => a.rank - b.rank);
    if (winningTrumps.length) return winningTrumps[0];
  }

  // 垫牌：优先垫长套/弱套的最小牌，尽量保留大牌和将牌
  const nonTrumps = trump ? allowed.filter(c => c.suit !== trump) : allowed;
  const pool = nonTrumps.length ? nonTrumps : allowed;
  return lowestCard(pool);
}

function chooseLead({ hand, trump, partner, auction, dummy, dummyHand, declarer }) {
  const len = suitLengths(hand);

  // 如果是防守方，优先考虑领出搭档叫过的花色
  const isDefender = declarer && sideOf(partner) !== sideOf(declarer);
  if (isDefender && auction && auction.length) {
    const pBid = auction.find(e => e.seat === partner && e.call.type === 'bid' && e.call.strain !== 'NT');
    if (pBid && len[pBid.call.strain] > 0 && pBid.call.strain !== trump) {
      const cs = hand.filter(c => c.suit === pBid.call.strain).sort((a, b) => b.rank - a.rank);
      return cs[0];
    }
  }

  // 选非将牌最长套（无将时全部花色）
  const candidates = SUITS.filter(s => len[s] > 0 && s !== trump);
  const suits = candidates.length ? candidates : SUITS.filter(s => len[s] > 0);
  suits.sort((a, b) => len[b] - len[a] || rankMax(hand, b) - rankMax(hand, a));
  const bestSuit = suits[0];
  const cards = hand.filter(c => c.suit === bestSuit).sort((a, b) => b.rank - a.rank);

  // 若有 AK 连张或 KQJ/QJT 连张，出顶张
  if (cards.length >= 2 && cards[0].rank === 14 && cards[1].rank === 13) return cards[0];
  if (cards.length >= 3 && cards[0].rank - cards[1].rank === 1 && cards[1].rank - cards[2].rank === 1 && cards[0].rank >= 11) {
    return cards[0];
  }

  // 如果明手可见且明手该花色全是小牌，可尝试出大牌；否则有将/无将长套出第4大牌（不足4张出最小）
  if (dummy && dummyHand && dummyHand.length && rankMax(dummyHand, bestSuit) <= 10 && cards[0].rank >= 13) {
    return cards[0];
  }
  if (cards.length >= 4) return cards[3]; // 4th-best
  return cards[cards.length - 1];
}

function lowestCard(cards) {
  return cards.slice().sort((a, b) => a.rank - b.rank)[0];
}

function topOfSequenceOrHighest(cards) {
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  // 若有连续大牌（如 KQ、QJ），取连张里最小的那张省牌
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
