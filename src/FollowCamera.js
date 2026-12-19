import * as THREE from 'three';

const wrapAngle = a => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

const DEFAULT_FOV = 46;
const DEFAULT_PITCH = 0.28;
const DEFAULT_DISTANCE = 8.4;
const MIN_DISTANCE = 5.5;
const MAX_DISTANCE = 26;
const MIN_PITCH = 0.12;
const MAX_PITCH = 1.32;
const POS_DAMP = 9;
const ROT_DAMP = 22;
const DIST_DAMP = 10;
const MANUAL_COOLDOWN = 1.2;

// 移动微起伏与碰撞短促衰减震动参数（无 Roll 倾斜，避免第三人称晕船感）
const BOB_FREQ = 6.5;
const BOB_AMP_Y = 0.014;
const TRAUMA_DECAY = 4.2;
const SHAKE_MAX_OFFSET = 0.14;

// 主菜单/非游玩界面全景慢速环绕参数
const MENU_ORBIT_CENTER = new THREE.Vector3(0, 1.2, -3);
const MENU_ORBIT_RADIUS = 44;
const MENU_ORBIT_HEIGHT = 20;
const MENU_ORBIT_SPEED = 0.055;

class FollowCamera {
    constructor() {
        this.camera = new THREE.PerspectiveCamera(DEFAULT_FOV, window.innerWidth / window.innerHeight, 0.1, 260);
        this.yaw = 0;
        this.pitch = DEFAULT_PITCH;
        this.targetYaw = 0;
        this.targetPitch = DEFAULT_PITCH;
        this.distance = DEFAULT_DISTANCE;
        this.targetDistance = DEFAULT_DISTANCE;
        this.smoothTarget = new THREE.Vector3();
        this.lookTarget = new THREE.Vector3();
        this.prevTargetPos = new THREE.Vector3();
        this._right = new THREE.Vector3();
        this._up = new THREE.Vector3();
        this.initialized = false;
        this.manualCooldown = 0;
        this.mouseSensitivity = 0.0014;
        this.menuOrbitAngle = 0.15;

        this.bobPhase = 0;
        this.bobWeight = 0;
        this.trauma = 0;
        this.shakeTime = 0;
        this.shakeCooldowns = new Map();
    }

