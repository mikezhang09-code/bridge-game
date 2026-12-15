/* bridge-game · 牌局回看：从发牌到最后一手逐帧重演 */
import {
  SEATS, SEAT_NAME, SUIT_SYMBOL, SUIT_COLOR, rankLabel, callText, trickLeader, vulLabel,
} from './constants.js';

const $ = id => document.getElementById(id);
const TOTAL_FRAMES = 52; // 13 墩 × 4 手；frame -1 = 发牌后未出牌

let st = null; // { record, frame, timer, speedIdx }

const SPEEDS = [
  { label: '1×', ms: 850 },
  { label: '2×', ms: 520 },
  { label: '4×', ms: 280 },
];

/* ---------- 帧计算 ---------- */

// 某一帧时各家剩余手牌（从发牌快照中移除该帧及之前打出的牌）
function handsAtFrame(record, frame) {
  const hands = {};
  SEATS.forEach(s => { hands[s] = (record.initialHands && record.initialHands[s] || []).map(c => ({ ...c })); });
  const hist = record.trickHistory || [];
  for (let t = 0; t < hist.length; t++) {
    const trick = hist[t];
    for (let c = 0; c < trick.length; c++) {
      if (t * 4 + c <= frame) {
        const { seat, card } = trick[c];
        const idx = hands[seat].findIndex(x => x.suit === card.suit && x.rank === card.rank);
        if (idx >= 0) hands[seat].splice(idx, 1);
      }
    }
  }
  return hands;
}

// 当前墩：索引、已揭示手数、已揭示的牌
function trickAtFrame(record, frame) {
  if (frame < 0) return { idx: -1, shown: 0, cards: [], full: [] };
  const idx = Math.floor(frame / 4);
  const shown = (frame % 4) + 1;
  const full = (record.trickHistory || [])[idx] || [];
  return { idx, shown, cards: full.slice(0, shown), full };
}

/* ---------- 渲染 ---------- */

function makeCard(card, { winner = false, enter = false } = {}) {
  const d = document.createElement('div');
  d.className = 'rp-card';
  if (SUIT_COLOR[card.suit] === 'red') d.classList.add('red');
  d.innerHTML = `<span class="rk">${rankLabel(card.rank)}</span><span class="su">${SUIT_SYMBOL[card.suit]}</span>`;
  if (winner) d.classList.add('winner');
  if (enter) d.classList.add('rp-enter');
  return d;
}

function renderSummary(record) {
  const c = record.contract || {};
  const d = c.doubled === 1 ? ' ×' : c.doubled === 2 ? ' ××' : '';
  const contractStr = c.level ? `${c.level}${SUIT_SYMBOL[c.strain] || ''}${d}` : '—';
  const res = record.made ? '定约完成' : `宕 ${record.under || ''}`;
  $('rpSummary').innerHTML = `
    <span class="rp-sum chip"><b>第 ${record.board} 副</b></span>
    <span class="rp-sum chip">${contractStr} · ${SEAT_NAME[c.declarer] || '?'} 主打</span>
    <span class="rp-sum chip">${vulLabel(record.vul || { N: false, E: false })}</span>
    <span class="rp-sum chip ${record.made ? 'good' : 'bad'}">${res}</span>
    <span class="rp-sum chip">你 ${record.contract && record.contract.side === 'NS' ? record.declarerScore : record.defenderScore} 分</span>
  `;
  const auction = record.auction || [];
  $('rpAuction').innerHTML = auction.length
    ? '<span class="rp-auc-label">叫牌</span>' + auction.map(e =>
        `<span class="rp-auc ${e.call.type}">${SEAT_NAME[e.seat]} ${callText(e.call)}</span>`).join('')
    : '';
}

function renderHands(record) {
  const hands = handsAtFrame(record, st.frame);
  SEATS.forEach(seat => {
    const box = $('rpHand' + seat);
    box.innerHTML = '';
    hands[seat].forEach(card => box.appendChild(makeCard(card)));
    const label = $('rpLabel' + seat);
    const declarer = record.contract && record.contract.declarer;
    let tag = SEAT_NAME[seat];
    if (seat === declarer) tag += ' 庄家';
    else if (seat === record.dummy) tag += ' 明手';
    else if (seat === 'S') tag += ' 你';
    label.innerHTML = `${tag} <small>${hands[seat].length} 张</small>`;
  });
}

