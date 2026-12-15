const AUDIO_STORAGE_KEY = 'replay-game-audio';
const DEFAULT_BGM_URL = `${import.meta.env.BASE_URL}audio/bgm.mp3`;
const DEFAULT_BGM_VOLUME = 0.20;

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
    constructor({ bgmUrl = DEFAULT_BGM_URL, bgmVolume = DEFAULT_BGM_VOLUME, sfxMap = {} } = {}) {
        const saved = loadAudioSettings();
        this.bgmEnabled = saved.bgmEnabled;
        this.sfxEnabled = saved.sfxEnabled;

        this.bgmUrl = bgmUrl;
        this.bgmVolume = bgmVolume;
        this.sfxUrls = new Map(Object.entries(sfxMap));

        this.ctx = null;
        this.bgmGain = null;
        this.bgmBuffer = null;
        this.bgmStartOffset = 0;
        this.bgmSource = null;
        this.sfxBuffers = new Map();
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
    }

    // 预留音效注册与播放接口：后续按需注册 { name: url } 并调用 playSfx(name) 即可
    async registerSfx(name, url) {
        this.sfxUrls.set(name, url);
        if (this.ctx) {
            const buf = await this.decodeUrl(url);
            if (buf) this.sfxBuffers.set(name, buf);
        }
    }

    playSfx(name, { volume = 0.5 } = {}) {
        const ctx = this.ensureContext();
        if (!ctx || !this.sfxEnabled) return;
        const buffer = this.sfxBuffers.get(name);
        if (!buffer) return;

        const gainNode = ctx.createGain();
        gainNode.gain.value = volume;
        gainNode.connect(ctx.destination);

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(gainNode);
        src.start(0);
    }
}

export { AudioManager };
