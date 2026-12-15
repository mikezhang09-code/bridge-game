/* bridge-game · 游戏状态机（无 DOM，驱动叫牌/打牌/计分全流程） */
import {
  SEATS, HUMAN_SEAT, STRAINS, dealerForBoard, vulForBoard, dealHands,
  partnerOf, sideOf, lhoOf, bidValue, legalCards, trickLeader,
} from './constants.js';
import { chooseCall, chooseCard } from './ai.js';
import { scoreContract } from './scoring.js';

export class BridgeEngine {
  constructor({ onChange, onEvent } = {}) {
    this.onChange = onChange || (() => {});
    this.onEvent = onEvent || (() => {});
    this.humanSeat = HUMAN_SEAT;
    this.speed = 680;               // AI 出牌/叫牌间隔（毫秒）
    this.timer = null;
    this.state = this._emptyState();
  }

  setSpeed(ms) { this.speed = ms; }

  _emptyState() {
    return {
      phase: 'idle', board: 1, dealer: 'N', vul: vulForBoard(1),
      hands: { N: [], E: [], S: [], W: [] },
      initialHands: null,   // 发牌快照，供回看使用（打牌会消耗 hands）
      auction: [], turn: 'N', consecutivePasses: 0,
      contract: null, dummy: null,
      trick: [], trickHistory: [], tricksWon: { NS: 0, EW: 0 },
      result: null, currentTrickNo: 0,
    };
  }

  getState() { return this.state; }

  _emit() { this.onChange(this.state); }

