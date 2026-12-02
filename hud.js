/* HUD：3D の上に重ねる計器・印・無線の字幕・地図（game.js から分けたもの）
 *   game.js の変数は、引数の C（共有のオブジェクト。getter で今の値を返す）を通して読む
 */
(function () {
  "use strict";
  window.SkyHud = function (C) {
    // game.js の変数（入口の関数を呼ぶたびに sync() で最新の値を写す）
    let W3, W, H, routeLeft, SPECIALS, ROLES, LOAD, opts, ALT_MAX, GUN_BAND, STRAFE_ALT, OUT_LIMIT, HC, TAU, clamp, dist, fmtTime, esc, FONT, JP, ctx, storms, DPR, HW, HH, HS, TOUCH, M, world, groundAt, g, mode, view, renderAlt, ORDERS, escortLeft, bombImpact, toScreen, last;
    const sync = () => ({ W3, W, H, routeLeft, SPECIALS, ROLES, LOAD, opts, ALT_MAX, GUN_BAND, STRAFE_ALT, OUT_LIMIT, HC, TAU, clamp, dist, fmtTime, esc, FONT, JP, ctx, storms, DPR, HW, HH, HS, TOUCH, M, world, groundAt, g, mode, view, renderAlt, ORDERS, escortLeft, bombImpact, toScreen, last } = C);
    // ------------------------------------------------------------ HUD（3D の上に重ねる）
    function bracket(s, r, color, label) {
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath(); ctx.moveTo(s.x + dx * r, s.y + dy * (r - 8)); ctx.lineTo(s.x + dx * r, s.y + dy * r); ctx.lineTo(s.x + dx * (r - 8), s.y + dy * r); ctx.stroke();
      }
      if (label) { ctx.font = `600 12px ${FONT}`; ctx.fillStyle = color; ctx.fillText(label, s.x - 14, s.y - r - 6); }
    }

    function drawHud(now) {
      const p = g.p;
      ctx.setTransform(DPR * HS, 0, 0, DPR * HS, 0, 0);
      ctx.clearRect(0, 0, HW, HH);
      const haze = Math.max(g.cloud || 0, (g.inCloud || 0) * 0.8);
      if (haze > 0) { ctx.fillStyle = `rgba(150,150,170,${Math.min(0.45, haze * 0.6)})`; ctx.fillRect(0, 0, HW, HH); } // 雲の中
      if (g.ice > 0.02) { // 着氷：画面の縁が白く凍っていく
        const k = g.ice, gr = ctx.createRadialGradient(HW / 2, HH / 2, Math.min(HW, HH) * (0.62 - 0.25 * k), HW / 2, HH / 2, Math.max(HW, HH) * 0.62);
        gr.addColorStop(0, "rgba(200,230,255,0)"); gr.addColorStop(1, `rgba(215,238,255,${0.55 * k})`);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, HW, HH);
      }
      const shade = Math.max(W3.ATM.hud, Math.min(0.5, (g.inCloud || 0) * 0.8)); // 明るい空の時間帯や雲の中は、文字が読めるように画面の上下を少し暗くする
      if (shade > 0) {
        for (const [y0, y1] of [[0, 150], [HH, HH - 190]]) {
          const gr = ctx.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, `rgba(3,8,14,${shade})`); gr.addColorStop(1, "rgba(3,8,14,0)");
          ctx.fillStyle = gr; ctx.fillRect(0, Math.min(y0, y1), HW, Math.abs(y1 - y0));
        }
      }
      if (g.hurt > 0) { ctx.fillStyle = `rgba(255,40,60,${g.hurt * (opts.calm ? 0.2 : 0.6)})`; ctx.fillRect(0, 0, HW, HH); }
      // 風の線：速いときに画面の外側を流れる細い線
      const wind = clamp((p.spd - 330) / 110, 0, 1);
      if (wind > 0 && p.alive && mode === "play") {
        g.windLines = g.windLines || Array.from({ length: 36 }, () => ({ a: Math.random() * TAU, r: Math.random(), v: 0.6 + Math.random() }));
        ctx.lineWidth = 1;
        for (const w of g.windLines) {
          w.r += w.v * (0.016 + wind * 0.02); if (w.r > 1) { w.r = 0; w.a = Math.random() * TAU; }
          const R0 = Math.hypot(HW, HH) * (0.32 + w.r * 0.4), R1 = R0 + 30 + 70 * wind;
          ctx.strokeStyle = `rgba(230,245,255,${0.18 * wind * Math.sin(Math.PI * w.r)})`;
          ctx.beginPath(); ctx.moveTo(HW / 2 + Math.cos(w.a) * R0, HH / 2 + Math.sin(w.a) * R0); ctx.lineTo(HW / 2 + Math.cos(w.a) * R1, HH / 2 + Math.sin(w.a) * R1); ctx.stroke();
        }
      }

      if (p.alive && mode === "play") {
        // 照準（自機の前方）
        const a = toScreen(p.x + Math.cos(p.ang) * 520, p.y + Math.sin(p.ang) * 520, p.z);
        if (!a.behind) {
          ctx.strokeStyle = "rgba(125,255,168,.8)"; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(a.x, a.y, 12, 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(a.x - 20, a.y); ctx.lineTo(a.x - 14, a.y); ctx.moveTo(a.x + 14, a.y); ctx.lineTo(a.x + 20, a.y);
          ctx.moveTo(a.x, a.y + 14); ctx.lineTo(a.x, a.y + 20); ctx.stroke();
        }
        // 高度の数字（点線の下の端）
        const gz = groundAt(p.x, p.y), b = toScreen(p.x, p.y, gz);
        if (!b.behind) {
          ctx.font = `600 11px ${FONT}`;
          ctx.fillStyle = p.z - gz < 400 ? HC.red : p.z - gz <= STRAFE_ALT ? "#7dffa8" : "rgba(233,255,251,.85)";
          ctx.fillText(`${Math.round(p.z / 10) * 10}m`, b.x + 10, b.y + 4);
        }
        // 爆弾の落下地点
        if (g.wpn === 1 && p.special === "bomb" && p.sp > 0) {
          const im = bombImpact(p);
          const s = im && toScreen(im.x, im.y, im.z);
          if (s && !s.behind) {
            ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(s.x, s.y, 16, 0, TAU); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(s.x - 24, s.y); ctx.lineTo(s.x + 24, s.y); ctx.moveTo(s.x, s.y - 24); ctx.lineTo(s.x, s.y + 24); ctx.stroke();
            ctx.font = `600 11px ${FONT}`; ctx.fillStyle = "#ffd27a"; ctx.fillText("IMPACT", s.x + 20, s.y - 14);
          }
        }
      }

      // 僚機の印
      for (const al of g.allies) {
        if (!al.alive) continue;
        const s = toScreen(al.x, al.y, al.z);
        if (s.behind || s.x < 0 || s.y < 0 || s.x > HW || s.y > HH) {
          if (al.escort) { // 輸送機が画面の外なら、端に緑の矢印
            let dx = s.x - HW / 2, dy = s.y - HH / 2;
            if (s.behind) { dx = -dx; dy = -dy; }
            const a = Math.atan2(dy, dx), m = 40;
            const kk = Math.min((HW / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (HH / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
            const x = HW / 2 + Math.cos(a) * kk, y = HH / 2 + Math.sin(a) * kk;
            ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = HC.green;
            ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, 8); ctx.lineTo(-7, -8); ctx.closePath(); ctx.fill(); ctx.restore();
            ctx.font = `600 11px ${FONT}`; ctx.fillStyle = HC.green; ctx.textAlign = "center"; ctx.fillText("ESCORT", x, y - 14); ctx.textAlign = "left";
          }
          continue;
        }
        ctx.strokeStyle = HC.green; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(s.x, s.y, al.escort ? 14 : 9, 0, TAU); ctx.stroke();
        ctx.font = `600 11px ${FONT}`; ctx.fillStyle = HC.green; ctx.fillText(al.escort ? `ESCORT ${al.name}` : al.name, s.x + 16, s.y - 4);
        if (al.escort) {
          ctx.fillStyle = "rgba(255,255,255,.15)"; ctx.fillRect(s.x - 18, s.y + 18, 36, 3);
          ctx.fillStyle = al.hp / al.maxHp > 0.35 ? HC.green : HC.red; ctx.fillRect(s.x - 18, s.y + 18, 36 * al.hp / al.maxHp, 3);
        }
      }

      // 敵の印と名前。画面の外の敵は端に矢印
      for (const e of g.enemies) {
        if (e.dead) continue;
        const alt = renderAlt(e), s = toScreen(e.x, e.y, alt);
        const col = e.primary ? HC.amber : HC.red;
        const onScreen = !s.behind && s.x > 0 && s.y > 0 && s.x < HW && s.y < HH;
        if (g.radarOff > 0 && (!onScreen || dist(p, e) > 900)) continue; // レーダーが止まっている間は、目で見える近くの敵だけ
        if (onScreen) {
          const far = dist(p, e) > 2600;
          ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = far ? 0.5 : 1;
          const r = e.kind === "bomber" ? 13 : 9;
          ctx.beginPath();
          if (e.type === "air") { ctx.moveTo(s.x, s.y - r); ctx.lineTo(s.x + r, s.y + r * 0.8); ctx.lineTo(s.x - r, s.y + r * 0.8); ctx.closePath(); }
          else if (e.type === "naval") { ctx.moveTo(s.x, s.y - r); ctx.lineTo(s.x + r, s.y); ctx.lineTo(s.x, s.y + r); ctx.lineTo(s.x - r, s.y); ctx.closePath(); }
          else ctx.rect(s.x - r * 0.8, s.y - r * 0.8, r * 1.6, r * 1.6);
          ctx.stroke();
          if (!far) {
            ctx.font = `11px ${JP}`; ctx.fillStyle = col;
            ctx.fillText((e.primary ? "TGT " : "") + e.name, s.x + 14, s.y - 4);
          if (M.shields && M.shields[e.name] && M.shields[e.name].some(n => g.enemies.some(o => o.name === n && !o.dead))) { // 弱点が残っていて守られている
            ctx.font = `600 11px ${FONT}`; ctx.fillStyle = "#9fc7c4"; ctx.fillText("SHIELD", s.x - 20, s.y - 16); ctx.font = `11px ${JP}`; ctx.fillStyle = col;
          }
            ctx.font = `600 11px ${FONT}`;
            if (e.type === "air") {
              const dz = e.z - p.z;
              if (Math.abs(dz) < GUN_BAND) { ctx.fillStyle = "#7dffa8"; ctx.fillText("= 同高度", s.x + 14, s.y + 10); }
              else { ctx.fillStyle = "#9fc7c4"; ctx.fillText(`${dz > 0 ? "▲" : "▼"}${Math.round(Math.abs(dz) / 10) * 10}m`, s.x + 14, s.y + 10); }
            } else {
              ctx.fillStyle = "#9fc7c4"; ctx.fillText(`${(dist(p, e) / 10).toFixed(0)}`, s.x + 14, s.y + 10);
            }
            if (e.hp < e.maxHp) {
              ctx.fillStyle = "rgba(255,255,255,.15)"; ctx.fillRect(s.x - 16, s.y + 14, 32, 3);
              ctx.fillStyle = col; ctx.fillRect(s.x - 16, s.y + 14, 32 * (e.hp / e.maxHp), 3);
            }
          }
          ctx.globalAlpha = 1;
        } else {
          let dx = s.x - HW / 2, dy = s.y - HH / 2;
          if (s.behind) { dx = -dx; dy = -dy; }
          const a = Math.atan2(dy, dx);
          const m = 34, k = Math.min((HW / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (HH / 2 - m) / Math.abs(Math.sin(a) || 1e-6));
          const x = HW / 2 + Math.cos(a) * k, y = HH / 2 + Math.sin(a) * k;
          ctx.save(); ctx.translate(x, y); ctx.rotate(a);
          ctx.fillStyle = e.primary ? HC.amber : HC.red;
          ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, 6); ctx.lineTo(-6, -6); ctx.closePath(); ctx.fill(); ctx.restore();
          if (e.primary) { ctx.font = `600 11px ${FONT}`; ctx.fillStyle = HC.amber; ctx.fillText(`${(dist(p, e) / 10).toFixed(0)}`, x - 10, y - 12); }
        }
      }

      // ロックオンの枠
      if (p.alive) {
        if (g.lock && !g.lock.dead) {
          const e = g.lock, s = toScreen(e.x, e.y, renderAlt(e));
          if (!s.behind) bracket(s, 22 + (g.locked ? 0 : (1 - Math.min(1, g.lockT / 0.35)) * 22), g.locked ? HC.red : "#2fd6c8", g.locked ? "LOCK" : null);
        }
        g.mlocks.forEach((e, i) => {
          if (e.dead) return;
          const s = toScreen(e.x, e.y, renderAlt(e));
          if (!s.behind) bracket(s, 22, HC.red, `LOCK ${i + 1}`);
        });
      }

      ctx.font = `600 13px ${FONT}`; ctx.fillStyle = "#6c9693";
      ctx.fillText(`MISSION ${String(M.id).padStart(2, "0")}  ${M.nameEn}`, 24, 30);
      ctx.font = `700 28px ${FONT}`;
      const left = M.timeLimit - g.time;
      ctx.fillStyle = left < 60 ? HC.red : "#d8f3ef";
      ctx.fillText(fmtTime(left), 24, 64);
      ctx.font = `600 11px ${FONT}`; ctx.fillStyle = "#6c9693";
      ctx.fillText(`VIEW ${view === "top" ? "TOP" : "CHASE"}${TOUCH ? "" : "  (V)"}`, 24, 84);
      g.allies.forEach((al, i) => { // 僚機の状態
        ctx.fillStyle = al.alive ? HC.green : HC.red;
        const hp = Math.round(al.hp / (al.maxHp || 100) * 100);
        ctx.fillText(`${al.name}  ${al.alive ? `${hp}%  ${al.escort ? "護衛対象" : g.order && g.order !== "free" ? ORDERS[g.order].name : ROLES[LOAD.role].name}` : "LOST"}`, 24, 108 + i * 16);
      });

      const alive = g.enemies.filter(e => !e.dead).length, prim = g.enemies.filter(e => e.primary);
      ctx.textAlign = "right"; ctx.font = `600 13px ${FONT}`; ctx.fillStyle = "#6c9693";
      ctx.fillText("TARGETS", HW - 24, 30);
      ctx.font = `700 22px ${FONT}`; ctx.fillStyle = "#d8f3ef";
      ctx.fillText(`${g.enemies.length - alive} / ${g.enemies.length}`, HW - 24, 58);
      ctx.font = `600 13px ${FONT}`; ctx.fillStyle = HC.amber;
      if (prim.length) ctx.fillText(`PRIMARY ${prim.filter(e => e.dead).length} / ${prim.length}`, HW - 24, 80);
      if (M.convoy && mode === "play") { // 船団が脱出するまで
        let eta = Infinity;
        for (const e of g.enemies) {
          if (e.dead || !e.route || !e.primary) continue;
          eta = Math.min(eta, routeLeft(e.route, e.wp, e.x, e.y, W, H) / e.speed);
        }
        if (eta < Infinity) { ctx.fillStyle = eta < 30 ? HC.red : HC.amber; ctx.fillText(`${M.convoy.label || "CONVOY"} → ESCAPE  ${fmtTime(eta)}`, HW - 24, 100); }
      }
      const esc = g.allies.find(a => a.escort);
      if (esc && esc.alive && mode === "play") { // 輸送機が目的地に着くまで
        ctx.fillStyle = HC.green; ctx.fillText(`${M.escort.label || "TRANSPORT"} → GOAL  ${fmtTime(escortLeft(esc) / esc.spd)}`, HW - 24, 100);
      }
      if (M.defend && mode === "play") { // 爆撃機が基地に着くまで
        let eta = Infinity;
        for (const e of g.enemies) {
          if (e.dead || e.kind !== "bomber") continue;
          eta = Math.min(eta, Math.max(0, (Math.hypot(e.x - M.defend.x * W, e.y - M.defend.y * H) - M.defend.r) / e.speed));
        }
        if (eta < Infinity) { ctx.fillStyle = eta < 20 ? HC.red : HC.green; ctx.fillText(`BOMBERS → BASE  ${fmtTime(eta)}`, HW - 24, 100); }
      }

      // 撃破の通知
      ctx.font = `14px ${JP}`;
      g.feed.forEach((f, i) => {
        ctx.globalAlpha = Math.min(1, (4 - f.t) * 2);
        ctx.fillStyle = f.color || "#d8f3ef"; ctx.fillText(f.text, HW - 100, 130 + i * 24);
        if (f.pts) { ctx.fillStyle = HC.amber; ctx.fillText(`+${f.pts}`, HW - 24, 130 + i * 24); }
      });
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";

      // 雲・着氷の表示（機体の状態の上）
      {
        const bx2 = TOUCH ? HW / 2 - 140 : 24, by2 = HH - (TOUCH ? 90 : 100) - 26;
        ctx.font = `600 12px ${FONT}`;
        if (g.inCloud > 0.12) { ctx.fillStyle = "#a9c4d8"; ctx.fillText(`IN CLOUD  LOCK ${Math.round(g.lockRange / 10)}↓`, bx2, by2); }
        if (g.ice > 0.05) {
          const warn = g.ice > 0.5 && Math.floor(now / 300) % 2 === 0;
          ctx.fillStyle = warn ? HC.red : "#bfe6ff";
          ctx.fillText(`ICING ${Math.round(g.ice * 100)}%${g.ice > 0.5 ? "  速度・旋回低下" : ""}`, bx2 + 150, by2);
        }
      }
      // 機体の状態と武器
      // タッチのときは下の真ん中。左のスティック（画面の左 185px）と右のボタン（右 276px）の間に収める。狭いときは % を ARMOR の行に寄せて幅を詰める
      let bx = TOUCH ? HW / 2 - 140 : 24, compact = false;
      const by = HH - (TOUCH ? 90 : 100);
      if (TOUCH) {
        const lo = 185 / HS, hi = (HW * HS - 276) / HS;
        compact = hi - lo < 262;
        bx = Math.max(lo, Math.min(bx, hi - (compact ? 215 : 260)));
      }
      ctx.font = `600 12px ${FONT}`; ctx.fillStyle = "#6c9693"; ctx.fillText("ARMOR", bx, by);
      ctx.strokeStyle = "rgba(47,214,200,.5)"; ctx.lineWidth = 1; ctx.strokeRect(bx, by + 8, 200, 10);
      ctx.fillStyle = p.hp > 50 ? "#2fd6c8" : p.hp > 25 ? HC.amber : HC.red;
      ctx.fillRect(bx + 2, by + 10, 196 * (p.hp / 100), 6);
      ctx.font = `700 18px ${FONT}`; ctx.fillStyle = "#d8f3ef";
      if (compact) { ctx.textAlign = "right"; ctx.fillText(`${Math.round(p.hp)}%`, bx + 200, by + 2); ctx.textAlign = "left"; }
      else ctx.fillText(`${Math.round(p.hp)}%`, bx + 210, by + 19);
      ctx.font = `600 12px ${FONT}`; ctx.fillStyle = "#6c9693";
      ctx.fillText(`SPD ${Math.round(p.spd * 2)}   GUN ∞`, bx, by + 40);
      if (p.chaffMax) { // チャフの残り（ないときは赤。空撃ちしたときは少し点滅）
        ctx.fillStyle = p.chaff <= 0 ? (g.emptyChaff > 0 && Math.floor(now / 150) % 2 ? "#ffffff" : HC.red) : "#bfd4ff";
        ctx.fillText(`CHAFF ${"■".repeat(p.chaff)}${"□".repeat(Math.max(0, p.chaffMax - p.chaff))}`, bx + 140, by + 40);
      }
      const weapons = [["MSL", p.missiles]];
      if (p.special !== "none") weapons.push([SPECIALS[p.special].short, p.sp]);
      weapons.forEach(([nm, n], i) => {
        const x = bx + i * 110, y = by + 54, sel = g.wpn === i;
        const low = n <= 5; // 残り少ないときは黄色、ないときは赤
        ctx.strokeStyle = n <= 0 ? HC.red : low ? HC.amber : sel ? "#d8f3ef" : "rgba(108,150,147,.5)"; ctx.lineWidth = sel ? 1.5 : 1;
        ctx.strokeRect(x, y, 100, 24);
        ctx.font = `700 13px ${FONT}`; ctx.fillStyle = n <= 0 ? HC.red : low ? HC.amber : sel ? "#d8f3ef" : "#6c9693";
        ctx.fillText(`${nm}  ${n}`, x + 10, y + 17);
      });
      if (p.special !== "none" && !TOUCH) { ctx.font = `600 10px ${JP}`; ctx.fillStyle = "#6c9693"; ctx.fillText("E : 武器の切り替え", bx + 230, by + 71); }

      drawMinimap();
      drawAltimeter(now);
      drawRadio();

      if (M.radar && mode === "play") drawRadarMeter(now);
      if (g.bolt > 0) { // 雷：画面が白く光り、稲妻が自機へ落ちる
        ctx.fillStyle = `rgba(230,238,255,${Math.min(0.4, g.bolt * 1.1) * (opts.calm ? 0.2 : 1)})`; ctx.fillRect(0, 0, HW, HH); // 白い光は弱め（設定でさらに弱く）
        const t = toScreen(p.x, p.y, p.z);
        if (!t.behind) {
          ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, g.bolt * 4)})`; ctx.lineWidth = 3; ctx.shadowColor = "#bcd4ff"; ctx.shadowBlur = 18;
          ctx.beginPath(); let x = t.x + (Math.random() - 0.5) * 200, y = 0; ctx.moveTo(x, y);
          while (y < t.y) { y = Math.min(t.y, y + 30 + Math.random() * 40); x += (Math.random() - 0.5) * 60 + (t.x - x) * 0.15; ctx.lineTo(y >= t.y ? t.x : x, y); }
          ctx.stroke(); ctx.shadowBlur = 0;
        }
      }
      if (g.radarOff > 0 && mode === "play") {
        ctx.textAlign = "center"; ctx.font = `700 18px ${FONT}`;
        ctx.fillStyle = Math.floor(now / 300) % 2 ? HC.red : HC.amber;
        ctx.fillText(`RADAR OFFLINE  ${g.radarOff.toFixed(1)}`, HW / 2, TOUCH ? 200 : 165);
        ctx.font = `13px ${JP}`; ctx.fillStyle = "#d8f3ef"; ctx.fillText("雷でレーダーが停止。ロックオンと地図が使えない", HW / 2, TOUCH ? 220 : 186);
        ctx.textAlign = "left";
      }

      // 警告・メッセージ
      ctx.textAlign = "center";
      if (g.empty > 0 && mode === "play") { ctx.font = `700 18px ${FONT}`; ctx.fillStyle = HC.red; ctx.fillText("NO MISSILES", HW / 2, HH / 2 + 70); }
      if (g.alert && mode === "play" && Math.floor(now / 250) % 2 === 0) {
        ctx.font = `700 24px ${FONT}`; ctx.fillStyle = HC.red; ctx.fillText("MISSILE ALERT", HW / 2, TOUCH ? (M.radar ? 172 : 140) : 110);
      }
      if (g.out && mode === "play") {
        ctx.font = `700 22px ${FONT}`; ctx.fillStyle = Math.floor(now / 250) % 2 ? HC.amber : HC.red;
        const oy = Math.max(HH / 2 - 150, TOUCH ? 250 : 0); // タッチのときは上の地図と警告の下
        ctx.fillText(`RETURN TO AO  ${Math.max(0, OUT_LIMIT - g.outT).toFixed(1)}`, HW / 2, oy);
        ctx.font = `600 15px ${JP}`; ctx.fillText("作戦空域に戻れ。戻らなければ任務失敗", HW / 2, oy + 26);
      }
      if (mode === "play" && g.time < 4) {
        ctx.globalAlpha = Math.min(1, 4 - g.time);
        ctx.font = `600 16px ${JP}`; ctx.fillStyle = "#d8f3ef";
        M.objectives.forEach((o, i) => ctx.fillText(o, HW / 2, Math.max(HH / 2 - 130, TOUCH ? 240 : 0) + i * 24));
        ctx.globalAlpha = 1;
      }
      if (mode === "ending") {
        const ok = g.result === "success";
        ctx.globalAlpha = Math.min(1, g.endT * 2);
        ctx.fillStyle = "rgba(3,7,12,.45)"; ctx.fillRect(0, HH / 2 - 70, HW, 120);
        ctx.font = `700 ${Math.min(64, HW / 14)}px ${FONT}`; ctx.fillStyle = ok ? "#effffc" : "#ffe3e6";
        ctx.shadowColor = ok ? "#2fd6c8" : HC.red; ctx.shadowBlur = 24;
        ctx.fillText(ok ? "MISSION ACCOMPLISHED" : "MISSION FAILED", HW / 2, HH / 2);
        ctx.shadowBlur = 0; ctx.font = `600 15px ${FONT}`; ctx.fillStyle = ok ? "#2fd6c8" : HC.red;
        ctx.fillText(g.reason, HW / 2, HH / 2 + 34);
        ctx.globalAlpha = 1;
      }
      if (mode === "pause") {
        ctx.fillStyle = "rgba(3,7,12,.6)"; ctx.fillRect(0, 0, HW, HH);
        // 文字とボタンは一時停止メニュー（HTML）で出す
      }
      ctx.textAlign = "left";
    }

    // 探知ゲージ（低空侵入任務）
    function drawRadarMeter(now) {
      const x = HW / 2, y = TOUCH ? 120 : 40, w = 220; // タッチのときは上の真ん中の地図の下
      ctx.textAlign = "center";
      if (g.detected) {
        if (g.time - g.detectedAt < 6 && Math.floor(now / 250) % 2 === 0) { ctx.font = `700 22px ${FONT}`; ctx.fillStyle = HC.red; ctx.fillText("DETECTED", x, y + 14); }
        else { ctx.font = `600 11px ${FONT}`; ctx.fillStyle = HC.red; ctx.fillText("RADAR: DETECTED", x, y + 8); }
        ctx.textAlign = "left"; return;
      }
      ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = g.exposed ? (Math.floor(now / 200) % 2 ? HC.amber : HC.red) : "#6c9693";
      ctx.fillText(g.exposed ? `RADAR CONTACT — 地面から ${M.radar.ceiling}m 以下に下がれ` : `STEALTH  （地面から ${M.radar.ceiling}m 以下を飛べ）`, x, y);
      ctx.strokeStyle = "rgba(47,214,200,.5)"; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2, y + 7, w, 8);
      ctx.fillStyle = g.detect > 0.66 ? HC.red : g.detect > 0.33 ? HC.amber : "#2fd6c8";
      ctx.fillRect(x - w / 2 + 1, y + 8, (w - 2) * (g.detect || 0), 6);
      ctx.textAlign = "left";
    }

    // 無線の字幕（話し手の名前つき）。司令部は水色、僚機は緑、敵は赤
    function drawRadio() {
      const r = g.radio[0];
      if (!r) return;
      const a = Math.min(1, r.t * 5, (r.dur - r.t) * 3);
      if (a <= 0) return;
      const col = /^KESTREL/.test(r.who) ? HC.green : r.who.startsWith("敵") ? HC.red : "#2fd6c8";
      const y = HH - (TOUCH ? 150 : 128), w = TOUCH ? clamp(Math.min(HW - 600, 2 * ((HW * HS - 192) / HS - HW / 2)), 320, 720) : clamp(HW - 600, 420, 720); // 左下の機体情報と右下の地図（タッチでは右のボタン）にかからない幅
      ctx.globalAlpha = a;
      ctx.font = `15px ${JP}`;
      const lines = wrapText(r.text, w - 40);
      const h = 34 + lines.length * 22;
      ctx.fillStyle = "rgba(4,12,20,.72)"; ctx.fillRect(HW / 2 - w / 2, y - h, w, h);
      ctx.fillStyle = col; ctx.fillRect(HW / 2 - w / 2, y - h, 3, h);
      ctx.textAlign = "left";
      ctx.font = `700 12px ${FONT}`; ctx.fillText(r.who, HW / 2 - w / 2 + 18, y - h + 20);
      ctx.font = `15px ${JP}`; ctx.fillStyle = "#e9fffb";
      lines.forEach((ln, i) => ctx.fillText(ln, HW / 2 - w / 2 + 18, y - h + 44 + i * 22));
      ctx.globalAlpha = 1;
    }
    // 日本語の文を幅に合わせて折り返す（1 文字ずつ測る）
    function wrapText(text, maxW) {
      const out = [];
      let line = "";
      text = window.L ? window.L(text) : text; // 英語の表示では先に訳す（文の途中で訳せないので）
      if (!/[ぁ-んァ-ヶ一-龠]/.test(text)) { // 英語：単語の切れ目で折り返す
        for (const w of text.split(" ")) {
          if (line && ctx.measureText(line + " " + w).width > maxW) { out.push(line); line = w; } else line = line ? line + " " + w : w;
        }
        if (line) out.push(line);
        return out;
      }
      for (const ch of text) {
        if (ctx.measureText(line + ch).width > maxW && line && !"。、！？）」…".includes(ch)) { out.push(line); line = ch; } else line += ch; // 句読点は行の頭に来ないようにする
      }
      if (line) out.push(line);
      return out;
    }

    function drawAltimeter(now) {
      const p = g.p;
      // パソコン：右上の撃墜の表示（下へ 250 まで）と右下の地図（下から 240）の間に収める
      const h = TOUCH ? clamp(HH - 280, 160, 320) : clamp(HH - 490, 140, 320);
      const x = TOUCH ? HW - 420 : HW - 70, top = TOUCH ? HH / 2 - h / 2 - 30 : Math.max(250, HH / 2 - h / 2), yOf = alt => top + h - (alt / ALT_MAX) * h;
      ctx.strokeStyle = "rgba(47,214,200,.45)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + h); ctx.stroke();
      ctx.font = `600 10px ${FONT}`; ctx.fillStyle = "#6c9693"; ctx.textAlign = "right";
      for (let a = 0; a <= ALT_MAX; a += 1000) {
        ctx.beginPath(); ctx.moveTo(x - 6, yOf(a)); ctx.lineTo(x, yOf(a)); ctx.stroke();
        ctx.fillText(`${a / 1000}k`, x - 9, yOf(a) + 3);
      }
      const gz = groundAt(p.x, p.y);
      ctx.fillStyle = "rgba(125,255,168,.12)"; ctx.fillRect(x + 1, yOf(Math.min(ALT_MAX, gz + STRAFE_ALT)), 8, yOf(0) - yOf(Math.min(ALT_MAX, gz + STRAFE_ALT))); // 機銃が地上に届く高さ（地面から）
      if (gz > 0) { ctx.fillStyle = "rgba(140,170,160,.6)"; ctx.fillRect(x + 1, yOf(gz), 8, yOf(0) - yOf(gz)); }
      if (M.radar && !g.detected) { // レーダーに見つからない高さの上限
        const cy = yOf(Math.min(ALT_MAX, gz + M.radar.ceiling));
        ctx.strokeStyle = HC.amber; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.moveTo(x - 8, cy); ctx.lineTo(x + 12, cy); ctx.stroke(); ctx.setLineDash([]);
      }
      for (const e of g.enemies) {
        if (e.dead || e.type !== "air" || dist(e, p) > 1500) continue;
        ctx.fillStyle = e.primary ? HC.amber : HC.red; ctx.fillRect(x + 2, yOf(e.z) - 1, 6, 2);
      }
      const y = yOf(p.z);
      ctx.fillStyle = "#e9fffb";
      ctx.beginPath(); ctx.moveTo(x + 12, y); ctx.lineTo(x + 20, y - 5); ctx.lineTo(x + 20, y + 5); ctx.closePath(); ctx.fill();
      ctx.textAlign = "left"; ctx.font = `700 16px ${FONT}`;
      ctx.fillText(`${Math.round(p.z / 10) * 10}`, x + 24, y + 6);
      ctx.font = `600 10px ${FONT}`; ctx.fillStyle = "#6c9693";
      ctx.fillText("ALT m", x - 16, top - 12);
      const vz = Math.round(p.vz / 10) * 10;
      ctx.fillText(`VS ${vz > 0 ? "+" : ""}${vz}`, x - 16, top + h + 18);
      ctx.fillText(`AGL ${Math.round((p.z - gz) / 10) * 10}`, x - 16, top + h + 32);
      if (p.z - gz <= STRAFE_ALT) { ctx.fillStyle = "#7dffa8"; ctx.fillText("GND GUN OK", x - 16, top + h + 46); }
      if (p.alive && mode === "play" && p.z - gz < 400 && Math.floor(now / 200) % 2 === 0) {
        ctx.textAlign = "center"; ctx.font = `700 26px ${FONT}`; ctx.fillStyle = HC.red;
        ctx.fillText("PULL UP", HW / 2, HH / 2 + 110);
      }
      ctx.textAlign = "left";
    }

    function drawMinimap() {
      const mw = TOUCH ? 200 : 260, mh = mw * H / W, k = mw / W;
      const x0 = TOUCH ? HW / 2 - mw / 2 : HW - mw - 24, y0 = TOUCH ? 10 : HH - mh - 24; // タッチのときは上の真ん中
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, mw, mh); ctx.clip(); // 陸地は作戦空域の外まで続くので、地図の枠で切る
      try { drawMinimapBody(x0, y0, mw, mh, k); } finally { ctx.restore(); }
    }
    function drawMinimapBody(x0, y0, mw, mh, k) {
      ctx.fillStyle = "rgba(9,22,33,.8)"; ctx.fillRect(x0, y0, mw, mh);
      ctx.strokeStyle = "rgba(47,214,200,.4)"; ctx.lineWidth = 1; ctx.strokeRect(x0, y0, mw, mh);
      ctx.fillStyle = "rgba(47,214,200,.12)";
      for (const poly of world.islands) { ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x0 + x * k, y0 + y * k) : ctx.moveTo(x0 + x * k, y0 + y * k))); ctx.closePath(); ctx.fill(); }
      if (M.defend) { ctx.strokeStyle = HC.green; ctx.beginPath(); ctx.arc(x0 + M.defend.x * W * k, y0 + M.defend.y * H * k, M.defend.r * k, 0, TAU); ctx.stroke(); }
      for (const c of storms.list) { // 積乱雲
        ctx.fillStyle = "rgba(120,130,160,.35)"; ctx.beginPath(); ctx.arc(x0 + c.x * k, y0 + c.y * k, c.r * k, 0, TAU); ctx.fill();
        ctx.fillStyle = "#e8e27a"; ctx.font = `600 10px ${FONT}`; ctx.textAlign = "center"; ctx.fillText("⚡", x0 + c.x * k, y0 + c.y * k + 4); ctx.textAlign = "left";
      }
      if (g.radarOff > 0) { // レーダーが止まっている：砂嵐
        for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(200,220,230,${Math.random() * 0.35})`; ctx.fillRect(x0 + Math.random() * mw, y0 + Math.random() * mh, 2, 2); }
        ctx.font = `700 13px ${FONT}`; ctx.fillStyle = HC.red; ctx.textAlign = "center"; ctx.fillText("NO SIGNAL", x0 + mw / 2, y0 + mh / 2 + 4); ctx.textAlign = "left";
        return;
      }
      if (M.convoy) { // 船団の航路と脱出地点
        const R = M.convoy.route, last = R[R.length - 1];
        ctx.strokeStyle = "rgba(255,181,71,.55)"; ctx.setLineDash([3, 3]);
        ctx.beginPath(); R.forEach(([rx, ry], i) => (i ? ctx.lineTo(x0 + rx * W * k, y0 + ry * H * k) : ctx.moveTo(x0 + rx * W * k, y0 + ry * H * k))); ctx.stroke();
        ctx.setLineDash([]); ctx.strokeStyle = HC.red; ctx.strokeRect(x0 + last[0] * W * k - 4, y0 + last[1] * H * k - 4, 8, 8);
      }
      if (M.radar && !g.detected) { // レーダーの届く範囲
        ctx.strokeStyle = "rgba(255,181,71,.45)";
        for (const e of g.enemies) if (e.kind === "radar" && !e.dead) { ctx.beginPath(); ctx.arc(x0 + e.x * k, y0 + e.y * k, M.radar.range * k, 0, TAU); ctx.stroke(); }
      }
      if (M.escort) { // 輸送機の道すじと目的地
        const R = M.escort.route, last = R[R.length - 1];
        ctx.strokeStyle = "rgba(89,224,160,.6)"; ctx.setLineDash([3, 3]);
        ctx.beginPath(); R.forEach(([rx, ry], i) => (i ? ctx.lineTo(x0 + rx * W * k, y0 + ry * H * k) : ctx.moveTo(x0 + rx * W * k, y0 + ry * H * k))); ctx.stroke();
        ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x0 + last[0] * W * k, y0 + last[1] * H * k, M.escort.r * k, 0, TAU); ctx.stroke();
      }
      for (const e of g.enemies) {
        if (e.dead) continue;
        ctx.fillStyle = e.primary ? HC.amber : HC.red;
        ctx.fillRect(x0 + e.x * k - 2, y0 + e.y * k - 2, e.primary ? 5 : 3, e.primary ? 5 : 3);
      }
      ctx.fillStyle = HC.green;
      for (const a of g.allies) if (a.alive) { const r = a.escort ? 5 : 3; ctx.fillRect(x0 + a.x * k - r / 2, y0 + a.y * k - r / 2, r, r); }
      const p = g.p;
      ctx.save(); ctx.translate(x0 + clamp(p.x, 0, W) * k, y0 + clamp(p.y, 0, H) * k); ctx.rotate(p.ang);
      ctx.fillStyle = "#e9fffb"; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, 4); ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill(); ctx.restore();
    }

    return {
      drawHud: (...a) => { sync(); return drawHud(...a); },
    };
  };
})();
