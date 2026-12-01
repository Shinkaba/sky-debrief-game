/* デモ用のデータと操作。
 *   R : もう一度再生    F : 成功 / 失敗のデータを切り替え
 *   URL に ?instant を付けると演出なしで最終状態を表示
 */
(function () {
  "use strict";

  // サンプルは missions.js のミッション 1 から作る（場所・時間帯・積乱雲・目標がゲームと同じになる）
  const M = window.MISSIONS[0], KIND = window.Rules.KIND; // 撃破した時刻は、目標の並びの順に 27 秒ずつ
  const SAMPLE = {
    operation: M.operation,
    missionNo: M.missionNo, missionId: M.id,
    missionName: M.name, missionNameEn: M.nameEn,
    place: M.place, time: M.time, storms: M.storms, base: M.base,
    date: "2026.11.29  04:12Z",
    result: "success",
    callsign: "KESTREL 1",
    aircraft: "XF-9 VERMILION",
    weapon: "4AAM", difficulty: "NORMAL", scoreMul: 1, refPts: window.Rules.refPoints(M),
    wingmen: [{ name: "KESTREL 2", alive: true }],
    timeSec: 512, timeLimit: M.timeLimit,
    shots: 64, hits: 49,
    damage: 18,
    footer: "SKY DEBRIEF",
    targets: M.spawns.map(([kind, name, pts, x, y, primary], i) =>
      ({ t: 40 + i * 27, type: KIND[kind].type, name, pts, x, y, primary: !!primary, by: i % 4 === 3 ? "ally" : "player" })),
  };

  const FAILED = {
    ...SAMPLE,
    result: "failed",
    date: "2026.11.29  04:27Z",
    timeSec: 900, shots: 80, hits: 38, damage: 74,
    targets: SAMPLE.targets.map(t =>
      ["空母 アルゴス", "敵エース 灰狼2", "敵早期警戒機", "燃料貯蔵施設", "フリゲート ネレウス"].includes(t.name) // ゲームの記録と同じく、残った目標は destroyed: false
        ? { ...t, destroyed: false } : t),
  };

  // ゲームの飛行記録の代わりに、サンプル用の航跡を作る
  //   path:   自機の位置 [x, y, 傾き, 高度m] を pathDt 秒ごとに（x, y は 0〜1）
  //   tracks: 敵機ごとの { pts: [[x, y, 傾き, 高度m], ...], t0, dt }
  function synthFlight(d) {
    const DT = 0.5, base = { t: 0, x: d.base.x, y: d.base.y };
    const keys = [base, ...d.targets.filter(t => t.destroyed !== false).sort((a, b) => a.t - b.t), { ...base, t: d.timeSec }];
    const path = [];
    let prevAng = null, bank = 0;
    for (let t = 0; t <= d.timeSec; t += DT) {
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1].t < t) i++;
      const a = keys[Math.max(0, i - 1)], b = keys[i], c = keys[i + 1], e = keys[Math.min(keys.length - 1, i + 2)];
      const u = Math.min(1, Math.max(0, (t - b.t) / Math.max(1e-6, c.t - b.t)));
      const cr = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
      const wob = Math.sin(Math.PI * u); // 目標と目標の間で少し寄り道する
      const x = cr(a.x, b.x, c.x, e.x) + 0.035 * wob * Math.sin(t / 7);
      const y = cr(a.y, b.y, c.y, e.y) + 0.05 * wob * Math.cos(t / 5);
      const last = path[path.length - 1];
      if (last) {
        const ang = Math.atan2((y - last[1]) * 2000, (x - last[0]) * 4300);
        if (prevAng != null) { let da = ang - prevAng; da = Math.atan2(Math.sin(da), Math.cos(da)); bank += (Math.max(-1.2, Math.min(1.2, da * 6)) - bank) * 0.5; }
        prevAng = ang;
      }
      path.push([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)), bank, 1500 + 800 * Math.sin(t / 30) + 300 * Math.sin(t / 7)]);
    }
    const tracks = d.targets.filter(t => t.type === "air").map((t, j) => {
      const end = t.destroyed === false ? d.timeSec : t.t, w = 0.09 + 0.02 * (j % 3), ph = j * 1.7, pts = [];
      for (let s = 0; s <= end; s += DT) {
        const k = 1 - s / end; // 撃墜された場所に向かって、旋回しながら近づく
        pts.push([t.x + 0.05 * (Math.cos(w * s + ph) - Math.cos(w * end + ph)) + 0.12 * k * Math.cos(ph),
          t.y + 0.08 * (Math.sin(w * s + ph) - Math.sin(w * end + ph)) + 0.15 * k * Math.sin(ph), 1.1 * Math.sin(s / 3 + ph),
          2200 + 900 * Math.sin(s / 20 + ph)]);
      }
      return { name: t.name, pts, t0: 0, dt: DT };
    });
    // 空の目標は、撃墜された時の高さに印を付ける
    let j = 0;
    const targets = d.targets.map(t => {
      if (t.type !== "air") return t;
      const tr = tracks[j++];
      return { ...t, z: tr.pts[tr.pts.length - 1][3] };
    });
    return { ...d, targets, path, pathDt: DT, tracks };
  }

  const params = new URLSearchParams(location.search);
  const instant = params.has("instant");
  const SAMPLE_F = synthFlight(SAMPLE), FAILED_F = synthFlight(FAILED);
  if (params.has("newrec")) SAMPLE_F.newRecord = { score: true, rank: true }; // 確認用：自己ベスト更新の表示
  let data = params.get("result") === "failed" ? FAILED_F : SAMPLE_F;
  let screen = null;

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  function play() {
    if (screen) screen.destroy();
    screen = Debrief.show(data, {
      root: document.getElementById("viewport"),
      instant,
      continueText: "▶ ENTER : CONTINUE　　R : REPLAY　　F : 成功/失敗 切替",
      onContinue: () => toast("ここで次の画面（ハンガーやミッション選択）へ進む"),
    });
  }

  window.addEventListener("keydown", e => {
    if (e.key === "r" || e.key === "R") play();
    if (e.key === "f" || e.key === "F") { data = data === SAMPLE_F ? FAILED_F : SAMPLE_F; play(); }
  });

  if (instant) { play(); return; }
  const start = document.createElement("div");
  start.className = "start";
  start.innerHTML = "<div>▶ CLICK TO START DEBRIEFING<small>クリックでリザルト画面を再生（音が出ます）</small></div>";
  document.body.appendChild(start);
  const go = () => { start.remove(); Debrief.initAudio(); play(); window.removeEventListener("keydown", goKey); };
  const goKey = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
  start.addEventListener("click", go);
  window.addEventListener("keydown", goKey);
})();
