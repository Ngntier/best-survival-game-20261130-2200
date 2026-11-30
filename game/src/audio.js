// Emberfall — tiny synthesised sounds. No audio files: every effect is an
// oscillator envelope through the Web Audio API, created on the first gesture
// (browsers keep the context suspended until then) and guarded so a headless
// run or a muted tab never throws.

export function createAudio() {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (ctx !== null) return ctx;
    try {
      const AudioContext = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioContext) return null;
      ctx = new AudioContext();
    } catch {
      ctx = null;
    }
    return ctx;
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const ac = ensure();
    if (ac === null || ac.state === 'suspended') return;
    try {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ac.currentTime + dur);
      gain.gain.setValueAtTime(vol, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + dur + 0.02);
    } catch {
      // Sound is garnish: never let it break the game.
    }
  }

  return {
    unlock() {
      const ac = ensure();
      if (ac !== null && ac.state === 'suspended') ac.resume().catch(() => {});
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    chop() { tone(180, 0.08, 'square', 0.12, 90); },
    gather() { tone(660, 0.09, 'sine', 0.14); tone(880, 0.12, 'sine', 0.1); },
    craft() { tone(523, 0.1, 'triangle', 0.14); setTimeout(() => tone(784, 0.14, 'triangle', 0.12), 90); },
    eat() { tone(420, 0.07, 'sine', 0.14, 640); },
    hurt() { tone(220, 0.25, 'sawtooth', 0.16, 70); },
    wolfDown() { tone(330, 0.15, 'square', 0.12, 110); },
    howl() { tone(520, 0.7, 'sine', 0.05, 760); },
    denied() { tone(140, 0.12, 'square', 0.08); },
    rest() { tone(392, 0.3, 'sine', 0.1); setTimeout(() => tone(523, 0.4, 'sine', 0.09), 220); },
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.12), i * 130)); },
    click() { tone(700, 0.05, 'sine', 0.08); },
  };
}
