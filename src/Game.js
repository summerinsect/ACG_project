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
import { loadProgress, saveProgress, clearProgress } from './ProgressManager.js';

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
        this.assetsManager = new AssetsManager(this);
        this.audio = new AudioManager();

        this.followCamera = new FollowCamera();
        this.camera = this.followCamera.camera;

        this.scene = new THREE.Scene();
        // this.scene.background = new THREE.Color(0xaaaaaa);

        this.backgroundReady = false;

        // const ambient = new THREE.HemisphereLight(0x9ec4ff, 0x4b4266, 0.75);
        // this.scene.add(ambient);

        // const light = new THREE.DirectionalLight(0xffffff, 3);
        // light.position.set(5, 10, 7);
        // this.scene.add(light);

        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.setLight();
        this.canvas = this.renderer.domElement;
        container.appendChild(this.canvas);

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
        this.renderer.toneMappingExposure = 2.5;

        // const renderTarget = new THREE.WebGLRenderTarget(
        //     window.innerWidth,
        //     window.innerHeight,
        //     { type: THREE.HalfFloatType, samples: 4 }
        // );

        // this.composer = new EffectComposer(this.renderer, renderTarget);
        // this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        // this.composer.setSize(window.innerWidth, window.innerHeight);

        // this.composer.addPass(new RenderPass(this.scene, this.camera));
        // const gtaoPass = new GTAOPass(this.scene, this.camera, window.innerWidth, window.innerHeight);
        // gtaoPass.updateGtaoMaterial({ radius: 0.5, samples: 16 });
        // this.composer.addPass(gtaoPass);

        // const bloomPass = new UnrealBloomPass(
        //     new THREE.Vector2(window.innerWidth, window.innerHeight),
        //     0.15,
        //     0.5,
        //     1.8
        // );
        // this.composer.addPass(bloomPass);

        // this.composer.addPass(new OutputPass());

        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
    }

    initUI() {
        this.settingsReturnState = 'menu';
        this.UI = new UI({
            initialDevice: this.inputHandler.device,
            initialBgm: this.audio.bgmEnabled,
            initialSfx: this.audio.sfxEnabled,
            toggleBgm: () => {
                this.audio.setBgmEnabled(!this.audio.bgmEnabled);
                this.UI.setAudioState(this.audio.bgmEnabled, this.audio.sfxEnabled);
            },
            toggleSfx: () => {
                this.audio.setSfxEnabled(!this.audio.sfxEnabled);
                this.UI.setAudioState(this.audio.bgmEnabled, this.audio.sfxEnabled);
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
            startLevel: index => {
                this.currentIndex = index;
                if (this.levelManager) this.scene.remove(this.levelManager.levelRoot);
                this.levelManager = new LevelManager(this, index);
                this.levelManager.initLevel();
                this.setState('playing');
                this.inputHandler.requestPointerLock();
            },
            restart: () => {
                this.UI.actions.startLevel(this.currentIndex);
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
        this.state = 'menu';
        this.UI.show(this.state);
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
        // this.composer.setSize(window.innerWidth, window.innerHeight);
    }

    loadSkyBox() {
        const texLoader = new THREE.TextureLoader();
        texLoader.load('/skybox.png', (skyTex) => {
            skyTex.mapping = THREE.EquirectangularReflectionMapping;
            skyTex.colorSpace = THREE.SRGBColorSpace;

            this.scene.background = skyTex;
            this.scene.backgroundIntensisy = 1.4;

            this.scene.environment = skyTex;
            this.scene.environmentIntensity = 0.5;
        })
    }

    loadBackground() {
        this.background = this.assets.get('background').clone();
        this.scene.add(this.background);
        this.background.traverse((child) => {
            if (child.isMesh) {
                child.receiveShadow = true;
                child.castShadow = true;
            }

            if (child.isMesh && child.material?.name.includes('积雪')) {
                const mat = child.material;
                mat.color.set("#ffffff");
                mat.roughness = 0.85;
                mat.emissive.set("#dce8ff");
                mat.emissiveIntensity = 0.12;
            }

            if (child.isMesh && child.name == '村落小路') {
                console.log(`Found 村落小路`);
                const mat = child.material;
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
                child.intensity /= 5.0;
            }

            if (child.isDirectionalLight) {
                child.intensity = 2.0;
                child.castShadow = true;
                child.shadow.mapSize.set(2048, 2048);
                child.shadow.bias = -0.0005;
                child.shadow.normalBias = 0.04;
                const d = 40;
                child.shadow.camera.left = -d;
                child.shadow.camera.right = d;
                child.shadow.camera.top = d;
                child.shadow.camera.bottom = -d;
                child.shadow.camera.near = 0.5;
                child.shadow.camera.far = 300;
            }
        });
    }

    render(time) {
        if (this.backgroundReady == false) {
            if (this.assetsManager.ready.get('background') == false) return;
            this.backgroundReady = true;
            this.loadBackground();
            this.loadSkyBox();
        }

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

            const mouse = this.inputHandler.takeMouseDelta();
            const player = this.levelManager.player;
            const moveInput = this.levelManager.recording ? this.inputHandler.getMove() : { f: 0, r: 0 };
            this.followCamera.update(frameDt, mouse, player.target, {
                facing: player.root.rotation.y,
                moveInput,
            });
        }

        this.renderer.render(this.scene, this.camera);
        // this.composer.render();

        console.log(`${this.composer.renderer.info.render.calls}, ${this.renderer.info.render.triangles}`);
    }
}

export { Game };