function renderTrick(record) {
  const { idx, shown, cards, full } = trickAtFrame(record, st.frame);
  SEATS.forEach(s => { const b = $('rpPlayed' + s); b.innerHTML = ''; b.classList.remove('winner'); });
  $('rpTrickInfo').innerHTML = '';

  if (idx < 0) {
    $('rpTrickInfo').innerHTML = '<span class="rp-idle">发牌完成 · 点击「下一手」开始重演</span>';
    return;
  }

  const trump = record.contract && record.contract.strain !== 'NT' ? record.contract.strain : null;
  const leader = shown === 4 ? trickLeader(cards, trump) : null;
  cards.forEach((item, i) => {
    const b = $('rpPlayed' + item.seat);
    b.appendChild(makeCard(item.card, { winner: !!leader && item.seat === leader.seat, enter: true }));
  });
  if (leader) {
    $('rpPlayed' + leader.seat).classList.add('winner');
    const side = leader.seat === 'N' || leader.seat === 'S' ? '南北' : '东西';
    $('rpTrickInfo').innerHTML =
      `<span class="rp-tno">第 ${idx + 1} 墩</span><span class="rp-twin">${SEAT_NAME[leader.seat]}（${side}）赢</span>`;
  } else {
    const ledSuit = cards.length ? SUIT_SYMBOL[cards[0].card.suit] : '';
    $('rpTrickInfo').innerHTML =
      `<span class="rp-tno">第 ${idx + 1} 墩</span><span class="rp-tlead">${SEAT_NAME[full[0].seat]} 领出 ${ledSuit} · ${shown}/4 手</span>`;
  }
}

function renderTimeline(record) {
  const hist = record.trickHistory || [];
  const curIdx = st.frame < 0 ? -1 : Math.floor(st.frame / 4);
  const trump = record.contract && record.contract.strain !== 'NT' ? record.contract.strain : null;
  $('rpTimeline').innerHTML = hist.map((trick, i) => {
    const win = trickLeader(trick, trump);
    const side = win.seat === 'N' || win.seat === 'S' ? 'ns' : 'ew';
    return `<button class="rp-dot ${i === curIdx ? 'cur' : ''} ${i < curIdx ? 'done' : ''} ${side}"
      data-trick="${i}" title="第 ${i + 1} 墩 · ${SEAT_NAME[win.seat]}赢">${i + 1}</button>`;
  }).join('');
  $('rpTimeline').querySelectorAll('.rp-dot').forEach(btn => {
    btn.onclick = () => { stopPlay(); st.frame = parseInt(btn.dataset.trick, 10) * 4 + 3; render(); };
  });
}

function renderControls() {
  $('rpFrame').textContent = st.frame < 0
    ? '发牌后 · 未出牌'
    : `第 ${Math.floor(st.frame / 4) + 1} / 13 墩 · 第 ${(st.frame % 4) + 1} / 4 手`;
  $('rpPrev').disabled = st.frame <= -1;
  $('rpNext').disabled = st.frame >= TOTAL_FRAMES - 1;
  // 上墩：回到当前墩第 1 手；再按则退一墩。下墩：直接到下一墩第 1 手。
  const curTrick = st.frame < 0 ? 0 : Math.floor(st.frame / 4);
  $('rpPrevTrick').disabled = st.frame <= -1;
  $('rpNextTrick').disabled = curTrick >= 12;
  $('rpPlayBtn').textContent = st.timer ? '⏸ 暂停' : '▶ 播放';
  $('rpSpeed').textContent = SPEEDS[st.speedIdx].label;
}

