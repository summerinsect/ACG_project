import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { AssetsManager } from './AssetsManager.js';
import { AudioManager } from './AudioManager.js';
import { LevelManager } from './LevelManager.js';
import { FollowCamera } from './FollowCamera.js';
import { InputHandler } from './InputHandler.js';
import { UI } from './UI.js';
import { VisualEffects } from './VisualEffects.js';
import { loadProgress, saveProgress, clearProgress, setUnlockAll } from './ProgressManager.js';

const levelModules = import.meta.glob('./Levels/Level*.js', { eager: true, import: 'default' });
const levels = Object.entries(levelModules).map(([path, data]) => ({
    id: Number(path.match(/Level(\d+)\.js$/)[1]),
    name: data.levelName,
    data,
})).sort((a, b) => a.id - b.id);

class Game {
    constructor() {
        const container = document.createElement('div');
        document.body.appendChild(container);

        this.assets = null;
        this.loadingStartedAt = performance.now();
        this.loadingSlowNotified = false;
        this.assetsManager = new AssetsManager(this, {
            onUpdate: snapshot => this.onAssetsProgress(snapshot),
        });
        this.audio = new AudioManager();

        this.followCamera = new FollowCamera();
        this.camera = this.followCamera.camera;

        this.scene = new THREE.Scene();
        this.scene.fog = new THREE.FogExp2(0x111a2e, 0.0032);

        this.backgroundReady = false;
        this.skyboxReady = false;

        // 暗夜冷蓝月光天光 + 深靛蓝地面反射，保持暗部层次与冷暖反差
        const hemiLight = new THREE.HemisphereLight(0x6ea6ff, 0x243462, 0.80);
        this.scene.add(hemiLight);

        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.canvas = this.renderer.domElement;
        container.appendChild(this.canvas);
        this.vfx = new VisualEffects(this);
        this.setLight();

        this.renderer.setAnimationLoop(this.render.bind(this));

        window.addEventListener('resize', this.resize.bind(this));

        this.inputHandler = new InputHandler(this);

        this.TICK = 1 / 60;
        this.lastTime = null;
        this.accumulator = 0;
        this.tickCount = 0;

        this.levels = levels;
        this.progress = loadProgress();
        this.initUI();

        this.currentIndex = null;
        this.levelManager = null;
    }

    setLight() {
        this.renderer.toneMapping = THREE.AgXToneMapping;
        this.renderer.toneMappingExposure = 1.12;

        // 4x MSAA 已由 VisualEffects.sceneTarget 承担，这里用标准 HalfFloat 缓冲承接线性 HDR 后处理
        this.composer = new EffectComposer(this.renderer);
        this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.composer.setSize(window.innerWidth, window.innerHeight);

        this.composer.addPass(this.vfx.createComposerPass());

        const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.20,
            0.45,
            1.35
        );
        this.composer.addPass(bloomPass);

