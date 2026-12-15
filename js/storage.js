/* bridge-game · 用 localStorage 持久化对局结果并生成统计 */

const KEY = 'bridge_game_results_v1';

function safeParse(raw) {
  try { return JSON.parse(raw) || []; } catch (e) { return []; }
}

export function loadResults() {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? safeParse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

/** 保存一副牌结果；返回保存后的数组 */
export function saveResult(result) {
  const list = loadResults();
  const record = {
    id: (Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
    ts: Date.now(),
    date: new Date().toLocaleString('zh-CN', { hour12: false }),
    board: result.board,
    contract: result.contract,          // {level, strain, doubled, declarer, side}
    declarerTricks: result.declarerTricks,
    needed: result.needed,
    made: result.made,
    declarerScore: result.declarerScore,
    defenderScore: result.defenderScore,
    vul: result.vul,
    humanSide: 'NS',                    // 人类固定坐南，属南北方
    imp: typeof result.imp === 'number' ? result.imp : null,
    breakdown: result.breakdown,
    // 回看所需完整快照（旧记录没有这些字段，回看时会优雅降级）
    dealer: result.dealer,
    dummy: result.dummy,
    initialHands: result.initialHands,
    auction: result.auction,
    trickHistory: result.trickHistory,
  };
  list.push(record);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* 隐私模式忽略 */ }
  return list;
}

export function clearResults() {
  try { localStorage.removeItem(KEY); } catch (e) {}
}

/** 根据结果数组计算统计数据 */
export function computeStats(list) {
  const total = list.length;
  if (!total) {
    return { total: 0, played: 0, winRate: 0, madeRate: 0, avgScore: 0,
      totalScore: 0, totalImp: 0, best: 0, games: 0, slams: 0, asDeclarer: 0, asDefender: 0, recent: [] };
  }

  let played = 0;        // 有定约的副数（全部都有）
  let humanWins = 0;     // 人类方（南北）本副净得分 > 0
  let humanMade = 0, humanDeclare = 0;
  let totalScore = 0, totalImp = 0, best = 0, games = 0, slams = 0;
  let asDeclarer = 0, asDefender = 0;

  list.forEach(r => {
    played++;
    const humanIsDeclarer = r.contract && r.contract.side === 'NS';
    const humanGain = humanIsDeclarer ? r.declarerScore : r.defenderScore;
    totalScore += humanGain;
    if (typeof r.imp === 'number') totalImp += r.imp;
    if (humanGain > best) best = humanGain;
    if (humanGain > 0) humanWins++;

    if (humanIsDeclarer) {
      asDeclarer++;
      humanDeclare++;
      if (r.made) humanMade++;
    } else {
      asDefender++;
    }
    if (r.made && r.contract) {
      // 成局：无将 3 阶以上，高花 4 阶以上，低花 5 阶以上
      const lv = r.contract.level;
      const st = r.contract.strain;
      const g = st === 'NT' ? lv >= 3 : (st === 'H' || st === 'S') ? lv >= 4 : lv >= 5;
      if (g) games++;
    }
    if (r.made && r.contract && r.contract.level >= 6) slams++;
  });

  return {
    total,
    played,
    winRate: Math.round((humanWins / played) * 100),
    madeRate: humanDeclare ? Math.round((humanMade / humanDeclare) * 100) : 0,
    avgScore: Math.round(totalScore / played),
    totalScore,
    totalImp,
    best,
    games,
    slams,
    asDeclarer,
    asDefender,
    recent: list.slice(-20).reverse(),
  };
}
