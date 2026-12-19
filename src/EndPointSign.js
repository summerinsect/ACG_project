import * as THREE from 'three';

const BASE_RADIUS = 0.60;
const INNER_RADIUS = 0.44;
const BASE_TOP_Y = 0.16;
const INNER_TOP_Y = 0.25;
const SPARKLE_COUNT = 10;

const SPARKLE_VERTEX_SHADER = /* glsl */ `
attribute vec4 aSparkle; // x: angle, y: radius, z: phase, w: size
uniform float uTime;
uniform float uPixelRatio;
uniform float uBoost;

varying float vAlpha;

void main() {
    float cycle = fract(uTime * (0.28 + uBoost * 0.35) + aSparkle.z);
    float angle = aSparkle.x + uTime * (0.35 + uBoost * 0.9);
    float rad = aSparkle.y * (1.0 + uBoost * 0.35);
    float x = cos(angle) * rad;
    float z = sin(angle) * rad;
    float y = -0.32 + cycle * (0.95 + uBoost * 0.4);

    float twinkle = sin(cycle * 3.14159265);
    twinkle = pow(max(twinkle, 0.0), 1.4) * (0.55 + 0.45 * sin(uTime * 6.0 + aSparkle.z * 25.0));
    vAlpha = twinkle;

    vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
    float dist = max(0.5, -mvPos.z);
    gl_PointSize = clamp(aSparkle.w * uPixelRatio * (52.0 / dist) * (0.65 + 0.55 * twinkle), 2.0, 26.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;
}
`;

const SPARKLE_FRAGMENT_SHADER = /* glsl */ `
varying float vAlpha;

void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    vec2 ap = abs(p);

    // 清晰的四角星芒（✦）：柔和发光核 + 十字星射线
    float core = exp(-dot(p, p) * 7.5);
    float crossH = exp(-ap.y * 10.0) * smoothstep(1.0, 0.05, ap.x);
    float crossV = exp(-ap.x * 10.0) * smoothstep(1.0, 0.05, ap.y);
    float shape = clamp(core * 0.9 + (crossH + crossV) * 0.65, 0.0, 1.0);
    if (shape < 0.02) discard;

    // HDR 暖金白，刚好触发柔和 Bloom 泛光
    vec3 col = mix(vec3(1.9, 1.45, 0.55), vec3(2.2, 2.05, 1.45), core);
    gl_FragColor = vec4(col, shape * vAlpha * 0.92);
}
`;

function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

class EndPointSign {
    constructor(levelManager) {
        this.levelManager = levelManager;
        this.root = this.levelManager.game.assets.get('endPointSign').clone();
        this.levelManager.levelRoot.add(this.root);

        const ep = this.levelManager.endPoint;
        const plat = this.levelManager.platformInfo[ep.i];
        this.worldPos = new THREE.Vector3(plat.x + ep.x, 0, plat.z + ep.z);
        this.root.position.copy(this.worldPos);
        this.root.rotation.y = ep.facing;

        this.time = 0;
        this.celebrating = false;
        this.celebrateElapsed = 0;
        this.starBaseY = 0.93;
        this.starPivot = null;
        this.starMaterial = null;
        this.baseEmissiveIntensity = 1.3;

        this._setupModel();
        this._setupSparkles();
    }

