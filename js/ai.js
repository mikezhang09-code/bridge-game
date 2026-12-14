/* bridge-game · 机器人（简易但符合桥牌常识的叫牌与出牌策略） */
import {
  SUITS, STRAINS, SEATS, partnerOf, sideOf,
  highCardPoints, legalCards, trickLeader,
} from './constants.js';

/* ---------------- 叫牌 AI ---------------- */

// 计算某手牌在各花色的张数
function suitLengths(hand) {
  const len = { C: 0, D: 0, H: 0, S: 0 };
  hand.forEach(c => len[c.suit]++);
  return len;
}

// 判断牌型是否均型（4333 / 4432 / 5332）
function isBalanced(hand) {
  const len = suitLengths(hand);
  const sorted = SUITS.map(s => len[s]).sort((a, b) => b - a);
  return (
    (sorted[0] === 4 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 3) ||
    (sorted[0] === 4 && sorted[1] === 4 && sorted[2] === 3 && sorted[3] === 2) ||
    (sorted[0] === 5 && sorted[1] === 3 && sorted[2] === 3 && sorted[3] === 2)
  );
}

// 找最长的高级花色（5 张以上优先），否则最长花色
function bestStrain(hand) {
  const len = suitLengths(hand);
  const majors = ['H', 'S'].filter(s => len[s] >= 5);
  if (majors.length) return majors.sort((a, b) => len[b] - len[a])[0];
  const all = SUITS.slice().sort((a, b) => len[b] - len[a]);
  if (len[all[0]] >= 6) return all[0];
  if (isBalanced(hand)) return 'NT';
  return all[0];
}

// 返回 auction 中最后一个实质叫品（bid）
function lastBid(auction) {
  for (let i = auction.length - 1; i >= 0; i--) {
    if (auction[i].type === 'bid') return auction[i];
  }
  return null;
}

function bidValue(call) {
  if (!call || call.type !== 'bid') return -1;
  return (call.level - 1) * 5 + STRAINS.indexOf(call.strain);
}

/**
 * 机器人叫牌决策
 * @param {object} ctx
 * @param {Array}  ctx.hand      手牌
 * @param {Array}  ctx.auction   全部叫品 [{seat, call}]
 * @param {string} ctx.seat      当前座位
 * @param {number} ctx.board
 * @returns call 对象
 */
export function chooseCall({ hand, auction, seat }) {
  const hcp = highCardPoints(hand);
  const last = lastBid(auction);
  const partner = partnerOf(seat);
  const partnerOpened = auction.some(e => e.seat === partner && e.call.type === 'bid');
  const lastWasOpp = last && sideOf(last.seat) !== sideOf(seat);
  const currentValue = bidValue(last);

  // 上一叫品是对方的 × / ××：多数情况 Pass，牌力很强时再加倍
  const lastEntry = auction[auction.length - 1];
  if (lastEntry && lastEntry.call.type === 'x' && sideOf(lastEntry.seat) !== sideOf(seat) && hcp >= 17) {
    return { type: 'xx' };
  }

  // 对方开叫且我方牌力一般：PASS
  if (last && lastWasOpp && hcp < 13 && !partnerOpened) return { type: 'pass' };

  // 搭档已开叫、我方牌力弱：PASS（尊重搭档）
  if (partnerOpened && hcp < 7) return { type: 'pass' };

  // 决定目标阶数（基于大牌点，粗略但合理）
  let targetLevel;
  if (hcp >= 26) targetLevel = 6;
  else if (hcp >= 22) targetLevel = 5;
  else if (hcp >= 19) targetLevel = 4;
  else if (hcp >= 16) targetLevel = 3;
  else if (hcp >= 13) targetLevel = 2;
  else if (hcp >= 11) targetLevel = 1;
  else return { type: 'pass' };

  const strain = bestStrain(hand);

  // 若搭档开叫过，偏高花开叫的阶数略收敛，避免机器人把定约叫得过高
  if (partnerOpened && targetLevel >= 3 && hcp < 18) targetLevel -= 1;

  // 找一个不小于目标、且严格大于当前最高叫品的叫品
  const strainIdx = STRAINS.indexOf(strain);
  let level = targetLevel;
  let idx = strainIdx;
  let value = (level - 1) * 5 + idx;
  if (value <= currentValue) {
    // 需要往上叫：先在同一阶升花色，再升阶
    idx++;
    if (idx > 4) { idx = 0; level++; }
    value = (level - 1) * 5 + idx;
    while (value <= currentValue && level < 7) {
      idx++;
      if (idx > 4) { idx = 0; level++; }
      value = (level - 1) * 5 + idx;
    }
    if (value <= currentValue) return { type: 'pass' };
  }
  if (level > 7) return { type: 'pass' };

  // 无将均型且点力够，偏好 3NT 成局
  if (strain === 'NT' && hcp >= 25 && value < 2 * 5 + 4 && currentValue < 2 * 5 + 4) {
    return { type: 'bid', level: 3, strain: 'NT' };
  }

  return { type: 'bid', level, strain: STRAINS[idx] };
}

