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
        // 后续可能会做一些动画？
    }

    tick() {
        const worldPos = this.worldPos;
        function checkPressure(playerPos) {
            const dist = Math.hypot(playerPos.x - worldPos.x, playerPos.z - worldPos.z);
            return dist <= Layout.pressurePlateRadius;
        }
        let pressed = false;
        pressed |= checkPressure(new THREE.Vector3(this.player.state.x, 0, this.player.state.z));
        this.levelManager.agents.forEach(agent => {
            if (agent.valid) {
                pressed |= checkPressure(new THREE.Vector3(agent.state.x, 0, agent.state.z));
            }
        });
        if (pressed == true && this.pressing == false) {
            this.pressing = true;
            this.levelManager.doorOpen(this.index, true);
        }
        if (pressed == false && this.pressing == true) {
            this.pressing = false;
            this.levelManager.doorOpen(this.index, false);
        }
    }

    update() {

    }
}

export { PressurePlate };