/* bridge-game · UI 渲染与交互 */
import {
  SEATS, STRAINS, SUIT_SYMBOL, SUIT_COLOR, rankLabel, cardId,
  callText, vulLabel, SEAT_NAME, trickLeader,
} from './constants.js';
import { BridgeEngine } from './engine.js';
import { SoundEngine } from './audio.js';
import { loadResults, saveResult, clearResults, computeStats } from './storage.js';
import { initReplay, openReplay, closeReplay } from './replay.js';

const $ = id => document.getElementById(id);
const sound = new SoundEngine();

// 元素缓存
const el = {
  boardChip: $('boardChip'), vulChip: $('vulChip'), dealerChip: $('dealerChip'),
  hcp: { N: $('hcpN'), E: $('hcpE'), S: $('hcpS'), W: $('hcpW') },
  hand: { N: $('handN'), E: $('handE'), S: $('handS'), W: $('handW') },
  seat: { N: $('seatN'), E: $('seatE'), S: $('seatS'), W: $('seatW') },
  contractText: $('contractText'), declarerText: $('declarerText'),
  wonNS: $('wonNS'), wonEW: $('wonEW'), trickNo: $('trickNo'),
  played: { N: $('playedN'), E: $('playedE'), S: $('playedS'), W: $('playedW') },
  turnHint: $('turnHint'), auctionGrid: $('auctionGrid'),
  bidbox: $('bidbox'), bidRow0: $('bidRow0'), bidRow1: $('bidRow1'), bidRowSpecial: $('bidRowSpecial'),
  playHint: $('playHint'),
  soundBtn: $('soundBtn'), statsBtn: $('statsBtn'), rulesBtn: $('rulesBtn'),
  resultOverlay: $('resultOverlay'), statsOverlay: $('statsOverlay'), rulesOverlay: $('rulesOverlay'),
};

let lastFinishedBoard = -1; // 防止同一副牌重复保存/弹窗
let recentRecords = [];     // 统计面板当前展示的记录（供回看按钮取用）
let finishedRecord = null;  // 刚打完这副的记录（供结果弹窗回看按钮取用）
const engine = new BridgeEngine({
  onChange: state => {
    render(state);
    if (state.phase === 'finished' && state.result && lastFinishedBoard !== state.board) {
      lastFinishedBoard = state.board;
      finishedRecord = saveResult(state.result).slice(-1)[0]; // 含完整快照，供回看
      showResult(state.result);
    }
  },
  onEvent: evt => {
    const fn = sound[evt];
    if (typeof fn === 'function') fn.call(sound);
  },
});

/* ---------------- 渲染 ---------------- */

function renderCard(card, { back = false, playable = false, dim = false, selected = false } = {}) {
  const d = document.createElement('div');
  d.className = 'card';
  if (back) { d.classList.add('back'); return d; }
  if (SUIT_COLOR[card.suit] === 'red') d.classList.add('red');
  d.innerHTML = `<span class="rank">${rankLabel(card.rank)}</span><span class="suit">${SUIT_SYMBOL[card.suit]}</span>`;
  d.dataset.card = cardId(card);
  if (playable) d.classList.add('playable');
  if (dim) d.classList.add('dim');
  if (selected) d.classList.add('selected');
  return d;
}

function hcpOf(hand) {
  return hand.reduce((s, c) => s + (c.rank === 14 ? 4 : c.rank === 13 ? 3 : c.rank === 12 ? 2 : c.rank === 11 ? 1 : 0), 0);
}

