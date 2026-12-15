import * as THREE from 'three';

const wrapAngle = a => a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));

const DEFAULT_PITCH = 0.42;
const DEFAULT_DISTANCE = 4.2;
const MIN_PITCH = 0.25;
const MAX_PITCH = 0.62;
const POS_DAMP = 9;
const ROT_DAMP = 22;
const MANUAL_COOLDOWN = 1.2;

class FollowCamera {
    constructor() {
        this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
        this.yaw = 0;
        this.pitch = DEFAULT_PITCH;
        this.targetYaw = 0;
        this.targetPitch = DEFAULT_PITCH;
        this.distance = DEFAULT_DISTANCE;
        this.smoothTarget = new THREE.Vector3();
        this.initialized = false;
        this.manualCooldown = 0;
        this.mouseSensitivity = 0.0014;
    }

    resize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
    }

    reset(target, facing = Math.PI) {
        const behindYaw = wrapAngle(facing + Math.PI);
        this.yaw = behindYaw;
        this.targetYaw = behindYaw;
        this.pitch = DEFAULT_PITCH;
        this.targetPitch = DEFAULT_PITCH;
        this.smoothTarget.copy(target);
        this.initialized = true;
        this.manualCooldown = 0;
        this.applyTransform();
    }

    applyTransform() {
        const cp = Math.cos(this.pitch);
        this.camera.position.set(
            this.smoothTarget.x + this.distance * cp * Math.sin(this.yaw),
            this.smoothTarget.y + this.distance * Math.sin(this.pitch),
            this.smoothTarget.z + this.distance * cp * Math.cos(this.yaw),
        );
        this.camera.lookAt(this.smoothTarget);
    }

    update(frameDt, mouse, target, { facing = null, moveInput = { f: 0, r: 0 } } = {}) {
        if (!this.initialized) {
            this.reset(target, facing ?? Math.PI);
            return;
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

        const posAlpha = 1 - Math.exp(-frameDt * POS_DAMP);
        this.smoothTarget.lerp(target, posAlpha);
        this.applyTransform();
    }
}

export { FollowCamera };