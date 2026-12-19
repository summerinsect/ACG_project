import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
}

vec4 valueNoise3DGrad(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    vec3 u = f * f * (3.0 - 2.0 * f);
    vec3 du = 6.0 * f * (1.0 - f);

    float a = hash31(i + vec3(0.0, 0.0, 0.0));
    float b = hash31(i + vec3(1.0, 0.0, 0.0));
    float c = hash31(i + vec3(0.0, 1.0, 0.0));
    float d = hash31(i + vec3(1.0, 1.0, 0.0));
    float e = hash31(i + vec3(0.0, 0.0, 1.0));
    float f1 = hash31(i + vec3(1.0, 0.0, 1.0));
    float g = hash31(i + vec3(0.0, 1.0, 1.0));
    float h = hash31(i + vec3(1.0, 1.0, 1.0));

    float k0 = a;
    float k1 = b - a;
    float k2 = c - a;
    float k3 = e - a;
    float k4 = a - b - c + d;
    float k5 = a - c - e + g;
    float k6 = a - b - e + f1;
    float k7 = -a + b + c - d + e - f1 - g + h;

    float val = k0 + k1 * u.x + k2 * u.y + k3 * u.z
        + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x
        + k7 * u.x * u.y * u.z;
    vec3 grad = du * vec3(
        k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
        k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
        k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
    );
    return vec4(val, grad);
}
`;

function ensureCottageShadeAttribute(geometry, isCottage) {
    if (!geometry || geometry.getAttribute('aCottageShade')) return;
    const pos = geometry.getAttribute('position');
    if (!pos) return;

    geometry.computeBoundingBox();
    const minY = geometry.boundingBox ? geometry.boundingBox.min.y : 0;
    const maxY = geometry.boundingBox ? geometry.boundingBox.max.y : 1;
    const span = Math.max(maxY - minY, 0.001);

    const data = new Float32Array(pos.count * 2);
    const flag = isCottage ? 1.0 : 0.0;
    for (let i = 0; i < pos.count; i++) {
        data[i * 2] = (pos.getY(i) - minY) / span;
        data[i * 2 + 1] = flag;
    }
    geometry.setAttribute('aCottageShade', new THREE.BufferAttribute(data, 2));
}

export function createBaseSnowMaterial() {
    const mat = new THREE.MeshPhysicalMaterial({
        name: '积雪-地面',
        color: new THREE.Color('#eef4ff'),
        roughness: 0.85,
        metalness: 0,
        sheen: 0.65,
        sheenRoughness: 0.58,
        sheenColor: new THREE.Color('#dcebff'),
    });
    enhanceSnowMaterial(mat, { isCharacter: false });
    return mat;
}

export function enhanceSnowMaterial(mat, { isCharacter = false } = {}) {
    if (!mat || mat.userData.snowEnhanced) return mat;
    mat.userData.snowEnhanced = true;

    mat.color.set(isCharacter ? '#f4f8ff' : '#eef4ff');
    mat.roughness = isCharacter ? 0.82 : 0.85;
    mat.metalness = 0;
    if (mat.emissive) {
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
    }
    if ('sheen' in mat) {
        mat.sheen = isCharacter ? 0.72 : 0.65;
        mat.sheenRoughness = 0.58;
        if (mat.sheenColor) mat.sheenColor.set('#dcebff');
    }

    const cacheKey = isCharacter ? 'snow-plush-local-v2' : 'snow-plush-world-v2';
    mat.customProgramCacheKey = () => cacheKey;

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uUseLocal = { value: isCharacter ? 1.0 : 0.0 };
        shader.uniforms.uDriftFreq = { value: isCharacter ? 2.6 : 0.36 };
        shader.uniforms.uWaveFreq = { value: isCharacter ? 6.0 : 0.92 };
        shader.uniforms.uPowderFreq = { value: isCharacter ? 14.0 : 3.8 };
        shader.uniforms.uDriftBump = { value: isCharacter ? 0.055 : 0.17 };
        shader.uniforms.uWaveBump = { value: isCharacter ? 0.045 : 0.11 };
        shader.uniforms.uPowderBump = { value: isCharacter ? 0.035 : 0.065 };

        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                varying vec3 vSnowWorldPos;
                varying vec3 vSnowSamplePos;
                varying vec3 vSnowWorldNormal;
                varying vec3 vSnowBasisX;
                varying vec3 vSnowBasisY;
                varying vec3 vSnowBasisZ;
                uniform float uUseLocal;
                `
            )
            .replace(
                '#include <worldpos_vertex>',
                /* glsl */ `
                #include <worldpos_vertex>
                vec4 snowWp = modelMatrix * vec4(transformed, 1.0);
                vSnowWorldPos = snowWp.xyz;
                vSnowSamplePos = mix(snowWp.xyz, transformed, uUseLocal);
                vSnowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
                mat3 snowMv3 = mat3(modelViewMatrix);
                vSnowBasisX = normalize(snowMv3[0]);
                vSnowBasisY = normalize(snowMv3[1]);
                vSnowBasisZ = normalize(snowMv3[2]);
                `
            );

        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                varying vec3 vSnowWorldPos;
                varying vec3 vSnowSamplePos;
                varying vec3 vSnowWorldNormal;
                varying vec3 vSnowBasisX;
                varying vec3 vSnowBasisY;
                varying vec3 vSnowBasisZ;
                uniform float uUseLocal;
                uniform float uDriftFreq;
                uniform float uWaveFreq;
                uniform float uPowderFreq;
                uniform float uDriftBump;
                uniform float uWaveBump;
                uniform float uPowderBump;
                ${NOISE_GLSL}
                `
            )
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                #include <color_fragment>
                vec4 snowDrift = valueNoise3DGrad(vSnowSamplePos * uDriftFreq);
                vec4 snowWave = valueNoise3DGrad(vSnowSamplePos * uWaveFreq);
                vec4 snowPowder = valueNoise3DGrad(vSnowSamplePos * uPowderFreq);

                // 参考图风格的核心：顶面柔亮奶白，圆角侧缘与雪坡过渡到清透冰蓝紫
                vec3 wNorm = normalize(vSnowWorldNormal);
                float upMask = smoothstep(0.18, 0.92, wNorm.y);
                vec3 slopeBlue = vec3(0.76, 0.86, 1.04);
                vec3 topCream = vec3(1.04, 1.03, 1.02);
                vec3 curvatureTint = mix(slopeBlue, topCream, upMask);

                // 低洼雪地与高处平台/屋顶雪帽拉出层次，俯视时不再糊成一片灰白
                float groundDepth = (1.0 - uUseLocal) * smoothstep(-0.3, -2.2, vSnowWorldPos.y);
                vec3 heightTint = mix(vec3(1.03, 1.03, 1.04), vec3(0.86, 0.91, 1.03), groundDepth);

                // 柔和风吹雪丘起伏色差（无硬噪点/网格斑点）
                float driftVar = mix(0.93, 1.05, snowDrift.x * 0.65 + snowWave.x * 0.35);
                diffuseColor.rgb *= curvatureTint * heightTint * driftVar;
                `
            )
            .replace(
                '#include <roughnessmap_fragment>',
                /* glsl */ `
                #include <roughnessmap_fragment>
                roughnessFactor = clamp(
                    roughnessFactor + (snowDrift.x - 0.5) * 0.16 + (snowWave.x - 0.5) * 0.10,
                    0.68,
                    0.95
                );
                `
            )
            .replace(
                '#include <normal_fragment_maps>',
                /* glsl */ `
                #include <normal_fragment_maps>
                float snowPowderFade = smoothstep(42.0, 10.0, length(cameraPosition - vSnowWorldPos));
                vec3 snowGrad = snowDrift.yzw * uDriftBump
                    + snowWave.yzw * uWaveBump
                    + snowPowder.yzw * (uPowderBump * snowPowderFade);
                vec3 snowGradView = uUseLocal > 0.5
                    ? (vSnowBasisX * snowGrad.x + vSnowBasisY * snowGrad.y + vSnowBasisZ * snowGrad.z)
                    : (mat3(viewMatrix) * snowGrad);
                snowGradView -= normal * dot(snowGradView, normal);
                normal = normalize(normal - snowGradView);
                `
            )
            .replace(
                '#include <lights_fragment_end>',
                /* glsl */ `
                #include <lights_fragment_end>
                // 棉花糖般蓬松粉雪的柔和边缘散射与冷蓝暗部包裹感
                float snowNdotV = clamp(dot(normal, geometryViewDir), 0.0, 1.0);
                float snowRim = pow(1.0 - snowNdotV, 2.2);
                vec3 snowWorldN = normalize(vSnowWorldNormal);
                float topGlow = smoothstep(0.4, 1.0, snowWorldN.y);
                reflectedLight.indirectDiffuse += vec3(0.07, 0.11, 0.19) * snowRim * diffuseColor.rgb;
                reflectedLight.indirectDiffuse += vec3(0.04, 0.045, 0.055) * topGlow * diffuseColor.rgb;
                `
            );
    };

    mat.needsUpdate = true;
    return mat;
}