/* ---------------- 出牌 AI ---------------- */

/**
 * 机器人出牌决策
 * @param {object} ctx
 * @param {Array}  ctx.hand     手牌
 * @param {Array}  ctx.trick    当前墩 [{seat, card}]
 * @param {string} ctx.trump    将牌花色或 null
 * @param {string} ctx.seat
 */
export function chooseCard({ hand, trick, trump, seat }) {
  const ledSuit = trick.length ? trick[0].card.suit : null;
  const allowed = legalCards(hand, ledSuit);
  if (allowed.length === 1) return allowed[0];

  // 首攻：出最长花色的最大牌；无将时倾向长套
  if (!trick.length) {
    const len = suitLengths(allowed);
    const order = SUITS.slice().sort((a, b) => len[b] - len[a] || (rankMax(allowed, b) - rankMax(allowed, a)));
    const suit = order[0];
    const inSuit = allowed.filter(c => c.suit === suit).sort((a, b) => b.rank - a.rank);
    return inSuit[0];
  }

  const leader = trickLeader(trick, trump);
  const leaderSide = sideOf(leader.seat);
  const mySide = sideOf(seat);
  const needWin = leaderSide !== mySide; // 同伴已领先就没必要争

  const followsSuit = allowed.every(c => c.suit === ledSuit);

  if (followsSuit && needWin) {
    // 跟牌：用刚好能盖过当前最大牌的最小牌（省钱）
    const winners = allowed.filter(c => {
      const clone = trick.map(t => ({ seat: t.seat, card: t.card }));
      return cardBeatsSimple(c, leader.card, ledSuit, trump, clone);
    }).sort((a, b) => a.rank - b.rank);
    if (winners.length) return winners[0];
  }

  // 无法跟牌或不想争：有将牌且对方领先 → 将吃；否则垫最小的牌
  if (!followsSuit && trump && needWin) {
    const trumps = allowed.filter(c => c.suit === trump).sort((a, b) => a.rank - b.rank);
    if (trumps.length) return trumps[0];
  }

  return allowed.slice().sort((a, b) => a.rank - b.rank)[0];
}

function rankMax(hand, suit) {
  const cs = hand.filter(c => c.suit === suit);
  return cs.length ? Math.max(...cs.map(c => c.rank)) : 0;
}

// 复用 constants 的判定逻辑（内联，避免循环依赖问题）
function cardBeatsSimple(card, other, ledSuit, trump) {
  if (trump) {
    const cT = card.suit === trump, oT = other.suit === trump;
    if (cT && !oT) return true;
    if (!cT && oT) return false;
    if (cT && oT) return card.rank > other.rank;
  }
  if (card.suit !== ledSuit) return false;
  return card.rank > other.rank;
}
