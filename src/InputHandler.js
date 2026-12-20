import { CONTROLS } from './Controls.js';

const GAMEPAD_DEADZONE = 0.15;
const MOUSE_WAKE_THRESHOLD = 6;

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
        this.device = 'keyboard';
        this.held = new Set();     // 当前按住的键
        this.pressed = new Set();  // 按下过但还没被消费的键
        this.gpHeld = new Set();   // 当前按住的手柄按键（用于边沿检测）
        this.gpMove = { f: 0, r: 0 };
        this.mouseDx = 0;
        this.mouseDy = 0;
        this.zoomDelta = 0;
        this.isPointerLocked = false;
        this.wasPointerLocked = false;

        window.addEventListener('keydown', e => {
            this.switchDevice('keyboard');
            if (e.code === 'Tab' || (e.code === 'Space' && this.game.state === 'playing')) {
                e.preventDefault();
            }
            if (!e.repeat) this.pressed.add(e.code);
            this.held.add(e.code);
        });
        window.addEventListener('keyup', e => this.held.delete(e.code));
        window.addEventListener('blur', () => this.held.clear());
        window.addEventListener('mousedown', () => this.switchDevice('keyboard'));

        this.canvas.addEventListener('click', () => {
            if (this.device === 'keyboard' && this.game.state === 'playing') {
                this.requestPointerLock();
            }
        });
        document.addEventListener('pointerlockchange', () => {
            const locked = document.pointerLockElement === this.canvas;
            const justUnlocked = this.wasPointerLocked && !locked;
            this.isPointerLocked = locked;
            this.wasPointerLocked = locked;

            // 鼠标锁定状态下按 Esc 会先退出锁定，此时自动进入暂停
            if (justUnlocked && this.device === 'keyboard' && this.game.state === 'playing') {
                this.game.setState('paused');
                return;
            }
            if (this.game.state === 'playing' && this.game.levelManager) {
                this.game.levelManager.refreshHud();
            }
        });
        document.addEventListener('mousemove', e => {
            if (this.device !== 'keyboard') {
                if (Math.hypot(e.movementX, e.movementY) >= MOUSE_WAKE_THRESHOLD) {
                    this.switchDevice('keyboard');
                }
                return;
            }
            if (document.pointerLockElement !== this.canvas) return;
            this.mouseDx += e.movementX;
            this.mouseDy += e.movementY;
        });
        window.addEventListener('wheel', e => {
            if (this.game.state !== 'playing') return;
            e.preventDefault();
            this.switchDevice('keyboard');
            this.zoomDelta += Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.012;
        }, { passive: false });
    }

    requestPointerLock() {
        if (this.device !== 'keyboard' || this.game.state !== 'playing') return;
        if (document.pointerLockElement === this.canvas) return;
        try {
            const res = this.canvas.requestPointerLock?.();
            if (res && typeof res.catch === 'function') res.catch(() => { });
        } catch { }
    }

    exitPointerLock() {
        this.wasPointerLocked = false;
        if (document.pointerLockElement === this.canvas) {
            document.exitPointerLock();
        }
    }

    switchDevice(next) {
        const target = next === 'gamepad' ? 'gamepad' : 'keyboard';
        if (this.device === target) return;
        this.device = target;
        if (target === 'gamepad') {
            this.held.clear();
            this.exitPointerLock();
        } else {
            this.gpMove.f = 0;
            this.gpMove.r = 0;
        }
        this.game.onDeviceChange(target);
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
        if (!navigator.getGamepads) return;

        for (const gp of navigator.getGamepads()) {
            if (!gp) continue;

            const just = {};
            let anyButtonPressed = false;
            for (const b of [0, 1, 2, 3, 9, 12, 13, 14, 15]) {
                const pressed = Boolean(gp.buttons[b]?.pressed);
                if (pressed) anyButtonPressed = true;
                just[b] = this.checkGpEdge(`${gp.index}:b:${b}`, pressed);
            }
            const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
            const rx = gp.axes[2] ?? 0, ry = gp.axes[3] ?? 0;
            const stickL = this.checkGpEdge(`${gp.index}:axL`, ax < -0.55, ax < -0.35);
            const stickR = this.checkGpEdge(`${gp.index}:axR`, ax > 0.55, ax > 0.35);
            const stickU = this.checkGpEdge(`${gp.index}:axU`, ay < -0.55, ay < -0.35);
            const stickD = this.checkGpEdge(`${gp.index}:axD`, ay > 0.55, ay > 0.35);

            const hasStick = Math.hypot(ax, ay) > 0.25 || Math.hypot(rx, ry) > 0.25;
            const wasKeyboard = this.device !== 'gamepad';
            if (anyButtonPressed || hasStick) {
                this.switchDevice('gamepad');
                if (wasKeyboard && this.game.state !== 'playing') continue;
            }
            if (this.device !== 'gamepad') continue;

            if (just[CONTROLS.pause.gpButton] && (this.game.state === 'playing' || this.game.state === 'paused')) {
                this.pressed.add(CONTROLS.pause.code);
            }

            if (this.game.state === 'playing') {
                if (just[CONTROLS.primary.gpButton]) this.pressed.add(CONTROLS.primary.code);
                if (just[CONTROLS.endRound.gpButton]) this.pressed.add(CONTROLS.endRound.code);
                if (just[CONTROLS.rewind.gpButton]) this.pressed.add(CONTROLS.rewind.code);

                const ls = applyDeadzone(ax, ay);
                const df = (gp.buttons[12]?.pressed ? 1 : 0) - (gp.buttons[13]?.pressed ? 1 : 0);
                const dr = (gp.buttons[15]?.pressed ? 1 : 0) - (gp.buttons[14]?.pressed ? 1 : 0);
                this.gpMove.f += -ls.y + df;
                this.gpMove.r += ls.x + dr;

                const rs = applyDeadzone(rx, ry);
                this.mouseDx += rs.x * 1300 * frameDt;
                this.mouseDy += rs.y * 900 * frameDt;

                const zoomOut = gp.buttons[4]?.pressed ? 1 : 0; // LB
                const zoomIn = gp.buttons[5]?.pressed ? 1 : 0;  // RB
                if (zoomOut || zoomIn) {
                    this.zoomDelta += (zoomOut - zoomIn) * 14 * frameDt;
                }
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
        this.pollGamepad(frameDt);

        if (this.consume(CONTROLS.pause.code)) {
            if (this.game.state === 'playing') {
                this.game.setState('paused');
            } else if (this.game.state === 'paused') {
                this.game.UI.actions.resume();
            } else if (this.game.state === 'settings') {
                this.game.UI.actions.backFromSettings();
            } else if (this.game.state === 'levelSelect' || this.game.state === 'guide') {
                this.game.UI.actions.backToMenu();
            }
        }
        if (this.consume(CONTROLS.primary.code)) {
            if (this.game.state === 'playing' && !this.game.levelManager?.isInputLocked()) {
                if (!this.game.levelManager.recording) {
                    this.game.levelManager.startRound();
                } else {
                    this.game.levelManager.interactWithDoorAndKey();
                }
            }
        }
        if (this.consume(CONTROLS.endRound.code)) {
            if (this.game.state === 'playing' && !this.game.levelManager?.isInputLocked() && this.game.levelManager.recording) {
                this.game.levelManager.endRound();
            }
        }
        if (this.consume(CONTROLS.rewind.code)) {
            if (this.game.state === 'playing' && !this.game.levelManager?.isInputLocked()) {
                if (!this.game.levelManager.recording) {
                    this.game.levelManager.cancelLastRound();
                } else {
                    this.game.levelManager.retryThisRound();
                }
            }
        }
    }

    takeMouseDelta() {
        const d = { x: this.mouseDx, y: this.mouseDy };
        this.mouseDx = this.mouseDy = 0;
        return d;
    }

    takeZoomDelta() {
        const z = this.zoomDelta;
        this.zoomDelta = 0;
        return z;
    }

    reset() {
        this.held.clear();
        this.pressed.clear();
        this.gpMove.f = 0;
        this.gpMove.r = 0;
        this.mouseDx = this.mouseDy = 0;
        this.zoomDelta = 0;
    }
}

export { InputHandler };
