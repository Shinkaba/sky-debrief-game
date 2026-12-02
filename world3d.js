/* 3D の共通部品（ゲームとリザルト画面の両方で使う）。three.js r128 が必要。
 *
 *  座標：ゲームの (x, y) は地面の上の位置（0..W, 0..H）、高度は m。
 *        three.js では (x, 高度 × ALT_S, y) に置く。
 */
(function () {
  "use strict";
  if (!window.THREE) return;
  const T = window.THREE;

  const W = 4300, H = 2000;
  // 画質（"high" / "low"）。ミッション選択画面で切り替え、ブラウザに保存される
  const QUALITY = (() => {
    const q = new URLSearchParams(location.search).get("quality"); // 確認用：?quality=low
    if (q === "low" || q === "high") return q;
    try { return JSON.parse(localStorage.getItem("sky-debrief:quality")) === "low" ? "low" : "high"; } catch (e) { return "high"; }
  })();
  const LOW = QUALITY === "low";
  // 高さで変わる霞：three.js の標準の霧に「低い所ほど濃い霞」を足す（地形・森・町・機体などの材質すべてに効く）
  //   y は 3D の高さ（高度 m × 0.1）。HAZE_H の高さで 1/e まで薄くなる
  (function heightFog() {
    const C = T.ShaderChunk;
    C.fog_pars_vertex = "#ifdef USE_FOG\n\tvarying float fogDepth;\n\tvarying float fogH;\n#endif";
    // 高さは mvPosition（カメラ座標）から世界の座標に戻して求める（スプライトなど、どの材質でも使える）
    C.fog_vertex = "#ifdef USE_FOG\n\tfogDepth = - mvPosition.z;\n\tfogH = ( transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[3].xyz ) ).y;\n#endif";
    C.fog_pars_fragment = C.fog_pars_fragment.replace("varying float fogDepth;", "varying float fogDepth;\n\tvarying float fogH;");
    C.fog_fragment = C.fog_fragment.replace("gl_FragColor.rgb = mix(", "fogFactor = max( fogFactor, exp( - max( fogH, 0.0 ) / 28.0 ) * 0.45 * smoothstep( 0.0, fogNear * 1.2, fogDepth ) );\n\tgl_FragColor.rgb = mix(");
  })();
  const ALT_S = 0.1;            // 高度 1m → 0.1（3D の単位）
  const BG = 0x23243a;          // 遠くの霞の色（夕暮れ。setTime で変わる）
  // 時間帯ごとの空・光・霞の色。sun は太陽（夜は月）の向き
  const TIMES = {
    dawn:  { name: "夜明け", en: "DAWN", sun: [0.72, 0.13, 0.62], zenith: 0x16203e, horizon: 0x6a5c7c, glow: 0xb8745a, fog: 0x4f4a66, deep: 0x0a1a2a,
      hemi: [0x8f94bb, 0x241f2c, 0.75], light: [0xffcfae, 0.95], cloud: [0x9a7884, 0x45455f], disc: [1.45, 1.2, 1.0], stars: 0, bloom: 0.62, hud: 0.2, grade: { tint: [1.04, 0.98, 1.0], sat: 1.08, exp: 0.95 } },
    day:   { name: "昼", en: "DAY", sun: [0.32, 0.78, -0.54], zenith: 0x1c4c8c, horizon: 0x87abcc, glow: 0xfff0d0, fog: 0x7895b2, deep: 0x0a3550,
      hemi: [0xa9bedb, 0x2e3830, 0.72], light: [0xfff1dc, 0.9], cloud: [0xd9dde6, 0x7d8aa0], disc: [1.5, 1.45, 1.3], stars: 0, bloom: 0.9, hud: 0.4, grade: { tint: [1.0, 1.0, 1.02], sat: 1.12, exp: 0.9 } },
    dusk:  { name: "夕暮れ", en: "DUSK", sun: [-0.62, 0.2, -0.76], zenith: 0x060b18, horizon: 0x2b2a44, glow: 0xff8f52, fog: BG, deep: 0x041320,
      hemi: [0x7d88b0, 0x1a1f2c, 0.85], light: [0xffc29a, 1.15], cloud: [0xb08a7e, 0x3c4058], disc: [1.4, 1.25, 1.05], stars: 0, bloom: 0.5, grade: { tint: [1.06, 0.98, 0.96], sat: 1.1, exp: 1.0 } },
    night: { name: "夜", en: "NIGHT", sun: [0.3, 0.42, 0.86], zenith: 0x01030a, horizon: 0x0c1528, glow: 0x5a78b0, fog: 0x0a101f, deep: 0x020810,
      hemi: [0x40548a, 0x05070c, 0.7], light: [0xa8c0ff, 0.55], cloud: [0x47526c, 0x131a2a], disc: [1.15, 1.2, 1.35], stars: 1, bloom: 0.45, grade: { tint: [0.94, 0.98, 1.08], sat: 0.95, exp: 1.1 } },
  };
  // いまの時間帯。シェーダーやライトはこのオブジェクトを直接参照するので、setTime で書き換えると全部に反映される
  const ATM = { key: "dusk", sun: new T.Vector3(), zenith: new T.Color(), horizon: new T.Color(), glow: new T.Color(), fog: new T.Color(), deep: new T.Color(),
    disc: new T.Vector3(), stars: { value: 0 }, townLight: { value: 0 }, townDim: { value: 1 }, cloudLit: new T.Color(), cloudShade: new T.Color(), lights: [], bloom: 0.5, hud: 0 };
  function setTime(key) {
    const t = TIMES[key] || TIMES.dusk;
    ATM.key = TIMES[key] ? key : "dusk";
    ATM.sun.set(...t.sun).normalize();
    ATM.zenith.set(t.zenith); ATM.horizon.set(t.horizon); ATM.glow.set(t.glow); ATM.fog.set(t.fog); ATM.deep.set(t.deep);
    ATM.disc.set(...t.disc); ATM.stars.value = t.stars; ATM.cloudLit.set(t.cloud[0]); ATM.cloudShade.set(t.cloud[1]); ATM.bloom = t.bloom; ATM.hud = t.hud || 0;
    ATM.townLight.value = { night: 1, dusk: 0.6, dawn: 0.35 }[ATM.key] || 0; // 町の窓の灯り
    ATM.townDim.value = { night: 0.32, dusk: 0.7, dawn: 0.8 }[ATM.key] || 1; // 建物の壁と屋根の明るさ（夜は暗く）
    for (const L of ATM.lights) L.apply();
    return ATM;
  }
  setTime("dusk");
  const SUN = ATM.sun;
  const SKY = { zenith: 0x060b18, horizon: 0x2b2a44, glow: 0xff8f52 };
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  // ------------------------------------------------------------ 地形
  // 島（ミッション番号で毎回同じ形）に起伏を付ける。heightAt(x, y) は標高（m）
  // ミッションの地形。place（世界地図の場所）があれば、その場所の海岸線から作る。なければ番号から島を作る（リザルト画面のデモ用）
  //   heightAt(x, y)：標高（m）、coastDist(x, y)：海岸からの距離、islands：陸地の多角形（地図を描く用。作戦空域の外まで続く）
  function makeWorld(missionNo, place) {
    if (place && window.WorldMap) return makeMapWorld(missionNo, place);
    return makeIslandWorld(missionNo);
  }
  function makeMapWorld(missionNo, place) {
    const { land, seas } = window.WorldMap.regionLand(place, W, H);
    // 格子（STEP m ごと）で陸か海かを調べ、海岸からの距離を一度に計算しておく
    const STEP = 20, M = 700, X0 = -M, Y0 = -M, NX = Math.ceil((W + 2 * M) / STEP) + 1, NY = Math.ceil((H + 2 * M) / STEP) + 1;
    const boxes = list => list.map(poly => {
      const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
    const lb = boxes(land), sb = boxes(seas);
    const inside = (poly, x, y) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const inAny = (list, bx, x, y) => list.some((p, k) => x >= bx[k][0] && x <= bx[k][2] && y >= bx[k][1] && y <= bx[k][3] && inside(p, x, y));
    const mask = new Uint8Array(NX * NY);
    for (let j = 0; j < NY; j++) {
      const y = Y0 + j * STEP;
      for (let i = 0; i < NX; i++) {
        const x = X0 + i * STEP;
        mask[j * NX + i] = inAny(land, lb, x, y) && !inAny(seas, sb, x, y) ? 1 : 0;
      }
    }
    // 海岸からの距離（陸の上は陸の中へ、海の上は海の中へ）。2 回なめる近似（チャムファー距離）
    const dist = new Float32Array(NX * NY).fill(1e9);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i, m = mask[k];
      if ((i > 0 && mask[k - 1] !== m) || (i < NX - 1 && mask[k + 1] !== m) || (j > 0 && mask[k - NX] !== m) || (j < NY - 1 && mask[k + NX] !== m)) dist[k] = STEP * 0.5;
    }
    const D = STEP, DD = STEP * Math.SQRT2;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i; let v = dist[k];
      if (i > 0) v = Math.min(v, dist[k - 1] + D);
      if (j > 0) { v = Math.min(v, dist[k - NX] + D); if (i > 0) v = Math.min(v, dist[k - NX - 1] + DD); if (i < NX - 1) v = Math.min(v, dist[k - NX + 1] + DD); }
      dist[k] = v;
    }
    for (let j = NY - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) {
      const k = j * NX + i; let v = dist[k];
      if (i < NX - 1) v = Math.min(v, dist[k + 1] + D);
      if (j < NY - 1) { v = Math.min(v, dist[k + NX] + D); if (i < NX - 1) v = Math.min(v, dist[k + NX + 1] + DD); if (i > 0) v = Math.min(v, dist[k + NX - 1] + DD); }
      dist[k] = v;
    }
    // 標高：海岸から離れるほど高く、内陸には山並み（模様は場所で決まる）
    const R = rng(missionNo * 131 + 17), ph = [R() * 9, R() * 9, R() * 9, R() * 9];
    const hill = (x, y) => Math.max(0, Math.min(1, 0.5 + 0.25 * Math.sin(x * 0.004 + ph[0]) * Math.cos(y * 0.005 + ph[1]) +
      0.15 * Math.sin(x * 0.011 + y * 0.008 + ph[2]) + 0.1 * Math.cos(x * 0.023 - y * 0.019 + ph[3])));
    const ridge = (x, y) => 1 - Math.abs(Math.sin(x * 0.0021 + Math.sin(y * 0.0017 + ph[1]) * 1.6 + ph[0]) * Math.cos(y * 0.0026 + ph[2])); // 尾根と谷
    const hgt = new Float32Array(NX * NY);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      if (!mask[k]) continue;
      const x = X0 + i * STEP, y = Y0 + j * STEP, d = dist[k];
      const m = Math.min(1, d / 220), s = m * m * (3 - 2 * m);
      const inland = Math.max(0, Math.min(1, (d - 350) / 1500));
      hgt[k] = Math.max(2, s * (160 + 360 * hill(x, y)) + inland * 850 * ridge(x, y));
    }
    const sample = (arr, x, y) => {
      const fx = (x - X0) / STEP, fy = (y - Y0) / STEP;
      if (fx < 0 || fy < 0 || fx >= NX - 1 || fy >= NY - 1) return null;
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * NX + i;
      return (arr[k] * (1 - u) + arr[k + 1] * u) * (1 - v) + (arr[k + NX] * (1 - u) + arr[k + NX + 1] * u) * v;
    };
    // 海と陸の境目で、陸の高さが 0 に混ざって崖にならないよう、4 点とも陸のときだけ補間する
    function heightAt(x, y) {
      const fx = (x - X0) / STEP, fy = (y - Y0) / STEP;
      if (fx < 0 || fy < 0 || fx >= NX - 1 || fy >= NY - 1) return 0;
      const i = Math.round(fx), j = Math.round(fy);
      if (!mask[j * NX + i]) return 0;
      return sample(hgt, x, y);
    }
    function coastDist(x, y) { const v = sample(dist, x, y); return v == null ? 1e9 : v; }
    return { islands: land, seas, heightAt, coastDist, place };
  }
  function makeIslandWorld(missionNo) {
    const islands = Debrief.makeIslands(missionNo).map(poly =>
      poly.map(([cx, cy, dx, dy]) => [cx * W + dx * H, cy * H + dy * H]));
    const boxes = islands.map(poly => {
      const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
    function inside(poly, x, y) {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    }
    function edgeDist(poly, x, y) {
      let best = Infinity;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [ax, ay] = poly[j], [bx, by] = poly[i];
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2));
        best = Math.min(best, Math.hypot(x - ax - vx * t, y - ay - vy * t));
      }
      return best;
    }
    const noise = (x, y) => Math.max(0, Math.min(1,
      0.5 + 0.25 * Math.sin(x * 0.004 + 1.3) * Math.cos(y * 0.005) + 0.15 * Math.sin(x * 0.011 + y * 0.008) +
      0.1 * Math.cos(x * 0.023 - y * 0.019)));
    function heightAt(x, y) {
      let h = 0;
      for (let k = 0; k < islands.length; k++) {
        const b = boxes[k];
        if (x < b[0] || x > b[2] || y < b[1] || y > b[3] || !inside(islands[k], x, y)) continue;
        const m = Math.min(1, edgeDist(islands[k], x, y) / 220), s = m * m * (3 - 2 * m);
        h = Math.max(h, s * (160 + 360 * noise(x, y)));
      }
      return h;
    }
    // 海岸からの距離（海の上だけ意味がある）。浅瀬の色に使う
    function coastDist(x, y) {
      let best = Infinity;
      for (let k = 0; k < islands.length; k++) {
        const b = boxes[k];
        if (x < b[0] - 300 || x > b[2] + 300 || y < b[1] - 300 || y > b[3] + 300) continue;
        best = Math.min(best, edgeDist(islands[k], x, y));
      }
      return best;
    }
    return { islands, heightAt, coastDist };
  }

  // 標高（m）→ 地面の色
  // 高さ（m）ごとの色：砂浜 → 草地 → 森 → 岩 → 高い岩 → 雪（雪は高い山の頂だけ）
  const LAND = [[0, [0.42, 0.38, 0.27]], [25, [0.22, 0.31, 0.17]], [250, [0.15, 0.25, 0.13]], [520, [0.3, 0.28, 0.22]],
    [850, [0.4, 0.38, 0.35]], [1000, [0.5, 0.5, 0.52]], [1150, [0.7, 0.72, 0.76]]];
  function landColor(h) {
    for (let i = 1; i < LAND.length; i++) {
      if (h <= LAND[i][0]) {
        const [h0, c0] = LAND[i - 1], [h1, c1] = LAND[i], k = (h - h0) / (h1 - h0);
        return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
      }
    }
    return LAND[LAND.length - 1][1];
  }

  // 地形の材質：Lambert（太陽の陰影）に、次の 3 つをシェーダーで足す
  //   細かい模様（ノイズを 3 段重ね）、急な斜面の岩肌、海岸の白い波打ち際（時間で寄せては返す）
  const TERRAIN_TIME = { value: 0 };
  function terrainMaterial() {
    const mat = new T.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = TERRAIN_TIME;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;varying vec3 vWNorm;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWPos=(modelMatrix*vec4(transformed,1.0)).xyz;vWNorm=normalize(mat3(modelMatrix)*objectNormal);");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
uniform float uTime;varying vec3 vWPos;varying vec3 vWNorm;
float th(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float tn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(th(i),th(i+vec2(1,0)),f.x),mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x),f.y);}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
{ vec2 p=vWPos.xz;
  float n=tn(p*0.045)*0.5+tn(p*0.13)*0.3+tn(p*0.6)*0.2;                 // 細かい模様（畑・林・岩のまだら）
  diffuseColor.rgb*=0.78+0.44*n;
  float slope=1.0-clamp(vWNorm.y,0.0,1.0);                                // 0：平ら、1：垂直
  vec3 rock=vec3(0.33,0.31,0.28)*(0.8+0.4*tn(p*0.3));
  diffuseColor.rgb=mix(diffuseColor.rgb,rock,smoothstep(0.18,0.42,slope)*step(0.6,vWPos.y)); // 急な斜面は岩
  float shore=1.0-smoothstep(0.0,1.6,vWPos.y);                            // 海面のすぐ上（高さ 0〜16m）
  float wave=0.5+0.5*sin(uTime*1.6-vWPos.y*5.0+tn(p*0.05)*6.0);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.85,0.9,0.92),shore*smoothstep(0.55,0.95,wave)*step(0.05,vWPos.y)*0.8); // 白い波打ち際
}`);
    };
    return mat;
  }

  // fog: { near, far } は霞の距離（シーンの Fog と同じ値を渡す）
  function makeTerrain(world, segX, segY, fog = { near: 1600, far: 6000 }) {
    const group = new T.Group();
    // 世界地図から作った地形は作戦空域の外にも陸が続くので、まわりも少し作る（外を見ても陸が消えない）
    const E = world.place ? 600 : 0;
    const geo = new T.PlaneGeometry(W + 2 * E, H + 2 * E, Math.round(segX * (W + 2 * E) / W), Math.round(segY * (H + 2 * E) / H));
    geo.rotateX(-Math.PI / 2);
    geo.translate(W / 2, 0, H / 2);
    const P = geo.attributes.position, col = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), z = P.getZ(i), h = world.heightAt(x, z);
      P.setY(i, h > 0 ? h * ALT_S : -3);
      if (h > 0) {
        // 高さで色を変える：砂浜 → 草地 → 岩 → 雪（明るさは太陽の光で付く）
        const n = 0.85 + 0.3 * (Math.sin(x * 0.05) * Math.cos(z * 0.06) * 0.5 + 0.5); // 少しまだらにする
        const c = landColor(h);
        col[i * 3] = c[0] * n; col[i * 3 + 1] = c[1] * n; col[i * 3 + 2] = c[2] * n;
      } else {
        // 海の底：海岸に近いほど明るい（浅瀬。水が半透明なので透けて見える）
        const sh = 1 - Math.min(1, world.coastDist(x, z) / 200), k = sh * sh;
        col[i * 3] = 0.03 + 0.12 * k; col[i * 3 + 1] = 0.06 + 0.32 * k; col[i * 3 + 2] = 0.1 + 0.3 * k;
      }
    }
    geo.setAttribute("color", new T.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    group.add(new T.Mesh(geo, terrainMaterial())); // 太陽の光で斜面に陰影が付く。細かい模様・岩肌・波打ち際はシェーダーで足す
    // 細かい網目（等高線っぽく見せる）
    const wire = geo.clone();
    wire.translate(0, 0.8, 0);
    group.add(new T.Mesh(wire, new T.MeshBasicMaterial({ color: 0x7cc4e4, wireframe: true, transparent: true, opacity: 0.025 })));
    // 海と方眼
    const sea = makeWater(fog);
    group.add(sea);
    group.water = sea;
    const tick = sea.tick; sea.tick = sec => { tick(sec); TERRAIN_TIME.value = sec; }; // 波打ち際も一緒に動かす
    const gl = [];
    for (let x = 0; x <= W; x += 200) gl.push(x, 0.5, 0, x, 0.5, H);
    for (let y = 0; y <= H; y += 200) gl.push(0, 0.5, y, W, 0.5, y);
    const gg = new T.BufferGeometry(); gg.setAttribute("position", new T.Float32BufferAttribute(gl, 3));
    group.add(new T.LineSegments(gg, new T.LineBasicMaterial({ color: 0x2f7aa0, transparent: true, opacity: 0.28 })));
    // 海岸線
    const inArea = ([x, y]) => x >= -E && x <= W + E && y >= -E && y <= H + E;
    for (const poly of world.islands) { // 地形を作った範囲の中だけ（切り取った縁の直線は描かない）
      const seg = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (inArea(a) && inArea(b)) seg.push(a[0], 1, a[1], b[0], 1, b[1]);
      }
      if (!seg.length) continue;
      const pg = new T.BufferGeometry();
      pg.setAttribute("position", new T.Float32BufferAttribute(seg, 3));
      group.add(new T.LineSegments(pg, new T.LineBasicMaterial({ color: 0x2fd6c8, transparent: true, opacity: 0.55 })));
    }
    // 作戦空域の境界
    const bg = new T.BufferGeometry();
    bg.setAttribute("position", new T.Float32BufferAttribute([0, 1, 0, W, 1, 0, W, 1, H, 0, 1, H], 3));
    const border = new T.LineLoop(bg, new T.LineDashedMaterial({ color: 0xffb547, dashSize: 40, gapSize: 30, transparent: true, opacity: 0.6 }));
    border.computeLineDistances();
    group.add(border);
    return group;
  }

  // ------------------------------------------------------------ 空（高さで色が変わるドームと太陽）
  // カメラと一緒に動かす（sky.follow(camera)）。霧はかからない
  function makeSky() {
    const mat = new T.ShaderMaterial({
      uniforms: { uSun: { value: ATM.sun }, uZenith: { value: ATM.zenith }, uHorizon: { value: ATM.horizon },
        uGlow: { value: ATM.glow }, uFog: { value: ATM.fog }, uDisc: { value: ATM.disc }, uStars: ATM.stars },
      vertexShader: "varying vec3 vDir;void main(){vDir=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position=p.xyww;}",
      fragmentShader:
        "uniform vec3 uSun;uniform vec3 uZenith;uniform vec3 uHorizon;uniform vec3 uGlow;uniform vec3 uFog;uniform vec3 uDisc;uniform float uStars;varying vec3 vDir;" +
        "float hash(vec3 p){p=fract(p*0.3183099+0.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}" +
        "void main(){vec3 d=normalize(vDir);float h=d.y;" +
        "vec3 col=h>0.0?mix(uHorizon,uZenith,pow(h,0.5)):uFog;" +                 // 地平線より下は霞の色（地形の奥となじむ）
        "col=mix(uFog,col,smoothstep(-0.02,0.06,h));" +
        "float s=max(dot(d,uSun),0.0);" +
        "col+=uGlow*(pow(s,8.0)*0.22+pow(s,64.0)*0.3)*(1.0-0.7*max(h,0.0));" +   // 太陽のまわりの夕焼け（ブルームで飛ばない明るさ）
        "col+=uDisc*smoothstep(0.9990,0.9996,s);" +                               // 太陽（夜は月）そのもの（明るいのでブルームで光る）
        "if(uStars>0.0&&h>0.0){vec3 q=floor(d*420.0);float st=hash(q);col+=vec3(0.75,0.8,1.0)*step(0.9965,st)*(st-0.9965)*260.0*uStars*smoothstep(0.0,0.25,h);}" + // 夜の星
        "gl_FragColor=vec4(col,1.0);}",
      side: T.BackSide, depthWrite: false, depthTest: false,
    });
    const sky = new T.Mesh(new T.SphereGeometry(8000, 32, 16), mat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    sky.follow = cam => sky.position.copy(cam.position);
    return sky;
  }

  // ------------------------------------------------------------ 雲（ミッションごとに同じ配置）
  // density(x, y, 高度m) で、その場所がどれくらい雲の中か（0〜1）を返す
  let _cloudTex = null;
  function cloudTexture() {
    if (_cloudTex) return _cloudTex;
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), R = rng(99);
    for (let i = 0; i < 14; i++) { // 丸いぼかしを重ねて、ふわっとした形にする
      const x = 34 + R() * 60, y = 40 + R() * 48, r = 18 + R() * 28;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.7)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
    _cloudTex = new T.CanvasTexture(c);
    return _cloudTex;
  }
  function makeClouds(missionNo, count = 26) {
    const R = rng(missionNo * 7919 + 17), group = new T.Group(), list = [];
    const lit = ATM.cloudLit, shade = ATM.cloudShade;
    for (let i = 0; i < count; i++) {
      const cx = R() * W, cy = R() * H, alt = 2600 + R() * 800, r = 140 + R() * 160;
      list.push({ x: cx, y: cy, alt, r });
      // 平たく暗い底の層と、その上に盛り上がる丸いかたまり。太陽の側と上側を明るく、裏側と下側を暗くする
      const sunH = new T.Vector2(ATM.sun.x, ATM.sun.z).normalize();
      const puffs = (LOW ? 5 : 9) + Math.floor(R() * 4);
      for (let k = 0; k < puffs; k++) {
        const bottom = k < 3, a = R() * Math.PI * 2, d = R() * r * (bottom ? 0.6 : 0.75);
        const up = bottom ? -25 + R() * 10 : (R() - 0.15) * 70 * (1 - d / r * 0.6); // 真ん中ほど高く盛り上がる
        const ox = Math.cos(a) * d, oy = Math.sin(a) * d * 0.7;
        const side = (ox * sunH.x + oy * sunH.y) / r;                              // 太陽の側なら +、裏なら −
        const k2 = Math.max(0, Math.min(1, 0.32 + 0.45 * side + up / 110 + (R() - 0.5) * 0.1));
        const s = new T.Sprite(new T.SpriteMaterial({ map: cloudTexture(), transparent: true, depthWrite: false, opacity: (bottom ? 0.6 : 0.55) + R() * 0.15 }));
        s.material.color.copy(shade).lerp(lit, k2);
        s.material.userData.op = s.material.opacity;
        const size = r * (bottom ? 1.5 + R() * 0.5 : 0.8 + R() * 0.7);
        s.scale.set(size, size * (bottom ? 0.4 : 0.7), 1);
        s.position.set(cx + ox, (alt + up * 10) * ALT_S, cy + oy);
        group.add(s);
      }
    }
    group.list = list; // 雲ひとつずつの { x, y, alt, r }
    // カメラのすぐ近くの粒は薄くする（目の前で板のように見えないように）
    group.fade = cam => {
      for (const sp of group.children) {
        const dd = sp.position.distanceTo(cam.position), near = Math.max(0, Math.min(1, (dd - sp.scale.x * 0.25) / (sp.scale.x * 0.9)));
        sp.material.opacity = sp.material.userData.op * near;
      }
    };
    group.density = (x, y, alt) => {
      let best = 0;
      for (const c of list) {
        const dh = Math.hypot(x - c.x, y - c.y) / (c.r * 1.1), dv = Math.abs(alt - c.alt) / 450;
        best = Math.max(best, 1 - Math.min(1, Math.hypot(dh, dv)));
      }
      return best;
    };
    return group;
  }

  // ------------------------------------------------------------ 積乱雲（地面近くから上空まで積み上がった暗い雲。中で雷が光る）
  //   cells: [[x, y, r], ...]（x, y は 0〜1、r は半径 m）
  //   inside(x, y, 高度m) → 中にいる積乱雲の番号（いなければ -1）、flash(i) でその雲を一瞬光らせる、tick(dt)
  const STORM_BOTTOM = 300, STORM_TOP = 6200, STORM_TALL = 2;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const FLASH_COL = new T.Color(0xb8c8ff); // 雷で光ったときの色
  let _stormTex = null;
  function stormTexture() { // 積乱雲用：ふちはやわらかく、中は詰まった雲
    if (_stormTex) return _stormTex;
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), R = rng(321);
    for (let i = 0; i < 18; i++) { // かたまりは画像の内側だけに描く（端に四角い縁が出ないように）
      const x = 44 + R() * 40, y = 46 + R() * 36, r = 14 + R() * 18;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(0.6, "rgba(255,255,255,.7)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
    _stormTex = new T.CanvasTexture(c);
    return _stormTex;
  }
  function makeStorms(cells, seed = 1) {
    const R = rng(seed * 4241 + 7), group = new T.Group(), list = [];
    cells.forEach(([nx, ny, r]) => {
      const cx = nx * W, cy = ny * H, sprites = [];
      for (let alt = STORM_BOTTOM + 200; alt <= STORM_TOP; alt += LOW ? 500 : 280) {
        const top = alt > STORM_TOP - 1500, rr = r * (0.75 + 0.25 * Math.sin(alt / 900) + (top ? 0.5 * (alt - (STORM_TOP - 1500)) / 1500 : 0)); // 上は金床のように広がる
        const n = LOW ? 3 : 6;
        for (let k = 0; k < n; k++) {
          const a = R() * Math.PI * 2, d = R() * rr * 0.45;
          const m = new T.SpriteMaterial({ map: stormTexture(), transparent: true, depthWrite: false, fog: false, opacity: 1 }); // 遠くからも見える目印なので、霞で消さない
          const h = Math.pow(alt / STORM_TOP, 2.2) + (R() - 0.5) * 0.12; // ほとんどは暗い雨雲。てっぺんだけ日が当たって明るい
          m.color.copy(ATM.cloudShade).multiplyScalar(0.28).lerp(ATM.cloudShade.clone().multiplyScalar(0.75), clamp01(h)); // 空より暗くして、遠くからも形が分かるようにする
          m.userData.base = m.color.clone();
          const sp = new T.Sprite(m);
          const size = rr * (0.8 + R() * 0.3);
          sp.scale.set(size, size * 1.1, 1);
          sp.position.set(cx + Math.cos(a) * d, alt * ALT_S * STORM_TALL, cy + Math.sin(a) * d * 0.8); // 見た目だけ高く伸ばして、塔のように見せる
          group.add(sp); sprites.push(sp);
        }
      }
      list.push({ x: cx, y: cy, r, sprites, glow: 0 });
    });
    group.list = list;
    group.inside = (x, y, alt) => list.findIndex(c => alt > STORM_BOTTOM && alt < STORM_TOP && Math.hypot(x - c.x, y - c.y) < c.r);
    // 稲妻：光ったとき、雲の中から地面へ向かうギザギザの光る線を一瞬出す（枝分かれつき）。点滅を弱める設定では出さない
    // 線は太さが 1px に固まって遠くで見えないので、幅のある帯を十字に組んで描く
    const boltMat = new T.MeshBasicMaterial({ color: 0xe8f0ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false, side: T.DoubleSide });
    const bolt = new T.Mesh(new T.BufferGeometry(), boltMat);
    bolt.frustumCulled = false; bolt.renderOrder = 10; group.add(bolt); group.bolt = bolt; // 雲の絵より後に描く（隠れないように）
    let boltT = 0;
    function makeBolt(c) {
      const pts = [], seg = (x0, y0, z0, x1, y1, z1, n, jit) => {
        let px = x0, py = y0, pz = z0;
        for (let i = 1; i <= n; i++) {
          const t = i / n, nx = x0 + (x1 - x0) * t + (i < n ? (Math.random() - 0.5) * jit : 0), ny = y0 + (y1 - y0) * t, nz = z0 + (z1 - z0) * t + (i < n ? (Math.random() - 0.5) * jit : 0);
          pts.push(px, py, pz, nx, ny, nz); px = nx; py = ny; pz = nz;
        }
      };
      const a = Math.random() * Math.PI * 2, d = Math.random() * c.r * 0.5, sx = c.x + Math.cos(a) * d, sz = c.y + Math.sin(a) * d;
      const top = 2600 * ALT_S * STORM_TALL, ex = sx + (Math.random() - 0.5) * c.r * 0.4, ez = sz + (Math.random() - 0.5) * c.r * 0.4;
      seg(sx, top, sz, ex, 0, ez, 14, c.r * 0.12);
      for (let b = 0; b < 3; b++) { // 枝
        const i = 2 + Math.floor(Math.random() * 8), o = i * 6;
        if (o + 5 >= pts.length) continue;
        const bx = pts[o + 3], by = pts[o + 4], bz = pts[o + 5];
        seg(bx, by, bz, bx + (Math.random() - 0.5) * c.r * 0.5, by * 0.45, bz + (Math.random() - 0.5) * c.r * 0.5, 5, c.r * 0.08);
      }
      const tri = [], w = Math.max(6, c.r * 0.028);
      for (let i = 0; i < pts.length; i += 6) {
        const [ax, ay, az, bx, by, bz] = pts.slice(i, i + 6), k = i < 14 * 6 ? 1 : 0.55; // 枝は細く
        for (const [ox, oz] of [[w * k, 0], [0, w * k]]) tri.push(ax - ox, ay, az - oz, ax + ox, ay, az + oz, bx + ox, by, bz + oz, ax - ox, ay, az - oz, bx + ox, by, bz + oz, bx - ox, by, bz - oz);
      }
      bolt.geometry.dispose(); bolt.geometry = new T.BufferGeometry(); bolt.geometry.setAttribute("position", new T.Float32BufferAttribute(tri, 3));
      boltT = 0.18;
    }
    group.flash = i => { if (!list[i]) return; list[i].glow = 1; if (!window.__calm) makeBolt(list[i]); };
    group.tick = dt => {
      if (/[?&]holdbolt/.test(location.search) && bolt.geometry.attributes.position) boltT = 0.18; // 確認用：稲妻を消さない
      if (boltT > 0) { boltT -= dt; boltMat.opacity = boltT > 0 ? (Math.random() < 0.7 ? 1 : 0.35) : 0; } // ちらつきながら消える
      for (const c of list) {
        if (c.glow <= 0) continue;
        c.glow = Math.max(0, c.glow - dt * 6);
        for (const sp of c.sprites) sp.material.color.copy(sp.material.userData.base).lerp(FLASH_COL, c.glow * 0.6 * (window.__calm ? 0.3 : 1)); // 設定で点滅を弱める
      }
    };
    return group;
  }

  // ------------------------------------------------------------ 海（動く波、空の映り込み、太陽の照り返し）
  // 画像は使わず、いくつかの波を足し合わせて水面の傾きを作る。water.tick(秒) で動かす
  function makeWater(fog) {
    const mat = new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uSun: { value: ATM.sun }, uDeep: { value: ATM.deep },
        uSky: { value: ATM.zenith }, uHorizon: { value: ATM.horizon }, uGlow: { value: ATM.glow },
        uFog: { value: ATM.fog }, uDisc: { value: ATM.disc }, uNear: { value: fog.near }, uFar: { value: fog.far },
      },
      vertexShader: "varying vec3 vPos;void main(){vec4 w=modelMatrix*vec4(position,1.0);vPos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}",
      fragmentShader:
        "uniform float uTime;uniform vec3 uSun;uniform vec3 uDeep;uniform vec3 uSky;uniform vec3 uHorizon;uniform vec3 uGlow;" +
        "uniform vec3 uFog;uniform vec3 uDisc;uniform float uNear;uniform float uFar;varying vec3 vPos;" +
        "void main(){vec2 p=vPos.xz;float t=uTime;vec2 g=vec2(0.0);" +
        // 波 = a·sin(k·p + 速さ·t) を 5 つ。g はその傾き
        "vec2 k;" +
        "k=vec2(1.0,0.2)*0.020;g+=k*1.00*cos(dot(k,p)+1.1*t);" +
        "k=vec2(-0.4,1.0)*0.033;g+=k*0.60*cos(dot(k,p)+1.5*t);" +
        "k=vec2(0.7,-0.7)*0.055;g+=k*0.35*cos(dot(k,p)+2.1*t);" +
        "k=vec2(-0.9,-0.3)*0.090;g+=k*0.20*cos(dot(k,p)+2.7*t);" +
        "k=vec2(0.2,0.9)*0.150;g+=k*0.12*cos(dot(k,p)+3.3*t);" +
        "vec3 n=normalize(vec3(-g.x*4.5,1.0,-g.y*4.5));" +
        "vec3 v=normalize(cameraPosition-vPos);" +
        "float fres=pow(1.0-max(dot(n,v),0.0),4.0);" +
        "vec3 r=reflect(-v,n);r.y=abs(r.y);" +
        "vec3 sky=mix(uHorizon,uSky,clamp(r.y*2.5,0.0,1.0));" +
        "float s=max(dot(r,uSun),0.0);" +
        "sky+=uGlow*pow(s,8.0)*0.35;" +
        "vec3 col=mix(uDeep,sky,0.12+0.78*fres);" +
        "col+=uDisc*vec3(1.0,0.84,0.71)*pow(s,1200.0)*2.4;" +            // 太陽の照り返し（ブルームで光る）
        "float d=length(cameraPosition-vPos);" +
        "col=mix(col,uFog,smoothstep(uNear,uFar,d));" +
        "gl_FragColor=vec4(col,mix(0.82,1.0,smoothstep(uNear*0.5,uFar,d)));}",
      transparent: true,
    });
    const sea = new T.Mesh(new T.PlaneGeometry(W * 6, H * 8), mat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(W / 2, 0.2, H / 2);
    sea.tick = sec => { mat.uniforms.uTime.value = sec; };
    return sea;
  }

  // ------------------------------------------------------------ 機体（とがった三角の翼＋垂直尾翼）。機首は +X
  function dartGeometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute([
      16, 0, 0, -10, 0, -11, -5, 0, 0,
      16, 0, 0, -5, 0, 0, -10, 0, 11,
      -2, 0, 0, -11, 6, 0, -10, 0, 0,
    ], 3));
    return g;
  }
  function makeDart(color, scale = 1) {
    const mesh = new T.Mesh(dartGeometry(), new T.MeshBasicMaterial({ color, side: T.DoubleSide }));
    const edges = new T.LineSegments(new T.EdgesGeometry(mesh.geometry), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    mesh.add(edges);
    mesh.rotation.order = "YZX"; // 向き(Y) → 機首の上げ下げ(Z) → ロール(X)
    mesh.scale.setScalar(scale);
    return mesh;
  }
  // ------------------------------------------------------------ 立体の機体（コードで作る）。機首は +X、長さ約 34
  //   kind: fighter / attacker / ace / bomber / awacs、team: 輪郭の色（0x4fb3ff など）、body: 機体の色
  //   返り値の .edgeMat（輪郭）、.setThrottle(0〜1)（アフターバーナー）
  function wing(points, thick) { // points: [[x, z], ...]（z は右側がプラス）
    const sh = new T.Shape();
    points.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
    const g = new T.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, -thick / 2, 0);
    return g;
  }
  function body(profile, seg = 8) { // profile: [[x, 半径], ...] を回して胴体にする
    const g = new T.LatheGeometry(profile.map(([x, r]) => new T.Vector2(r, x)), seg);
    g.rotateZ(-Math.PI / 2);
    return g;
  }
  const mirror = g => g.clone().scale(1, 1, -1);
  // 動かない部品を、材質ごとに 1 つの形にまとめる（描く回数を減らす）。輪郭の線も材質ごとにまとめる
  //   grp の直下のメッシュ（skip で除くもの以外）と、その子の LineSegments が対象。グループ（回るアンテナなど）やスプライトはそのまま
  function mergeStatic(grp, skip = () => false) {
    grp.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(grp.matrixWorld).invert(), m = new T.Matrix4();
    const meshes = new Map(), lines = new Map(), done = [];
    const put = (map, mat, geo) => { if (!map.has(mat)) map.set(mat, []); map.get(mat).push(geo); };
    for (const o of grp.children) {
      if (!o.isMesh || skip(o)) continue;
      m.multiplyMatrices(inv, o.matrixWorld);
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(m);
      put(meshes, o.material, g);
      for (const c of o.children) if (c.isLineSegments) { m.multiplyMatrices(inv, c.matrixWorld); put(lines, c.material, c.geometry.clone().applyMatrix4(m)); }
      done.push(o);
    }
    for (const o of done) grp.remove(o);
    const join = (geos, withNormal) => {
      const n = geos.reduce((a, g) => a + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = withNormal ? new Float32Array(n * 3) : null;
      let k = 0;
      for (const g of geos) {
        pos.set(g.attributes.position.array.subarray(0, g.attributes.position.count * 3), k * 3);
        if (nor) { if (!g.attributes.normal) g.computeVertexNormals(); nor.set(g.attributes.normal.array.subarray(0, g.attributes.position.count * 3), k * 3); }
        k += g.attributes.position.count; g.dispose();
      }
      const out = new T.BufferGeometry(); out.setAttribute("position", new T.BufferAttribute(pos, 3));
      if (nor) out.setAttribute("normal", new T.BufferAttribute(nor, 3));
      out.computeBoundingSphere();
      return out;
    };
    for (const [mat, geos] of meshes) grp.add(new T.Mesh(join(geos, true), mat));
    for (const [mat, geos] of lines) grp.add(new T.LineSegments(join(geos, false), mat));
  }

  // アフターバーナーの炎（ノズルから後ろへ伸びる円すい。根元は青白く、先はオレンジで消える。縞が流れる）
  const FLAME_VS = "varying float vU;void main(){vU=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}";
  const FLAME_FS = "uniform float uTime;uniform float uOp;uniform float uHot;varying float vU;" +
    "void main(){vec3 core=vec3(0.75,0.88,1.0)*1.8;vec3 hot=mix(vec3(1.0,0.5,0.15),vec3(1.0,0.75,0.35),uHot);" +
    "vec3 c=mix(core,hot,smoothstep(0.05,0.55,vU));float a=pow(1.0-vU,1.6)*(0.78+0.22*sin(vU*38.0-uTime*42.0));" +
    "gl_FragColor=vec4(c,a*uOp);}";
  let _flameGeo = null;
  const flameGeo = () => _flameGeo || (_flameGeo = new T.ConeGeometry(1, 1, 12, 1, true).rotateX(Math.PI).translate(0, 0.5, 0)); // 根元（太い方）が y=0、先が y=1
  // 機体の種類：fighter（標準機 VERMILION の形も兼ねる）/ swift / bastion / ace / attacker / bomber / awacs
  function makeAircraft(kind = "fighter", team = 0x4fb3ff, bodyColor = 0x9aa7b8) {
    const grp = new T.Group();
    grp.rotation.order = "YZX";
    // 材質：環境マップなしで、半球の光と太陽の光だけで陰影がつくように、金属っぽさは控えめにする
    // 明るい機体の色は少し抑える（昼の日なたで上面が白く飛ばないように）。つやも控えめにして照り返しを広げる
    const bc = new T.Color(bodyColor), lum = 0.3 * bc.r + 0.59 * bc.g + 0.11 * bc.b;
    if (lum > 0.5) bc.multiplyScalar(0.5 / lum);
    const mat = new T.MeshStandardMaterial({ color: bc, metalness: 0.15, roughness: 0.6, envMapIntensity: 0.3, flatShading: true });
    const under = new T.MeshStandardMaterial({ color: bc.clone().multiplyScalar(0.62), metalness: 0.1, roughness: 0.55, envMapIntensity: 0.25, flatShading: true }); // 腹側は暗く
    const dark = new T.MeshStandardMaterial({ color: 0x1b2230, metalness: 0.5, roughness: 0.55, flatShading: true });
    const light = new T.MeshStandardMaterial({ color: 0xe8ecef, metalness: 0.1, roughness: 0.5, flatShading: true }); // ミサイルの白
    const metal = new T.MeshStandardMaterial({ color: 0x6b7480, metalness: 0.35, roughness: 0.3, envMapIntensity: 0.4, flatShading: true }); // ノズル
    const glass = new T.MeshStandardMaterial({ color: 0x2a4f78, emissive: 0x0b2238, metalness: 0.2, roughness: 0.08, envMapIntensity: 0.45 }); // キャノピーは滑らかに光る
    const mark = new T.MeshStandardMaterial({ color: team, emissive: team, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4, flatShading: true }); // 尾翼の陣営の色
    const edgeMat = new T.LineBasicMaterial({ color: team, transparent: true, opacity: 0.55 });
    const add = (geo, m = mat, pos, rot, edges = true) => {
      const mesh = new T.Mesh(geo, m);
      if (pos) mesh.position.set(...pos);
      if (rot) mesh.rotation.set(...rot);
      if (edges) mesh.add(new T.LineSegments(new T.EdgesGeometry(geo, 35), edgeMat));
      grp.add(mesh);
      return mesh;
    };
    const both = (pts, thick, m = mat, pos, rot) => { add(wing(pts, thick), m, pos, rot); add(mirror(wing(pts, thick)), m, pos, rot); };
    const nozzles = [], lights = [];
    if (kind === "bomber") {
      add(body([[24, 0], [20, 2.2], [12, 3.4], [-14, 3.4], [-22, 1.6], [-24, 0]], 12), mat, null);
      both([[4, 0], [-6, 22], [-10, 22], [-6, 0]], 1);
      both([[-17, 0], [-22, 8], [-24, 8], [-23, 0]], 0.6);
      add(wing([[-15, 0], [-23, 7], [-25, 7], [-24, 0]], 0.6), mat, [0, 2, 0], [Math.PI / 2, 0, 0]);
      add(wing([[-20, 0], [-23.5, 6], [-24.8, 6], [-24.2, 0]], 0.65), mark, [0, 2.05, 0], [Math.PI / 2, 0, 0], false);
      for (const z of [-14, -7, 7, 14]) { // エンジン 4 基
        add(new T.CylinderGeometry(1.1, 1.1, 7, 10).rotateZ(Math.PI / 2), dark, [-1 + Math.abs(z) * -0.25, -1.2, z]);
        nozzles.push([-4.5 + Math.abs(z) * -0.25, -1.2, z, 0.9]);
      }
      add(new T.SphereGeometry(1.6, 12, 8).scale(1.6, 0.7, 1), glass, [18, 1.8, 0], null, false);
      lights.push([-9, 0.4, -22, 0xff3030], [-9, 0.4, 22, 0x30ff60]);
    } else if (kind === "awacs") {
      add(body([[20, 0], [16, 2], [8, 2.6], [-12, 2.6], [-18, 1.2], [-20, 0]], 12));
      both([[3, 0], [-1, 18], [-4, 18], [-5, 0]], 0.8);
      both([[-14, 0], [-17, 6], [-19, 6], [-19, 0]], 0.5);
      add(wing([[-13, 0], [-18, 6], [-20, 6], [-19, 0]], 0.5), mat, [0, 2, 0], [Math.PI / 2, 0, 0]);
      add(new T.CylinderGeometry(6, 6, 1.2, 20), dark, [-3, 5, 0]); // 背中の円盤（レーダー）
      add(new T.CylinderGeometry(6.1, 6.1, 0.25, 20), mark, [-3, 5, 0], null, false);
      add(new T.BoxGeometry(2, 3, 0.8), mat, [-3, 3.2, 0]);
      for (const z of [-7, 7]) { add(new T.CylinderGeometry(0.9, 0.9, 5, 10).rotateZ(Math.PI / 2), dark, [0, -1, z]); nozzles.push([-2.5, -1, z, 0.7]); }
      lights.push([-3, 0.3, -18, 0xff3030], [-3, 0.3, 18, 0x30ff60]);
    } else {
      // 戦闘機（fighter / ace / attacker）と自機の SWIFT・BASTION。寸法を少しずつ変える
      const S = {
        fighter: { len: 1, wid: 1, span: 1, sweep: 1, fins: 2, canard: false, nose: 1, eng: 2, pylons: false },
        ace: { len: 1.02, wid: 1, span: 1, sweep: 1.1, fins: 2, canard: true, nose: 1.05, eng: 2, pylons: false },
        attacker: { len: 1, wid: 1.12, span: 1.1, sweep: 0.75, fins: 1, canard: false, nose: 0.9, eng: 2, pylons: true },
        swift: { len: 1.1, wid: 0.85, span: 0.92, sweep: 1.35, fins: 1, canard: true, nose: 1.25, eng: 1, pylons: false },
        bastion: { len: 1.04, wid: 1.25, span: 1.22, sweep: 0.8, fins: 2, canard: false, nose: 0.95, eng: 2, pylons: true },
      }[kind] || {};
      const L = S.len || 1, R = S.wid || 1, SP = S.span || 1, SW = S.sweep || 1;
      // 胴体（横に少し平たい）と、黒い機首（レドーム）
      add(body([[16 * L, 0.55 * R], [13 * L, 1.15 * R], [9 * L, 1.85 * R], [5 * L, 2.3 * R], [0, 2.5 * R], [-8 * L, 2.5 * R], [-13 * L, 2.2 * R], [-15.5 * L, 1.75 * R]], 12).scale(1, 0.72, 1.12));
      add(body([[16 * L + 3 * S.nose, 0], [16 * L + 1.2, 0.45 * R], [16 * L, 0.56 * R]], 12).scale(1, 0.72, 1.12), dark, null, null, false);
      add(body([[4 * L, 0.6 * R], [-12 * L, 1.0 * R], [-15 * L, 0.6 * R]], 8).scale(1, 0.9, 1.4), under, [0, -1.25 * R, 0], null, false); // 腹の膨らみ
      add(body([[5 * L, 0], [3 * L, 0.9], [-11 * L, 1.0], [-13 * L, 0.4]], 8).scale(1, 0.9, 0.9), mat, [0, 1.35 * R, 0], null, false); // 背中の盛り上がり
      add(new T.SphereGeometry(1.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(2.7 * L, 1.05, 0.95), glass, [8 * L, 1.45 * R, 0], null, false); // キャノピー
      add(new T.TorusGeometry(1.45, 0.09, 4, 16, Math.PI).rotateY(Math.PI / 2).scale(1, 1, 0.95), dark, [7.2 * L, 1.45 * R, 0], null, false); // 枠
      add(new T.BoxGeometry(2.2, 0.06, 1.6), dark, [12 * L, 1.42 * R, 0], null, false); // 機首の反射よけ
      // 主翼（前縁の延長つき）と水平尾翼
      const wt = 12.5 * SP, wx = (x, k) => x - (1 - SW) * k; // 後退角を変える
      both([[8 * L, 1.8 * R], [wx(-6 * L, -4), wt], [wx(-9.5 * L, -4), wt], [-11.5 * L, 2.2 * R]], 0.5);
      both([[12 * L, 1.3 * R], [5 * L, 3.0 * R], [2 * L, 2.0 * R]], 0.4); // 前縁の延長（LERX）
      both([[-11 * L, 2 * R], [-15 * L, 6.5 * SP], [-16.8 * L, 6.5 * SP], [-16.5 * L, 2 * R]], 0.4);
      if (S.canard) both([[11 * L, 1.6 * R], [8.5 * L, 4.8], [7.4 * L, 4.8], [7.6 * L, 1.6 * R]], 0.3);
      // 垂直尾翼（先に陣営の色の帯）
      const fin = [[-8 * L, 0], [-14 * L, 6.8], [-16.2 * L, 6.8], [-15.2 * L, 0]], tip = [[-12.6 * L, 5.2], [-14 * L, 6.8], [-16.2 * L, 6.8], [-15.8 * L, 5.2]];
      if (S.fins === 1) {
        add(wing(fin, 0.5), mat, [0, 1.2 * R, 0], [Math.PI / 2, 0, 0]);
        add(wing(tip, 0.56), mark, [0, 1.2 * R, 0], [Math.PI / 2, 0, 0], false);
      } else for (const s of [-1, 1]) {
        add(wing(fin, 0.5), mat, [0, 1.2 * R, 1.5 * R * s], [Math.PI / 2 + 0.3 * s, 0, 0]);
        add(wing(tip, 0.56), mark, [0, 1.2 * R, 1.5 * R * s], [Math.PI / 2 + 0.3 * s, 0, 0], false);
      }
      // 空気取り入れ口（前が黒い穴）
      for (const s of [-1, 1]) {
        add(new T.BoxGeometry(7 * L, 1.7 * R, 1.5 * R), under, [1.5 * L, -0.9 * R, 2.3 * R * s]);
        add(new T.BoxGeometry(0.2, 1.4 * R, 1.2 * R), dark, [5.05 * L, -0.9 * R, 2.3 * R * s], null, false);
      }
      // 翼の下の兵装（攻撃機と BASTION）
      if (S.pylons) for (const s of [-1, 1]) for (const z of [5.5, 8.5]) {
        add(new T.CylinderGeometry(0.32, 0.32, 5, 8).rotateZ(Math.PI / 2), metal, [-2.5 * L, -0.9, z * SP * s], null, false);
        add(new T.ConeGeometry(0.32, 1, 8).rotateZ(-Math.PI / 2), dark, [0.5 * L, -0.9, z * SP * s], null, false);
      }
      // 空対空ミサイル（白い胴・黒い先・小さなフィン）：翼端のレールと、翼の下
      const aam = (x, y, z, len = 4.2) => {
        add(new T.CylinderGeometry(0.22, 0.22, len, 8).rotateZ(Math.PI / 2), light, [x, y, z], null, false);
        add(new T.ConeGeometry(0.22, 0.8, 8).rotateZ(-Math.PI / 2), dark, [x + len / 2 + 0.4, y, z], null, false);
        add(new T.BoxGeometry(0.9, 0.05, 0.9), dark, [x - len / 2 + 0.4, y, z], null, false);
        add(new T.BoxGeometry(0.9, 0.9, 0.05), dark, [x - len / 2 + 0.4, y, z], null, false);
      };
      const tipX = wx(-7.6 * L, -4);
      for (const sd of [-1, 1]) {
        add(new T.BoxGeometry(4.6, 0.25, 0.3), metal, [tipX, 0, (wt + 0.15) * sd], null, false); // 翼端のレール
        aam(tipX + 0.2, 0, (wt + 0.45) * sd);
        if (!S.pylons) { add(new T.BoxGeometry(2.5, 0.6, 0.2), dark, [-2.2 * L, -0.55, 7 * SP * sd], null, false); aam(-2.2 * L, -1.05, 7 * SP * sd); } // 翼の下のパイロンとミサイル
        add(wing([[-12 * L, 0], [-14.5 * L, 2.2], [-15.5 * L, 2.2], [-15 * L, 0]], 0.25), mat, [0, -1.3 * R, 1.3 * R * sd], [-Math.PI / 2 - 0.35 * sd, 0, 0], false); // 腹びれ
      }
      add(new T.CylinderGeometry(0.06, 0.06, 2.4, 6).rotateZ(Math.PI / 2), metal, [16 * L + 3 * S.nose + 1, 0, 0], null, false); // ピトー管
      add(new T.BoxGeometry(1.2, 0.8, 0.12), dark, [-3 * L, 2.3 * R, 0], null, false); // 背中のアンテナ
      add(new T.BoxGeometry(3, 0.08, 1.4), dark, [-6 * L, 2.45 * R, 0], null, false); // 背中の空気ブレーキ（線）
      // ノズル（金属の筒と縁の輪。後ろに炎が出る）
      const nz = S.eng === 1 ? [0] : [-0.95 * R, 0.95 * R], nr = S.eng === 1 ? 1.25 : 0.95;
      for (const z of nz) {
        add(new T.CylinderGeometry(nr * 0.88, nr * 1.05, 2, 12).rotateZ(Math.PI / 2), metal, [-15.8 * L, 0, z], null, false);
        add(new T.TorusGeometry(nr * 0.92, 0.12, 4, 12).rotateY(Math.PI / 2), dark, [-16.8 * L, 0, z], null, false);
        add(new T.CircleGeometry(nr * 0.78, 12).rotateY(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffa860 }), [-16.85 * L, 0, z], null, false); // 中の赤い光
        nozzles.push([-16.9 * L, 0, z, nr]);
      }
      lights.push([wx(-7.8 * L, -4), 0, -wt, 0xff3030], [wx(-7.8 * L, -4), 0, wt, 0x30ff60]);
    }
    // アフターバーナー：炎の円すい＋根元の光
    const flames = nozzles.map(([x, y, z, r]) => {
      const m = new T.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOp: { value: 0.5 }, uHot: { value: 0 } }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS,
        transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
      const f = new T.Mesh(flameGeo(), m);
      f.position.set(x, y, z); f.rotation.z = Math.PI / 2; f.r = r; // 円すいの +y を機体の後ろ（-x）へ
      grp.add(f);
      const s = new T.Sprite(new T.SpriteMaterial({ map: textures().flash, color: 0xffb070, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      s.position.set(x - 0.6, y, z); grp.add(s); f.glow = s;
      return f;
    });
    // 翼端灯（左が赤・右が緑）と、尾の白い衝突防止灯（点滅）
    const navs = lights.map(([x, y, z, c]) => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: textures().dot, color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      s.position.set(x, y, z); s.scale.set(1.6, 1.6, 1); grp.add(s); return s;
    });
    const strobe = new T.Sprite(new T.SpriteMaterial({ map: textures().dot, color: 0xffffff, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    strobe.position.set(kind === "bomber" ? -24 : kind === "awacs" ? -20 : -16, kind === "bomber" ? 9 : kind === "awacs" ? 7 : 8, 0); grp.add(strobe);
    grp.edgeMat = edgeMat;
    grp.bodyMat = mat;
    grp.setThrottle = k => {
      const t = performance.now() / 1000;
      for (const f of flames) {
        const len = f.r * (2.2 + 9 * k * k), wid = f.r * (0.8 + 0.15 * k); // 加速するほど長く
        f.scale.set(wid, len, wid);
        f.material.uniforms.uTime.value = t; f.material.uniforms.uOp.value = 0.35 + 0.65 * k; f.material.uniforms.uHot.value = k;
        const g = f.r * (2.4 + 4 * k); f.glow.scale.set(g, g, 1);
        f.glow.material.opacity = 0.3 + 0.6 * k;
        f.glow.material.color.setRGB(0.6 + 0.4 * k, 0.55 + 0.2 * k, 0.9 - 0.4 * k); // 弱いと青、強いとオレンジ
      }
      const blink = (t * 1.1) % 1 < 0.06;
      strobe.material.opacity = blink ? 0.9 : 0; strobe.scale.setScalar(blink ? 2.2 : 0.01);
      for (const n of navs) n.material.opacity = 0.75 + 0.25 * Math.sin(t * 3);
    };
    grp.setThrottle(0.3);
    mergeStatic(grp, o => o.material && o.material.isShaderMaterial); // 炎はまとめない
    return grp;
  }

  // ミサイル：細い胴体・とがった先・4 枚のフィンと、後ろの炎（形と材質は全部のミサイルで共有する）
  //   炎の揺らぎは missileFlame.uniforms.uTime を毎フレーム進める
  const missileFlame = new T.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOp: { value: 1 }, uHot: { value: 1 } }, vertexShader: FLAME_VS, fragmentShader: FLAME_FS,
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
  let _mslTpl = null;
  function makeMissile() {
    if (!_mslTpl) {
      const g = new T.Group(), body = new T.MeshLambertMaterial({ color: 0xd9dde3 }), tip = new T.MeshLambertMaterial({ color: 0x30343c });
      g.add(new T.Mesh(new T.CylinderGeometry(0.38, 0.38, 7, 8).rotateZ(Math.PI / 2), body));
      const nose = new T.Mesh(new T.ConeGeometry(0.38, 1.8, 8).rotateZ(-Math.PI / 2), tip); nose.position.x = 4.4; g.add(nose);
      for (let i = 0; i < 4; i++) { // 後ろのフィン（十字）
        const f = new T.Mesh(new T.BoxGeometry(1.6, 0.08, 1.1), tip);
        f.position.set(-2.8, 0, 0); f.rotation.x = i * Math.PI / 2; f.geometry.translate(0, 0, 0.75); g.add(f);
      }
      const fl = new T.Mesh(flameGeo(), missileFlame); fl.rotation.z = Math.PI / 2; fl.position.x = -3.5; fl.scale.set(0.45, 5, 0.45); g.add(fl);
      g.rotation.order = "YZX";
      _mslTpl = g;
    }
    return _mslTpl.clone();
  }

  // 地上目標と艦艇の形（kind は rules.js の KIND の名前。col は輪郭の色、naval なら船の色）
  //   返す Group に mats（輪郭の材質）・fills（本体の材質）・spins（回すアンテナ）を付ける
  function makeGroundObject(kind, col, naval) {
    // 部品：["box", 幅, 高さ, 奥行き, x, y, z] / ["cyl", 上の半径, 下の半径, 長さ, x, y, z, X 軸の回転, Z 軸の回転] / ["hull", 長さ, 幅, 高さ, x, y, z]（船体：前がとがる）
    //       / ["dish", 半径, x, y, z]（回るレーダーのアンテナ） / ["dome", 半径, x, y, z]（半球） / ["sph", 半径, x, y, z, 横, 縦, 奥]（つぶした球）
    //       / ["torus", 半径, 太さ, x, y, z]（土のうの輪など） / ["wheel", 半径, 幅, x, y, z]（車輪：横向きの円柱）
    //       色の指定：末尾に "dark"（黒っぽい）/ "deck"（甲板）/ "light"（明るい）/ "white" / "red" / "blue" / "orange" / "glass"（窓）。前は +X
    // 砲身・発射筒：根元 (x, y, z) から、仰角 elev（ラジアン、前向き）で長さ len の円柱
    const gun = (x, y, z, len, r, elev, tone = "dark", tip = 0) => {
      const cx = x + Math.cos(elev) * len / 2, cy = y + Math.sin(elev) * len / 2, out = [["cyl", r, r, len, cx, cy, z, 0, -(Math.PI / 2 - elev), tone]];
      if (tip) out.push(["cyl", r * tip, r * tip, len * 0.12, x + Math.cos(elev) * len * 0.95, y + Math.sin(elev) * len * 0.95, z, 0, -(Math.PI / 2 - elev), "dark"]); // 砲口の太い部分
      return out;
    };
    const wheels = (n, x0, dx, y, zs, r = 2.2, w = 1.6) => { const o = []; for (let i = 0; i < n; i++) for (const z of zs) o.push(["wheel", r, w, x0 + i * dx, y, z, "dark"]); return o; };
    const tracks = (len, x, z, h = 3.4, w = 3) => [["box", len, h, w, x, h / 2, z, "dark"], ["box", len, h, w, x, h / 2, -z, "dark"], ...wheels(5, x - len * 0.4, len * 0.2, h / 2, [z + w / 2 + 0.05, -z - w / 2 - 0.05], h * 0.42, 0.4)];
    const tubes = (x, y, z, n, m, len, r, elev, gap) => { const o = []; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { o.push(...gun(x, y + i * gap, z + (j - (m - 1) / 2) * gap, len, r, elev, "light")); o.push(["cyl", r * 1.02, r * 1.02, 0.3, x + Math.cos(elev) * len, y + i * gap + Math.sin(elev) * len, z + (j - (m - 1) / 2) * gap, 0, -(Math.PI / 2 - elev), "red"]); } return o; }; // 先に赤いふた
    const sandbags = (r, y = 1.2) => [["torus", r, 1.4, 0, y, 0, "sand"]];
    const parts = {
      // 対空砲陣地：土のうで囲んだ台に、2 連装の機関砲と弾薬箱
      aa: [["cyl", 13, 14, 2.4, 0, 1.2, 0], ...sandbags(13, 2.6), ["cyl", 4, 5, 3, 0, 4, 0, "dark"], ["box", 7, 4, 6, 0, 7.5, 0],
        ...gun(2, 8.5, 1.4, 15, 0.5, 0.6, "dark", 1.8), ...gun(2, 8.5, -1.4, 15, 0.5, 0.6, "dark", 1.8), ["box", 3, 2.5, 4, -6, 3.8, 7, "orange"], ["box", 3, 2.5, 4, -6, 3.8, -7, "orange"]],
      // 自走対空砲：履帯の車体に、砲塔・2 連装機関砲・後ろで回るレーダー
      spaag: [...tracks(26, 0, 5.5), ["box", 26, 4, 10, 0, 5.4, 0], ["box", 6, 2, 9, 11, 4.4, 0, "dark"], ["box", 11, 5, 9, -1, 10, 0], ["box", 4, 3, 7, 4, 10, 0],
        ...gun(5, 11, 3, 16, 0.45, 0.75, "dark", 1.6), ...gun(5, 11, -3, 16, 0.45, 0.75, "dark", 1.6), ["cyl", 0.6, 0.6, 4, -4, 14.5, 0], ["dish", 3, -4, 17, 0], ["cyl", 0.15, 0.15, 8, -9, 16, 3, 0, 0, "dark"]],
      // 高射砲：円い陣地に土のう、大きな砲塔と長い砲身（先に砲口制退器）
      flak: [["cyl", 11, 12, 4, 0, 2, 0], ...sandbags(11.5, 4.2), ["cyl", 6, 6.5, 4, 0, 6, 0, "dark"], ["box", 10, 6, 8, 1, 10, 0], ["box", 4, 3, 6, -5, 10, 0, "dark"],
        ...gun(5, 11, 0, 28, 1.0, 0.75, "dark", 1.7), ["box", 2.5, 2.5, 3, -9, 5.5, 8, "orange"]],
      // SAM サイト：トラックの荷台に 4 本の発射筒、そばにレーダー
      sam: [["box", 26, 2, 10, 0, 3.5, 0, "dark"], ["box", 6, 6, 9, 10, 7, 0], ["box", 2, 2.5, 8, 13.2, 7.5, 0, "glass"], ...wheels(4, -9, 6, 2.2, [5.2, -5.2], 2.2, 1.6),
        ["box", 14, 1.5, 9, -3, 5.2, 0], ...tubes(-8, 7, 0, 2, 2, 15, 1.1, 0.55, 2.4), ["cyl", 0.5, 0.5, 6, -16, 5, 9, 0, 0, "dark"], ["dish", 3.5, -16, 9, 9]],
      // 短距離 SAM：履帯の車体に、6 本の発射筒をのせた砲塔とレーダー
      ssam: [...tracks(22, 0, 5), ["box", 22, 4, 9, 0, 5.4, 0], ["cyl", 4, 4.5, 3, -1, 9, 0, "dark"], ["box", 6, 4, 7, -1, 12, 0],
        ...tubes(-2, 11, 4.8, 3, 1, 9, 0.75, 0.7, 1.8), ...tubes(-2, 11, -4.8, 3, 1, 9, 0.75, 0.7, 1.8), ["dish", 2.6, -6, 16, 0]],
      // 警戒レーダー：建物と、骨組みの塔の上で回る大きなアンテナ、横に白いドーム
      radar: [["box", 18, 6, 14, 0, 3, 0], ["box", 18, 0.6, 14, 0, 6.3, 0, "dark"], ["box", 3, 2.5, 0.3, 3, 3.5, 7.1, "glass"], ["box", 3, 2.5, 0.3, -4, 3.5, 7.1, "glass"],
        ["cyl", 1.2, 2.6, 28, 0, 20, 0, 0, 0, "dark"], ["box", 6, 0.6, 6, 0, 14, 0, "dark"], ["box", 6, 0.6, 6, 0, 24, 0, "dark"], ["box", 5, 4, 5, 0, 35, 0], ["dish", 11, 0, 40, 0],
        ["dome", 5, -12, 0, 9, "white"], ["cyl", 5, 5, 3, -12, 1.5, 9, 0, 0, "white"]],
      // 移動式ミサイル発射台：8 輪の大きなトラック、運転席、斜めに立てた大きなミサイル（先が赤、後ろにフィン）
      launcher: [["box", 36, 2.5, 11, 0, 3.6, 0, "dark"], ...wheels(4, -13, 5.2, 2.4, [5.8, -5.8], 2.4, 1.8), ["box", 8, 7, 11, 15, 8, 0], ["box", 2, 3, 10, 19.1, 9, 0, "glass"],
        ["box", 22, 2, 8, -3, 5.8, 0], ...gun(-12, 8, 0, 24, 1.9, 0.32, "light"), ["cyl", 0.1, 1.9, 4.5, -12 + Math.cos(0.32) * 26, 8 + Math.sin(0.32) * 26, 0, 0, -(Math.PI / 2 - 0.32), "red"],
        ["box", 3, 0.3, 6, -11, 7.8, 0, "dark"], ["box", 1.2, 6, 1, -1, 9, 4, "dark"], ["box", 1.2, 6, 1, -1, 9, -4, "dark"]],
      // 燃料貯蔵施設：丸屋根のタンク 3 基、配管、はしご
      fuel: [["cyl", 8, 8, 12, -12, 6, 0, 0, 0, "light"], ["sph", 8, -12, 12, 0, 1, 0.3, 1, "white"], ["cyl", 8, 8, 12, 12, 6, 0, 0, 0, "light"], ["sph", 8, 12, 12, 0, 1, 0.3, 1, "white"],
        ["cyl", 8, 8, 12, 0, 6, 18, 0, 0, "light"], ["sph", 8, 0, 12, 18, 1, 0.3, 1, "white"], ["cyl", 8.1, 8.1, 1.2, -12, 4, 0, 0, 0, "red"], ["cyl", 8.1, 8.1, 1.2, 12, 4, 0, 0, 0, "red"], ["cyl", 8.1, 8.1, 1.2, 0, 4, 18, 0, 0, "red"],
        ["cyl", 0.6, 0.6, 24, 0, 2, -8, 0, Math.PI / 2, "dark"], ["cyl", 0.6, 0.6, 18, -6, 2, 9, Math.PI / 2, 0, "dark"], ["box", 0.4, 12, 1.2, -12, 6, 8.2, "dark"], ["box", 24, 0.2, 0.2, 0, 6.2, -8.2, "red"]],
      // 指揮所・総司令部：2 段の建物、窓の列、アンテナの柱、パラボラ、白いドーム
      command: [["box", 44, 14, 34, 0, 7, 0], ["box", 44.2, 1.5, 34.2, 0, 9, 0, "glass"], ["box", 44.2, 1.5, 34.2, 0, 4, 0, "glass"], ["box", 44, 1, 34, 0, 14.5, 0, "dark"],
        ["box", 20, 9, 16, -6, 19.5, 0], ["box", 20.2, 1.4, 16.2, -6, 21, 0, "glass"], ["cyl", 0.6, 0.6, 30, 12, 30, 8, 0, 0, "dark"], ["box", 6, 0.3, 0.3, 12, 40, 8, "dark"], ["box", 4, 0.3, 0.3, 12, 36, 8, "dark"],
        ["dish", 5, 12, 26, -8], ["dome", 4.5, 14, 15, -10, "white"]],
      // 巨大な要塞砲：土台・土のう・砲塔・長い砲身 2 本（砲口が太い）・レーダー・弾薬庫
      fortress: [["cyl", 40, 46, 14, 0, 7, 0], ["torus", 43, 2.2, 0, 14.5, 0, "sand"], ["cyl", 26, 32, 12, 0, 20, 0, 0, 0, "dark"], ["box", 30, 12, 24, -4, 32, 0], ["box", 10, 8, 24, -22, 30, 0, "dark"],
        ...gun(8, 34, 6, 90, 3.4, 0.32, "dark", 1.5), ...gun(8, 34, -6, 90, 3.4, 0.32, "dark", 1.5), ["dish", 7, -14, 44, 0], ["box", 12, 6, 10, -30, 3, 30, "dark"], ["box", 12, 6, 10, 30, 3, -32, "dark"]],
      // 練習飛行の標的（重ねた丸い板）
      target: [["cyl", 18, 18, 3, 0, 1.5, 0, 0, 0, "light"], ["cyl", 13, 13, 3.4, 0, 1.7, 0, 0, 0, "red"], ["cyl", 8, 8, 3.8, 0, 1.9, 0, 0, 0, "white"], ["cyl", 4, 4, 5, 0, 2.5, 0, 0, 0, "red"]],
      // 駆逐艦：喫水線の帯、前の主砲、垂直発射装置、段の艦橋と窓、マストと横木、煙突、近接防空砲、ヘリ甲板
      ship: [["hull", 76, 16, 8, 0, 3, 0], ["hull", 76.4, 16.4, 1.2, 0, 0.4, 0, "red"], ["box", 60, 0.4, 14, -6, 7.2, 0, "deck"],
        ["cyl", 2.6, 3, 2.5, 22, 8.5, 0, 0, 0, "dark"], ["box", 4, 2, 4, 22, 10.5, 0], ...gun(23, 10.5, 0, 9, 0.35, 0.18, "dark"), ["box", 6, 1, 6, 14, 7.8, 0, "dark"],
        ["box", 16, 6, 11, 2, 10.5, 0], ["box", 10, 4, 9, 4, 15.5, 0], ["box", 0.3, 1.2, 8.2, 9.2, 16, 0, "glass"], ["cyl", 0.5, 0.7, 14, 2, 24, 0, 0, 0, "dark"], ["box", 0.4, 0.4, 8, 2, 27, 0, "dark"], ["dish", 2.5, 2, 30, 0],
        ["box", 5, 7, 5, -9, 11, 0, "dark"], ["cyl", 1.2, 1.2, 2.5, -15, 8.5, 0, 0, 0], ["dome", 1.3, -15, 9.8, 0, "white"], ["sph", 1.4, -2, 9, 6, 2.6, 0.8, 1, "orange"], ["sph", 1.4, -2, 9, -6, 2.6, 0.8, 1, "orange"],
        ["box", 14, 0.5, 13, -28, 7.4, 0, "deck"], ["torus", 4, 0.25, -28, 7.8, 0, "white"]],
      frigate: [["hull", 64, 13, 7, 0, 2.5, 0], ["hull", 64.4, 13.4, 1, 0, 0.3, 0, "red"], ["box", 50, 0.4, 11, -5, 6.2, 0, "deck"],
        ["cyl", 2, 2.4, 2, 17, 7.2, 0, 0, 0, "dark"], ["box", 3, 1.6, 3, 17, 8.8, 0], ...gun(18, 8.8, 0, 7, 0.3, 0.2, "dark"),
        ["box", 14, 5, 9, -1, 9, 0], ["box", 0.3, 1.2, 7, 6.2, 10, 0, "glass"], ["cyl", 0.5, 0.6, 12, -1, 17, 0, 0, 0, "dark"], ["box", 0.4, 0.4, 7, -1, 20, 0, "dark"], ["dish", 2, -1, 24, 0],
        ["box", 4, 5, 4, -9, 9, 0, "dark"], ["cyl", 1, 1, 2, -13, 7.5, 0, 0, 0], ["dome", 1.1, -13, 8.5, 0, "white"], ["box", 12, 0.4, 11, -24, 6.4, 0, "deck"], ["torus", 3.4, 0.22, -24, 6.8, 0, "white"]],
      // 空母：甲板・白線・エレベーター・艦橋の段とマスト・レーダー・駐機している戦闘機
      carrier: [["hull", 140, 30, 9, 0, 3, 0], ["hull", 140.4, 30.4, 1.4, 0, 0.5, 0, "red"], ["box", 136, 1.5, 34, -4, 8.2, 0, "deck"],
        ["box", 120, 0.3, 0.8, -6, 9.1, 0, "light"], ["box", 50, 0.3, 0.8, 20, 9.1, -8, "light"], ["box", 14, 0.3, 12, -30, 9.05, -11, "dark"], ["box", 14, 0.3, 12, 30, 9.05, 13, "dark"],
        ["box", 22, 12, 8, 14, 15, 13], ["box", 14, 6, 7, 14, 24, 13], ["box", 0.3, 1.4, 6.4, 21.2, 25, 13, "glass"], ["cyl", 0.6, 0.6, 14, 16, 33, 13, 0, 0, "dark"], ["box", 0.4, 0.4, 6, 16, 36, 13, "dark"], ["dish", 4, 10, 30, 13], ["box", 3, 4, 3, 6, 23, 13, "dark"],
        ...[[-40, -8], [-48, -8], [-56, -8], [-44, 6], [-52, 6]].flatMap(([x, z]) => [["box", 9, 1.2, 1.6, x, 9.6, z, "light"], ["box", 4, 0.3, 8, x - 1, 9.6, z, "light"], ["box", 1.5, 2, 0.3, x - 4, 10.6, z, "light"]])],
      // 輸送船：喫水線の帯、後ろの船橋と煙突、色とりどりのコンテナ、クレーン
      cargo: [["hull", 88, 20, 10, 0, 4, 0], ["hull", 88.4, 20.4, 1.4, 0, 0.6, 0, "red"], ["box", 14, 12, 18, -34, 15, 0], ["box", 14, 5, 18, -34, 23.5, 0], ["box", 0.3, 1.4, 16, -26.8, 24, 0, "glass"],
        ["cyl", 1.8, 2, 7, -39, 29, 0, 0, 0, "dark"], ["box", 3.6, 1.4, 4, -39, 32, 0, "red"],
        ...[[-16, "blue"], [-6, "orange"], [4, "red"], [14, "blue"], [24, "orange"]].flatMap(([x, t], i) => [["box", 9, 5, 7.5, x, 11.5, 4, t], ["box", 9, 5, 7.5, x, 11.5, -4, i % 2 ? "light" : "red"], ...(i % 2 ? [] : [["box", 9, 5, 7.5, x, 16.5, 4, "light"]])]),
        ["cyl", 0.6, 0.6, 14, -1, 16, 9, 0, 0, "dark"], ["cyl", 0.3, 0.3, 14, 4, 21, 9, 0, -1.0, "dark"], ["cyl", 0.6, 0.6, 14, 19, 16, -9, 0, 0, "dark"], ["cyl", 0.3, 0.3, 14, 24, 21, -9, 0, -1.0, "dark"]],
    }[kind];
    const grp = new T.Group();
    const mats = [], fills = [], spins = []; // 輪郭（目標の色。当たると白く光る）・本体（太陽の光で陰影が付く）・回るアンテナ
    const base = naval ? 0x5a6270 : 0x6a6458, tint = { dark: 0x2a2d33, deck: 0x3b3f46, light: 0xb7b3a6, white: 0xd8dde0, sand: 0x8a7d5a, red: 0x8a3b32, blue: 0x35567a, orange: 0xb0702e, glass: 0x9fd8ff };
    const num = v => (typeof v === "number" ? v : 0);
    const geoOf = pt => {
      const [k, a, b, c] = pt;
      if (k === "box") return new T.BoxGeometry(a, b, c);
      if (k === "cyl") return new T.CylinderGeometry(a, b, c, 12).rotateX(num(pt[7])).rotateZ(num(pt[8])); // 回転を書かずに色を書いた部品もある（色の名前は回転にしない）
      if (k === "dome") return new T.SphereGeometry(a, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
      if (k === "sph") return new T.SphereGeometry(a, 10, 6).scale(num(pt[5]) || 1, num(pt[6]) || 1, num(pt[7]) || 1);
      if (k === "torus") return new T.TorusGeometry(a, b, 5, 24).rotateX(Math.PI / 2);
      if (k === "wheel") return new T.CylinderGeometry(a, a, b, 12).rotateX(Math.PI / 2);
      if (k === "dish") return new T.SphereGeometry(a, 16, 6, 0, Math.PI * 2, 0, 0.75).scale(1, 0.55, 1).rotateZ(Math.PI / 2 + 0.35); // 横を向いたお椀（少し上向き）
      if (k === "hull") { // 上から見た形（前がとがる）を高さぶん押し出す
        const L = a, Wd = b / 2, sh = new T.Shape();
        sh.moveTo(-L / 2, -Wd * 0.85); sh.lineTo(L * 0.25, -Wd); sh.quadraticCurveTo(L * 0.46, -Wd * 0.7, L / 2, 0);
        sh.quadraticCurveTo(L * 0.46, Wd * 0.7, L * 0.25, Wd); sh.lineTo(-L / 2, Wd * 0.85); sh.lineTo(-L / 2, -Wd * 0.85);
        return new T.ExtrudeGeometry(sh, { depth: c, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, c / 2, 0);
      }
    };
    const edge = new T.LineBasicMaterial({ color: col }), matOf = {}; // 輪郭は 1 つの材質、本体は色ごとに 1 つ（あとで色ごとにまとめて描くため）
    for (const pt of parts) {
      const geo = geoOf(pt), k = pt[0];
      const pos = k === "dish" || k === "dome" || k === "sph" ? pt.slice(2, 5) : k === "torus" || k === "wheel" ? pt.slice(3, 6) : pt.slice(4, 7);
      const tone = typeof pt[pt.length - 1] === "string" && pt.length > 4 && tint[pt[pt.length - 1]];
      const mk = (tone || base) + (k === "dish" ? "d" : "");
      const fill = matOf[mk] || (matOf[mk] = new T.MeshLambertMaterial({ color: tone || base, side: k === "dish" ? T.DoubleSide : T.FrontSide }));
      if (tone === tint.glass) fill.emissive = new T.Color(0x1a4a66); // 窓は少し光る
      const mesh = new T.Mesh(geo, fill);
      mesh.position.set(...pos);
      if (!["torus", "wheel", "sph", "dome"].includes(k) && tone !== tint.glass) mesh.add(new T.LineSegments(new T.EdgesGeometry(geo, 30), edge)); // 丸い部品と窓は輪郭なし（線だらけにならないよう）
      if (k === "dish") { const piv = new T.Group(); piv.position.copy(mesh.position); mesh.position.set(0, 0, 0); piv.add(mesh); grp.add(piv); spins.push(piv); }
      else grp.add(mesh);
      if (!fills.includes(fill)) fills.push(fill);
    }
    mats.push(edge);
    mergeStatic(grp);
    grp.rotation.order = "YZX";
    grp.mats = mats; grp.fills = fills; grp.spins = spins;
    return grp;
  }

  // ------------------------------------------------------------ 煙と火の粒（たくさんの粒をまとめて 1 回で描く）
  //   add({ x, y, z（3D の座標）, vx, vy, vz, life, s0, s1（大きさの始めと終わり）, c: [r,g,b], a（濃さ） })
  //   update(秒) で動かす。additive: true なら火のように光を足す
  let _smokeTex = null;
  function smokeTexture() {
    if (_smokeTex) return _smokeTex;
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), R = rng(7);
    for (let i = 0; i < 9; i++) {
      const x = 20 + R() * 24, y = 20 + R() * 24, r = 12 + R() * 14, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.5)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }
    _smokeTex = new T.CanvasTexture(c);
    return _smokeTex;
  }
  function makeParticles({ capacity = 1500, additive = false, fog = { near: 1600, far: 6000 } } = {}) {
    const pos = new Float32Array(capacity * 3), col = new Float32Array(capacity * 4), size = new Float32Array(capacity);
    const geo = new T.BufferGeometry();
    const aPos = new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage);
    const aCol = new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage);
    const aSize = new T.BufferAttribute(size, 1).setUsage(T.DynamicDrawUsage);
    geo.setAttribute("position", aPos); geo.setAttribute("aCol", aCol); geo.setAttribute("aSize", aSize);
    const mat = new T.ShaderMaterial({
      uniforms: { uMap: { value: additive ? textures().flash : smokeTexture() }, uFog: { value: ATM.fog }, uNear: { value: fog.near }, uFar: { value: fog.far },
        uScale: { value: 600 } },
      vertexShader: "attribute vec4 aCol;attribute float aSize;uniform float uScale;varying vec4 vCol;varying float vD;" +
        "void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);vD=-mv.z;vCol=aCol;gl_PointSize=aSize*uScale/max(-mv.z,1.0);gl_Position=projectionMatrix*mv;}",
      fragmentShader: "uniform sampler2D uMap;uniform vec3 uFog;uniform float uNear;uniform float uFar;varying vec4 vCol;varying float vD;" +
        "void main(){vec4 t=texture2D(uMap,gl_PointCoord);float f=smoothstep(uNear,uFar,vD);" +
        (additive ? "gl_FragColor=vec4(vCol.rgb*t.rgb,t.a*vCol.a*(1.0-f));}" : "gl_FragColor=vec4(mix(vCol.rgb,uFog,f),t.a*vCol.a);}"),
      transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = additive ? 3 : 2;
    const list = [];
    points.add = p => { if (list.length < capacity) list.push(Object.assign({ t: 0, a: 1, vx: 0, vy: 0, vz: 0, s1: p.s0, drag: 0.6 }, p)); };
    points.update = dt => {
      let n = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const q = list[i];
        q.t += dt;
        if (q.t >= q.life) { list[i] = list[list.length - 1]; list.pop(); continue; }
        const k = 1 - Math.exp(-q.drag * dt);
        q.vx -= q.vx * k; q.vy -= q.vy * k; q.vz -= q.vz * k;
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      }
      for (const q of list) {
        const u = q.t / q.life;
        pos[n * 3] = q.x; pos[n * 3 + 1] = q.y; pos[n * 3 + 2] = q.z;
        const fade = additive ? (1 - u) * (1 - u) : Math.min(1, u * 6) * (1 - u); // 火はすぐ消え、煙はふわっと出て消える
        col[n * 4] = q.c[0]; col[n * 4 + 1] = q.c[1]; col[n * 4 + 2] = q.c[2]; col[n * 4 + 3] = q.a * fade;
        size[n] = q.s0 + (q.s1 - q.s0) * Math.sqrt(u);
        n++;
      }
      geo.setDrawRange(0, n);
      aPos.needsUpdate = aCol.needsUpdate = aSize.needsUpdate = true;
    };
    points.clear = () => { list.length = 0; geo.setDrawRange(0, 0); };
    return points;
  }

  // 爆発の瞬間に周りを照らす光（数を決めて使い回す。足したり消したりすると重くなるため）
  function makeFlashLights(scene, count = 4) {
    if (LOW) return { flash() {}, update() {} }; // 画質「低」では使わない（光が多いと重い）
    const lights = [];
    for (let i = 0; i < count; i++) {
      const l = new T.PointLight(0xffa050, 0, 900, 2);
      scene.add(l);
      lights.push({ l, t: 1, max: 1, power: 0 });
    }
    let next = 0;
    return {
      flash(x, y, z, power = 6, max = 0.5) { const o = lights[next++ % count]; o.l.position.set(x, y, z); o.t = 0; o.max = max; o.power = power; },
      update(dt) { for (const o of lights) { o.t += dt; o.l.intensity = o.t < o.max ? o.power * (1 - o.t / o.max) : 0; } },
    };
  }

  // 空の環境マップ（機体の金属に映り込む空）。時間帯を変えたら作り直す
  function makeEnv(renderer) {
    if (!T.PMREMGenerator) return null;
    const sc = new T.Scene(), pm = new T.PMREMGenerator(renderer);
    // 映り込み用の空：上の色 → 地平線 → 地面の暗い色のグラデーションだけ（太陽の円盤は入れない。明るすぎて機体が白く飛ぶため）
    const env = new T.ShaderMaterial({
      uniforms: { uTop: { value: ATM.zenith.clone() }, uHor: { value: ATM.horizon.clone() }, uGlow: { value: ATM.glow.clone() }, uSun: { value: ATM.sun.clone() }, uLow: { value: ATM.deep.clone() } },
      vertexShader: "varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
      fragmentShader: "uniform vec3 uTop;uniform vec3 uHor;uniform vec3 uGlow;uniform vec3 uSun;uniform vec3 uLow;varying vec3 vD;" +
        "void main(){float y=vD.y;vec3 c=y>0.0?mix(uHor,uTop,pow(y,0.5)):mix(uHor,uLow*0.6,pow(-y,0.4));" +
        "c+=uGlow*0.35*pow(max(dot(vD,normalize(uSun)),0.0),6.0);gl_FragColor=vec4(min(c,vec3(1.0)),1.0);}",
      side: T.BackSide, depthWrite: false });
    sc.add(new T.Mesh(new T.SphereGeometry(100, 32, 16), env));
    const rt = pm.fromScene(sc, 0.02, 0.1, 1000);
    pm.dispose(); sc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    return rt.texture;
  }

  // 太陽の光（立体の機体用）。シーンに 1 回入れる
  function addLights(scene) {
    const hemi = new T.HemisphereLight(), sun = new T.DirectionalLight();
    const L = { apply() {
      const t = TIMES[ATM.key];
      hemi.color.set(t.hemi[0]); hemi.groundColor.set(t.hemi[1]); hemi.intensity = t.hemi[2];
      sun.color.set(t.light[0]); sun.intensity = t.light[1]; sun.position.copy(ATM.sun).multiplyScalar(1000);
    } };
    L.apply(); ATM.lights.push(L);
    scene.add(hemi, sun);
    return () => { const i = ATM.lights.indexOf(L); if (i >= 0) ATM.lights.splice(i, 1); scene.remove(hemi, sun); }; // 取り外す
  }

  // ゲームの向き（ang）・機首の角度・ロールを 3D の向きにする
  function orient(obj, ang, pitch, roll) { obj.rotation.set(roll, -ang, pitch); }

  // ------------------------------------------------------------ 光る航跡リボン（機体の傾きで本当にねじれる）
  const VS = "attribute float aT;attribute float aE;varying float vT;varying float vE;" +
    "void main(){vT=aT;vE=aE;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}";
  const FS = "uniform float uTime;uniform float uTail;uniform float uFresh;uniform vec3 uColor;uniform float uOp;varying float vT;varying float vE;" +
    // 幅の向き：真ん中（e=0）が明るい芯、ふちへ向かってやわらかく消える。出たばかりの所は白っぽく熱い色
    "void main(){float age=uTime-vT;if(age<0.0)discard;float a=uTail>0.0?clamp(1.0-age/uTail,0.0,1.0):1.0;if(a<=0.0)discard;a*=a;" +
    "float e=abs(vE*2.0-1.0);float core=exp(-e*e*9.0);float soft=1.0-e*e;float fr=uFresh>0.0?exp(-age/uFresh):0.0;" +
    "vec3 c=mix(uColor,vec3(1.0),0.5*core*fr+0.08*core);" +
    "gl_FragColor=vec4(c*(0.4+0.65*core),uOp*a*soft*(0.18+0.82*core)*(0.75+0.25*fr));}";

  class Ribbon {
    // samples: [[x, y, 高度m, ロール, 時刻], ...]
    constructor(color, width, cap, { tail = 0, fresh = 0, op = 0.9 } = {}) {
      this.cap = cap; this.width = width; this.tail = tail;
      this.pos = new Float32Array(cap * 6);
      this.at = new Float32Array(cap * 2);
      const ae = new Float32Array(cap * 2), idx = [];
      for (let i = 0; i < cap; i++) ae[i * 2 + 1] = 1;
      for (let i = 0; i < cap - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new T.BufferGeometry();
      this.posAttr = new T.BufferAttribute(this.pos, 3); this.posAttr.setUsage(T.DynamicDrawUsage);
      this.atAttr = new T.BufferAttribute(this.at, 1); this.atAttr.setUsage(T.DynamicDrawUsage);
      g.setAttribute("position", this.posAttr);
      g.setAttribute("aT", this.atAttr);
      g.setAttribute("aE", new T.BufferAttribute(ae, 1));
      g.setIndex(idx);
      g.setDrawRange(0, 0);
      this.mat = new T.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uTail: { value: tail }, uFresh: { value: fresh }, uColor: { value: new T.Color(color) }, uOp: { value: op } },
        vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      });
      this.mesh = new T.Mesh(g, this.mat);
      this.mesh.frustumCulled = false;
    }
    // head：最後に足す今の位置（配列を作り直さずに済むよう、別に渡す）
    set(samples, now, head) {
      const len = samples.length + (head ? 1 : 0), at = i => (i < samples.length ? samples[i] : head);
      const n = Math.min(len, this.cap), s0 = len - n, tail = this.tail, headT = n ? at(len - 1)[4] : 0;
      for (let i = 0; i < n; i++) {
        // 幅：機体のすぐ後ろは細く（機体を隠さない）、少し後ろで太くなり、古い所ほど細くなる
        const age = headT - at(s0 + i)[4];
        const grow = tail > 0 ? Math.min(1, age / (tail * 0.16)) : Math.min(1, (n - 1 - i) / 8);
        const w = this.width * (0.1 + 0.9 * Math.pow(grow, 0.7)) * (tail > 0 ? 0.4 + 0.6 * Math.max(0, 1 - age / tail) : 1);
        const p = at(s0 + i), q = at(s0 + Math.min(n - 1, i + 1)), r = at(s0 + Math.max(0, i - 1));
        let fx = q[0] - r[0], fy = (q[2] - r[2]) * ALT_S, fz = q[1] - r[1];
        const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
        // 右向き = 進行方向 × 上、本当の上 = 右 × 進行方向
        let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
        const c = Math.cos(p[3] || 0), sn = Math.sin(p[3] || 0);
        const wx = (rx * c + ux * sn) * w, wy = uy * sn * w, wz = (rz * c + uz * sn) * w;
        const x = p[0], y = p[2] * ALT_S, z = p[1], o = i * 6;
        this.pos[o] = x - wx; this.pos[o + 1] = y - wy; this.pos[o + 2] = z - wz;
        this.pos[o + 3] = x + wx; this.pos[o + 4] = y + wy; this.pos[o + 5] = z + wz;
        this.at[i * 2] = this.at[i * 2 + 1] = p[4];
      }
      this.posAttr.needsUpdate = true; this.atAttr.needsUpdate = true;
      this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
      if (now != null) this.mat.uniforms.uTime.value = now;
    }
    dispose() {
      if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
      this.mesh.geometry.dispose(); this.mat.dispose();
    }
  }

  // ------------------------------------------------------------ 小さな画像（点・爆発・撃墜マーク・輪）
  function tex(size, draw) {
    const c = document.createElement("canvas"); c.width = c.height = size;
    draw(c.getContext("2d"), size);
    return new T.CanvasTexture(c);
  }
  let _tex = null;
  function textures() {
    if (_tex) return _tex;
    _tex = {
      dot: tex(64, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, "#fff"); r.addColorStop(0.35, "rgba(255,255,255,.9)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, s, s); }),
      flash: tex(128, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, "rgba(255,255,230,1)"); r.addColorStop(0.3, "rgba(255,170,60,.85)"); r.addColorStop(1, "rgba(255,60,20,0)"); g.fillStyle = r; g.fillRect(0, 0, s, s); }),
      kill: tex(64, g => { g.strokeStyle = "#ff5a5a"; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke(); g.beginPath(); g.moveTo(20, 20); g.lineTo(44, 44); g.moveTo(44, 20); g.lineTo(20, 44); g.stroke(); }),
      ring: tex(64, g => { g.strokeStyle = "#ffffff"; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke(); }),
    };
    return _tex;
  }
  function sprite(map, color, size, { additive = false, depthTest = false, attenuate = false } = {}) {
    const s = new T.Sprite(new T.SpriteMaterial({ map, color, transparent: true, depthTest, depthWrite: false,
      sizeAttenuation: attenuate, blending: additive ? T.AdditiveBlending : T.NormalBlending }));
    s.scale.set(size, size, 1);
    return s;
  }

  // 機体から地面までの点線（高度）＋ 500m ごとの目盛り
  function makeDropLine(color) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(new Float32Array(6), 3));
    const line = new T.Line(g, new T.LineDashedMaterial({ color, dashSize: 4, gapSize: 5, transparent: true, opacity: 0.8 }));
    line.frustumCulled = false;
    const tg = new T.BufferGeometry();
    tg.setAttribute("position", new T.BufferAttribute(new Float32Array(13 * 6), 3));
    const ticks = new T.LineSegments(tg, new T.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }));
    ticks.frustumCulled = false;
    const group = new T.Group(); group.add(line, ticks);
    group.update = (x, y, alt, groundAlt, col) => {
      const a = line.geometry.attributes.position;
      a.setXYZ(0, x, alt * ALT_S, y); a.setXYZ(1, x, groundAlt * ALT_S + 0.5, y); a.needsUpdate = true;
      line.computeLineDistances();
      const t = ticks.geometry.attributes.position; let n = 0;
      for (let m = 500; m < alt && n < 13; m += 500) {
        if (m <= groundAlt) continue;
        const w = m % 1000 === 0 ? 7 : 3.5;
        t.setXYZ(n * 2, x - w, m * ALT_S, y); t.setXYZ(n * 2 + 1, x + w, m * ALT_S, y); n++;
      }
      ticks.geometry.setDrawRange(0, n * 2); t.needsUpdate = true;
      if (col != null) { line.material.color.set(col); ticks.material.color.set(col); }
    };
    return group;
  }

  // ------------------------------------------------------------ 地上の物（森・町・滑走路）
  //   インスタンス描画（同じ形をまとめて 1 回で描く）なので、数千個置いても重くならない。配置は場所で決まる（毎回同じ）
  //   森：内陸のなだらかな所に、ノイズで固まって生える。町：海岸に近い平らな低地。滑走路：出撃地点が陸なら
  // keep：木と建物を置かない円 [{ x, y, r }]（滑走路・地上の目標）
  function makeScenery(world, seed, base, keep = []) {
    const R = rng(seed * 977 + 3), group = new T.Group();
    const kept = (x, y) => keep.some(k => (x - k.x) * (x - k.x) + (y - k.y) * (y - k.y) < k.r * k.r);
    const slopeAt = (x, y) => { const d = 25, h = world.heightAt(x, y); return Math.max(Math.abs(world.heightAt(x + d, y) - h), Math.abs(world.heightAt(x, y + d) - h)) / d; };
    const clump = (x, y) => Math.sin(x * 0.006 + seed) * Math.cos(y * 0.007 - seed) + Math.sin(x * 0.017 + y * 0.013) * 0.5;
    const m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), pos = new T.Vector3(), up = new T.Vector3(0, 1, 0), col = new T.Color();
    // 森（円すいの木）
    const NT = LOW ? 1800 : 6500, trees = new T.InstancedMesh(new T.ConeGeometry(4, 13, 6).translate(0, 6.5, 0), new T.MeshLambertMaterial(), NT);
    let nt = 0;
    for (let tries = 0; tries < NT * 8 && nt < NT; tries++) {
      const x = R() * W, y = R() * H, h = world.heightAt(x, y);
      if (h < 30 || h > 700 || clump(x, y) < 0.25 || slopeAt(x, y) > 0.9 || kept(x, y)) continue;
      const k = 0.7 + R() * 0.7;
      m4.compose(pos.set(x, h * ALT_S - 0.5, y), q.setFromAxisAngle(up, R() * 6.28), sc.set(k, k * (0.8 + R() * 0.5), k));
      trees.setMatrixAt(nt, m4);
      trees.setColorAt(nt, col.setRGB(0.1 + R() * 0.05, 0.2 + R() * 0.08, 0.1 + R() * 0.04));
      nt++;
    }
    trees.count = nt;
    // 町（箱の建物）：海岸から 60〜1400m の、標高 320m までのなだらかな所に、まとまって建つ
    // 建物：壁に窓の格子を描き、夜と夕暮れは窓ごとにばらばらに灯りがともる（ATM.townLight）
    const bMat = new T.MeshLambertMaterial();
    bMat.onBeforeCompile = sh => {
      sh.uniforms.uTown = ATM.townLight; sh.uniforms.uDim = ATM.townDim;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP;varying float vSide;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvec4 wp4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp4 = instanceMatrix * wp4;\n#endif\nvWP = (modelMatrix * wp4).xyz; vSide = 1.0 - abs(normal.y);");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uTown;uniform float uDim;varying vec3 vWP;varying float vSide;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= uDim;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" +
          "if (uTown > 0.0 && vSide > 0.5) { vec2 cell = vec2(floor((vWP.x + vWP.z) / 2.6), floor(vWP.y / 2.2));" +
          " vec2 f = vec2(fract((vWP.x + vWP.z) / 2.6), fract(vWP.y / 2.2));" +
          " float win = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.8);" +
          " float on = step(0.55, fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453));" +
          " totalEmissiveRadiance += vec3(1.0, 0.76, 0.42) * win * on * uTown * 1.6; }");
    };
    const NB = LOW ? 500 : 1800, blds = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), bMat, NB);
    let nb = 0;
    const towns = [];
    for (let tries = 0; tries < 400 && towns.length < (LOW ? 5 : 9); tries++) {
      const x = R() * W, y = R() * H, h = world.heightAt(x, y), c = world.coastDist(x, y);
      if (h <= 5 || h > 320 || c < 60 || c > 1400 || slopeAt(x, y) > 0.45) continue; // 世界地図の地形は全体に高いので、少し高い所まで許す
      if (towns.some(t => Math.hypot(t[0] - x, t[1] - y) < 500)) continue;
      towns.push([x, y, 90 + R() * 160]);
    }
    for (const [tx, ty, tr] of towns) {
      const ang = R() * 3.14, per = Math.floor(NB / Math.max(1, towns.length));
      for (let i = 0; i < per && nb < NB; i++) {
        // 碁盤の目に並べて、少しずらす（道ができる）
        const gx = Math.round((R() - 0.5) * tr * 2 / 22) * 22, gy = Math.round((R() - 0.5) * tr * 2 / 22) * 22;
        if (Math.hypot(gx, gy) > tr) continue;
        const x = tx + gx * Math.cos(ang) - gy * Math.sin(ang), y = ty + gx * Math.sin(ang) + gy * Math.cos(ang), h = world.heightAt(x, y);
        if (h <= 3 || slopeAt(x, y) > 0.6 || kept(x, y)) continue;
        const center = 1 - Math.hypot(gx, gy) / tr, tall = 2 + R() * 4 + center * center * (R() < 0.15 ? 25 : 6); // 真ん中ほど高い
        m4.compose(pos.set(x, h * ALT_S - 0.3, y), q.setFromAxisAngle(up, ang), sc.set(9 + R() * 8, tall, 9 + R() * 8));
        blds.setMatrixAt(nb, m4);
        const g = 0.45 + R() * 0.3; blds.setColorAt(nb, col.setRGB(g, g * (0.95 + R() * 0.08), g * (0.9 + R() * 0.1)));
        nb++;
      }
    }
    blds.count = nb;
    group.add(trees, blds);
    // 滑走路（出撃地点が陸のとき）
    if (base && world.heightAt(base.x, base.y) > 3) {
      const h = world.heightAt(base.x, base.y) * ALT_S + 0.4, rw = new T.Group();
      const strip = new T.Mesh(new T.PlaneGeometry(260, 26).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: 0x2a2c30 }));
      rw.add(strip);
      const dash = new T.MeshBasicMaterial({ color: 0xd8dde0 });
      for (let i = -5; i <= 5; i++) { const d = new T.Mesh(new T.PlaneGeometry(10, 1.2).rotateX(-Math.PI / 2), dash); d.position.set(i * 22, 0.1, 0); rw.add(d); }
      const lights = new T.MeshBasicMaterial({ color: 0xffd27a });
      for (let i = -6; i <= 6; i++) for (const sd of [-1, 1]) { const l = new T.Mesh(new T.BoxGeometry(1.5, 0.6, 1.5), lights); l.position.set(i * 21, 0.3, sd * 14); rw.add(l); }
      // 駐機場・格納庫（かまぼこ形）・管制塔（上の窓が光る）
      const apron = new T.Mesh(new T.PlaneGeometry(130, 46).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: 0x34373c }));
      apron.position.set(-20, -0.05, 46); rw.add(apron);
      const hm = new T.MeshLambertMaterial({ color: 0x7b8088 }), dm = new T.MeshLambertMaterial({ color: 0x23262b });
      for (const x of [-70, -42, -14]) {
        const hg = new T.Mesh(new T.CylinderGeometry(11, 11, 24, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), hm);
        hg.position.set(x, 0, 62); rw.add(hg);
        const door = new T.Mesh(new T.CircleGeometry(9, 12, 0, Math.PI), dm); door.position.set(x, 0, 49.9); door.rotation.y = Math.PI; rw.add(door);
      }
      const tower = new T.Mesh(new T.CylinderGeometry(2.2, 3, 26, 10), hm); tower.position.set(30, 13, 58); rw.add(tower);
      const cab = new T.Mesh(new T.CylinderGeometry(5, 4, 4, 10), new T.MeshBasicMaterial({ color: 0x9fd8ff })); cab.position.set(30, 28, 58); rw.add(cab); // 窓（光る）
      const roof = new T.Mesh(new T.CylinderGeometry(5.6, 5.6, 1, 10), dm); roof.position.set(30, 30.5, 58); rw.add(roof);
      const beacon = new T.Sprite(new T.SpriteMaterial({ map: textures().dot, color: 0xff4040, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      beacon.position.set(30, 32.5, 58); beacon.scale.set(4, 4, 1); rw.add(beacon);
      rw.position.set(base.x, h, base.y); rw.rotation.y = -base.ang;
      group.add(rw);
    }
    group.counts = { trees: nt, buildings: nb };
    group.trees = trees;
    group.towns = towns; // [x, y, 半径]（確認用に見る場所）
    return group;
  }

  // ------------------------------------------------------------ 光のにじみ（ブルーム）
  // 明るい部分（航跡・爆発・ミサイル・光る線）だけをにじませる。付属ファイルが読めなければ普通に描く
  // 色の仕上げ（最後にかける）：ギザギザ取り（FXAA の簡易版）→ トーンマッピング（ACES）→ 色味・彩度 → ビネット → レンズフレア
  const GradeShader = {
    uniforms: { tDiffuse: { value: null }, uRes: { value: new T.Vector2(1, 1) }, uExp: { value: 1 }, uSat: { value: 1.1 }, uTint: { value: new T.Vector3(1, 1, 1) },
      uVig: { value: 0.35 }, uSun: { value: new T.Vector2(0.5, 0.5) }, uFlare: { value: 0 }, uFlareCol: { value: new T.Vector3(1, 0.9, 0.75) }, uAA: { value: 1 } },
    vertexShader: "varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader: [
      "uniform sampler2D tDiffuse;uniform vec2 uRes;uniform float uExp;uniform float uSat;uniform vec3 uTint;uniform float uVig;",
      "uniform vec2 uSun;uniform float uFlare;uniform vec3 uFlareCol;uniform float uAA;varying vec2 vUv;",
      "float luma(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}",
      "vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);}",
      "void main(){vec2 px=1.0/uRes;vec3 c=texture2D(tDiffuse,vUv).rgb;",
      // FXAA の簡易版：明るさの差が大きい所だけ、輪郭に沿ってぼかす
      "if(uAA>0.5){float lN=luma(texture2D(tDiffuse,vUv+vec2(0.0,px.y)).rgb),lS=luma(texture2D(tDiffuse,vUv-vec2(0.0,px.y)).rgb);",
      "float lE=luma(texture2D(tDiffuse,vUv+vec2(px.x,0.0)).rgb),lW=luma(texture2D(tDiffuse,vUv-vec2(px.x,0.0)).rgb),lM=luma(c);",
      "float mx=max(max(lN,lS),max(max(lE,lW),lM)),mn=min(min(lN,lS),min(min(lE,lW),lM));",
      "if(mx-mn>max(0.04,mx*0.12)){vec2 d=normalize(vec2(-(lN-lS),lE-lW)+1e-5)*px;",
      "c=(texture2D(tDiffuse,vUv+d*0.5).rgb+texture2D(tDiffuse,vUv-d*0.5).rgb+texture2D(tDiffuse,vUv+d*1.5).rgb*0.5+texture2D(tDiffuse,vUv-d*1.5).rgb*0.5+c)/4.0;}}",
      // レンズフレア：太陽から画面の真ん中を通る線の上に、色の付いた輪を並べる
      "if(uFlare>0.0){vec2 a=vec2(uRes.x/uRes.y,1.0);vec2 p=(vUv-0.5)*a,s=(uSun-0.5)*a;",
      "float g=exp(-length(p-s)*7.0)*0.5+exp(-length(p-s)*40.0)*0.9;",
      "g+=smoothstep(0.06,0.0,abs(length(p+s*0.6)-0.05))*0.10+exp(-length(p+s*0.25)*30.0)*0.12+exp(-length(p-s*0.45)*45.0)*0.10;",
      "c+=uFlareCol*g*uFlare;}",
      "c=aces(c*uExp*0.8)*uTint;",                                                  // 中間の明るさはほぼそのまま、明るすぎる所だけ抑える
      "float l=luma(c);c=mix(vec3(l),c,uSat);",
      "c=(c-0.5)*1.06+0.5;",                                                       // コントラストを少し上げる
      "vec2 v=vUv-0.5;c*=1.0-uVig*smoothstep(0.25,0.85,dot(v,v)*2.2);",             // ビネット
      "gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);}",
    ].join("\n"),
  };
  function makeBloom(renderer, scene, camera, o = {}) {
    const plain = { enabled: false, flare: 0, render: () => renderer.render(scene, camera), setSize() {}, setThreshold() {}, dispose() {} };
    if (!T.EffectComposer || !T.RenderPass || !T.ShaderPass) return plain;
    const noGrade = new URLSearchParams(location.search).has("nograde"); // 確認用：色の仕上げなしで比べる
    const composer = new T.EffectComposer(renderer);
    composer.addPass(new T.RenderPass(scene, camera));
    const size = renderer.getSize(new T.Vector2());
    let bloom = null;
    if (!LOW && T.UnrealBloomPass) { // 画質「低」では光のにじみを切り、色の仕上げだけかける
      bloom = new T.UnrealBloomPass(size, o.strength != null ? o.strength : 0.85, o.radius != null ? o.radius : 0.55, o.threshold != null ? o.threshold : 0.5);
      composer.addPass(bloom);
    }
    const grade = new T.ShaderPass(GradeShader);
    if (!noGrade) composer.addPass(grade);
    const U = grade.uniforms, sunV = new T.Vector3(), fwd = new T.Vector3();
    const api = {
      enabled: true, composer, bloom, flare: 1, // flare：レンズフレアの強さ（雲の中などで外から下げる）
      setThreshold(v) { if (bloom) bloom.threshold = v; },
      render() {
        const gr = TIMES[ATM.key].grade || {};
        U.uExp.value = gr.exp || 1; U.uSat.value = gr.sat || 1.1; U.uTint.value.set(...(gr.tint || [1, 1, 1]));
        U.uFlareCol.value.copy(ATM.disc).multiplyScalar(0.6);
        // 太陽が画面の中にあるときだけフレアを出す
        sunV.copy(camera.position).addScaledVector(ATM.sun, 5000).project(camera);
        camera.getWorldDirection(fwd);
        const facing = fwd.dot(ATM.sun), edge = Math.max(Math.abs(sunV.x), Math.abs(sunV.y));
        const vis = facing > 0 && ATM.sun.y > -0.02 ? Math.max(0, Math.min(1, (1.25 - edge) * 2)) * Math.min(1, facing * 3) : 0;
        U.uSun.value.set(sunV.x * 0.5 + 0.5, sunV.y * 0.5 + 0.5);
        U.uFlare.value = vis * api.flare * (LOW ? 0.6 : 1);
        composer.render();
      },
      setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); const pr = renderer.getPixelRatio(); U.uRes.value.set(w * pr, h * pr); },
      dispose() { bloom && bloom.dispose && bloom.dispose(); composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); },
    };
    api.setSize(size.x, size.y);
    return api;
  }

  // ------------------------------------------------------------ リザルト画面：3D 航跡リプレイ
  // makeMap（2D）と同じ使い方：reveal(i), revealAll(), finish(instant), resize(), stop()
  function createReplay(canvas, d, destroyed) {
    const world = makeWorld(d.missionNo, d.place);
    setTime(d.time);
    const renderer = new T.WebGLRenderer({ canvas, antialias: !LOW });
    renderer.setPixelRatio(LOW ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(ATM.fog);
    const scene = new T.Scene();
    scene.fog = new T.Fog(ATM.fog.clone(), 3200, 9000);
    const sky = makeSky();
    scene.add(sky);
    const cam = new T.PerspectiveCamera(38, 2, 10, 20000);
    const post = makeBloom(renderer, scene, cam, { strength: 0.9, radius: 0.5, threshold: ATM.bloom });
    const land = makeTerrain(world, LOW ? 72 : 108, LOW ? 34 : 50, { near: 3200, far: 9000 });
    scene.add(land);
    // ゲームと同じ配置の雲と積乱雲（航跡が見えるよう、雲は薄くする）
    const clouds = makeClouds(d.missionNo, LOW ? 8 : 18);
    clouds.traverse(o => { if (o.material) o.material.opacity *= 0.45; });
    const storms = makeStorms(d.storms || [], d.missionNo);
    scene.add(clouds, storms);
    let boltT = 1;
    const tx = textures();

    const pathDt = d.pathDt || 1;
    const altOf = (p, fallback) => (p[3] != null ? p[3] : fallback);
    const samples = d.path.map((p, i) => [p[0] * W, p[1] * H, altOf(p, 1500), p[2] || 0, i * pathDt]);
    const tEnd = (samples.length - 1) * pathDt;
    const own = new Ribbon(0x4fb3ff, 15, samples.length, { op: 0.95 });
    own.set(samples, 0); scene.add(own.mesh);
    const foes = (d.tracks || []).map(tr => {
      const s = tr.pts.map((p, i) => [p[0] * W, p[1] * H, altOf(p, 2000), p[2] || 0, (tr.t0 || 0) + i * tr.dt]);
      const ally = tr.side === "ally"; // 僚機は緑、敵は赤
      const r = new Ribbon(ally ? 0x59e0a0 : 0xff5a5a, ally ? 12 : 10, Math.max(2, s.length), { op: ally ? 0.8 : 0.7 });
      r.set(s, 0); scene.add(r.mesh);
      return r;
    });
    const removeLights = addLights(scene);
    const head = makeAircraft("fighter", 0x4fb3ff, 0xc7d2df);
    head.scale.setScalar(3.6);
    scene.add(head);
    const drop = makeDropLine(0xe9fffb);
    scene.add(drop);
    // 目標の印
    const marks = d.targets.map(t => {
      const alt = t.z != null ? t.z : t.type === "air" ? 2000 : world.heightAt(t.x * W, t.y * H);
      const pos = new T.Vector3(t.x * W, alt * ALT_S + (t.type === "air" ? 0 : 4), t.y * H);
      const ring = sprite(tx.ring, t.primary ? 0xffb547 : 0xff5a5a, 0.028); ring.position.copy(pos);
      const x = sprite(tx.kill, 0xffffff, 0.04); x.position.copy(pos); x.visible = false;
      const f = sprite(tx.flash, 0xffffff, 1, { additive: true, depthTest: true, attenuate: true }); f.position.copy(pos); f.visible = false;
      scene.add(ring, x, f);
      return { t, ring, x, f };
    });

    const st = { cur: 0, goal: 0, running: true, last: 0, theta: -0.55, phi: 0.92, r: 2700, auto: true };
    const center = new T.Vector3(W / 2, 80, H / 2);
    const indexOf = i => Math.min(samples.length - 1, destroyed[i].t / pathDt);
    const at = (f, out) => {
      const i = Math.min(Math.floor(f), samples.length - 1), j = Math.min(i + 1, samples.length - 1), k = f - i;
      for (let n = 0; n < 4; n++) out[n] = samples[i][n] + (samples[j][n] - samples[i][n]) * k;
      return out;
    };
    const hp = [0, 0, 0, 0], hq = [0, 0, 0, 0];

    // 視点：ゆっくり回る。ドラッグで回転、ホイールで拡大
    let drag = null, moved = 0;
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY }; moved = 0; st.auto = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy);
      st.theta -= dx * 0.006; st.phi = Math.max(0.15, Math.min(1.45, st.phi - dy * 0.006));
    });
    canvas.addEventListener("pointerup", () => { drag = null; });
    canvas.addEventListener("click", e => { if (moved > 4) e.stopPropagation(); }); // ドラッグを「演出スキップ」と間違えない
    canvas.addEventListener("wheel", e => { e.preventDefault(); e.stopPropagation(); st.r = Math.max(700, Math.min(7000, st.r * Math.exp(e.deltaY * 0.0012))); }, { passive: false });

    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
      if (post) post.setSize(w, h);
    }
    resize();

    function frame(now) {
      if (!st.running) return;
      const dt = st.last ? Math.max(0, Math.min(0.05, (now - st.last) / 1000)) : 0; st.last = now;
      st.cur += (st.goal - st.cur) * Math.min(1, dt * 4);
      if (Math.abs(st.goal - st.cur) < 0.01) st.cur = st.goal;
      const tnow = st.cur * pathDt;
      own.mat.uniforms.uTime.value = tnow;
      for (const r of foes) r.mat.uniforms.uTime.value = tnow;
      // 自機
      at(st.cur, hp); at(Math.min(samples.length - 1, st.cur + 0.3), hq);
      const ang = Math.atan2(hq[1] - hp[1], hq[0] - hp[0]) || 0;
      const pitch = Math.atan2((hq[2] - hp[2]) * ALT_S, Math.hypot(hq[0] - hp[0], hq[1] - hp[1]) || 1);
      head.position.set(hp[0], hp[2] * ALT_S, hp[1]);
      orient(head, ang, pitch, hp[3]);
      drop.update(hp[0], hp[1], hp[2], world.heightAt(hp[0], hp[1]));
      // 目標
      const done = st.cur >= samples.length - 1;
      for (const m of marks) {
        const killed = m.t.destroyed !== false && tnow >= m.t.t;
        m.x.visible = killed; m.ring.visible = !killed;
        if (!killed && m.t.destroyed === false && done) m.ring.material.opacity = 0.5 + 0.5 * Math.sin(now / 160);
        const age = tnow - m.t.t;
        m.f.visible = killed && age < 1.6;
        if (m.f.visible) { const s = 40 + age * 260; m.f.scale.set(s, s, 1); m.f.material.opacity = 1 - age / 1.6; }
      }
      // カメラ
      if (st.auto) st.theta += dt * 0.05;
      cam.position.set(center.x + st.r * Math.sin(st.phi) * Math.sin(st.theta), center.y + st.r * Math.cos(st.phi),
        center.z + st.r * Math.sin(st.phi) * Math.cos(st.theta));
      cam.lookAt(center);
      sky.follow(cam);
      land.water.tick(now / 1000);
      if (storms.list.length && (boltT -= dt) <= 0) { boltT = 0.8 + Math.random() * 2.5; storms.flash(Math.floor(Math.random() * storms.list.length)); } // 雷
      storms.tick(dt);
      post.render();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    return {
      reveal(i) { st.goal = Math.max(st.goal, indexOf(i)); },
      revealAll() { if (destroyed.length) st.goal = Math.max(st.goal, indexOf(destroyed.length - 1)); },
      finish(instant) { st.goal = samples.length - 1; if (instant) st.cur = st.goal; },
      resize,
      stop() {
        st.running = false;
        post.dispose();
        scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        removeLights();
        renderer.dispose();
        renderer.forceContextLoss && renderer.forceContextLoss();
      },
      tEnd,
    };
  }

  window.World3D = { makeGroundObject, makeMissile, missileFlame, QUALITY, W, H, ALT_S, BG, SUN, SKY, TIMES, ATM, setTime, rng, makeSky, makeClouds, makeStorms, makeBloom, makeAircraft, makeEnv, addLights, makeParticles, makeFlashLights, makeWorld, makeTerrain, makeScenery, makeDart, orient, Ribbon, textures, sprite, makeDropLine, createReplay };
})();
