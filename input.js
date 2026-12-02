/* 入力：キーボード（割り当ての変更つき）・ゲームパッド・タッチ操作（game.js から分けたもの）
 *   game.js の変数は、引数の C（共有のオブジェクト。getter で今の値を返す）を通して読む
 */
(function () {
  "use strict";
  window.SkyInput = function (C) {
    // ------------------------------------------------------------ 入力
    const keys = new Set();
    const pressed = new Set();
    // キーの割り当て（設定で変えられる）。ゲームの中では元のキー（下の key）で判定し、押されたキーを置き換える
    const ACTIONS = [
      { key: "a", name: "左に旋回" }, { key: "d", name: "右に旋回" }, { key: "w", name: "上昇" }, { key: "s", name: "下降" },
      { key: "ArrowUp", name: "加速" }, { key: "ArrowDown", name: "減速" }, { key: " ", name: "機銃" }, { key: "x", name: "ミサイル" },
      { key: "c", name: "ロール" }, { key: "q", name: "チャフ" }, { key: "e", name: "武器の切り替え" }, { key: "f", name: "僚機への指示" }, { key: "v", name: "視点の切り替え" },
      { key: "p", name: "一時停止" },
    ];
    let binds = {}; // { 元のキー: 割り当てたキー }
    let rebind = {}; // { 割り当てたキー: 元のキー }
    function setBinds(b) {
      binds = {}; rebind = {};
      for (const a of ACTIONS) if (b[a.key] && b[a.key] !== a.key) { binds[a.key] = b[a.key]; rebind[b[a.key]] = a.key; }
    }
    setBinds(C.store.get("keys", {}));
    const keyOf = k => binds[k] || k; // その操作に今割り当てているキー
    const keyName = k => ({ " ": "Space", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" }[k] || (k.length === 1 ? k.toUpperCase() : k));
    let capture = null; // 設定画面でキーを待っているとき：押されたキーを渡す関数
    const normKey = e => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    // 出撃中だけ置き換える（一時停止中は一時停止のキーだけ。メニューの R・H・O・Q とぶつからないように）
    const mapKey = k => rebind[k] && (C.mode === "play" || C.mode === "ending" || (C.mode === "pause" && rebind[k] === "p")) ? rebind[k] : k;
    window.addEventListener("keydown", e => {
      if (capture) { e.preventDefault(); const f = capture; capture = null; f(normKey(e)); return; }
      if (C.mode === "play" && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
      const k = mapKey(normKey(e));
      if (!keys.has(k)) pressed.add(k);
      keys.add(k);
    });
    window.addEventListener("keyup", e => { const k = normKey(e); keys.delete(k); keys.delete(mapKey(k)); });
    window.addEventListener("blur", () => keys.clear());
    const down = (...ks) => ks.some(k => keys.has(k));
    const hit = (...ks) => ks.some(k => pressed.has(k));

    // ------------------------------------------------------------ ゲームパッド（Gamepad API。標準の配置）
    //   左スティック：旋回・上昇下降（タッチのスティックと同じ stick を使う）、RT / LT：加速・減速
    //   A：機銃（押している間）  B：ミサイル  X：ロール  Y：武器の切り替え  LB：僚機への指示  START：一時停止  BACK：視点
    //   メニューでは十字キー / 左スティック上下で選び、A で決定、B で戻る
    const PAD = { 0: " ", 1: "x", 2: "c", 3: "e", 4: "f", 5: "q", 9: "p", 8: "v", 12: "ArrowUpPad", 13: "ArrowDownPad" };
    let padPrev = [], padAxisPrev = 0, padUsed = false;
    function pollPad() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = [...pads].find(p => p && p.connected);
      if (!gp) { // 抜けたとき：押したままのボタンを離したことにする（撃ち続けないように）
        if (padPrev.hold) for (const k in padPrev.hold) if (padPrev.hold[k]) keys.delete(k);
        padPrev = [];
        if (padUsed) { padUsed = false; stick.x = stick.y = 0; }
        return;
      }
      const b = i => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
      const now = gp.buttons.map((_, i) => b(i));
      const edge = i => now[i] && !padPrev[i];
      const ax = Math.abs(gp.axes[0] || 0) > 0.15 ? gp.axes[0] : 0, ay = Math.abs(gp.axes[1] || 0) > 0.15 ? gp.axes[1] : 0;
      if (ax || ay || now.some(Boolean)) padUsed = true;
      if (!padUsed) return;
      if (C.mode === "play") {
        stick.x = ax; stick.y = ay;
        const hold = (on, k) => { if (on) { if (!keys.has(k)) pressed.add(k); keys.add(k); } else if (padPrev.hold && padPrev.hold[k]) keys.delete(k); };
        const h = { " ": now[0], ArrowUp: now[7], ArrowDown: now[6] };
        for (const k in h) hold(h[k], k);
        now.hold = h;
        for (const i of [1, 2, 3, 4, 5, 8, 9]) if (edge(i)) pressed.add(PAD[i]);
      } else {
        if (padPrev.hold) for (const k in padPrev.hold) if (padPrev.hold[k]) keys.delete(k); // 押したままのボタンを離したことにする
        // メニュー・ブリーフィング・一時停止：A＝Enter、B＝Escape、上下で選ぶ
        if (edge(0)) pressed.add("Enter");
        if (edge(1)) pressed.add("Escape");
        if (edge(9)) pressed.add(C.mode === "pause" ? "p" : "Enter");
        const v = edge(12) || (ay < -0.6 && padAxisPrev >= -0.6) ? -1 : edge(13) || (ay > 0.6 && padAxisPrev <= 0.6) ? 1 : 0;
        if (v) pressed.add(v < 0 ? "ArrowUp" : "ArrowDown");
        padAxisPrev = ay;
        if (C.mode !== "pause") stick.x = stick.y = 0;
      }
      padPrev = now;
    }
    window.addEventListener("gamepadconnected", () => { padUsed = true; });

    // ------------------------------------------------------------ タッチ操作（スマホ）
    //   左半分：指を置いた所がスティックの中心になる（左右で旋回、上下で上昇・下降）
    //   右下：ボタン。押している間だけ効くもの（機銃・加速・減速）はキーを押したままにし、
    //   1 回だけのもの（ミサイルなど）はキーを 1 回押したことにする
    const stick = { x: 0, y: 0 };
    const touchUI = (() => {
      const el = document.createElement("div");
      el.id = "touch";
      el.innerHTML = `
        <div class="t-zone"><div class="t-base"><div class="t-knob"></div></div></div>
        <div class="t-top"><button data-tap="p" aria-label="一時停止">II</button><button data-tap="v">VIEW</button><button class="t-wing" data-tap="f">WING</button></div>
        <div class="t-btns">
          <button class="t-acc" data-hold="ArrowUp">加速</button><button class="t-brk" data-hold="ArrowDown">減速</button>
          <button class="t-gun" data-hold=" ">GUN</button><button class="t-msl" data-tap="x">MSL</button>
          <button class="t-wpn" data-tap="e">WPN</button><button class="t-roll" data-tap="c">ROLL</button><button class="t-chaff" data-tap="q">CHAFF</button>
        </div>
        <div class="t-rotate">横向きにしてください<small>ROTATE YOUR DEVICE</small></div>`;
      document.body.appendChild(el);
      for (const b of el.querySelectorAll("button")) {
        const hold = b.dataset.hold, tap = b.dataset.tap;
        b.addEventListener("pointerdown", e => {
          e.preventDefault();
          try { b.setPointerCapture(e.pointerId); } catch (err) { /* なくてもよい */ }
          b.classList.add("on");
          if (hold) { if (!keys.has(hold)) pressed.add(hold); keys.add(hold); }
          if (tap) pressed.add(tap);
        });
        const up = () => { b.classList.remove("on"); if (hold) keys.delete(hold); };
        b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
        b.addEventListener("contextmenu", e => e.preventDefault());
      }
      // スティック
      const zone = el.querySelector(".t-zone"), base = el.querySelector(".t-base"), knob = el.querySelector(".t-knob");
      const R = 56; // 指を R px 動かすといっぱいに倒れる
      let sid = null, ox = 0, oy = 0;
      const place = (x, y) => { base.style.left = x + "px"; base.style.top = y + "px"; };
      const resetBase = () => place(Math.min(130, C.CW * 0.16), C.CH - Math.min(130, C.CH * 0.3));
      const dead = v => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      const moveTo = (x, y) => {
        let dx = (x - ox) / R, dy = (y - oy) / R;
        const l = Math.hypot(dx, dy);
        if (l > 1) { dx /= l; dy /= l; }
        stick.x = dead(dx); stick.y = dead(dy);
        knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
      };
      const release = e => {
        if (e.pointerId !== sid) return;
        sid = null; stick.x = stick.y = 0;
        knob.style.transform = ""; base.classList.remove("on"); resetBase();
      };
      zone.addEventListener("pointerdown", e => {
        e.preventDefault();
        if (sid != null) return;
        sid = e.pointerId; ox = e.clientX; oy = e.clientY;
        try { zone.setPointerCapture(sid); } catch (err) { /* なくてもよい */ }
        place(ox, oy); base.classList.add("on"); moveTo(ox, oy);
      });
      zone.addEventListener("pointermove", e => { if (e.pointerId === sid) moveTo(e.clientX, e.clientY); });
      zone.addEventListener("pointerup", release); zone.addEventListener("pointercancel", release);
      // 一度でも画面に触れたらタッチ操作を出す（タッチもできるパソコンなど）
      document.body.classList.toggle("touch", C.TOUCH);
      window.addEventListener("touchstart", () => { if (!C.TOUCH) { C.TOUCH = true; document.body.classList.add("touch"); C.resize(); } }, { passive: true });
      window.addEventListener("resize", resetBase);
      resetBase();
      let last = "";
      return {
        // 画面の状態に合わせて、出すボタンを変える（毎フレーム呼ぶ）
        sync() {
          const portrait = C.CH > C.CW;
          const st = !C.TOUCH || !(C.mode === "play" || C.mode === "pause" || C.mode === "ending") ? "off"
            : `${C.mode}${portrait ? " portrait" : ""}${C.g && C.g.p.special !== "none" ? " sp" : ""}${C.g && C.g.allies.some(a => !a.escort) ? " wing" : ""}`;
          if (st === last) return;
          last = st;
          el.className = st;
          if (C.mode !== "play" && sid != null) release({ pointerId: sid });
          if (C.mode !== "play") for (const b of el.querySelectorAll("button.on")) b.classList.remove("on");
        },
        reset() { for (const b of el.querySelectorAll("[data-hold]")) keys.delete(b.dataset.hold); stick.x = stick.y = 0; },
      };
    })();

    return {
      keys,
      pressed,
      down,
      hit,
      pollPad,
      stick,
      touchUI,
      ACTIONS,
      keyOf,
      keyName,
      setBinds,
      setCapture: f => { capture = f; },
      binds: () => binds,
    };
  };
})();
