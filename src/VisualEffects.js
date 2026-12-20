import * as THREE from 'three';

const SNOW_COUNT = 2600;
const SNOW_SPAN_XZ = 40.0;
const SNOW_Y_MIN = -2.2;
const SNOW_Y_SPAN = 22.0;
const MAX_BLUR_PIXELS = 1280 * 720;
const FIREWORK_BURSTS = 3;
const FIREWORK_PER_BURST = 64;
const FIREWORK_TOTAL = FIREWORK_BURSTS * FIREWORK_PER_BURST;

const FIREWORK_VERTEX_SHADER = /* glsl */ `
attribute vec3 aBurstOrigin;
attribute vec3 aVelocity;
attribute vec3 aColor;
attribute vec3 aMeta; // x: delay, y: life, z: size

uniform float uElapsed;
uniform float uPixelRatio;

varying vec3 vColor;
varying float vAlpha;

void main() {
    float age = uElapsed - aMeta.x;
    if (age <= 0.0 || age >= aMeta.y) {
        vAlpha = 0.0;
        gl_PointSize = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    float t = age / aMeta.y;
    // 带空气阻力减速 + 轻微重力下坠，形成优雅的烟花弧线
    float drag = 2.6;
    float damp = (1.0 - exp(-drag * age)) / drag;
    vec3 pos = aBurstOrigin + aVelocity * damp + vec3(0.0, -1.65 * age * age, 0.0);

    float fadeIn = smoothstep(0.0, 0.06, t);
    float fadeOut = pow(1.0 - smoothstep(0.45, 1.0, t), 1.35);
    float twinkle = 0.75 + 0.25 * sin(age * 26.0 + aVelocity.x * 9.0);
    vAlpha = fadeIn * fadeOut * twinkle;
    vColor = aColor;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(0.5, -mvPos.z);
    gl_PointSize = clamp(aMeta.z * uPixelRatio * (86.0 / dist) * (1.2 - 0.5 * t), 2.5, 26.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;
}
`;

const FIREWORK_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    vec2 ap = abs(p);
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    float core = exp(-r2 * 5.5);
    float star = (exp(-ap.y * 9.0) * smoothstep(1.0, 0.0, ap.x) + exp(-ap.x * 9.0) * smoothstep(1.0, 0.0, ap.y)) * 0.35;
    float shape = clamp(core + star, 0.0, 1.0);
    gl_FragColor = vec4(vColor, shape * vAlpha);
}
`;

const RING_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
uniform float uProgress;
varying vec2 vUv;

void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ringR = mix(0.16, 0.94, 1.0 - pow(1.0 - uProgress, 3.0));
    float width = mix(0.10, 0.035, uProgress);
    float ring = exp(-pow((r - ringR) / width, 2.0));
    float fade = (1.0 - smoothstep(0.25, 1.0, uProgress)) * smoothstep(0.0, 0.08, uProgress);
    if (ring * fade < 0.01) discard;
    gl_FragColor = vec4(vec3(2.1, 1.65, 0.65), ring * fade * 0.85);
}
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
attribute vec3 aParam;

uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uSnowCenter;
uniform float uSizeBoost;
uniform float uAlphaBoost;

varying float vAlpha;

void main() {
    const float HALF_XZ = ${(SNOW_SPAN_XZ * 0.5).toFixed(1)};
    const float SPAN_XZ = ${SNOW_SPAN_XZ.toFixed(1)};
    const float HALF_Y = ${(SNOW_Y_SPAN * 0.5).toFixed(1)};
    const float Y_SPAN = ${SNOW_Y_SPAN.toFixed(1)};
    const float GROUND_Y = ${SNOW_Y_MIN.toFixed(1)};

    float phase = aParam.x;
    float yRel = mod(position.y - uTime * aParam.y - uSnowCenter.y + HALF_Y, Y_SPAN) - HALF_Y;
    float y = uSnowCenter.y + yRel;

    float windX = uTime * 0.28
        + sin(uTime * 0.52 + phase + y * 0.30) * 0.65
        + cos(uTime * 0.24 + position.z * 0.14) * 0.35;
    float windZ = uTime * 0.14
        + cos(uTime * 0.46 + phase * 1.27 + y * 0.26) * 0.55
        + sin(uTime * 0.21 + position.x * 0.14) * 0.30;

    float xRel = mod(position.x + windX - uSnowCenter.x + HALF_XZ, SPAN_XZ) - HALF_XZ;
    float zRel = mod(position.z + windZ - uSnowCenter.z + HALF_XZ, SPAN_XZ) - HALF_XZ;
    float x = uSnowCenter.x + xRel;
    float z = uSnowCenter.z + zRel;

    float hNorm = (yRel + HALF_Y) / Y_SPAN;
    float edgeY = smoothstep(0.0, 0.12, hNorm) * (1.0 - smoothstep(0.84, 1.0, hNorm));
    float aboveGround = smoothstep(GROUND_Y, GROUND_Y + 1.0, y);
    float edgeXZ = 1.0 - smoothstep(0.76, 1.0, length(vec2(xRel, zRel)) / HALF_XZ);

    vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
    float dist = max(0.1, -mvPos.z);
    float alpha = edgeY * aboveGround * edgeXZ * smoothstep(2.0, 4.8, dist) * uAlphaBoost;

    // 不可见粒子直接在裁剪空间剔除，避免光栅化空开销
    if (alpha <= 0.01 || mvPos.z > -0.2) {
        vAlpha = 0.0;
        gl_PointSize = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    vAlpha = min(1.0, alpha);
    gl_PointSize = clamp(aParam.z * uPixelRatio * uSizeBoost * (48.0 / dist), 1.8, 10.5 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;
}
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
varying float vAlpha;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    gl_FragColor = vec4(vec3(0.68, 0.74, 0.84), (1.0 - r2) * (1.0 - r2) * vAlpha * 0.72);
}
`;

