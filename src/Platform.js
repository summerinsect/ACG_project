import * as THREE from 'three';
import { Layout } from './constant.js';
import { PressurePlate } from './PressurePlate.js';

class Platform{
    constructor(levelManager, index, { used = true, restY = 0 } = {}) {
        this.used = used;
        this.restY = restY;
        this.mesh = levelManager.game.assets.get('platform').clone();
        this.mesh.position.set(levelManager.platformInfo[index].x, restY, levelManager.platformInfo[index].z);
        levelManager.levelRoot.add(this.mesh);
    }

    valid(pos) {
        if (!this.used) return false;
        const plat = this.mesh.position;
        const size = Layout.platformSize / 2;
        const pr = Layout.playerRadius;
        return (
            pos.x >= plat.x - size + pr && pos.x <= plat.x + size - pr &&
            pos.z >= plat.z - size + pr && pos.z <= plat.z + size - pr
        );
    }

    // loadTexture? 也许以后会有。
}

export { Platform };