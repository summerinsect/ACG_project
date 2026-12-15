import * as THREE from 'three';
import { Layout, Color } from './constant.js'

class PressurePlate{
    constructor(levelManager, index) {
        this.levelManager = levelManager;
        this.player = levelManager.player;
        this.index = index;
        const info = levelManager.pressurePlateInfo[index];
        const platform = levelManager.platforms[info.i];
        this.mesh = levelManager.game.assets.pressurePlate.clone();
        this.setColor(index);
        this.mesh.position.set(platform.mesh.position.x + info.x, 0, platform.mesh.position.z + info.z);
        levelManager.levelRoot.add(this.mesh);
        this.worldPos = new THREE.Vector3(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z);
        this.pressing = false;
        this.wasPlayerPressing = false;
    }

    setColor(index) {
        const color = index == -1 ? Color.key : Color.pressurePlate[index];
        const baseColor = new THREE.Color(color);
        const lightColor = baseColor.clone().offsetHSL(0, -0.08, 0.16);
        this.mesh.traverse((child) => {
            if (child.isMesh && child.material?.name.includes('蓝色')) {
                child.material = child.material.clone();
                if (child.material.name == '蓝色') {
                    child.material.color.copy(baseColor);
                }
                else { // 浅蓝色
                    child.material.color.copy(lightColor);
                }
            }
        });
    }

    prepareRound() {
        this.pressing = false;
        this.wasPlayerPressing = false;
        // 后续可能会做一些动画？
    }

    tick() {
        const worldPos = this.worldPos;
        function checkPressure(playerPos) {
            const dist = Math.hypot(playerPos.x - worldPos.x, playerPos.z - worldPos.z);
            return dist <= Layout.pressurePlateRadius;
        }
        const playerPressed = checkPressure(this.player.state);
        let agentPressed = false;
        this.levelManager.agents.forEach(agent => {
            if (agent.valid && checkPressure(agent.state)) {
                agentPressed = true;
            }
        });
        const pressed = playerPressed || agentPressed;
        if (pressed && !this.pressing) {
            this.pressing = true;
            this.levelManager.doorOpen(this.index, true);
            this.levelManager.game.audio.playSfx('plateOn', {
                source: playerPressed ? 'player' : 'agent',
                worldPos: this.worldPos,
                listenerPos: this.player.state,
            });
        }
        if (!pressed && this.pressing) {
            this.pressing = false;
            this.levelManager.doorOpen(this.index, false);
            this.levelManager.game.audio.playSfx('plateOff', {
                source: this.wasPlayerPressing ? 'player' : 'agent',
                worldPos: this.worldPos,
                listenerPos: this.player.state,
            });
        }
        this.wasPlayerPressing = playerPressed;
    }

    update() {

    }
}

export { PressurePlate };