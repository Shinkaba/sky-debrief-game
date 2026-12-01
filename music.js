/* BGM（素材を使わず Web Audio で合成する短いループ曲）。
 *   Music.play("menu" | "briefing" | "combat" | "debrief")、Music.stop()、Music.setVolume(0〜1)
 *   Music.duck(true/false)：声（ブリーフィング・AWACS）の間は小さくする
 *   Music.suspend(true/false)：タブが隠れている間は止める
 *   曲は「コード進行＋ベース＋アルペジオ＋（戦闘だけ）ドラム」を 1 小節ずつ先読みして鳴らす。
 */
(function () {
  "use strict";
  // 音名 → 周波数（A4 = 440Hz）。"A2" "C#4" など
  const NOTE = n => { const m = /^([A-G])(#?)(\d)$/.exec(n); const i = "C D EF G A B".indexOf(m[1]) + (m[2] ? 1 : 0); return 440 * Math.pow(2, (i - 9) / 12 + (+m[3] - 4)); };
  // 曲：bpm、コード（1 小節に 1 つ。根音と和音の音）、鳴らす楽器
  const SONGS = {
    menu:     { bpm: 84, chords: [["A2", "A3 C4 E4"], ["F2", "F3 A3 C4"], ["C3", "G3 C4 E4"], ["G2", "G3 B3 D4"]], pad: 0.05, arp: 0.018, bass: 0.07 },
    briefing: { bpm: 72, chords: [["D2", "D3 F3 A3"], ["A#1", "A#2 D3 F3"], ["F2", "F3 A3 C4"], ["C2", "C3 E3 G3"]], pad: 0.045, arp: 0, bass: 0.06 },
    combat:   { bpm: 138, chords: [["E2", "E3 G3 B3"], ["E2", "E3 G3 B3"], ["C2", "C3 E3 G3"], ["D2", "D3 F#3 A3"]], pad: 0.03, arp: 0.022, bass: 0.09, drums: true },
    debrief:  { bpm: 90, chords: [["C3", "C4 E4 G4"], ["A2", "A3 C4 E4"], ["F2", "F3 A3 C4"], ["G2", "G3 B3 D4"]], pad: 0.05, arp: 0.02, bass: 0.06 },
  };
  let ctx = null, master = null, cur = null, timer = 0, bar = 0, nextAt = 0, volume = 0.6, ducked = false;
  const DUCK = 0.35; // 声の間の BGM の大きさ（元の何倍か）
  const level = () => volume * 0.5 * (ducked ? DUCK : 1);
  function ensure() {
    if (ctx) return ctx;
    const shared = window.Debrief && window.Debrief.sfx && window.Debrief.sfx.ctx; // 効果音と同じ AudioContext を使う
    ctx = shared || new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = level(); master.connect(ctx.destination);
    return ctx;
  }
  function tone(freq, t, dur, vol, type, attack = 0.02) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = freq; f.type = "lowpass"; f.frequency.value = type === "sawtooth" ? 1400 : 4000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(t, dur, vol, hp) {
    const n = Math.floor(ctx.sampleRate * dur), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = b; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
    s.connect(f).connect(g).connect(master); s.start(t);
  }
  function kick(t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.25);
  }
  // 1 小節ぶんを予約する
  function scheduleBar(song, t) {
    const beat = 60 / song.bpm, [root, chord] = song.chords[bar % song.chords.length], notes = chord.split(" ").map(NOTE);
    for (const f of notes) tone(f, t, beat * 4, song.pad, "triangle", 0.4);                    // 和音（長く）
    for (let i = 0; i < 4; i++) tone(NOTE(root), t + i * beat, beat * 0.9, song.bass, "sawtooth", 0.01); // ベース
    if (song.arp) for (let i = 0; i < 8; i++) tone(notes[i % notes.length] * 2, t + i * beat / 2, beat * 0.45, song.arp, "square", 0.005); // アルペジオ
    if (song.drums) for (let i = 0; i < 8; i++) {
      if (i % 2 === 0) kick(t + i * beat / 2);
      noise(t + i * beat / 2, 0.05, 0.04, 7000);                // ハイハット
      if (i === 2 || i === 6) noise(t + i * beat / 2, 0.15, 0.09, 1500); // スネア
    }
    bar++;
    return beat * 4;
  }
  function loop() {
    if (!cur || !ctx) return;
    while (nextAt < ctx.currentTime + 0.6) nextAt += scheduleBar(SONGS[cur], nextAt);
    timer = setTimeout(loop, 200);
  }
  const Music = {
    play(name) {
      if (cur === name || !SONGS[name]) return;
      try { ensure(); } catch (e) { return; }
      if (ctx.state === "suspended") ctx.resume();
      clearTimeout(timer); cur = name; bar = 0; nextAt = ctx.currentTime + 0.1;
      master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(level(), ctx.currentTime);
      loop();
    },
    stop() { cur = null; clearTimeout(timer); if (master) { master.gain.setTargetAtTime(0, ctx.currentTime, 0.3); } },
    setVolume(v) { volume = v; if (master && cur) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.05); },
    duck(on) {
      if (ducked === !!on) return;
      ducked = !!on;
      if (master && cur) master.gain.setTargetAtTime(level(), ctx.currentTime, on ? 0.08 : 0.4); // 下げるのは速く、戻すのはゆっくり
    },
    suspend(on) { if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(() => {}); },
    get current() { return cur; },
  };
  // ブラウザは、画面を操作するまで音を出させない。最初のクリック・キー・タッチで鳴らし始める
  const unlock = () => { if (ctx && ctx.state === "suspended") ctx.resume(); };
  for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, unlock, { passive: true });
  window.Music = Music;
})();
