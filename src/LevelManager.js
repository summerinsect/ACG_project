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
        this.nearLockedKeyDoor = false;
        this.celebrating = false;
        this.celebrateTimer = 0;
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
        this.refreshHud();
        this.game.followCamera.reset(this.player.target, this.player.state.facing);
    }

    refreshHud() {
        const remainingTicks = this.recording
            ? Math.max(0, this.maxRoundTime * 60 - this.tickCount)
            : this.maxRoundTime * 60;
        this.game.UI.updateHud({
            levelName: this.levelName,
            round: this.round,
            totalRounds: this.maxAgent + 1,
            recording: this.recording,
            remainingSec: remainingTicks / 60,
            keyCount: this.player.keyCount,
            hasKeys: this.keyInfo.length > 0,
            canPickKey: Boolean(this.canPickSomeKey),
            canOpenDoor: Boolean(this.canOpenSomeDoor),
            nearLockedKeyDoor: Boolean(this.nearLockedKeyDoor),
            pointerLocked: this.game.inputHandler.isPointerLocked,
        });
    }

    tick() {
        if (this.recording) {
            this.tickCount++;
            if (this.tickCount > this.maxRoundTime * 60) {
                this.endRound();
                return;
            }
            this.player.tick();
            this.canPickSomeKey = this.canOpenSomeDoor = this.nearLockedKeyDoor = false;
            this.doors.forEach(door => { door.tick(); });
            this.agents.forEach(agent => { agent.tick(); });
            this.pressurePlates.forEach(pressurePlate => { pressurePlate.tick(); });
            this.keys.forEach(key => { key.tick(true); });
            this.refreshHud();
            this.winCheck();
        } else {
            this.keys.forEach(key => { key.tick(false); });
        }
    }

    update(alpha) {
        this.keys.forEach(key => { key.update(alpha); });
        if (!this.recording) return;
        this.pressurePlates.forEach(pressurePlate => { pressurePlate.update(alpha); });
        this.player.update(alpha);
        this.doors.forEach(door => { door.update(alpha); });
        this.agents.forEach(agent => { agent.update(alpha); });
    }

    updateVisuals(frameDt) {
        if (this.endPointSign) {
            this.endPointSign.update(frameDt);
        }
        if (this.celebrating) {
            this.celebrateTimer -= frameDt;
            if (this.celebrateTimer <= 0) {
                this.celebrating = false;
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
    }

    getGroundHeight(x, z) {
        let height = 0;
        for (const plate of this.pressurePlates) {
            const h = plate.getSurfaceHeight(x, z);
            if (h > height) height = h;
        }
        if (this.endPointSign) {
            const h = this.endPointSign.getSurfaceHeight(x, z);
            if (h > height) height = h;
        }
        return height;
    }


    prepareRound(round) {
        if (this.recordedStates.length < round) {
            // 不管如何进入这一轮，都必须有足够的录像
            console.error(`invalid round ${round}, only ${this.recordedStates.length} recorded states available`);
        }
        this.round = round;
        this.round = round;
        // this.setHudTextWhenPreparing();
        this.recording = false;
        this.celebrating = false;
        this.celebrateTimer = 0;
        this.tickCount = 0;
        this.game.vfx?.clearWinCelebration();
        this.endPointSign?.resetCelebration();
        this.canPickSomeKey = false;
        this.canOpenSomeDoor = false;
        this.nearLockedKeyDoor = false;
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
        this.refreshHud();
    }

    resetLevel() {
        this.prepareRound(0);
    }

    retryThisRound(force = false) {
        if (this.celebrating || (!this.recording && !force)) return;
        this.game.audio.playSfx('roundRewind');
        this.game.vfx?.triggerRewind();
        this.recording = false;
        this.prepareRound(this.round);
    }

    cancelLastRound() {
        if (this.celebrating || this.recording == true || this.round <= 0) return;
        this.game.audio.playSfx('roundRewind');
        this.game.vfx?.triggerRewind();
        this.recording = true;
        this.prepareRound(this.round - 1);
    }

    startRound() {
        if (this.celebrating || this.recording) return;
        this.game.audio.playSfx('roundStart');
        this.recording = true;
        for (let i = 0; i < this.round; i++) {
            this.agents[i].valid = true;
        }
        this.refreshHud();
    }

    endRound() {
        if (this.celebrating || !this.recording) return;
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
        if (this.celebrating) return;
        const playerPos = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
        const targetPos = new THREE.Vector3(this.endPoint.x + this.platformInfo[this.endPoint.i].x, 0, this.endPoint.z + this.platformInfo[this.endPoint.i].z);
        const dist = Math.hypot(playerPos.x - targetPos.x, playerPos.z - targetPos.z);
        if (dist < 0.3) {
            // 触发约 1.15 秒烟花庆贺演出，演出结束后再弹出通关界面
            this.celebrating = true;
            this.celebrateTimer = 1.15;
            this.recording = false;
            this.endPointSign?.startCelebration();
            this.game.vfx?.triggerWinCelebration(targetPos);
            this.game.audio.playSfx('firework');
            this.game.followCamera.addShake(0.22, { tag: 'celebrate', cooldownMs: 500 });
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