// 音效集中配置表：后续要替换成真实音频文件时，只需给对应条目加上 url（如 `${import.meta.env.BASE_URL}audio/key.mp3`）
export const SFX_CONFIG = {
    plateOn:     { volume: 0.58, cooldown: 100, pitchJitter: 0.025 },
    plateOff:    { volume: 0.45, cooldown: 100, pitchJitter: 0.025 },
    keyPickup:   { volume: 0.56, cooldown: 80,  pitchJitter: 0.015 },
    doorUnlock:  { volume: 0.62, cooldown: 100, pitchJitter: 0.015 },
    roundStart:  { volume: 0.50, cooldown: 120, pitchJitter: 0 },
    roundEnd:    { volume: 0.48, cooldown: 120, pitchJitter: 0 },
    roundRewind: { volume: 0.50, cooldown: 120, pitchJitter: 0 },
    win:         { volume: 0.62, cooldown: 300, pitchJitter: 0 },
    firework:    { volume: 0.58, cooldown: 300, pitchJitter: 0.02 },
    lose:        { volume: 0.55, cooldown: 300, pitchJitter: 0 },
};

function playSine(ctx, dest, { freq, endFreq = null, delay = 0, attack = 0.004, duration = 0.18, gain = 0.4, rate = 1 }) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * rate, t0);
    if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq * rate), t0 + duration);
    }

    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(env);
    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
}

function playNoiseTap(ctx, dest, { delay = 0, duration = 0.018, filterFreq = 1200, q = 1.2, gain = 0.16 }) {
    const t0 = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.5);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t0);
}

// 温润木琴（Marimba）：基音 + 极短木板四倍泛音 + 软槌轻击
function playMarimba(ctx, dest, freq, { delay = 0, duration = 0.22, gain = 0.42, rate = 1 } = {}) {
    playSine(ctx, dest, { freq, delay, attack: 0.003, duration, gain, rate });
    playSine(ctx, dest, { freq: freq * 3.98, delay, attack: 0.002, duration: Math.min(0.045, duration * 0.25), gain: gain * 0.24, rate });
    playNoiseTap(ctx, dest, { delay, duration: 0.014, filterFreq: 850, q: 1.0, gain: gain * 0.28 });
}

// 童话钢片琴/钟琴（Celesta / Glockenspiel）：清亮基音 + 2.76x 金属条泛音 + 高八度光泽
function playCelesta(ctx, dest, freq, { delay = 0, duration = 0.34, gain = 0.34, rate = 1 } = {}) {
    playSine(ctx, dest, { freq, delay, attack: 0.003, duration, gain, rate });
    playSine(ctx, dest, { freq: freq * 2.0, delay, attack: 0.003, duration: duration * 0.65, gain: gain * 0.18, rate });
    playSine(ctx, dest, { freq: freq * 2.76, delay, attack: 0.002, duration: duration * 0.30, gain: gain * 0.14, rate });
    playNoiseTap(ctx, dest, { delay, duration: 0.010, filterFreq: 3200, q: 1.8, gain: gain * 0.14 });
}

// 柔和管弦乐竖琴拨弦（Harp）：三角波经过快速回落低通滤波 + 温暖基音托底
function playHarp(ctx, dest, freq, { delay = 0, duration = 0.42, gain = 0.34, rate = 1 } = {}) {
    const t0 = ctx.currentTime + delay;
    const f = freq * rate;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t0);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(6000, f * 5.2), t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(240, f * 1.35), t0 + duration * 0.75);
    filter.Q.value = 0.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);

    playSine(ctx, dest, { freq, delay, attack: 0.006, duration: duration * 0.9, gain: gain * 0.42, rate });
}

