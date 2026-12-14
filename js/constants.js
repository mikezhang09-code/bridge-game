/* bridge-game · 常量与基础工具（无 DOM，可被各模块复用） */

// 座位按顺时针：N → E → S → W → N
export const SEATS = ['N', 'E', 'S', 'W'];
export const HUMAN_SEAT = 'S';
export const SUITS = ['C', 'D', 'H', 'S'];          // 由低到高
export const STRAINS = ['C', 'D', 'H', 'S', 'NT'];   // 叫品花色由低到高
export const SUIT_SYMBOL = { C: '♣', D: '♦', H: '♥', S: '♠', NT: 'NT' };
export const SUIT_COLOR = { C: 'black', D: 'red', H: 'red', S: 'black', NT: '' };
export const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const SEAT_NAME = { N: '北', E: '东', S: '南', W: '西' };

// 标准 16 副牌局况：true = 有局
// 索引为 board-1
export const VULNERABILITY = [
  { N: false, E: false }, // 1  双方无局
  { N: true,  E: false }, // 2  N-S 有局
  { N: false, E: true  }, // 3  E-W 有局
  { N: true,  E: true  }, // 4  双方有局
  { N: true,  E: false }, // 5  N-S 有局
  { N: false, E: true  }, // 6  E-W 有局
  { N: true,  E: true  }, // 7  双方有局
  { N: false, E: false }, // 8  双方无局
  { N: false, E: true  }, // 9  E-W 有局
  { N: true,  E: true  }, // 10 双方有局
  { N: false, E: false }, // 11 双方无局
  { N: true,  E: false }, // 12 N-S 有局
  { N: true,  E: true  }, // 13 双方有局
  { N: false, E: false }, // 14 双方无局
  { N: true,  E: false }, // 15 N-S 有局
  { N: false, E: true  }, // 16 E-W 有局
];

export function vulForBoard(board) {
  return VULNERABILITY[(board - 1) % 16];
}

export function vulLabel(vul) {
  if (vul.N && vul.E) return '双方有局';
  if (vul.N) return '南北有局';
  if (vul.E) return '东西有局';
  return '双方无局';
}

export function dealerForBoard(board) {
  return SEATS[(board - 1) % 4];
}

export function partnerOf(seat) {
  return { N: 'S', S: 'N', E: 'W', W: 'E' }[seat];
}

export function sideOf(seat) {
  return seat === 'N' || seat === 'S' ? 'NS' : 'EW';
}

export function lhoOf(seat) { // 顺时针下家（左手）
  return SEATS[(SEATS.indexOf(seat) + 1) % 4];
}

export function rankLabel(rank) {
  return RANK_LABEL[rank] || String(rank);
}

export function cardLabel(card) {
  return SUIT_SYMBOL[card.suit] + rankLabel(card.rank);
}

export function cardId(card) {
  return card.suit + '-' + card.rank;
}

/* ---------- 叫品 ---------- */
// call: { type:'bid', level:1..7, strain:'C'|'D'|'H'|'S'|'NT' }
//       { type:'pass' } | { type:'x' } | { type:'xx' }

export function strainIndex(strain) { return STRAINS.indexOf(strain); }

// 实质叫品的序号，越大越大；特殊叫品另作处理
export function bidValue(call) {
  if (!call || call.type !== 'bid') return -1;
  return (call.level - 1) * 5 + strainIndex(call.strain);
}

export function callText(call) {
  if (!call) return '—';
  if (call.type === 'pass') return 'Pass';
  if (call.type === 'x') return '×';
  if (call.type === 'xx') return '××';
  return call.level + SUIT_SYMBOL[call.strain];
}

// 一副完整牌堆
export function makeDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

export function shuffleDeck(deck) {
  const a = deck.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 发牌：每人 13 张，按花色分组、牌面从大到小排序
export function dealHands(board) {
  const deck = shuffleDeck(makeDeck());
  const hands = { N: [], E: [], S: [], W: [] };
  deck.forEach((card, i) => hands[SEATS[i % 4]].push(card));
  for (const s of SEATS) {
    hands[s].sort((a, b) => {
      const si = SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
      return si !== 0 ? si : b.rank - a.rank;
    });
  }
  return hands;
}

export function highCardPoints(hand) {
  return hand.reduce((sum, c) => sum + (c.rank === 14 ? 4 : c.rank === 13 ? 3 : c.rank === 12 ? 2 : c.rank === 11 ? 1 : 0), 0);
}

// 判断一张牌能否压过另一张（同墩内）
export function cardBeats(card, other, ledSuit, trump) {
  if (trump) {
    const cT = card.suit === trump, oT = other.suit === trump;
    if (cT && !oT) return true;
    if (!cT && oT) return false;
    if (cT && oT) return card.rank > other.rank;
  }
  // 无将 或 都非将牌：必须同领出花色
  if (card.suit !== ledSuit) return false;
  return card.rank > other.rank;
}

// 返回一墩中当前领先的 { seat, card }
export function trickLeader(cards, trump) {
  if (!cards.length) return null;
  const ledSuit = cards[0].card.suit;
  let best = cards[0];
  for (let i = 1; i < cards.length; i++) {
    if (cardBeats(cards[i].card, best.card, ledSuit, trump)) best = cards[i];
  }
  return best;
}

// 跟牌合法性：有领出花色必须跟
export function legalCards(hand, ledSuit) {
  if (!ledSuit) return hand.slice();
  const follow = hand.filter(c => c.suit === ledSuit);
  return follow.length ? follow : hand.slice();
}
