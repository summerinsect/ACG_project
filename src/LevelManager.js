import * as THREE from 'three';
import { Platform } from './Platform.js'
import { Road } from './Road.js'
import { Door } from './Door.js'
import { PressurePlate } from './PressurePlate.js'
import { Key } from './Key.js'
import { Player } from './Player.js'
import { Agent } from './Agent.js'
import { EndPointSign } from './EndPointSign.js'

class LevelManager {
    constructor(game, levelId) {
        this.game = game;
        this.levelId = levelId;
        this.levelRoot = new THREE.Group();
        this.game.scene.add(this.levelRoot);
        this.platforms = [];
        this.roads = [];
        this.doors = [];
        this.pressurePlates = [];
        this.keys = [];
        this.agents = [];
        this.recording = false;
        this.recordedStates = [];
        this.statesThisRound = {
            playerStates: [],
            openDoor: [],
            pickUpKey: [],
        };
        this.round = 0;
        this.tickCount = 0; // 本轮录制开始以来的时间
        this.canPickSomeKey = false;
        this.canOpenSomeDoor = false;
    }

    loadLevelData(levelId) {
        this.levelData = this.game.levels[levelId].data;
        this.levelName = this.levelData.levelName;
        this.maxAgent = this.levelData.maxAgent;
        this.maxRoundTime = this.levelData.maxRoundTime;
        this.platformInfo = this.levelData.platformInfo;
        this.roadInfo = this.levelData.roadInfo;
        this.doorInfo = this.levelData.doorInfo;
        this.pressurePlateInfo = this.levelData.pressurePlateInfo;
        this.keyInfo = this.levelData.keyInfo;
        this.startPoint = this.levelData.startPoint;
        this.endPoint = this.levelData.endPoint;
    }

    initLevel() {
        this.loadLevelData(this.levelId);
        this.platformInfo.forEach((info, index) => {
            const platform = new Platform(this, index);
            this.platforms.push(platform);
        });
        this.roadInfo.forEach((info, index) => {
            if (info.c == 1) {
                const road = new Road(this, index, 0);
                this.roads.push(road);
            }
            else if (info.c == 2) {
                const r1 = new Road(this, index, -1);
                const r2 = new Road(this, index, 1);
                this.roads.push(r1, r2);
            }
            else {
                console.error(`Road ${index} has invalid c value: ${info.c}`);
            }
        });
        this.endPointSign = new EndPointSign(this);
        this.player = new Player(this);
        this.doorInfo.forEach((info, index) => {
            const door = new Door(this, index);
            this.doors.push(door);
        });
        this.pressurePlateInfo.forEach((info, index) => {
            const pressurePlate = new PressurePlate(this, index);
            this.pressurePlates.push(pressurePlate);
        });
        this.keyInfo.forEach((info, index) => {
            const key = new Key(this, index);
            this.keys.push(key);
        });
        for (let i = 0; i < this.maxAgent; i++) {
            const agent = new Agent(this, i);
            this.agents.push(agent);
        }
        this.setHudTextWhenPreparing();
        this.game.followCamera.reset(this.player.target, this.player.state.facing);
    }

    setHudTextWhenPreparing() {
        const isGp = this.game.inputHandler.device === 'gamepad';
        this.game.UI.setHudText(isGp
            ? "按 X 开始本回合\n按 Y 撤销上一回合\n按 Start 暂停\n"
            : "按 R 开始本回合\n按 T 撤销上一回合\n"
        );
    }

    setHudTextWhenRecording() {
        const remainingTime = this.maxRoundTime * 60 - this.tickCount;
        const isGp = this.game.inputHandler.device === 'gamepad';
        let text = `${Math.floor(remainingTime / 60)}:${Math.floor(remainingTime % 60 / 60 * 100)}\n`;
        if (isGp) {
            text += '左摇杆/十字键 移动\n右摇杆 移动视角\n按 Start 暂停\n按 B 结束本回合\n按 Y 重试本回合\n';
            if (this.canPickSomeKey) text += '按 A 拾取钥匙\n';
            if (this.canOpenSomeDoor) text += '按 A 开门\n';
        } else {
            text += 'W A S D 移动\n按 P 暂停\n按 E 结束本回合\n按 T 重试本回合\n';
            if (this.canPickSomeKey) text += '按 F 拾取钥匙\n';
            if (this.canOpenSomeDoor) text += '按 F 开门\n';
        }
        this.game.UI.setHudText(text);
    }

    refreshHud() {
        if (this.recording) this.setHudTextWhenRecording();
        else this.setHudTextWhenPreparing();
    }

