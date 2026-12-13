import * as THREE from 'three';

const DEVICE_STORAGE_KEY = 'replay-game-device';
const GAMEPAD_DEADZONE = 0.15;

function applyDeadzone(x, y, deadzone = GAMEPAD_DEADZONE) {
    const len = Math.hypot(x, y);
    if (len <= deadzone) return { x: 0, y: 0 };
    const scale = Math.min((len - deadzone) / (1 - deadzone), 1) / len;
    return { x: x * scale, y: y * scale };
}

class InputHandler {
    constructor(game) {
        this.game = game;
        this.canvas = game.renderer.domElement;
        this.device = localStorage.getItem(DEVICE_STORAGE_KEY) === 'gamepad' ? 'gamepad' : 'keyboard';
        this.held = new Set();     // 当前按住的键
        this.pressed = new Set();  // 按下过但还没被消费的键
        this.gpHeld = new Set();   // 当前按住的手柄按键（用于边沿检测）
        this.gpMove = { f: 0, r: 0 };
        this.mouseDx = 0;
        this.mouseDy = 0;
        window.addEventListener('keydown', e => {
            if (this.device !== 'keyboard') return;
            if (e.code === 'Tab') e.preventDefault();
            // e.repeat 是按住不放时系统自动重复的事件，不算新的一次按下
            if (!e.repeat) this.pressed.add(e.code);
            this.held.add(e.code);
        });
        window.addEventListener('keyup', e => this.held.delete(e.code));
        // 切出窗口时收不到 keyup，不清空的话角色会一直走
        window.addEventListener('blur', () => this.held.clear());
        // 仅键鼠模式下点击画布锁定光标
        this.canvas.addEventListener('click', () => {
            if (this.device === 'keyboard') this.canvas.requestPointerLock();
        });
        document.addEventListener('mousemove', e => {
            if (this.device !== 'keyboard') return;
            if (document.pointerLockElement !== this.canvas) return;
            this.mouseDx += e.movementX;
            this.mouseDy += e.movementY;
        });
    }

    setDevice(device) {
        this.device = device === 'gamepad' ? 'gamepad' : 'keyboard';
        try { localStorage.setItem(DEVICE_STORAGE_KEY, this.device); } catch { }
        this.gpHeld.clear();
        this.reset();
        if (this.device !== 'keyboard' && document.pointerLockElement === this.canvas) {
            document.exitPointerLock();
        }
    }

    isHeld(code) { return this.held.has(code); }

    getMove() {
        if (this.device === 'gamepad') {
            let { f, r } = this.gpMove;
            const len = Math.hypot(f, r);
            if (len > 1) { f /= len; r /= len; }
            return { f, r };
        }
        let f = (this.isHeld('KeyW') ? 1 : 0) - (this.isHeld('KeyS') ? 1 : 0);
        let r = (this.isHeld('KeyD') ? 1 : 0) - (this.isHeld('KeyA') ? 1 : 0);
        const len = Math.hypot(f, r);
        if (len > 1) { f /= len; r /= len; }
        return { f, r };
    }

    checkGpEdge(id, active, release = active) {
        if (active && !this.gpHeld.has(id)) {
            this.gpHeld.add(id);
            return true;
        }
        if (!release && this.gpHeld.has(id)) {
            this.gpHeld.delete(id);
        }
        return false;
    }

    pollGamepad(frameDt = 0) {
        this.gpMove.f = 0;
        this.gpMove.r = 0;
        if (this.device !== 'gamepad' || !navigator.getGamepads) return;

        for (const gp of navigator.getGamepads()) {
            if (!gp) continue;

            const just = {};
            for (const b of [0, 1, 2, 3, 9, 12, 13, 14, 15]) {
                just[b] = this.checkGpEdge(`${gp.index}:b:${b}`, Boolean(gp.buttons[b]?.pressed));
            }
            const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
            const stickL = this.checkGpEdge(`${gp.index}:axL`, ax < -0.55, ax < -0.35);
            const stickR = this.checkGpEdge(`${gp.index}:axR`, ax > 0.55, ax > 0.35);
            const stickU = this.checkGpEdge(`${gp.index}:axU`, ay < -0.55, ay < -0.35);
            const stickD = this.checkGpEdge(`${gp.index}:axD`, ay > 0.55, ay > 0.35);

            if (just[9]) this.pressed.add('KeyP');

            if (this.game.state === 'playing') {
                if (just[0]) this.pressed.add('KeyF');
                if (just[1]) this.pressed.add('KeyE');
                if (just[2]) this.pressed.add('KeyR');
                if (just[3]) this.pressed.add('KeyT');

                const ls = applyDeadzone(ax, ay);
                const df = (gp.buttons[12]?.pressed ? 1 : 0) - (gp.buttons[13]?.pressed ? 1 : 0);
                const dr = (gp.buttons[15]?.pressed ? 1 : 0) - (gp.buttons[14]?.pressed ? 1 : 0);
                this.gpMove.f += -ls.y + df;
                this.gpMove.r += ls.x + dr;

                const rs = applyDeadzone(gp.axes[2] ?? 0, gp.axes[3] ?? 0);
                this.mouseDx += rs.x * 1300 * frameDt;
                this.mouseDy += rs.y * 900 * frameDt;
            } else if (this.game.UI) {
                if (just[12] || stickU) this.game.UI.moveSelection(0, -1);
                if (just[13] || stickD) this.game.UI.moveSelection(0, 1);
                if (just[14] || stickL) this.game.UI.moveSelection(-1, 0);
                if (just[15] || stickR) this.game.UI.moveSelection(1, 0);
                if (just[0]) this.game.UI.confirmSelection();
                else if (just[1]) this.game.UI.cancelSelection();
            }
        }
    }

    consume(code) {
        const had = this.pressed.has(code);
        this.pressed.delete(code);
        return had;
    }

    consumeCode(frameDt = 0) {
        if (this.game.UI && this.game.state === 'settings') {
            this.game.UI.refreshGamepadStatus();
        }
        this.pollGamepad(frameDt);
        if (this.consume('KeyP')) {
            if (this.game.state == 'playing') {
                this.game.setState('paused');
            } else if (this.game.state == 'paused') {
                this.game.setState('playing');
            }
        }
        // if (this.consume('KeyO')) {
        //     this.game.UI.actions.win(); // 直接通关，仅供测试
        // }
        // if (this.consume('KeyK')) {
        //     this.game.UI.actions.lose(); // 直接失败，仅供测试
        // }
        if (this.consume('KeyT')) {
            if (this.game.state == 'playing') {
                if (this.game.levelManager.recording == false) {
                    this.game.levelManager.cancelLastRound();
                }
                else { // this.game.levelManager.recording == true;
                    this.game.levelManager.retryThisRound();
                }
            }
        }
        if (this.consume('KeyR')) {
            if (this.game.state == 'playing') {
                this.game.levelManager.startRound();
            }
        }
        if (this.consume('KeyE')) {
            if (this.game.state == 'playing') {
                this.game.levelManager.endRound();
            }
        }
        if (this.consume('KeyF')) {
            if (this.game.state === 'playing') {
                this.game.levelManager.interactWithDoorAndKey();
            }
        }
    }

    takeMouseDelta() {
        const d = { x: this.mouseDx, y: this.mouseDy };
        this.mouseDx = this.mouseDy = 0;
        return d;
    }

    reset() {
        this.held.clear();
        this.pressed.clear();
        this.gpMove.f = 0;
        this.gpMove.r = 0;
        this.mouseDx = this.mouseDy = 0;
    }
}

export { InputHandler };
