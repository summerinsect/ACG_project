import { SFX_CONFIG, playSynthSfx } from './SfxLibrary.js';

const AUDIO_STORAGE_KEY = 'replay-game-audio';
const DEFAULT_BGM_URL = `${import.meta.env.BASE_URL}audio/bgm.mp3`;
const DEFAULT_BGM_VOLUME = 0.20;
const DEFAULT_SFX_VOLUME = 0.90;
const REVERB_WET_GAIN = 0.24;
const SPATIAL_NEAR_DIST = 1.5;
const SPATIAL_FAR_DIST = 15;
const SPATIAL_MIN_GAIN = 0.25;
const SPATIAL_MAX_LP_FREQ = 12000;
const SPATIAL_MIN_LP_FREQ = 1350;

// 生成柔和温暖的小音乐厅脉冲响应（与管弦乐 BGM 空间感统一）
function createHallImpulse(ctx, duration = 0.85, decay = 2.8) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
        const data = buffer.getChannelData(c);
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const env = Math.pow(1 - i / len, decay);
            const white = Math.random() * 2 - 1;
            lp = lp * 0.72 + white * 0.28; // 一阶低通，让尾音温润不发刺
            data[i] = lp * env;
        }
    }
    return buffer;
}

// 按声源到当前玩家的水平距离计算衰减比例 [0 = 近处清晰, 1 = 远处柔和]
function calcSpatialFactor(worldPos, listenerPos) {
    if (!worldPos || !listenerPos) return 0;
    const dist = Math.hypot(worldPos.x - listenerPos.x, worldPos.z - listenerPos.z);
    return Math.max(0, Math.min(1, (dist - SPATIAL_NEAR_DIST) / (SPATIAL_FAR_DIST - SPATIAL_NEAR_DIST)));
}

function loadAudioSettings() {
    try {
        const data = JSON.parse(localStorage.getItem(AUDIO_STORAGE_KEY));
        if (data && typeof data.bgmEnabled === 'boolean') {
            return {
                bgmEnabled: data.bgmEnabled,
                sfxEnabled: typeof data.sfxEnabled === 'boolean' ? data.sfxEnabled : true,
            };
        }
    } catch { }
    return { bgmEnabled: true, sfxEnabled: true };
}

class AudioManager {
    constructor({ bgmUrl = DEFAULT_BGM_URL, bgmVolume = DEFAULT_BGM_VOLUME, sfxVolume = DEFAULT_SFX_VOLUME, sfxMap = {} } = {}) {
        const saved = loadAudioSettings();
        this.bgmEnabled = saved.bgmEnabled;
        this.sfxEnabled = saved.sfxEnabled;

        this.bgmUrl = bgmUrl;
        this.bgmVolume = bgmVolume;
        this.sfxVolume = sfxVolume;

        this.sfxUrls = new Map();
        for (const [name, cfg] of Object.entries(SFX_CONFIG)) {
            if (cfg.url) this.sfxUrls.set(name, cfg.url);
        }
        for (const [name, url] of Object.entries(sfxMap)) {
            this.sfxUrls.set(name, url);
        }

        this.ctx = null;
        this.bgmGain = null;
        this.sfxGain = null;
        this.bgmBuffer = null;
        this.bgmStartOffset = 0;
        this.bgmSource = null;
        this.sfxBuffers = new Map();
        this.lastPlayTime = new Map();
        this.loading = false;

        const unlock = () => this.unlock();
        window.addEventListener('pointerdown', unlock, { passive: true });
        window.addEventListener('keydown', unlock, { passive: true });
        window.addEventListener('gamepadconnected', unlock, { passive: true });
    }