const POST_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DEPTH_HELPERS_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uFocusDist;

float readViewDistance(vec2 uv) {
    float z = texture2D(tDepth, uv).x;
    if (z >= 0.9999) return uCameraFar;
    return abs((uCameraNear * uCameraFar) / ((uCameraNear - uCameraFar) * z + uCameraFar));
}

float computeAbsCoC(float dist) {
    float diff = dist - uFocusDist;
    return diff >= 0.0 ? smoothstep(4.8, 22.0, diff) : smoothstep(3.4, 7.0, -diff);
}
`;

// 仅虚化缓冲降采样（上限 720p）做 8-Tap 散景预积分，焦点区主画面保持 100% 原生分辨率 + 4x MSAA
const DOF_BLUR_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uAspect;
uniform float uMaxCoC;

varying vec2 vUv;

${DEPTH_HELPERS_GLSL}

void main() {
    vec3 centerCol = texture2D(tDiffuse, vUv).rgb;
    float centerDist = readViewDistance(vUv);
    float centerCoC = computeAbsCoC(centerDist);

    if (centerCoC < 0.015) {
        gl_FragColor = vec4(centerCol, 0.0);
        return;
    }

    vec2 cell = mod(floor(gl_FragCoord.xy), 2.0);
    float rot = (cell.x + cell.y * 2.0) * 0.25 * 6.2831853;
    float ca = cos(rot), sa = sin(rot);
    vec2 radius = vec2(uMaxCoC / max(uAspect, 0.01), uMaxCoC) * centerCoC;

    vec3 acc = centerCol;
    float weightSum = 1.0;

    for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 8.0);
        float theta = fi * 2.39996323;
        vec2 disk = vec2(cos(theta), sin(theta)) * r;
        vec2 offset = vec2(ca * disk.x - sa * disk.y, sa * disk.x + ca * disk.y) * radius;
        vec2 sampleUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

        float sampleDist = readViewDistance(sampleUv);
        float fgGuard = (sampleDist < centerDist - 0.6)
            ? smoothstep(0.0, 0.35, computeAbsCoC(sampleDist))
            : 1.0;

        vec3 sampleCol = texture2D(tDiffuse, sampleUv).rgb;
        float lum = dot(sampleCol, vec3(0.2126, 0.7152, 0.0722));
        float w = fgGuard * (1.0 + smoothstep(0.75, 2.8, lum) * 0.35);

        acc += sampleCol * w;
        weightSum += w;
    }

    gl_FragColor = vec4(acc / weightSum, centerCoC);
}
`;

