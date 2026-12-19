import * as THREE from 'three';

const SNOW_COUNT = 2600;
const SNOW_SPAN_XZ = 36.0;
const SNOW_Y_MIN = -2.0;
const SNOW_Y_SPAN = 16.5;
const MAX_BLUR_PIXELS = 1280 * 720;

const SNOW_VERTEX_SHADER = /* glsl */ `
attribute vec3 aParam;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
    const float HALF_XZ = ${(SNOW_SPAN_XZ * 0.5).toFixed(1)};
    const float SPAN_XZ = ${SNOW_SPAN_XZ.toFixed(1)};
    const float Y_MIN = ${SNOW_Y_MIN.toFixed(1)};
    const float Y_SPAN = ${SNOW_Y_SPAN.toFixed(1)};

    float phase = aParam.x;
    float fall = mod(position.y - Y_MIN - uTime * aParam.y, Y_SPAN);
    float y = Y_MIN + fall;

    float windX = uTime * 0.28
        + sin(uTime * 0.52 + phase + y * 0.30) * 0.65
        + cos(uTime * 0.24 + position.z * 0.14) * 0.35;
    float windZ = uTime * 0.14
        + cos(uTime * 0.46 + phase * 1.27 + y * 0.26) * 0.55
        + sin(uTime * 0.21 + position.x * 0.14) * 0.30;

    float x = mod(position.x + HALF_XZ + windX, SPAN_XZ) - HALF_XZ;
    float z = mod(position.z + HALF_XZ + windZ, SPAN_XZ) - HALF_XZ;

    float hNorm = fall / Y_SPAN;
    float edgeY = smoothstep(0.0, 0.12, hNorm) * (1.0 - smoothstep(0.84, 1.0, hNorm));
    float edgeXZ = 1.0 - smoothstep(0.76, 1.0, length(vec2(x, z)) / HALF_XZ);

    vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
    float dist = max(0.1, -mvPos.z);
    float alpha = edgeY * edgeXZ * smoothstep(1.8, 4.2, dist);

    // 不可见粒子直接在裁剪空间剔除，避免光栅化空开销
    if (alpha <= 0.01 || mvPos.z > -0.2) {
        vAlpha = 0.0;
        gl_PointSize = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    vAlpha = alpha;
    gl_PointSize = clamp(aParam.z * uPixelRatio * (45.0 / dist), 1.8, 8.5 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;
}
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
varying float vAlpha;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    gl_FragColor = vec4(vec3(0.48, 0.52, 0.60), (1.0 - r2) * (1.0 - r2) * vAlpha * 0.65);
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

        this._initSnowfall();
        this._initPostPipeline();
    }

    triggerRewind() {
        this.rewindProgress = 1.0;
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
