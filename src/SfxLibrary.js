// 音效集中配置表：后续要替换成真实音频文件时，只需给对应条目加上 url（如 `${import.meta.env.BASE_URL}audio/key.mp3`）
export const SFX_CONFIG = {
    plateOn:     { volume: 0.48, cooldown: 100, pitchJitter: 0.03 },
    plateOff:    { volume: 0.36, cooldown: 100, pitchJitter: 0.03 },
    keyPickup:   { volume: 0.50, cooldown: 80,  pitchJitter: 0.02 },
    doorUnlock:  { volume: 0.55, cooldown: 100, pitchJitter: 0.02 },
    roundStart:  { volume: 0.42, cooldown: 120, pitchJitter: 0 },
    roundEnd:    { volume: 0.40, cooldown: 120, pitchJitter: 0 },
    roundRewind: { volume: 0.42, cooldown: 120, pitchJitter: 0 },
    win:         { volume: 0.55, cooldown: 300, pitchJitter: 0 },
    lose:        { volume: 0.48, cooldown: 300, pitchJitter: 0 },
};

function playTone(ctx, dest, {
    type = 'sine',
    freq = 440,
    endFreq = null,
    delay = 0,
    attack = 0.006,
    duration = 0.14,
    gain = 0.5,
    rate = 1,
}) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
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

function playNoiseClick(ctx, dest, { delay = 0, duration = 0.028, filterFreq = 1600, gain = 0.25 }) {
    const t0 = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t0);
}

// 内置柔和合成音（当某音效未配置外部文件时自动兜底）
const SYNTH_PRESETS = {
    plateOn(ctx, dest, rate) {
        // 实体踩下瞬态（轻低频闷响 + 极短机械咔哒）
        playTone(ctx, dest, { type: 'sine', freq: 150, endFreq: 75, attack: 0.002, duration: 0.048, gain: 0.42, rate });
        playNoiseClick(ctx, dest, { duration: 0.014, filterFreq: 1100, gain: 0.14 });
        // 柔和上扬确认音
        playTone(ctx, dest, { type: 'triangle', freq: 392, endFreq: 523.25, delay: 0.008, duration: 0.11, gain: 0.42, rate });
        playTone(ctx, dest, { type: 'sine', freq: 784, delay: 0.022, duration: 0.10, gain: 0.16, rate });
    },
    plateOff(ctx, dest, rate) {
        // 轻回弹瞬态
        playTone(ctx, dest, { type: 'sine', freq: 115, endFreq: 165, attack: 0.002, duration: 0.036, gain: 0.24, rate });
        playNoiseClick(ctx, dest, { duration: 0.012, filterFreq: 850, gain: 0.10 });
        // 柔和下行回落音
        playTone(ctx, dest, { type: 'triangle', freq: 440, endFreq: 311.13, delay: 0.006, duration: 0.11, gain: 0.35, rate });
    },
    keyPickup(ctx, dest, rate) {
        playTone(ctx, dest, { type: 'sine', freq: 880, duration: 0.14, gain: 0.36, rate });
        playTone(ctx, dest, { type: 'triangle', freq: 1318.5, delay: 0.055, duration: 0.22, gain: 0.32, rate });
        playTone(ctx, dest, { type: 'sine', freq: 1760, delay: 0.055, duration: 0.18, gain: 0.14, rate });
    },
    doorUnlock(ctx, dest, rate) {
        // 锁舌弹开 + 低沉门体共鸣
        playNoiseClick(ctx, dest, { duration: 0.026, filterFreq: 1800, gain: 0.28 });
        playTone(ctx, dest, { type: 'triangle', freq: 164.81, endFreq: 130.81, delay: 0.012, attack: 0.004, duration: 0.18, gain: 0.36, rate });
        // 温暖解锁和弦
        playTone(ctx, dest, { type: 'triangle', freq: 329.63, delay: 0.022, duration: 0.22, gain: 0.32, rate });
        playTone(ctx, dest, { type: 'sine', freq: 493.88, delay: 0.048, duration: 0.24, gain: 0.26, rate });
        playTone(ctx, dest, { type: 'sine', freq: 659.25, delay: 0.078, duration: 0.28, gain: 0.24, rate });
    },
    roundStart(ctx, dest, rate) {
        playTone(ctx, dest, { type: 'sine', freq: 523.25, duration: 0.12, gain: 0.34, rate });
        playTone(ctx, dest, { type: 'triangle', freq: 659.25, delay: 0.06, duration: 0.16, gain: 0.32, rate });
    },
    roundEnd(ctx, dest, rate) {
        playTone(ctx, dest, { type: 'sine', freq: 659.25, duration: 0.14, gain: 0.30, rate });
        playTone(ctx, dest, { type: 'sine', freq: 523.25, delay: 0.065, duration: 0.20, gain: 0.32, rate });
    },
    roundRewind(ctx, dest, rate) {
        playTone(ctx, dest, { type: 'triangle', freq: 520, endFreq: 310, duration: 0.16, gain: 0.36, rate });
        playTone(ctx, dest, { type: 'sine', freq: 360, endFreq: 260, delay: 0.05, duration: 0.12, gain: 0.20, rate });
    },
    win(ctx, dest, rate) {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
            const isLast = i === notes.length - 1;
            playTone(ctx, dest, {
                type: isLast ? 'triangle' : 'sine',
                freq,
                delay: i * 0.085,
                duration: isLast ? 0.58 : 0.20,
                gain: isLast ? 0.36 : 0.30,
                rate,
            });
        });
        // 尾音叠柔和大三和弦托底
        const tailDelay = 3 * 0.085;
        playTone(ctx, dest, { type: 'sine', freq: 523.25, delay: tailDelay, attack: 0.012, duration: 0.58, gain: 0.16, rate });
        playTone(ctx, dest, { type: 'sine', freq: 659.25, delay: tailDelay, attack: 0.012, duration: 0.56, gain: 0.16, rate });
        playTone(ctx, dest, { type: 'sine', freq: 783.99, delay: tailDelay, attack: 0.012, duration: 0.54, gain: 0.14, rate });
    },
    lose(ctx, dest, rate) {
        const notes = [392.0, 349.23, 293.66];
        notes.forEach((freq, i) => {
            const isLast = i === notes.length - 1;
            playTone(ctx, dest, {
                type: 'sine',
                freq,
                delay: i * 0.12,
                duration: isLast ? 0.42 : 0.18,
                gain: 0.32,
                rate,
            });
        });
    },
};

export function playSynthSfx(ctx, destination, name, rate = 1) {
    const preset = SYNTH_PRESETS[name];
    if (!preset) return false;
    preset(ctx, destination, rate);
    return true;
}