    tick() {
        if (this.recording) {
            this.tickCount++;
            if (this.tickCount > this.maxRoundTime * 60) {
                this.endRound();
                return;
            }
            this.player.tick();
            this.canPickSomeKey = this.canOpenSomeDoor = false;
            this.doors.forEach(door => { door.tick(); });
            this.agents.forEach(agent => { agent.tick(); });
            this.pressurePlates.forEach(pressurePlate => { pressurePlate.tick(); });
            this.keys.forEach(key => { key.tick(); });
            this.setHudTextWhenRecording();
            this.winCheck();
        }
    }

    update(alpha) {
        if (!this.recording) return;
        this.pressurePlates.forEach(pressurePlate => { pressurePlate.update(alpha); });
        this.player.update(alpha);
        this.doors.forEach(door => { door.update(alpha); });
        this.agents.forEach(agent => { agent.update(alpha); });
        this.keys.forEach(key => { key.update(alpha); });
    }

    getGroundHeight(x, z) {
        let height = 0;
        for (const plate of this.pressurePlates) {
            const h = plate.getSurfaceHeight(x, z);
            if (h > height) height = h;
        }
        return height;
    }


    prepareRound(round) {
        if (this.recordedStates.length < round) {
            // 不管如何进入这一轮，都必须有足够的录像
            console.error(`invalid round ${round}, only ${this.recordedStates.length} recorded states available`);
        }
        this.setHudTextWhenPreparing();
        this.round = round;
        this.recording = false;
        this.tickCount = 0;
        this.statesThisRound = {
            playerStates: [],
            openDoor: [],
            pickUpKey: [],
        };
        while (this.recordedStates.length > this.round) {
            this.recordedStates.pop();
        }
        // 设置场景中所有物体的静态状态（先重置压力板高度，再归位玩家与分身）
        this.pressurePlates.forEach(pressurePlate => { pressurePlate.prepareRound(); });
        this.player.prepareRound();
        this.game.followCamera.reset(this.player.target, this.player.state.facing);
        this.doors.forEach(door => { door.prepareRound(); });
        this.keys.forEach(key => { key.prepareRound(); });
        this.agents.forEach(agent => { agent.prepareRound(); });
        // 设置 agent 的录像
        for (let i = 0; i < this.round; i++) {
            this.agents[i].setStates(this.recordedStates[i]);
        }
    }

    resetLevel() {
        this.prepareRound(0);
    }

    retryThisRound(force = false) {
        if (!this.recording && !force) return;
        this.game.audio.playSfx('roundRewind');
        this.recording = false;
        this.prepareRound(this.round);
    }

    cancelLastRound() {
        if (this.recording == true || this.round <= 0) return;
        this.game.audio.playSfx('roundRewind');
        this.recording = true;
        this.prepareRound(this.round - 1);
    }

    startRound() {
        if (this.recording) return;
        this.game.audio.playSfx('roundStart');
        this.setHudTextWhenRecording();
        this.recording = true;
        for (let i = 0; i < this.round; i++) {
            this.agents[i].valid = true;
        }
    }

    endRound() {
        if (!this.recording) return;
        this.recording = false;
        this.recordedStates.push(this.statesThisRound);
        if (this.round == this.maxAgent) {
            this.game.UI.actions.lose();
            return;
        }
        this.game.audio.playSfx('roundEnd');
        this.prepareRound(this.round + 1);
    }

    winCheck() {
        const playerPos = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
        const targetPos = new THREE.Vector3(this.endPoint.x + this.platformInfo[this.endPoint.i].x, 0, this.endPoint.z + this.platformInfo[this.endPoint.i].z);
        const dist = Math.hypot(playerPos.x - targetPos.x, playerPos.z - targetPos.z);
        if (dist < 0.3) {
            // 获胜时保留视觉状态，但清空所有逻辑状态
            this.recording = false;
            this.round = 0;
            this.tickCount = 0;
            this.recordedStates = [];
            this.statesThisRound = {
                playerStates: [],
                openDoor: [],
                pickUpKey: [],
            };
            this.game.UI.actions.win();
        }
    }

    valid(pos) {
        let valid = false;
        this.platforms.forEach(platform => { valid |= platform.valid(pos); });
        this.roads.forEach(road => { valid |= road.valid(pos); });
        return valid;
    }

    doorPlayerCollision(player) {
        this.doors.forEach(door => { door.doorPlayerCollision(player);});
    }

    doorOpen(index, state) {
        this.doors.forEach(door => {
            if (door.pressurePlateIndex == index) {
                door.opening = state;
            }
        });
    }

    interactWithDoorAndKey() {
        this.doors.forEach(door => { door.openWithKeyByPlayer(); });
        this.keys.forEach(key => { key.pickUpByPlayer(); });
    }
}

export { LevelManager }; 