        this.composer.addPass(new OutputPass());

        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
    }

    initUI() {
        this.settingsReturnState = 'menu';
        this.UI = new UI({
            initialDevice: this.inputHandler.device,
            initialBgm: this.audio.bgmEnabled,
            initialSfx: this.audio.sfxEnabled,
            initialUnlockAll: this.progress.unlockAll,
            toggleBgm: () => {
                this.audio.setBgmEnabled(!this.audio.bgmEnabled);
                this.UI.setAudioState(this.audio.bgmEnabled, this.audio.sfxEnabled);
            },
            toggleSfx: () => {
                this.audio.setSfxEnabled(!this.audio.sfxEnabled);
                this.UI.setAudioState(this.audio.bgmEnabled, this.audio.sfxEnabled);
            },
            toggleUnlockAll: () => {
                setUnlockAll(this.progress, !this.progress.unlockAll);
                this.UI.setUnlockAllState(this.progress.unlockAll);
                this.UI.refreshLevelSelect(levels, this.progress);
            },
            selectLevel: () => {
                this.UI.refreshLevelSelect(levels, this.progress);
                this.setState('levelSelect');
            },
            backToMenu: () => {
                this.setState('menu');
            },
            openSettings: () => {
                this.settingsReturnState = this.state;
                this.setState('settings');
            },
            backFromSettings: () => {
                this.setState(this.settingsReturnState || 'menu');
            },
            guide: () => {
                this.setState('guide');
            },
            clearProgress: () => {
                clearProgress(this.progress);
                this.UI.refreshLevelSelect(levels, this.progress);
            },
            retryLoad: () => {
                this.loadingStartedAt = performance.now();
                this.loadingSlowNotified = false;
                this.assetsManager.retryFailed();
            },
            startLevel: (index, playIntro = true) => {
                if (!this.assetsManager.isAllReady()) return;
                const fromMenu = !this.levelManager;
                this.currentIndex = index;
                this.vfx?.clearWinCelebration();
                this.UI.setRoundFade(0);
                if (this.levelManager) this.scene.remove(this.levelManager.levelRoot);
                this.levelManager = new LevelManager(this, index);
                this.levelManager.initLevel(playIntro, fromMenu);
                this.setState('playing');
                this.inputHandler.requestPointerLock();
            },
            restart: () => {
                this.UI.actions.startLevel(this.currentIndex, false);
            },
            nextLevel: () => {
                this.UI.actions.startLevel(this.currentIndex + 1);
            },
            win: () => {
                this.progress.completed.add(this.levels[this.currentIndex].id);
                saveProgress(this.progress);
                this.UI.setNextLevelAvailable(this.currentIndex + 1 < this.levels.length);
                this.audio.playSfx('win');
                this.setState('win');
            },
            lose: () => {
                this.audio.playSfx('lose');
                this.setState('lose');
            },
            retry: () => {
                this.levelManager.retryThisRound(true);
                this.setState('playing');
                this.inputHandler.requestPointerLock();
            },
            cancel: () => {
                this.levelManager.cancelLastRound();
                this.setState('playing');
                this.inputHandler.requestPointerLock();
            },
            resume: () => {
                this.setState('playing');
                this.inputHandler.requestPointerLock();
            },
            quit: () => { this.levelManager.prepareRound(0); this.setState('menu'); },
        });
        this.state = 'loading';
        this.UI.show(this.state);
        this.onAssetsProgress(this.assetsManager.getSnapshot());
    }

    onAssetsProgress(snapshot) {
        if (!this.UI) return;
        this.UI.updateLoading({
            ...snapshot,
            slow: this.loadingSlowNotified,
        });
    }

    onDeviceChange(device) {
        if (this.UI) this.UI.setDevice(device);
        if (this.levelManager) this.levelManager.refreshHud();
    }

    loadNewLevel(levelId) {
        if (this.levelManager) this.scene.remove(this.levelManager.levelRoot);
        this.levelManager = new LevelManager(this, levelId);
        this.levelManager.initLevel();
    }

    reset() {
        this.levelManager.resetLevel();
    }

    // 界面状态机
    setState(next) {
        this.state = next;
        this.UI.show(next);

        this.inputHandler.reset();
        this.accumulator = 0;

        if (next == 'menu' || next == 'levelSelect') {
            if (this.levelManager) this.scene.remove(this.levelManager.levelRoot);
            this.levelManager = null;
            this.vfx?.clearWinCelebration();
            this.UI.setRoundFade(0);
        } else if (next === 'win' || next === 'lose') {
            this.UI.setRoundFade(0);
        }

        if (next === 'playing') {
            document.activeElement?.blur?.();
            if (this.levelManager) this.levelManager.refreshHud();
        } else {
            this.inputHandler.exitPointerLock();
        }
    }

    resize() {
        this.followCamera.resize();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.composer.setSize(window.innerWidth, window.innerHeight);
        this.vfx.resize();
    }

    loadSkyBox() {
        const skyTex = this.assets.get('skybox');
        if (!skyTex) return;
        this.scene.background = skyTex;
        this.scene.backgroundIntensity = 0.85;

        this.scene.environment = skyTex;
        this.scene.environmentIntensity = 0.22;
    }

    loadBackground() {
        this.background = this.assets.get('background').clone();
        this.scene.add(this.background);

        this.background.traverse((child) => {
            if (child.isMesh) {
                const matName = child.material?.name || '';
                const isLightDecor = matName === '灯带' || matName === '灯';
                child.receiveShadow = !isLightDecor;
                child.castShadow = !isLightDecor && child.name !== '平面' && child.name !== '村落小路';
            }

            // 关闭路灯玻璃透射，避免每帧触发全场景二次渲染，同时保持暖光自发光
            if (child.isMesh && child.material?.name === '路灯玻璃') {
                const mat = child.material;
                mat.transmission = 0;
                mat.color.set('#ffdf9e');
                mat.emissive.set('#ffb347');
                mat.emissiveIntensity = 2.5;
                mat.roughness = 0.25;
            }

            if (child.isMesh && child.material?.name === '发光门窗') {
                const mat = child.material;
                mat.emissive.set('#ffba4a');
                mat.emissiveIntensity = 2.4;
            }

            if (child.isMesh && child.material?.name === '灯') {
                const mat = child.material;
                mat.emissiveIntensity = 3.0;
            }

            if (child.isMesh && child.material?.name === '圣诞树顶') {
                const mat = child.material;
                mat.emissiveIntensity = 1.65;
            }

            if (child.isMesh && child.name == '村落小路') {
                // Blender 中使用 Generated 坐标导出 glTF 时会退回碎裂的 UV 岛；按局部 XZ 平面正交重投射 UV 还原无缝铺装
                const geo = child.geometry;
                const posAttr = geo.getAttribute('position');
                const uvAttr = geo.getAttribute('uv');
                if (posAttr && uvAttr) {
                    geo.computeBoundingBox();
                    const bb = geo.boundingBox;
                    const span = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-4);
                    for (let i = 0; i < posAttr.count; i++) {
                        const u = (posAttr.getX(i) - bb.min.x) / span;
                        const v = (posAttr.getZ(i) - bb.min.z) / span;
                        uvAttr.setXY(i, u, v);
                    }
                    uvAttr.needsUpdate = true;
                }

                const mat = child.material;
                for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
                    if (tex) {
                        tex.wrapS = THREE.RepeatWrapping;
                        tex.wrapT = THREE.RepeatWrapping;
                    }
                }
                const rampColor = new THREE.Color('#c6f0ff');

                mat.onBeforeCompile = (shader) => {
                    shader.uniforms.uRampColor = { value: rampColor };
                    shader.fragmentShader =
                        'uniform vec3 uRampColor;\n' +
                        shader.fragmentShader.replace(
                            '#include <map_fragment>',
                            `
                            #include <map_fragment>
                            float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
                            float t = clamp(lum / 0.443, 0.0, 1.0);
                            diffuseColor.rgb = t * uRampColor;
                            `
                        );
                };
                mat.needsUpdate = true;
            }

            if (child.isPointLight) {
                if (child.name === '点光.029') {
                    // 中心广场适度暖白补光，保持平方衰减避免泛白
                    child.color.set('#fff1d8');
                    child.intensity = 80;
                    child.decay = 2.0;
                    child.distance = 28;
                } else {
                    // 外围村落暖金局部光池，适度提亮小屋与周边雪地且保留暗夜反差
                    child.color.set('#ffae48');
                    child.intensity = 175;
                    child.decay = 2.0;
                    child.distance = 27;
                }
            }

            if (child.isDirectionalLight) {
                // 清冷月光主光：勾勒立体感与柔和冰蓝投影，同时为外围雪地保留冷色调
                child.color.set('#b8d6ff');
                child.intensity = 0.95;
                child.castShadow = true;
                child.shadow.mapSize.set(2048, 2048);
                child.shadow.radius = 3.8;
                child.shadow.bias = -0.0005;
                child.shadow.normalBias = 0.04;
                const d = 36;
                child.shadow.camera.left = -d;
                child.shadow.camera.right = d;
                child.shadow.camera.top = d;
                child.shadow.camera.bottom = -d;
                child.shadow.camera.near = 0.5;
                child.shadow.camera.far = 200;
            }
        });

        // 补足北侧圣诞树与南侧路灯处的局部暖金光池
        const extraWarmLights = [
            { pos: [0, 4.6, -22.5], color: '#ffb452', intensity: 115, distance: 24 },
            { pos: [-14.5, 3.6, 16.5], color: '#ffae48', intensity: 105, distance: 22 },
            { pos: [17.0, 3.6, 16.5], color: '#ffae48', intensity: 105, distance: 22 },
        ];
        for (const cfg of extraWarmLights) {
            const pl = new THREE.PointLight(cfg.color, cfg.intensity, cfg.distance, 2.0);
            pl.position.set(...cfg.pos);
            this.background.add(pl);
        }

        this.followCamera.setEnvironmentOccluders(this.background);
    }

    render(time) {
        if (!this.backgroundReady && this.assetsManager.ready.get('background')) {
            this.backgroundReady = true;
            this.loadBackground();
        }
        if (!this.skyboxReady && this.assetsManager.ready.get('skybox')) {
            this.skyboxReady = true;
            this.loadSkyBox();
        }

        if (this.state === 'loading') {
            if (!this.loadingSlowNotified && performance.now() - this.loadingStartedAt > 7000) {
                this.loadingSlowNotified = true;
                this.onAssetsProgress(this.assetsManager.getSnapshot());
            }
            if (!this.backgroundReady || !this.skyboxReady || !this.assetsManager.isAllReady()) {
                return;
            }
            this.lastTime = time;
            this.followCamera.updateMenuOrbit(0);
            this.composer.render(0);
            this.UI.fadeOutLoading();
            this.setState('menu');
            return;
        }

        if (!this.backgroundReady) return;

        if (this.lastTime == null) this.lastTime = time;
        const frameDt = Math.min((time - this.lastTime) / 1000, 0.25);
        this.lastTime = time;

        this.inputHandler.consumeCode(frameDt);

        if (this.state == 'playing') {
            this.accumulator += frameDt;
            while (this.accumulator >= this.TICK) {
                this.accumulator -= this.TICK;
                this.levelManager.tick();
                this.tickCount++;
            }

            const alpha = this.accumulator / this.TICK;
            this.levelManager.update(alpha);
            this.levelManager.updateVisuals(frameDt);

            const mouse = this.inputHandler.takeMouseDelta();
            const zoomDelta = this.inputHandler.takeZoomDelta();
            const player = this.levelManager.player;
            const moveInput = this.levelManager.recording ? this.inputHandler.getMove() : { f: 0, r: 0 };
            this.followCamera.update(frameDt, mouse, player.target, {
                facing: player.root.rotation.y,
                moveInput,
                zoomDelta,
            });
        } else if (!this.levelManager) {
            this.followCamera.updateMenuOrbit(frameDt);
        }

        this.composer.render(frameDt);
    }
}

export { Game };