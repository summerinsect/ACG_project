import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { enhanceModelMaterials } from './MaterialEnhancer.js';

const name = ['platform', 'road', 'snowman', 'door', 'pressurePlate', 'key', 'endPointSign', 'background'];

class AssetsManager {
    constructor(game) {
        this.game = game;
        game.assets = new Map();
        this.ready = new Map();
        name.forEach(assetName => {
            this.ready.set(assetName, false);
        });
        this.loadAssets();
    }

    loadAssets() {
        const loader = new GLTFLoader();

        name.forEach(assetName => {
            loader.load(
                `${import.meta.env.BASE_URL}models/${assetName}.glb`,
                gltf => {
                    console.log(`Loaded ${assetName}`);
                    gltf.scene.traverse((child) => {
                        if (child.isMesh) {
                            const matName = child.material?.name || '';
                            const isLightDecor = matName === '灯带' || matName === '灯';
                            child.castShadow = !isLightDecor;
                            child.receiveShadow = !isLightDecor;
                        }
                    });
                    enhanceModelMaterials(assetName, gltf.scene);
                    this.game.assets.set(assetName, gltf.scene);
                    this.ready.set(assetName, true);
                },
                xhf => {
                    // update loading bar
                },
                err => {
                    console.error(err);
                }
            );
        })


    }
}

export { AssetsManager };