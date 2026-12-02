/* 英語の表示（設定の「言語」で English を選んだとき）
 *   L(文)：日本語の文を英語にする（訳がなければそのまま）。辞書は EN_DATA（lang/en-data.js：ミッション・無線など）と EN_UI（下：画面の文字）
 *          完全に同じ文がなければ、PATTERNS（数や名前が入る文）を試す
 *   画面の文字（DOM）は、MutationObserver で足された要素の文字を自動で置き換える。canvas に描く文字（HUD・字幕・地図）は L() を通す
 *   言語は localStorage の設定（sky-debrief:settings の lang）か、URL の ?lang=en で決まる
 *   確認用：?lang=en&lmiss で、訳のない日本語を console に "LMISS" で出す
 */
(function () {
  "use strict";
  let lang = "ja";
  try { lang = (JSON.parse(localStorage.getItem("sky-debrief:settings") || "{}").lang) || "ja"; } catch (e) { /* 読めなければ日本語 */ }
  const q = new URLSearchParams(location.search);
  if (q.get("lang")) lang = q.get("lang") === "en" ? "en" : "ja";
  window.LANG = lang;
  document.documentElement.lang = lang;

  const JP = /[ぁ-んァ-ヶ一-龠]/;
  const miss = new Set(), LOG = q.has("lmiss");

  // ---- 画面の文字（日本語 → 英語）
  const EN_UI = window.EN_UI = {
    // ミッション選択
    "ミッション選択": "Mission Select", "キャンペーン": "Campaign", "自由に選ぶ": "Free Select", "未クリア": "Not cleared", "クリア済み": "Cleared",
    "タップでブリーフィングへ": "Tap for briefing", "↑ ↓ で選ぶ　／　ENTER ／ クリックでブリーフィングへ": "↑ ↓ to choose  /  ENTER or click for briefing",
    "練習飛行": "Flight Training", "格納庫": "Hangar", "記録": "Records", "操作説明": "Controls", "設定": "Settings",
    "タップで切り替え": "tap to switch", "G で切り替え": "G to switch",
    "昼": "Day", "夕暮れ": "Dusk", "夜明け": "Dawn", "夜": "Night",
    // ブリーフィング
    "作戦目標": "Objectives", "通信": "Comms", "作戦司令部（声：重音テト）": "Operations Command (voice: Kasane Teto, Japanese)",
    "ENTER : 次へ　　S : とばす　　M : 音声": "ENTER : next    S : skip    M : voice", "Esc : ミッション選択": "Esc : mission select",
    "戻る": "Back", "音声": "Voice", "もう一度": "Again", "とばす": "Skip", "次へ": "Next", "出撃準備へ ▶": "To loadout ▶", "出撃準備へ": "Loadout",
    "▶ ENTER ／ クリックで出撃準備へ　　R : もう一度聞く　　Esc : ミッション選択": "▶ ENTER or click for loadout    R : listen again    Esc : mission select",
    // 出撃準備
    "出撃準備": "Loadout", "機体": "Aircraft", "格納庫へ": "To hangar", "クレジットで機体と強化を買う": "Buy aircraft and upgrades with credits",
    "僚機": "Wingman", "なし": "None", "単機で出撃する": "Fly solo", "1 機": "1", "2 機": "2",
    "KESTREL 2 を連れて行く": "Take Kestrel 2", "KESTREL 2・3 を連れて行く": "Take Kestrel 2 and 3",
    "制空": "Air superiority", "対地": "Ground attack", "援護": "Cover", "散開": "Spread", "目標攻撃": "Attack my target",
    "空の敵を優先して攻撃する": "Prioritize air targets", "地上・海上の目標を優先して攻撃する": "Prioritize ground and naval targets",
    "自機を狙っている敵を優先して追い払う": "Drive off enemies targeting you",
    "難易度": "Difficulty", "特殊兵装": "Special weapon",
    "なし（ミサイル増量）": "None (extra missiles)", "特殊兵装を持たず、通常ミサイルを 50 発にする": "No special weapon; carry 50 standard missiles",
    "4AAM　4連装空対空ミサイル": "4AAM  quad air-to-air missiles", "空の敵を最大 4 機まで同時にロックして一度に撃つ": "Lock up to 4 air targets and fire at once",
    "LAAM　長距離空対空ミサイル": "LAAM  long-range air-to-air missiles", "遠くの空の敵までロックできる。速く、威力も大きい": "Locks distant air targets. Fast and powerful",
    "BOMB　無誘導爆弾": "BOMB  unguided bombs", "真下に落とし、地上・海上の目標をまとめて壊す。落下地点が表示される": "Drop straight down to wreck ground and naval targets. The impact point is shown",
    "機銃と通常ミサイル 30 発はいつも積んでいます。飛行中は E で通常ミサイルと特殊兵装を切り替えます。": "You always carry the gun and 30 standard missiles. In flight, press E to switch between missiles and the special weapon.",
    "▶ ENTER ／ 出撃ボタンで出撃": "▶ ENTER or the Sortie button to launch", "ブリーフィングに戻る": "Back to briefing", "出撃": "Sortie",
    // 操作説明
    "左半分をドラッグ": "Drag on the left half", "左右で旋回、上下で上昇・下降（指を置いた所が中心）": "Left/right to turn, up/down to climb/dive (centered where you touch)",
    "GUN（押している間）": "GUN (hold)", "機銃": "Gun", "ミサイル（ロックした敵を追う）": "Missile (homes on the locked target)", "通常ミサイル ⇔ 特殊兵装": "Missiles ⇔ special weapon",
    "ロール（ミサイルをかわす）": "Roll (dodge missiles)", "加速 / 減速": "Accel / Brake", "速さを変える": "Change speed", "一時停止 / 視点の切り替え": "Pause / change view",
    "僚機への指示（散開 → 目標攻撃 → 援護）": "Wingman orders (spread → attack my target → cover)", "旋回": "Turn", "上昇・下降": "Climb / dive", "加速・減速": "Accel / brake",
    "視点の切り替え": "Change view", "一時停止": "Pause", "ゲームパッド": "Gamepad", "左スティック": "Left stick", "旋回・上昇下降": "Turn / climb / dive",
    "ミサイル": "Missile", "ロール": "Roll", "武器の切り替え": "Switch weapon", "僚機への指示": "Wingman orders", "一時停止 / 視点": "Pause / view",
    "こつ": "Tips", "空の敵は「= 同高度」のときに機銃が当たる。高さの差は ▲▼ で出る": "Your gun hits air targets when they show \"= SAME ALT\". Altitude difference is shown with ▲▼",
    "MISSILE ALERT が出たら、旋回かロールでかわす。間に合わないときはチャフ（機体ごとに数が違う）。敵もチャフを使うので、続けて撃つとよい": "When MISSILE ALERT appears, turn hard or roll to dodge. If that is not enough, drop chaff (the count depends on your aircraft). Enemies use chaff too, so keep firing",
    "チャフ（迫るミサイルをそらす。数に限りあり）": "Chaff (decoys incoming missiles; limited)", "チャフ": "Chaff", "出撃する": "Launch", "閉じる": "Close",
    // 一時停止
    "再開": "Resume", "やり直す": "Restart", "ミッション選択へ": "Mission select",
    // 設定
    "言語 / LANGUAGE": "Language / 言語", "日本語": "日本語", "表示の言語（変えると読み込み直す。声は日本語のまま）": "Display language (reloads; voices stay Japanese)",
    "音": "Sound", "効果音": "Sound effects", "声（ブリーフィング・AWACS）": "Voices (briefing, AWACS)",
    "操作（タッチのスティック）": "Controls (touch stick)", "上に倒すと上昇": "Push up to climb", "下に倒すと上昇": "Pull down to climb", "上下の向き": "Vertical direction", "感度": "Sensitivity",
    "見やすさ": "Accessibility", "ふつう": "Normal", "弱める": "Reduce", "光の点滅・画面の揺れ": "Flashes and screen shake", "色覚に配慮": "Colorblind-friendly", "味方と敵の色": "Ally / enemy colors",
    "小": "Small", "中": "Medium", "大": "Large", "HUD・字幕の文字": "HUD and subtitle text",
    "振動": "Vibration", "被弾・撃墜で振動": "Vibrate on hits and kills", "カメラ": "Camera", "撃墜カメラ": "Kill camera", "出撃時の演出": "Launch cinematic",
    "画質": "Graphics", "高": "High", "低": "Low", "画質（変えると読み込み直す）": "Quality (reloads the page)",
    "キーの割り当て": "Key bindings", "ボタンを押してから、使いたいキーを押してください（Esc でやめる）。ほかの操作と同じキーにすると、入れ替わります。": "Click a button, then press the key you want (Esc to cancel). Choosing a key used by another action swaps them.",
    "左に旋回": "Turn left", "右に旋回": "Turn right", "上昇": "Climb", "下降": "Dive", "加速": "Accelerate", "減速": "Brake",
    "キーを初期設定に戻す": "Reset keys to default", "キーを押す…": "Press a key…", "データ": "Data", "記録・進み具合": "Records and progress", "すべて消す": "Erase all",
    "記録を消す": "Erase records", "各ミッションのベスト記録・キャンペーンの進み具合・保存したリザルト画面・練習飛行の記録を": "This erases every mission's best record, campaign progress, saved debriefs and flight-training status — ",
    "すべて消します": "all of it", "。元に戻せません。設定とキーの割り当ては残ります。": ". It can't be undone. Settings and key bindings are kept.",
    "やめる": "Cancel", "消す": "Erase", "言語の変更": "Change language", "画質の変更": "Change quality", "中断して変更する": "Abort and change",
    "言語を変えるとページを読み込み直すため、": "Changing the language reloads the page, so ", "画質を変えるとページを読み込み直すため、": "Changing quality reloads the page, so ",
    "出撃中のミッションは中断": "the current mission will be aborted", "されます。": ".",
    // キャンペーン
    "作戦の記録": "Operation Log", "キャンペーン完了": "Campaign Complete", "すべての作戦を完了した。お疲れさま、KESTREL 1。": "All operations complete. Well done, Kestrel 1.",
    // 格納庫
    "所持クレジット": "Credits", "ミッションを終えるともらえる報酬が貯まります": "Rewards from finished missions add up here",
    "速さ": "Speed", "装甲": "Armor", "使用中": "In use", "使う": "Use", "強化": "Upgrades", "最大": "Max",
    // 記録
    "失敗": "Failed", "まだ記録がありません。ミッションを終えると、ここにリザルト画面が残ります。": "No records yet. Finish a mission and its debrief will be saved here.",
    // HUD・無線
    "= 同高度": "= SAME ALT", "護衛対象": "Escort target", "E : 武器の切り替え": "E : switch weapon",
    "雷でレーダーが停止。ロックオンと地図が使えない": "Lightning knocked out radar. No lock-on or map", "作戦空域に戻れ。戻らなければ任務失敗": "Return to the operation area or the mission fails",
    "着氷している！ 雲から出ろ！": "You're icing up! Get out of the cloud!",
    "了解、散開する。好きにやらせてもらうぞ。": "Copy, spreading out. I'll do my own thing.", "了解、そっちの目標を狙う！": "Copy, going for your target!",
    "了解、そっちにつく。背中は任せろ。": "Copy, sticking with you. I've got your back.", "了解。目標をロックしてくれ、そいつを狙う。": "Copy. Lock a target and I'll go after it.",
    "横向きにしてください": "Rotate your device", "Language / 言語": "Language / 言語",
    "▶ ENTER : CONTINUE　　R : REPLAY　　F : 成功/失敗 切替": "▶ ENTER : CONTINUE    R : REPLAY    F : success / failure",
    // リザルト画面（英語の見出しがあるものは日本語を消す）
    "戦闘記録": "", "作戦空域": "", "撃破記録": "", "得点": "", "評価": "", "報酬": "",
    "経過時間": "", "航空目標": "", "地上目標": "", "艦艇": "", "命中率": "", "被弾": "", "撃破": "", "時間": "", "命中": "", "無傷": "", "護衛": "", "隠密": "",
    "輸送機の到着を確認": "", "基地を守り切った": "", "パイロットを救出した": "", "救難ヘリが撃墜された": "", "全主目標の撃破を確認": "", "自機が撃墜された": "", "地面・海面に墜落した": "", "作戦空域から離脱した": "", "制限時間を過ぎた": "",
    "爆撃機が基地にたどり着いた": "", "輸送機が撃墜された": "", "輸送船団に逃げられた": "", "敵の輸送機に逃げられた": "", "主目標の撃破に失敗": "",
    "残存": "Survived",
    "卓越した戦果だ。この空域はお前のものだ。": "Outstanding results. This sky belongs to you.", "見事な戦いぶりだ。司令部も満足している。": "Impressive flying. HQ is pleased.",
    "任務は果たした。上出来だ。": "Mission accomplished. Good work.", "生還した。次はもっとやれるはずだ。": "You made it back. You can do better next time.",
    "生きて帰っただけでも良しとしよう。": "Coming back alive will have to do.", "作戦は失敗した。態勢を立て直し、再出撃せよ。": "The operation failed. Regroup and sortie again.",
    "獲得した勲章はありません": "No medals earned",
    "エース章": "Ace Medal", "Sランクで任務完了": "Mission complete with rank S", "精密射撃章": "Marksman Medal", "命中率75%以上": "Accuracy 75% or higher",
    "制空章": "Air Superiority Medal", "航空目標8機以上": "8+ air kills", "無傷帰還章": "Unscathed Medal", "被弾なしで帰還": "Returned without damage",
    "隠密行動章": "Stealth Medal", "一度も探知されずに任務完了": "Mission complete without ever being detected",
    "3D の地図を作れませんでした": "Couldn't build the 3D map",
  };

  // ---- 数や名前が入る文：[正規表現, 置き換え（文字列か関数）]。関数の引数は一致した部分
  const PATTERNS = [
    [/^MISSION (\d+)　(.+?)((?:　.+)?)$/, (m, n, name, rest) => `MISSION ${n}　${L(name)}${rest}`],
    [/^(.+?)　(\d+\.\d°[NS].*)$/, (m, place, co) => `${L(place)}　${co}`],
    [/^制限時間 (.+)$/, "Time limit $1"],
    [/^TGT (.+)$/, (m, n) => `TGT ${L(n)}`],
    [/^ESCORT (.+)$/, (m, n) => `ESCORT ${L(n)}`],
    [/^▶ ENTER : (.+)$/, (m, a) => `▶ ENTER : ${L(a)}`],
    [/^時間帯 (.+?)　／　制限時間 (.+?)　／　作戦空域の外に (\d+) 秒いると失敗$/, (m, t, lim, n) => `${L(t)}  /  time limit ${lim}  /  ${n} s outside the area = failure`],
    [/^(撃墜|撃沈|撃破)  (.+?)(（僚機）)?$/, (m, v, name, w) => `${{ "撃墜": "Shot down", "撃沈": "Sunk", "撃破": "Destroyed" }[v]}  ${L(name)}${w ? " (wingman)" : ""}`],
    [/^僚機 (.+) が撃墜された$/, (m, n) => `Wingman ${L(n)} shot down`],
    [/^(.+) が撃墜された$/, (m, n) => `${L(n)} shot down`],
    [/^僚機へ：(.+)$/, (m, o) => `Wingman: ${L(o)}`],
    [/^動作が重いため画質を下げました（(\d)\/2）$/, "Running slow — lowered graphics quality ($1/2)"],
    [/^(.+?)  (\d+%)  (.+)$/, (m, n, hp, r) => `${L(n)}  ${hp}  ${L(r)}`],
    [/^ICING (\d+)%  速度・旋回低下$/, "ICING $1%  speed & turn reduced"],
    [/^RADAR CONTACT — 地面から (\d+)m 以下に下がれ$/, "RADAR CONTACT — get below $1 m above ground"],
    [/^STEALTH  （地面から (\d+)m 以下を飛べ）$/, "STEALTH  (stay below $1 m above ground)"],
    [/^(.+)（(\d+) 発）$/, (m, d, n) => `${L(d)} (${n} rounds)`],
    [/^役割：(.+)$/, (m, r) => `Role: ${L(r)}`],
    [/^買う (.+) Cr$/, "Buy $1 Cr"],
    [/^(.+)　段 (\d+) \/ (\d+)$/, (m, d, a, b) => `${L(d)}  Lv ${a}/${b}`],
    [/^画質：(.+)$/, (m, q) => `Graphics: ${L(q)}`],
    [/^輸送船団（(\d+) 隻）$/, "Convoy ($1 ships)"],
    [/^次の作戦：MISSION (\d+)「(.+)」が開いた$/, (m, n, name) => `Next operation unlocked: MISSION ${n} "${L(name)}"`],
    [/^ミッションごとに最近 (\d+) 回ぶんのリザルト画面を見返せます。$/, "Review the last $1 debriefs of each mission."],
    [/^(.+)  更新$/, "$1  updated"],
    [/^地上・海上の目標は、地面から (\d+)m 以下（GND GUN OK）で機銃が届く。ミサイルならどの高さからでも狙える$/, "Your gun reaches ground and naval targets within $1 m of the ground (GND GUN OK). Missiles work from any altitude"],
    [/^赤い PULL UP は地面が近い合図。作戦空域（点線）の外に (\d+) 秒いると失敗$/, "A red PULL UP means the ground is close. $1 s outside the operation area (dotted line) = failure"],
  ];

  const dict = () => Object.assign({}, window.EN_DATA || {}, EN_UI);
  let D = null;
  function L(s) {
    if (lang !== "en" || s == null || typeof s !== "string" || !JP.test(s)) return s;
    D = D || dict();
    const t = s.trim();
    if (D[t] != null) return s.replace(t, D[t]);
    for (const [re, rep] of PATTERNS) {
      const m = re.exec(t);
      if (m) return s.replace(t, typeof rep === "function" ? rep(...m) : t.replace(re, rep));
    }
    if (LOG && !miss.has(t)) { miss.add(t); console.log("LMISS " + JSON.stringify(t)); }
    return s;
  }
  window.L = L;
  window.L.patterns = PATTERNS;

  // ---- DOM の文字を置き換える
  const ATTRS = ["title", "aria-label", "placeholder"];
  function localize(root) {
    if (lang !== "en" || !root) return;
    if (root.nodeType === 3) { if (JP.test(root.nodeValue) && !/^(SCRIPT|STYLE)$/.test(root.parentNode && root.parentNode.tagName)) { const v = L(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; } return; }
    if (root.nodeType !== 1) return;
    if (root.tagName === "SCRIPT" || root.tagName === "STYLE") return;
    for (const a of ATTRS) if (root.hasAttribute && root.hasAttribute(a)) { const v = root.getAttribute(a); if (JP.test(v)) root.setAttribute(a, L(v)); }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { if (JP.test(n.nodeValue) && !/^(SCRIPT|STYLE)$/.test(n.parentNode && n.parentNode.tagName)) { const v = L(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } }
      else for (const a of ATTRS) if (n.hasAttribute(a)) { const v = n.getAttribute(a); if (JP.test(v)) n.setAttribute(a, L(v)); }
    }
  }
  window.localize = localize;
  // canvas に描く文字（HUD・字幕・地図・リザルトの地図）：描く直前に訳す（幅を測るときも同じ文で）
  if (lang === "en" && window.CanvasRenderingContext2D) {
    const P = CanvasRenderingContext2D.prototype;
    for (const fn of ["fillText", "strokeText", "measureText"]) {
      const orig = P[fn];
      P[fn] = function (t, ...rest) { return orig.call(this, typeof t === "string" && JP.test(t) ? L(t) : t, ...rest); };
    }
  }
  if (lang === "en") {
    const start = () => {
      localize(document.body);
      new MutationObserver(list => {
        for (const m of list) {
          if (m.type === "characterData") localize(m.target);
          else for (const node of m.addedNodes) localize(node);
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  }
})();