function render(state) {
  // 顶部信息
  el.boardChip.textContent = `第 ${state.board} 副`;
  const v = state.vul;
  const isVul = v.N || v.E;
  el.vulChip.textContent = vulLabel(v);
  el.vulChip.classList.toggle('vul', isVul);
  el.dealerChip.textContent = `发牌：${SEAT_NAME[state.dealer]}`;

  // 各家手牌
  SEATS.forEach(s => {
    const hand = state.hands[s];
    const target = el.hand[s];
    target.innerHTML = '';

    if (state.phase === 'idle') { target.classList.remove('hand-human'); el.hcp[s].textContent = ''; return; }

    // 叫牌阶段只有南家可见；打牌阶段所有由人类控制的座位
    // （南家，以及庄家方是南北时的北家——庄家或明手）一律摊开
    const faceUp = state.phase === 'bidding' ? s === 'S' : engine.isHuman(s);
    // 关键：人类可操作的座位都要有 hand-human 样式（高亮/抬起/灰化/手型）。
    // 北家做庄或当明手时同样由玩家出牌，若缺少此类，可出牌不高亮，看起来像"点不动"。
    target.classList.toggle('hand-human', faceUp);

    hand.forEach(card => {
      let playable = false, dim = false;
      if (faceUp && state.phase === 'playing' && engine.isHuman(s) && state.turn === s) {
        const allowed = engine.legalPlay(s, hand);
        const ok = allowed.some(c => c.suit === card.suit && c.rank === card.rank);
        playable = ok;
        dim = !ok;
      }
      target.appendChild(renderCard(card, { back: !faceUp, playable, dim }));
    });

    el.hcp[s].textContent = faceUp ? `${hcpOf(hand)} 点` : '';
  });

  // 高亮当前出牌/叫牌者
  SEATS.forEach(s => el.seat[s].classList.toggle('active', s === state.turn && engine.isHuman(s)));

  // 定约信息
  if (state.contract) {
    const c = state.contract;
    el.contractText.textContent = `${c.level}${SUIT_SYMBOL[c.strain]}${c.doubled === 1 ? ' ×' : c.doubled === 2 ? ' ××' : ''}`;
    el.declarerText.textContent = SEAT_NAME[c.declarer];
  } else {
    el.contractText.textContent = '—';
    el.declarerText.textContent = '—';
  }

  // 墩数
  el.wonNS.textContent = state.tricksWon.NS;
  el.wonEW.textContent = state.tricksWon.EW;
  el.trickNo.textContent = `第 ${state.currentTrickNo || 1} 墩`;

  // 当前墩：清空后重建，标记领先者
  SEATS.forEach(s => (el.played[s].innerHTML = ''));
  if (state.trick.length) {
    const trump = state.contract && state.contract.strain !== 'NT' ? state.contract.strain : null;
    const leader = trickLeader(state.trick, trump);
    state.trick.forEach(item => {
      const holder = el.played[item.seat];
      const node = renderCard(item.card);
      holder.appendChild(node);
      if (leader && item.seat === leader.seat) holder.classList.add('winner');
      else holder.classList.remove('winner');
    });
    SEATS.forEach(s => { if (!state.trick.some(t => t.seat === s)) el.played[s].classList.remove('winner'); });
  } else {
    SEATS.forEach(s => el.played[s].classList.remove('winner'));
  }

  // 叫牌记录网格（每轮 4 个：N E S W）
  el.auctionGrid.innerHTML = '';
  state.auction.forEach((entry, i) => {
    const c = document.createElement('div');
    const cls = entry.call.type === 'bid' ? 'bid' : entry.call.type === 'pass' ? 'pass' : 'dbl';
    c.className = `call ${cls}` + (i === state.auction.length - 1 ? ' last' : '');
    if (i % 4 === 0) c.classList.add('auction-dealer');
    c.textContent = `${entry.seat} ${callText(entry.call)}`;
    el.auctionGrid.appendChild(c);
  });

  // 提示语 + 叫牌盒显隐
  renderActionbar(state);
}

function renderActionbar(state) {
  const myTurn = engine.isHuman(state.turn);
  if (state.phase === 'bidding') {
    el.bidbox.hidden = false;
    el.playHint.textContent = myTurn ? '轮到你叫牌' : `等待 ${SEAT_NAME[state.turn]} 叫牌…`;
    buildBidbox(myTurn);
  } else if (state.phase === 'playing') {
    el.bidbox.hidden = true;
    if (myTurn) {
      // 轮到北家（明手或庄家）出牌时明确指出，避免玩家盯着自己的南家牌误以为点不动
      el.playHint.textContent = state.turn === 'S'
        ? '轮到你出牌 · 点击高亮的牌'
        : `轮到你出牌 · 点击北家（明手）高亮的牌`;
    } else {
      el.playHint.textContent = `等待 ${SEAT_NAME[state.turn]} 出牌…`;
    }
  } else {
    el.bidbox.hidden = true;
    el.playHint.textContent = state.phase === 'finished' ? '本副结束' : '点击开始叫牌';
  }
}

