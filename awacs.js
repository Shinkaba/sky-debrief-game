/* AWACS（早期警戒管制機）ルーメンの無線。若い男性。ふだんは敬語で、焦るとタメ口が出る。
 *   lines：状況ごとの台詞（ゲームの中で選んで言わせる）。ミッションの events の台詞は missions.js にある
 *   音声は audio/awacs/{台詞の番号}.m4a（tools/make_awacs.py で作る。番号は台詞の文字から決まる）
 *   READ：読み上げで読み方を直す言葉
 */
(function () {
  "use strict";
  const NAME = "AWACS ルーメン";
  const lines = {
    missile: ["ミサイル接近！ 回避してください！", "ミサイルです、左右どちらかへ！", "またミサイル！ 避けろ、避けろって！"],
    hurtBad: ["被弾が多すぎます！ ……おい、大丈夫か！ 無理するな！"],
    primary: ["主目標の撃破を確認しました。", "主目標、撃破を確認。いい腕です。"],
    ace: ["エースの撃墜を確認……すごい、本当に落とした！ あ、失礼しました。"],
    out: ["作戦空域を出ています！ 戻ってください！ ……戻れって！"],
    time30: ["残り 30 秒です！ 間に合わない、急いでくれ！"],
    success: ["全目標の撃破を確認……やった！ あ、いえ、任務完了です。帰投してください。"],
    escortOk: ["ペリカンの着陸を確認しました。……よかった、本当によかった。"],
    shotDown: ["KESTREL 1！ 応答してください！ ……おい、返事をしろ！"],
    crashed: ["KESTREL 1、高度が……！ 応答を……くそっ！"],
    allyLost: ["僚機の反応が消えました……そんな。"],
    shielded: ["本体には、まだ攻撃が効きません。まわりの守りを先に壊してください。"],
    rescueOk: ["パイロットの収容を確認しました。……よかった、本当によかった。"],
    defended: ["……時間です。基地は無事です！ 守り切りました、KESTREL 1。"],
    radarOff: ["KESTREL 1、そちらの反応が乱れています。雷ですね、しばらくは目で探してください。"],
  };
  // 読み上げ用の読み方（字幕はそのまま）
  const READ = [[/KESTREL/g, "ケストレル"], [/AWACS/g, "エーワックス"], [/HUD/g, "ハッド"], [/SAM/g, "サム"], [/ 1(?![0-9 分秒])/g, " ワン"],
    [/(\d+) m/g, "$1メートル"], [/……/g, "、"], [/ /g, ""]];
  const readOf = t => READ.reduce((s, [a, b]) => s.replace(a, b), t);
  // 台詞 → 音声ファイルの番号（文字から決まる短い番号）
  const idOf = t => { let h = 5381; for (const ch of t) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(16); };
  window.AWACS = { NAME, lines, readOf, idOf, file: () => null };
})();