    _setupModel() {
        const starNode = this.root.getObjectByName('星星');

        this.root.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            const name = child.material.name || '';

            if (name === '终点底座装饰') {
                child.castShadow = false;
                child.receiveShadow = false;
                child.material = child.material.clone();
                child.material.emissiveIntensity = 3.0;
            } else if (name === '终点五角星') {
                child.castShadow = false;
                child.material = child.material.clone();
                this.starMaterial = child.material;
                this.baseEmissiveIntensity = child.material.emissiveIntensity || 1.3;
            }
        });

        if (starNode && starNode.parent) {
            this.starBaseY = starNode.position.y;
            this.starPivot = new THREE.Group();
            this.starPivot.position.set(0, this.starBaseY, 0);
            starNode.parent.add(this.starPivot);
            starNode.position.set(0, 0, 0);
            this.starPivot.add(starNode);
        }
    }

    _setupSparkles() {
        const anchor = this.starPivot || this.root;
        const positions = new Float32Array(SPARKLE_COUNT * 3);
        const data = new Float32Array(SPARKLE_COUNT * 4);

        for (let i = 0; i < SPARKLE_COUNT; i++) {
            data[i * 4] = (i / SPARKLE_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
            data[i * 4 + 1] = 0.42 + Math.random() * 0.36;
            data[i * 4 + 2] = Math.random();
            data[i * 4 + 3] = 0.95 + Math.random() * 0.75;
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('aSparkle', new THREE.BufferAttribute(data, 4));

        this.sparkleMat = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
                uBoost: { value: 0 },
            },
            vertexShader: SPARKLE_VERTEX_SHADER,
            fragmentShader: SPARKLE_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        });

        this.sparkles = new THREE.Points(geo, this.sparkleMat);
        this.sparkles.frustumCulled = false;
        this.sparkles.renderOrder = 3;
        anchor.add(this.sparkles);
    }

    getSurfaceHeight(x, z) {
        const dist = Math.hypot(x - this.worldPos.x, z - this.worldPos.z);
        if (dist >= BASE_RADIUS + 0.14) return 0;
        const outerT = smoothstep(BASE_RADIUS + 0.14, BASE_RADIUS - 0.08, dist);
        const baseH = BASE_TOP_Y * outerT;
        if (dist >= INNER_RADIUS + 0.08) return baseH;
        const innerT = smoothstep(INNER_RADIUS + 0.08, INNER_RADIUS - 0.06, dist);
        return baseH + (INNER_TOP_Y - BASE_TOP_Y) * innerT;
    }

    startCelebration() {
        this.celebrating = true;
        this.celebrateElapsed = 0;
    }

    resetCelebration() {
        this.celebrating = false;
        this.celebrateElapsed = 0;
        if (this.starPivot) {
            this.starPivot.position.y = this.starBaseY;
            this.starPivot.scale.setScalar(1);
        }
        if (this.sparkleMat) {
            this.sparkleMat.uniforms.uBoost.value = 0;
        }
        if (this.starMaterial) {
            this.starMaterial.emissiveIntensity = this.baseEmissiveIntensity;
        }
    }

    update(frameDt) {
        this.time += frameDt;

        if (this.sparkleMat) {
            this.sparkleMat.uniforms.uTime.value = this.time;
            this.sparkleMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
        }

        if (!this.starPivot) return;

        if (this.celebrating) {
            this.celebrateElapsed += frameDt;
            const t = Math.min(1, this.celebrateElapsed / 1.1);
            const easeOut = 1 - Math.pow(1 - t, 3);
            this.starPivot.rotation.y += frameDt * (Math.PI * (0.4 + 1.5 * (1 - t * 0.45)));
            this.starPivot.position.y = this.starBaseY + easeOut * 0.85;
            const pop = 1 + Math.sin(Math.min(1, t * 2.5) * Math.PI) * 0.22;
            this.starPivot.scale.setScalar(pop);
            if (this.starMaterial) {
                this.starMaterial.emissiveIntensity = this.baseEmissiveIntensity + 0.9 * (1 - t * 0.35);
            }
            if (this.sparkleMat) {
                this.sparkleMat.uniforms.uBoost.value = 1 - t * 0.3;
            }
            return;
        }

        // 常态舒缓自转（约 7 秒一圈）+ 轻柔上下悬浮 + 细腻呼吸金辉
        this.starPivot.rotation.y += frameDt * (Math.PI * 0.28);
        this.starPivot.position.y = this.starBaseY + Math.sin(this.time * 1.8) * 0.055;
        if (this.starMaterial) {
            const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.8);
            this.starMaterial.emissiveIntensity = this.baseEmissiveIntensity * (0.92 + 0.26 * pulse);
        }
    }
}

export { EndPointSign };