    resize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
    }

    addShake(amount, { tag = '', cooldownMs = 350 } = {}) {
        if (tag) {
            const now = performance.now();
            const prev = this.shakeCooldowns.get(tag) ?? -Infinity;
            if (now - prev < cooldownMs) return;
            this.shakeCooldowns.set(tag, now);
        }
        this.trauma = Math.min(1, this.trauma + amount);
    }

    updateMenuOrbit(frameDt) {
        this.menuOrbitAngle = wrapAngle(this.menuOrbitAngle + frameDt * MENU_ORBIT_SPEED);
        this.camera.position.set(
            MENU_ORBIT_CENTER.x + Math.sin(this.menuOrbitAngle) * MENU_ORBIT_RADIUS,
            MENU_ORBIT_HEIGHT,
            MENU_ORBIT_CENTER.z + Math.cos(this.menuOrbitAngle) * MENU_ORBIT_RADIUS,
        );
        this.camera.lookAt(MENU_ORBIT_CENTER);
    }

    reset(target, facing = Math.PI) {
        const behindYaw = wrapAngle(facing + Math.PI);
        this.yaw = behindYaw;
        this.targetYaw = behindYaw;
        this.pitch = DEFAULT_PITCH;
        this.targetPitch = DEFAULT_PITCH;
        this.distance = DEFAULT_DISTANCE;
        this.targetDistance = DEFAULT_DISTANCE;
        this.smoothTarget.copy(target);
        this.prevTargetPos.copy(target);
        this.initialized = true;
        this.manualCooldown = 0;
        this.bobWeight = 0;
        this.trauma = 0;
        this.applyTransform(0, 0);
    }

    getEffectiveDistance() {
        // 高俯角自动平滑拉远，确保 3x3 全平台布局能完整收入视野便于解谜规划
        const pitchT = THREE.MathUtils.clamp((this.pitch - DEFAULT_PITCH) / (MAX_PITCH - DEFAULT_PITCH), 0, 1);
        const pitchPullback = pitchT * pitchT * 16.5;
        return this.distance + pitchPullback;
    }

    applyTransform(offsetX = 0, offsetY = 0) {
        const cp = Math.cos(this.pitch);
        const dist = this.getEffectiveDistance();

        // 低俯仰角时轻微抬高注视点，让角色落在画面偏下位置，上半画面自然露出村落与星空
        const lowAngleT = 1 - THREE.MathUtils.clamp((this.pitch - MIN_PITCH) / (0.85 - MIN_PITCH), 0, 1);
        const lookLift = lowAngleT * 0.95;
        this.lookTarget.set(this.smoothTarget.x, this.smoothTarget.y + lookLift, this.smoothTarget.z);

        this.camera.position.set(
            this.lookTarget.x + dist * cp * Math.sin(this.yaw),
            this.lookTarget.y + dist * Math.sin(this.pitch),
            this.lookTarget.z + dist * cp * Math.cos(this.yaw),
        );
        this.camera.lookAt(this.lookTarget);

        if (offsetX !== 0 || offsetY !== 0) {
            this._right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
            this._up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
            this.camera.position.addScaledVector(this._right, offsetX);
            this.camera.position.addScaledVector(this._up, offsetY);
        }
    }

    update(frameDt, mouse, target, { facing = null, moveInput = { f: 0, r: 0 }, zoomDelta = 0 } = {}) {
        if (!this.initialized) {
            this.reset(target, facing ?? Math.PI);
            return;
        }

        if (Math.abs(zoomDelta) > 1e-4) {
            this.targetDistance = THREE.MathUtils.clamp(
                this.targetDistance + zoomDelta,
                MIN_DISTANCE,
                MAX_DISTANCE
            );
        }

        const hasManualInput = Math.abs(mouse.x) > 0.5 || Math.abs(mouse.y) > 0.5;
        if (hasManualInput) {
            this.targetYaw = wrapAngle(this.targetYaw - mouse.x * this.mouseSensitivity);
            this.targetPitch = THREE.MathUtils.clamp(
                this.targetPitch + mouse.y * this.mouseSensitivity,
                MIN_PITCH,
                MAX_PITCH
            );
            this.manualCooldown = MANUAL_COOLDOWN;
        } else if (this.manualCooldown > 0) {
            this.manualCooldown = Math.max(0, this.manualCooldown - frameDt);
        }

        const moveLen = Math.hypot(moveInput.f, moveInput.r);
        if (facing !== null && moveLen > 0.05 && this.manualCooldown <= 0 && moveInput.f > 0.1) {
            const behindYaw = wrapAngle(facing + Math.PI);
            const yawDiff = wrapAngle(behindYaw - this.targetYaw);
            this.targetYaw = wrapAngle(this.targetYaw + yawDiff * (1 - Math.exp(-frameDt * 0.9)));
        }

        const rotAlpha = 1 - Math.exp(-frameDt * ROT_DAMP);
        this.yaw = wrapAngle(this.yaw + wrapAngle(this.targetYaw - this.yaw) * rotAlpha);
        this.pitch += (this.targetPitch - this.pitch) * rotAlpha;

        const distAlpha = 1 - Math.exp(-frameDt * DIST_DAMP);
        this.distance += (this.targetDistance - this.distance) * distAlpha;

        const posAlpha = 1 - Math.exp(-frameDt * POS_DAMP);
        this.smoothTarget.lerp(target, posAlpha);

        // 1. 移动极轻垂直律动：仅在真实位移时生效，无左右摇摆和倾斜
        const actualSpeed = frameDt > 1e-4
            ? Math.hypot(target.x - this.prevTargetPos.x, target.z - this.prevTargetPos.z) / frameDt
            : 0;
        this.prevTargetPos.copy(target);
        const speedNorm = Math.min(1, actualSpeed / 3.0);
        this.bobWeight += (speedNorm - this.bobWeight) * (1 - Math.exp(-frameDt * 10));
        if (this.bobWeight > 0.01) {
            this.bobPhase += frameDt * BOB_FREQ * (0.6 + 0.4 * speedNorm);
        }
        const bobY = Math.sin(this.bobPhase * 2) * BOB_AMP_Y * this.bobWeight;

        // 2. 碰撞/机关短促衰减震动：Quadratic Trauma + 高频平滑谐波，快起快收
        let shakeX = 0, shakeY = 0;
        if (this.trauma > 0) {
            this.shakeTime += frameDt;
            const intensity = this.trauma * this.trauma;
            const t = this.shakeTime;
            const nx = Math.sin(t * 48.3) * 0.55 + Math.sin(t * 73.1 + 1.3) * 0.30 + Math.sin(t * 109.7 + 2.7) * 0.15;
            const ny = Math.sin(t * 53.7 + 0.8) * 0.55 + Math.sin(t * 81.3 + 2.1) * 0.30 + Math.sin(t * 117.1 + 4.0) * 0.15;
            shakeX = nx * SHAKE_MAX_OFFSET * intensity;
            shakeY = ny * SHAKE_MAX_OFFSET * intensity;
            this.trauma = Math.max(0, this.trauma - frameDt * TRAUMA_DECAY);
        }

        this.applyTransform(shakeX, bobY + shakeY);
    }
}

export { FollowCamera };
