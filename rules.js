/* ゲームのルール（表示や three.js を使わない部分）。node でも読み込めるので、tests/run.js で確かめる。
 *   KIND：敵の種類ごとの性能、START_ALT：空の敵の最初の高度、DIFFS：難易度
 *   refPoints(mission)：取れる得点の目安（評価の基準をミッションごとに合わせる）
 *   eventReady(ev, state)：ミッション中のイベント（missions.js の events）のきっかけを満たしたか
 *   routeLeft(route, wp, x, y, W, H)：航路の残りの距離
 */
(function () {
  "use strict";
  // 敵の種類ごとの性能
  //   gun: 機銃・対空砲の間隔（秒）、range: 射程、ceil: 弾が届く高さ（m）
  //   msl: ミサイルの間隔、mslSpd / mslTurn: ミサイルの速さと曲がりやすさ
  //   flak: 高射砲（狙った高さで炸裂する弾）の間隔、tail: 爆撃機の後部機銃の間隔、chaff: 積んでいるチャフの数（ミサイルをそらす）
  const KIND = {
    fighter:  { type: "air", hp: 30, r: 12, speed: 250, turn: 1.6, gun: 1.1, range: 520, chaff: 1 },
    attacker: { type: "air", hp: 36, r: 13, speed: 215, turn: 1.25, gun: 1.6, range: 480, chaff: 1 },
    ace:      { type: "air", hp: 70, r: 12, speed: 310, turn: 2.2, gun: 0.6, range: 600, msl: 7, mslSpd: 470, mslTurn: 1.9, chaff: 2 },
    awacs:    { type: "air", hp: 40, r: 16, speed: 160, turn: 0.6, chaff: 1 },
    transport: { type: "air", hp: 150, r: 22, speed: 50, turn: 0.4, chaff: 1 },  // 敵の輸送機（撃ってこない。航路をたどって逃げる）
    boss:     { type: "air", hp: 500, r: 13, speed: 335, turn: 2.5, gun: 0.45, range: 650, msl: 5, mslSpd: 510, mslTurn: 2.1, chaff: 5 }, // 敵の隊長（とても強いエース。チャフも多い）
    drone:    { type: "air", hp: 20, r: 12, speed: 120, turn: 0.4 },  // 練習飛行の標的機（撃ってこない。同じ所を回る）
    bomber:   { type: "air", hp: 160, r: 22, speed: 26, turn: 0.35, tail: 0.45, range: 460, chaff: 1 },
    aa:       { type: "ground", hp: 40, r: 15, gun: 0.8, range: 620, ceil: 3000 },
    spaag:    { type: "ground", hp: 45, r: 15, gun: 0.22, range: 720, ceil: 2500, speed: 18, turn: 0.3 },
    flak:     { type: "ground", hp: 50, r: 16, flak: 1.3, range: 1150, ceil: 6500 },
    sam:      { type: "ground", hp: 45, r: 15, msl: 5, range: 950, mslSpd: 470, mslTurn: 1.9 },
    ssam:     { type: "ground", hp: 35, r: 14, msl: 3.2, range: 760, ceil: 3500, mslSpd: 560, mslTurn: 2.4 },
    radar:    { type: "ground", hp: 70, r: 18 },
    target:   { type: "ground", hp: 40, r: 18 },
    fortress: { type: "ground", hp: 600, r: 46, flak: 1.6, range: 1300, ceil: 6500 }, // 巨大な要塞砲（まわりの砲台を壊すまで攻撃を受けない：missions.js の shields）   // 練習飛行の地上の標的（攻撃しない）
    launcher: { type: "ground", hp: 60, r: 16 },   // 移動式ミサイル発射台（攻撃はしない）
    fuel:     { type: "ground", hp: 50, r: 18 },
    command:  { type: "ground", hp: 140, r: 26 },
    ship:     { type: "naval", hp: 140, r: 22, speed: 35, turn: 0.15, gun: 0.7, range: 650, ceil: 3500, msl: 9, mslSpd: 500, mslTurn: 1.8 },
    frigate:  { type: "naval", hp: 110, r: 20, speed: 40, turn: 0.18, gun: 0.6, range: 650, ceil: 3500 },
    carrier:  { type: "naval", hp: 260, r: 32, speed: 25, turn: 0.1, gun: 0.9, range: 700, ceil: 3500 },
    cargo:    { type: "naval", hp: 120, r: 24, speed: 15, turn: 0.2 },   // 輸送船（撃ってこない）
  };
  // 空中の敵が最初にいる高度（m）
  const START_ALT = {
    fighter: () => 1500 + Math.random() * 2000,
    attacker: () => 900 + Math.random() * 900,
    ace: () => 3500 + Math.random() * 1000,
    awacs: () => 5200,
    transport: () => 2600,
    bomber: () => 3000 + Math.random() * 300,
  };
  // 難易度：dmg 自機と味方が受けるダメージ、fire 敵が撃つ間隔、turn 敵ミサイルの曲がり方、score 得点の倍率
  const DIFFS = {
    easy:   { name: "やさしい", en: "EASY", desc: "受けるダメージが少なく、敵の攻撃もゆるい", dmg: 0.55, fire: 1.4, turn: 0.85, score: 0.8 },
    normal: { name: "ふつう", en: "NORMAL", desc: "標準の難しさ", dmg: 1, fire: 1, turn: 1, score: 1 },
    hard:   { name: "むずかしい", en: "HARD", desc: "受けるダメージが多く、敵の攻撃も激しい。得点 1.25 倍", dmg: 1.4, fire: 0.75, turn: 1.15, score: 1.25 },
  };
  // そのミッションで取れる得点の目安（評価の基準をミッションごとに合わせる）
  //   すべての目標＋時間を半分残したときのタイムボーナス＋命中率 70% の命中ボーナス＋無傷＋護衛・隠密ボーナス
  function refPoints(m) {
    const all = m.spawns.concat(...(m.events || []).map(e => e.spawn || []));
    return all.reduce((a, s) => a + s[2], 0) + m.timeLimit * 5 + 2100 + 2000 + (m.escort ? 4000 : 0) + (m.radar ? 2500 : 0);
  }

  // イベントのきっかけ。state = { time, timeLimit, enemies, fired, escort, detected, player, W, H }
  function eventReady(ev, s) {
    const killed = s.enemies.filter(e => e.dead).length, primLeft = s.enemies.filter(e => e.primary && !e.dead).length;
    if (ev.at != null && s.time < ev.at) return false;
    if (ev.timeLeft != null && s.timeLimit - s.time > ev.timeLeft) return false;
    if (ev.killed != null && killed < ev.killed) return false;
    if (ev.primaryLeft != null && primLeft > ev.primaryLeft) return false;
    if (ev.dead && !ev.dead.every(n => s.enemies.some(e => e.name === n && e.dead))) return false;
    if (ev.after != null && !(ev.after in s.fired && s.time - s.fired[ev.after] >= (ev.delay || 0.5))) return false;
    const es = s.escort;
    if (ev.escortWp != null && !(es && es.wp >= ev.escortWp)) return false;                            // 輸送機が道すじの n 番目の点に向かい始めた
    if (ev.escortHp != null && !(es && es.alive && es.hp / es.maxHp * 100 <= ev.escortHp)) return false; // 輸送機の耐久が n% 以下
    if (ev.detected && !s.detected) return false;  // 低空侵入任務で見つかった
    if (ev.undetected && s.detected) return false; // 見つからずに条件を満たした
    // 練習飛行：前の展開から、旋回した角度・上げた高さ・下げた高さ・出した速さ（s.skill。game.js が測る）
    const k = s.skill || {};
    if (ev.turn != null && !((k.turn || 0) >= ev.turn)) return false;
    if (ev.climb != null && !((k.climb || 0) >= ev.climb)) return false;
    if (ev.dive != null && !((k.dive || 0) >= ev.dive)) return false;
    if (ev.speed != null && !((k.speed || 0) >= ev.speed)) return false;
    if (ev.near && Math.hypot(s.player.x - ev.near.x * s.W, s.player.y - ev.near.y * s.H) > ev.near.r) return false;
    return true;
  }
  // 航路（0〜1 の点の並び）を、wp 番目の点へ向かっている (x, y) から最後までたどる距離
  function routeLeft(R, wp, x, y, W, H) {
    let d = Math.hypot(R[wp][0] * W - x, R[wp][1] * H - y);
    for (let i = wp; i < R.length - 1; i++) d += Math.hypot((R[i + 1][0] - R[i][0]) * W, (R[i + 1][1] - R[i][1]) * H);
    return d;
  }
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const turnTo = (a, target, max) => a + clamp(angDiff(a, target), -max, max);

  // ------------------------------------------------------------ 敵戦闘機の空戦
  // 毎フレーム、いまの状況から「どちらへ曲がるか・どの高さへ行くか・どの速さで飛ぶか」を決める。
  //   attack  ：遠いときは相手の後ろ側（組の 2 番機は斜め横）へ回り込み、近いときは少し先を狙って追う
  //   break   ：後ろにつかれたら急旋回で切り返す（2 秒ほど。続けて何度もはしない）
  //   extend  ：正面ですれ違ったら、そのまま少し離れてから向き直す（相手の周りをぐるぐる回らない）
  //   retreat ：耐久が 3 割を切ったら、一度だけ持ち場の方へ退く
  //   エースは相手より高い所を取り、近づいたら降下して攻撃する
  function fighterAI(e, f, d, dt, o = {}) {
    const ALT_MAX = o.altMax || 6000;
    const T = e.tac || (e.tac = { mode: "attack", t: 0, cool: 0, fled: false });
    T.t -= dt; T.cool -= dt;
    const ace = e.kind === "ace" || e.kind === "boss";
    const toF = Math.atan2(f.y - e.y, f.x - e.x);
    const fromF = Math.atan2(e.y - f.y, e.x - f.x); // 相手から見た自分の方向
    const offNose = Math.abs(angDiff(e.ang, toF));  // 自分の機首と相手の方向のずれ
    const onMyTail = d < 750 && Math.abs(angDiff(f.ang, fromF)) < 0.45 && Math.abs(f.z - e.z) < 700 && Math.abs(angDiff(e.ang + Math.PI, toF)) < 1.2;
    const set = (mode, t) => { T.mode = mode; T.t = t; if (o.onMode) o.onMode(mode); }; // 確認用に回数を数える

    if (T.mode === "attack" || T.mode === "extend") {
      if (onMyTail && T.cool <= 0) { set("break", 1.6 + Math.random() * 0.8); T.dir = Math.sign(angDiff(e.ang, toF)) || 1; T.dz = ace ? 350 : (Math.random() < 0.5 ? -300 : 250); T.cool = 4; }
      else if (!T.fled && e.hp < e.maxHp * 0.3 && !ace) { set("retreat", 5 + Math.random() * 2); T.fled = true; }
      else if (T.mode === "attack" && d < 260 && offNose > 2.0) set("extend", 1.4 + Math.random()); // すれ違った
    }
    if (T.mode !== "attack" && T.t <= 0) T.mode = "attack";

    let want = e.ang, wantZ = f.z, spd = e.speed, turn = e.turn;
    if (T.mode === "break") {
      want = e.ang + T.dir * 1.2; turn = e.turn * 1.2; wantZ = e.z + T.dz; spd = e.speed * 1.05;
    } else if (T.mode === "extend") {
      want = e.ang + clamp(angDiff(e.ang, fromF), -0.3, 0.3); // ほぼまっすぐ、少しだけ相手から離れる向き
      spd = e.speed * 1.1; wantZ = e.z;
    } else if (T.mode === "retreat") {
      want = Math.atan2(e.home.y - e.y, e.home.x - e.x); spd = e.speed * 1.1; wantZ = e.z + 200;
    } else {
      let tx, ty;
      if (d > 900) {
        // 遠い：相手の後ろ側（2 番機は斜め横）を目指して回り込む
        const side = e.lead && !e.lead.dead ? e.side : 0;
        const a = f.ang + Math.PI + side * 0.9;
        tx = f.x + Math.cos(a) * 350; ty = f.y + Math.sin(a) * 350;
      } else {
        // 近い：相手の少し先を狙う
        const lead = d / 700;
        tx = f.x + Math.cos(f.ang) * f.spd * lead; ty = f.y + Math.sin(f.ang) * f.spd * lead;
      }
      want = Math.atan2(ty - e.y, tx - e.x);
      if (ace) wantZ = d > 1100 ? f.z + 450 : f.z - 50; // エース：高い所を取ってから、降下して攻撃
      spd = e.speed * (1 - 0.22 * Math.min(1, Math.abs(angDiff(e.ang, want)) / 1.2)); // 大きく曲がるときは速度を落として小さく回る
      if (ace && e.z > f.z + 200 && d < 1100) spd = e.speed * 1.15; // 降下中は速い
    }
    e.ang = turnTo(e.ang, want, turn * dt);
    const climb = ace ? 260 : 170;
    e.z = Math.min(ALT_MAX - 100, e.z + clamp(wantZ - e.z, -climb * dt, climb * dt));
    e.fspd = spd;
  }

  // 爆弾の落下地点（今落としたら）。groundAt(x, y) は地面の高さ
  function bombImpact(p, groundAt) {
    let x = p.x, y = p.y, z = p.z, vx = Math.cos(p.ang) * p.spd * 0.9, vy = Math.sin(p.ang) * p.spd * 0.9, vz = Math.min(0, p.vz);
    for (let i = 0; i < 400; i++) {
      const dt = 0.05;
      x += vx * dt; y += vy * dt; vx *= 1 - 0.15 * dt; vy *= 1 - 0.15 * dt; vz -= 240 * dt; z += vz * dt;
      if (z <= groundAt(x, y)) return { x, y, z: groundAt(x, y) };
    }
    return null;
  }
  // 守られているか：shields（missions.js）で e を守る弱点が、まだ 1 つでも残っていれば true
  function isShielded(shields, e, enemies) {
    const list = shields && shields[e.name];
    return !!(list && list.some(n => enemies.some(o => o.name === n && !o.dead)));
  }

  // ------------------------------------------------------------ 格納庫（報酬のクレジットで買う機体と強化）
  //   speed：最高速度・巡航速度の倍率、turn：旋回の倍率、armor：耐久の倍率（受けるダメージが 1/armor になる）、missiles：通常ミサイルの数に足す
  const CHAFF_MAX = 6; // 自機が積めるチャフの数の上限
  const AIRCRAFT = {
    vermilion: { name: "XF-9 VERMILION", short: "VERMILION", desc: "バランスのよい標準機", price: 0, speed: 1, turn: 1, armor: 1, missiles: 0, chaff: 4 },
    swift: { name: "XF-12 SWIFT", short: "SWIFT", desc: "速くよく曲がるが、打たれ弱い", price: 30000, speed: 1.12, turn: 1.12, armor: 0.8, missiles: -6, chaff: 3 },
    bastion: { name: "XA-7 BASTION", short: "BASTION", desc: "重い装甲と多くのミサイル。遅く、曲がりにくい", price: 30000, speed: 0.92, turn: 0.9, armor: 1.5, missiles: 12, chaff: 6 },
  };
  //   強化：段階ごとの値段。msl はミサイルの威力（1 段ごとに +15%）、sp は特殊兵装の数（1 段ごとに +50%）
  const UPGRADES = {
    msl: { name: "ミサイルの威力", desc: "1 段ごとに +15%", prices: [12000, 24000], per: 0.15 },
    sp: { name: "特殊兵装の数", desc: "1 段ごとに +50%", prices: [10000, 20000], per: 0.5 },
  };
  // 選んだ機体と強化から、出撃するときの倍率を出す
  function planeStats(id, ups = {}) {
    const a = AIRCRAFT[id] || AIRCRAFT.vermilion;
    const lv = k => Math.max(0, Math.min(UPGRADES[k].prices.length, ups[k] || 0));
    return { id: AIRCRAFT[id] ? id : "vermilion", name: a.name, speed: a.speed, turn: a.turn, armor: a.armor, missiles: a.missiles, chaff: Math.min(CHAFF_MAX, a.chaff || 0),
      mslDmg: 1 + UPGRADES.msl.per * lv("msl"), spCount: 1 + UPGRADES.sp.per * lv("sp") };
  }
  // 買えるか：{ ok, reason }（hangar は { credits, owned: [機体], ups: { msl: 段 } }）
  function canBuy(h, kind, id) {
    if (kind === "plane") {
      const a = AIRCRAFT[id];
      if (!a) return { ok: false, reason: "ない機体" };
      if (h.owned.includes(id)) return { ok: false, reason: "持っている" };
      return h.credits >= a.price ? { ok: true, price: a.price } : { ok: false, reason: "クレジットが足りない", price: a.price };
    }
    const u = UPGRADES[id], lv = (h.ups || {})[id] || 0;
    if (!u) return { ok: false, reason: "ない強化" };
    if (lv >= u.prices.length) return { ok: false, reason: "最大" };
    const price = u.prices[lv];
    return h.credits >= price ? { ok: true, price } : { ok: false, reason: "クレジットが足りない", price };
  }
  window.Rules = { KIND, START_ALT, DIFFS, refPoints, eventReady, routeLeft, fighterAI, bombImpact, angDiff, AIRCRAFT, UPGRADES, CHAFF_MAX, planeStats, canBuy, isShielded };
})();
