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

// 摄像机防遮挡参数（两圈软预判射线 + 临界阻尼平滑弹簧 + 轻微离障缓冲，消除突兀跳变）
const OCCLUSION_MIN_DIST = 2.6;
const OCCLUSION_MARGIN = 0.55;
const OCCLUSION_IN_TIME = 0.12;
const OCCLUSION_OUT_TIME = 0.34;
const OCCLUSION_RELEASE_DELAY = 0.10;
const INNER_WHISKERS = [
    [0, 0],
    [0.28, 0],
    [-0.28, 0],
    [0, 0.22],
    [0, -0.22],
];
const OUTER_WHISKERS = [
    [0.68, 0],
    [-0.68, 0],
    [0, 0.46],
    [0, -0.42],
];

// 临界阻尼弹簧平滑（起止速度连续，无指数衰减的初始顿挫感）
function smoothDamp(current, target, velocityRef, smoothTime, dt) {
    const t = Math.max(0.0001, smoothTime);
    const omega = 2 / t;
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = current - target;
    const temp = (velocityRef.v + omega * change) * dt;
    velocityRef.v = (velocityRef.v - omega * temp) * exp;
    let output = target + (change + temp) * exp;
    if ((target - current > 0) === (output > target)) {
        output = target;
        velocityRef.v = 0;
    }
    return output;
}

