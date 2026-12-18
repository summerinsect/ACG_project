import * as THREE from 'three';
import { Layout, EndPointSignMesh } from './constant.js';

class EndPointSign {
    constructor(levelManager) {
        this.levelManager = levelManager;
        this.root = this.levelManager.game.assets.get('endPointSign').clone();
        this.levelManager.levelRoot.add(this.root);
        this.root.position.set(
            this.levelManager.platformInfo[this.levelManager.endPoint.i].x + this.levelManager.endPoint.x,
            0,
            this.levelManager.platformInfo[this.levelManager.endPoint.i].z + this.levelManager.endPoint.z
        );
        this.root.rotation.y = this.levelManager.endPoint.facing;
    }
}

export { EndPointSign };