// 全部对齐 BGM 的 C 大调童话管弦乐语境
const SYNTH_PRESETS = {
    plateOn(ctx, dest, rate) {
        // 机关实体踩实感 + 温暖木琴上扬五度（G4 -> C5）
        playSine(ctx, dest, { freq: 145, endFreq: 72, attack: 0.002, duration: 0.045, gain: 0.32, rate });
        playMarimba(ctx, dest, 392.00, { delay: 0.004, duration: 0.16, gain: 0.34, rate });
        playMarimba(ctx, dest, 523.25, { delay: 0.036, duration: 0.20, gain: 0.38, rate });
    },
    plateOff(ctx, dest, rate) {
        // 轻木质回弹 + 柔和木琴下行（E4 -> C4）
        playNoiseTap(ctx, dest, { duration: 0.012, filterFreq: 780, gain: 0.10 });
        playMarimba(ctx, dest, 329.63, { delay: 0.004, duration: 0.15, gain: 0.30, rate });
        playMarimba(ctx, dest, 261.63, { delay: 0.036, duration: 0.18, gain: 0.28, rate });
    },
    keyPickup(ctx, dest, rate) {
        // 钢片琴/钟琴清脆亮晶晶三音（G5 -> C6 -> E6）
        playCelesta(ctx, dest, 783.99,  { delay: 0,     duration: 0.26, gain: 0.30, rate });
        playCelesta(ctx, dest, 1046.50, { delay: 0.045, duration: 0.34, gain: 0.34, rate });
        playCelesta(ctx, dest, 1318.51, { delay: 0.090, duration: 0.40, gain: 0.26, rate });
    },
    doorUnlock(ctx, dest, rate) {
        // 轻锁扣开启 + 竖琴 C 大调上行扫弦 + 钟琴点睛
        playNoiseTap(ctx, dest, { duration: 0.022, filterFreq: 1400, q: 1.4, gain: 0.22 });
        playSine(ctx, dest, { freq: 165, endFreq: 110, delay: 0.008, attack: 0.003, duration: 0.10, gain: 0.26, rate });
        const arp = [261.63, 329.63, 392.00, 523.25, 659.25];
        arp.forEach((f, i) => {
            playHarp(ctx, dest, f, { delay: 0.02 + i * 0.028, duration: 0.42, gain: 0.24, rate });
        });
        playCelesta(ctx, dest, 1046.50, { delay: 0.135, duration: 0.36, gain: 0.20, rate });
    },
    roundStart(ctx, dest, rate) {
        // 竖琴+钟琴轻快起手（G4 -> C5）
        playHarp(ctx, dest, 392.00,    { delay: 0,     duration: 0.26, gain: 0.28, rate });
        playHarp(ctx, dest, 523.25,    { delay: 0.055, duration: 0.34, gain: 0.32, rate });
        playCelesta(ctx, dest, 1046.50,{ delay: 0.055, duration: 0.26, gain: 0.14, rate });
    },
    roundEnd(ctx, dest, rate) {
        // 竖琴温柔落幕（E5 -> C5 配 G4 托底）
        playHarp(ctx, dest, 659.25, { delay: 0,     duration: 0.30, gain: 0.26, rate });
        playHarp(ctx, dest, 523.25, { delay: 0.065, duration: 0.38, gain: 0.30, rate });
        playHarp(ctx, dest, 392.00, { delay: 0.065, duration: 0.36, gain: 0.18, rate });
    },
    roundRewind(ctx, dest, rate) {
        // 竖琴轻快下行回溯涟漪（G5 -> E5 -> C5）
        playHarp(ctx, dest, 783.99, { delay: 0,     duration: 0.20, gain: 0.26, rate });
        playHarp(ctx, dest, 659.25, { delay: 0.036, duration: 0.22, gain: 0.26, rate });
        playHarp(ctx, dest, 523.25, { delay: 0.072, duration: 0.28, gain: 0.28, rate });
    },
    win(ctx, dest, rate) {
        // 童话音乐会式收官：竖琴大调琶音 + 钟琴璀璨旋律
        const harpChord = [261.63, 329.63, 392.00, 523.25];
        harpChord.forEach((f, i) => {
            playHarp(ctx, dest, f, { delay: i * 0.045, duration: 0.72, gain: 0.24, rate });
        });
        const melody = [523.25, 659.25, 783.99, 1046.50];
        melody.forEach((f, i) => {
            const isLast = i === melody.length - 1;
            playCelesta(ctx, dest, f, {
                delay: 0.06 + i * 0.085,
                duration: isLast ? 0.75 : 0.30,
                gain: isLast ? 0.34 : 0.26,
                rate,
            });
        });
    },
    firework(ctx, dest, rate) {
        // 轻快礼花绽放（三簇柔和气爆 + 钟琴星尘闪烁）
        const burstDelays = [0, 0.14, 0.28];
        burstDelays.forEach((d, idx) => {
            playSine(ctx, dest, { freq: 180 + idx * 28, endFreq: 68, delay: d, attack: 0.002, duration: 0.09, gain: 0.28, rate });
            playNoiseTap(ctx, dest, { delay: d + 0.004, duration: 0.055, filterFreq: 2200 + idx * 500, q: 0.9, gain: 0.22 });
        });
        const sparkles = [783.99, 1046.50, 1318.51, 1567.98, 2093.00];
        sparkles.forEach((f, i) => {
            playCelesta(ctx, dest, f, { delay: 0.05 + i * 0.07, duration: 0.36, gain: 0.24, rate });
        });
    },
    lose(ctx, dest, rate) {
        // 柔和竖琴下行叹息（E4 -> D4 -> C4，配柔和低音 A3）
        playHarp(ctx, dest, 329.63, { delay: 0,    duration: 0.36, gain: 0.30, rate });
        playHarp(ctx, dest, 293.66, { delay: 0.13, duration: 0.36, gain: 0.28, rate });
        playHarp(ctx, dest, 261.63, { delay: 0.26, duration: 0.56, gain: 0.30, rate });
        playHarp(ctx, dest, 220.00, { delay: 0.26, duration: 0.56, gain: 0.20, rate });
    },
};

export function playSynthSfx(ctx, destination, name, rate = 1) {
    const preset = SYNTH_PRESETS[name];
    if (!preset) return false;
    preset(ctx, destination, rate);
    return true;
}
