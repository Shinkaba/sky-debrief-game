/* ミッションのリザルト（デブリーフィング）画面
 *
 *   const screen = Debrief.show(data, { root, onContinue, instant });
 *   screen.destroy();
 *
 * data の形は main.js の SAMPLE を参照。ゲーム本編からはこの data を渡すだけでよい。
 */
(function () {
  "use strict";
  // タッチの端末では「ENTER」を「TAP」と書く
  const tapText = t => (window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? t.replace("ENTER / CLICK", "TAP").replace("ENTER", "TAP") : t);

  const RANKS = [["S", 12000], ["A", 9000], ["B", 6000], ["C", 3000], ["D", 0]]; // 取れる得点の目安が REF_PTS のミッションでの基準
  const REF_PTS = 14500;
  const RANK_NOTE = {
    S: "卓越した戦果だ。この空域はお前のものだ。",
    A: "見事な戦いぶりだ。司令部も満足している。",
    B: "任務は果たした。上出来だ。",
    C: "生還した。次はもっとやれるはずだ。",
    D: "生きて帰っただけでも良しとしよう。",
  };
  const TYPE = { air: "AIR", ground: "GND", naval: "SEA" };

  const fmtNum = v => Math.round(v).toLocaleString("en-US");
  const fmtTime = s => { s = Math.round(s); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  // ------------------------------------------------------------ 効果音（WebAudio で合成）
  const Sfx = {
    ctx: null,
    volume: 1, // 効果音の音量（設定で変える）
    _pan: null, _mul: 1,
    // 音の場所：at(左右 -1〜1, 大きさの倍率, 鳴らす関数) の中で鳴らした音は、左右に振り、遠いほど小さくこもらせる
    at(pan, mul, fn) { this._pan = pan; this._mul = mul; try { fn(); } finally { this._pan = null; this._mul = 1; } },
    out(c) {
      if (this._pan == null) return c.destination;
      let head = c.destination;
      if (this._mul < 0.6) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 600 + 5000 * this._mul; f.connect(head); head = f; } // 遠いとこもる
      if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = this._pan; p.connect(head); head = p; }
      return head;
    },
    init() {
      if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 音なし */ } }
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
    },
    tone(freq, dur, type = "square", vol = 0.05, when = 0, slide = 0) {
      const c = this.ctx; if (!c || this.volume <= 0) return;
      vol *= this.volume * this._mul;
      const t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.out(c)); o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.3, lp = 800) {
      const c = this.ctx; if (!c || this.volume <= 0) return;
      vol *= this.volume * this._mul;
      const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; f.type = "lowpass"; f.frequency.value = lp; g.gain.value = vol;
      s.connect(f).connect(g).connect(this.out(c)); s.start();
    },
    tick() { this.tone(1900, 0.02, "square", 0.015); },
    log() { this.tone(1250, 0.04, "square", 0.025); },
    blip() { this.tone(880, 0.07, "sine", 0.06); this.tone(1320, 0.08, "sine", 0.04, 0.06); },
    stamp() { this.noise(0.5, 0.5, 500); this.tone(95, 0.45, "sine", 0.35, 0, 40); },
    rank() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.7, "triangle", 0.06, i * 0.07)); this.noise(0.6, 0.35, 1400); },
    fail() { this.tone(240, 0.9, "sawtooth", 0.05, 0, 110); this.noise(0.5, 0.4, 400); },
  };

  // ------------------------------------------------------------ 採点
  function evaluate(d) {
    const success = d.result === "success";
    const destroyed = d.targets.filter(t => t.destroyed !== false).sort((a, b) => a.t - b.t);
    const survived = d.targets.filter(t => t.destroyed === false);
    const count = type => ({ got: destroyed.filter(t => t.type === type).length, all: d.targets.filter(t => t.type === type).length });
    const acc = d.shots ? d.hits / d.shots : 0;
    const targetPts = destroyed.reduce((a, t) => a + t.pts, 0);
    const timeBonus = success ? Math.max(0, d.timeLimit - d.timeSec) * 10 : 0;
    const accBonus = Math.round(acc * 3000);
    const noDmgBonus = success && d.damage === 0 ? 2000 : 0;
    const escortBonus = success && d.escortHp != null ? Math.round(d.escortHp * 40) : 0; // 護衛任務：輸送機の残りの耐久
    const stealthBonus = success && d.stealth ? 2500 : 0; // 低空侵入任務：一度も見つからなかった
    const total = Math.round((targetPts + timeBonus + accBonus + noDmgBonus + escortBonus + stealthBonus) * (d.scoreMul || 1)); // 難易度の倍率
    const scale = d.refPts ? d.refPts / REF_PTS : 1; // ミッションで取れる得点に合わせて、評価の基準を伸び縮みさせる
    const rank = success ? RANKS.find(([, min]) => total >= min * scale)[0] : null;
    const credits = Math.round(total * (success ? 1.5 : 0.3) / 10) * 10;
    const air = count("air"), ground = count("ground"), naval = count("naval");
    const medals = [];
    if (rank === "S") medals.push(["エース章", "Sランクで任務完了"]);
    if (success && acc >= 0.75) medals.push(["精密射撃章", "命中率75%以上"]);
    if (air.got >= 8) medals.push(["制空章", "航空目標8機以上"]);
    if (success && d.damage === 0) medals.push(["無傷帰還章", "被弾なしで帰還"]);
    if (success && d.stealth) medals.push(["隠密行動章", "一度も探知されずに任務完了"]);
    (d.extraMedals || []).forEach(m => medals.push(m));
    return { success, destroyed, survived, acc, targetPts, timeBonus, accBonus, noDmgBonus, escortBonus, stealthBonus, total, rank, credits, air, ground, naval, medals };
  }

  // ------------------------------------------------------------ 演出の時計（スキップできる）
  function makeClock() {
    const c = { fast: false, dead: false, waiters: new Set() };
    c.sleep = ms => (c.fast ? Promise.resolve() : new Promise(r => {
      const w = () => { clearTimeout(id); c.waiters.delete(w); r(); };
      const id = setTimeout(w, ms);
      c.waiters.add(w);
    }));
    c.skip = () => { c.fast = true; [...c.waiters].forEach(w => w()); };
    return c;
  }

  function countUp(clock, node, to, dur, fmt = fmtNum) {
    return new Promise(res => {
      if (clock.fast) { node.innerHTML = fmt(to); return res(); }
      const t0 = performance.now();
      let lastTick = 0;
      const step = now => {
        const p = Math.max(0, Math.min(1, (now - t0) / dur)); // フレームの時刻が前後してもマイナスにしない
        node.innerHTML = fmt(to * (1 - Math.pow(1 - p, 3)));
        if (now - lastTick > 45 && p < 1 && !clock.dead) { Sfx.tick(); lastTick = now; }
        if (p < 1 && !clock.fast) requestAnimationFrame(step);
        else { node.innerHTML = fmt(to); res(); }
      };
      requestAnimationFrame(step);
    });
  }

  // ------------------------------------------------------------ 作戦空域マップ
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  // ------------------------------------------------------------ 航跡リボン（ゲームとリザルト画面で共通）
  // pts: [[x, y, bank, t], ...]。機体の傾き（bank）で幅が cos(bank) に変わるので、旋回やロールでねじれて見える。
  // o: { rgb: "79,179,255", width, now, tail: 何秒で消えるか（0 なら消えない）, alpha, sx, sy, fresh: 新しい部分を明るくする秒数 }
  function drawRibbon(ctx, pts, o) {
    const n = pts.length;
    if (n < 2) return;
    const sx = o.sx || 1, sy = o.sy || 1, alpha = o.alpha == null ? 1 : o.alpha;
    const L = [], R = [], A = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[Math.min(n - 1, i + 1)], r = pts[Math.max(0, i - 1)];
      const dx = (q[0] - r[0]) * sx, dy = (q[1] - r[1]) * sy, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, w = o.width * Math.cos(p[2] || 0);
      const x = p[0] * sx, y = p[1] * sy;
      L.push([x + nx * w, y + ny * w]); R.push([x - nx * w, y - ny * w]);
      const age = (o.now || 0) - (p[3] || 0);
      let a = o.tail ? Math.max(0, 1 - age / o.tail) : 1;
      if (o.fresh) a *= 0.55 + 0.45 * Math.exp(-age / o.fresh);
      A.push(a);
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1.1;
    for (let i = 0; i < n - 1; i++) {
      const a = (A[i] + A[i + 1]) / 2;
      if (a <= 0.01) continue;
      ctx.fillStyle = `rgba(${o.rgb},${0.22 * a * alpha})`;
      ctx.beginPath(); ctx.moveTo(L[i][0], L[i][1]); ctx.lineTo(L[i + 1][0], L[i + 1][1]);
      ctx.lineTo(R[i + 1][0], R[i + 1][1]); ctx.lineTo(R[i][0], R[i][1]); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(${o.rgb},${0.85 * a * alpha})`; // 両端のふちを明るく
      ctx.beginPath(); ctx.moveTo(L[i][0], L[i][1]); ctx.lineTo(L[i + 1][0], L[i + 1][1]);
      ctx.moveTo(R[i][0], R[i][1]); ctx.lineTo(R[i + 1][0], R[i + 1][1]); ctx.stroke();
    }
    ctx.restore();
  }

  // 島の形（ミッション番号から毎回同じ形を作る。ゲーム本編の空域と共通）
  // 点は [cx, cy, dx, dy]。描くときは x = cx*W + dx*H, y = cy*H + dy*H
  function makeIslands(missionNo) {
    const R = rng(missionNo * 9301 + 49297);
    const islands = [];
    for (let k = 0; k < 5; k++) {
      const cx = 0.1 + R() * 0.8, cy = 0.1 + R() * 0.8, r = 0.12 + R() * 0.2;
      const ph = [R() * 6, R() * 6, R() * 6], poly = [];
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const rr = r * (1 + 0.25 * Math.sin(a * 3 + ph[0]) + 0.15 * Math.sin(a * 5 + ph[1]) + 0.08 * Math.sin(a * 9 + ph[2]));
        poly.push([cx, cy, Math.cos(a) * rr * 1.4, Math.sin(a) * rr]);
      }
      islands.push(poly);
    }
    return islands;
  }

  function makeMap(canvas, d, destroyed) {
    const ctx = canvas.getContext("2d");
    const islands = makeIslands(d.missionNo);
    const base = d.base || { x: 0.06, y: 0.9 };
    const st = { revealed: 0, at: [], running: true, cur: 0, goal: 0, ang: -Math.PI / 4, last: 0 };
    // 自機がたどる経路。ゲームから実際の飛行記録（d.path）が来ればそれを使う
    const flown = Array.isArray(d.path) && d.path.length > 1;
    const route = flown ? d.path.map(([x, y, b]) => ({ x, y, b: b || 0 })) : [base, ...destroyed, base].map(p => ({ x: p.x, y: p.y, b: 0 }));
    const routeIndexOf = i => (flown ? Math.min(route.length - 1, destroyed[i].t / (d.pathDt || 1)) : i + 1);
    const pointAt = f => {
      const i = Math.min(Math.floor(f), route.length - 1), j = Math.min(i + 1, route.length - 1), k = f - i;
      return { x: route[i].x + (route[j].x - route[i].x) * k, y: route[i].y + (route[j].y - route[i].y) * k };
    };
    let W = 0, H = 0;

    function resize() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * 2; canvas.height = H * 2;
    }
    resize();

    function shape(type, x, y, r) {
      ctx.beginPath();
      if (type === "air") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }
      else if (type === "naval") { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
      else ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
    }

    function draw(now) {
      if (!st.running) return;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // 方眼
      ctx.strokeStyle = "rgba(47,214,200,.08)"; ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 32) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 32) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
      // 陸地
      ctx.fillStyle = "rgba(47,214,200,.06)"; ctx.strokeStyle = "rgba(47,214,200,.32)";
      for (const poly of islands) {
        ctx.beginPath();
        poly.forEach(([cx, cy, dx, dy], i) => { const x = cx * W + dx * H, y = cy * H + dy * H; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      // レーダーの掃引
      const cx = W / 2, cy = H / 2, rad = Math.hypot(W, H) / 2, a0 = (now / 1000) * 1.1;
      for (let k = 0; k < 24; k++) {
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, a0 - (k + 1) * 0.025, a0 - k * 0.025);
        ctx.closePath(); ctx.fillStyle = `rgba(47,214,200,${0.06 * (1 - k / 24)})`; ctx.fill();
      }
      // 飛行経路（自機の位置まで）
      const dt = st.last ? Math.max(0, Math.min(0.05, (now - st.last) / 1000)) : 0;
      st.last = now;
      st.cur += (st.goal - st.cur) * Math.min(1, dt * 5);
      if (Math.abs(st.goal - st.cur) < 0.01) st.cur = st.goal;
      const head = pointAt(st.cur);
      const n = Math.floor(st.cur);
      // 敵機の航跡（赤）。ゲームから記録が来たときだけ
      if (flown && Array.isArray(d.tracks)) {
        const tnow = st.cur * (d.pathDt || 1);
        for (const tr of d.tracks) {
          const k = Math.min(tr.pts.length - 1, Math.floor((tnow - (tr.t0 || 0)) / tr.dt));
          if (k < 1) continue;
          const pts = tr.pts.slice(0, k + 1).map(([x, y, b], i) => [x, y, b || 0, (tr.t0 || 0) + i * tr.dt]);
          drawRibbon(ctx, pts, { rgb: "255,90,90", width: 2, alpha: 0.6, sx: W, sy: H });
        }
      }
      // 自機の航跡（青いリボン）
      const ribbon = route.slice(0, n + 1).map((r, i) => [r.x, r.y, r.b, i]);
      const rb = route[Math.min(n + 1, route.length - 1)].b;
      ribbon.push([head.x, head.y, route[n].b + (rb - route[n].b) * (st.cur - n), st.cur]);
      drawRibbon(ctx, ribbon, { rgb: "79,179,255", width: 3, alpha: 1, sx: W, sy: H });
      const ahead = pointAt(Math.min(route.length - 1, st.cur + 0.05)), behind = pointAt(Math.max(0, st.cur - 0.05));
      if (Math.hypot(ahead.x - behind.x, ahead.y - behind.y) > 1e-5) {
        st.ang = Math.atan2((ahead.y - behind.y) * H, (ahead.x - behind.x) * W);
      }
      // 基地
      ctx.strokeStyle = "#ffb547"; ctx.lineWidth = 1.5;
      ctx.strokeRect(base.x * W - 6, base.y * H - 6, 12, 12);
      ctx.fillStyle = "#ffb547"; ctx.font = "10px 'Share Tech Mono', monospace"; ctx.fillText("BASE", base.x * W + 10, base.y * H + 4);
      // 目標
      for (const t of d.targets) {
        const x = t.x * W, y = t.y * H;
        const idx = destroyed.indexOf(t);
        const done = idx >= 0 && idx < st.revealed;
        if (done) {
          ctx.fillStyle = "rgba(255,77,94,.25)"; ctx.strokeStyle = "rgba(255,120,130,.9)"; ctx.lineWidth = 1.2;
          shape(t.type, x, y, 6); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = "#fff"; ctx.beginPath();
          ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
          const age = (now - st.at[idx]) / 900;
          if (age < 1) {
            ctx.strokeStyle = `rgba(255,181,71,${1 - age})`; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x, y, 6 + age * 30, 0, Math.PI * 2); ctx.stroke();
          }
        } else {
          const alive = t.destroyed === false && st.revealed >= destroyed.length;
          const pulse = alive ? 0.5 + 0.5 * Math.sin(now / 160) : 0.35;
          ctx.strokeStyle = `rgba(255,77,94,${pulse})`; ctx.lineWidth = 1.2;
          shape(t.type, x, y, 6); ctx.stroke();
        }
        if (t.primary) { ctx.fillStyle = "#ffb547"; ctx.font = "9px 'Share Tech Mono', monospace"; ctx.fillText("TGT", x + 9, y - 6); }
      }
      // 自機（三角マーク）
      ctx.save(); ctx.translate(head.x * W, head.y * H); ctx.rotate(st.ang);
      ctx.fillStyle = "#e9fffb"; ctx.shadowColor = "#4fb3ff"; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 6); ctx.lineTo(-3, 0); ctx.lineTo(-6, -6); ctx.closePath(); ctx.fill();
      ctx.restore();
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);

    return {
      reveal(i) { st.revealed = i + 1; st.at[i] = performance.now(); st.goal = Math.max(st.goal, routeIndexOf(i)); },
      revealAll() { for (let i = st.revealed; i < destroyed.length; i++) st.at[i] = -1e9; st.revealed = destroyed.length; },
      // 最後まで飛ぶ（基地へ帰る）。instant なら一瞬で
      finish(instant) { st.goal = route.length - 1; if (instant) st.cur = st.goal; },
      resize,
      stop() { st.running = false; },
    };
  }

  // ------------------------------------------------------------ 画面
  function show(d, opt = {}) {
    const root = opt.root || document.body;
    const sc = evaluate(d);
    const clock = makeClock();
    const stage = el("div", "stage");
    const bannerText = sc.success ? "MISSION ACCOMPLISHED" : "MISSION FAILED";
    const bannerSub = sc.success
      ? (d.reason === "TRANSPORT ARRIVED" ? `TRANSPORT ARRIVED<span>輸送機の到着を確認</span>` : d.reason === "BASE DEFENDED" ? `BASE DEFENDED<span>基地を守り切った</span>` : d.reason === "PILOT RESCUED" ? `PILOT RESCUED<span>パイロットを救出した</span>` : `ALL PRIMARY TARGETS DESTROYED<span>全主目標の撃破を確認</span>`)
      : ({
        "SHOT DOWN": "SHOT DOWN<span>自機が撃墜された</span>",
        "CRASHED": "CRASHED<span>地面・海面に墜落した</span>",
        "LEFT MISSION AREA": "LEFT MISSION AREA<span>作戦空域から離脱した</span>",
        "TIME OVER": "TIME OVER<span>制限時間を過ぎた</span>",
        "BOMBERS REACHED THE BASE": "BOMBERS REACHED THE BASE<span>爆撃機が基地にたどり着いた</span>",
        "TRANSPORT LOST": "TRANSPORT LOST<span>輸送機が撃墜された</span>",
        "RESCUE HELO LOST": "RESCUE HELO LOST<span>救難ヘリが撃墜された</span>",
        "CONVOY ESCAPED": "CONVOY ESCAPED<span>輸送船団に逃げられた</span>",
        "TRANSPORT ESCAPED": "TRANSPORT ESCAPED<span>敵の輸送機に逃げられた</span>",
      })[d.reason] || `PRIMARY TARGET SURVIVED<span>主目標の撃破に失敗</span>`;

    stage.innerHTML = `
      <div class="bg-grid"></div>
      <header class="hdr">
        <div class="hdr-l">
          <span class="op">${esc(d.operation)}</span>
          <span class="mno">MISSION ${String(d.missionNo).padStart(2, "0")}</span>
          <span class="mname">${esc(d.missionName)}<small>${esc(d.missionNameEn)}</small></span>
        </div>
        <div class="hdr-r"><span class="tag">DEBRIEFING</span><span class="date">${esc(d.date)}</span></div>
      </header>
      <div class="banner ${sc.success ? "success" : "failed"}">
        <div class="banner-band"></div>
        <div class="banner-text">${bannerText}</div>
        <div class="banner-sub">${bannerSub}</div>
      </div>
      <section class="panel p-record"><h3>COMBAT RECORD<small>戦闘記録</small></h3><div class="rows"></div></section>
      <section class="panel p-map"><h3>TACTICAL MAP<small>作戦空域</small></h3>
        <div class="map-wrap"><canvas></canvas>
          <div class="pilot">CALLSIGN <b>${esc(d.callsign)}</b><br>AIRCRAFT <b>${esc(d.aircraft)}</b>${d.weapon ? `<br>SP WEAPON <b>${esc(d.weapon)}</b>` : ""}${d.difficulty ? `<br>DIFFICULTY <b>${esc(d.difficulty)}</b>` : ""}${
            d.wingmen ? `<br>WINGMEN <b>${d.wingmen.length ? d.wingmen.map(w => esc(w.name) + (w.alive ? "" : " (LOST)")).join(" / ") : "NONE"}</b>` : ""}</div></div></section>
      <section class="panel p-log"><h3>TARGET LOG<small>撃破記録</small><span class="cnt">0 / ${d.targets.length}</span></h3><ol class="log"></ol></section>
      <section class="panel p-score"><h3>SCORE<small>得点</small></h3><div class="rows"></div>
        <div class="total"><span>TOTAL</span><b>0</b></div></section>
      <section class="panel p-rank"><h3>RANK<small>評価</small></h3>
        <div class="rank-body"><div class="rank-box"><div class="rank-letter"></div></div>
          <div class="rank-note"><div class="lbl">HQ COMMENT</div><p></p></div></div></section>
      <section class="panel p-reward"><h3>REWARD<small>報酬</small></h3>
        <div class="credits"><span>CREDITS</span><b>0</b></div><ul class="medals"></ul></section>
      <footer class="ftr"><span class="prompt">${tapText("ENTER / CLICK : SKIP")}</span><span>${esc(d.footer || "")}</span></footer>`;
    root.appendChild(stage);
    const q = s => stage.querySelector(s);

    // 画面に合わせて縮める。縮めると文字が読めないほど小さい画面（スマホ）では、パネルを縦に並べてスクロールする
    const fit = () => {
      const s = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
      const compact = s < 0.62;
      stage.classList.toggle("compact", compact);
      stage.style.transform = compact ? "none" : `translate(-50%, -50%) scale(${s})`;
    };
    fit();
    const onResize = () => { fit(); if (map && map.resize) requestAnimationFrame(() => map.resize()); }; // 並べ方が変わってから、地図の描画の大きさを合わせる
    window.addEventListener("resize", onResize);
    // 飛行記録があり、three.js が読み込めていれば 3D の航跡リプレイ。なければ 2D の地図
    const mapCanvas = q(".p-map canvas");
    let map;
    try {
      map = window.World3D && Array.isArray(d.path) && d.path.length > 1
        ? World3D.createReplay(mapCanvas, d, sc.destroyed) : makeMap(mapCanvas, d, sc.destroyed);
    } catch (err) {
      console.warn("3D の地図を作れませんでした", err);
      const fresh = mapCanvas.cloneNode(); mapCanvas.replaceWith(fresh);
      map = makeMap(fresh, d, sc.destroyed);
    }

    let done = false;
    // opt.actions: [{ label, key, fn }] があれば、終わったあとにボタンで選ばせる（先頭は ENTER でも選べる）
    const actions = opt.actions || null;
    const advance = () => {
      if (clock.dead) return;
      Sfx.init();
      if (!done) { clock.skip(); stage.classList.add("fast"); }
      else if (actions) actions[0].fn(sc);
      else if (opt.onContinue) opt.onContinue(sc);
    };
    const onKey = e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); advance(); return; }
      const a = done && actions && actions.find(x => x.key && x.key.toLowerCase() === e.key.toLowerCase());
      if (a) { e.preventDefault(); a.fn(sc); }
    };
    window.addEventListener("keydown", onKey);
    stage.addEventListener("click", () => { if (!(done && actions)) advance(); }); // ボタンを出したあとは、ボタン以外のクリックでは進まない
    if (opt.instant) { clock.fast = true; stage.classList.add("fast"); }

    const S = n => { if (!clock.fast && !clock.dead) Sfx[n](); };
    const addRow = (parent, k, en) => {
      const row = el("div", "row", `<span class="k">${k}<small>${en}</small></span><span class="dots"></span><span class="v">0</span>`);
      parent.appendChild(row);
      return row.querySelector(".v");
    };
    const frac = (got, all) => v => `${Math.round(v)}<small>/${all}</small>`;

    async function run() {
      await clock.sleep(250);
      stage.classList.add("on-hdr"); S("blip");
      await clock.sleep(500);
      stage.classList.add("on-banner"); S(sc.success ? "stamp" : "fail");
      await clock.sleep(1300);
      stage.classList.add("on-panels"); S("blip");
      await clock.sleep(600);

      // 戦闘記録
      const recRows = q(".p-record .rows");
      const rec = [
        ["経過時間", "TIME", d.timeSec, fmtTime],
        ["航空目標", "AIR", sc.air.got, frac(sc.air.got, sc.air.all)],
        ["地上目標", "GROUND", sc.ground.got, frac(sc.ground.got, sc.ground.all)],
        ["艦艇", "NAVAL", sc.naval.got, frac(sc.naval.got, sc.naval.all)],
        ["命中率", "ACCURACY", sc.acc * 100, v => v.toFixed(1) + "<small>%</small>"],
        ["被弾", "DAMAGE", d.damage, v => Math.round(v) + "<small>%</small>"],
      ];
      for (const [k, en, val, fmt] of rec) {
        const v = addRow(recRows, k, en);
        S("blip");
        await countUp(clock, v, val, 420, fmt);
        await clock.sleep(80);
      }

      // 撃破記録と地図
      const log = q(".log"), cnt = q(".p-log .cnt");
      for (let i = 0; i < sc.destroyed.length; i++) {
        const t = sc.destroyed[i];
        const li = el("li", t.primary ? "primary" : "",
          `<span class="lt">${fmtTime(t.t)}</span><span class="ty ${t.type}">${TYPE[t.type]}</span><span class="nm">${esc(t.name)}${t.by === "ally" ? '<em class="by">僚機</em>' : ""}</span><span class="pt">+${fmtNum(t.pts)}</span>`);
        log.appendChild(li);
        log.scrollTop = log.scrollHeight;
        map.reveal(i);
        cnt.textContent = `${i + 1} / ${d.targets.length}`;
        S("log");
        await clock.sleep(150);
      }
      if (clock.fast) map.revealAll();
      map.finish(clock.fast);
      for (const t of sc.survived) {
        log.appendChild(el("li", "escaped",
          `<span class="lt">--:--</span><span class="ty ${t.type}">${TYPE[t.type]}</span><span class="nm">${esc(t.name)}</span><span class="pt">残存</span>`));
        log.scrollTop = log.scrollHeight;
        S("log");
        await clock.sleep(150);
      }
      await clock.sleep(300);

      // 得点
      const scoreRows = q(".p-score .rows");
      const plus = v => "+" + fmtNum(v);
      for (const [k, en, val] of [["撃破", "TARGETS", sc.targetPts], ["時間", "TIME BONUS", sc.timeBonus],
        ["命中", "ACCURACY BONUS", sc.accBonus], ["無傷", "NO DAMAGE", sc.noDmgBonus], ...(d.escortHp != null ? [["護衛", "ESCORT BONUS", sc.escortBonus]] : []),
        ...(d.stealth != null ? [["隠密", "STEALTH BONUS", sc.stealthBonus]] : [])]) {
        const v = addRow(scoreRows, k, en);
        await countUp(clock, v, val, 300, plus);
        await clock.sleep(60);
      }
      q(".total").classList.add("show");
      S("blip");
      await countUp(clock, q(".total b"), sc.total, 1400);
      const nr = d.newRecord || {};
      if (nr.score) { q(".total span").appendChild(el("em", "new-rec", "NEW RECORD")); S("blip"); } // 自己ベストの更新
      await clock.sleep(450);

      // 評価
      const box = q(".rank-box"), note = q(".rank-note");
      box.classList.add(sc.rank ? "rk-" + sc.rank : "rk-none");
      q(".rank-letter").textContent = sc.rank || "—";
      box.classList.add("show");
      note.querySelector("p").textContent = sc.rank ? RANK_NOTE[sc.rank] : "作戦は失敗した。態勢を立て直し、再出撃せよ。";
      if (nr.rank || nr.time) note.appendChild(el("div", "new-rec", [nr.rank && "BEST RANK", nr.time && "BEST TIME"].filter(Boolean).join(" ・ ") + "  更新"));
      note.classList.add("show");
      S(sc.rank ? "stamp" : "fail");
      if (sc.rank) setTimeout(() => S("rank"), 120);
      if (!clock.fast) { stage.classList.add("shake"); setTimeout(() => stage.classList.remove("shake"), 400); }
      await clock.sleep(900);

      // 報酬
      await countUp(clock, q(".credits b"), sc.credits, 900, v => fmtNum(v) + "<small> Cr</small>");
      const medals = q(".medals");
      if (!sc.medals.length) medals.appendChild(el("li", "none", "獲得した勲章はありません"));
      for (const [name, desc] of sc.medals) {
        medals.appendChild(el("li", "", `<span class="rib"></span><b>${esc(name)}</b><small>${esc(desc)}</small>`));
        S("blip");
        await clock.sleep(350);
      }
    }

    run().then(() => {
      if (clock.dead) return;
      done = true;
      stage.classList.add("on-done");
      q(".prompt").textContent = tapText(opt.continueText || "▶ ENTER : CONTINUE");
      if (actions) {
        const box = el("span", "acts", "");
        for (const a of actions) {
          const b = el("button", "act", `${esc(a.label)}${a.key ? `<small>${esc(a.key.toUpperCase())}</small>` : ""}`);
          b.addEventListener("click", e => { e.stopPropagation(); Sfx.init(); a.fn(sc); });
          box.appendChild(b);
        }
        box.firstChild.classList.add("pri");
        q(".ftr").insertBefore(box, q(".ftr").lastChild);
        q(".prompt").textContent = tapText("▶ ENTER : " + actions[0].label);
      }
    });

    return {
      stage,
      score: sc,
      destroy() {
        clock.dead = true; clock.skip(); map.stop();
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("resize", onResize);
        stage.remove();
      },
    };
  }

  window.Debrief = { show, evaluate, makeIslands, drawRibbon, sfx: Sfx, initAudio: () => Sfx.init() };
})();
