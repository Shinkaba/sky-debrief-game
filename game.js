/* 3D の空戦ゲーム。
 *
 *  流れ：ミッション選択 → ブリーフィング（重音テトの音声）→ 出撃準備（僚機・特殊兵装）→ ミッション → リザルト画面
 *
 *  ←→ / A D : 旋回      ↑↓ : 加速・減速      W / S : 上昇・下降
 *  Space / Z : 機銃      X : ミサイル / 特殊兵装      E : 武器の切り替え      C : ロール
 *  V : 視点（後方追従 / 真上）      P / Esc : 一時停止
 *
 *  ゲームの中の位置は (x, y) が地面の上、z が高度（m）。表示は world3d.js の 3D 部品で行う。
 */
(function () {
  "use strict";

  const T = window.THREE;
  const W3 = window.World3D;
  if (!T || !W3) {
    document.body.insertAdjacentHTML("beforeend",
      '<div class="brief"><div class="box"><h1>3D の読み込みに失敗しました</h1><p>vendor/three/ のファイルがそろっているか確認して、ページを再読み込みしてください。</p></div></div>');
    return;
  }

  // ------------------------------------------------------------ 確認用の URL（README の「確認用の URL」と同じ）
  //   出撃・画面：test=play|combat|end  m=番号（0 は練習飛行）  screen=briefing|loadout  ui=help|settings|pause  wing=0〜2  sp=特殊兵装
  //   自動操作：fire（撃ち続ける）  circle（旋回し続ける）  sim=N（1 フレームで N 回進める）
  //   僚機：order=1（目標攻撃）/ 2（援護）  記録：saverec（確認用の出撃でも記録を保存）  drawcalls（1 フレームで描く回数を console に出す）  alt=高度m  at=秒（経過時間）  nearescort（護衛する機体の後ろから）  kill=名前,名前（その敵を壊す）  ui=records|replay|hangar  credits=N（クレジットを決める）  plane=swift|bastion  cb（色覚に配慮した配色）  hud=0.85|1|1.2（文字の大きさ）
  //   見た目の確認：shot（HUD を消してカメラを機体に寄せる。camang=向き（ラジアン）、back=距離、shotat=敵の番号でその敵を見る）
  //   表示：touch  time=dawn|day|dusk|night  quality=low  instant  nozoom  bestdemo  unlockall  ang=向き
  //   場面：incloud=着氷  instorm  viewstorm  escfast（輸送機と船団を 6 倍速）
  const Q = new URLSearchParams(location.search);
  const DBG = { test: Q.get("test"), sim: Math.max(1, Math.min(Q.has("bot") ? 30000 : 600, +(Q.get("sim") || 1))), fire: Q.has("fire"), circle: Q.has("circle"),
    touch: Q.has("touch"), time: Q.get("time"), escfast: Q.has("escfast") ? 6 : 1, bestdemo: Q.has("bestdemo"), instant: Q.has("instant"), shot: Q.has("shot") };

  const W = W3.W, H = W3.H, AS = W3.ALT_S;
  const MISSIONS = window.MISSIONS;
  const TRAINING = window.TRAINING; // 練習飛行（ミッション選択の一覧には入れない）
  const PLAYER = { callsign: "KESTREL 1", aircraft: "XF-9 VERMILION" };
  // 格納庫：クレジット・持っている機体・選んだ機体・強化の段（ブラウザに保存）
  const hangar = () => {
    const h = Object.assign({ credits: 0, owned: ["vermilion"], plane: "vermilion", ups: {} }, store.get("hangar", {}));
    if (!h.owned.includes(h.plane)) h.plane = "vermilion";
    return h;
  };
  const saveHangar = h => store.set("hangar", h);
  const ALLY_NAMES = ["KESTREL 2", "KESTREL 3"];

  // ------------------------------------------------------------ ルール（rules.js：敵の性能、難易度、イベントの条件など）
  const { KIND, START_ALT, DIFFS, refPoints, eventReady, routeLeft, AIRCRAFT, UPGRADES, CHAFF_MAX, planeStats, canBuy } = window.Rules;

  // ------------------------------------------------------------ 特殊兵装と僚機の設定
  const SPECIALS = {
    none: { short: "—", name: "なし（ミサイル増量）", count: 0, desc: "特殊兵装を持たず、通常ミサイルを 50 発にする" },
    "4aam": { short: "4AAM", name: "4AAM　4連装空対空ミサイル", count: 12, desc: "空の敵を最大 4 機まで同時にロックして一度に撃つ" },
    laam: { short: "LAAM", name: "LAAM　長距離空対空ミサイル", count: 16, desc: "遠くの空の敵までロックできる。速く、威力も大きい" },
    bomb: { short: "BOMB", name: "BOMB　無誘導爆弾", count: 24, desc: "真下に落とし、地上・海上の目標をまとめて壊す。落下地点が表示される" },
  };
  const ROLES = {
    air: { name: "制空", desc: "空の敵を優先して攻撃する" },
    ground: { name: "対地", desc: "地上・海上の目標を優先して攻撃する" },
    cover: { name: "援護", desc: "自機を狙っている敵を優先して追い払う" },
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem("sky-debrief:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("sky-debrief:" + k, JSON.stringify(v)); } catch (e) { /* 保存できなくても動く */ } },
  };
  const LOAD = Object.assign({ wingmen: 1, role: "air", special: "4aam", difficulty: "normal" }, store.get("loadout", {}));
  if (!DIFFS[LOAD.difficulty]) LOAD.difficulty = "normal";
  const DF = () => DIFFS[LOAD.difficulty];
  // 設定（ブラウザに保存）。killcam：撃墜カメラ、intro：出撃時のカメラ演出、sfx / voice：音量（0〜1）、
  // invert：スティックの上下を反転（下に倒すと上昇）、sens：スティックの感度
  const opts = Object.assign({ killcam: true, intro: true, sfx: 0.8, voice: 1, music: 0.5, invert: false, sens: 1, vibrate: true, calm: false, cb: false, hud: 1, lang: "ja" }, store.get("settings", {}));
  if (Q.has("cb")) opts.cb = true; // 確認用：色覚に配慮した配色
  if (Q.has("hud")) opts.hud = Math.max(0.85, Math.min(1.2, +Q.get("hud") || 1)); // 確認用：HUD・字幕の文字の大きさ
  const IS_TEST = DBG.test != null; // 確認用の ?test では出撃時の演出なし
  const INTRO_SEC = 2.6, KC_SEC = 1.3;
  const ZOOM_SEC = 3.2; // ブリーフィングで、世界地図から作戦地域へ寄っていく時間（秒）
  const fmtLonLat = p => `${Math.abs(p.lat).toFixed(1)}°${p.lat >= 0 ? "N" : "S"}  ${Math.abs(p.lon).toFixed(1)}°${p.lon >= 0 ? "E" : "W"}`;
  const CLOUD_LOCK = 0.5; // 雲の中では、ロックオンできる距離がこの倍率になる
  const RADAR_OFF_SEC = 8; // 雷に打たれてレーダーが使えない時間（秒）
  if (!SPECIALS[LOAD.special]) LOAD.special = "4aam";
  if (!ROLES[LOAD.role]) LOAD.role = "air";

  // ------------------------------------------------------------ 定数
  const ALT_MAX = 6000;     // 上昇できる上限
  const CONTRAIL_ALT = 4000; // これより高いと飛行機雲を引く
  const ALT_START = 1500;   // 出撃時の高度
  const GUN_BAND = 250;     // 機銃が当たる高度差（空中の敵）
  const STRAFE_ALT = 1500;  // 地面からこの高さ以下なら地上・海上の目標に機銃が当たる（対地高度）
  const CLIMB = 320;        // 上昇・下降の速さ（m/秒）
  const OUT_LIMIT = 5;      // 作戦空域の外にいられる秒数。超えると失敗
  const PATH_DT = 0.5;      // 飛行記録の間隔（秒）
  const TRAIL_DT = 0.05;    // 航跡の記録の間隔（秒）
  const TRAIL_SEC = 6;      // 機体の航跡が消えるまで（秒）
  const MSL_SEC = 2.5;      // ミサイルの航跡が消えるまで（秒）
  const COL = { player: 0x4fb3ff, ally: 0x59e0a0, enemy: 0xff5a5a, primary: 0xffb547, pMsl: 0xffffff, eMsl: 0xffc07a };
  // HUD の色（味方・敵・主目標）。設定の「色覚に配慮」では、赤と緑の見分けにくさを避けた配色にする（Okabe-Ito の色から）
  //   味方：緑 → 空色、敵・危険：赤 → 朱色、主目標：橙 → 黄色。形（味方は丸、敵は三角・ひし形・四角）でも見分けられる
  const HC = { red: "#ff4d5e", green: "#59e0a0", amber: "#ffb547" };
  function applyPalette() {
    const cb = opts.cb;
    Object.assign(HC, cb ? { red: "#ff6a1f", green: "#56b4e9", amber: "#f0e442" } : { red: "#ff4d5e", green: "#59e0a0", amber: "#ffb547" });
    Object.assign(COL, cb ? { ally: 0x56b4e9, enemy: 0xff6a1f, primary: 0xf0e442 } : { ally: 0x59e0a0, enemy: 0xff5a5a, primary: 0xffb547 });
    document.body.classList.toggle("cb", cb);
  }
  applyPalette();
  const ROLL_SEC = 1.0;     // ロール1回にかかる秒数

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const turnTo = (a, target, max) => a + clamp(angDiff(a, target), -max, max);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const fmtTime = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FONT = "'Chakra Petch', 'Noto Sans JP', sans-serif";
  const JP = "'Noto Sans JP', sans-serif";

  const sfx = Debrief.sfx;
  // BGM（music.js）。読み込めなかったときは何もしない。声（ブリーフィング・AWACS）の間は小さくする（下の duckBgm）
  const bgm = window.Music || { play() {}, stop() {}, setVolume() {}, duck() {}, suspend() {} };
  const IS_SIM = Q.has("sim");
  const music = name => { if (!IS_SIM) bgm.play(name); };
  // スマホの振動（対応している端末だけ。設定で切れる）
  const buzz = pattern => { if (opts.vibrate && SIM === 1 && navigator.vibrate) try { navigator.vibrate(pattern); } catch (e) { /* できなくてもよい */ } };
  const S = {
    gun() { sfx.tone(160, 0.05, "square", 0.025, 0, 90); },
    missile() { sfx.noise(0.5, 0.18, 2500); sfx.tone(300, 0.4, "sawtooth", 0.025, 0, 900); },
    bomb() { sfx.tone(600, 0.6, "sine", 0.04, 0, 150); },
    boom(big) { sfx.noise(big ? 1.2 : 0.7, big ? 0.6 : 0.45, 650); sfx.tone(70, 0.5, "sine", 0.3, 0, 30); },
    flak() { sfx.noise(0.35, 0.18, 900); },
    hit() { sfx.tone(2400, 0.02, "square", 0.02); },
    hurt() { sfx.noise(0.15, 0.3, 1600); },
    lock() { sfx.tone(1500, 0.05, "square", 0.03); sfx.tone(1500, 0.05, "square", 0.03, 0.08); },
    alert() { sfx.tone(1050, 0.12, "square", 0.04); },
    warn() { sfx.tone(700, 0.15, "square", 0.04); },
    click() { sfx.tone(1200, 0.04, "square", 0.02); },
    empty() { sfx.tone(300, 0.05, "square", 0.03); sfx.tone(220, 0.06, "square", 0.03, 0.07); }, // 弾切れの空撃ち
    radio() { sfx.noise(0.12, 0.05, 3000); sfx.tone(1800, 0.06, "sine", 0.025, 0.05); }, // 無線のピッ
    chaff() { sfx.noise(0.35, 0.22, 5200); sfx.tone(2600, 0.08, "square", 0.02, 0, 1800); }, // チャフをまく
    thunder(k) { sfx.noise(0.9 + k, 0.15 + 0.6 * k, 250 + 900 * k); sfx.tone(45, 1.2, "sine", 0.05 + 0.25 * k, 0, 28); }, // 雷（k：近さ 0〜1）
  };

  // ------------------------------------------------------------ 画面（3D の層と HUD の層）
  const canvas = document.getElementById("game");
  const hudCanvas = document.getElementById("hud");
  const ctx = hudCanvas.getContext("2d");
  const viewport = document.getElementById("viewport");
  const LOW = W3.QUALITY === "low"; // 画質「低」：解像度・雲・煙・地形の細かさを下げ、ブルームと爆発の光を切る
  const renderer = new T.WebGLRenderer({ canvas, antialias: !LOW });
  renderer.setClearColor(W3.BG);
  const scene = new T.Scene();
  scene.fog = new T.Fog(W3.BG, 1600, 6000);
  const sky = W3.makeSky(); // 空と太陽（ミッションの時間帯で色が変わる）
  scene.add(sky);
  W3.addLights(scene);     // 立体の機体に当たる太陽の光
  const fire = W3.makeParticles({ additive: true, capacity: 1500, fog: { near: scene.fog.near, far: scene.fog.far } }); // 火
  const smoke = W3.makeParticles({ capacity: 2500, fog: { near: scene.fog.near, far: scene.fog.far } });              // 煙
  scene.add(fire, smoke);
  // 粒を減らす（画質「低」で半分以下に。重いときの自動調整でさらに減らす）
  let thin = LOW ? 0.45 : 1;
  for (const ps of [fire, smoke]) { const add = ps.add; ps.add = q => { if (thin >= 1 || Math.random() < thin) add(q); }; }
  const flashes = W3.makeFlashLights(scene); // 爆発の瞬間に周りを照らす光
  let clouds = null;        // 雲（ミッションごと）
  let storms = null;        // 積乱雲（ミッションごと。missions.js の storms）
  const camera = new T.PerspectiveCamera(60, 1, 2, 20000);
  let CW = 0, CH = 0, DPR = 1;
  // 重い端末での自動調整：出撃中のフレームの時間を 3 秒ずつ平均し、遅ければ段階を上げる（その回の起動の間だけ）
  //   1 段目：解像度を 3/4・粒を減らす  2 段目：解像度をさらに下げ・森を減らす
  const autoQ = { level: 0, scale: 1, sum: 0, n: 0 };
  const AUTO_SLOW = 1 / 38; // これより 1 フレームが長ければ（38fps 未満）重いとみなす
  function autoQuality(real) {
    if (DBG.sim || IS_TEST || autoQ.level >= 2 || g.time < 4) return;
    autoQ.sum += real; autoQ.n++;
    if (autoQ.sum < 3) return;
    const slow = autoQ.sum / autoQ.n > AUTO_SLOW;
    autoQ.sum = autoQ.n = 0;
    if (!slow) return;
    autoQ.level++;
    autoQ.scale = autoQ.level === 1 ? 0.75 : 0.55;
    thin = Math.min(thin, autoQ.level === 1 ? 0.5 : 0.3);
    resize();
    thinScenery();
    addFeed(`動作が重いため画質を下げました（${autoQ.level}/2）`, 0, "#9fb4c8");
  }
  // 2 段目では森の木を減らす（地形を作り直したときにも呼ぶ）
  function thinScenery() {
    const sc = terrain && terrain.scenery;
    if (autoQ.level >= 2 && sc) sc.trees.count = Math.floor(sc.counts.trees * 0.35);
  }
  let HW = 0, HH = 0, HS = 1; // HUD の座標（小さい画面では HS 倍に縮めて描く）
  // タッチ操作を使うか（タッチの端末、または確認用の ?touch）
  let TOUCH = DBG.touch || window.matchMedia("(pointer: coarse)").matches;
  function resize() {
    DPR = window.devicePixelRatio || 1;
    CW = window.innerWidth; CH = window.innerHeight;
    // HUD の大きさ：画面に合わせて縮め、設定の「文字の大きさ」（opts.hud：0.85 / 1 / 1.2）をかける
    HS = clamp(Math.min(CW / 1100, CH / 620), 0.75, 1) * (opts.hud || 1); HW = CW / HS; HH = CH / HS;
    renderer.setPixelRatio((LOW ? Math.min(DPR, 1) * 0.8 : Math.min(DPR, TOUCH ? 1.5 : 2)) * autoQ.scale);
    renderer.setSize(CW, CH, false);
    camera.aspect = CW / CH; camera.updateProjectionMatrix();
    hudCanvas.width = CW * DPR; hudCanvas.height = CH * DPR;
    if (post) post.setSize(CW, CH);
  }
  let post = null;
  window.addEventListener("resize", resize);
  post = W3.makeBloom(renderer, scene, camera); // 光のにじみ（ブルーム）
  resize();
  const TX = W3.textures();

  // ------------------------------------------------------------ ミッションの空域（地形はミッションごと）
  let M = null, world = null, terrain = null;
  const groundAt = (x, y) => world.heightAt(x, y);
  // ミッションの時間帯（空・光・霞の色）にする
  function applyTime() {
    W3.setTime(DBG.time || M.time); // 確認用：?time=night などで変えられる
    scene.fog.color.copy(W3.ATM.fog);
    renderer.setClearColor(W3.ATM.fog);
    post.setThreshold(W3.ATM.bloom);
    // 機体に空を映り込ませる環境マップ（W3.makeEnv）は使わない：PMREM の作り方によっては機体が白く飛んだり黄色くなったりするため。
    // 陰影は半球の光と太陽の光だけでつける（?env で試せる）
    if (scene.environment) { scene.environment.dispose(); scene.environment = null; }
    if (Q.has("env")) scene.environment = W3.makeEnv(renderer);
  }
  function setMission(mission) {
    if (M === mission) return;
    M = mission;
    world = W3.makeWorld(M.missionNo, M.place); // 世界地図のその場所の海岸線から地形を作る
    if (terrain) { terrain.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); scene.remove(terrain); }
    if (clouds) { clouds.traverse(o => { if (o.material) o.material.dispose(); }); scene.remove(clouds); }
    applyTime(); // 雲の色も時間帯で変わるので、雲より先に
    clouds = W3.makeClouds(M.missionNo, LOW ? 10 : 26);
    scene.add(clouds);
    if (storms) { storms.traverse(o => { if (o.material) o.material.dispose(); }); scene.remove(storms); }
    storms = W3.makeStorms(M.storms || [], M.missionNo);
    scene.add(storms);
    terrain = new T.Group();
    const land = W3.makeTerrain(world, LOW ? 120 : 215, LOW ? 56 : 100, { near: scene.fog.near, far: scene.fog.far });
    terrain.add(land);
    terrain.water = land.water;
    // 森と町は、滑走路と地上の目標（置き直したあとの場所）の周りには置かない
    const keep = [{ x: M.base.x * W, y: M.base.y * H, r: 150 }];
    for (const [kind, , , x, y] of M.spawns.concat(...(M.events || []).map(e => e.spawn || []))) {
      if (!KIND[kind] || KIND[kind].type !== "ground") continue;
      const [px, py] = place("ground", x * W, y * H);
      keep.push({ x: px, y: py, r: KIND[kind].r + 35 });
    }
    const scenery = W3.makeScenery(world, M.missionNo, { x: M.base.x * W, y: M.base.y * H, ang: M.startAng }, keep); // 森・町・滑走路
    terrain.add(scenery);
    terrain.scenery = scenery;
    thinScenery();
    const bx = M.base.x * W, by = M.base.y * H;
    const bg = new T.BufferGeometry();
    bg.setAttribute("position", new T.Float32BufferAttribute([bx - 30, 1.5, by - 30, bx + 30, 1.5, by - 30, bx + 30, 1.5, by + 30, bx - 30, 1.5, by + 30], 3));
    terrain.add(new T.LineLoop(bg, new T.LineBasicMaterial({ color: COL.primary })));
    if (M.escort) { // 輸送機の道すじ（点線）と目的地の円
      const R = M.escort.route, last = R[R.length - 1], pts = [], rp = [];
      for (let i = 0; i <= 64; i++) { const a = i / 64 * TAU; pts.push(last[0] * W + Math.cos(a) * M.escort.r, 3, last[1] * H + Math.sin(a) * M.escort.r); }
      const dg = new T.BufferGeometry(); dg.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
      terrain.add(new T.Line(dg, new T.LineBasicMaterial({ color: 0x59e0a0 })));
      for (const [rx, ry] of R) rp.push(rx * W, M.escort.alt * AS, ry * H);
      const rg = new T.BufferGeometry(); rg.setAttribute("position", new T.Float32BufferAttribute(rp, 3));
      const rl = new T.Line(rg, new T.LineDashedMaterial({ color: 0x59e0a0, dashSize: 30, gapSize: 30, transparent: true, opacity: 0.45 }));
      rl.computeLineDistances(); terrain.add(rl);
    }
    if (M.defend) { // 守る場所（基地）の円
      const pts = [];
      for (let i = 0; i <= 64; i++) { const a = i / 64 * TAU; pts.push(M.defend.x * W + Math.cos(a) * M.defend.r, 3, M.defend.y * H + Math.sin(a) * M.defend.r); }
      const dg = new T.BufferGeometry(); dg.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
      terrain.add(new T.Line(dg, new T.LineBasicMaterial({ color: 0x59e0a0 })));
    }
    scene.add(terrain);
  }
  // 地上の物は陸に、艦艇は海に置き直す（ミッションごとに島の形が違うため）
  function place(type, x, y) {
    const ok = (px, py) => {
      if (px < 60 || py < 60 || px > W - 60 || py > H - 60) return false;
      const h = groundAt(px, py);
      return type === "ground" ? h > 90 : type === "naval" ? h === 0 && groundAt(px + 40, py) === 0 && groundAt(px - 40, py) === 0 : true;
    };
    if (type === "air" || ok(x, y)) return [x, y];
    for (let r = 40; r < 1400; r += 40) {
      for (let k = 0; k < 16; k++) {
        const a = k / 16 * TAU + r * 0.01, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (ok(px, py)) return [px, py];
      }
    }
    return [x, y];
  }

  // ------------------------------------------------------------ 分けたファイル（input.js・hud.js・mapdraw.js）と共有する変数
  //   getter で今の値を返す（あとで代わる変数も読めるように）。TOUCH だけは input.js から書き換える
  const C = {
    get ALT_MAX() { return ALT_MAX; },
    get CH() { return CH; },
    get CW() { return CW; },
    get DPR() { return DPR; },
    get FONT() { return FONT; },
    get GUN_BAND() { return GUN_BAND; },
    get H() { return H; },
    get HC() { return HC; },
    get HH() { return HH; },
    get HS() { return HS; },
    get HW() { return HW; },
    get JP() { return JP; },
    get KIND() { return KIND; },
    get LOAD() { return LOAD; },
    get M() { return M; },
    get ORDERS() { return ORDERS; },
    get OUT_LIMIT() { return OUT_LIMIT; },
    get Q() { return Q; },
    get ROLES() { return ROLES; },
    get SPECIALS() { return SPECIALS; },
    get STRAFE_ALT() { return STRAFE_ALT; },
    get TAU() { return TAU; },
    get TOUCH() { return TOUCH; },
    get W() { return W; },
    get W3() { return W3; },
    get ZOOM_SEC() { return ZOOM_SEC; },
    get bf() { return bf; },
    get bombImpact() { return bombImpact; },
    get clamp() { return clamp; },
    get ctx() { return ctx; },
    get dist() { return dist; },
    get esc() { return esc; },
    get escortLeft() { return escortLeft; },
    get fmtLonLat() { return fmtLonLat; },
    get fmtTime() { return fmtTime; },
    get g() { return g; },
    get groundAt() { return groundAt; },
    get last() { return last; },
    get mode() { return mode; },
    get opts() { return opts; },
    get place() { return place; },
    get renderAlt() { return renderAlt; },
    get resize() { return resize; },
    get routeLeft() { return routeLeft; },
    get store() { return store; },
    get storms() { return storms; },
    get toScreen() { return toScreen; },
    get view() { return view; },
    get world() { return world; },
    set TOUCH(v) { TOUCH = v; },
  };

  // ------------------------------------------------------------ 入力（input.js）
  const IN = window.SkyInput(C);
  const { keys, pressed, down, hit, pollPad, stick, touchUI, ACTIONS, keyOf, keyName, setBinds } = IN;

  // ------------------------------------------------------------ 3D の物体
  let dyn = null; // 1回の出撃ぶんの 3D 物体（出撃ごとに作り直す）

  function enemyMesh(e) {
    const col = e.primary ? COL.primary : COL.enemy;
    if (e.type === "air") {
      const kind = e.kind === "transport" ? "bomber" : e.kind === "bomber" || e.kind === "awacs" || e.kind === "attacker" || e.kind === "ace" ? e.kind : e.kind === "boss" ? "swift" : "fighter";
      const m = W3.makeAircraft(kind, col, e.primary ? 0x8a6a4a : 0x6d4a50);
      m.scale.setScalar(e.kind === "transport" ? 1.8 : kind === "bomber" ? 1.5 : kind === "awacs" ? 1.3 : (e.r / 12) * 0.95);
      e.mats = [m.edgeMat];
      return m;
    }
    const grp = W3.makeGroundObject(e.kind, col, e.type === "naval");
    e.mats = grp.mats; e.fills = grp.fills; if (grp.spins.length) e.spins = grp.spins;
    return grp;
  }

  // 敵の 3D（機体・艦艇・施設と航跡）
  function addEnemy3d(e, group) {
    e.mesh = enemyMesh(e);
    group.add(e.mesh);
    if (e.type === "air") {
      e.rib = new W3.Ribbon(COL.enemy, e.kind === "bomber" ? 7 : 5, Math.ceil(TRAIL_SEC / TRAIL_DT) + 4, { tail: TRAIL_SEC, fresh: 1.5, op: 0.75 });
      group.add(e.rib.mesh);
    }
  }
  function buildDyn() {
    if (dyn) {
      dyn.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      scene.remove(dyn.group);
    }
    const group = new T.Group();
    scene.add(group);
    const cap = Math.ceil(TRAIL_SEC / TRAIL_DT) + 4;
    const player = W3.makeAircraft({ swift: "swift", bastion: "bastion" }[g.p.planeId] || "fighter", COL.player, 0xc7d2df); // 選んだ機体の形
    const shadow = W3.makeDart(0x000000, 1.1);
    shadow.material.transparent = true; shadow.material.opacity = 0.55; shadow.children.forEach(c => (c.visible = false));
    const pRib = new W3.Ribbon(COL.player, 4.5, cap, { tail: TRAIL_SEC, fresh: 1.5 });
    const drop = W3.makeDropLine(0xe9fffb);
    group.add(player, shadow, pRib.mesh, drop);
    for (const a of g.allies) {
      a.mesh = a.escort ? W3.makeAircraft("bomber", COL.ally, 0xb9c4bb) : W3.makeAircraft("fighter", COL.ally, 0x8fa69a);
      if (a.escort) a.mesh.scale.setScalar(1.6);
      a.rib = new W3.Ribbon(COL.ally, a.escort ? 7 : 4, cap, { tail: TRAIL_SEC, fresh: 1.5, op: 0.8 });
      group.add(a.mesh, a.rib.mesh);
    }
    for (const e of g.enemies) addEnemy3d(e, group);
    // 弾（線）
    const BMAX = 700;
    const bGeo = new T.BufferGeometry();
    bGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(BMAX * 6), 3).setUsage(T.DynamicDrawUsage));
    bGeo.setAttribute("color", new T.BufferAttribute(new Float32Array(BMAX * 6), 3).setUsage(T.DynamicDrawUsage));
    const bullets = new T.LineSegments(bGeo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
    bullets.frustumCulled = false;
    // 爆発の火の粉（点）
    const PMAX = 1200;
    const pGeo = new T.BufferGeometry();
    pGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(PMAX * 3), 3).setUsage(T.DynamicDrawUsage));
    pGeo.setAttribute("color", new T.BufferAttribute(new Float32Array(PMAX * 3), 3).setUsage(T.DynamicDrawUsage));
    const sparks = new T.Points(pGeo, new T.PointsMaterial({ size: 7, vertexColors: true, map: TX.dot, transparent: true,
      blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
    sparks.frustumCulled = false;
    group.add(bullets, sparks);
    dyn = { group, player, shadow, pRib, drop, bullets, BMAX, sparks, PMAX, camPos: null, look: new T.Vector3() };
    fire.clear(); smoke.clear();
  }

  function addMissile(list, m, color) {
    m.trail = [];
    m.rib = new W3.Ribbon(color, 1.6, Math.ceil(MSL_SEC / TRAIL_DT) + 80, { tail: MSL_SEC, fresh: 0.6 });
    m.spr = W3.sprite(TX.dot, color, 0.008); // 噴射の光
    m.body = W3.makeMissile(); // 立体のミサイル（形は共有）
    dyn.group.add(m.rib.mesh, m.spr, m.body);
    list.push(m);
  }

  // ------------------------------------------------------------ ゲームの状態
  let g = null;          // 1回の出撃ぶんの状態
  let mode = "menu";     // menu / briefing / loadout / play / pause / ending / debrief
  let view = "chase";    // chase（後方追従）/ top（真上）

  function newGame() {
    // 練習飛行は、僚機なし・ミサイル 4 発同時の装備で飛ぶ（出撃準備の選択は使わない）
    const LO = M.training ? { ...LOAD, wingmen: 0, special: "4aam" } : LOAD;
    const sp = SPECIALS[LO.special], hg = hangar();
    const PS = M.training ? planeStats("vermilion") : planeStats(AIRCRAFT[Q.get("plane")] ? Q.get("plane") : hg.plane, hg.ups); // 確認用：?plane=swift などで機体を決める // 機体と強化の倍率（練習飛行は標準機）
    // 出撃の高さ：startAlt を基本に、出撃地点から前方 1.5 km の地面より 250 m 以上は上にする（山の中から始まらないように）
    let startZ = M.startAlt || ALT_START;
    for (let d = -200; d <= 1500; d += 100) startZ = Math.max(startZ, groundAt(M.base.x * W + Math.cos(M.startAng) * d, M.base.y * H + Math.sin(M.startAng) * d) + 250);
    const p = { name: PLAYER.callsign, x: M.base.x * W, y: M.base.y * H, ang: M.startAng, spd: 280, hp: 100, alive: true,
      z: startZ, vz: 0, gunCd: 0, mslCd: 0, missiles: (LO.special === "none" ? 50 : 30) + PS.missiles, special: LO.special, sp: Math.round(sp.count * PS.spCount),
      plane: PS.name, planeId: PS.id, spdMul: PS.speed, turnMul: PS.turn, armor: PS.armor, mslMul: PS.mslDmg,
      wing: 1, trail: [], bank: 0, rollT: -1, rollDir: 1, rollCd: 0, isPlayer: true, chaff: PS.chaff, chaffMax: PS.chaff, chaffCd: 0 };
    const allies = [];
    for (let i = 0; i < LO.wingmen; i++) {
      const side = i === 0 ? 1 : -1;
      allies.push({ name: ALLY_NAMES[i], slot: side, x: p.x - Math.cos(p.ang) * 120 + Math.sin(p.ang) * 90 * side,
        y: p.y - Math.sin(p.ang) * 120 - Math.cos(p.ang) * 90 * side, z: startZ + 60 * side, ang: p.ang, spd: 280, vz: 0, hp: 100,
        alive: true, bank: 0, spinT: -1, spinDir: 1, trail: [], track: [], gunCd: 0, mslCd: 4 + i * 2, tgt: null, retarget: 0 });
    }
    if (M.escort) { // 護衛する輸送機（僚機と同じ一覧に入れて、描画や航跡の処理を共有する）
      const E = M.escort, [sx, sy] = E.route[0], [nx2, ny2] = E.route[1];
      allies.push({ name: E.name, escort: true, x: sx * W, y: sy * H, z: E.alt, ang: Math.atan2((ny2 - sy) * H, (nx2 - sx) * W), spd: E.speed * DBG.escfast, vz: 0, // 確認用：&escfast で 6 倍速
        hp: E.hp, maxHp: E.hp, alive: true, bank: 0, spinT: -1, spinDir: 1, trail: [], track: [], wp: 1, arrived: false });
    }
    const enemies = M.spawns.map(makeEnemy);
    if (M.convoy) { // 船団：航路の最初の点から、間をあけて一列に並べる
      const C = M.convoy, R = C.route, a0 = Math.atan2((R[1][1] - R[0][1]) * H, (R[1][0] - R[0][0]) * W);
      C.members.forEach((name, i) => {
        const e = enemies.find(o => o.name === name);
        if (!e) return;
        e.route = R; e.wp = 1; e.ang = a0; e.speed = C.speed * DBG.escfast; // 確認用：&escfast で 6 倍速
        e.x = R[0][0] * W - Math.cos(a0) * C.gap * i; e.y = R[0][1] * H - Math.sin(a0) * C.gap * i;
        e.home = { x: e.x, y: e.y };
      });
      // 護衛：輸送機のそばについて飛び、近くに味方が来たら襲ってくる
      (C.guards || []).forEach((name, i) => {
        const e = enemies.find(o => o.name === name), lead = enemies.find(o => o.name === C.members[0]);
        if (!e || !lead) return;
        e.guard = lead; e.slot = i; e.x = lead.x - Math.cos(a0) * 120 + Math.sin(a0) * (i % 2 ? 140 : -140); e.y = lead.y - Math.sin(a0) * 120 - Math.cos(a0) * (i % 2 ? 140 : -140);
        e.z = lead.z + 150; e.ang = a0; e.home = { x: e.x, y: e.y };
      });
    }
    // 2 機一組：近くにいる同じ種類の戦闘機どうしを組ませる（後ろの機は左右から挟むように回り込む）
    const free = enemies.filter(e => (e.kind === "fighter" || e.kind === "ace" || e.kind === "attacker") && !e.guard && !e.route);
    for (let i = 0; i < free.length; i++) {
      const a = free[i];
      if (a.lead || a.mate) continue;
      const b = free.slice(i + 1).find(o => !o.lead && !o.mate && o.kind === a.kind && Math.hypot(o.x - a.x, o.y - a.y) < 700);
      if (b) { b.lead = a; a.mate = b; b.side = Math.random() < 0.5 ? 1 : -1; }
    }
    for (const a of allies) a.track.push([a.x / W, a.y / H, 0, a.z]);
    return { p, allies, friends: [p, ...allies], enemies, bullets: [], eBullets: [], missiles: [], eMissiles: [], bombs: [], flak: [], chaffs: [],
      parts: [], rings: [], feed: [], wpn: 0, mlocks: [], mlockT: 0, radio: [], fired: {}, tacN: {},
      time: 0, shots: 0, hits: 0, lock: null, lockT: 0, locked: false, shake: 0,
      hurt: 0, alertCd: 0, alert: false, endT: 0, result: null, reason: null, out: false, outT: 0, warnCd: 0,
      path: [[p.x / W, p.y / H, 0, p.z]], pathT: 0, clock: 0, trailT: 0, ghosts: [], debris: [] };
  }
  // 敵を 1 つ作る。spawn は missions.js の [種類, 名前, 得点, x, y, 主目標か]
  function makeEnemy([kind, name, pts, nx, ny, primary]) {
      const k = KIND[kind];
      const [x, y] = place(k.type, nx * W, ny * H);
      const e = { kind, ...k, name, pts, primary: !!primary, x, y, home: { x, y },
        ang: kind === "bomber" ? Math.atan2(M.base.y * H - y, M.base.x * W - x) : Math.random() * TAU,
        hp: k.hp, maxHp: k.hp, dead: false, killedAt: 0, by: null, gunCd: Math.random() * 2,
        mslCd: 2 + Math.random() * 3, flakCd: Math.random() * 2, engaged: false, flash: 0, bank: 0, spinT: -1, spinDir: 1, trail: [],
        z: START_ALT[kind] ? START_ALT[kind]() : 0 };
      e.track = [[x / W, y / H, 0, e.z]];
      return e;
  }

  // ------------------------------------------------------------ 演出
  // 弾が当たった所に散る火花（ang は弾の向き。火花は少し前に飛ぶ）
  // チャフをまく：o の後ろに銀色の雲を出し、o を狙っているミサイル（list の中）の多くを雲のほうへそらす
  const CHAFF_CD = 1.0, CHAFF_R = 1500, CHAFF_P = 0.8, CHAFF_P_ENEMY = 0.6; // そらす確率（自機 0.8・敵 0.6）
  function dropChaff(o, list) {
    const pr = o.isPlayer ? CHAFF_P : CHAFF_P_ENEMY;
    const c = { x: o.x - Math.cos(o.ang) * 25, y: o.y - Math.sin(o.ang) * 25, z: o.z, vx: Math.cos(o.ang) * (o.spd || o.speed || 0) * 0.4, vy: Math.sin(o.ang) * (o.spd || o.speed || 0) * 0.4,
      t: 2.5, alive: true, dead: false, isChaff: true, type: "air" };
    g.chaffs.push(c);
    g.chaffN = g.chaffN || { p: 0, e: 0 }; g.chaffN[o.isPlayer ? "p" : "e"]++;
    for (const m of list) if (m.target === o && Math.hypot(m.x - o.x, m.y - o.y) < CHAFF_R && Math.random() < pr) m.target = c;
    if (g.parts.length < 900) for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, sp = 40 + Math.random() * 120;
      g.parts.push({ x: c.x, y: c.y, z: c.z, vx: c.vx + Math.cos(a) * sp, vy: c.vy + Math.sin(a) * sp, vz: (Math.random() - 0.2) * 500,
        life: 0.9 + Math.random() * 1.1, max: 2, c: Math.random() < 0.5 ? [0.9, 0.95, 1] : [1, 0.85, 0.55] });
    }
    if (o.isPlayer) S.chaff();
  }
  function hitSparks(x, y, alt, ang) {
    if (g.parts.length > 900) return;
    for (let i = 0; i < 7; i++) {
      const a = ang + (Math.random() - 0.5) * 2.2, s = 60 + Math.random() * 160;
      g.parts.push({ x, y, z: alt, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 900,
        life: 0.15 + Math.random() * 0.25, max: 0.4, c: Math.random() < 0.6 ? [1, 0.9, 0.55] : [1, 0.55, 0.2] });
    }
  }
  function explode(x, y, alt, big) {
    const n = big ? 70 : 32;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, el = (Math.random() - 0.3) * 1.4, s = (big ? 220 : 140) * (0.3 + Math.random());
      g.parts.push({ x, y, z: alt, vx: Math.cos(a) * Math.cos(el) * s, vy: Math.sin(a) * Math.cos(el) * s, vz: Math.sin(el) * s * 8,
        life: 0.5 + Math.random() * 0.8, max: 1.3, c: Math.random() < 0.5 ? [1, 0.7, 0.28] : [1, 0.35, 0.25] });
    }
    ring(x, y, alt, big ? 220 : 110, big ? 1.1 : 0.7);
    const Y = alt * AS, k = big ? 1.6 : 1, rnd = r => (Math.random() - 0.5) * r;
    for (let i = 0; i < (big ? 16 : 9); i++) { // 火の玉
      fire.add({ x: x + rnd(20 * k), y: Y + rnd(14 * k), z: y + rnd(20 * k), vx: rnd(70 * k), vy: rnd(50 * k) + 10, vz: rnd(70 * k),
        life: 0.45 + Math.random() * 0.5, s0: 18 * k, s1: 75 * k, c: [1, 0.5 + Math.random() * 0.25, 0.18], drag: 2.5 });
    }
    for (let i = 0; i < (big ? 14 : 7); i++) { // 煙（火の玉のあとに残る）
      const gray = 0.13 + Math.random() * 0.08;
      smoke.add({ x: x + rnd(30 * k), y: Y + rnd(16 * k), z: y + rnd(30 * k), vx: rnd(40 * k) + 5, vy: 6 + Math.random() * 10, vz: rnd(40 * k),
        life: 3 + Math.random() * 2.5, s0: 25 * k, s1: (120 + Math.random() * 60) * k, c: [gray, gray, gray * 1.08], a: 0.75, drag: 0.8 });
    }
    flashes.flash(x, Y + 10, y, big ? 9 : 5, big ? 0.6 : 0.35);
    const gz = groundAt(x, y);
    if (alt - gz < 40) { // 地面・海面での爆発
      if (gz <= 0) { // 海：白い水柱と、広がる波紋
        for (let i = 0; i < (big ? 18 : 10); i++)
          smoke.add({ x: x + rnd(14 * k), y: 0.5, z: y + rnd(14 * k), vx: rnd(10), vy: 30 + Math.random() * 45 * k, vz: rnd(10), life: 1.2 + Math.random() * 0.8,
            s0: 8 * k, s1: 40 * k, c: [0.85, 0.9, 0.95], a: 0.7, drag: 1.6 });
        flatRing(x, y, 0.4, big ? 260 : 150, 2.2, 0.5);
      } else if (big) scorch(x, y, gz, 30 + Math.random() * 25); // 陸：焦げ跡が残る
    }
    if (big) flatRing(x, y, alt * AS, 0, 0.35, 0.35, true); // 衝撃波の輪（すぐに広がって消える）
    const near = 1 - Math.min(1, Math.hypot(x - g.p.x, y - g.p.y, (alt - g.p.z) * 0.5) / 900); // 近い爆発ほど強く揺れる
    g.shake = Math.max(g.shake, (big ? 10 : 5) * near);
    spatial(x, y, () => S.boom(big));
  }
  // 場所のある効果音：自機から見て右なら右から、遠いほど小さく鳴らす（自機の向きで左右を決める）
  function spatial(x, y, fn) {
    const p = g.p, dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
    if (d < 60) { fn(); return; }
    const pan = clamp((dx * -Math.sin(p.ang) + dy * Math.cos(p.ang)) / d, -1, 1) * 0.85 * Math.min(1, d / 300);
    Debrief.sfx.at(pan, clamp(1 / (1 + d / 700), 0.06, 1), fn);
  }
  // エンジン音（自機）：速いほど高く、アフターバーナーの音が強くなる。出撃中だけ鳴らす
  const engine = (() => {
    let nodes = null;
    function make(c) {
      const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g0 = c.createGain();
      const n = c.createBufferSource(), nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      n.buffer = nb; n.loop = true;
      const nf = c.createBiquadFilter(), ng = c.createGain();
      o.type = "sawtooth"; o2.type = "triangle"; f.type = "lowpass"; f.Q.value = 2; nf.type = "bandpass"; nf.Q.value = 0.7;
      g0.gain.value = 0; ng.gain.value = 0.5;
      o.connect(f); o2.connect(f); n.connect(nf).connect(ng).connect(f); f.connect(g0).connect(c.destination);
      o.start(); o2.start(); n.start();
      return { o, o2, f, g0, nf, ng };
    }
    return {
      update(on, spd, dt) {
        const c = Debrief.sfx.ctx;
        if (!c || (!on && !nodes)) return;
        if (!nodes) nodes = make(c);
        const k = clamp((spd - 180) / 280, 0, 1), t = c.currentTime;
        nodes.o.frequency.setTargetAtTime(48 + 70 * k, t, 0.15); nodes.o2.frequency.setTargetAtTime(96 + 140 * k, t, 0.15);
        nodes.f.frequency.setTargetAtTime(260 + 900 * k, t, 0.15); nodes.nf.frequency.setTargetAtTime(500 + 1500 * k, t, 0.2);
        nodes.ng.gain.setTargetAtTime(0.3 + 0.9 * k, t, 0.2);
        nodes.g0.gain.setTargetAtTime(on ? (0.035 + 0.03 * k) * opts.sfx : 0, t, on ? 0.3 : 0.08);
      },
    };
  })();
  // 破片：撃墜・撃破したときに飛び散り、煙を引きながら落ちる（形と材質は共有）
  const DEBRIS_GEO = [new T.BoxGeometry(3, 0.4, 2), new T.BoxGeometry(1.6, 1.2, 1.2), new T.TetrahedronGeometry(1.4)];
  const DEBRIS_MAT = new T.MeshLambertMaterial({ color: 0x2a2826 });
  function addDebris(x, y, alt, n, ang, spd) {
    if (LOW) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const mesh = new T.Mesh(DEBRIS_GEO[i % DEBRIS_GEO.length], DEBRIS_MAT);
      const a = Math.random() * TAU, v = 60 + Math.random() * 120, carry = ang != null ? 0.5 : 0; // 空の機体の破片は進んでいた向きにも流れる
      const d = { x, y, z: alt, vx: Math.cos(a) * v + (ang != null ? Math.cos(ang) * spd * carry : 0), vy: Math.sin(a) * v + (ang != null ? Math.sin(ang) * spd * carry : 0),
        vz: 40 + Math.random() * 140, rx: (Math.random() - 0.5) * 12, rz: (Math.random() - 0.5) * 12, life: 2.5 + Math.random() * 1.5, emit: 0, mesh, hot: Math.random() < 0.6 };
      mesh.scale.setScalar(0.8 + Math.random() * 1.2);
      dyn.group.add(mesh); g.debris.push(d);
    }
  }
  function updateDebris(dt) {
    for (const d of g.debris) {
      d.life -= dt; d.vz -= 260 * dt; d.vx *= 1 - 0.6 * dt; d.vy *= 1 - 0.6 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const gz = groundAt(d.x, d.y);
      if (d.z <= gz) { d.z = gz; d.life = Math.min(d.life, 0); }
      d.mesh.position.set(d.x, d.z * AS, d.y); d.mesh.rotation.x += d.rx * dt; d.mesh.rotation.z += d.rz * dt;
      d.emit += dt;
      while (d.emit > 0.05) { // 煙の尾（燃えている破片は火も）
        d.emit -= 0.05;
        smoke.add({ x: d.x, y: d.z * AS, z: d.y, life: 1.4, s0: 3, s1: 14, c: [0.16, 0.15, 0.15], a: 0.5 });
        if (d.hot) fire.add({ x: d.x, y: d.z * AS, z: d.y, life: 0.25, s0: 3, s1: 1, c: [1, 0.55, 0.2], a: 0.8 });
      }
    }
    prune(g.debris, d => { if (d.life > 0) return true; dyn.group.remove(d.mesh); return false; });
  }
  // 機銃の着弾：海は白い水しぶき、陸は茶色い土ぼこり
  function bulletImpact(x, y) {
    const gz = groundAt(x, y), Y = gz * AS, sea = gz <= 0, c = sea ? [0.88, 0.93, 1] : [0.45, 0.38, 0.28];
    for (let i = 0; i < (LOW ? 2 : 4); i++)
      smoke.add({ x: x + (Math.random() - 0.5) * 4, y: Y + 0.5, z: y + (Math.random() - 0.5) * 4, vx: (Math.random() - 0.5) * 8, vy: 10 + Math.random() * (sea ? 22 : 12), vz: (Math.random() - 0.5) * 8,
        life: sea ? 0.9 : 1.6, s0: 3, s1: sea ? 9 : 14, c, a: sea ? 0.7 : 0.55, drag: 1.2 });
  }
  // 艦艇の航跡：動いた距離に応じて、船尾から白い泡を左右に広がるように出す（V 字の波）。船首にも白い波
  const SHIP_LEN = { carrier: 140, ship: 76, frigate: 64, cargo: 88 };
  function shipWake(e, dt) {
    const mx = e.x - (e.wx ?? e.x), my = e.y - (e.wy ?? e.y), moved = Math.hypot(mx, my);
    e.wx = e.x; e.wy = e.y;
    if (moved < 0.01 || e.dead) return;
    e.wakeD = (e.wakeD || 0) + moved;
    const L = (SHIP_LEN[e.kind] || 70) * 1.25 / 2, c = Math.cos(e.ang), sn = Math.sin(e.ang), step = LOW ? 7 : 3.5;
    while (e.wakeD > step) {
      e.wakeD -= step;
      for (const side of [-1, 1]) {
        smoke.add({ x: e.x - c * L - sn * side * 4, y: 0.6, z: e.y - sn * L + c * side * 4, vx: -sn * side * 7 - c * 3, vz: c * side * 7 - sn * 3,
          life: 9, s0: 14, s1: 60, c: [0.92, 0.96, 1], a: 0.55, drag: 0.15 });
        smoke.add({ x: e.x + c * L * 0.95, y: 0.6, z: e.y + sn * L * 0.95, vx: -sn * side * 6, vz: c * side * 6, life: 2, s0: 8, s1: 22, c: [0.94, 0.97, 1], a: 0.55 }); // 船首の波
      }
    }
  }
  // 落ちていく機体（撃墜されたとき）
  function startFall(o, speed) {
    o.fall = { vx: Math.cos(o.ang) * speed * 0.8, vy: Math.sin(o.ang) * speed * 0.8, vz: -40, spin: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3), emit: 0 };
  }
  // 平たい輪（海の波紋・衝撃波）。up=true のときはカメラの方を向く輪
  function flatRing(x, y, Y, r, max, op, up) {
    const mesh = up ? W3.sprite(TX.ring, 0xffffff, 1, { additive: true, depthTest: true, attenuate: true })
      : new T.Mesh(new T.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xe8f4ff, transparent: true, depthWrite: false }));
    mesh.position.set(x, Y, y);
    dyn.group.add(mesh);
    g.rings.push({ spr: mesh, t: 0, max, r: r || 260, op, flat: !up });
  }
  // 焦げ跡（地面に残る黒い円。古いものから消す）
  function scorch(x, y, gz, r) {
    const m = new T.Mesh(new T.CircleGeometry(r, 20).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ color: 0x0b0908, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(x, gz * AS + 0.6, y);
    dyn.group.add(m);
    g.scorches = g.scorches || [];
    g.scorches.push(m);
    if (g.scorches.length > 40) { const o = g.scorches.shift(); dyn.group.remove(o); o.geometry.dispose(); o.material.dispose(); }
  }
  function ring(x, y, alt, r, max) {
    const spr = W3.sprite(TX.flash, 0xffffff, 1, { additive: true, depthTest: true, attenuate: true });
    spr.position.set(x, alt * AS, y);
    dyn.group.add(spr);
    g.rings.push({ spr, t: 0, max, r });
  }
  function puff(x, y, alt, age = 0) { // 高射砲の炸裂：灰色の煙が残る
    for (let i = 0; i < 4; i++) {
      smoke.add({ x: x + (Math.random() - 0.5) * 30, y: alt * AS + (Math.random() - 0.5) * 12, z: y + (Math.random() - 0.5) * 30, vx: 4, vy: 2,
        life: 3.2, t: age, s0: 30, s1: 95, c: [0.34, 0.33, 0.36], a: 0.8, drag: 1 });
    }
    fire.add({ x, y: alt * AS, z: y, life: 0.25, t: age, s0: 30, s1: 60, c: [1, 0.65, 0.3] });
  }
  // 配列から要らない物を取り除く（新しい配列を作らず、その場で詰める）
  function prune(arr, keep) { let j = 0; for (let i = 0; i < arr.length; i++) if (keep(arr[i])) arr[j++] = arr[i]; arr.length = j; return arr; }
  function addFeed(text, pts, color) { g.feed.unshift({ text, pts, t: 0, color }); if (g.feed.length > 5) g.feed.pop(); }

  // 表示する高さ（m）。地上・海上の物は地面の高さ
  function renderAlt(o) { return o.type && o.type !== "air" ? groundAt(o.x, o.y) : o.z; }

  // by: "player" / "ally"
  // 守られている（missions.js の shields で、まだ壊れていない弱点がある）か
  const shielded = e => window.Rules.isShielded(M.shields, e, g.enemies);
  function damageEnemy(e, dmg, by = "player") {
    if (e.dead) return;
    if (shielded(e)) { e.flash = 0.05; if (by === "player") aw("shielded", { cd: 25 }); return; } // 弱点が残っている間は効かない
    e.hp -= dmg; e.flash = 0.08;
    if (by === "player") S.hit();
    if (e.hp <= 0) {
      e.dead = true; e.killedAt = g.time; e.by = by;
      explode(e.x, e.y, renderAlt(e), e.type !== "air" || e.primary);
      if (e.type === "air") startFall(e, e.speed); else e.burnUntil = g.time + 25; // 空の敵は煙を引いて落ち、地上の目標は燃え続ける
      addDebris(e.x, e.y, renderAlt(e), e.type === "air" ? 6 : 8, e.type === "air" ? e.ang : null, e.type === "air" ? e.speed : 0);
      const verb = e.type === "air" ? "撃墜" : e.type === "naval" ? "撃沈" : "撃破";
      addFeed(by === "player" ? `${verb}  ${e.name}` : `${verb}  ${e.name}（僚機）`, e.pts, by === "player" ? null : HC.green);
      // 撃墜カメラ：自分で落とした敵へ一瞬カメラを向ける（主目標とエースは少しスローにする）
      if (by === "player" && opts.killcam && mode === "play") g.kc = { e, t: 0, slow: e.primary || e.kind === "ace" || e.kind === "boss" };
      if (by === "player") buzz(e.primary ? [30, 40, 60] : 20);
      if (by === "player" && (e.kind === "ace" || e.kind === "boss")) aw("ace", { cd: 20 });
      else if (e.primary && mode === "play" && g.enemies.some(o => o.primary && !o.dead)) aw("primary", { cd: 8 });
    }
  }
  function damageFriend(f, dmg, src) {
    if (!f.alive || mode !== "play") return;
    dmg *= DF().dmg; // 難易度
    if (f.isPlayer) dmg /= f.armor || 1; // 機体の装甲
    if (f.isPlayer && SIM > 1) { g.dmgBy = g.dmgBy || {}; g.dmgBy[src] = Math.round((g.dmgBy[src] || 0) + dmg); } // 確認用：何で傷ついたか
    f.hp -= dmg;
    if (f.isPlayer) { g.hurt = 0.25; g.shake = Math.max(g.shake, 4); S.hurt(); buzz(35); }
    if (f.hp <= 0) {
      f.hp = 0; f.alive = false; explode(f.x, f.y, f.z, true);
      startFall(f, f.spd);
      addDebris(f.x, f.y, f.z, 6, f.ang, f.spd);
      if (f.isPlayer) endMission("failed", "SHOT DOWN");
      else if (f.escort) { addFeed(`${f.name} が撃墜された`, 0, HC.red); endMission("failed", M.escort.lost || "TRANSPORT LOST"); }
      else { addFeed(`僚機 ${f.name} が撃墜された`, 0, HC.red); aw("allyLost", { cd: 20 }); }
    }
  }

  function endMission(result, reason) {
    if (mode !== "play") return;
    mode = "ending"; g.result = result; g.reason = reason; g.endT = 0;
    const endLine = { "BASE DEFENDED": "defended", "ALL PRIMARY TARGETS DESTROYED": "success", "TRANSPORT ARRIVED": "escortOk", "PILOT RESCUED": "rescueOk", "SHOT DOWN": "shotDown", "CRASHED": "crashed" }[reason];
    if (endLine) aw(endLine, { urgent: true });
    if (SIM > 1) console.log("END", M.id, result, reason, "t=" + g.time.toFixed(1), "hp=" + Math.round(g.p.hp),
      "killed=" + g.enemies.filter(e => e.dead).map(e => e.name + "(" + e.by + ")").join(","), "allies=" + g.allies.map(a => a.alive ? a.hp : "LOST").join("/"), "dmg=" + Object.entries(g.dmgBy || {}).map(([k, v]) => k + ":" + v).join(","), "chaff=" + (g.chaffN ? g.chaffN.p + "/" + g.chaffN.e : "0/0"));
    if (result === "success") sfx.rank(); else sfx.fail();
  }

  // 一番近い味方（自機か僚機）
  function nearestFriend(e) {
    let best = g.p, bd = Infinity;
    for (const f of g.friends) {
      if (!f.alive) continue;
      const d = dist(e, f) * (f.isPlayer ? 0.85 : f.escort ? 0.6 : 1); // 少しだけ自機を狙いやすい。輸送機はもっと狙われる
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  // ------------------------------------------------------------ 更新
  function update(dt) {
    const p = g.p;
    if (mode === "play") {
      g.time += dt;
      // 飛行記録（リザルト画面の 3D リプレイで再生する）
      g.pathT += dt;
      if (g.pathT >= PATH_DT) {
        g.pathT -= PATH_DT;
        g.path.push([clamp(p.x / W, 0, 1), clamp(p.y / H, 0, 1), rollOf(p), p.z]);
        for (const o of g.enemies) if (o.type === "air" && !o.dead) o.track.push([clamp(o.x / W, 0, 1), clamp(o.y / H, 0, 1), rollOf(o), o.z]);
        for (const o of g.allies) if (o.alive) o.track.push([clamp(o.x / W, 0, 1), clamp(o.y / H, 0, 1), rollOf(o), o.z]);
      }
    }
    if (mode === "ending") { g.endT += dt; if (g.endT > Math.max(3.2, Math.min(7, g.radio.length ? g.radio[0].dur + 0.3 : 0))) toDebrief(); } // AWACS の最後の台詞を聞き終えてから
    g.clock += dt;
    g.trailT += dt;
    const sampleTrail = g.trailT >= TRAIL_DT;
    if (sampleTrail) g.trailT -= TRAIL_DT;

    // ---------- 自機
    if (p.alive) {
      const control = mode === "play";
      const turnRate = (3.2 - ((p.spd - 180) / 240) * 1.2) * (1 - 0.3 * (g.ice || 0)); // 氷がつくと曲がりにくい
      const turnDir = control ? clamp((down("ArrowRight", "d") ? 1 : 0) - (down("ArrowLeft", "a") ? 1 : 0) + clamp(stick.x * opts.sens, -1, 1), -1, 1) : 0;
      p.ang += turnDir * turnRate * p.turnMul * dt;
      p.bank += (turnDir * 1.15 - p.bank) * Math.min(1, dt * 4); // 旋回すると機体が傾く
      p.rollCd -= dt;
      if (control && hit("c") && p.rollT < 0 && p.rollCd <= 0) { p.rollT = g.clock; p.rollDir = Math.sign(turnDir) || 1; p.rollCd = 2; }
      if (p.rollT >= 0 && g.clock - p.rollT >= ROLL_SEC) p.rollT = -1;
      if (control && down("ArrowUp")) p.spd = Math.min(420 * p.spdMul, p.spd + 220 * dt);
      else if (control && down("ArrowDown")) p.spd = Math.max(180, p.spd - 220 * dt);
      else p.spd += (280 * p.spdMul - p.spd) * Math.min(1, dt * 0.8);
      const sy = clamp(stick.y * opts.sens, -1, 1) * (opts.invert ? -1 : 1);
      const wantVz = !control ? 0 : down("w") ? CLIMB : down("s") ? -CLIMB : -sy * CLIMB; // スティックは上で上昇（設定で反転）
      p.vz += (wantVz - p.vz) * Math.min(1, dt * 4);
      p.z = Math.min(ALT_MAX, p.z + p.vz * dt);
      if (p.z >= ALT_MAX) p.vz = Math.min(0, p.vz);
      p.spd = clamp(p.spd - p.vz * (p.vz > 0 ? 0.12 : 0.15) * dt, 180, 460 * p.spdMul - 130 * (g.ice || 0)); // 氷がつくと最高速度が落ちる
      p.x += Math.cos(p.ang) * p.spd * dt;
      p.y += Math.sin(p.ang) * p.spd * dt;
      // 墜落判定：地面（山）や海面にぶつかったら失敗
      if (p.z <= groundAt(p.x, p.y) && mode === "play") {
        p.z = Math.max(0, groundAt(p.x, p.y)); p.hp = 0; p.alive = false; explode(p.x, p.y, p.z, true); endMission("failed", "CRASHED");
      }
      // 作戦空域の外：OUT_LIMIT 秒たつと失敗（戻れば取り消し）
      g.out = p.x < 0 || p.y < 0 || p.x > W || p.y > H;
      if (g.out && mode === "play") {
        g.outT += dt; g.warnCd -= dt;
        if (g.warnCd <= 0) { S.warn(); g.warnCd = 0.5; }
        if (g.outT >= OUT_LIMIT) endMission("failed", "LEFT MISSION AREA");
      } else g.outT = 0;
      if (sampleTrail) p.trail.push([p.x, p.y, p.z, rollOf(p), g.clock]);

      // 機銃
      p.gunCd -= dt;
      if (control && down(" ", "z") && p.gunCd <= 0) {
        p.gunCd = 1 / 12; p.wing *= -1; g.shots++;
        fireGun(p, true);
        S.gun();
      }

      // 武器の切り替え（E）
      if (hit("f")) nextOrder();
      // チャフ（Q）：自分を狙うミサイルをそらす
      p.chaffCd -= dt;
      if (control && hit("q")) {
        if (p.chaff > 0 && p.chaffCd <= 0) { p.chaff--; p.chaffCd = CHAFF_CD; dropChaff(p, g.eMissiles); }
        else if (p.chaff <= 0) { g.emptyChaff = 1.2; S.empty(); }
      }
      if (control && hit("e") && p.special !== "none" && p.sp > 0) { g.wpn = 1 - g.wpn; g.lock = null; g.mlocks = []; S.click(); }
      const spKind = g.wpn === 1 && p.sp > 0 ? p.special : "msl";

      // ロックオン
      const range0 = spKind === "laam" ? 2600 : spKind === "4aam" ? 1400 : 1150;
      const range = g.radarOff > 0 ? 0 : range0 * (g.inCloud > 0.12 ? CLOUD_LOCK : 1); // 雲の中ではロックオン距離が短い。レーダーが止まるとロックできない
      g.lockRange = range; g.lockShort = range < range0;
      const cone = spKind === "laam" ? 0.45 : spKind === "4aam" ? 0.75 : 0.6;
      const airOnly = spKind === "laam" || spKind === "4aam";
      const candidates = [];
      for (const e of g.enemies) {
        if (e.dead || (airOnly && e.type !== "air")) continue;
        const d = dist(p, e); if (d > range) continue;
        if (e.type === "air" && d > range * CLOUD_LOCK && clouds.density(e.x, e.y, e.z) > 0.12) continue; // 相手が雲の中でも、近くないとロックできない
        if (e.type === "air" && Math.abs(e.z - p.z) > 2000) continue; // 高度差が大きすぎるとロックできない
        const da = Math.abs(angDiff(p.ang, Math.atan2(e.y - p.y, e.x - p.x)));
        if (da > cone) continue;
        candidates.push({ e, s: d * (1 + da * 2) * (shielded(e) ? 4 : 1) }); // 守られている目標は後回し
      }
      candidates.sort((a, b) => a.s - b.s);
      if (spKind === "4aam") {
        // 4AAM：0.25 秒ごとに 1 機ずつロックを増やす（最大 4）
        g.mlocks = g.mlocks.filter(e => candidates.some(c => c.e === e));
        g.mlockT += dt;
        if (g.mlockT > 0.25 && g.mlocks.length < Math.min(4, p.sp)) {
          const next = candidates.find(c => !g.mlocks.includes(c.e));
          if (next) { g.mlocks.push(next.e); S.lock(); }
          g.mlockT = 0;
        }
        g.lock = null; g.locked = false;
      } else if (spKind === "bomb") {
        g.lock = null; g.locked = false; g.mlocks = [];
      } else {
        g.mlocks = [];
        const best = candidates.length ? candidates[0].e : null;
        if (best !== g.lock) { g.lock = best; g.lockT = 0; g.locked = false; }
        else if (best) { g.lockT += dt; if (!g.locked && g.lockT > (spKind === "laam" ? 0.5 : 0.35)) { g.locked = true; S.lock(); } }
      }

      // 発射（X）
      p.mslCd -= dt;
      if (control && hit("x") && p.mslCd <= 0) {
        const launch = (ang, target, extra) => {
          const m = Object.assign({ x: p.x, y: p.y, z: p.z, ang, spd: p.spd, target, life: 4, dmg: 55, turn: 3.6, max: 700, by: "player" }, extra);
          m.dmg *= p.mslMul; // 格納庫の強化
          addMissile(g.missiles, m, COL.pMsl);
        };
        if (spKind === "msl" && p.missiles <= 0) { g.empty = 1.2; S.empty(); p.mslCd = 0.3; } // 弾切れ
        else if (spKind === "msl" && p.missiles > 0) {
          p.missiles--; p.mslCd = 0.35; g.shots++;
          launch(p.ang, g.locked ? g.lock : null);
          S.missile();
        } else if (spKind === "laam") {
          p.sp--; p.mslCd = 0.8; g.shots++;
          launch(p.ang, g.locked ? g.lock : null, { life: 6, dmg: 80, turn: 3.0, max: 900 });
          S.missile();
        } else if (spKind === "4aam") {
          const tgts = g.mlocks.length ? g.mlocks.slice(0, p.sp) : [null];
          tgts.forEach((t, i) => { p.sp--; g.shots++; launch(p.ang + (i - (tgts.length - 1) / 2) * 0.25, t, { life: 4.5, turn: 3.4, max: 720 }); });
          p.mslCd = 1.5; g.mlocks = []; S.missile();
        } else if (spKind === "bomb") {
          p.sp--; p.mslCd = 0.3; g.shots++;
          const spr = W3.sprite(TX.dot, 0xffd27a, 0.01);
          dyn.group.add(spr);
          g.bombs.push({ x: p.x, y: p.y, z: p.z, vx: Math.cos(p.ang) * p.spd * 0.9, vy: Math.sin(p.ang) * p.spd * 0.9, vz: Math.min(0, p.vz), spr });
          S.bomb();
        }
        if (g.wpn === 1 && p.sp <= 0) { g.wpn = 0; g.mlocks = []; }
      }
    }

    // ---------- 僚機
    for (const a of g.allies) if (a.alive) (a.escort ? updateEscort : updateAlly)(a, dt, sampleTrail);

    // ---------- 敵
    g.alert = false;
    for (const e of g.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt);
      const prevAng = e.ang;
      const f = nearestFriend(e);
      const d = f.alive ? dist(e, f) : Infinity;
      const toF = Math.atan2(f.y - e.y, f.x - e.x);
      const myAlt = renderAlt(e);
      if (e.type === "air") {
        if (d < 1300) e.engaged = true;
        if (e.kind === "awacs" || e.kind === "drone") { // 早期警戒機は近づかれると逃げる。標的機は同じ所を回り続ける
          e.ang = turnTo(e.ang, d < 900 && e.kind === "awacs" ? toF + Math.PI : Math.atan2(e.home.y - e.y, e.home.x - e.x) + 1.2, e.turn * dt);
        } else if (e.kind === "bomber") {
          // 爆撃機：基地へまっすぐ向かう（少し蛇行）。後部機銃で近くの味方を撃つ
          const goal = M.defend || M.base;
          e.ang = turnTo(e.ang, Math.atan2(goal.y * H - e.y, goal.x * W - e.x) + 0.25 * Math.sin(g.time * 0.2 + e.home.y), e.turn * dt);
          if (d < e.range && Math.abs(e.z - f.z) < 600) {
            e.gunCd -= dt;
            if (e.gunCd <= 0) { e.gunCd = e.tail * DF().fire; fireAt(e, toF + (Math.random() - 0.5) * 0.08, 700, 3, f.z, e.z); }
          }
          if (M.defend && Math.hypot(e.x - goal.x * W, e.y - goal.y * H) < M.defend.r) endMission("failed", "BOMBERS REACHED THE BASE");
        } else if (e.route) { // 敵の輸送機：航路をたどって逃げる。主目標が最後の点に着いたら失敗
          const [wx, wy] = e.route[e.wp], tx = wx * W, ty = wy * H;
          if (Math.hypot(tx - e.x, ty - e.y) < 90) {
            if (e.wp < e.route.length - 1) e.wp++;
            else if (e.primary && mode === "play") endMission("failed", M.convoy.fail || "CONVOY ESCAPED");
          }
          e.ang = turnTo(e.ang, Math.atan2(ty - e.y, tx - e.x), Math.max(e.turn, e.speed / 120) * dt); // 速いときは大きく回りすぎないように
          e.z += clamp(M.convoy.alt - e.z, -60 * dt, 60 * dt);
        } else if (e.guard && !e.guard.dead && !(e.engaged && f.alive && d < 1600)) {
          // 護衛：輸送機の斜め後ろの持ち場へ。相手が遠くへ行ったら持ち場に戻る
          const gd = e.guard, side = e.slot % 2 ? 1 : -1, back = 110 + 90 * Math.floor(e.slot / 2);
          const sx = gd.x - Math.cos(gd.ang) * back - Math.sin(gd.ang) * 130 * side, sy = gd.y - Math.sin(gd.ang) * back + Math.cos(gd.ang) * 130 * side;
          const ds = Math.hypot(sx - e.x, sy - e.y);
          e.ang = turnTo(e.ang, ds > 60 ? Math.atan2(sy - e.y, sx - e.x) : gd.ang, e.turn * dt);
          e.z += clamp(gd.z + 120 * side - e.z, -150 * dt, 150 * dt);
          e.engaged = d < 1300; // 近くに来た相手には襲いかかる
          e.fspd = ds > 200 ? e.speed : clamp(gd.speed + ds * 0.6, gd.speed, e.speed); // 持ち場に近いほど輸送機の速さに合わせる
        } else if (e.engaged && f.alive) {
          fighterAI(e, f, d, dt); // 空戦（回り込み・切り返し・挟み撃ちなど）
        } else {
          e.ang += e.turn * 0.4 * dt; // 哨戒（円を描いて飛ぶ）
        }
        const spd = e.fspd || e.speed; e.fspd = 0;
        e.x += Math.cos(e.ang) * spd * dt;
        e.y += Math.sin(e.ang) * spd * dt;
        e.x = clamp(e.x, 0, W); e.y = clamp(e.y, 0, H);
        e.z = Math.max(e.z, groundAt(e.x, e.y) + 250); // 山にはぶつからない
        e.vz = (e.z - (e.pz != null ? e.pz : e.z)) / Math.max(dt, 1e-4); e.pz = e.z;
        const yr = angDiff(prevAng, e.ang) / Math.max(dt, 1e-4); // 旋回の強さに合わせて傾く
        e.bank += (clamp(yr / e.turn, -1, 1) * 1.25 - e.bank) * Math.min(1, dt * 3);
        if (e.spinT >= 0 && g.clock - e.spinT >= 1.5) e.spinT = -1;
        // ミサイルに狙われたらロールで逃げる（ロールの間はミサイルの追尾が鈍る）。エースと隊長機は必ず逃げ、少し間をあけてまた逃げる
        const sharp = e.kind === "ace" || e.kind === "boss";
        e.rollCd = (e.rollCd || 0) - dt;
        if (e.kind !== "bomber" && e.spinT < 0 && e.rollCd <= 0 && g.missiles.some(m => m.target === e && Math.hypot(m.x - e.x, m.y - e.y) < (sharp ? 800 : 350)) && (sharp || Math.random() < dt * 2)) {
          e.spinT = g.clock; e.spinDir = Math.random() < 0.5 ? 1 : -1; e.rollCd = 1.5 + (e.kind === "boss" ? 0.6 : sharp ? 1.2 : 0.5);
        }
        // チャフ：ミサイルが近づいたらまく（エースと隊長機はかならず。隊長機はたくさん積んでいる）
        e.chaffCd = (e.chaffCd || 0) - dt;
        if (e.chaff > 0 && e.chaffCd <= 0 && g.missiles.some(m => m.target === e && Math.hypot(m.x - e.x, m.y - e.y) < (sharp ? 650 : 500)) && (sharp || Math.random() < dt * 1.2)) {
          e.chaff--; e.chaffCd = CHAFF_CD * (e.kind === "boss" ? 1.8 : 2.5); dropChaff(e, g.missiles);
        }
        if (sampleTrail) e.trail.push([e.x, e.y, e.z, rollOf(e), g.clock]);
        if (e.gun && e.kind !== "bomber" && e.engaged && d < e.range && Math.abs(angDiff(e.ang, toF)) < 0.2 && Math.abs(e.z - f.z) < GUN_BAND * 1.5) {
          e.gunCd -= dt;
          if (e.gunCd <= 0) { e.gunCd = e.gun * DF().fire; fireAt(e, e.ang, 720, e.kind === "ace" || e.kind === "boss" ? 4 : 3, e.z, e.z); }
        }
      } else {
        if (e.route) { // 船団：航路をたどる。主目標が最後の点に着いたら失敗
          const [wx, wy] = e.route[e.wp], tx = wx * W, ty = wy * H;
          if (Math.hypot(tx - e.x, ty - e.y) < 70) {
            if (e.wp < e.route.length - 1) e.wp++;
            else if (e.primary && mode === "play") endMission("failed", "CONVOY ESCAPED");
          }
          e.ang = turnTo(e.ang, Math.atan2(ty - e.y, tx - e.x), 0.3 * dt);
          e.x += Math.cos(e.ang) * e.speed * dt; e.y += Math.sin(e.ang) * e.speed * dt;
        } else if (e.speed) { // 艦艇と自走対空砲はゆっくり動く（陸と海の境目では向きを変える）
          const nx = e.x + Math.cos(e.ang) * 60, ny = e.y + Math.sin(e.ang) * 60, h = groundAt(nx, ny);
          const blocked = nx < 60 || ny < 60 || nx > W - 60 || ny > H - 60 || (e.type === "naval" ? h > 0 : h < 90);
          e.ang = turnTo(e.ang, Math.atan2(e.home.y - e.y, e.home.x - e.x) + (blocked ? 2.5 : 1.3), e.turn * dt * (blocked ? 4 : 1));
          if (!blocked) { e.x += Math.cos(e.ang) * e.speed * dt; e.y += Math.sin(e.ang) * e.speed * dt; }
        }
        if (e.type === "naval") shipWake(e, dt);
        // 対空砲・機関砲（高く飛べば届かない）
        if (e.gun && d < e.range && f.z < e.ceil) {
          e.gunCd -= dt;
          if (e.gunCd <= 0) {
            e.gunCd = e.gun * DF().fire;
            const t = d / 700; // 未来位置を狙う
            const aim = Math.atan2(f.y + Math.sin(f.ang) * f.spd * t - e.y, f.x + Math.cos(f.ang) * f.spd * t - e.x);
            fireAt(e, aim + (Math.random() - 0.5) * (e.kind === "spaag" ? 0.18 : 0.12), 720, e.kind === "spaag" ? 2 : 3, f.z, myAlt);
          }
        }
        // 高射砲：狙った相手の未来位置・高さで炸裂する
        if (e.flak && d < e.range && f.z < e.ceil) {
          e.flakCd -= dt;
          if (e.flakCd <= 0) {
            e.flakCd = e.flak * DF().fire;
            const fuse = 0.7 + d / 1400;
            g.flak.push({ x: f.x + Math.cos(f.ang) * f.spd * fuse + (Math.random() - 0.5) * 120, y: f.y + Math.sin(f.ang) * f.spd * fuse + (Math.random() - 0.5) * 120,
              z: f.z + (Math.random() - 0.5) * 300, t: fuse, sx: e.x, sy: e.y, sz: myAlt, total: fuse });
          }
        }
      }
      // ミサイル
      const fogged = e.msl && f.alive && clouds.density(f.x, f.y, f.z) > 0.12 ? CLOUD_LOCK : 1; // 雲の中の相手は狙いにくい
      if (e.msl && d < ((e.range || 900) + 300) * fogged && f.z < (e.ceil || 99999) && mode === "play") {
        e.mslCd -= dt;
        if (e.mslCd <= 0) {
          e.mslCd = e.msl * DF().fire;
          addMissile(g.eMissiles, { x: e.x, y: e.y, z: myAlt + 20, ang: toF + (Math.random() - 0.5) * 0.6, spd: e.mslSpd, turn: e.mslTurn * DF().turn, life: 6, target: f }, COL.eMsl);
        }
      }
    }

    // ---------- 弾
    for (const b of g.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      for (const e of g.enemies) {
        if (e.dead || Math.hypot(b.x - e.x, b.y - e.y) >= e.r + 3) continue;
        const reach = e.type === "air" ? Math.abs(b.z - e.z) < GUN_BAND : b.z - renderAlt(e) <= STRAFE_ALT;
        if (reach) { if (b.by === "player") g.hits++; hitSparks(b.x, b.y, e.type === "air" ? e.z : renderAlt(e), Math.atan2(b.vy, b.vx)); damageEnemy(e, 6, b.by); b.life = 0; b.hit = true; break; }
      }
      // 低く飛んで撃った弾（地上を狙える高さ）は、届いた所の海面・地面に当たる
      if (b.life <= 0 && !b.hit && b.z - groundAt(b.x, b.y) <= STRAFE_ALT && (g.impN = (g.impN || 0) + 1) % 2 === 0) bulletImpact(b.x, b.y);
    }
    for (const b of g.eBullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      b.vis += (b.z - b.vis) * Math.min(1, dt * 4); // 地上から撃った弾は、狙った高さへ上っていくように見せる
      if (b.vis > b.z - 30 && groundAt(b.x, b.y) > b.z) { b.life = 0; continue; } // 狙った高さまで上がった弾は、山に当たると消える
      for (const f of g.friends) {
        if (f.alive && Math.hypot(b.x - f.x, b.y - f.y) < 11 && Math.abs(b.z - f.z) < GUN_BAND + 50) { hitSparks(f.x, f.y, f.z, Math.atan2(b.vy, b.vx)); damageFriend(f, b.dmg, "gun"); b.life = 0; break; }
      }
    }
    // 高射砲の弾：時間が来たら炸裂して、近くの味方にダメージ
    for (const fl of g.flak) {
      fl.t -= dt;
      if (fl.t > 0) continue;
      puff(fl.x, fl.y, fl.z); ring(fl.x, fl.y, fl.z, 60, 0.35);
      if (Math.hypot(fl.x - p.x, fl.y - p.y) < 900) spatial(fl.x, fl.y, () => S.flak());
      for (const f of g.friends) {
        const dd = Math.hypot(fl.x - f.x, fl.y - f.y);
        if (f.alive && dd < 110 && Math.abs(fl.z - f.z) < 260) damageFriend(f, Math.round(9 * (1 - dd / 130)), "flak");
      }
    }
    prune(g.flak, fl => fl.t > 0);
    // 爆弾：地面に落ちたら爆発し、まわりの地上・海上の目標を壊す
    for (const b of g.bombs) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= 1 - 0.15 * dt; b.vy *= 1 - 0.15 * dt;
      b.vz -= 240 * dt; b.z += b.vz * dt;
      const gz = groundAt(b.x, b.y);
      if (b.z > gz) continue;
      b.done = true;
      explode(b.x, b.y, gz, true);
      let any = false;
      for (const e of g.enemies) {
        if (e.dead || e.type === "air") continue;
        const dd = Math.hypot(b.x - e.x, b.y - e.y);
        if (dd < 110 + e.r) { damageEnemy(e, Math.round(130 * (1 - dd / (150 + e.r)) + 30)); any = true; }
      }
      if (any) g.hits++;
    }
    prune(g.bombs, b => { if (!b.done) return true; dyn.group.remove(b.spr); b.spr.material.dispose(); return false; });
    // ミサイル（味方）
    for (const m of g.missiles) {
      if (m.target && !m.target.dead) {
        const rolling = m.target.type === "air" && m.target.spinT >= 0; // ロールしている敵は追いにくい（エースと隊長機はとくに）
        const turn = !rolling ? m.turn : m.target.kind === "ace" || m.target.kind === "boss" ? 0.6 : m.turn * 0.4;
        m.ang = turnTo(m.ang, Math.atan2(m.target.y - m.y, m.target.x - m.x), turn * dt);
        m.z += clamp(renderAlt(m.target) - m.z, -900 * dt, 900 * dt);
      }
      m.spd = Math.min(m.max, m.spd + 600 * dt);
      m.x += Math.cos(m.ang) * m.spd * dt; m.y += Math.sin(m.ang) * m.spd * dt; m.life -= dt;
      if (m.target && m.target.isChaff && Math.hypot(m.x - m.target.x, m.y - m.target.y) < 30) { m.life = 0; explode(m.x, m.y, m.z, false); continue; } // チャフに当たって炸裂
      m.trail.push([m.x, m.y, m.z, 0, g.clock]);
      for (const e of g.enemies) {
        if (!e.dead && Math.hypot(m.x - e.x, m.y - e.y) < e.r + 6 && Math.abs(m.z - renderAlt(e)) < 250) {
          if (m.by === "player") g.hits++;
          damageEnemy(e, m.dmg, m.by); m.life = 0; explode(m.x, m.y, m.z, false); break;
        }
      }
      if (m.life > 0 && m.z <= groundAt(m.x, m.y)) { m.life = 0; explode(m.x, m.y, groundAt(m.x, m.y), false); }
    }
    // ミサイル（敵）
    for (const m of g.eMissiles) {
      const f = m.target && m.target.alive ? m.target : null;
      if (f) {
        const rolling = f.isPlayer ? f.rollT >= 0 : f.spinT >= 0; // ロールしている相手は追いにくい（僚機のロールも効く）
        m.ang = turnTo(m.ang, Math.atan2(f.y - m.y, f.x - m.x), (rolling ? (f.isPlayer ? 0.6 : m.turn * 0.4) : m.turn) * dt);
        m.z += clamp(f.z - m.z, -420 * dt, 420 * dt); // 急な上昇・下降にはついてこられない
      }
      m.x += Math.cos(m.ang) * m.spd * dt; m.y += Math.sin(m.ang) * m.spd * dt; m.life -= dt;
      m.trail.push([m.x, m.y, m.z, 0, g.clock]);
      if (f && f.isChaff) { if (Math.hypot(m.x - f.x, m.y - f.y) < 30) { m.life = 0; explode(m.x, m.y, m.z, false); } } // チャフに当たって炸裂
      else if (f && Math.hypot(m.x - f.x, m.y - f.y) < 13 && Math.abs(m.z - f.z) < 200) { damageFriend(f, 22, "msl"); m.life = 0; explode(m.x, m.y, m.z, false); }
      else if (m.life > 0 && (m.age = (m.age || 0) + dt) > 0.4 && m.z <= groundAt(m.x, m.y)) { m.life = 0; explode(m.x, m.y, groundAt(m.x, m.y), false); } // 山や海面に当たる（撃った直後は、地上の発射台のまわりの斜面に当たらないよう少し待つ）
      if (f && f.isPlayer && Math.hypot(m.x - p.x, m.y - p.y) < 1200) g.alert = true;
    }
    prune(g.bullets, b => b.life > 0);
    prune(g.eBullets, b => b.life > 0);
    // 消えたミサイルの航跡は、しばらく残してから消す
    for (const m of [...g.missiles, ...g.eMissiles]) {
      if (m.life > 0) continue;
      dyn.group.remove(m.spr); m.spr.material.dispose(); if (m.body) dyn.group.remove(m.body);
      m.rib.set(m.trail, g.clock);
      g.ghosts.push({ rib: m.rib, end: g.clock + MSL_SEC });
    }
    prune(g.missiles, m => m.life > 0);
    prune(g.eMissiles, m => m.life > 0);
    prune(g.ghosts, gh => { if (g.clock < gh.end) return true; gh.rib.dispose(); return false; });
    const cut = (arr, sec) => { while (arr.length > 2 && g.clock - arr[0][4] > sec) arr.shift(); };
    cut(p.trail, TRAIL_SEC);
    for (const o of [...g.enemies, ...g.allies]) cut(o.trail, TRAIL_SEC);
    for (const m of [...g.missiles, ...g.eMissiles]) cut(m.trail, MSL_SEC);

    // 落ちていく機体：火と煙を引き、地面に着いたら爆発
    for (const o of [p, ...g.allies, ...g.enemies]) {
      const f = o.fall;
      if (!f) continue;
      f.vz -= 260 * dt;
      o.x += f.vx * dt; o.y += f.vy * dt; o.z += f.vz * dt;
      o.bank += f.spin * dt;
      f.emit -= dt;
      if (f.emit <= 0) {
        f.emit = 0.04;
        fire.add({ x: o.x, y: o.z * AS, z: o.y, life: 0.35, s0: 14, s1: 30, c: [1, 0.55, 0.2], drag: 3 });
        smoke.add({ x: o.x, y: o.z * AS, z: o.y, vy: 3, life: 3.5, s0: 12, s1: 70, c: [0.12, 0.12, 0.13], a: 0.7 });
      }
      const gz = groundAt(o.x, o.y);
      if (o.z <= gz) { o.z = gz; o.fall = null; o.gone = true; explode(o.x, o.y, gz, false); }
    }
    // 傷ついた機体から出る煙、壊れた地上の目標から上る煙
    if (sampleTrail) {
      for (const o of [p, ...g.allies, ...g.enemies]) {
        const alive = o.alive !== false && !o.dead, maxHp = o.maxHp || 100;
        if (alive && (o.type === "air" || o.isPlayer || o.slot) && o.hp < maxHp * 0.5) {
          smoke.add({ x: o.x, y: o.z * AS, z: o.y, vy: 2, life: 1.8, s0: 6, s1: 34, c: [0.2, 0.2, 0.22], a: o.hp < maxHp * 0.25 ? 0.8 : 0.5 });
          if (o.hp < maxHp * 0.25) fire.add({ x: o.x, y: o.z * AS, z: o.y, life: 0.2, s0: 8, s1: 14, c: [1, 0.5, 0.2] });
        }
        if (o.burnUntil && g.time < o.burnUntil && Math.random() < 0.35) {
          const gz = groundAt(o.x, o.y) * AS;
          smoke.add({ x: o.x + (Math.random() - 0.5) * 16, y: gz + 6, z: o.y + (Math.random() - 0.5) * 16, vx: 5, vy: 14, life: 5, s0: 20, s1: 130,
            c: [0.1, 0.1, 0.11], a: 0.65, drag: 0.3 });
          if (Math.random() < 0.5) fire.add({ x: o.x + (Math.random() - 0.5) * 14, y: gz + 4, z: o.y + (Math.random() - 0.5) * 14, vy: 8, life: 0.5, s0: 16, s1: 26, c: [1, 0.5, 0.18] });
        }
      }
    }
    fire.update(dt); smoke.update(dt); flashes.update(dt);

    for (const c of g.chaffs) { // チャフの雲：少しずつ遅れて落ち、時間がたつと消える（追っていたミサイルはまっすぐ飛んでいく）
      c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= 0.97; c.vy *= 0.97; c.z -= 25 * dt; c.t -= dt;
      if (c.t <= 0) { c.alive = false; c.dead = true; }
    }
    prune(g.chaffs, c => c.alive);
    for (const q of g.parts) {
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vz -= 600 * dt;
      q.vx *= 0.96; q.vy *= 0.96; q.life -= dt;
    }
    prune(g.parts, q => q.life > 0);
    updateDebris(dt);
    for (const r of g.rings) r.t += dt;
    prune(g.rings, r => { if (r.t < r.max) return true; dyn.group.remove(r.spr); r.spr.material.dispose(); if (r.flat) r.spr.geometry.dispose(); return false; }); // スプライトの形は共有なので、平たい輪の形だけ捨てる

    for (const f of g.feed) f.t += dt;
    prune(g.feed, f => f.t < 4);
    g.shake = Math.max(0, g.shake - 25 * dt);
    if (opts.calm) g.shake = Math.min(g.shake, 3); // 揺れを弱める
    g.hurt = Math.max(0, g.hurt - dt);
    g.empty = Math.max(0, (g.empty || 0) - dt);
    g.emptyChaff = Math.max(0, (g.emptyChaff || 0) - dt);

    g.alertCd -= dt;
    if (g.alert && mode === "play" && g.alertCd <= 0) { S.alert(); g.alertCd = 0.45; }

    if (M.radar && mode === "play") updateRadar(dt);
    if (mode === "play") updateWeather(dt);
    for (const r of g.radio) r.t += dt;
    if (g.radio.length && g.radio[0].t > g.radio[0].dur) { g.radio.shift(); if (g.radio[0]) { g.radio[0].t = 0; startRadio(g.radio[0]); } }
    // AWACS：状況への反応
    if (mode === "play") {
      if (g.alert && !g.wasAlert) aw("missile", { cd: 12, i: p.hp < 40 ? 2 : Math.floor(Math.random() * 2) });
      g.wasAlert = g.alert;
      if (p.hp < 30 && p.alive) aw("hurtBad", { cd: 1e9 });
      if (g.out && !g.wasOut) aw("out", { cd: 10 });
      g.wasOut = g.out;
      if (M.timeLimit - g.time <= 30 && !M.survive) aw("time30", { cd: 1e9 }); // 守り切りでは急がせない
    }
    if (g.skill) measureSkill();
    if (mode === "play") runEvents();

    // 勝敗
    if (mode === "play") {
      if (M.survive) { if (g.time >= M.timeLimit) endMission("success", "BASE DEFENDED"); } // 守り切れば成功
      else if (M.training) { if ("done" in g.fired && g.time - g.fired.done > 5) endMission("success", "TRAINING COMPLETE"); }
      else if (!M.escort && g.enemies.filter(e => e.primary).every(e => e.dead)) endMission("success", "ALL PRIMARY TARGETS DESTROYED");
      else if (g.time >= M.timeLimit) endMission("failed", "TIME OVER");
    }
  }

  // ------------------------------------------------------------ ミッション中の展開（missions.js の events）
  //   きっかけ（全部満たしたら 1 回だけ起きる）：
  //     at: 経過秒   timeLeft: 残り秒以下   killed: 撃破数以上   primaryLeft: 残りの主目標の数以下
  //     detected / undetected: 低空侵入任務でレーダーに見つかった・見つかっていない
  //     escortWp / escortHp: 輸送機の進み具合・耐久（護衛任務）
  //     dead: [名前…] が全部撃破された   after: 別のイベントの id（delay 秒あと）   near: { x, y, r } 自機が近づいた（0〜1 の座標、r は m）
  //   起きること：radio: [[話し手, 台詞], …]   spawn: [敵…]（増援・新しい目標）   feed: 右上の通知
  // 練習飛行の課題の測定（旋回した角度・上げた高さ・下げた高さ・出した速さ）
  const newSkill = () => ({ turn: 0, climb: 0, dive: 0, speed: 0, z0: g.p.z, ang: g.p.ang });
  function measureSkill() {
    const k = g.skill, p = g.p;
    k.turn += Math.abs(angDiff(k.ang, p.ang)) * 180 / Math.PI; k.ang = p.ang;
    k.climb = Math.max(k.climb, p.z - k.z0); k.dive = Math.max(k.dive, k.z0 - p.z);
    k.speed = Math.max(k.speed, p.spd * 2); // HUD の SPD と同じ数
  }
  function runEvents() {
    const evs = M.events || [];
    if (!evs.length) return;
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i], id = ev.id || "#" + i;
      if (id in g.fired) continue;
      if (!eventReady(ev, { time: g.time, timeLimit: M.timeLimit, enemies: g.enemies, fired: g.fired, escort: g.allies.find(a => a.escort),
        detected: g.detected, player: g.p, W, H, skill: g.skill })) continue;
      g.fired[id] = g.time;
      if (g.skill) g.skill = newSkill(); // 練習飛行：次の課題は、ここから測り直す
      if (SIM > 1) console.log("EVENT", id, "t=" + g.time.toFixed(1));
      for (const [who, text] of ev.radio || []) say(who, text);
      if (ev.feed) addFeed(ev.feed, 0, HC.amber);
      for (const sp of ev.spawn || []) {
        const e = makeEnemy(sp);
        e.t0 = g.path.length * PATH_DT; // リザルトのリプレイで、この時刻から航跡を出す
        e.reinforce = true;
        g.enemies.push(e);
        addEnemy3d(e, dyn.group);
      }
    }
  }
  // レーダー網（低空侵入任務）：レーダー施設の近くで、地面から ceiling m より高く飛ぶと探知ゲージがたまる
  //   ゲージがいっぱいになると「見つかった」になり、events の detected: true が起きる。レーダーを壊せばその範囲は安全
  function radarExposed() {
    const p = g.p;
    if (!p.alive || p.z - groundAt(p.x, p.y) <= M.radar.ceiling) return false;
    return g.enemies.some(e => e.kind === "radar" && !e.dead && dist(e, p) < M.radar.range);
  }
  function updateRadar(dt) {
    g.exposed = radarExposed();
    if (g.detected) return;
    g.detect = clamp((g.detect || 0) + (g.exposed ? 0.5 : -0.12) * dt, 0, 1);
    if (g.exposed) { g.radarCd = (g.radarCd || 0) - dt; if (g.radarCd <= 0) { S.warn(); g.radarCd = 0.6; } }
    if (g.detect >= 1) { g.detected = true; g.detectedAt = g.time; S.alert(); }
  }

  // ------------------------------------------------------------ 雲と天気
  // 雲の中：inCloud（0〜1、どれくらい深く入っているか）。中にいると氷（ice 0〜1）がたまり、出ると溶ける
  function updateWeather(dt) {
    const p = g.p;
    const si = p.alive ? storms.inside(p.x, p.y, p.z) : -1;
    g.inStorm = si >= 0;
    g.inCloud = p.alive ? Math.max(clouds.density(p.x, p.y, p.z), g.inStorm ? 0.85 : 0) : 0; // 積乱雲の中も雲の中
    g.radarOff = Math.max(0, (g.radarOff || 0) - dt);
    // 積乱雲の中のあちこちで雷が光る（近ければ音も）
    g.boltT = g.boltT || storms.list.map(() => Math.random() * 2);
    storms.list.forEach((c, i) => {
      g.boltT[i] -= dt;
      if (g.boltT[i] > 0) return;
      g.boltT[i] = 0.8 + Math.random() * 2.6;
      storms.flash(i);
      const dd = Math.hypot(c.x - p.x, c.y - p.y);
      if (!LOW) flashes.flash(c.x + (Math.random() - 0.5) * c.r, (1500 + Math.random() * 3500) * AS, c.y + (Math.random() - 0.5) * c.r, 9, 0.25);
      if (dd < 2800) S.thunder(0.35 * (1 - dd / 2800));
    });
    // 自機が積乱雲の中にいると、ときどき雷に打たれる。打たれるとレーダーがしばらく使えない
    if (g.inStorm && g.radarOff < 2 && Math.random() < dt * 0.22) {
      g.radarOff = RADAR_OFF_SEC; g.bolt = 0.25; g.shake = Math.max(g.shake, 9);
      S.thunder(1); storms.flash(si); buzz([80, 40, 120]);
      g.lock = null; g.locked = false; g.mlocks = [];
      if (!g.boltSaid) { g.boltSaid = true; aw("radarOff", { cd: 1e9 }); }
    }
    g.bolt = Math.max(0, (g.bolt || 0) - dt);
    const wet = g.inCloud > 0.12;
    g.ice = clamp((g.ice || 0) + (wet ? 0.055 * (0.4 + g.inCloud) : -0.07) * dt, 0, 1);
    if (g.ice > 0.5 && !g.iceWarned) { g.iceWarned = true; S.warn(); if (g.ice < 0.55) say("KESTREL 2", "着氷している！ 雲から出ろ！"); }
    if (g.ice < 0.3) g.iceWarned = false;
  }

  // 無線（画面の下に字幕で出す。前の台詞が終わってから次を出す）。AWACS の台詞は声も鳴らす
  const AW = window.AWACS || { NAME: "AWACS", lines: {}, file: () => null };
  const radioEl = new Audio();
  function say(who, text) {
    g.radio.push({ who, text, t: 0, dur: 2.4 + text.length * 0.085, audio: who === AW.NAME ? AW.file(text) : null });
    if (g.radio.length === 1) startRadio(g.radio[0]);
  }
  function startRadio(r) {
    S.radio();
    if (!r.audio || IS_SIM) return;
    radioEl.src = r.audio; radioEl.volume = opts.voice;
    radioEl.onloadedmetadata = () => { r.dur = Math.max(r.dur, radioEl.duration + 0.4); }; // 声が終わるまで字幕を出しておく
    radioEl.play().catch(() => {});
  }
  // AWACS に状況に合わせて話させる（同じ種類は cd 秒あける。無線が混んでいるときは言わない。urgent は割り込む）
  function aw(key, { cd = 15, i = null, urgent = false } = {}) {
    const L = AW.lines[key];
    if (!L || !g) return;
    g.awT = g.awT || {};
    if (g.time < (g.awT[key] || -1e9)) return;
    if (!urgent && g.radio.length >= 2) return;
    g.awT[key] = g.time + cd;
    if (urgent) { g.radio = []; radioEl.pause(); }
    say(AW.NAME, L[i != null ? Math.min(i, L.length - 1) : Math.floor(Math.random() * L.length)]);
  }

  function fireGun(o, isPlayer) {
    const ox = Math.cos(o.ang + Math.PI / 2) * 6 * (o.wing || 1), oy = Math.sin(o.ang + Math.PI / 2) * 6 * (o.wing || 1);
    const a = o.ang + (Math.random() - 0.5) * 0.03;
    g.bullets.push({ x: o.x + ox, y: o.y + oy, vx: Math.cos(a) * 950 + Math.cos(o.ang) * o.spd * 0.3,
      vy: Math.sin(a) * 950 + Math.sin(o.ang) * o.spd * 0.3, life: 0.85, z: o.z, by: isPlayer ? "player" : "ally", len: 0.065 });
    // 銃口の光（機首の横で一瞬光る）
    fire.add({ x: o.x + ox * 0.4 + Math.cos(o.ang) * 17, y: o.z * AS + 0.5, z: o.y + oy * 0.4 + Math.sin(o.ang) * 17, vx: Math.cos(o.ang) * o.spd * 0.1, vz: Math.sin(o.ang) * o.spd * 0.1,
      life: 0.06, s0: 5, s1: 2, c: [1, 0.85, 0.5], a: 0.9 });
  }

  // 僚機への指示（飛行中に F / LB / WING で切り替える）
  //   free：散開（出撃準備で選んだ役割で自由に戦う）  attack：自機がロックしている目標を攻撃  cover：そばについて、自機に近い空の敵だけ追い払う
  const ORDERS = {
    free: { name: "散開", reply: "了解、散開する。好きにやらせてもらうぞ。" },
    attack: { name: "目標攻撃", reply: "了解、そっちの目標を狙う！" },
    cover: { name: "援護", reply: "了解、そっちにつく。背中は任せろ。" },
  };
  const ORDER_SEQ = ["free", "attack", "cover"];
  function nextOrder() {
    const wing = g.allies.filter(a => !a.escort && a.alive);
    if (!wing.length) return;
    g.order = ORDER_SEQ[(ORDER_SEQ.indexOf(g.order || "free") + 1) % ORDER_SEQ.length];
    for (const a of wing) a.retarget = 0; // すぐ目標を選び直す
    S.click();
    addFeed(`僚機へ：${ORDERS[g.order].name}`, 0, HC.green);
    g.radio = g.radio.filter((r, i) => i === 0 || r.who !== wing[0].name); // 前の返事が待っていれば消す
    say(wing[0].name, g.order === "attack" && !(g.lock && !g.lock.dead) ? "了解。目標をロックしてくれ、そいつを狙う。" : ORDERS[g.order].reply);
  }
  // 僚機：役割に合わせて目標を選び、いなければ自機の斜め後ろについて飛ぶ
  function updateAlly(a, dt, sampleTrail) {
    const p = g.p;
    const prevAng = a.ang;
    a.retarget -= dt;
    const order = g.order || "free";
    if (order === "attack" && g.lock && !g.lock.dead && !shielded(g.lock) && a.tgt !== g.lock) { a.tgt = g.lock; a.retarget = 1.5; } // 自機の目標に切り替える
    else if (!a.tgt || a.tgt.dead || a.retarget <= 0) {
      a.retarget = 1.5;
      let best = null, bs = Infinity;
      for (const e of g.enemies) {
        if (e.dead || dist(e, p) > 2400) continue;
        if (order === "cover" && (e.type !== "air" || dist(e, p) > 1100)) continue; // 援護：自機の近くの空の敵だけ
        let s = dist(e, a);
        if (LOAD.role === "air") s += e.type === "air" ? 0 : 1800;
        if (LOAD.role === "ground") s += e.type === "air" ? 1800 : 0;
        if (LOAD.role === "cover") s += nearestFriend(e) === p && dist(e, p) < 1300 ? -800 : e.type === "air" ? 0 : 1800;
        if (e.primary) s -= 200;
        if (shielded(e)) s += 5000; // 攻撃が効かない間は狙わない（ほかに敵がいなければ狙う）
        if (s < bs) { bs = s; best = e; }
      }
      a.tgt = best;
    }
    let tx, ty, tz, want;
    if (a.tgt) {
      const e = a.tgt, d = dist(a, e), lead = d / 900;
      tx = e.x + Math.cos(e.ang) * (e.speed || 0) * lead; ty = e.y + Math.sin(e.ang) * (e.speed || 0) * lead;
      tz = e.type === "air" ? e.z : Math.max(groundAt(e.x, e.y) + 450, 900);
      want = 330;
      const da = Math.abs(angDiff(a.ang, Math.atan2(ty - a.y, tx - a.x)));
      a.gunCd -= dt;
      const reach = e.type === "air" ? Math.abs(a.z - e.z) < GUN_BAND : a.z - renderAlt(e) <= STRAFE_ALT;
      if (d < 520 && da < 0.15 && reach && a.gunCd <= 0) { a.gunCd = 0.12; a.wing = -(a.wing || 1); fireGun(a, false); }
      a.mslCd -= dt;
      if (d < 1000 && da < 0.5 && a.mslCd <= 0 && (e.type !== "air" || Math.abs(a.z - e.z) < 1500)) {
        a.mslCd = 6 + Math.random() * 3;
        addMissile(g.missiles, { x: a.x, y: a.y, z: a.z, ang: a.ang, spd: a.spd, target: e, life: 4, dmg: 55, turn: 3.2, max: 680, by: "ally" }, COL.pMsl);
      }
    } else {
      tx = p.x - Math.cos(p.ang) * 30 + Math.sin(p.ang) * 140 * a.slot; // 編隊：自機の少し後ろの横
      ty = p.y - Math.sin(p.ang) * 30 - Math.cos(p.ang) * 140 * a.slot;
      tz = p.z + 40 * a.slot;
      want = p.spd + clamp(Math.hypot(tx - a.x, ty - a.y) * 0.5, -60, 120);
    }
    a.ang = turnTo(a.ang, Math.atan2(ty - a.y, tx - a.x), 1.9 * dt);
    a.spd += (clamp(want, 200, 430) - a.spd) * Math.min(1, dt * 1.5);
    a.x += Math.cos(a.ang) * a.spd * dt; a.y += Math.sin(a.ang) * a.spd * dt;
    a.x = clamp(a.x, 0, W); a.y = clamp(a.y, 0, H);
    a.vz = clamp(tz - a.z, -260, 260);
    a.z = clamp(a.z + a.vz * dt, groundAt(a.x, a.y) + 250, ALT_MAX);
    const yr = angDiff(prevAng, a.ang) / Math.max(dt, 1e-4);
    a.bank += (clamp(yr / 1.9, -1, 1) * 1.2 - a.bank) * Math.min(1, dt * 3);
    if (a.spinT >= 0 && g.clock - a.spinT >= 1.5) a.spinT = -1;
    if (a.spinT < 0 && g.eMissiles.some(m => m.target === a && Math.hypot(m.x - a.x, m.y - a.y) < 400) && Math.random() < dt * 2) {
      a.spinT = g.clock; a.spinDir = Math.random() < 0.5 ? 1 : -1;
    }
    if (sampleTrail) a.trail.push([a.x, a.y, a.z, rollOf(a), g.clock]);
  }

  // 護衛する輸送機：決まった道すじ（route）をまっすぐ飛び、最後の点に着いたら成功
  function updateEscort(a, dt, sampleTrail) {
    const E = M.escort, R = E.route;
    const prevAng = a.ang;
    if (!a.arrived) {
      const [wx, wy] = R[a.wp], tx = wx * W, ty = wy * H;
      if (Math.hypot(tx - a.x, ty - a.y) < (a.wp === R.length - 1 ? E.r : 90)) {
        if (a.wp < R.length - 1) a.wp++;
        else { a.arrived = true; if (mode === "play") endMission("success", M.escort.ok || "TRANSPORT ARRIVED"); }
      }
      a.ang = turnTo(a.ang, Math.atan2(ty - a.y, tx - a.x), 0.55 * dt);
    }
    a.x += Math.cos(a.ang) * a.spd * dt; a.y += Math.sin(a.ang) * a.spd * dt;
    const floor = groundAt(a.x, a.y) + 350; // 山にぶつからない高さ
    a.vz = clamp((Math.max(E.alt, floor) - a.z) * 0.8, -60, 90);
    a.z += a.vz * dt;
    const yr = angDiff(prevAng, a.ang) / Math.max(dt, 1e-4);
    a.bank += (clamp(yr * 1.2, -0.6, 0.6) - a.bank) * Math.min(1, dt * 2);
    if (sampleTrail) a.trail.push([a.x, a.y, a.z, rollOf(a), g.clock]);
  }
  // 輸送機が目的地に着くまでの残り距離（m）
  function escortLeft(a) { return Math.max(0, routeLeft(M.escort.route, a.wp, a.x, a.y, W, H) - M.escort.r); }

  // 敵戦闘機の空戦は rules.js の fighterAI（ブラウザなしでテストできる）
  const fighterAI = (e, f, d, dt) => window.Rules.fighterAI(e, f, d, dt, { altMax: ALT_MAX, onMode: SIM > 1 ? m => (g.tacN[m] = (g.tacN[m] || 0) + 1) : null });

  // 機体の傾き（バンク）とロールを合わせた角度
  function rollOf(o) {
    const t = o.rollT != null ? o.rollT : o.spinT, dir = o.rollDir != null ? o.rollDir : o.spinDir;
    const dur = o.rollT != null ? ROLL_SEC : 1.5;
    return o.bank + (t >= 0 ? dir * Math.min(1, (g.clock - t) / dur) * TAU : 0);
  }

  // z は当たり判定の高さ、from は撃った場所の高さ（見た目）
  function fireAt(e, ang, spd, dmg, z, from) {
    g.eBullets.push({ x: e.x, y: e.y, z, vis: from, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 1.2, dmg, len: 0.05 });
  }

  // 爆弾の落下地点（今落としたら）。計算は rules.js
  const bombImpact = p => window.Rules.bombImpact(p, groundAt);

  // ------------------------------------------------------------ 3D の描画
  const tmpV = new T.Vector3(), lookV = new T.Vector3(), kcV = new T.Vector3(), shakeV = new T.Vector3();
  // 航跡の先頭（今の位置）。毎フレーム配列を作らないよう、物ごとに 1 つを使い回す
  const headOf = (o, z) => { const h = o._head || (o._head = [0, 0, 0, 0, 0]); h[0] = o.x; h[1] = o.y; h[2] = z; h[3] = rollOf(o); h[4] = g.clock; return h; };
  const C_PB = [1, 0.88, 0.5], C_AB = [0.6, 1, 0.75], C_EB = [1, 0.4, 0.4], C_FL = [1, 0.6, 0.3], flakB = { x: 0, y: 0, vx: 0, vy: 0 };
  function render3d(dt) {
    const p = g.p, D = dyn;
    D.player.visible = p.alive || !!p.fall;
    const pitch = clamp(p.vz / p.spd * 0.9, -0.6, 0.6);
    D.player.position.set(p.x, p.z * AS, p.y);
    W3.orient(D.player, p.ang, p.fall ? -0.6 : pitch, rollOf(p));
    D.player.edgeMat.color.set(g.hurt > 0 ? 0xff5060 : COL.player);
    D.player.setThrottle(clamp((p.spd - 180) / 240, 0, 1)); // 速いほどアフターバーナーが強い
    const gz = groundAt(p.x, p.y);
    D.shadow.visible = p.alive;
    D.shadow.position.set(p.x, gz * AS + 0.8, p.y);
    const agl = Math.max(0, p.z - gz), blur = 1 + Math.min(2.2, agl / 900); // 高いほど影は大きく薄く（ぼやける）
    D.shadow.rotation.set(0, -p.ang, 0); D.shadow.scale.set(1.1 * blur, 0.01, 1.1 * blur * Math.max(0.3, Math.abs(Math.cos(rollOf(p)))));
    D.shadow.material.opacity = 0.55 / (blur * blur);
    // 高い所の飛行機雲：高度 CONTRAIL_ALT より上では、エンジンの後ろから白い雲が長く残る（自機・僚機・敵の飛行機）
    if (mode === "play" || mode === "ending") {
      const planes = [p, ...g.allies, ...g.enemies.filter(e => e.type === "air")];
      for (const o of planes) {
        if (!(o.alive !== false && !o.dead && !o.fall) || o.z < CONTRAIL_ALT - 400) continue;
        const k = clamp((o.z - (CONTRAIL_ALT - 400)) / 400, 0, 1); // 境目の少し下から薄く出始める
        o.conT = (o.conT || 0) + dt;
        const step = LOW ? 0.05 : 0.022, spd = o.spd || o.speed || 250;
        while (o.conT > step) { // 粒の間を埋めるよう、出した時間ぶん後ろへずらして置く
          o.conT -= step;
          const back = 18 + o.conT * spd, bx = o.x - Math.cos(o.ang) * back, by = o.y - Math.sin(o.ang) * back;
          smoke.add({ x: bx + (Math.random() - 0.5) * 1.5, y: o.z * AS, z: by + (Math.random() - 0.5) * 1.5, life: 5 + Math.random() * 2, s0: 7, s1: 26, c: [0.95, 0.97, 1], a: 0.32 * k, drag: 0.3 });
        }
      }
    }
    // 急旋回・速いときの翼端の飛行機雲（白い細い煙）
    if (p.alive && mode === "play" && Math.abs(p.bank) > 0.75 && p.spd > 260 && !LOW) {
      g.vaporT = (g.vaporT || 0) + dt;
      while (g.vaporT > 0.02) {
        g.vaporT -= 0.02;
        const r = rollOf(p), sx = -Math.sin(p.ang), sy = Math.cos(p.ang);
        for (const side of [-1, 1]) {
          const wx = p.x + sx * 11 * side * Math.cos(r), wy = p.y + sy * 11 * side * Math.cos(r), wz = p.z * AS + 11 * side * Math.sin(r) * 0.6;
          smoke.add({ x: wx, y: wz, z: wy, life: 0.9, s0: 1.5, s1: 7, c: [0.92, 0.95, 1], a: 0.35 });
        }
      }
    }
    D.drop.visible = p.alive;
    const dropCol = p.z - gz < 400 ? 0xff4d5e : p.z - gz <= STRAFE_ALT ? 0x7dffa8 : 0xe9fffb;
    if (p.alive) D.drop.update(p.x, p.y, p.z, gz, dropCol);
    D.pRib.set(p.trail, g.clock, p.alive && headOf(p, p.z));

    for (const a of g.allies) {
      a.mesh.visible = a.alive || !!a.fall;
      a.mesh.position.set(a.x, a.z * AS, a.y);
      W3.orient(a.mesh, a.ang, a.fall ? -0.6 : clamp(a.vz / a.spd * 0.9, -0.5, 0.5), rollOf(a));
      a.mesh.setThrottle(clamp((a.spd - 180) / 240, 0, 1));
      a.rib.set(a.trail, g.clock, a.alive && headOf(a, a.z));
    }

    for (const e of g.enemies) {
      const alt = renderAlt(e);
      e.mesh.position.set(e.x, alt * AS, e.y);
      if (e.type === "air") {
        e.mesh.visible = !e.dead || !!e.fall;
        W3.orient(e.mesh, e.ang, e.fall ? -0.6 : clamp((e.vz || 0) / e.speed * 0.9, -0.5, 0.5), rollOf(e));
        e.rib.set(e.trail, g.clock, !e.dead && headOf(e, e.z));
      } else {
        e.mesh.rotation.set(0, -e.ang, 0);
        if (e.spins && !e.dead) for (const sp of e.spins) sp.rotation.y += dt * 1.4; // レーダーのアンテナが回る
        e.mesh.scale.setScalar(e.dead ? 0.9 : 1.25);
      }
      const col = e.dead ? 0x553338 : e.flash > 0 ? 0xffffff : e.primary ? COL.primary : COL.enemy;
      for (const m of e.mats) m.color.set(col);
      if (e.fills && e.dead && !e.burnt) { e.burnt = true; for (const m of e.fills) m.color.set(0x241f1e); } // 壊れたら黒こげ
    }

    for (const list of [g.missiles, g.eMissiles]) {
      for (const m of list) {
        m.spr.position.set(m.x, m.z * AS, m.y); m.rib.set(m.trail, g.clock);
        if (m.body) { // 胴体を進む向きに向ける（上下は直前の航跡から）
          const tr = m.trail[m.trail.length - 4];
          const pitch = tr ? Math.atan2((m.z - tr[2]) * AS, Math.hypot(m.x - tr[0], m.y - tr[1]) || 1) : 0;
          m.body.position.set(m.x, m.z * AS, m.y); W3.orient(m.body, m.ang, pitch, g.clock * 6);
        }
        // ミサイルの白い煙の尾（光る線の後ろに残って、ゆっくり広がる）
        if (mode === "play" || mode === "ending") {
          m.smokeT = (m.smokeT || 0) + dt;
          while (m.smokeT > 0.035) {
            m.smokeT -= 0.035;
            smoke.add({ x: m.x + (Math.random() - 0.5) * 3, y: m.z * AS + (Math.random() - 0.5) * 2, z: m.y + (Math.random() - 0.5) * 3, vy: 1.5,
              life: 2.6, s0: 4, s1: 30, c: [0.78, 0.79, 0.82], a: 0.32 });
          }
        }
      }
    }
    for (const gh of g.ghosts) gh.rib.mat.uniforms.uTime.value = g.clock;
    W3.missileFlame.uniforms.uTime.value = g.clock; // ミサイルの炎の揺らぎ
    for (const b of g.bombs) b.spr.position.set(b.x, b.z * AS, b.y);

    { // 弾
      const pos = D.bullets.geometry.attributes.position, col = D.bullets.geometry.attributes.color;
      let n = 0;
      const put = (b, c, alt) => {
        if (n >= D.BMAX) return;
        pos.setXYZ(n * 2, b.x, alt * AS, b.y);
        const L = b.len || 0.03; // 曳光弾は長い光の線
        pos.setXYZ(n * 2 + 1, b.x - b.vx * L, alt * AS, b.y - b.vy * L);
        col.setXYZ(n * 2, c[0], c[1], c[2]); col.setXYZ(n * 2 + 1, c[0] * 0.15, c[1] * 0.15, c[2] * 0.15);
        n++;
      };
      for (const b of g.bullets) put(b, b.by === "player" ? C_PB : C_AB, b.z);
      for (const b of g.eBullets) put(b, C_EB, b.vis);
      for (const fl of g.flak) { // 高射砲の弾（撃った場所から炸裂点へ飛んでいく）
        const k = 1 - fl.t / fl.total, x = fl.sx + (fl.x - fl.sx) * k, y = fl.sy + (fl.y - fl.sy) * k, z = fl.sz + (fl.z - fl.sz) * k;
        flakB.x = x; flakB.y = y; flakB.vx = (fl.x - fl.sx) / fl.total; flakB.vy = (fl.y - fl.sy) / fl.total;
        put(flakB, C_FL, z);
      }
      D.bullets.geometry.setDrawRange(0, n * 2);
      pos.needsUpdate = true; col.needsUpdate = true;
    }
    { // 火の粉
      const pos = D.sparks.geometry.attributes.position, col = D.sparks.geometry.attributes.color;
      let n = 0;
      for (const q of g.parts) {
        if (n >= D.PMAX) break;
        const k = q.life / q.max;
        pos.setXYZ(n, q.x, q.z * AS, q.y); col.setXYZ(n, q.c[0] * k, q.c[1] * k, q.c[2] * k); n++;
      }
      D.sparks.geometry.setDrawRange(0, n);
      pos.needsUpdate = true; col.needsUpdate = true;
    }
    for (const r of g.rings) {
      const k = r.t / r.max, s = 20 + r.r * (r.flat ? Math.sqrt(k) : k); // 波紋は最初に速く広がる
      if (r.flat) r.spr.scale.set(s, 1, s); else r.spr.scale.set(s, s, 1);
      r.spr.material.opacity = (1 - k) * (r.op || 1);
    }


    // カメラ
    let fx = Math.cos(p.ang), fy = Math.sin(p.ang);
    let back = 170, lift = 62;
    if (opts.intro && !IS_TEST && view === "chase" && g.time < INTRO_SEC) { // 出撃直後：前から回り込んで後ろにつく
      const u = g.time / INTRO_SEC, k = u * u * (3 - 2 * u), a = p.ang + Math.PI * (1 - k) * 0.95;
      fx = Math.cos(a); fy = Math.sin(a); back = 170 + 90 * (1 - k); lift = 62 + 40 * (1 - k);
    }
    if (DBG.shot) { // 確認用：機体を近くから（camang で回り込む）
      const a = p.ang + (+Q.get("camang") || 0); fx = Math.cos(a); fy = Math.sin(a); back = +Q.get("back") || 55; lift = 12;
    }
    const want = view === "top"
      ? tmpV.set(p.x - fx * 60, p.z * AS + 900, p.y - fy * 60 + 260)
      : tmpV.set(p.x - fx * back, p.z * AS + lift + p.vz * AS * 0.08, p.y - fy * back);
    const look = view === "top" ? lookV.set(p.x, p.z * AS, p.y) : lookV.set(p.x + Math.cos(p.ang) * 140, p.z * AS + 8, p.y + Math.sin(p.ang) * 140);
    if (DBG.shot) look.set(p.x, p.z * AS + 2, p.y); // 確認用：機体そのものを見る
    const town = DBG.shot && Q.get("shotat") === "town" && terrain.scenery && terrain.scenery.towns[+(Q.get("ti") || 0)];
    const baseAt = DBG.shot && Q.get("shotat") === "base" && { x: M.base.x * W, y: M.base.y * H, z: 0, type: "ground", kind: "base" };
    const shotE = DBG.shot && Q.has("shotat") && (baseAt || (town ? { x: town[0], y: town[1], z: 0, type: "ground", kind: "town" } : g.enemies[+Q.get("shotat")])); // 確認用：敵（番号）や町を近くから見る
    if (shotE) {
      const a = (+Q.get("camang") || 0.8), d = +Q.get("back") || 90, ez = renderAlt(shotE) * AS;
      want.set(shotE.x + Math.cos(a) * d, ez + d * 0.45, shotE.y + Math.sin(a) * d); look.set(shotE.x, ez + 6, shotE.y);
    }
    if (g.kc) { // 撃墜カメラ：落ちていく敵の方へ視線を寄せて、また戻す
      g.kc.t += dt;
      const e = g.kc.e, u = g.kc.t / KC_SEC;
      if (u >= 1 || view !== "chase" || !p.alive) g.kc = null;
      else look.lerp(kcV.set(e.x, renderAlt(e) * AS, e.y), Math.sin(Math.PI * u) * 0.6);
    }
    if (!D.camPos) { D.camPos = want.clone(); D.look.copy(look); } // 最初のフレームは自機に合わせる
    D.camPos.lerp(want, 1 - Math.exp(-dt * (view === "top" ? 3 : 5)));
    D.camPos.y = Math.max(D.camPos.y, groundAt(D.camPos.x, D.camPos.z) * AS + 8);
    D.look.lerp(look, 1 - Math.exp(-dt * 8));
    camera.position.copy(D.camPos);
    // 速いほど画角を少し広げる（スピード感）
    const fov = 60 + 7 * clamp((p.spd - 280) / 160, 0, 1);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
    if (g.shake > 0 && !(opts.calm && g.shake < 2.5)) camera.position.add(shakeV.set((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake));
    camera.lookAt(D.look);
    sky.follow(camera);
    storms.tick(dt);
    clouds.fade(camera);
    terrain.water.tick(performance.now() / 1000);
    g.cloud = clouds.density(camera.position.x, camera.position.z, camera.position.y / AS); // カメラが雲の中ならかすむ
    post.flare = 1 - Math.min(1, Math.max(g.cloud, g.inCloud || 0) * 2); // 雲の中では太陽のフレアを消す
    if (Q.has("drawcalls")) { renderer.info.autoReset = false; renderer.info.reset(); }
    post.render();
    if (Q.has("drawcalls") && !render3d.dc && g.time > 1 && (render3d.dcN = (render3d.dcN || 0) + 1) > 5) { render3d.dc = 1; console.log("DRAWCALLS", renderer.info.render.calls, "tris", renderer.info.render.triangles, "objects", scene.children.length); } // 確認用
  }

  // 3D の位置 → 画面の位置
  const projV = new T.Vector3();
  function toScreen(x, y, alt) {
    projV.set(x, alt * AS, y).project(camera);
    return { x: (projV.x + 1) / 2 * HW, y: (1 - projV.y) / 2 * HH, behind: projV.z > 1 };
  }

  // ------------------------------------------------------------ HUD（hud.js）
  const HUD = window.SkyHud(C);
  const drawHud = now => HUD.drawHud(now);

  // ------------------------------------------------------------ 画面：ミッション選択
  let overlay = null, screen = null, menuSel = clamp(store.get("lastMission", 0), 0, MISSIONS.length - 1);
  function setOverlay(el) { if (overlay) overlay.remove(); overlay = el; if (el) document.body.appendChild(el); }
  function showGameLayers(on) { canvas.style.display = hudCanvas.style.display = on ? "block" : "none"; }

  const timeName = t => (W3.TIMES[t] || W3.TIMES.dusk).name;
  // キャンペーン：ミッションを順にクリアして進む。cleared はクリアしたミッションの数（先頭から）
  let campaign = store.get("campaignMode", true);
  const campaignCleared = () => store.get("campaign", 0);
  if (store.get("campaign", null) == null) { // 前の版でクリアした記録があれば、先頭から続けてクリアしたぶんを進んだことにする
    const best = store.get("best", {}); let n = 0;
    while (n < MISSIONS.length && best[MISSIONS[n].id]) n++;
    store.set("campaign", n);
  }
  const unlocked = i => !campaign || i <= campaignCleared() || Q.has("unlockall");
  // ミッション選択に出すベスト記録
  function bestHTML(b) {
    if (!b) return "未クリア";
    if (typeof b === "string") b = { rank: b };
    return `BEST <b>${b.rank}</b>${b.diff ? `<small>${b.diff}</small>` : ""}${b.score ? `<span class="bs">${b.score.toLocaleString()} pts${b.time ? `　${fmtTime(b.time)}` : ""}</span>` : ""}`;
  }
  function showMenu() {
    closeModal();
    radioEl.pause();
    music("menu");
    if (screen) { screen.destroy(); screen = null; }
    mode = "menu";
    stopVoice();
    bf = null;
    showGameLayers(false);
    const el = document.createElement("div");
    el.className = "screen menu";
    const best = DBG.bestdemo // 確認用：見本の記録を出す
      ? { 1: { rank: "A", diff: "NORMAL", score: 10150, time: 260 }, 3: "B", 4: { rank: "S", diff: "HARD", score: 18420, time: 201 } }
      : store.get("best", {});
    el.innerHTML = `
      <div class="menu-box">
        <div class="b-op">SKY DEBRIEF</div>
        <h1>ミッション選択<small>SELECT MISSION</small></h1>
        <div class="mode-tabs"><button data-c="1" class="${campaign ? "on" : ""}">キャンペーン<small>${campaignCleared()} / ${MISSIONS.length}</small></button><button data-c="0" class="${campaign ? "" : "on"}">自由に選ぶ</button></div>
        <div class="menu-map"><canvas></canvas><span class="mm-place"></span></div>
        <ol class="missions">${MISSIONS.map((m, i) => `
          <li data-i="${i}" class="${i === menuSel ? "sel" : ""}${unlocked(i) ? "" : " locked"}">
            <span class="mno">MISSION ${String(m.id).padStart(2, "0")}</span>
            <span class="mn">${best[m.id] ? '<i class="clr" title="クリア済み">✓</i>' : ""}${esc(m.name)}<small>${esc(m.nameEn)}</small></span>
            <span class="ms">${esc(m.summary)}</span>
            <span class="mt"><em class="kind">${esc(m.kind || "攻撃")}</em><em class="tod tod-${m.time || "dusk"}">${timeName(m.time)}</em><br>制限時間 ${fmtTime(m.timeLimit)}</span>
            <span class="mb">${unlocked(i) ? bestHTML(best[m.id]) : "LOCKED"}</span>
          </li>`).join("")}</ol>
        <div class="menu-foot"><span class="go">${TOUCH ? "タップでブリーフィングへ" : "↑ ↓ で選ぶ　／　ENTER ／ クリックでブリーフィングへ"}</span>
          <span class="menu-btns"><button class="train-btn${store.get("trained", false) ? "" : " new"}">練習飛行${TOUCH ? "" : "<small>T</small>"}</button><button class="hangar-btn">格納庫</button><button class="rec-btn">記録</button><button class="help-btn">操作説明${TOUCH ? "" : "<small>H</small>"}</button><button class="settings-btn">設定${TOUCH ? "" : "<small>O</small>"}</button>
          <button class="quality">画質：${LOW ? "低" : "高"}<small>${TOUCH ? "タップで切り替え" : "G で切り替え"}</small></button></span></div>
      </div>`;
    el.querySelector(".quality").addEventListener("click", toggleQuality);
    el.querySelector(".help-btn").addEventListener("click", () => showHelp());
    el.querySelector(".train-btn").addEventListener("click", startTraining);
    el.querySelector(".rec-btn").addEventListener("click", () => { S.click(); showReplays(); });
    el.querySelector(".hangar-btn").addEventListener("click", () => { S.click(); showHangar(); });
    el.querySelector(".settings-btn").addEventListener("click", () => showSettings());
    el.querySelectorAll(".missions li").forEach(li => li.addEventListener("click", () => { if (!unlocked(+li.dataset.i)) { S.empty(); return; } menuSel = +li.dataset.i; showBriefing(); }));
    el.querySelectorAll(".mode-tabs button").forEach(b => b.addEventListener("click", () => { campaign = b.dataset.c === "1"; store.set("campaignMode", campaign); S.click(); showMenu(); }));
    // 世界地図の印をクリック：そのミッションを選ぶ（もう一度クリックでブリーフィングへ）
    const mc = el.querySelector(".menu-map canvas");
    mc.addEventListener("click", e => {
      const r = mc.getBoundingClientRect(), v = worldView(r.width, r.height);
      let best = -1, bd = 22;
      MISSIONS.forEach((m, i) => {
        if (!m.place) return;
        const d = Math.hypot(r.width / 2 + (m.place.lon - v.lon) * v.sx - (e.clientX - r.left), r.height / 2 - (m.place.lat - v.lat) * v.sy - (e.clientY - r.top));
        if (d < bd) { bd = d; best = i; }
      });
      if (best < 0) return;
      if (!unlocked(best)) S.empty(); else if (best === menuSel) showBriefing(); else selectMission(best);
    });
    setOverlay(el);
    if (storyPending != null) showStory(); // キャンペーンで進んだあと、まだ見ていない物語の場面
  }
  function selectMission(i) {
    menuSel = i;
    overlay.querySelectorAll(".missions li").forEach((li, j) => li.classList.toggle("sel", j === menuSel));
    const li = overlay.querySelector(".missions li.sel"); if (li) li.scrollIntoView({ block: "nearest" });
    S.click();
  }
  // ミッション選択の世界地図（毎フレーム描く）
  function drawMenuMap(now) {
    const c = overlay && overlay.querySelector(".menu-map canvas");
    if (!c) return;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * DPR)) { c.width = Math.round(w * DPR); c.height = Math.round(h * DPR); }
    const x = c.getContext("2d");
    x.setTransform(DPR, 0, 0, DPR, 0, 0);
    const pulse = 0.5 + 0.5 * Math.sin(now / 200);
    drawWorldMap(x, w, h, worldView(w, h), { labels: 0.8,
      marks: MISSIONS.filter(m => m.place).map(m => ({ lon: m.place.lon, lat: m.place.lat, on: m === MISSIONS[menuSel], pulse, label: String(m.id).padStart(2, "0") })) });
    const pl = overlay.querySelector(".mm-place"), m = MISSIONS[menuSel];
    const txt = m.place ? `MISSION ${String(m.id).padStart(2, "0")}　${m.place.name}　${fmtLonLat(m.place)}` : "";
    if (pl.textContent !== txt) pl.textContent = txt;
  }
  function menuKeys() {
    if (hit("ArrowDown", "ArrowUp")) selectMission((menuSel + (hit("ArrowDown") ? 1 : MISSIONS.length - 1)) % MISSIONS.length);
    if (hit("Enter", " ")) { if (unlocked(menuSel)) showBriefing(); else S.empty(); }
    if (hit("g")) toggleQuality();
    if (hit("h")) showHelp();
    if (hit("o")) showSettings();
    if (hit("t")) startTraining();
  }
  // 練習飛行：ブリーフィングと出撃準備を飛ばして、すぐ出撃する
  function startTraining() {
    if (!TRAINING) return;
    S.click();
    setMission(TRAINING);
    startGame();
  }
  // 画質の切り替え（光の数などが変わるので、ページを読み込み直す）
  function toggleQuality() {
    store.set("quality", LOW ? "high" : "low");
    location.reload();
  }

  // ------------------------------------------------------------ 画面：ブリーフィング（重音テトの音声）
  let bf = null;
  const voice = new Audio();
  let voiceOn = store.get("voice", true);
  Debrief.sfx.volume = opts.sfx; voice.volume = opts.voice; // 設定の音量
  bgm.setVolume(opts.music);
  window.__calm = opts.calm; // 雷で雲が光る強さ（world3d.js）
  document.body.style.setProperty("--ui-scale", opts.hud || 1); // 小窓の文字の大きさ（style.css）
  function stopVoice() { voice.pause(); voice.onended = voice.onerror = null; if (bf) clearTimeout(bf.timer); }
  // 声が鳴っている間は BGM を小さくする
  const speaking = el => !el.paused && !el.ended;
  const duckBgm = () => bgm.duck(speaking(voice) || speaking(radioEl));
  for (const el of [voice, radioEl]) for (const ev of ["play", "pause", "ended", "error", "emptied"]) el.addEventListener(ev, duckBgm);

  function showBriefing() {
    Debrief.initAudio();
    stopVoice();
    store.set("lastMission", menuSel);
    setMission(MISSIONS[menuSel]);
    mode = "briefing";
    music("briefing");
    showGameLayers(false);
    const el = document.createElement("div");
    el.className = "screen briefing";
    el.innerHTML = `
      <div class="bf">
        <header><span class="b-op">${esc(M.operation)}　/　MISSION ${String(M.id).padStart(2, "0")}</span><span class="tag">BRIEFING</span></header>
        <h1>${esc(M.name)}<small>${esc(M.nameEn)}</small></h1>
        <div class="bf-body">
          <div class="bf-left">
            <div class="bf-map"><canvas></canvas></div>
            <h4>作戦目標</h4>
            <ul class="obj">${M.objectives.map(o => `<li><b>◆</b> ${esc(o)}</li>`).join("")}<li class="sub">時間帯 ${timeName(M.time)}　／　制限時間 ${fmtTime(M.timeLimit)}　／　作戦空域の外に ${OUT_LIMIT} 秒いると失敗</li></ul>
          </div>
          <div class="bf-side">
            <h4>通信<small>作戦司令部（声：重音テト）</small></h4>
            <ol class="lines">${M.briefing.map(b => `<li>${esc(b.text)}</li>`).join("")}</ol>
          </div>
        </div>
        <footer>
          <span class="bf-hint">ENTER : 次へ　　S : とばす　　M : 音声 <b class="vs"></b>　　Esc : ミッション選択</span>
          <span class="bf-prog"></span>
          <span class="bf-btns"><button data-a="back">戻る</button><button data-a="voice">音声 <b class="vs"></b></button><button data-a="again" hidden>もう一度</button><button data-a="skip">とばす</button><button data-a="next" class="pri">次へ</button></span>
        </footer>
      </div>`;
    setOverlay(el);
    const mapCanvas = el.querySelector(".bf-map canvas");
    bf = { el, line: -1, done: false, timer: 0, canvas: mapCanvas, ctx: mapCanvas.getContext("2d"), focus: [], lineAt: 0, spawnPos: null,
      startAt: Q.has("nozoom") ? -1e9 : performance.now() }; // 確認用：&nozoom で世界地図の演出を飛ばす
    showVoiceState();
    const act = { back: showMenu, voice: toggleVoice, again: showBriefing, skip: skipBriefing, next: nextOrGo };
    el.querySelectorAll(".bf-btns button").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); S.click(); act[b.dataset.a](); }));
    nextLine();
  }

  function nextLine() {
    if (!bf) return;
    clearTimeout(bf.timer);
    voice.onended = voice.onerror = null;
    bf.line++;
    if (bf.line >= M.briefing.length) { finishBriefing(); return; }
    const lis = bf.el.querySelectorAll(".lines li");
    lis.forEach((li, i) => { li.classList.toggle("on", i === bf.line); li.classList.toggle("past", i < bf.line); });
    lis[bf.line].scrollIntoView({ block: "nearest" });
    const b = M.briefing[bf.line];
    bf.focus = b.focus || [];
    bf.lineAt = performance.now();
    bf.el.querySelector(".bf-prog").textContent = `${bf.line + 1} / ${M.briefing.length}`;
    const mine = bf;
    const fallback = () => { if (bf === mine) bf.timer = setTimeout(nextLine, 1500 + b.text.length * 110); };
    if (voiceOn) {
      voice.src = `audio/m${M.id}/${String(bf.line + 1).padStart(2, "0")}.m4a`;
      voice.onended = () => { if (bf === mine) bf.timer = setTimeout(nextLine, 600); };
      voice.onerror = fallback;
      voice.play().catch(fallback);
    } else fallback();
  }
  function finishBriefing() {
    stopVoice();
    bf.done = true;
    bf.el.querySelectorAll(".lines li").forEach(li => { li.classList.remove("on"); li.classList.add("past"); });
    bf.focus = M.briefing.flatMap(b => b.focus || []).filter(n => !n.startsWith("@"));
    const hint = bf.el.querySelector(".bf-hint");
    hint.innerHTML = "▶ ENTER ／ クリックで出撃準備へ　　R : もう一度聞く　　Esc : ミッション選択";
    hint.classList.add("go");
    bf.el.querySelector('[data-a="skip"]').hidden = true;
    bf.el.querySelector('[data-a="again"]').hidden = false;
    bf.el.querySelector('[data-a="next"]').textContent = "出撃準備へ ▶";
    bf.el.addEventListener("click", () => { if (mode === "briefing") showLoadout(); }, { once: true });
  }
  function showVoiceState() { bf.el.querySelectorAll(".vs").forEach(v => (v.textContent = voiceOn ? "ON" : "OFF")); }
  function toggleVoice() {
    voiceOn = !voiceOn; store.set("voice", voiceOn);
    showVoiceState();
    // 台詞の途中で切り替えたら、その台詞を新しい設定で読み直す（OFF：字幕だけで待って次へ、ON：声で読む）
    if (bf && !bf.done && bf.line >= 0) { voice.pause(); bf.line--; nextLine(); }
    else if (!voiceOn) voice.pause();
  }
  function nextOrGo() { if (bf.done) showLoadout(); else { voice.pause(); nextLine(); } } // 次の台詞へ（終わっていれば出撃準備へ）
  function skipBriefing() { if (bf.done) return; voice.pause(); bf.line = M.briefing.length - 1; nextLine(); }
  function briefingKeys() {
    if (hit("Escape")) { showMenu(); return; }
    if (hit("m")) toggleVoice();
    if (bf.done && hit("r")) { showBriefing(); return; }
    if (hit("Enter", " ")) nextOrGo();
    else if (hit("s")) skipBriefing();
  }

  // ------------------------------------------------------------ 世界地図の描画（mapdraw.js）
  const MAP = window.SkyMap(C);
  const { drawWorldMap, worldView, drawBriefMap } = MAP;

  // ------------------------------------------------------------ 画面：出撃準備（僚機と特殊兵装）
  function showLoadout() {
    stopVoice();
    mode = "loadout";
    bf = null;
    const el = document.createElement("div");
    el.className = "screen loadout";
    const opt = (group, value, title, desc) =>
      `<button class="opt" data-g="${group}" data-v="${value}"><b>${esc(title)}</b><small>${esc(desc)}</small></button>`;
    el.innerHTML = `
      <div class="lo">
        <header><span class="b-op">MISSION ${String(M.id).padStart(2, "0")}　${esc(M.name)}</span><span class="tag">SORTIE</span></header>
        <h1>出撃準備<small>LOADOUT</small></h1>
        <section><h4>機体<small>AIRCRAFT</small></h4>
          <div class="opts" data-group="plane">${hangar().owned.map(id => opt("plane", id, AIRCRAFT[id].short, AIRCRAFT[id].desc)).join("")}<button class="opt to-hangar"><b>格納庫へ</b><small>クレジットで機体と強化を買う</small></button></div>
        </section>
        <section><h4>僚機<small>WINGMEN</small></h4>
          <div class="opts" data-group="wingmen">
            ${opt("wingmen", 0, "なし", "単機で出撃する")}
            ${opt("wingmen", 1, "1 機", "KESTREL 2 を連れて行く")}
            ${opt("wingmen", 2, "2 機", "KESTREL 2・3 を連れて行く")}
          </div>
          <div class="opts" data-group="role">${Object.entries(ROLES).map(([k, r]) => opt("role", k, `役割：${r.name}`, r.desc)).join("")}</div>
        </section>
        <section><h4>難易度<small>DIFFICULTY</small></h4>
          <div class="opts" data-group="difficulty">${Object.entries(DIFFS).map(([k, d]) => opt("difficulty", k, d.name, d.desc)).join("")}</div>
        </section>
        <section><h4>特殊兵装<small>SPECIAL WEAPON</small></h4>
          <div class="opts wide" data-group="special">${Object.entries(SPECIALS).map(([k, s]) =>
            opt("special", k, s.name, `${s.desc}${s.count ? `（${s.count} 発）` : ""}`)).join("")}</div>
          <p class="note">機銃と通常ミサイル 30 発はいつも積んでいます。飛行中は E で通常ミサイルと特殊兵装を切り替えます。</p>
        </section>
        <footer><span class="go">${TOUCH ? "" : "▶ ENTER ／ 出撃ボタンで出撃"}</span><span class="btns"><button class="back">ブリーフィングに戻る</button><button class="sortie">出撃</button></span></footer>
      </div>`;
    const refresh = () => {
      el.querySelectorAll(".opt").forEach(b => {
        b.classList.toggle("sel", b.dataset.g === "plane" ? hangar().plane === b.dataset.v : String(LOAD[b.dataset.g]) === b.dataset.v);
        if (b.dataset.g === "role") b.disabled = LOAD.wingmen === 0;
      });
    };
    el.querySelectorAll(".opt").forEach(b => b.addEventListener("click", () => {
      if (b.classList.contains("to-hangar")) { S.click(); showHangar(() => { if (mode === "loadout") showLoadout(); }); return; }
      if (b.dataset.g === "plane") { const h = hangar(); h.plane = b.dataset.v; saveHangar(h); S.click(); refresh(); return; }
      LOAD[b.dataset.g] = b.dataset.g === "wingmen" ? +b.dataset.v : b.dataset.v;
      store.set("loadout", LOAD); S.click(); refresh();
    }));
    el.querySelector(".sortie").addEventListener("click", startGame);
    el.querySelector(".back").addEventListener("click", showBriefing);
    refresh();
    setOverlay(el);
  }

  // ------------------------------------------------------------ 小窓（操作説明など）と一時停止メニュー
  let modal = null, pauseEl = null;
  function closeModal() { if (modal) { modal.remove(); modal = null; } }
  // buttons: [{ label, fn, pri }]。pri のボタンは ENTER でも押せる
  function openModal(title, en, body, buttons) {
    closeModal();
    const el = document.createElement("div");
    el.className = "modal";
    el.innerHTML = `<div class="modal-box"><h2>${title}<small>${en}</small></h2><div class="modal-body">${body}</div><div class="modal-btns"></div></div>`;
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.textContent = b.label; if (b.pri) btn.className = "pri";
      btn.addEventListener("click", e => { e.stopPropagation(); S.click(); b.fn(); });
      el.querySelector(".modal-btns").appendChild(btn);
    }
    document.body.appendChild(el);
    modal = el;
    return el;
  }
  function modalKeys() {
    if (hit("Enter", "Escape")) { const b = modal.querySelector(".modal-btns .pri") || modal.querySelector(".modal-btns button"); if (b) b.click(); }
  }
  function controlsHTML() {
    const K = k => keyName(keyOf(k));
    const rows = TOUCH ? [
      ["左半分をドラッグ", "左右で旋回、上下で上昇・下降（指を置いた所が中心）"],
      ["GUN（押している間）", "機銃"], ["MSL", "ミサイル（ロックした敵を追う）"], ["WPN", "通常ミサイル ⇔ 特殊兵装"],
      ["ROLL", "ロール（ミサイルをかわす）"], ["CHAFF", "チャフ（迫るミサイルをそらす。数に限りあり）"], ["加速 / 減速", "速さを変える"], ["II / VIEW", "一時停止 / 視点の切り替え"], ["WING", "僚機への指示（散開 → 目標攻撃 → 援護）"],
    ] : [
      [`← → / ${K("a")} ${K("d")}`, "旋回"], [`${K("w")} / ${K("s")}`, "上昇・下降"], [`${K("ArrowUp")} / ${K("ArrowDown")}`, "加速・減速"], [`${K(" ")} / Z`, "機銃"],
      [K("x"), "ミサイル（ロックした敵を追う）"], [K("e"), "通常ミサイル ⇔ 特殊兵装"], [K("c"), "ロール（ミサイルをかわす）"], [K("q"), "チャフ（迫るミサイルをそらす。数に限りあり）"],
      [K("v"), "視点の切り替え"], [K("f"), "僚機への指示（散開 → 目標攻撃 → 援護）"], [`${K("p")} / Esc`, "一時停止"],
    ];
    const pad = [["左スティック", "旋回・上昇下降"], ["RT / LT", "加速・減速"], ["A", "機銃"], ["B", "ミサイル"], ["X", "ロール"], ["RB", "チャフ"], ["Y", "武器の切り替え"], ["LB", "僚機への指示"], ["START / BACK", "一時停止 / 視点"]];
    return `<table class="keys">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
      <h4>ゲームパッド</h4><table class="keys">${pad.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
      <h4>こつ</h4><ul class="tips">
        <li>空の敵は「= 同高度」のときに機銃が当たる。高さの差は ▲▼ で出る</li>
        <li>地上・海上の目標は、地面から ${STRAFE_ALT}m 以下（GND GUN OK）で機銃が届く。ミサイルならどの高さからでも狙える</li>
        <li>MISSILE ALERT が出たら、旋回かロールでかわす。間に合わないときはチャフ（機体ごとに数が違う）。敵もチャフを使うので、続けて撃つとよい</li>
        <li>赤い PULL UP は地面が近い合図。作戦空域（点線）の外に ${OUT_LIMIT} 秒いると失敗</li>
      </ul>`;
  }
  function showHelp(after) {
    openModal("操作説明", "CONTROLS", controlsHTML(), [{ label: after ? "出撃する" : "閉じる", pri: true, fn: () => { closeModal(); if (after) after(); } }]);
  }
  // 一時停止メニュー（毎フレーム呼んで、出したり消したりする）
  function syncPause() {
    // 一時停止中は AWACS の声も止め、再開したら続きから
    if (mode === "pause" && !radioEl.paused) { radioEl.pause(); radioEl.held = true; }
    else if (mode === "play" && radioEl.held) { radioEl.held = false; if (!radioEl.ended) radioEl.play().catch(() => {}); }
    const want = mode === "pause" && !modal && !(TOUCH && CH > CW);
    if (want && !pauseEl) {
      pauseEl = document.createElement("div");
      pauseEl.className = "pause-menu";
      const k = t => (TOUCH ? "" : `<small>${t}</small>`);
      pauseEl.innerHTML = `<div class="pm-box"><h2>PAUSE</h2>
        <button data-a="resume" class="pri">再開${k("P")}</button><button data-a="retry">やり直す${k("R")}</button>
        <button data-a="help">操作説明${k("H")}</button><button data-a="settings">設定${k("O")}</button><button data-a="quit">ミッション選択へ${k("Q")}</button></div>`;
      const act = { resume: () => (mode = "play"), retry, help: () => showHelp(), settings: () => showSettings(), quit: showMenu };
      pauseEl.querySelectorAll("button").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); S.click(); act[b.dataset.a](); }));
      document.body.appendChild(pauseEl);
      pmSel = 0; pauseNav();
    } else if (!want && pauseEl) { pauseEl.remove(); pauseEl = null; }
  }
  let pmSel = 0;
  function pauseNav() {
    const bs = [...pauseEl.querySelectorAll("button")];
    if (hit("Enter")) { bs[pmSel].click(); return; }
    pmSel = (pmSel + (hit("ArrowDown") ? 1 : hit("ArrowUp") ? bs.length - 1 : 0)) % bs.length;
    bs.forEach((b, i) => b.classList.toggle("sel", i === pmSel));
  }
  // 設定画面（変えたらすぐ反映して、ブラウザに保存する）
  function applySettings() { window.__calm = opts.calm; applyPalette(); resize(); document.body.style.setProperty("--ui-scale", opts.hud || 1); Debrief.sfx.volume = opts.sfx; voice.volume = opts.voice; bgm.setVolume(opts.music); store.set("settings", opts); }
  function showSettings() {
    const range = (key, min, max, step, label) =>
      `<div class="set-row"><span>${label}</span><span class="rng"><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${opts[key]}"><b data-v="${key}"></b></span></div>`;
    const seg = (key, choices, label) =>
      `<div class="set-row"><span>${label}</span><span class="seg">${choices.map(([v, t]) => `<button data-k="${key}" data-val="${v}">${t}</button>`).join("")}</span></div>`;
    const el = openModal("設定", "SETTINGS", `
      <h4>言語 / LANGUAGE</h4>${seg("lang", [["ja", "日本語"], ["en", "English"]], "表示の言語（変えると読み込み直す。声は日本語のまま）")}
      <h4>音</h4>${range("music", 0, 1, 0.05, "BGM")}${range("sfx", 0, 1, 0.05, "効果音")}${range("voice", 0, 1, 0.05, "声（ブリーフィング・AWACS）")}
      <h4>操作（タッチのスティック）</h4>${seg("invert", [["false", "上に倒すと上昇"], ["true", "下に倒すと上昇"]], "上下の向き")}${range("sens", 0.6, 1.6, 0.1, "感度")}
      <h4>見やすさ</h4>${seg("calm", [["false", "ふつう"], ["true", "弱める"]], "光の点滅・画面の揺れ")}${seg("cb", [["false", "ふつう"], ["true", "色覚に配慮"]], "味方と敵の色")}${seg("hud", [["0.85", "小"], ["1", "中"], ["1.2", "大"]], "HUD・字幕の文字")}
      ${TOUCH ? `<h4>振動</h4>${seg("vibrate", [["true", "ON"], ["false", "OFF"]], "被弾・撃墜で振動")}` : ""}
      <h4>カメラ</h4>${seg("killcam", [["true", "ON"], ["false", "OFF"]], "撃墜カメラ")}${seg("intro", [["true", "ON"], ["false", "OFF"]], "出撃時の演出")}
      <h4>画質</h4>${seg("quality", [["high", "高"], ["low", "低"]], "画質（変えると読み込み直す）")}
      ${TOUCH ? "" : `<h4>キーの割り当て</h4><p class="set-note">ボタンを押してから、使いたいキーを押してください（Esc でやめる）。ほかの操作と同じキーにすると、入れ替わります。</p>
        <div class="keymap">${ACTIONS.map(a => `<div class="set-row"><span>${a.name}</span><span class="seg"><button class="kb" data-act="${esc(a.key)}"></button></span></div>`).join("")}</div>
        <div class="set-row"><span></span><span class="seg"><button class="kb-reset">キーを初期設定に戻す</button></span></div>`}
      <h4>データ</h4><div class="set-row"><span>記録・進み具合</span><span class="seg"><button class="data-reset">すべて消す</button></span></div>`,
      [{ label: "閉じる", pri: true, fn: closeModal }]);
    // キーの割り当て
    const showKeys = () => el.querySelectorAll(".kb").forEach(b => { b.textContent = keyName(keyOf(b.dataset.act)); b.classList.toggle("on", keyOf(b.dataset.act) !== b.dataset.act); });
    el.querySelectorAll(".kb").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation(); S.click();
      b.textContent = "キーを押す…";
      IN.setCapture(k => {
        if (k !== "Escape") {
          const act = b.dataset.act, cur = {};
          for (const a of ACTIONS) cur[a.key] = keyOf(a.key);
          const other = ACTIONS.find(a => a.key !== act && cur[a.key] === k); // 同じキーを使っている操作とは入れ替える
          if (other) cur[other.key] = cur[act];
          cur[act] = k;
          setBinds(cur); store.set("keys", IN.binds());
        }
        showKeys();
      });
    }));
    const kr = el.querySelector(".kb-reset");
    if (kr) kr.addEventListener("click", e => { e.stopPropagation(); S.click(); setBinds({}); store.set("keys", {}); showKeys(); });
    showKeys();
    el.querySelector(".data-reset").addEventListener("click", e => {
      e.stopPropagation(); S.click();
      openModal("記録を消す", "RESET", "<p>各ミッションのベスト記録・キャンペーンの進み具合・保存したリザルト画面・練習飛行の記録を<b>すべて消します</b>。元に戻せません。設定とキーの割り当ては残ります。</p>",
        [{ label: "やめる", pri: true, fn: showSettings }, { label: "消す", fn: () => {
          for (const k of ["best", "campaign", "replays", "trained", "seenHelp", "lastMission"]) try { localStorage.removeItem("sky-debrief:" + k); } catch (err) { /* できなくてもよい */ }
          menuSel = 0;
          closeModal();
          if (mode === "menu") showMenu();
        } }]);
    });
    const show = () => {
      el.querySelectorAll("[data-v]").forEach(b => { const v = opts[b.dataset.v]; b.textContent = b.dataset.v === "sens" ? `×${v.toFixed(1)}` : `${Math.round(v * 100)}%`; });
      el.querySelectorAll(".seg button").forEach(b => {
        const cur = b.dataset.k === "quality" ? (LOW ? "low" : "high") : b.dataset.k === "lang" ? (window.LANG || "ja") : String(opts[b.dataset.k]);
        b.classList.toggle("on", cur === b.dataset.val);
      });
    };
    el.querySelectorAll("input[type=range]").forEach(r => r.addEventListener("input", () => {
      opts[r.dataset.k] = +r.value; applySettings(); show();
      if (r.dataset.k === "sfx") S.click();
    }));
    el.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation(); S.click();
      if (b.dataset.k === "lang") { // 言語：保存して読み込み直す（画面の文字を作り直すため）
        if ((window.LANG || "ja") === b.dataset.val) return;
        const go = () => { opts.lang = b.dataset.val; store.set("settings", opts); location.reload(); };
        if (g && (mode === "pause" || mode === "play"))
          openModal("言語の変更", "LANGUAGE", "<p>言語を変えるとページを読み込み直すため、<b>出撃中のミッションは中断</b>されます。</p>",
            [{ label: "やめる", pri: true, fn: showSettings }, { label: "中断して変更する", fn: go }]);
        else go();
        return;
      }
      if (b.dataset.k === "quality") {
        if ((LOW ? "low" : "high") === b.dataset.val) return;
        if (g && (mode === "pause" || mode === "play")) { // 出撃中は、ミッションが終わってしまうことを確かめてから
          openModal("画質の変更", "QUALITY", "<p>画質を変えるとページを読み込み直すため、<b>出撃中のミッションは中断</b>されます。</p>",
            [{ label: "やめる", pri: true, fn: showSettings }, { label: "中断して変更する", fn: toggleQuality }]);
          return;
        }
        toggleQuality(); return;
      }
      opts[b.dataset.k] = b.dataset.k === "hud" ? +b.dataset.val : b.dataset.val === "true"; applySettings(); show();
    }));
    show();
  }
  // 同じミッションをもう一度（装備はそのまま）
  function retry() {
    closeModal();
    if (screen) { screen.destroy(); screen = null; }
    mode = "loadout";
    startGame();
  }

  // ------------------------------------------------------------ 出撃とリザルト
  function startGame() {
    if (mode === "play") return;
    Debrief.initAudio();
    stopVoice();
    // 前の出撃の AWACS の声を止める（やり直し・一時停止中に抜けたとき、再開で鳴り出さないように）
    radioEl.pause(); radioEl.held = radioEl.hiddenHold = false;
    if (TOUCH && !Q.has("touch")) { // スマホでは全画面・横向きにする（できない端末では何もしない）
      const de = document.documentElement;
      try { const r = de.requestFullscreen && !document.fullscreenElement && de.requestFullscreen({ navigationUI: "hide" }); if (r) r.then(() => window.screen.orientation && window.screen.orientation.lock && window.screen.orientation.lock("landscape").catch(() => {})).catch(() => {}); } catch (err) { /* できなくてもよい */ }
    }
    touchUI.reset();
    applyTime(); // リザルト画面のリプレイで変わっていることがあるので
    setOverlay(null);
    showGameLayers(true);
    g = newGame();
    if (M.training) g.skill = newSkill();
    buildDyn();
    mode = "play";
    music("combat");
    S.lock();
    if (!store.get("seenHelp", false) && TEST == null) { // はじめての出撃では、先に操作説明を出す
      store.set("seenHelp", true);
      mode = "pause";
      showHelp(() => { mode = "play"; });
    }
  }

  // キャンペーンで進んだときの物語の場面（idx はクリアしたミッションの番号）
  let storyPending = null;
  function showStory() {
    const idx = storyPending, M0 = MISSIONS[idx]; storyPending = null;
    openModal(idx + 1 < MISSIONS.length ? "作戦の記録" : "キャンペーン完了", `CHAPTER ${idx + 1}`,
      `<p class="story">${esc(M0.story || "")}</p>${idx + 1 < MISSIONS.length ? `<p class="story-next">次の作戦：MISSION ${String(idx + 2).padStart(2, "0")}「${esc(MISSIONS[idx + 1].name)}」が開いた</p>` : `<p class="story-next">すべての作戦を完了した。お疲れさま、KESTREL 1。</p>`}`,
      [{ label: "OK", pri: true, fn: closeModal }]);
  }
  function toDebrief() {
    mode = "debrief";
    radioEl.pause();
    music("debrief");
    showGameLayers(false);
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const data = {
      operation: M.operation, missionNo: M.missionNo, missionId: M.id, time: M.time, place: M.place, storms: M.storms, missionName: M.name, missionNameEn: M.nameEn,
      callsign: PLAYER.callsign, aircraft: g.p.plane || PLAYER.aircraft, timeLimit: M.timeLimit, base: M.base, footer: "SKY DEBRIEF",
      date: `${now.getUTCFullYear()}.${pad(now.getUTCMonth() + 1)}.${pad(now.getUTCDate())}  ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}Z`,
      result: g.result, reason: g.reason,
      timeSec: Math.round(g.time),
      shots: g.shots, hits: g.hits,
      damage: Math.round(100 - g.p.hp),
      weapon: SPECIALS[LOAD.special].short,
      difficulty: DF().en, scoreMul: DF().score, refPts: refPoints(M),
      wingmen: g.allies.filter(a => !a.escort).map(a => ({ name: a.name, alive: a.alive })),
      stealth: M.radar ? !g.detected : undefined,
      escortHp: M.escort ? Math.round(Math.max(0, (g.allies.find(a => a.escort) || { hp: 0 }).hp) / M.escort.hp * 100) : undefined,
      path: g.path, pathDt: PATH_DT,
      tracks: [
        ...g.enemies.filter(e => e.type === "air").map(e => ({ name: e.name, side: "enemy", pts: e.track, t0: e.t0 || 0, dt: PATH_DT })),
        ...g.allies.map(a => ({ name: a.name, side: "ally", pts: a.track, t0: 0, dt: PATH_DT })),
      ],
      targets: g.enemies.map(e => ({ t: Math.round(e.killedAt), type: e.type, name: e.name, pts: e.pts, by: e.by,
        x: clamp(e.x / W, 0.02, 0.98), y: clamp(e.y / H, 0.02, 0.98), z: renderAlt(e), primary: e.primary, destroyed: e.dead })),
    };
    const sc = Debrief.evaluate(data); // 一番よい評価を覚えておく
    saveReplay(data, sc);
    if ((!IS_TEST || Q.has("saverec")) && !M.training) { const h = hangar(); h.credits += sc.credits || 0; saveHangar(h); } // 報酬を格納庫に貯める
    if (M.training && g.result === "success") store.set("trained", true);
    if (sc.rank && !M.training) { // 一番よい評価・得点・クリア時間を、それぞれ覚えておく（更新したものはリザルト画面で知らせる）
      const best = store.get("best", {}), order = "SABCD", nr = data.newRecord = {};
      const b = typeof best[M.id] === "string" ? { rank: best[M.id] } : best[M.id] || {}; // 古い形式（評価の文字だけ）も読む
      if (!b.rank || order.indexOf(sc.rank) < order.indexOf(b.rank)) { b.rank = sc.rank; b.diff = DF().en; nr.rank = true; }
      if (!b.score || sc.total > b.score) { b.score = sc.total; nr.score = true; }
      if (!b.time || data.timeSec < b.time) { b.time = data.timeSec; nr.time = true; }
      b.clears = (b.clears || 0) + 1;
      best[M.id] = b; store.set("best", best);
    }
    // キャンペーンで、まだクリアしていない次のミッションをクリアしたら進める（物語の場面を出す）
    const idx = MISSIONS.indexOf(M), advanced = campaign && g.result === "success" && idx === campaignCleared();
    if (advanced) { store.set("campaign", idx + 1); storyPending = idx; } // 物語の場面は、次にミッション選択を開いたときに出す（もう一度・出撃準備へを選んでも見逃さない）
    const toMenu = () => {
      screen.destroy(); screen = null;
      if (advanced && idx + 1 < MISSIONS.length) menuSel = idx + 1;
      showMenu();
    };
    screen = Debrief.show(data, {
      root: viewport,
      actions: [
        { label: "ミッション選択へ", key: "", fn: toMenu },
        { label: "もう一度", key: "r", fn: () => retry() },
        ...(M.training ? [] : [{ label: "出撃準備へ", key: "l", fn: () => { screen.destroy(); screen = null; showLoadout(); } }]),
      ],
      instant: DBG.instant, // 確認用：演出を飛ばす
      onContinue: () => { screen.destroy(); screen = null; showMenu(); },
    });
  }

  // ------------------------------------------------------------ 格納庫（クレジットで機体と強化を買う）
  function showHangar(after) {
    const el = openModal("格納庫", "HANGAR", `<div class="hangar"></div>`, [{ label: "閉じる", pri: true, fn: () => { closeModal(); if (after) after(); } }]);
    const box = el.querySelector(".hangar");
    const bar = (label, v, lo, hi) => `<span class="hg-stat"><i>${label}</i><b style="width:${Math.round(clamp((v - lo) / (hi - lo), 0.05, 1) * 100)}%"></b></span>`;
    const render = () => {
      const h = hangar();
      box.innerHTML = `<p class="hg-cr">所持クレジット <b>${h.credits.toLocaleString()}</b> Cr<small>ミッションを終えるともらえる報酬が貯まります</small></p>
        <h4>機体</h4><div class="hg-list">${Object.entries(AIRCRAFT).map(([id, a]) => {
          const own = h.owned.includes(id), use = h.plane === id, cb = canBuy(h, "plane", id);
          return `<div class="hg-item${use ? " on" : ""}"><div class="hg-name"><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div>
            <div class="hg-stats">${bar("速さ", a.speed, 0.8, 1.15)}${bar("旋回", a.turn, 0.8, 1.15)}${bar("装甲", a.armor, 0.6, 1.5)}${bar("ミサイル", 30 + a.missiles, 18, 42)}${bar("チャフ", a.chaff, 0, CHAFF_MAX)}</div>
            <button data-plane="${id}" ${use || (!own && !cb.ok) ? "disabled" : ""}>${use ? "使用中" : own ? "使う" : `買う ${a.price.toLocaleString()} Cr`}</button></div>`;
        }).join("")}</div>
        <h4>強化</h4><div class="hg-list">${Object.entries(UPGRADES).map(([id, u]) => {
          const lv = h.ups[id] || 0, cb = canBuy(h, "up", id), max = lv >= u.prices.length;
          return `<div class="hg-item"><div class="hg-name"><b>${esc(u.name)}</b><small>${esc(u.desc)}　段 ${lv} / ${u.prices.length}</small></div>
            <div class="hg-stats"><span class="hg-lv">${"◆".repeat(lv)}${"◇".repeat(u.prices.length - lv)}</span></div>
            <button data-up="${id}" ${cb.ok ? "" : "disabled"}>${max ? "最大" : `買う ${u.prices[lv].toLocaleString()} Cr`}</button></div>`;
        }).join("")}</div>`;
      box.querySelectorAll("[data-plane]").forEach(b => b.addEventListener("click", e => {
        e.stopPropagation();
        const h2 = hangar(), id = b.dataset.plane;
        if (!h2.owned.includes(id)) { const c = canBuy(h2, "plane", id); if (!c.ok) { S.empty(); return; } h2.credits -= c.price; h2.owned.push(id); S.lock(); }
        else S.click();
        h2.plane = id; saveHangar(h2); render();
      }));
      box.querySelectorAll("[data-up]").forEach(b => b.addEventListener("click", e => {
        e.stopPropagation();
        const h2 = hangar(), id = b.dataset.up, c = canBuy(h2, "up", id);
        if (!c.ok) { S.empty(); return; }
        h2.credits -= c.price; h2.ups[id] = (h2.ups[id] || 0) + 1; saveHangar(h2); S.lock(); render();
      }));
    };
    render();
  }

  // ------------------------------------------------------------ 過去のリザルト（飛行記録）
  //   ミッションごとに最近 REPLAY_PER 回ぶんを localStorage の "replays" に保存し、ミッション選択の「記録」から開く
  //   数を小さく丸めて保存する。入りきらないときは古いものから消す
  const REPLAY_PER = 3;
  const roundDeep = v => Array.isArray(v) ? v.map(roundDeep) : typeof v === "number" ? (Math.abs(v) < 10 ? Math.round(v * 1e4) / 1e4 : Math.round(v)) : v;
  function saveReplay(data, sc) {
    if ((IS_TEST && !Q.has("saverec")) || M.training) return; // 確認用の出撃は保存しない（&saverec で保存）
    const { newRecord, instant, ...rest } = data;
    const rec = { id: M.id, at: Date.now(), rank: sc.rank, total: sc.total, result: data.result,
      data: { ...rest, path: roundDeep(rest.path), tracks: rest.tracks.map(t => ({ ...t, pts: roundDeep(t.pts) })) } };
    let list = [rec, ...store.get("replays", [])];
    list = list.filter((r, i) => list.slice(0, i).filter(o => o.id === r.id).length < REPLAY_PER); // ミッションごとに新しい順に残す
    while (list.length) {
      try { localStorage.setItem("sky-debrief:replays", JSON.stringify(list)); return; } catch (e) { list.pop(); } // いっぱいなら古いものを消す
    }
  }
  function showReplays() {
    const list = store.get("replays", []);
    const when = t => { const d = new Date(t), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}.${z(d.getMonth() + 1)}.${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
    const el = openModal("記録", "FLIGHT RECORDS", list.length
      ? `<p class="rp-note">ミッションごとに最近 ${REPLAY_PER} 回ぶんのリザルト画面を見返せます。</p><ul class="replays">${list.map((r, i) => `<li><button data-i="${i}">
          <span class="rp-m">MISSION ${String(r.id).padStart(2, "0")}　${esc(r.data.missionName)}</span>
          <span class="rp-r ${r.result === "success" ? "ok" : "ng"}">${r.result === "success" ? `${r.rank || "-"}　${(r.total || 0).toLocaleString()} pts` : "失敗"}</span>
          <span class="rp-d">${when(r.at)}　${esc(r.data.difficulty || "")}</span></button></li>`).join("")}</ul>`
      : `<p class="rp-note">まだ記録がありません。ミッションを終えると、ここにリザルト画面が残ります。</p>`,
      [{ label: "閉じる", pri: true, fn: closeModal }]);
    el.querySelectorAll(".replays button").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); S.click(); openReplay(list[+b.dataset.i].data); }));
  }
  function openReplay(data) {
    closeModal();
    stopVoice();
    setOverlay(null);
    showGameLayers(false);
    mode = "debrief";
    music("debrief");
    const back = () => { screen.destroy(); screen = null; showMenu(); };
    screen = Debrief.show({ ...data }, { root: viewport, actions: [{ label: "ミッション選択へ", key: "", fn: back }], onContinue: back, instant: DBG.instant });
  }

  // ほかのタブやアプリに切り替えたら、出撃中は一時停止にする
  // 隠れている間は毎フレームの処理が止まるので、声と音もここで止め、戻ったら続きから鳴らす
  document.addEventListener("visibilitychange", () => {
    const ac = Debrief.sfx.ctx;
    if (document.hidden) {
      if (mode === "play") { mode = "pause"; keys.clear(); touchUI.reset(); }
      for (const el of [voice, radioEl]) if (speaking(el)) { el.pause(); el.hiddenHold = true; }
      bgm.suspend(true);
      if (ac) ac.suspend().catch(() => {});
    } else {
      bgm.suspend(false);
      if (ac) ac.resume().catch(() => {});
      if (voice.hiddenHold) { voice.hiddenHold = false; if (mode === "briefing") voice.play().catch(() => {}); }
      // AWACS は一時停止中なので、再開したとき syncPause が続きから鳴らす
      if (radioEl.hiddenHold) { radioEl.hiddenHold = false; radioEl.held = true; }
    }
  });

  // ------------------------------------------------------------ ループ
  let last = performance.now(), autoT = 0, simFrames = 0;
  const AUTO_FIRE = DBG.fire;
  const DBG_KILL = Q.has("kill") ? Q.get("kill").split(",") : [];
  const AUTO_CIRCLE = DBG.circle; // 動作確認用：右に旋回し続ける
  const SIM = DBG.sim; // 動作確認用：1 フレームで何回進めるか
  // 確認用：自動操縦（tests/bot.js。キーやタッチの画面に、人と同じ入力を出す）。&bot=pc / &bot=touch
  let bot = null;
  if (Q.has("bot") && document.readyState === "loading") document.write('<script src="tests/bot.js"><\/script>'); // game.js のすぐ後に読む（最初のフレームより前）
  const botReady = () => bot || (window.SkyBot && (bot = window.SkyBot({ keys, pressed, g: () => g, M: () => M, W: () => W, H: () => H, groundAt, shielded }, Q.get("bot"))));
  function frame(now) {
    // 1 フレームの時間。重い端末で間隔が長くなっても時間が遅れないよう、0.033 秒ずつに分けて進める（最大 0.25 秒ぶん）
    const real = clamp((now - last) / 1000, 0, 0.25); // フレームの時刻が前後してもマイナスにしない
    const steps = Math.max(1, Math.ceil(real / 0.033)), dt = real / steps;
    last = now;
    if (TOUCH && mode === "play" && CH > CW) mode = "pause"; // スマホが縦向きになったら止める
    pollPad();
    if (mode === "play" && g) autoQuality(real);
    if (mode === "play" && g && DBG_KILL.length && g.time > 1) // 確認用：名前の敵を、書いた順に毎フレーム壊そうとする（守られていれば効かない）
      for (const n of DBG_KILL) { const e = g.enemies.find(o => o.name === n && !o.dead); if (e) damageEnemy(e, 1e6, "player"); }
    engine.update(!IS_SIM && (mode === "play" || mode === "ending") && g && g.p.alive, g ? g.p.spd : 0, real);
    if (modal) modalKeys(); // 小窓が開いている間は、ほかのキーを受け付けない
    else if (mode === "menu") menuKeys();
    if (mode === "menu") drawMenuMap(now);
    else if (mode === "briefing" && bf) { briefingKeys(); if (bf && mode === "briefing") drawBriefMap(now); }
    else if (mode === "loadout") { if (hit("Enter")) startGame(); else if (hit("Escape")) showBriefing(); }
    else if (mode === "play" && hit("p", "Escape")) mode = "pause";
    else if (mode === "pause" && hit("p", "Escape")) mode = "play";
    else if (mode === "pause" && hit("q")) showMenu();
    else if (mode === "pause" && hit("r")) retry();
    else if (mode === "pause" && hit("h")) showHelp();
    else if (mode === "pause" && hit("o")) showSettings();
    else if (mode === "pause" && pauseEl && hit("ArrowUp", "ArrowDown", "Enter")) pauseNav(); // 上下で選んで決定（キーボード・ゲームパッド）
    if (hit("v") && (mode === "play" || mode === "pause")) view = view === "chase" ? "top" : "chase";
    if (AUTO_FIRE && mode === "play") { // 動作確認用：撃ち続ける
      keys.add(" ");
      if (AUTO_CIRCLE) keys.add("d");
      if (Math.floor(now / 700) !== autoT) { autoT = Math.floor(now / 700); pressed.add("x"); if (g.p.special !== "none" && autoT % 4 === 0) pressed.add("e"); }
    }
    const slow = g && g.kc && g.kc.slow && g.kc.t < 0.7 && !opts.calm ? 0.4 : 1; // 撃墜カメラの間だけ少しスロー
    const n = Q.has("bot") && !botReady() ? 0 : SIM > 1 ? SIM : steps; // 自動操縦は読み込めてから動かす
    if (mode === "play" || mode === "ending") for (let i = 0; i < n && (mode === "play" || mode === "ending"); i++) {
      if (bot && mode === "play" && g) bot.step(SIM > 1 ? 0.033 : dt);
      update(SIM > 1 ? 0.033 : dt * slow);
      pressed.clear(); // 押した瞬間の入力（武器の切り替えなど）は 1 回だけ効かせる
    }
    if ((mode === "play" || mode === "pause" || mode === "ending") && g) { render3d(real); if (!DBG.shot) drawHud(now); else ctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height); }
    if (SIM > 1 && g && ++simFrames % 3 === 0) console.log("SIM", M.id, "order=" + g.order, mode, "t=" + g.time.toFixed(1), "x=" + Math.round(g.p.x), "y=" + Math.round(g.p.y), "z=" + Math.round(g.p.z), "hp=" + Math.round(g.p.hp), "dead=" + g.enemies.filter(e => e.dead).map(e => e.name + ":" + e.by).join(","), "sp=" + g.p.sp, "hits=" + g.hits + "/" + g.shots,
      "tac=" + Object.entries(g.tacN).map(([k, v]) => k + ":" + v).join(","));
    touchUI.sync();
    syncPause();
    pressed.clear();
    requestAnimationFrame(frame);
  }

  document.fonts && document.fonts.load(`700 20px 'Chakra Petch'`).catch(() => {});
  requestAnimationFrame(frame);

  // ------------------------------------------------------------ 起動と確認用の URL
  //   ?m=2                 ミッション 2 を選んだ状態で始める
  //   ?screen=briefing     ブリーフィングから（音声なし）    ?screen=loadout  出撃準備から
  //   ?test=combat         戦闘中の場面から（画像撮影用）    ?test=end  ミッション終了直前から
  //   ?test=play           何もいじらずに出撃から    &fire=1  機銃と武器を自動で撃ち続ける    &circle=1  旋回し続ける
  //   &sim=40              1 フレームで 40 回進める（早送り）    &instant  リザルト画面の演出を飛ばす
  //   &wing=2 &sp=bomb     僚機の数・特殊兵装を指定
  if (Q.has("m")) menuSel = clamp(+Q.get("m") - 1, 0, MISSIONS.length - 1);
  if (Q.has("wing")) LOAD.wingmen = clamp(+Q.get("wing"), 0, 2);
  if (Q.has("sp") && SPECIALS[Q.get("sp")]) LOAD.special = Q.get("sp");
  if (Q.has("diff") && DIFFS[Q.get("diff")]) LOAD.difficulty = Q.get("diff"); // 確認用：難易度（easy / normal / hard）
  // 格納庫より前にクリアしたミッションの報酬：最初の 1 回だけ、保存しているベスト得点からクレジットを足す（リザルト画面と同じ計算：成功は得点の 1.5 倍）
  if (!store.get("creditsInit", false)) {
    const best = store.get("best", {}), h = hangar();
    for (const id in best) if (best[id] && best[id].score) h.credits += Math.round(best[id].score * 1.5 / 10) * 10;
    saveHangar(h); store.set("creditsInit", true);
  }
  const TEST = DBG.test;
  if (Q.get("screen") === "briefing") { voiceOn = false; showBriefing(); }
  else if (Q.get("screen") === "loadout") { setMission(MISSIONS[menuSel]); showLoadout(); }
  else if (TEST == null) showMenu();
  if (TEST != null) {
    setMission(Q.get("m") === "0" ? TRAINING : MISSIONS[menuSel]);
    startGame();
    const p = g.p;
    if (Q.has("alt")) { const z = +Q.get("alt"); g.p.z = z; for (const al of g.allies) al.z = z + 40; for (const e of g.enemies) if (e.type === "air") e.z = z + (Math.random() - 0.5) * 300; } // 確認用：高度を決める
    for (let i = 0; i < +(Q.get("order") || 0); i++) nextOrder(); // 確認用：僚機への指示を n 回切り替える
    if (TEST === "combat") {
      p.x = 0.55 * W; p.y = 0.5 * H; p.ang = -0.15; p.z = 2200; p.vz = 120; p.bank = 0.5;
      if (Q.has("ang")) p.ang = +Q.get("ang"); // 確認用：自機の向き（ラジアン）
      g.clock = 6;
      for (let i = 0; i <= 120; i++) { // それまでの航跡（自機は途中でロール）
        const t = i * TRAIL_DT, k = 1 - t / 6;
        p.trail.push([p.x - 1500 * k * Math.cos(-0.15) + 120 * Math.sin(t * 0.9) * k, p.y - 1500 * k * Math.sin(-0.15) + 160 * Math.sin(t * 0.7) * k,
          p.z - 500 * k * k, 0.8 * Math.sin(t * 1.3) + (t > 3.2 && t < 4.2 ? (t - 3.2) * TAU : 0), t]);
      }
      g.allies.forEach((a, j) => {
        a.x = p.x - 120 - j * 60; a.y = p.y + 140 - j * 300; a.z = p.z + 40 - j * 100; a.ang = p.ang;
        for (let i = 0; i <= 120; i++) {
          const t = i * TRAIL_DT, k = 1 - t / 6;
          a.trail.push([a.x - 1400 * k * Math.cos(-0.15), a.y - 1400 * k * Math.sin(-0.15) + 90 * Math.sin(t + j) * k, a.z, 0.6 * Math.sin(t * 1.1 + j), t]);
        }
      });
      const air = g.enemies.filter(e => e.type === "air" && !e.primary);
      air.forEach((e, j) => {
        e.x = p.x + 500 + j * 130 + (j % 2) * 200; e.y = p.y - 380 + (j % 4) * 220; e.z = 2200 + [0, -700, 900, 300][j % 4];
        e.engaged = true; e.ang = Math.PI + 0.4 * (j % 3 - 1);
        for (let i = 0; i <= 120; i++) {
          const t = i * TRAIL_DT, a = j + t * (0.5 + 0.1 * j), k = 1 - t / 6;
          e.trail.push([e.x + Math.cos(a) * 160 * k + 700 * k, e.y + Math.sin(a) * 160 * k, e.z + 300 * k * Math.sin(j), 1.2 * Math.sin(t * 0.9 + j), t]);
        }
      });
      addMissile(g.missiles, { x: p.x + 260, y: p.y - 40, z: 2150, ang: 0, spd: 600, target: air[1], life: 4, dmg: 55, turn: 3.6, max: 700, by: "player" }, COL.pMsl);
      g.missiles[0].trail = Array.from({ length: 20 }, (_, i) => [p.x + 60 + i * 10, p.y - 10 - i * 1.5, 2190 - i * 2, 0, 5 + i * TRAIL_DT]);
      for (let i = 0; i < 14; i++) g.bullets.push({ x: p.x + 40 + i * 26, y: p.y - 6 - i * 4, vx: 950, vy: -140, life: 0.8, z: p.z, by: "player" });
      for (let i = 0; i < 6; i++) { // 高射砲の炸裂
        puff(p.x + 260 + i * 150, p.y + (i % 2 ? 140 : -180), p.z + (i - 2) * 110, i * 0.35);
      }
      explode(p.x + 700, p.y - 200, 2300, false);
      if (air[2]) damageEnemy(air[2], 999); // 撃墜されて煙を引いて落ちる敵機
      p.hp = 40;                // 傷ついて煙が出る自機
      g.enemies.forEach(e => { e.gunCd = 5; e.mslCd = 5; e.flakCd = 5; });
      if (p.special !== "none") g.wpn = 1;
      if (p.special === "4aam") g.mlocks = air.slice(0, 3);
    }
    if (TEST === "combat" || TEST === "end") fakeHistory(p);
    if (Q.has("nearescort")) { const es = g.allies.find(a => a.escort); if (es) { const p = g.p; p.ang = es.ang; es.x += Math.cos(es.ang) * 500; es.y += Math.sin(es.ang) * 500; p.x = es.x - Math.cos(es.ang) * 260 + Math.sin(es.ang) * 60; p.y = es.y - Math.sin(es.ang) * 260 - Math.cos(es.ang) * 60; es.trail.length = 0; p.z = es.z + 90; p.vz = 0; p.bank = 0; p.trail.length = 0; } } // 確認用：護衛する機体のすぐ後ろへ
    if (Q.has("at")) g.time = +Q.get("at"); // 確認用：経過時間を進めて始める（守り切りの確認など）
  }
  function fakeHistory(p) {
    g.enemies.forEach((e, i) => { if (i % 3 || (TEST === "end" && e.primary)) { e.dead = true; e.killedAt = 20 + i * 15; e.by = i % 2 ? "ally" : "player"; } });
    g.time = 260; g.shots = 300; g.hits = 170; if (TEST !== "combat") p.hp = 82;
    for (let t = 0; t < 260; t += PATH_DT) {
      g.path.push([0.06 + 0.85 * (t / 260) + 0.04 * Math.sin(t / 9), 0.9 - 0.6 * Math.sin(t / 40) ** 2 + 0.05 * Math.cos(t / 7), 1.1 * Math.sin(t / 6), 1500 + 900 * Math.sin(t / 25)]);
      for (const o of [...g.enemies.filter(e => e.type === "air"), ...g.allies]) {
        const j = o.track.length;
        o.track.push([clamp(o.track[0][0] + 0.08 * Math.sin(t / 10 + j * 0.01), 0, 1), clamp(o.track[0][1] + 0.08 * Math.cos(t / 12), 0, 1), Math.sin(t / 5), (o.z || 2000) + 600 * Math.sin(t / 15)]);
      }
    }
  }
  // 確認用：&incloud で自機を雲の中に置き、氷がたまった状態にする
  if (Q.has("incloud") && g) {
    const c = clouds.list[0];
    Object.assign(g.p, { x: c.x - Math.cos(g.p.ang) * 40, y: c.y - Math.sin(g.p.ang) * 40, z: c.alt, vz: 0 });
    g.ice = +Q.get("incloud") || 0.6;
  }
  // 確認用：&instorm で自機を積乱雲の中に置き、雷に打たれた直後にする
  if (Q.has("instorm") && g && storms.list.length) {
    const c = storms.list[0];
    Object.assign(g.p, { x: c.x - Math.cos(g.p.ang) * 60, y: c.y - Math.sin(g.p.ang) * 60, z: 2500, vz: 0 });
    g.radarOff = RADAR_OFF_SEC; g.bolt = 0.3;
  }
  // 確認用：&viewstorm で積乱雲を少し離れた所から見る
  if (Q.has("viewstorm") && g && storms.list.length) {
    const c = storms.list[0];
    Object.assign(g.p, { x: c.x, y: Math.min(H - 100, c.y + 2200), z: 1800, vz: 0, ang: -Math.PI / 2 });
    if (Q.has("holdbolt")) storms.flash(0); // 確認用：稲妻を出したままにする
  }
  // 確認用：&ui=help / pause / settings で小窓や一時停止メニューを開く（画像撮影用）
  if (Q.get("ui") === "help") showHelp();
  if (Q.get("ui") === "settings") showSettings();
  if (Q.get("ui") === "records") showReplays();
  if (Q.has("credits")) { const h = hangar(); h.credits = +Q.get("credits") || 0; saveHangar(h); } // 確認用：クレジットを決める（保存される）
  if (Q.get("ui") === "hangar") showHangar();
  if (Q.get("ui") === "replay" && store.get("replays", []).length) openReplay(store.get("replays", [])[0].data); // いちばん新しい記録を開く
  if (Q.get("ui") === "pause" && g) mode = "pause";
})();
