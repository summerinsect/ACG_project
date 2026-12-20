import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { enhanceModelMaterials } from './MaterialEnhancer.js';

// 各资源预估字节大小（用于 CDN 未返回 Content-Length 时的进度兜底与总进度加权）
const ASSET_MANIFEST = [
    { name: 'background', type: 'glb', path: 'models/background.glb', bytes: 7070000 },
    { name: 'road', type: 'glb', path: 'models/road.glb', bytes: 2380000 },
    { name: 'skybox', type: 'texture', path: 'skybox.png', bytes: 2320000 },
    { name: 'door', type: 'glb', path: 'models/door.glb', bytes: 620000 },
    { name: 'snowman', type: 'glb', path: 'models/snowman.glb', bytes: 380000 },
    { name: 'platform', type: 'glb', path: 'models/platform.glb', bytes: 350000 },
    { name: 'key', type: 'glb', path: 'models/key.glb', bytes: 220000 },
    { name: 'endPointSign', type: 'glb', path: 'models/endPointSign.glb', bytes: 170000 },
    { name: 'pressurePlate', type: 'glb', path: 'models/pressurePlate.glb', bytes: 65000 },
];

const TOTAL_ESTIMATED_BYTES = ASSET_MANIFEST.reduce((sum, item) => sum + item.bytes, 0);

class AssetsManager {
    constructor(game, { onUpdate = null } = {}) {
        this.game = game;
        this.onUpdate = onUpdate;
        game.assets = new Map();
        this.ready = new Map();
        this.fractions = new Map();
        this.failed = new Set();
        this.maxProgress = 0;

        this.gltfLoader = new GLTFLoader();
        this.textureLoader = new THREE.TextureLoader();

        for (const item of ASSET_MANIFEST) {
            this.ready.set(item.name, false);
            this.fractions.set(item.name, 0);
        }

        this.loadAssets();
    }

    isAllReady() {
        for (const item of ASSET_MANIFEST) {
            if (!this.ready.get(item.name)) return false;
        }
        return true;
    }

    getSnapshot() {
        let weighted = 0;
        let loadedCount = 0;
        for (const item of ASSET_MANIFEST) {
            const frac = this.ready.get(item.name) ? 1 : (this.fractions.get(item.name) ?? 0);
            weighted += item.bytes * frac;
            if (this.ready.get(item.name)) loadedCount++;
        }
        const rawProgress = Math.min(1, weighted / TOTAL_ESTIMATED_BYTES);
        if (this.failed.size === 0) {
            this.maxProgress = Math.max(this.maxProgress, rawProgress);
        }
        const allReady = loadedCount === ASSET_MANIFEST.length;
        return {
            progress: allReady ? 1 : this.maxProgress,
            loadedCount,
            totalCount: ASSET_MANIFEST.length,
            failedItems: [...this.failed],
            allReady,
        };
    }

    emitUpdate() {
        if (this.onUpdate) {
            this.onUpdate(this.getSnapshot());
        }
    }

    loadAssets() {
        for (const item of ASSET_MANIFEST) {
            this.loadItem(item);
        }
        this.emitUpdate();
    }

    retryFailed() {
        if (this.failed.size === 0) return;
        const toRetry = ASSET_MANIFEST.filter(item => this.failed.has(item.name));
        for (const item of toRetry) {
            this.failed.delete(item.name);
            this.fractions.set(item.name, 0);
            this.loadItem(item);
        }
        this.emitUpdate();
    }

    loadItem(item) {
        const url = `${import.meta.env.BASE_URL}${item.path}`;

        if (item.type === 'texture') {
            this.textureLoader.load(
                url,
                skyTex => {
                    skyTex.mapping = THREE.EquirectangularReflectionMapping;
                    skyTex.colorSpace = THREE.SRGBColorSpace;
                    this.game.assets.set(item.name, skyTex);
                    this.ready.set(item.name, true);
                    this.fractions.set(item.name, 1);
                    this.failed.delete(item.name);
                    this.emitUpdate();
                },
                undefined,
                err => {
                    console.error(`Failed to load ${item.name}:`, err);
                    this.failed.add(item.name);
                    this.emitUpdate();
                }
            );
            return;
        }

        this.gltfLoader.load(
            url,
            gltf => {
                console.log(`Loaded ${item.name}`);
                gltf.scene.traverse((child) => {
                    if (child.isMesh) {
                        const matName = child.material?.name || '';
                        const isLightDecor = matName === '灯带' || matName === '灯';
                        child.castShadow = !isLightDecor;
                        child.receiveShadow = !isLightDecor;
                    }
                });
                enhanceModelMaterials(item.name, gltf.scene);
                this.game.assets.set(item.name, gltf.scene);
                this.ready.set(item.name, true);
                this.fractions.set(item.name, 1);
                this.failed.delete(item.name);
                this.emitUpdate();
            },
            xhr => {
                if (this.ready.get(item.name)) return;
                let frac = 0;
                if (xhr.lengthComputable && xhr.total > 0) {
                    frac = Math.min(0.98, xhr.loaded / xhr.total);
                } else if (xhr.loaded > 0) {
                    frac = Math.min(0.95, xhr.loaded / item.bytes);
                }
                if (frac > (this.fractions.get(item.name) ?? 0)) {
                    this.fractions.set(item.name, frac);
                    this.emitUpdate();
                }
            },
            err => {
                console.error(`Failed to load ${item.name}:`, err);
                this.failed.add(item.name);
                this.emitUpdate();
            }
        );
    }
}

export { AssetsManager };
