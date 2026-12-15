import * as THREE from 'three';
import { Layout, Color } from './constant.js'

const BASE_RADIUS = 0.60;
const BASE_TOP_Y = 0.155;        // 底座顶面实际高度（略低于 0.16 贴合雪人圆底）
const CAP_REST_LIFT = 0.026;     // 未按下时相对原模型略抬高，让按压行程更明显且不露底缝
const PRESS_TRAVEL = 0.060;      // 按下行程（从 0.068 沉到 0.008，几乎齐平底座）
const OUTER_RAMP_START = BASE_RADIUS + 0.14;
const OUTER_RAMP_END = BASE_RADIUS - 0.10;
const INNER_RAMP_START = Layout.pressurePlateRadius + 0.06;
const INNER_RAMP_END = Layout.pressurePlateRadius - 0.08;

function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

class PressurePlate{
    constructor(levelManager, index) {
        this.levelManager = levelManager;
        this.player = levelManager.player;
        this.index = index;
        const info = levelManager.pressurePlateInfo[index];
        const platform = levelManager.platforms[info.i];
        this.mesh = levelManager.game.assets.pressurePlate.clone();
        this.capNode = null;
        this.capMaterials = [];
        this.setColor(index);
        this.capRestY = this.capNode ? this.capNode.position.y + CAP_REST_LIFT : 0;
        this.mesh.position.set(platform.mesh.position.x + info.x, 0, platform.mesh.position.z + info.z);
        levelManager.levelRoot.add(this.mesh);
        this.worldPos = new THREE.Vector3(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z);
        this.pressing = false;
        this.wasPlayerPressing = false;
        this.press = 0;
        this.prevPress = 0;
        this.pressVel = 0;
        this.visualPress = 0;
        this.applyVisual(0);
    }

    setColor(index) {
        const color = index == -1 ? Color.key : Color.pressurePlate[index];
        const baseColor = new THREE.Color(color);
        const lightColor = baseColor.clone().offsetHSL(0, -0.08, 0.16);
        this.mesh.traverse((child) => {
            if (child.isMesh && child.material?.name.includes('蓝色')) {
                if (!this.capNode) {
                    let node = child;
                    while (node.parent && node.parent !== this.mesh && node.parent.name !== '压力机关') {
                        node = node.parent;
                    }
                    this.capNode = node;
                }
                child.material = child.material.clone();
                const isMain = child.material.name == '蓝色';
                const targetColor = isMain ? baseColor : lightColor;
                child.material.color.copy(targetColor);
                if (child.material.emissive) {
                    child.material.emissive.copy(targetColor);
                    child.material.emissiveIntensity = 0;
                    this.capMaterials.push({
                        mat: child.material,
                        maxEmissive: isMain ? 0.28 : 0.42,
                    });
                }
            }
        });
    }

    applyVisual(pressValue) {
        this.visualPress = pressValue;
        if (this.capNode) {
            this.capNode.position.y = this.capRestY - pressValue * PRESS_TRAVEL;
        }
        const glow = Math.max(0, Math.min(1, pressValue));
        for (const item of this.capMaterials) {
            item.mat.emissiveIntensity = glow * item.maxEmissive;
        }
    }

    getSurfaceHeight(x, z) {
        const dist = Math.hypot(x - this.worldPos.x, z - this.worldPos.z);
        if (dist >= OUTER_RAMP_START) return 0;

        const baseT = smoothstep(OUTER_RAMP_START, OUTER_RAMP_END, dist);
        const baseHeight = BASE_TOP_Y * baseT;
        if (dist >= INNER_RAMP_START) return baseHeight;

        const clampedPress = Math.max(0, Math.min(1, this.visualPress));
        const capTopY = BASE_TOP_Y + (this.capRestY - clampedPress * PRESS_TRAVEL);
        const capT = smoothstep(INNER_RAMP_START, INNER_RAMP_END, dist);
        return baseHeight + (capTopY - BASE_TOP_Y) * capT;
    }

    prepareRound() {
        this.pressing = false;
        this.wasPlayerPressing = false;
        this.press = 0;
        this.prevPress = 0;
        this.pressVel = 0;
        this.applyVisual(0);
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

        // 弹簧阻尼：按下利落偏沉，抬起轻快带一点回弹
        this.prevPress = this.press;
        const target = this.pressing ? 1 : 0;
        const stiffness = this.pressing ? 280 : 220;
        const damping = this.pressing ? 26 : 14;
        const dt = this.levelManager.game.TICK;
        const acc = (target - this.press) * stiffness - this.pressVel * damping;
        this.pressVel += acc * dt;
        this.press += this.pressVel * dt;
        if (this.press > 1.06) {
            this.press = 1.06;
            this.pressVel = Math.min(0, this.pressVel);
        } else if (this.press < -0.15) {
            this.press = -0.15;
            this.pressVel = Math.max(0, this.pressVel);
        }
        if (Math.abs(target - this.press) < 0.001 && Math.abs(this.pressVel) < 0.01) {
            this.press = target;
            this.pressVel = 0;
        }
    }

    update(alpha) {
        const visual = this.prevPress + (this.press - this.prevPress) * alpha;
        this.applyVisual(visual);
    }
}

export { PressurePlate };