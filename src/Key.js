import * as THREE from 'three';
import { Layout } from './constant.js'

const wrapAngle = a => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

class Key{
    constructor(levelManager, index) {
        this.levelManager = levelManager;
        this.game = this.levelManager.game;
        this.materials = [];
        this.loadModel();
        this.index = index;
        this.setToInitialPosition();
        this.rotationSpeed = Math.PI * 0.4; // 5 秒转一圈
        this.prevRotation = 0;
        this.currentRotation = 0;
        this._assignedAgent = -1;
        this.taken = false;
    }

    get assignedAgent() {
        return this._assignedAgent;
    }

    set assignedAgent(agentIndex) {
        this._assignedAgent = agentIndex;
        const reserved = agentIndex !== -1;
        for (const mat of this.materials) {
            const nextOpacity = reserved ? 0.5 : 1.0;
            if (mat.transparent !== reserved) {
                mat.transparent = reserved;
                mat.needsUpdate = true;
            }
            mat.opacity = nextOpacity;
        }
    }

    loadModel() {
        this.root = this.game.assets.get('key').clone();
        this.root.scale.setScalar(Layout.keyScale);
        const clonedMap = new Map();
        this.root.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            const src = child.material;
            if (!clonedMap.has(src)) {
                const cloned = src.clone();
                clonedMap.set(src, cloned);
                this.materials.push(cloned);
            }
            child.material = clonedMap.get(src);
        });
        this.levelManager.levelRoot.add(this.root);
    }

    setToInitialPosition() {
        const info = this.levelManager.keyInfo[this.index];
        this.root.position.set(
            this.levelManager.platformInfo[info.i].x + info.x,
            Layout.keyHeight,
            this.levelManager.platformInfo[info.i].z + info.z
        );
        this.root.rotation.y = 0;
    }

    prepareRound() {
        this.setToInitialPosition();
        this.prevRotation = 0;
        this.currentRotation = 0;
        this.assignedAgent = -1;
        this.taken = false;
        this.root.visible = true;
    }

    tick(recording = true) {
        this.prevRotation = this.currentRotation;
        this.currentRotation += this.rotationSpeed * this.game.TICK;
        if (recording) {
            this.levelManager.canPickSomeKey |= this.checkPick();
        }
    }

    update(alpha) {
        const rotation = this.prevRotation + wrapAngle(this.currentRotation - this.prevRotation) * alpha;
        this.root.rotation.y = rotation;
    }

    checkPick() {
        if (this.taken == true || this.assignedAgent != -1) return false;
        const player = this.levelManager.player;
        const dist = Math.hypot(this.root.position.x - player.state.x, this.root.position.z - player.state.z); // 静态物体可以直接用世界坐标
        return dist <= Layout.keyPickDist;
    }

    pickUpByPlayer() {
        if (!this.checkPick()) return;
        this.levelManager.player.keyCount++;
        this.taken = true;
        this.root.visible = false;
        this.levelManager.statesThisRound.pickUpKey.push({
            tick: this.levelManager.tickCount,
            index: this.index,
        });
        this.game.audio.playSfx('keyPickup');
    }

    pickUpByAgent() {
        this.root.visible = false;
    }
}

export { Key };