export function enhanceCottageMaterial(mat) {
    if (!mat || mat.userData.cottageEnhanced) return mat;
    mat.userData.cottageEnhanced = true;

    const isTrim = mat.name.includes('浅');

    // 拉开马卡龙主墙（柔和哑光）与浅色边框（柔光漆木）的色彩与粗糙度层次，不压暗整体亮度
    if (isTrim) {
        mat.color.offsetHSL(0, 0.05, 0.04);
        mat.roughness = 0.56;
    } else {
        mat.color.offsetHSL(0, 0.14, 0.02);
        mat.roughness = 0.88;
    }
    mat.metalness = 0;

    const cacheKey = isTrim ? 'cottage-trim-v3' : 'cottage-wall-v3';
    mat.customProgramCacheKey = () => cacheKey;

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uIsTrim = { value: isTrim ? 1.0 : 0.0 };

        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                attribute vec2 aCottageShade;
                varying vec3 vCottageWorldPos;
                varying vec3 vCottageLocalPos;
                varying vec3 vCottageWorldNormal;
                varying vec2 vCottageShade;
                `
            )
            .replace(
                '#include <worldpos_vertex>',
                /* glsl */ `
                #include <worldpos_vertex>
                vCottageWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vCottageLocalPos = transformed;
                vCottageWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
                vCottageShade = aCottageShade;
                `
            );

        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                varying vec3 vCottageWorldPos;
                varying vec3 vCottageLocalPos;
                varying vec3 vCottageWorldNormal;
                varying vec2 vCottageShade;
                uniform float uIsTrim;
                ${NOISE_GLSL}
                `
            )
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                #include <color_fragment>
                float isCottage = vCottageShade.y;

                // 仅在小屋竖直墙面保留干净的横向木板条纹（无大块噪点、无暗色伪阴影）
                vec3 wNorm = normalize(vCottageWorldNormal);
                float wallVertical = 1.0 - smoothstep(0.45, 0.8, abs(wNorm.y));
                float plankCoord = vCottageLocalPos.y * 1.45;
                float plankId = floor(plankCoord);
                float plankPhase = fract(plankCoord);
                float plankEdge = smoothstep(0.0, 0.06, plankPhase) * smoothstep(1.0, 0.94, plankPhase);
                float plankTone = 0.985 + 0.05 * hash31(vec3(plankId, 1.37, 2.91));
                float plankMask = isCottage * wallVertical * mix(0.85, 0.45, uIsTrim);
                float plankFactor = mix(1.0, plankTone * mix(0.975, 1.025, plankEdge), plankMask);

                diffuseColor.rgb *= plankFactor;
                `
            )
            .replace(
                '#include <normal_fragment_maps>',
                /* glsl */ `
                #include <normal_fragment_maps>
                float cottageDetailFade = smoothstep(68.0, 16.0, length(cameraPosition - vCottageWorldPos));
                float plankSlope = cos(vCottageLocalPos.y * 1.45 * 6.2831853) * 0.08 * vCottageShade.y * (1.0 - smoothstep(0.45, 0.8, abs(normalize(vCottageWorldNormal).y)));
                vec3 cottageGrad = vec3(0.0, plankSlope * cottageDetailFade, 0.0);
                vec3 cottageGradView = mat3(viewMatrix) * cottageGrad;
                cottageGradView -= normal * dot(cottageGradView, normal);
                normal = normalize(normal - cottageGradView);
                `
            );
    };

    mat.needsUpdate = true;
    return mat;
}

let sharedIceSnowmanMat = null;
let sharedIceHatMat = null;

export function createIceSnowmanHatMaterial() {
    if (sharedIceHatMat) return sharedIceHatMat;

    sharedIceHatMat = new THREE.MeshStandardMaterial({
        name: '冰蓝分身帽子',
        color: new THREE.Color('#f294aa'),
        roughness: 0.90,
        metalness: 0.0,
    });
    return sharedIceHatMat;
}

export function createIceSnowmanMaterial() {
    if (sharedIceSnowmanMat) return sharedIceSnowmanMat;

    const mat = new THREE.MeshPhysicalMaterial({
        name: '冰蓝分身雪球',
        color: new THREE.Color('#4ec4ff'),
        roughness: 0.65,
        metalness: 0.0,
        ior: 1.31,
        reflectivity: 0.5,
        clearcoat: 0,
        envMapIntensity: 1.4,
        transparent: false,
    });

    mat.customProgramCacheKey = () => 'ice-snowman-v4';
    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                varying vec3 vIceWorldNormal;
                `
            )
            .replace(
                '#include <worldpos_vertex>',
                /* glsl */ `
                #include <worldpos_vertex>
                vIceWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
                `
            );

        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                /* glsl */ `
                #include <common>
                varying vec3 vIceWorldNormal;
                `
            )
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                #include <color_fragment>
                vec3 iceWN0 = normalize(vIceWorldNormal);
                float iceTopGrad = smoothstep(-0.6, 0.85, iceWN0.y);
                diffuseColor.rgb *= mix(vec3(0.62, 0.86, 1.08), vec3(0.95, 1.05, 1.12), iceTopGrad);
                `
            )
            .replace(
                '#include <lights_fragment_end>',
                /* glsl */ `
                #include <lights_fragment_end>
                float iceNdotV = clamp(dot(normal, geometryViewDir), 0.0, 1.0);
                float iceFresnel = pow(1.0 - iceNdotV, 2.5);
                float iceCore = pow(iceNdotV, 1.6);

                // 清掉点光/方向光在球面聚出的圆形直接高光斑，只保留清透冰蓝色调与柔和边缘冰光
                reflectedLight.directSpecular = vec3(0.0);
                vec3 iceWN = normalize(vIceWorldNormal);
                float bottomCaustic = smoothstep(0.15, -0.75, iceWN.y);
                reflectedLight.indirectDiffuse += vec3(0.05, 0.24, 0.36) * bottomCaustic * (0.4 + 0.6 * iceCore);
                reflectedLight.indirectSpecular += vec3(0.45, 0.82, 1.12) * iceFresnel;
                `
            );
    };

    mat.needsUpdate = true;
    sharedIceSnowmanMat = mat;
    return mat;
}

export function enhanceModelMaterials(assetName, root) {
    const isSnowman = assetName === 'snowman';
    let sharedGroundSnow = null;

    root.traverse((child) => {
        if (!child.isMesh) return;

        // background.glb 的地面网格在 Blender 中未指定材质，统一赋予与其他雪面一致的积雪材质
        if (assetName === 'background' && child.name === '平面') {
            if (!sharedGroundSnow) sharedGroundSnow = createBaseSnowMaterial();
            child.material = sharedGroundSnow;
            return;
        }

        const mat = child.material;
        if (!mat || !mat.name) return;

        if (mat.name.includes('积雪') || mat.name === '雪人头' || mat.name === '雪人身子') {
            enhanceSnowMaterial(mat, { isCharacter: isSnowman });
        } else if (mat.name.startsWith('小屋-')) {
            const isCottage = child.name.startsWith('小屋') || (child.parent?.name?.startsWith('小屋') ?? false);
            ensureCottageShadeAttribute(child.geometry, isCottage);
            enhanceCottageMaterial(mat);
        }
    });
}
