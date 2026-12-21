import * as THREE from 'three';
import { Platform } from './Platform.js'
import { Road } from './Road.js'
import { Door } from './Door.js'
import { PressurePlate } from './PressurePlate.js'
import { Key } from './Key.js'
import { Player } from './Player.js'
import { Agent } from './Agent.js'
import { EndPointSign } from './EndPointSign.js'

const UNUSED_PLATFORM_Y = -1.25;
const INTRO_HIDE_Y = -2.65;
const INTRO_DURATION = 1.75;
const ROUND_FADE_OUT = 0.22;
const ROUND_FADE_HOLD = 0.08;
const ROUND_FADE_IN = 0.28;

function easeOutBack(t, s = 1.35) {
    const c = t - 1;
    return 1 + (s + 1) * c * c * c + s * c * c;
}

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
        this.entering = false;
        this.introAnim = null;
        this.roundTransition = null;
    }

    isInputLocked() {
        return this.entering || this.celebrating || Boolean(this.roundTransition);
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

    initLevel(playIntro = true, fromMenu = false) {
        this.loadLevelData(this.levelId);

        // 标记参与道路、起点、终点、机关或钥匙的平台；其余空平台降低高度形成层次
        const usedPlatforms = new Set();
        this.roadInfo.forEach(info => {
            usedPlatforms.add(info.u);
            usedPlatforms.add(info.v);
        });
        this.startPoint.forEach(sp => usedPlatforms.add(sp.i));
        usedPlatforms.add(this.endPoint.i);
        this.pressurePlateInfo.forEach(pp => usedPlatforms.add(pp.i));
        this.keyInfo.forEach(k => usedPlatforms.add(k.i));

        this.platformInfo.forEach((info, index) => {
            const used = usedPlatforms.has(index);
            const platform = new Platform(this, index, {
                used,
                restY: used ? 0 : UNUSED_PLATFORM_Y,
            });
            this.platforms.push(platform);
        });

        const roadEndpoints = [];
        this.roadInfo.forEach((info, index) => {
            if (info.c == 1) {
                const road = new Road(this, index, 0);
                this.roads.push(road);
                roadEndpoints.push({ u: info.u, v: info.v });
            }
            else if (info.c == 2) {
                const r1 = new Road(this, index, -1);
                const r2 = new Road(this, index, 1);
                this.roads.push(r1, r2);
                roadEndpoints.push({ u: info.u, v: info.v }, { u: info.u, v: info.v });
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

        if (playIntro) {
            this.startIntroAnimation(roadEndpoints);
            this.game.followCamera.startIntro(this.player.target, this.player.state.facing, INTRO_DURATION, fromMenu);
        } else {
            this.entering = false;
            this.introAnim = null;
            this.game.followCamera.reset(this.player.target, this.player.state.facing);
        }
        this.refreshHud();
    }

    startIntroAnimation(roadEndpoints) {
        const startPlatIdx = this.startPoint[0].i;
        const sp = this.platformInfo[startPlatIdx];
        const rises = [];
        const pops = [];

        const platDelays = this.platforms.map((platform, idx) => {
            const p = this.platformInfo[idx];
            const gridDist = Math.hypot(p.x - sp.x, p.z - sp.z) / 7;
            const delay = 0.18 + gridDist * 0.10;
            platform.mesh.position.y = INTRO_HIDE_Y;
            platform.mesh.visible = false;
            rises.push({
                obj: platform.mesh,
                startY: INTRO_HIDE_Y,
                endY: platform.restY,
                delay,
                duration: 0.48,
                overshoot: platform.used ? 1.35 : 1.15,
            });
            return delay;
        });

        const roadDelays = this.roads.map((road, idx) => {
            const ep = roadEndpoints[idx];
            const delay = Math.max(platDelays[ep.u], platDelays[ep.v]) + 0.14;
            road.mesh.position.y = INTRO_HIDE_Y;
            road.mesh.visible = false;
            rises.push({
                obj: road.mesh,
                startY: INTRO_HIDE_Y,
                endY: 0,
                delay,
                duration: 0.44,
                overshoot: 1.15,
            });
            return delay;
        });

        const registerPop = (obj, delay, duration = 0.30) => {
            const baseScale = obj.scale.x;
            obj.scale.setScalar(0.001);
            obj.visible = false;
            pops.push({ obj, baseScale, delay, duration });
        };

        this.doors.forEach((door, idx) => {
            const roadIdx = this.doorInfo[idx].i;
            registerPop(door.mesh, (roadDelays[roadIdx] ?? 0.3) + 0.30, 0.30);
        });
        this.pressurePlates.forEach((plate, idx) => {
            const platIdx = this.pressurePlateInfo[idx].i;
            registerPop(plate.mesh, (platDelays[platIdx] ?? 0.2) + 0.34, 0.30);
        });
        this.keys.forEach((key, idx) => {
            const platIdx = this.keyInfo[idx].i;
            registerPop(key.root, (platDelays[platIdx] ?? 0.2) + 0.38, 0.32);
        });
        if (this.endPointSign) {
            registerPop(this.endPointSign.root, (platDelays[this.endPoint.i] ?? 0.2) + 0.38, 0.34);
        }
        registerPop(this.player.root, platDelays[startPlatIdx] + 0.42, 0.34);

        this.entering = true;
        this.introAnim = { elapsed: 0, duration: INTRO_DURATION, rises, pops };
    }

    updateIntroAnimation(frameDt) {
        const anim = this.introAnim;
        if (!anim) return;
        anim.elapsed = Math.min(anim.duration, anim.elapsed + frameDt);
        const now = anim.elapsed;

        for (const item of anim.rises) {
            if (now < item.delay) continue;
            item.obj.visible = true;
            const t = Math.min(1, (now - item.delay) / item.duration);
            const eased = easeOutBack(t, item.overshoot);
            item.obj.position.y = item.startY + (item.endY - item.startY) * eased;
        }

        for (const item of anim.pops) {
            if (now < item.delay) continue;
            item.obj.visible = true;
            const t = Math.min(1, (now - item.delay) / item.duration);
            const s = Math.max(0.001, easeOutBack(t, 1.5)) * item.baseScale;
            item.obj.scale.setScalar(s);
        }

        if (now >= anim.duration) {
            for (const item of anim.rises) {
                item.obj.visible = true;
                item.obj.position.y = item.endY;
            }
            for (const item of anim.pops) {
                item.obj.visible = true;
                item.obj.scale.setScalar(item.baseScale);
            }
            this.entering = false;
            this.introAnim = null;
            this.game.inputHandler.reset();
            this.refreshHud();
        }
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
            entering: this.entering || Boolean(this.roundTransition),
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
            this.agents.forEach(agent => { agent.tick(); });
            this.doors.forEach(door => { door.tick(); });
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
        if (this.entering) {
            this.updateIntroAnimation(frameDt);
        }
        if (this.roundTransition) {
            this.updateRoundTransition(frameDt);
        }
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

    startRoundTransition(nextRound) {
        this.roundTransition = {
            elapsed: 0,
            nextRound,
            switched: false,
        };
        this.game.UI.setRoundFade(0);
        this.refreshHud();
    }

    updateRoundTransition(frameDt) {
        const tr = this.roundTransition;
        if (!tr) return;
        tr.elapsed += frameDt;
        const t = tr.elapsed;

        if (t < ROUND_FADE_OUT) {
            const u = t / ROUND_FADE_OUT;
            this.game.UI.setRoundFade(u * u * (3 - 2 * u));
            return;
        }

        if (!tr.switched) {
            tr.switched = true;
            this.game.UI.setRoundFade(1);
            this.prepareRound(tr.nextRound);
            this.game.inputHandler.reset();
        }

        if (t < ROUND_FADE_OUT + ROUND_FADE_HOLD) {
            this.game.UI.setRoundFade(1);
            return;
        }

        const fadeInElapsed = t - (ROUND_FADE_OUT + ROUND_FADE_HOLD);
        if (fadeInElapsed < ROUND_FADE_IN) {
            const u = 1 - fadeInElapsed / ROUND_FADE_IN;
            this.game.UI.setRoundFade(u * u * (3 - 2 * u));
            return;
        }

        this.game.UI.setRoundFade(0);
        this.roundTransition = null;
        this.refreshHud();
    }

    retryThisRound(force = false) {
        if (this.isInputLocked() || (!this.recording && !force)) return;
        this.game.audio.playSfx('roundRewind');
        this.game.vfx?.triggerRewind();
        this.recording = false;
        this.prepareRound(this.round);
    }

    cancelLastRound() {
        if (this.isInputLocked() || this.recording == true || this.round <= 0) return;
        this.game.audio.playSfx('roundRewind');
        this.game.vfx?.triggerRewind();
        this.recording = true;
        this.prepareRound(this.round - 1);
    }

    startRound() {
        if (this.isInputLocked() || this.recording) return;
        this.game.audio.playSfx('roundStart');
        this.recording = true;
        for (let i = 0; i < this.round; i++) {
            this.agents[i].valid = true;
        }
        this.refreshHud();
    }

    endRound() {
        if (this.isInputLocked() || !this.recording) return;
        this.recording = false;
        this.recordedStates.push(this.statesThisRound);
        if (this.round == this.maxAgent) {
            this.game.UI.actions.lose();
            return;
        }
        this.game.audio.playSfx('roundEnd');
        this.startRoundTransition(this.round + 1);
    }

    winCheck() {
        if (this.celebrating) return;
        const playerPos = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
        const targetPos = new THREE.Vector3(this.endPoint.x + this.platformInfo[this.endPoint.i].x, 0, this.endPoint.z + this.platformInfo[this.endPoint.i].z);
        const dist = Math.hypot(playerPos.x - targetPos.x, playerPos.z - targetPos.z);
        if (dist < 0.5) {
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
        this.doors.forEach(door => { valid &= door.valid(pos); });
        return valid;
    }

    doorPlayerCollision(player) {
        this.doors.forEach(door => { door.doorPlayerCollision(player);});
    }

    doorOpen(index, state) {
        this.doors.forEach(door => {
            if (door.pressurePlateIndex == index) {
                door.setOpening(state);
            }
        });
    }

    interactWithDoorAndKey() {
        this.doors.forEach(door => { door.openWithKeyByPlayer(); });
        this.keys.forEach(key => { key.pickUpByPlayer(); });
    }
}

export { LevelManager }; 