// 全分辨率无损合成：焦点区 1:1 直出原生 4x MSAA 像素，仅远景混合散景缓冲
const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tBlur;
uniform float uAspect;
uniform float uRewind;
uniform float uRewindPhase;

varying vec2 vUv;

${DEPTH_HELPERS_GLSL}

vec3 applyRewindBlur(vec2 uv, vec3 baseColor) {
    vec2 centered = uv - vec2(0.5);
    float r = length(vec2(centered.x * uAspect, centered.y));
    float mask = smoothstep(0.05, 0.56, r);

    vec2 radialDir = centered / max(length(centered), 1e-4);
    vec2 swirlDir = vec2(-centered.y / max(uAspect, 0.01), centered.x * uAspect);
    float ripple = sin(r * 24.0 + uRewindPhase * 11.0) * 0.0032 * mask * uRewind;
    vec2 warpedUv = clamp(uv + radialDir * ripple, vec2(0.002), vec2(0.998));
    vec2 velocity = (radialDir * 0.028 + swirlDir * 0.046) * mask * uRewind;
    vec2 chroma = velocity * 0.16 * uRewind;

    vec3 streak = vec3(0.0);
    float wTotal = 0.0;
    for (int i = 0; i < 6; i++) {
        float t = (float(i) / 5.0) - 0.5;
        float w = 1.0 - abs(t) * 0.65;
        vec2 tapUv = clamp(warpedUv + velocity * t, vec2(0.002), vec2(0.998));

        streak += vec3(
            texture2D(tDiffuse, clamp(tapUv + chroma, vec2(0.002), vec2(0.998))).r,
            texture2D(tDiffuse, tapUv).g,
            texture2D(tDiffuse, clamp(tapUv - chroma, vec2(0.002), vec2(0.998))).b
        ) * w;
        wTotal += w;
    }

    float blend = clamp(mask * smoothstep(0.0, 0.22, uRewind) * 0.88, 0.0, 1.0);
    vec3 mixed = mix(baseColor, streak / wTotal, blend);
    return mix(mixed, mixed * vec3(0.88, 0.96, 1.10), 0.24 * uRewind * mask);
}

