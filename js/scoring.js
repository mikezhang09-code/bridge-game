/* bridge-game · 标准桥牌计分（复式桥牌 / duplicate scoring） */

// 未加倍的每墩基本分
function trickBase(level, strain) {
  if (strain === 'NT') return 40 + (level - 1) * 30; // 无将第一墩 40，之后 30
  if (strain === 'H' || strain === 'S') return level * 30;
  return level * 20; // C / D
}

function perTrickOver(strain) {
  if (strain === 'NT' || strain === 'H' || strain === 'S') return 30;
  return 20;
}

/**
 * 计算一副牌得分
 * @param {object} p
 * @param {number} p.level      定约阶数 1..7
 * @param {string} p.strain     C|D|H|S|NT
 * @param {number} p.doubled    0 未加倍 / 1 × / 2 ××
 * @param {boolean} p.vulDeclarer 庄家方是否有局
 * @param {number} p.tricks    庄家方实际得墩数
 * @returns 详细计分对象（分数均记到得分方名下）
 */
export function scoreContract({ level, strain, doubled = 0, vulDeclarer = false, tricks }) {
  const mult = doubled === 1 ? 2 : doubled === 2 ? 4 : 1;
  const needed = 6 + level;
  const base = trickBase(level, strain);          // 用于成局判定的未加倍墩分
  const game = base >= 100;
  const made = tricks >= needed;

  if (made) {
    const contractPoints = base * mult;
    const over = tricks - needed;
    let overPoints = 0;
    if (over > 0) {
      if (doubled === 0) overPoints = over * perTrickOver(strain);
      else if (doubled === 1) overPoints = over * (vulDeclarer ? 200 : 100);
      else overPoints = over * (vulDeclarer ? 400 : 200);
    }

    let gameBonus;
    if (level === 7) gameBonus = vulDeclarer ? 1500 : 1000;        // 大满贯
    else if (level === 6) gameBonus = vulDeclarer ? 750 : 500;      // 小满贯
    else if (game) gameBonus = vulDeclarer ? 500 : 300;             // 成局
    else gameBonus = 50;                                            // 未成局

    const doubleBonus = doubled === 1 ? 50 : doubled === 2 ? 100 : 0;
    const declarerScore = contractPoints + overPoints + gameBonus + doubleBonus;

    return {
      made: true,
      declarerScore,
      defenderScore: 0,
      needed,
      tricks,
      over,
      under: 0,
      game,
      slam: level === 7 ? '大满贯' : level === 6 ? '小满贯' : null,
      breakdown: [
        { label: '定约墩分' + (mult > 1 ? `（×${mult}）` : ''), value: contractPoints },
        ...(overPoints ? [{ label: `超墩 ${over} 墩`, value: overPoints }] : []),
        { label: level === 7 ? '大满贯奖分' : level === 6 ? '小满贯奖分' : game ? '成局奖分' : '未完成局奖分', value: gameBonus },
        ...(doubleBonus ? [{ label: doubled === 1 ? '加倍完成奖' : '再加倍完成奖', value: doubleBonus }] : []),
      ],
    };
  }

  // 宕墩：分数记给防守方
  const under = needed - tricks;
  let defenderScore;
  if (doubled === 0) {
    defenderScore = under * (vulDeclarer ? 100 : 50);
  } else {
    const first = doubled === 1 ? (vulDeclarer ? 200 : 100) : (vulDeclarer ? 400 : 200);
    const after = doubled === 1 ? (vulDeclarer ? 300 : 200) : (vulDeclarer ? 600 : 400);
    defenderScore = first + (under - 1) * after;
  }

  return {
    made: false,
    declarerScore: 0,
    defenderScore,
    needed,
    tricks,
    over: 0,
    under,
    game,
    slam: null,
    breakdown: [
      { label: `宕 ${under} 墩（${vulDeclarer ? '有局' : '无局'}${doubled ? ' ×' + doubled : ''}）`, value: defenderScore },
    ],
  };
}
