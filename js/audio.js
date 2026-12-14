/* bridge-game · Web Audio 程序化音效（零外部资源，参考卡牌游戏音效设计原则：
   短促、有变化、轻微随机音高，分层叠加） */

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.35;
    this._muted = false;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setEnabled(v) { this.enabled = !!v; }
  isEnabled() { return this.enabled; }

  _gain(node, t, dur, vol) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    g.connect(this.ctx.destination);
    return g;
  }

  _tone({ freq = 440, dur = 0.12, type = 'sine', vol = 0.3, slide = 0, delay = 0 }) {
    if (!this.enabled) return;
    const ctx = this._ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    // 轻微随机音高，避免重复刺耳
    const detune = (Math.random() - 0.5) * 16;
    osc.detune.setValueAtTime(detune, t);
    this._gain(osc, t, dur, vol * this.volume);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noise({ dur = 0.09, vol = 0.25, filterFreq = 1800, delay = 0, type = 'lowpass' }) {
    if (!this.enabled) return;
    const ctx = this._ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len); // 自然衰减
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    src.connect(filter);
    this._gain(filter, t, dur, vol * this.volume);
    src.start(t);
  }

  // 洗牌：连续短噪声，频率略随机
  deal() {
    for (let i = 0; i < 6; i++) {
      this._noise({ dur: 0.05, vol: 0.22, filterFreq: 1200 + Math.random() * 900, delay: i * 0.055 });
    }
  }

  // 叫牌：清脆木质点击
  bid() {
    this._tone({ freq: 620, dur: 0.06, type: 'triangle', vol: 0.35, slide: -120 });
    this._noise({ dur: 0.03, vol: 0.18, filterFreq: 2600, type: 'highpass' });
  }

  pass() {
    this._tone({ freq: 300, dur: 0.07, type: 'sine', vol: 0.22, slide: -60 });
  }

  double() {
    this.bid();
    this._tone({ freq: 880, dur: 0.07, type: 'triangle', vol: 0.28, delay: 0.06 });
  }

  // 出牌：纸张轻弹（噪声 + 短音）
  play() {
    this._noise({ dur: 0.07, vol: 0.3, filterFreq: 1900 + Math.random() * 700 });
    this._tone({ freq: 260 + Math.random() * 40, dur: 0.05, type: 'sine', vol: 0.12 });
  }

  // 收墩：轻快的两音上行
  trick() {
    this._tone({ freq: 520, dur: 0.1, type: 'sine', vol: 0.24 });
    this._tone({ freq: 700, dur: 0.12, type: 'sine', vol: 0.22, delay: 0.09 });
  }

  // 定约达成：小三音琶音
  contract() {
    [523, 659, 784].forEach((f, i) => this._tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.26, delay: i * 0.1 }));
  }

  // 完成定约：明亮上行
  made() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.3, delay: i * 0.12 }));
  }

  // 宕墩：下行两音
  down() {
    this._tone({ freq: 392, dur: 0.2, type: 'sine', vol: 0.28 });
    this._tone({ freq: 294, dur: 0.28, type: 'sine', vol: 0.26, delay: 0.16 });
  }

  passout() {
    this._tone({ freq: 330, dur: 0.14, type: 'sine', vol: 0.18 });
  }

  click() {
    this._tone({ freq: 760, dur: 0.04, type: 'square', vol: 0.12 });
  }
}
