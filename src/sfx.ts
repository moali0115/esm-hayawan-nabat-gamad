// مؤثرات صوتية بسيطة من غير أي ملفات: WebAudio.
let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
    try {
        if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    } catch {
        return null;
    }
}
function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.08, at = 0) {
    const c = ac();
    if (!c) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g);
    g.connect(c.destination);
    const t0 = c.currentTime + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
}

export function sfx(kind: 'start' | 'submit' | 'join' | 'tick' | 'end') {
    if (kind === 'start') { tone(523, 0.12); tone(659, 0.12, 'sine', 0.08, 0.12); tone(784, 0.18, 'sine', 0.08, 0.24); }
    if (kind === 'submit') { tone(880, 0.09, 'triangle', 0.07); tone(1174, 0.12, 'triangle', 0.06, 0.09); }
    if (kind === 'join') { tone(660, 0.07, 'square', 0.04); }
    if (kind === 'tick') { tone(440, 0.05, 'square', 0.035); }
    if (kind === 'end') { tone(523, 0.14); tone(659, 0.14, 'sine', 0.08, 0.14); tone(784, 0.14, 'sine', 0.08, 0.28); tone(1046, 0.3, 'sine', 0.09, 0.42); }
}
