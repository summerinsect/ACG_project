import * as THREE from 'three';

export const Layout = Object.freeze({
    platformSize: 4,
    platformInterval: 7,
    // platformThickness: 0.5,
    roadSize: 1.2,
    roadOffset: 1,
    // doorHeight: 1.2,
    doorThickness: 0.0505,
    doorOpenDist: 0.85,
    pressurePlateRadius: 0.442,
    // pressurePlateThickness: 0.1,
    keyHeight: 0.5,
    keyScale: 1.85,
    keyPickDist: 0.5,
    playerRadius: 0.3,
    agentRadius: 0.3,
});

export const Color = Object.freeze({
    key: 0xffc90e, // also used for door opened with key 
    pressurePlate: [
        0x2e9bf5,
        0x24c788,
        0xf55365,
        0x7d5cff,
        0x91d93b,
        0xe64bc2,
        0x14c2c9,
    ], // also used for corresponding door
});


export const EndPointSignMesh = Object.freeze({
    rodGeometry: new THREE.BoxGeometry(0.1, 0.3, 0.1),
    plateGeometry: new THREE.BoxGeometry(0.1, 0.3, 0.5),
    material: new THREE.MeshStandardMaterial({ color: 0x1a1a1a }),
});