function buildBidbox(enabled) {
  el.bidRow0.innerHTML = ''; el.bidRow1.innerHTML = ''; el.bidRowSpecial.innerHTML = '';
  // 两排：6 个 / 5 个叫品（1-3 阶 / 4-7 阶）
  const levels1 = [1, 2, 3], levels2 = [4, 5, 6, 7];
  levels1.forEach(level => STRAINS.forEach(strain => el.bidRow0.appendChild(makeBidBtn(level, strain, enabled))));
  levels2.forEach(level => STRAINS.forEach(strain => el.bidRow1.appendChild(makeBidBtn(level, strain, enabled))));

  const pass = document.createElement('button');
  pass.className = 'bid-btn pass'; pass.textContent = 'Pass'; pass.disabled = !enabled;
  pass.onclick = () => doCall({ type: 'pass' });
  const x = document.createElement('button');
  x.className = 'bid-btn dbl'; x.textContent = '×'; x.disabled = !enabled || !engine.legalCall({ type: 'x' });
  x.onclick = () => doCall({ type: 'x' });
  const xx = document.createElement('button');
  xx.className = 'bid-btn dbl'; xx.textContent = '××'; xx.disabled = !enabled || !engine.legalCall({ type: 'xx' });
  xx.onclick = () => doCall({ type: 'xx' });
  el.bidRowSpecial.append(pass, x, xx);
}

function makeBidBtn(level, strain, enabled) {
  const b = document.createElement('button');
  b.className = `bid-btn suit-${strain}`;
  b.innerHTML = `${level}${SUIT_SYMBOL[strain]}`;
  const call = { type: 'bid', level, strain };
  b.disabled = !enabled || !engine.legalCall(call);
  b.onclick = () => doCall(call);
  return b;
}

function doCall(call) {
  sound.click();
  engine.makeCall(call);
}

/* ---------------- 事件绑定 ---------------- */

// 出牌：委托到人类可控制的手牌（南家，以及做庄时的明手北家）
['S', 'N'].forEach(seat => {
  el.hand[seat].addEventListener('click', e => {
    const cardNode = e.target.closest('.card.playable');
    if (!cardNode) return;
    // 只有当点击的座位正是当前出牌者时才响应
    if (engine.getState().turn !== seat) return;
    const [suit, rankStr] = cardNode.dataset.card.split('-');
    sound.click();
    engine.playCard({ suit, rank: parseInt(rankStr, 10) });
  });
});

// 顶部按钮
el.soundBtn.addEventListener('click', () => {
  const on = !sound.isEnabled();
  sound.setEnabled(on);
  el.soundBtn.textContent = on ? '🔊' : '🔇';
  el.soundBtn.classList.toggle('off', !on);
  if (on) sound.click();
});
el.statsBtn.addEventListener('click', () => { openStats(); });
el.rulesBtn.addEventListener('click', () => { el.rulesOverlay.hidden = false; });

// 弹窗关闭
document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => {
    const id = btn.dataset.close;
    if (id === 'replayOverlay') closeReplay(); else $(id).hidden = true;
    sound.click();
  });
});
[el.rulesOverlay].forEach(ov => ov.addEventListener('click', e => { if (e.target === ov) ov.hidden = true; }));
$('replayOverlay').addEventListener('click', e => { if (e.target === $('replayOverlay')) closeReplay(); });

// 结果弹窗按钮
$('nextHandBtn').addEventListener('click', () => {
  sound.click();
  el.resultOverlay.hidden = true;
  engine.newDeal(engine.getState().board + 1);
});
$('resultStatsBtn').addEventListener('click', () => {
  sound.click();
  el.resultOverlay.hidden = true;
  openStats();
});
$('resultReplayBtn').addEventListener('click', () => {
  sound.click();
  el.resultOverlay.hidden = true;
  openReplay(finishedRecord);
});