// 主菜单/非游玩界面全景视角（在小角度内轻缓来回摆动，始终保持村落正面构图）
const MENU_ORBIT_CENTER = new THREE.Vector3(0, 1.2, -3);
const MENU_ORBIT_RADIUS = 44;
const MENU_ORBIT_HEIGHT = 20;
const MENU_BASE_ANGLE = 0.15;
const MENU_SWAY_AMP = 0.14;
const MENU_SWAY_SPEED = 0.22;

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
        this._rayDir = new THREE.Vector3();
        this._rayOrigin = new THREE.Vector3();
        this._camRight = new THREE.Vector3();
        this._camUp = new THREE.Vector3();
        this._raycaster = new THREE.Raycaster();
        this.solidOccluders = [];
        this.occludedDistance = DEFAULT_DISTANCE;
        this.occlusionVel = { v: 0 };
        this.occlusionHoldTimer = 0;
        this.lastSafeDist = DEFAULT_DISTANCE;
        this.initialized = false;
        this.manualCooldown = 0;
        this.mouseSensitivity = 0.0006;
        this.menuOrbitAngle = MENU_BASE_ANGLE;
        this.menuIdleTime = 0;

        this.bobPhase = 0;
        this.bobWeight = 0;
        this.trauma = 0;
        this.shakeTime = 0;
        this.shakeCooldowns = new Map();

        this.intro = null;
    }

    resize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
    }

    setEnvironmentOccluders(backgroundRoot) {
        this.solidOccluders = [];
        if (!backgroundRoot) return;

        backgroundRoot.updateMatrixWorld(true);

        for (const child of backgroundRoot.children) {
            const name = child.name || '';
            const isDecor = name.startsWith('小屋')
                || name.startsWith('圣诞树')
                || name.startsWith('礼物盒')
                || name.startsWith('路灯');
            if (!isDecor) continue;

            const meshes = [];
            child.traverse(node => {
                if (node.isMesh) meshes.push(node);
            });
            if (!meshes.length) continue;

            const box = new THREE.Box3().setFromObject(child);
            if (box.isEmpty()) continue;

            box.expandByScalar(OCCLUSION_MARGIN + 0.75);
            this.solidOccluders.push({ box, meshes });
        }
    }

    castWhiskerRing(whiskers, maxDist) {
        let minHitDist = Infinity;
        for (const [ox, oy] of whiskers) {
            this._rayOrigin.copy(this.lookTarget)
                .addScaledVector(this._camRight, ox)
                .addScaledVector(this._camUp, oy);

            this._raycaster.set(this._rayOrigin, this._rayDir);
            this._raycaster.near = 0.25;
            this._raycaster.far = maxDist;

            for (const item of this.solidOccluders) {
                if (!this._raycaster.ray.intersectsBox(item.box)) continue;
                const hits = this._raycaster.intersectObjects(item.meshes, false);
                if (hits.length > 0 && hits[0].distance < minHitDist) {
                    minHitDist = hits[0].distance;
                }
            }
        }
        return minHitDist;
    }

    computeSolidOcclusionDist(desiredDist) {
        if (!this.solidOccluders.length) return desiredDist;

        const cp = Math.cos(this.pitch);
        const dirX = cp * Math.sin(this.yaw);
        const dirY = Math.sin(this.pitch);
        const dirZ = cp * Math.cos(this.yaw);
        this._rayDir.set(dirX, dirY, dirZ).normalize();

        // 计算垂直于视线的局部右/上轴，用于内外两圈多射线检测
        this._camRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        this._camUp.crossVectors(this._camRight, this._rayDir).normalize();

        const maxDist = desiredDist + OCCLUSION_MARGIN;
        const innerHit = this.castWhiskerRing(INNER_WHISKERS, maxDist);
        if (Number.isFinite(innerHit)) {
            return Math.min(desiredDist, Math.max(OCCLUSION_MIN_DIST, innerHit - OCCLUSION_MARGIN));
        }

        // 外圈提前感应到即将扫过的障碍边缘时，先温和预缩一部分距离，消除进入遮挡瞬间的阶跃感
        const outerHit = this.castWhiskerRing(OUTER_WHISKERS, maxDist);
        if (Number.isFinite(outerHit)) {
            const outerSafe = Math.min(desiredDist, Math.max(OCCLUSION_MIN_DIST, outerHit - OCCLUSION_MARGIN));
            return THREE.MathUtils.lerp(desiredDist, outerSafe, 0.35);
        }

        return desiredDist;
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
        this.menuIdleTime += frameDt;
        this.menuOrbitAngle = wrapAngle(
            MENU_BASE_ANGLE + Math.sin(this.menuIdleTime * MENU_SWAY_SPEED) * MENU_SWAY_AMP
        );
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
        this.intro = null;
        this.occludedDistance = this.getEffectiveDistance();
        this.occlusionVel.v = 0;
        this.occlusionHoldTimer = 0;
        this.lastSafeDist = this.occludedDistance;
        this.applyTransform(0, 0, 0);
    }

    startIntro(target, facing = Math.PI, duration = 1.75, fromMenu = false) {
        this.reset(target, facing);
        const endYaw = this.yaw;
        const endLowAngleT = 1 - THREE.MathUtils.clamp((DEFAULT_PITCH - MIN_PITCH) / (0.85 - MIN_PITCH), 0, 1);
        const endLookTarget = new THREE.Vector3(target.x, target.y + endLowAngleT * 0.95, target.z);

        let startYaw, startPitch, startDist, startLookTarget;
        if (fromMenu) {
            // 无缝承接主菜单/选关界面的当前全景机位（零跳切）
            const dy = MENU_ORBIT_HEIGHT - MENU_ORBIT_CENTER.y;
            startYaw = wrapAngle(this.menuOrbitAngle);
            startPitch = Math.atan2(dy, MENU_ORBIT_RADIUS);
            startDist = Math.hypot(MENU_ORBIT_RADIUS, dy);
            startLookTarget = MENU_ORBIT_CENTER.clone();
        } else {
            // 下一关切换：从村落上空斜俯全景平滑往下推
            startYaw = wrapAngle(endYaw + 0.32);
            startPitch = 0.52;
            startDist = 42;
            startLookTarget = new THREE.Vector3(0, 1.2, -2);
        }

        this.intro = {
            elapsed: 0,
            duration,
            startYaw,
            yawDelta: wrapAngle(endYaw - startYaw),
            startPitch,
            endPitch: DEFAULT_PITCH,
            startDist,
            endDist: DEFAULT_DISTANCE,
            startLookTarget,
            endLookTarget,
            endTarget: target.clone(),
        };

        this.applyIntroFrame(0);
    }

    applyIntroFrame(u) {
        const intro = this.intro;
        // 三次平滑进出 + 距离按对数等比缩放，避免长距离推镜末段加速撞脸
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;

        this.yaw = wrapAngle(intro.startYaw + intro.yawDelta * e);
        this.pitch = THREE.MathUtils.lerp(intro.startPitch, intro.endPitch, e);
        const dist = intro.startDist * Math.pow(intro.endDist / intro.startDist, e);
        this.lookTarget.lerpVectors(intro.startLookTarget, intro.endLookTarget, e);
        this.smoothTarget.copy(this.lookTarget);

        const cp = Math.cos(this.pitch);
        this.camera.position.set(
            this.lookTarget.x + dist * cp * Math.sin(this.yaw),
            this.lookTarget.y + dist * Math.sin(this.pitch),
            this.lookTarget.z + dist * cp * Math.cos(this.yaw),
        );
        this.camera.lookAt(this.lookTarget);
    }

    getEffectiveDistance() {
        // 高俯角自动平滑拉远，确保 3x3 全平台布局能完整收入视野便于解谜规划
        const pitchT = THREE.MathUtils.clamp((this.pitch - DEFAULT_PITCH) / (MAX_PITCH - DEFAULT_PITCH), 0, 1);
        const pitchPullback = pitchT * pitchT * 16.5;
        return this.distance + pitchPullback;
    }

    applyTransform(offsetX = 0, offsetY = 0, frameDt = 0) {
        const cp = Math.cos(this.pitch);
        const desiredDist = this.getEffectiveDistance();

        // 低俯仰角时轻微抬高注视点，让角色落在画面偏下位置，上半画面自然露出村落与星空
        const lowAngleT = 1 - THREE.MathUtils.clamp((this.pitch - MIN_PITCH) / (0.85 - MIN_PITCH), 0, 1);
        const lookLift = lowAngleT * 0.95;
        this.lookTarget.set(this.smoothTarget.x, this.smoothTarget.y + lookLift, this.smoothTarget.z);

        // 全部场景装饰（小屋/圣诞树/礼物盒/路灯）：两圈预判射线 + 临界阻尼弹簧平滑过渡
        const rawSafeDist = this.computeSolidOcclusionDist(desiredDist);
        if (frameDt <= 0) {
            this.occludedDistance = rawSafeDist;
            this.lastSafeDist = rawSafeDist;
            this.occlusionVel.v = 0;
            this.occlusionHoldTimer = 0;
        } else {
            // 刚移出障碍时稍作 0.1s 滞留缓冲，避免掠过路灯/箱角时来回抽动
            let targetSafeDist = rawSafeDist;
            if (rawSafeDist < this.occludedDistance - 0.05) {
                this.occlusionHoldTimer = OCCLUSION_RELEASE_DELAY;
                this.lastSafeDist = rawSafeDist;
            } else if (this.occlusionHoldTimer > 0 && rawSafeDist > this.lastSafeDist + 0.05) {
                this.occlusionHoldTimer = Math.max(0, this.occlusionHoldTimer - frameDt);
                targetSafeDist = Math.min(rawSafeDist, this.lastSafeDist);
            } else {
                this.lastSafeDist = rawSafeDist;
            }

            const smoothTime = targetSafeDist < this.occludedDistance
                ? OCCLUSION_IN_TIME
                : OCCLUSION_OUT_TIME;
            this.occludedDistance = smoothDamp(
                this.occludedDistance,
                targetSafeDist,
                this.occlusionVel,
                smoothTime,
                frameDt
            );
            if (this.occludedDistance > desiredDist) {
                this.occludedDistance = desiredDist;
                if (this.occlusionVel.v > 0) this.occlusionVel.v = 0;
            }
        }
        const dist = this.occludedDistance;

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

        if (this.intro) {
            const intro = this.intro;
            intro.elapsed = Math.min(intro.duration, intro.elapsed + frameDt);
            const u = intro.elapsed / intro.duration;
            this.applyIntroFrame(u);
            this.prevTargetPos.copy(target);

            if (intro.elapsed >= intro.duration) {
                this.yaw = this.targetYaw;
                this.pitch = this.targetPitch;
                this.distance = this.targetDistance;
                this.smoothTarget.copy(intro.endTarget);
                this.intro = null;
                this.occludedDistance = this.getEffectiveDistance();
                this.occlusionVel.v = 0;
                this.occlusionHoldTimer = 0;
                this.lastSafeDist = this.occludedDistance;
                this.applyTransform(0, 0, 0);
            }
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

        this.applyTransform(shakeX, bobY + shakeY, frameDt);
    }
}

export { FollowCamera };
