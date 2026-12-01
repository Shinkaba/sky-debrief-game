/* 世界地図の描画（ミッション選択の地図と、ブリーフィングで作戦地域へ寄っていく地図）（game.js から分けたもの）
 *   game.js の変数は、引数の C（共有のオブジェクト。getter で今の値を返す）を通して読む
 */
(function () {
  "use strict";
  window.SkyMap = function (C) {
    // game.js の変数（入口の関数を呼ぶたびに sync() で最新の値を写す）
    let W, H, KIND, ZOOM_SEC, fmtLonLat, HC, TAU, FONT, JP, DPR, M, world, place, view, bf, last;
    const sync = () => ({ W, H, KIND, ZOOM_SEC, fmtLonLat, HC, TAU, FONT, JP, DPR, M, world, place, view, bf, last } = C);
    // ------------------------------------------------------------ 世界地図（worldmap.js）
    //   view = { lon, lat, sx, sy }：地図の真ん中の経度・緯度と、1 度あたりの画面の px（東西・南北）
    //   o.box：光らせる作戦空域、o.marks：ミッションの印 [{ lon, lat, on }]、o.labels：国名などの濃さ（0〜1）
    const WM = window.WorldMap;
    function drawWorldMap(x, w, h, view, o = {}) {
      const P = (lon, lat) => [w / 2 + (lon - view.lon) * view.sx, h / 2 - (lat - view.lat) * view.sy];
      x.fillStyle = "rgba(5,14,22,.9)"; x.fillRect(0, 0, w, h);
      // 経線・緯線（30 度ごと）
      x.strokeStyle = "rgba(47,214,200,.07)"; x.lineWidth = 1;
      for (let lon = -180; lon <= 180; lon += 30) { const a = P(lon, 85), b = P(lon, -85); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
      for (let lat = -60; lat <= 80; lat += 30) { const a = P(-180, lat), b = P(180, lat); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
      const fillPolys = (list, fill, stroke) => {
        x.fillStyle = fill; x.strokeStyle = stroke; x.lineWidth = 1;
        for (const L of list) { x.beginPath(); L.pts.forEach(([lon, lat], i) => { const [px, py] = P(lon, lat); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.closePath(); x.fill(); x.stroke(); }
      };
      fillPolys(WM.LANDS, "rgba(47,214,200,.16)", "rgba(47,214,200,.55)");
      fillPolys(WM.SEAS, "rgba(5,14,22,1)", "rgba(47,214,200,.4)");
      // ミッションの番号の置き場所：印のまわりの 6 か所を順に試し、ほかの印・番号と重ならない所に置く
      const marks = (o.marks || []).map(m => { const [px, py] = P(m.lon, m.lat); return { m, px, py }; });
      const taken = marks.map(k => ({ x0: k.px - 6, y0: k.py - 6, x1: k.px + 6, y1: k.py + 6 }));
      const over = (r, list) => list.some(u => r.x0 < u.x1 && r.x1 > u.x0 && r.y0 < u.y1 && r.y1 > u.y0);
      x.font = `600 10px ${FONT}`;
      for (const k of marks) {
        if (!k.m.label) continue;
        const tw = x.measureText(k.m.label).width;
        const tries = [[8, -6], [8, 12], [-8 - tw, -6], [-8 - tw, 12], [-tw / 2, -12], [-tw / 2, 22]];
        let pick = tries[0];
        for (const t of tries) { const r = { x0: k.px + t[0] - 1, y0: k.py + t[1] - 10, x1: k.px + t[0] + tw + 1, y1: k.py + t[1] + 2 }; if (!over(r, taken)) { pick = t; break; } }
        k.lx = k.px + pick[0]; k.ly = k.py + pick[1];
        taken.push({ x0: k.lx - 1, y0: k.ly - 10, x1: k.lx + tw + 1, y1: k.ly + 2 });
      }
      if (o.labels > 0) { // 国・海の名前（ミッションの印・番号や、ほかの名前と重ならない所に置く。置けなければ出さない）
        const used = [], hit = (r) => used.some(u => r.x0 < u.x1 && r.x1 > u.x0 && r.y0 < u.y1 && r.y1 > u.y0);
        for (const t of taken) used.push({ x0: t.x0 - 3, y0: t.y0 - 3, x1: t.x1 + 3, y1: t.y1 + 3 }); // 印と番号の場所を先に取っておく
        x.globalAlpha = o.labels; x.textAlign = "center";
        // 大きな国名から先に置く（小さな国名や海の名前は、空いていれば出す）
        const order = WM.LABELS.slice().sort((a, b) => (a.sea - b.sea) || (!!a.small - !!b.small));
        for (const L of order) {
          const [px, py] = P(L.lon, L.lat);
          x.font = L.sea ? `italic 11px ${JP}` : `${L.small ? 10 : 12}px ${JP}`; x.fillStyle = L.sea ? "rgba(127,200,255,.55)" : "rgba(216,243,239,.65)";
          const tw = x.measureText(L.name).width, th = L.small ? 10 : 12;
          const tries = [[0, 0], [0, -th - 2], [0, th + 2], [tw / 2 + 8, 0], [-tw / 2 - 8, 0], [0, -2 * th - 4], [0, 2 * th + 4]];
          for (const [dx, dy] of tries) {
            const r = { x0: px + dx - tw / 2 - 2, y0: py + dy - th, x1: px + dx + tw / 2 + 2, y1: py + dy + 3 };
            if (r.x1 < 0 || r.x0 > w || r.y1 < 0 || r.y0 > h) break; // 地図の外：出さない
            if (hit(r)) continue;
            used.push(r); x.fillText(L.name, px + dx, py + dy); break;
          }
        }
        x.textAlign = "left"; x.globalAlpha = 1;
      }
      if (o.box) { // 作戦空域
        const b = WM.regionBox(o.box, W, H), [ax, ay] = P(b.lon0, b.lat0), [bx, by] = P(b.lon1, b.lat1);
        x.strokeStyle = HC.amber; x.lineWidth = 2; x.strokeRect(ax, ay, Math.max(4, bx - ax), Math.max(3, by - ay));
      }
      for (const m of o.marks || []) { // ミッションの印
        const [px, py] = P(m.lon, m.lat), r = m.on ? 7 : 4;
        x.fillStyle = m.on ? HC.amber : "rgba(255,181,71,.55)"; x.strokeStyle = HC.amber;
        x.beginPath(); x.moveTo(px, py - r); x.lineTo(px + r, py); x.lineTo(px, py + r); x.lineTo(px - r, py); x.closePath(); x.fill();
        if (m.on) { x.beginPath(); x.arc(px, py, 10 + 6 * m.pulse, 0, TAU); x.stroke(); }
        const k = marks.find(q => q.m === m);
        if (m.label) { x.font = `600 10px ${FONT}`; x.fillStyle = m.on ? HC.amber : "rgba(255,181,71,.7)"; x.fillText(m.label, k.lx, k.ly); }
      }
    }
    // 世界全体が入る表示
    const worldView = (w, h) => { const s = Math.min(w / 340, h / 150); return { lon: 10, lat: 12, sx: s, sy: s }; };
    // 作戦空域が地図いっぱい（ブリーフィングの作戦空域の地図と同じ大きさ）になる表示
    function regionView(place, w, h) {
      const b = WM.regionBox(place, W, H), k = Math.min(w / W, h / H) * 0.96;
      return { lon: place.lon, lat: place.lat, sx: k * W / place.span, sy: k * H / b.latSpan };
    }
    // 2 つの表示の間（t：0〜1）。縮尺は掛け算で変え、真ん中はその縮尺に合わせて動かす（目標が画面から外れない）
    function lerpView(a, b, t) {
      const e = t * t * (3 - 2 * t), sx = a.sx * Math.pow(b.sx / a.sx, e), sy = a.sy * Math.pow(b.sy / a.sy, e);
      const f = (1 / a.sx - 1 / sx) / (1 / a.sx - 1 / b.sx || 1);
      return { lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f, sx, sy };
    }

    // 地図の文字：右に書くとはみ出すときは左に書く（ox は印からの間隔）
    function labelIn(x, text, px, py, ox) {
      const w = x.measureText(text).width, cw = x.canvas.width / DPR;
      if (px + ox + w > cw - 4) { x.textAlign = "right"; x.fillText(text, px - ox, py); x.textAlign = "left"; }
      else x.fillText(text, Math.max(4, px + ox), py);
    }
    // ブリーフィングの地図（上から見た作戦空域。台詞に合わせて目標が光る）
    function drawBriefMap(now) {
      const c = bf.canvas, w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) return;
      if (c.width !== Math.round(w * DPR)) { c.width = Math.round(w * DPR); c.height = Math.round(h * DPR); }
      const x = bf.ctx;
      x.setTransform(DPR, 0, 0, DPR, 0, 0);
      x.clearRect(0, 0, w, h);
      // はじめは世界地図。作戦地域へ寄っていき、作戦空域の地図に切り替わる
      const zt = (now - bf.startAt) / 1000;
      if (M.place && zt < ZOOM_SEC + 0.6) {
        const t = Math.max(0, Math.min(1, (zt - 0.6) / (ZOOM_SEC - 0.6)));
        if (zt < ZOOM_SEC) {
          drawWorldMap(x, w, h, lerpView(worldView(w, h), regionView(M.place, w, h), t),
            { box: M.place, labels: 1 - t, marks: [{ lon: M.place.lon, lat: M.place.lat, on: true, pulse: 0.5 + 0.5 * Math.sin(now / 180), label: t < 0.5 ? M.place.name : "" }] });
          x.font = `600 12px ${FONT}`; x.fillStyle = HC.amber; x.fillText(`${M.place.name}　${fmtLonLat(M.place)}`, 10, h - 10);
          return;
        }
        x.globalAlpha = Math.min(1, (zt - ZOOM_SEC) / 0.6); // 作戦空域の地図をふわっと出す
      }
      const k = Math.min(w / W, h / H) * 0.96, ox = (w - W * k) / 2, oy = (h - H * k) / 2;
      const X = v => ox + v * k, Y = v => oy + v * k;
      x.strokeStyle = "rgba(47,214,200,.08)"; x.lineWidth = 1;
      for (let gx = 0; gx <= W; gx += 200) { x.beginPath(); x.moveTo(X(gx), Y(0)); x.lineTo(X(gx), Y(H)); x.stroke(); }
      for (let gy = 0; gy <= H; gy += 200) { x.beginPath(); x.moveTo(X(0), Y(gy)); x.lineTo(X(W), Y(gy)); x.stroke(); }
      x.fillStyle = "rgba(47,214,200,.1)"; x.strokeStyle = "rgba(47,214,200,.5)";
      for (const poly of world.islands) { x.beginPath(); poly.forEach(([px, py], i) => (i ? x.lineTo(X(px), Y(py)) : x.moveTo(X(px), Y(py)))); x.closePath(); x.fill(); x.stroke(); }
      const pulse = 0.5 + 0.5 * Math.sin(now / 180), age = (now - bf.lineAt) / 1000;
      const areaOn = bf.focus.includes("@area"); // 作戦空域
      x.setLineDash([8, 6]); x.strokeStyle = areaOn ? `rgba(255,181,71,${0.5 + 0.5 * pulse})` : "rgba(255,181,71,.4)"; x.lineWidth = areaOn ? 2.5 : 1.5;
      x.strokeRect(X(0), Y(0), W * k, H * k); x.setLineDash([]);
      if (areaOn) { x.font = `600 11px ${FONT}`; x.fillStyle = HC.amber; x.fillText("MISSION AREA", X(0) + 6, Y(0) + 16); }
      x.strokeStyle = HC.amber; x.lineWidth = 2; x.strokeRect(X(M.base.x * W) - 6, Y(M.base.y * H) - 6, 12, 12);
      x.font = `600 10px ${FONT}`; x.fillStyle = HC.amber; x.fillText("START", X(M.base.x * W) + 10, Y(M.base.y * H) + 4);
      if (M.defend) {
        const on = bf.focus.includes("@defend");
        x.strokeStyle = on ? `rgba(89,224,160,${0.5 + 0.5 * pulse})` : "rgba(89,224,160,.6)"; x.lineWidth = on ? 3 : 1.5;
        x.beginPath(); x.arc(X(M.defend.x * W), Y(M.defend.y * H), M.defend.r * k, 0, TAU); x.stroke();
        x.fillStyle = HC.green; x.fillText(M.defend.name, X(M.defend.x * W) + M.defend.r * k + 6, Y(M.defend.y * H) - 6);
      }
      if (M.escort) { // 輸送機の道すじ
        const on = bf.focus.includes("@escort"), R = M.escort.route, last = R[R.length - 1];
        x.strokeStyle = on ? `rgba(89,224,160,${0.5 + 0.5 * pulse})` : "rgba(89,224,160,.6)"; x.lineWidth = on ? 3 : 1.5;
        x.setLineDash([6, 5]); x.beginPath(); R.forEach(([rx, ry], i) => (i ? x.lineTo(X(rx * W), Y(ry * H)) : x.moveTo(X(rx * W), Y(ry * H)))); x.stroke(); x.setLineDash([]);
        x.beginPath(); x.arc(X(last[0] * W), Y(last[1] * H), M.escort.r * k, 0, TAU); x.stroke();
        x.fillStyle = HC.green; x.fillText(M.escort.name, X(R[0][0] * W) + 10, Y(R[0][1] * H) - 8);
        x.textAlign = "center"; x.fillText(M.escort.goal, X(last[0] * W), Y(last[1] * H) + M.escort.r * k + 14); x.textAlign = "left";
      }
      // 目標（実際に置く場所に出す）
      const spawns = bf.spawnPos || (bf.spawnPos = M.spawns.map(([kind, , , nx, ny]) => place(KIND[kind].type, nx * W, ny * H)));
      for (const [sx0, sy0, sr] of M.storms || []) { // 積乱雲
        const on = bf.focus.includes("@storm");
        x.fillStyle = on ? `rgba(150,160,200,${0.25 + 0.25 * pulse})` : "rgba(130,140,170,.25)";
        x.beginPath(); x.arc(X(sx0 * W), Y(sy0 * H), sr * k, 0, TAU); x.fill();
        x.fillStyle = "#e8e27a"; x.font = `600 12px ${FONT}`; x.textAlign = "center"; x.fillText("⚡", X(sx0 * W), Y(sy0 * H) + 4); x.textAlign = "left";
      }
      if (M.convoy) { // 船団の航路と脱出地点
        const on = bf.focus.includes("@convoy"), R = M.convoy.route, last = R[R.length - 1];
        x.strokeStyle = on ? `rgba(255,181,71,${0.5 + 0.5 * pulse})` : "rgba(255,181,71,.55)"; x.lineWidth = on ? 3 : 1.5;
        x.setLineDash([6, 5]); x.beginPath(); R.forEach(([rx, ry], i) => (i ? x.lineTo(X(rx * W), Y(ry * H)) : x.moveTo(X(rx * W), Y(ry * H)))); x.stroke(); x.setLineDash([]);
        x.strokeStyle = HC.red; x.lineWidth = 2; x.strokeRect(X(last[0] * W) - 7, Y(last[1] * H) - 7, 14, 14);
        x.fillStyle = HC.red; labelIn(x, M.convoy.goal, X(last[0] * W), Y(last[1] * H) + 4, 12);
      }
      if (M.radar) { // レーダーの届く範囲
        const on = bf.focus.includes("@radar");
        x.strokeStyle = on ? `rgba(255,181,71,${0.4 + 0.5 * pulse})` : "rgba(255,181,71,.35)"; x.lineWidth = on ? 2 : 1;
        x.setLineDash([4, 4]);
        M.spawns.forEach(([kind], i) => { if (kind === "radar") { x.beginPath(); x.arc(X(spawns[i][0]), Y(spawns[i][1]), M.radar.range * k, 0, TAU); x.stroke(); } });
        x.setLineDash([]);
      }
      M.spawns.forEach(([kind, name, , , , primary], i) => {
        const [px, py] = spawns[i], sx = X(px), sy = Y(py), type = KIND[kind].type;
        const on = bf.focus.includes(name);
        const col = primary ? HC.amber : HC.red;
        x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 1.5;
        const r = kind === "bomber" || kind === "carrier" || kind === "command" ? 7 : 5;
        x.beginPath();
        if (type === "air") { x.moveTo(sx, sy - r); x.lineTo(sx + r, sy + r * 0.8); x.lineTo(sx - r, sy + r * 0.8); x.closePath(); }
        else if (type === "naval") { x.moveTo(sx, sy - r); x.lineTo(sx + r, sy); x.lineTo(sx, sy + r); x.lineTo(sx - r, sy); x.closePath(); }
        else x.rect(sx - r * 0.8, sy - r * 0.8, r * 1.6, r * 1.6);
        x.globalAlpha = on ? 1 : bf.focus.length ? 0.35 : 0.8; x.stroke();
        if (on) {
          x.globalAlpha = 0.25 + 0.25 * pulse; x.fill(); x.globalAlpha = 1;
          const rr = 10 + 6 * pulse + Math.max(0, 1 - age) * 30;
          x.beginPath(); x.arc(sx, sy, rr, 0, TAU); x.stroke();
          // 船団は同じ場所に並ぶので、先頭の 1 隻にだけ「輸送船団」と書く
          const ci = M.convoy ? M.convoy.members.indexOf(name) : -1;
          const label = ci < 0 ? name : ci === 0 ? (M.convoy.groupName || `輸送船団（${M.convoy.members.length} 隻）`) : null;
          if (label && !(ci > 0)) { x.font = `11px ${JP}`; labelIn(x, label, sx, sy - 8, 12); }
          else if (ci < 0) { x.font = `11px ${JP}`; x.fillText(name, sx + 12, sy - 8); }
          if (kind === "bomber") { // 爆撃機の進路
            x.setLineDash([4, 6]); x.strokeStyle = "rgba(255,90,90,.7)";
            x.beginPath(); x.moveTo(sx, sy); x.lineTo(X(M.base.x * W), Y(M.base.y * H)); x.stroke(); x.setLineDash([]);
          }
        }
        x.globalAlpha = 1;
      });
    }

    return {
      drawWorldMap: (...a) => { sync(); return drawWorldMap(...a); },
      worldView: (...a) => { sync(); return worldView(...a); },
      drawBriefMap: (...a) => { sync(); return drawBriefMap(...a); },
    };
  };
})();