// 全程牌谱：13 墩每家出牌一屏看全，金色标出赢墩
function renderSheet(record) {
  const hist = record.trickHistory || [];
  const trump = record.contract && record.contract.strain !== 'NT' ? record.contract.strain : null;
  const seatOrder = ['N', 'E', 'S', 'W'];
  const rows = hist.map((trick, i) => {
    const win = trickLeader(trick, trump);
    const winSide = win.seat === 'N' || win.seat === 'S' ? 'ns' : 'ew';
    const cells = seatOrder.map(seat => {
      const item = trick.find(x => x.seat === seat);
      if (!item) return '<td class="rp-sc">—</td>';
      const isWin = item.seat === win.seat;
      const sym = SUIT_SYMBOL[item.card.suit];
      const rk = rankLabel(item.card.rank);
      const red = SUIT_COLOR[item.card.suit] === 'red' ? ' red' : '';
      return `<td class="rp-sc${isWin ? ' win' : ''}"><span class="rp-sc-card${red}">${sym}${rk}</span></td>`;
    }).join('');
    return `<tr><td class="rp-sc-no">${i + 1}</td>${cells}
      <td class="rp-sc-win ${winSide}">${SEAT_NAME[win.seat]}<small>${winSide === 'ns' ? '南北' : '东西'}</small></td></tr>`;
  }).join('');
  $('rpSheet').innerHTML = `<table class="rp-sheet-table">
    <thead><tr><th>墩</th><th>北</th><th>东</th><th>南</th><th>西</th><th>赢家</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

function setMode(mode) {
  if (!st) return;
  stopPlay();
  st.mode = mode;
  const playing = mode === 'play';
  $('rpPlayView').hidden = !playing;
  $('rpSheetView').hidden = playing;
  $('rpModePlay').classList.toggle('active', playing);
  $('rpModeSheet').classList.toggle('active', !playing);
  if (!playing) renderSheet(st.record);
}

function render() {
  if (!st) return;
  renderHands(st.record);
  renderTrick(st.record);
  renderTimeline(st.record);
  renderControls();
}

/* ---------- 播放控制 ---------- */

function stopPlay() {
  if (st && st.timer) { clearInterval(st.timer); st.timer = null; }
  if (st) renderControls();
}

function togglePlay() {
  if (st.timer) { stopPlay(); return; }
  if (st.frame >= TOTAL_FRAMES - 1) st.frame = -1; // 播完从头来
  const tick = () => {
    if (!st) return;
    if (st.frame >= TOTAL_FRAMES - 1) { stopPlay(); render(); return; }
    st.frame++;
    render();
  };
  st.timer = setInterval(tick, SPEEDS[st.speedIdx].ms);
  renderControls();
}

function bindControls() {
  $('rpReset').onclick = () => { stopPlay(); st.frame = -1; render(); };
  $('rpPrev').onclick = () => { stopPlay(); if (st.frame > -1) st.frame--; render(); };
  $('rpNext').onclick = () => { stopPlay(); if (st.frame < TOTAL_FRAMES - 1) st.frame++; render(); };
  $('rpPrevTrick').onclick = () => {
    stopPlay();
    // 若当前停在一墩中间，先退回本墩开头；否则退回上一墩开头
    const cur = st.frame < 0 ? 0 : Math.floor(st.frame / 4);
    const inMiddle = st.frame >= 0 && (st.frame % 4) !== 0;
    const target = inMiddle ? cur : cur - 1;
    st.frame = Math.max(-1, target * 4);
    render();
  };
  $('rpNextTrick').onclick = () => {
    stopPlay();
    const cur = st.frame < 0 ? 0 : Math.floor(st.frame / 4);
    st.frame = Math.min(TOTAL_FRAMES - 1, (cur + 1) * 4);
    render();
  };
  $('rpPlayBtn').onclick = togglePlay;
  $('rpSpeed').onclick = () => { st.speedIdx = (st.speedIdx + 1) % SPEEDS.length; renderControls(); };
  $('rpModePlay').onclick = () => setMode('play');
  $('rpModeSheet').onclick = () => setMode('sheet');
  document.addEventListener('keydown', e => {
    if (!st || $('replayOverlay').hidden) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); $('rpNext').click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); $('rpPrev').click(); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  });
}

/* ---------- 对外接口 ---------- */

export function openReplay(record) {
  if (!record || !record.initialHands || !record.trickHistory || !record.trickHistory.length) {
    alert('这副牌没有回看数据（旧记录），打一副新的牌即可回看。');
    return;
  }
  stopPlay();
  st = { record, frame: -1, timer: null, speedIdx: 0, mode: 'play' };
  renderSummary(record);
  $('rpPlayView').hidden = false;
  $('rpSheetView').hidden = true;
  $('rpModePlay').classList.add('active');
  $('rpModeSheet').classList.remove('active');
  render();
  $('replayOverlay').hidden = false;
}

export function closeReplay() {
  stopPlay();
  st = null;
  $('replayOverlay').hidden = true;
}

let bound = false;
export function initReplay() {
  if (bound) return;
  bound = true;
  bindControls();
}