    saveSettings() {
        try {
            localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify({
                bgmEnabled: this.bgmEnabled,
                sfxEnabled: this.sfxEnabled,
            }));
        } catch { }
    }

    ensureContext() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            this.ctx = new AudioCtx();
            this.bgmGain = this.ctx.createGain();
            this.bgmGain.gain.value = this.bgmEnabled ? this.bgmVolume : 0;
            this.bgmGain.connect(this.ctx.destination);

            this.sfxGain = this.ctx.createGain();
            this.sfxGain.gain.value = this.sfxEnabled ? this.sfxVolume : 0;
            this.sfxGain.connect(this.ctx.destination);

            this.reverbNode = this.ctx.createConvolver();
            this.reverbNode.buffer = createHallImpulse(this.ctx);
            this.reverbGain = this.ctx.createGain();
            this.reverbGain.gain.value = REVERB_WET_GAIN;
            this.sfxGain.connect(this.reverbNode);
            this.reverbNode.connect(this.reverbGain);
            this.reverbGain.connect(this.ctx.destination);

            this.preload();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
        return this.ctx;
    }

    unlock() {
        this.ensureContext();
    }

    async decodeUrl(url) {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(arr);
    }

    async preload() {
        if (this.loading) return;
        this.loading = true;

        if (this.bgmUrl) {
            try {
                const rawBuffer = await this.decodeUrl(this.bgmUrl);
                if (rawBuffer) {
                    this.bgmBuffer = this.prepareLoopBuffer(rawBuffer);
                    this.startBgm();
                }
            } catch (e) {
                console.warn('Failed to load BGM:', e);
            }
        }

        await Promise.all([...this.sfxUrls.entries()].map(async ([name, url]) => {
            try {
                const buf = await this.decodeUrl(url);
                if (buf) this.sfxBuffers.set(name, buf);
            } catch (e) {
                console.warn(`Failed to load SFX "${name}":`, e);
            }
        }));
    }

    // 自动裁掉 MP3 首尾静音空白，并在循环接缝处做 20ms 交叉淡化，消除停顿与爆音
    prepareLoopBuffer(buffer) {
        const channels = buffer.numberOfChannels;
        const len = buffer.length;
        const sr = buffer.sampleRate;
        const threshold = 0.002;

        let start = 0;
        outerStart: for (; start < len; start++) {
            for (let c = 0; c < channels; c++) {
                if (Math.abs(buffer.getChannelData(c)[start]) > threshold) break outerStart;
            }
        }
        let end = len - 1;
        outerEnd: for (; end > start; end--) {
            for (let c = 0; c < channels; c++) {
                if (Math.abs(buffer.getChannelData(c)[end]) > threshold) break outerEnd;
            }
        }

        const fade = Math.min(Math.floor(sr * 0.02), Math.floor((end - start) / 4));
        const outLen = (end - start + 1) - fade;
        if (outLen <= sr) {
            this.bgmStartOffset = 0;
            return buffer;
        }

        const out = this.ctx.createBuffer(channels, outLen, sr);
        for (let c = 0; c < channels; c++) {
            const src = buffer.getChannelData(c);
            const dst = out.getChannelData(c);
            for (let i = 0; i < outLen; i++) {
                dst[i] = src[start + i];
            }
            for (let i = 0; i < fade; i++) {
                const t = i / fade;
                dst[i] = dst[i] * t + src[end - fade + 1 + i] * (1 - t);
            }
        }
        this.bgmStartOffset = fade / sr;
        return out;
    }

    startBgm() {
        if (!this.ctx || !this.bgmBuffer || this.bgmSource) return;
        const src = this.ctx.createBufferSource();
        src.buffer = this.bgmBuffer;
        src.loop = true;
        src.connect(this.bgmGain);
        src.start(0, this.bgmStartOffset);
        this.bgmSource = src;
    }

    setBgmEnabled(enabled) {
        this.bgmEnabled = Boolean(enabled);
        this.saveSettings();
        this.ensureContext();
        if (this.ctx && this.bgmGain) {
            const now = this.ctx.currentTime;
            this.bgmGain.gain.cancelScheduledValues(now);
            this.bgmGain.gain.setTargetAtTime(this.bgmEnabled ? this.bgmVolume : 0, now, 0.08);
        }
    }

    setSfxEnabled(enabled) {
        this.sfxEnabled = Boolean(enabled);
        this.saveSettings();
        if (this.ctx && this.sfxGain) {
            const now = this.ctx.currentTime;
            this.sfxGain.gain.cancelScheduledValues(now);
            this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? this.sfxVolume : 0, now, 0.03);
        }
    }

    // 预留音效注册与播放接口：注册外部文件后自动优先使用外部文件，未注册时使用内置合成音兜底
    async registerSfx(name, url) {
        this.sfxUrls.set(name, url);
        if (this.ctx) {
            const buf = await this.decodeUrl(url);
            if (buf) this.sfxBuffers.set(name, buf);
        }
    }

    playSfx(name, { volume = 1, worldPos = null, listenerPos = null, tag = '' } = {}) {
        if (!this.sfxEnabled) return;
        const ctx = this.ensureContext();
        if (!ctx) return;

        const cfg = SFX_CONFIG[name] || {};
        const cooldown = cfg.cooldown ?? 80;
        const cooldownKey = tag ? `${name}:${tag}` : name;
        const nowMs = performance.now();
        const prevMs = this.lastPlayTime.get(cooldownKey) ?? -Infinity;
        if (nowMs - prevMs < cooldown) return;
        this.lastPlayTime.set(cooldownKey, nowMs);

        const distT = calcSpatialFactor(worldPos, listenerPos);
        const distGain = 1 - (1 - SPATIAL_MIN_GAIN) * distT;
        const baseVol = cfg.volume ?? 0.5;
        const finalVol = baseVol * volume * distGain;
        if (finalVol <= 0.001) return;

        const jitter = cfg.pitchJitter ?? 0;
        const rate = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;

        const gainNode = ctx.createGain();
        gainNode.gain.value = finalVol;

        // 远处声源叠加随距离平滑变化的空气吸收低通，近处直连保持清亮
        if (distT > 0.08) {
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = SPATIAL_MAX_LP_FREQ * Math.pow(SPATIAL_MIN_LP_FREQ / SPATIAL_MAX_LP_FREQ, distT);
            gainNode.connect(lp);
            lp.connect(this.sfxGain);
        } else {
            gainNode.connect(this.sfxGain);
        }

        const buffer = this.sfxBuffers.get(name);
        if (buffer) {
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.playbackRate.value = rate;
            src.connect(gainNode);
            src.start(0);
            return;
        }

        playSynthSfx(ctx, gainNode, name, rate);
    }
}

export { AudioManager };