// 结果弹窗展示
function showResult(r) {
  const made = r.made;
  const humanIsDeclarer = r.contract.side === 'NS';
  const humanGain = humanIsDeclarer ? r.declarerScore : r.defenderScore;

  $('resultIcon').textContent = made ? (r.slam ? '🏆' : '♠') : '♣';
  $('resultTitle').textContent = made ? '定约完成！' : '定约被击败';
  const contractStr = `${r.contract.level}${SUIT_SYMBOL[r.contract.strain]}${r.contract.doubled === 1 ? ' ×' : r.contract.doubled === 2 ? ' ××' : ''}`;
  $('resultSubtitle').textContent =
    `${SEAT_NAME[r.contract.declarer]} 主打 ${contractStr} · 需要 ${r.needed} 墩 · 实得 ${r.declarerTricks} 墩`;

  const myScore = humanGain;
  const theirScore = humanIsDeclarer ? r.defenderScore : r.declarerScore;
  $('resultScore').innerHTML = `
    <div class="score-cell ${humanGain >= 0 ? 'pos' : 'neg'}">
      <span class="lbl">你的得分</span><span class="val">${humanGain > 0 ? '+' : ''}${humanGain}</span>
    </div>
    <div class="score-cell"><span class="lbl">对方得分</span><span class="val">${theirScore}</span></div>
    <div class="score-cell"><span class="lbl">结果</span><span class="val">${made ? '完成' : `宕 ${r.under}`}</span></div>
  `;

  const bd = r.breakdown.map(b => `<div class="bd-row"><span>${b.label}</span><span>${b.value}</span></div>`).join('');
  // 明细里的分数：完成定约时归定约方，宕墩时归防守方
  const scoreOwner = r.made ? '定约方' : '防守方';
  const scoreTotal = r.made ? r.declarerScore : r.defenderScore;
  $('resultBreakdown').innerHTML = bd +
    `<div class="bd-row total"><span>${scoreOwner}合计</span><span>${scoreTotal}</span></div>`;

  el.resultOverlay.hidden = false;
}

/* ---------------- 统计 ---------------- */

function openStats() {
  const stats = computeStats(loadResults());
  const cells = [
    ['打牌副数', stats.total], ['得分胜率', stats.winRate + '%'], ['做庄完成率', stats.madeRate + '%'],
    ['场均得分', stats.avgScore], ['累计净得分', stats.totalScore], ['单副最高', stats.best],
    ['成局次数', stats.games], ['满贯次数', stats.slams], ['做庄 / 防守', `${stats.asDeclarer} / ${stats.asDefender}`],
  ];
  $('statsGrid').innerHTML = cells.map(([cap, num]) =>
    `<div class="stat-cell"><span class="num">${num}</span><span class="cap">${cap}</span></div>`).join('');

  const recent = stats.recent;
  if (!recent.length) {
    $('historyTable').innerHTML = '<div class="empty-history">还没有牌局记录，去打几副吧 ♠</div>';
  } else {
    recentRecords = recent;
    const rows = recent.map((r, i) => {
      const humanIsDecl = r.contract.side === 'NS';
      const gain = humanIsDecl ? r.declarerScore : r.defenderScore;
      const c = `${r.contract.level}${SUIT_SYMBOL[r.contract.strain]}${r.contract.doubled ? '×'.repeat(r.contract.doubled) : ''}`;
      const role = humanIsDecl ? '庄' : '防';
      const v = r.vul || {};
      const vulText = v.N && v.E ? '双方有局' : v.N ? '南北有局' : v.E ? '东西有局' : '无局';
      const need = r.needed != null ? r.needed : r.contract.level + 6;
      const hasReplay = !!(r.initialHands && r.trickHistory && r.trickHistory.length);
      return `<div class="hrow">
        <span>第${r.board}副<br><small style="opacity:.6">${r.date ? r.date.slice(5, 16) : ''}</small></span>
        <span>${c} · ${role}<br><small style="opacity:.6">${SEAT_NAME[r.contract.declarer]} ${r.made ? '完成' : '宕' + (need - r.declarerTricks)}</small></span>
        <span class="${gain > 0 ? 'win' : gain < 0 ? 'lose' : ''}">${gain > 0 ? '+' : ''}${gain}</span>
        <span style="opacity:.6">${vulText}</span>
        <button class="btn tiny ghost replay-btn" data-rp="${i}" ${hasReplay ? '' : 'disabled title="旧记录无回看数据"'}>▶ 回看</button>
      </div>`;
    }).join('');
    $('historyTable').innerHTML =
      `<div class="hrow head"><span>牌副</span><span>定约</span><span>你的得分</span><span>局况</span><span>回看</span></div>` + rows;
    $('historyTable').querySelectorAll('.replay-btn').forEach(btn => {
      btn.onclick = () => { sound.click(); openReplay(recentRecords[parseInt(btn.dataset.rp, 10)]); };
    });
  }
  el.statsOverlay.hidden = false;
}

$('clearBtn').addEventListener('click', () => {
  if (confirm('确定清空全部对局记录？此操作不可撤销。')) {
    clearResults();
    sound.click();
    openStats();
  }
});

/* ---------------- 启动 ---------------- */

// 首屏：直接开第一副
initReplay();
engine.newDeal(1);