  _clearTimer() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  }

  /** 开始新的一副牌 */
  newDeal(board) {
    this._clearTimer();
    const b = board || (this.state.board + 1);
    const s = this._emptyState();
    s.phase = 'bidding';
    s.board = b;
    s.dealer = dealerForBoard(b);
    s.vul = vulForBoard(b);
    s.hands = dealHands(b);
    // 深拷贝一份发牌快照：打牌会 splice 消耗 hands，回看需要原始牌面
    s.initialHands = {};
    SEATS.forEach(seat => { s.initialHands[seat] = s.hands[seat].map(c => ({ ...c })); });
    s.turn = s.dealer;
    this.state = s;
    this.onEvent('deal');
    this._emit();
    this._autoStep();
  }

  /** 是否由人类控制该座位 */
  isHuman(seat) {
    const st = this.state;
    if (st.phase === 'bidding') return seat === this.humanSeat;
    if (st.phase === 'playing') {
      // 人类永久控制南家；若南家一方做庄/明手，则同时控制北家
      if (seat === this.humanSeat) return true;
      if (st.contract && sideOf(st.contract.declarer) === sideOf(this.humanSeat) && seat === partnerOf(this.humanSeat)) return true;
      return false;
    }
    return false;
  }

  /* ---------------- 叫牌 ---------------- */

  /** 判断叫品是否合法 */
  legalCall(call) {
    const auction = this.state.auction;
    if (call.type === 'pass') return true;
    if (call.type === 'bid') {
      const last = this._lastBid();
      return !last || bidValue(call) > bidValue(last);
    }
    if (call.type === 'x' || call.type === 'xx') {
      // 找到最后一个非 pass 记录
      let idx = -1;
      for (let i = auction.length - 1; i >= 0; i--) {
        if (auction[i].call.type !== 'pass') { idx = i; break; }
      }
      if (idx < 0) return false; // 没有任何叫品，不能加倍
      const prev = auction[idx].call;
      const prevSide = sideOf(auction[idx].seat);
      const me = sideOf(this.state.turn);
      if (prevSide === me) return false; // 不能加倍自己人的叫品
      if (call.type === 'x') return prev.type === 'bid';
      if (call.type === 'xx') return prev.type === 'x';
    }
    return false;
  }

  _lastBid() {
    const auction = this.state.auction;
    for (let i = auction.length - 1; i >= 0; i--) {
      if (auction[i].call.type === 'bid') return auction[i].call;
    }
    return null;
  }

  makeCall(call) {
    const st = this.state;
    if (st.phase !== 'bidding') return false;
    if (st.turn !== this.humanSeat && this.isHuman(st.turn)) return false;
    if (!this.legalCall(call)) return false;

    st.auction.push({ seat: st.turn, call });
    this.onEvent(call.type === 'pass' ? 'pass' : call.type === 'bid' ? 'bid' : 'double');

    if (call.type === 'pass') st.consecutivePasses++;
    else st.consecutivePasses = 0;

    st.turn = lhoOf(st.turn);
    this._emit();

    if (st.consecutivePasses >= 3) this._finishAuction();
    else this._autoStep();
    return true;
  }

  _finishAuction() {
    const st = this.state;
    const lastBidEntry = (() => {
      for (let i = st.auction.length - 1; i >= 0; i--) {
        if (st.auction[i].call.type === 'bid') return st.auction[i];
      }
      return null;
    })();

    if (!lastBidEntry) {
      // 全部不叫：本副作废，自动换下一副
      this.onEvent('passout');
      this._emit();
      this.timer = setTimeout(() => this.newDeal(st.board + 1), this.speed + 400);
      return;
    }

    // 加倍状态：最后一个实质叫品之后的 × / ××
    let doubled = 0;
    for (let i = st.auction.length - 1; i >= 0; i--) {
      const t = st.auction[i].call.type;
      if (t === 'pass') continue;
      if (t === 'x') { doubled = 1; break; }
      if (t === 'xx') { doubled = 2; break; }
      if (t === 'bid') break;
    }

    // 庄家：定约方中最先叫出该花色/无将的人
    const strain = lastBidEntry.call.strain;
    const declaringSide = sideOf(lastBidEntry.seat);
    const declarerEntry = st.auction.find(e =>
      e.call.type === 'bid' && e.call.strain === strain && sideOf(e.seat) === declaringSide
    ) || lastBidEntry;

    st.contract = {
      level: lastBidEntry.call.level,
      strain,
      doubled,
      declarer: declarerEntry.seat,
      side: declaringSide,
    };
    st.dummy = partnerOf(declarerEntry.seat);
    st.phase = 'playing';
    st.turn = lhoOf(declarerEntry.seat); // 庄家左手首攻
    st.trick = [];
    st.trickHistory = [];
    st.tricksWon = { NS: 0, EW: 0 };
    st.currentTrickNo = 1;
    this.onEvent('contract');
    this._emit();
    this._autoStep();
  }

  /* ---------------- 打牌 ---------------- */

  legalPlay(seat, hand) {
    const st = this.state;
    const ledSuit = st.trick.length ? st.trick[0].card.suit : null;
    return legalCards(hand, ledSuit);
  }

  playCard(card) {
    const st = this.state;
    if (st.phase !== 'playing') return false;
    const seat = st.turn;
    if (!this.isHuman(seat)) return false;
    const hand = st.hands[seat];
    const idx = hand.findIndex(c => c.suit === card.suit && c.rank === card.rank);
    if (idx < 0) return false;
    const allowed = this.legalPlay(seat, hand);
    if (!allowed.some(c => c.suit === card.suit && c.rank === card.rank)) return false;

    const played = hand.splice(idx, 1)[0];
    st.trick.push({ seat, card: played });
    this.onEvent('play');
    this._emit();

    if (st.trick.length === 4) {
      this._resolveTrick();
    } else {
      st.turn = lhoOf(seat);
      this._emit();
      this._autoStep();
    }
    return true;
  }

  _resolveTrick() {
    const st = this.state;
    const trump = st.contract.strain === 'NT' ? null : st.contract.strain;
    const win = trickLeader(st.trick, trump);
    const winSide = sideOf(win.seat);
    st.tricksWon[winSide]++;
    st.trickHistory.push(st.trick.slice());
    this.onEvent('trick');

    if (st.trickHistory.length === 13) {
      this._finishPlay();
      return;
    }

    st.trick = [];
    st.turn = win.seat;
    st.currentTrickNo = st.trickHistory.length + 1;
    this._emit();
    this._autoStep();
  }

  _finishPlay() {
    const st = this.state;
    const c = st.contract;
    const declarerTricks = st.tricksWon[c.side];
    const declarerVul = c.side === 'NS' ? st.vul.N : st.vul.E;
    const score = scoreContract({
      level: c.level, strain: c.strain, doubled: c.doubled,
      vulDeclarer: declarerVul, tricks: declarerTricks,
    });
    // 发牌用 Math.random，无法由 board 复现：回看必须存完整快照。
    // initialHands 在 newDeal 时已深拷贝（打牌会 splice 掉原 hands）。
    st.result = {
      ...score,
      contract: { ...c }, declarerTricks, vul: { ...st.vul }, board: st.board,
      dealer: st.dealer, dummy: st.dummy,
      initialHands: st.initialHands,
      auction: st.auction.map(e => ({ seat: e.seat, call: { ...e.call } })),
      trickHistory: st.trickHistory.map(t => t.map(x => ({ seat: x.seat, card: { ...x.card } }))),
    };
    st.phase = 'finished';
    this.onEvent(score.made ? 'made' : 'down');
    this._emit();
  }

  /* ---------------- AI 自动推进 ---------------- */

  _autoStep() {
    this._clearTimer();
    const st = this.state;
    if ((st.phase !== 'bidding' && st.phase !== 'playing') || this.isHuman(st.turn)) return;

    this.timer = setTimeout(() => {
      const s = this.state;
      if ((s.phase !== 'bidding' && s.phase !== 'playing') || this.isHuman(s.turn)) return;
      if (s.phase === 'bidding') {
        const call = chooseCall({ hand: s.hands[s.turn], auction: s.auction, seat: s.turn });
        // 保证 AI 叫品合法，兜底为 pass
        const finalCall = this.legalCall(call) ? call : { type: 'pass' };
        this._applyAICall(finalCall);
      } else {
        const trump = s.contract.strain === 'NT' ? null : s.contract.strain;
        const card = chooseCard({ hand: s.hands[s.turn], trick: s.trick, trump, seat: s.turn });
        this._applyAICard(card);
      }
    }, this.speed);
  }

  _applyAICall(call) {
    const st = this.state;
    const seat = st.turn;
    st.auction.push({ seat, call });
    this.onEvent(call.type === 'pass' ? 'pass' : call.type === 'bid' ? 'bid' : 'double');
    if (call.type === 'pass') st.consecutivePasses++;
    else st.consecutivePasses = 0;
    st.turn = lhoOf(seat);
    this._emit();
    if (st.consecutivePasses >= 3) this._finishAuction();
    else this._autoStep();
  }

  _applyAICard(card) {
    const st = this.state;
    const seat = st.turn;
    const idx = st.hands[seat].findIndex(c => c.suit === card.suit && c.rank === card.rank);
    if (idx >= 0) st.hands[seat].splice(idx, 1)[0];
    st.trick.push({ seat, card });
    this.onEvent('play');
    this._emit();
    if (st.trick.length === 4) this._resolveTrick();
    else { st.turn = lhoOf(seat); this._emit(); this._autoStep(); }
  }

  destroy() { this._clearTimer(); }
}