void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;
    float absCoC = computeAbsCoC(readViewDistance(vUv));

    if (absCoC > 0.015) {
        vec3 blurred = texture2D(tBlur, vUv).rgb;
        color = mix(color, blurred, smoothstep(0.015, 0.95, absCoC));
    }
    if (uRewind > 0.001) {
        color = applyRewindBlur(vUv, color);
    }

    gl_FragColor = vec4(color, 1.0);
}
`;

class VisualEffects {
    constructor(game) {
        this.game = game;
        this.time = 0;
        this.focusDist = 10.0;
        this.rewindProgress = 0;
        this._bufSize = new THREE.Vector2();
        this._camForward = new THREE.Vector3();
        this._targetSnowCenter = new THREE.Vector3(0, 7.0, 0);
        this.snowCenter = new THREE.Vector3(0, 7.0, 0);
        this.snowCenterInitialized = false;

        this._initSnowfall();
        this._initCelebrationVfx();
        this._initPostPipeline();
    }

    triggerRewind() {
        this.rewindProgress = 1.0;
    }

    _initCelebrationVfx() {
        this.celebrateActive = false;
        this.celebrateElapsed = 0;
        this.celebrateDuration = 1.45;

        const positions = new Float32Array(FIREWORK_TOTAL * 3);
        const origins = new Float32Array(FIREWORK_TOTAL * 3);
        const velocities = new Float32Array(FIREWORK_TOTAL * 3);
        const colors = new Float32Array(FIREWORK_TOTAL * 3);
        const meta = new Float32Array(FIREWORK_TOTAL * 3);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('aBurstOrigin', new THREE.BufferAttribute(origins, 3));
        geo.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
        geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));

        this.fireworkGeo = geo;
        this.fireworkMat = new THREE.ShaderMaterial({
            uniforms: {
                uElapsed: { value: 0 },
                uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
            },
            vertexShader: FIREWORK_VERTEX_SHADER,
            fragmentShader: FIREWORK_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        });

        this.fireworkPoints = new THREE.Points(geo, this.fireworkMat);
        this.fireworkPoints.frustumCulled = false;
        this.fireworkPoints.visible = false;
        this.fireworkPoints.renderOrder = 4;
        this.game.scene.add(this.fireworkPoints);

        // 脚下扩散的暖金庆贺光环
        const ringGeo = new THREE.PlaneGeometry(5.6, 5.6);
        ringGeo.rotateX(-Math.PI / 2);
        this.ringMat = new THREE.ShaderMaterial({
            uniforms: { uProgress: { value: 0 } },
            vertexShader: RING_VERTEX_SHADER,
            fragmentShader: RING_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        });
        this.celebrateRing = new THREE.Mesh(ringGeo, this.ringMat);
        this.celebrateRing.visible = false;
        this.celebrateRing.renderOrder = 3;
        this.game.scene.add(this.celebrateRing);
    }

    triggerWinCelebration(worldPos) {
        const originAttr = this.fireworkGeo.getAttribute('aBurstOrigin');
        const velAttr = this.fireworkGeo.getAttribute('aVelocity');
        const colAttr = this.fireworkGeo.getAttribute('aColor');
        const metaAttr = this.fireworkGeo.getAttribute('aMeta');

        // 童话暖冬马卡龙 HDR 色板（触发柔和 Bloom 泛光）
        const palette = [
            [2.4, 1.85, 0.55], // 暖金
            [1.15, 2.05, 2.5], // 冰蓝
            [2.45, 1.15, 1.75], // 樱粉
            [1.0, 2.25, 1.65], // 薄荷
            [2.3, 2.15, 1.75], // 奶油白金
        ];
        const burstOffsets = [
            { dx: 0.0, dy: 1.35, dz: 0.0, delay: 0.0, speed: 4.4 },
            { dx: -0.85, dy: 1.70, dz: -0.30, delay: 0.14, speed: 3.9 },
            { dx: 0.85, dy: 1.62, dz: 0.30, delay: 0.28, speed: 3.9 },
        ];

        let idx = 0;
        for (let b = 0; b < FIREWORK_BURSTS; b++) {
            const cfg = burstOffsets[b];
            const ox = worldPos.x + cfg.dx;
            const oy = worldPos.y + cfg.dy;
            const oz = worldPos.z + cfg.dz;

            for (let p = 0; p < FIREWORK_PER_BURST; p++) {
                // 黄金螺旋球面均匀分布 + 轻微随机扰动，炸开饱满圆整
                const u = (p + 0.5) / FIREWORK_PER_BURST;
                const phi = Math.acos(1 - 2 * u);
                const theta = p * 2.39996323 + Math.random() * 0.35;
                const spd = cfg.speed * (0.58 + Math.random() * 0.58);
                const vx = Math.sin(phi) * Math.cos(theta) * spd;
                const vy = Math.cos(phi) * spd * 0.90 + 0.85;
                const vz = Math.sin(phi) * Math.sin(theta) * spd;

                const c = palette[(b * 2 + p) % palette.length];
                originAttr.setXYZ(idx, ox, oy, oz);
                velAttr.setXYZ(idx, vx, vy, vz);
                colAttr.setXYZ(idx, c[0], c[1], c[2]);
                metaAttr.setXYZ(idx, cfg.delay + Math.random() * 0.03, 0.95 + Math.random() * 0.30, 1.05 + Math.random() * 0.85);
                idx++;
            }
        }

        originAttr.needsUpdate = true;
        velAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        metaAttr.needsUpdate = true;

        this.celebrateActive = true;
        this.celebrateElapsed = 0;
        this.fireworkMat.uniforms.uElapsed.value = 0;
        this.fireworkPoints.visible = true;

        this.celebrateRing.position.set(worldPos.x, worldPos.y + 0.28, worldPos.z);
        this.ringMat.uniforms.uProgress.value = 0;
        this.celebrateRing.visible = true;
    }

    clearWinCelebration() {
        this.celebrateActive = false;
        this.celebrateElapsed = 0;
        if (this.fireworkPoints) this.fireworkPoints.visible = false;
        if (this.celebrateRing) this.celebrateRing.visible = false;
    }

    _computeSizes() {
        this.game.renderer.getDrawingBufferSize(this._bufSize);
        const w = Math.max(2, this._bufSize.x);
        const h = Math.max(2, this._bufSize.y);

        let bw = Math.max(1, w >> 1);
        let bh = Math.max(1, h >> 1);
        const blurPixels = bw * bh;
        if (blurPixels > MAX_BLUR_PIXELS) {
            const scale = Math.sqrt(MAX_BLUR_PIXELS / blurPixels);
            bw = Math.max(1, Math.floor(bw * scale));
            bh = Math.max(1, Math.floor(bh * scale));
        }
        return { w, h, bw, bh };
    }

    _initSnowfall() {
        const positions = new Float32Array(SNOW_COUNT * 3);
        const params = new Float32Array(SNOW_COUNT * 3);

        for (let i = 0; i < SNOW_COUNT; i++) {
            const i3 = i * 3;
            positions[i3] = (Math.random() - 0.5) * SNOW_SPAN_XZ;
            positions[i3 + 1] = SNOW_Y_MIN + Math.random() * SNOW_Y_SPAN;
            positions[i3 + 2] = (Math.random() - 0.5) * SNOW_SPAN_XZ;

            params[i3] = Math.random() * Math.PI * 2;
            params[i3 + 1] = 0.85 + Math.random() * 0.85;
            params[i3 + 2] = 0.55 + Math.random() * 0.75;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('aParam', new THREE.BufferAttribute(params, 3));

        this.snowMaterial = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
                uSnowCenter: { value: this.snowCenter },
                uSizeBoost: { value: 1.0 },
                uAlphaBoost: { value: 1.0 },
            },
            vertexShader: SNOW_VERTEX_SHADER,
            fragmentShader: SNOW_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
            depthTest: true,
        });

        this.snowPoints = new THREE.Points(geometry, this.snowMaterial);
        this.snowPoints.frustumCulled = false;
        this.snowPoints.renderOrder = 2;
        this.game.scene.add(this.snowPoints);
    }

    _initPostPipeline() {
        const { w, h, bw, bh } = this._computeSizes();

        const depthTexture = new THREE.DepthTexture(w, h);
        depthTexture.format = THREE.DepthFormat;
        depthTexture.type = THREE.UnsignedIntType;

        this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
            type: THREE.HalfFloatType,
            samples: 4,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: true,
            stencilBuffer: false,
            depthTexture,
            resolveDepthBuffer: true,
            storeMultisampledDepthBuffer: true,
        });

        this.blurTarget = new THREE.WebGLRenderTarget(bw, bh, {
            type: THREE.HalfFloatType,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: false,
            stencilBuffer: false,
        });

        const fsGeometry = new THREE.BufferGeometry();
        fsGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
        fsGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));

        const camera = this.game.camera;
        this.blurMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: this.sceneTarget.texture },
                tDepth: { value: depthTexture },
                uCameraNear: { value: camera.near },
                uCameraFar: { value: camera.far },
                uFocusDist: { value: this.focusDist },
                uAspect: { value: w / h },
                uMaxCoC: { value: 0.0048 },
            },
            vertexShader: POST_VERTEX_SHADER,
            fragmentShader: DOF_BLUR_FRAGMENT_SHADER,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
        });

        this.compositeMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: this.sceneTarget.texture },
                tBlur: { value: this.blurTarget.texture },
                tDepth: { value: depthTexture },
                uCameraNear: { value: camera.near },
                uCameraFar: { value: camera.far },
                uFocusDist: { value: this.focusDist },
                uAspect: { value: w / h },
                uRewind: { value: 0.0 },
                uRewindPhase: { value: 0.0 },
            },
            vertexShader: POST_VERTEX_SHADER,
            fragmentShader: COMPOSITE_FRAGMENT_SHADER,
            toneMapped: false,
            depthTest: false,
            depthWrite: false,
        });

        this.postScene = new THREE.Scene();
        this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.fsQuad = new THREE.Mesh(fsGeometry, this.compositeMaterial);
        this.fsQuad.frustumCulled = false;
        this.postScene.add(this.fsQuad);
    }

    resize() {
        const { w, h, bw, bh } = this._computeSizes();
        this.sceneTarget.setSize(w, h);
        this.blurTarget.setSize(bw, bh);

        const aspect = w / h;
        this.blurMaterial.uniforms.uAspect.value = aspect;
        this.compositeMaterial.uniforms.uAspect.value = aspect;
        this.snowMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
        if (this.fireworkMat) {
            this.fireworkMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
        }
    }

    createComposerPass() {
        return {
            enabled: true,
            needsSwap: true,
            renderToScreen: false,
            setSize: () => { },
            render: (renderer, writeBuffer, readBuffer, deltaTime) => {
                this.render(deltaTime, writeBuffer);
            },
        };
    }

    render(frameDt, outputTarget = null) {
        const { renderer, scene, camera } = this.game;

        this.time += frameDt;
        this.snowMaterial.uniforms.uTime.value = this.time;

        // 菜单远景时让雪域环绕在镜头前方，保证前景与夜空都有清晰的层次飘雪；游玩时锚定关卡中心
        const inMenuView = !this.game.levelManager;
        if (inMenuView) {
            camera.getWorldDirection(this._camForward);
            this._targetSnowCenter.copy(camera.position).addScaledVector(this._camForward, 18.0);
        } else {
            this._targetSnowCenter.set(0, 7.0, 0);
        }
        if (!this.snowCenterInitialized || frameDt <= 0) {
            this.snowCenter.copy(this._targetSnowCenter);
            this.snowCenterInitialized = true;
        } else {
            this.snowCenter.lerp(this._targetSnowCenter, 1 - Math.exp(-frameDt * 3.5));
        }
        const targetSizeBoost = inMenuView ? 1.45 : 1.0;
        const targetAlphaBoost = inMenuView ? 1.25 : 0.92;
        const boostAlpha = frameDt <= 0 ? 1 : (1 - Math.exp(-frameDt * 4.0));
        this.snowMaterial.uniforms.uSizeBoost.value += (targetSizeBoost - this.snowMaterial.uniforms.uSizeBoost.value) * boostAlpha;
        this.snowMaterial.uniforms.uAlphaBoost.value += (targetAlphaBoost - this.snowMaterial.uniforms.uAlphaBoost.value) * boostAlpha;

        if (this.celebrateActive) {
            this.celebrateElapsed += frameDt;
            this.fireworkMat.uniforms.uElapsed.value = this.celebrateElapsed;
            const ringT = Math.min(1, this.celebrateElapsed / 0.85);
            this.ringMat.uniforms.uProgress.value = ringT;
            this.celebrateRing.visible = ringT < 1;
            if (this.celebrateElapsed >= this.celebrateDuration) {
                this.clearWinCelebration();
            }
        }

        const targetDist = this.game.levelManager
            ? camera.position.distanceTo(this.game.followCamera.smoothTarget)
            : 44.0;
        this.focusDist += (targetDist - this.focusDist) * (1 - Math.exp(-frameDt * 12));

        if (this.rewindProgress > 0) {
            this.rewindProgress = Math.max(0, this.rewindProgress - frameDt / 0.48);
        }

        const bu = this.blurMaterial.uniforms;
        bu.uCameraNear.value = camera.near;
        bu.uCameraFar.value = camera.far;
        bu.uFocusDist.value = this.focusDist;

        const cu = this.compositeMaterial.uniforms;
        cu.uCameraNear.value = camera.near;
        cu.uCameraFar.value = camera.far;
        cu.uFocusDist.value = this.focusDist;
        cu.uRewind.value = Math.pow(this.rewindProgress, 1.5);
        cu.uRewindPhase.value = 1.0 - this.rewindProgress;

        renderer.setRenderTarget(this.sceneTarget);
        renderer.render(scene, camera);

        this.fsQuad.material = this.blurMaterial;
        renderer.setRenderTarget(this.blurTarget);
        renderer.render(this.postScene, this.postCamera);

        this.fsQuad.material = this.compositeMaterial;
        renderer.setRenderTarget(outputTarget);
        renderer.render(this.postScene, this.postCamera);
    }
}

export { VisualEffects };
