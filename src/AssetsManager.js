import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const name = ['platform', 'road', 'snowman', 'door', 'pressurePlate', 'key', 'endPointSign', ];

class AssetsManager {
    constructor(game) {
        this.game = game;
        game.assets = {
            platform: null,
            road: null,
            snowman: null,
            door: null,
            pressurePlate: null,
            key: null,
            endPointSign: null,
        };
        this.loadAssets();
    }

    loadAssets() {
        const loader = new GLTFLoader();
        let ready = 0;

        name.forEach(assetName => {
            loader.load(
                `/models/${assetName}.glb`,
                gltf => {
                    console.log(`Loaded ${assetName}`);
                    this.game.assets[assetName] = gltf.scene;
                    ready++;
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