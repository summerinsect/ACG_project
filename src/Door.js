import * as THREE from 'three';
import { Layout, Color } from './constant.js'

function distToSegment(p, a, b) { // p, a, b: Vector3
	const px = p.x, pz = p.z, ax = a.x, az = a.z, bx = b.x, bz = b.z;
	const abx = bx - ax, abz = bz - az;
	const s = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz)));
	const qx = ax + s * abx, qz = az + s * abz;   // 线段上离 P 最近的点
	return {
		dist: Math.hypot(px - qx, pz - qz),
		point: new THREE.Vector3(qx, 0, qz)
	};
}

class Door{
	constructor(levelManager, index) {
		this.game = levelManager.game;
		this.levelManager = levelManager;
		this.player = levelManager.player;
		this.index = index;
		const info = levelManager.doorInfo[index];
		const road = levelManager.roads[info.i];
		const offset = (Layout.platformInterval - Layout.platformSize) / 2;
		this.pressurePlateIndex = info.p;
		this.openByKey = (info.p == -1);
		{
			if (road.direction == 'z') {
				this.mesh = this.game.assets.get('door').clone();
				this.mesh.position.set(
					road.mesh.position.x,
					0,
					road.mesh.position.z + info.d * offset
				);
				this.mesh.rotateY(Math.PI / 2);
				this.leftDoorRoot = this.mesh.getObjectByName('左门');
				this.rightDoorRoot = this.mesh.getObjectByName('右门');
				levelManager.levelRoot.add(this.mesh);
			}
			else { // road.direction == 'x'
				this.mesh = this.game.assets.get('door').clone();
				this.mesh.position.set(
					road.mesh.position.x + info.d * offset,
					0,
					road.mesh.position.z
				);
				this.leftDoorRoot = this.mesh.getObjectByName('左门');
				this.rightDoorRoot = this.mesh.getObjectByName('右门');
				levelManager.levelRoot.add(this.mesh);
			}
		} // 创建门板
		this.setColor(this.pressurePlateIndex);
		this.opening = false;
		this.wasCollidingPlayer = false;
		this.collidedInTick = false;
		this.rotateSpeed = Math.PI;
		this.prevAngle = 0;
		this.currentAngle = 0;
		// 路的方向是 z，门垂直于路，门的方向就是 x
        this.dirVec = (road.direction == 'z' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1));
		{
			const ox = this.dirVec.z, oz = -this.dirVec.x;
			const roadPos = road.mesh.position, doorPos = this.leftDoorRoot.position;
            this.angleSign = (ox * (roadPos.x - doorPos.x) + oz * (roadPos.z - doorPos.z) > 0 ? 1 : -1);
		}
	}

	setColor(index) {
		const color = index == -1 ? Color.key : Color.pressurePlate[index];
		const baseColor = new THREE.Color(color);
		const darkColor = baseColor.clone().offsetHSL(0, 0.05, -0.12);
		this.mesh.traverse((child) => {
			if (child.isMesh && child.material?.name.includes('蓝色')) {
				child.material = child.material.clone();
				if (child.material.name == '蓝色') {
					child.material.color.copy(baseColor);
				}
				else { // 深蓝色
					child.material.color.copy(darkColor);
				}
			}
		});
	}

	prepareRound() {
		this.prevAngle = this.currentAngle = 0;
		this.opening = false;
		this.wasCollidingPlayer = false;
		this.collidedInTick = false;
		this.leftDoorRoot.rotation.y = 0;
		this.rightDoorRoot.rotation.y = 0;
	}

	tick() {
		this.prevAngle = this.currentAngle;
		if (this.opening) {
			this.currentAngle += this.rotateSpeed * this.game.TICK;
		}
		else {
			this.currentAngle -= this.rotateSpeed * this.game.TICK;
		}
		if (this.currentAngle >= Math.PI / 2) {
			this.currentAngle = Math.PI / 2;
		}
		if (this.currentAngle <= 0) {
			this.currentAngle = 0;
		}
		this.doorPlayerCollision(this.levelManager.player);
		if (this.collidedInTick) {
			if (!this.wasCollidingPlayer) {
				this.game.followCamera.addShake(0.55, { tag: 'collision', cooldownMs: 420 });
			}
			this.wasCollidingPlayer = true;
		} else if (this.wasCollidingPlayer) {
			// 分离超过滞回距离后再重置，避免贴门滑动反复触发
			const p = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
			const minDist = Math.min(this.distToLeftDoor(p).dist, this.distToRightDoor(p).dist);
			if (minDist > Layout.doorThickness / 2 + Layout.playerRadius + 0.08) {
				this.wasCollidingPlayer = false;
			}
		}
		this.collidedInTick = false;

		const nearKeyDoor = this.isNearClosedKeyDoor();
		if (nearKeyDoor) {
			if (this.player.keyCount > 0) this.levelManager.canOpenSomeDoor = true;
			else this.levelManager.nearLockedKeyDoor = true;
		}
	}

	update(alpha) {
		const angle = this.prevAngle + (this.currentAngle - this.prevAngle) * alpha;
		this.leftDoorRoot.rotation.y = angle * this.angleSign;
		this.rightDoorRoot.rotation.y = -angle * this.angleSign;
	}

	get leftAngle() { return this.currentAngle * this.angleSign; }
	get rightAngle() { return this.currentAngle * -this.angleSign; }

	distToLeftDoor(pos) {
		const width = Layout.roadSize / 2;
		const leftRotDirVec = this.dirVec.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.leftAngle);
		const la = new THREE.Vector3();
		this.leftDoorRoot.getWorldPosition(la); // 门轴静止可以直接取世界坐标
		const lb = new THREE.Vector3(la.x + width * leftRotDirVec.x, la.y, la.z + width * leftRotDirVec.z);
		return distToSegment(pos, la, lb);
	}

	distToRightDoor(pos) {
		const width = Layout.roadSize / 2;
		const rightRotDirVec = this.dirVec.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rightAngle);
		const ra = new THREE.Vector3();
		this.rightDoorRoot.getWorldPosition(ra);// 门轴静止可以直接取世界坐标
		const rb = new THREE.Vector3(ra.x - width * rightRotDirVec.x, ra.y, ra.z - width * rightRotDirVec.z);
		return distToSegment(pos, ra, rb);
	}

	isNearClosedKeyDoor() {
		if (this.opening) return false;
		if (!this.openByKey) return false;
		const p = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
		const dist = Math.min(this.distToLeftDoor(p).dist, this.distToRightDoor(p).dist);
		return dist <= Layout.doorOpenDist;
	}

	checkOpen() {
		if (this.player.keyCount <= 0) return false;
		return this.isNearClosedKeyDoor();
	}

	openWithKeyByPlayer() {
		if (!this.checkOpen()) return;
		this.player.keyCount--;
		this.opening = true;
		this.levelManager.statesThisRound.openDoor.push({
            tick: this.levelManager.tickCount,
            index: this.index,
        });
		this.game.audio.playSfx('doorUnlock', {
			worldPos: this.mesh.position,
			listenerPos: this.player.state,
			tag: `door:${this.index}`,
		});
		this.game.followCamera.addShake(0.38, { tag: 'unlock', cooldownMs: 250 });
	}

	openWithKeyByAgent() {
		if (this.opening) return;
		this.opening = true;
		this.game.audio.playSfx('doorUnlock', {
			worldPos: this.mesh.position,
			listenerPos: this.player.state,
			tag: `door:${this.index}`,
		});
	}

	doorPlayerCollision() {
		const thickness = Layout.doorThickness;
		const pr = Layout.playerRadius;
		let ppos = new THREE.Vector3(this.player.state.x, 0, this.player.state.z);
        let newX = ppos.x, newZ = ppos.z;
		let collided = false;
		const distToLeft = this.distToLeftDoor(ppos);
		if (distToLeft.dist + 1e-6 <= thickness / 2 + pr) {
			const overlap = thickness / 2 + pr - distToLeft.dist;
			const dx = ppos.x - distToLeft.point.x, dz = ppos.z - distToLeft.point.z;
			newX += dx / distToLeft.dist * overlap;
			newZ += dz / distToLeft.dist * overlap;
			if (overlap > 0.002) collided = true;
		}
		ppos = new THREE.Vector3(newX, 0, newZ);
		const distToRight = this.distToRightDoor(ppos);
		if (distToRight.dist + 1e-6 <= thickness / 2 + pr) {
			const overlap = thickness / 2 + pr - distToRight.dist;
			const dx = ppos.x - distToRight.point.x, dz = ppos.z - distToRight.point.z;
			newX += dx / distToRight.dist * overlap;
			newZ += dz / distToRight.dist * overlap;
			if (overlap > 0.002) collided = true;
		}
		if (collided) {
			this.collidedInTick = true;
		}
		this.player.move(newX, newZ);
	}
}

export { Door };