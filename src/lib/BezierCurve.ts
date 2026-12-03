import * as THREE from "three";
import type { Point, PointManager } from "./Point";
import type { Viewport } from "./Viewport";

const parameterMin = -1;
const parameterMax = 2;
const curveSamples = 240;
const levelColors = [0x2563eb, 0x16a34a, 0x9333ea, 0xd97706, 0x0891b2];

export class BezierCurve {
	private readonly group = new THREE.Group();
	private readonly curveMaterial = new THREE.LineBasicMaterial({
		color: 0xe11d48,
		depthTest: false,
	});
	private readonly constructionMaterials = levelColors.map(
		(color) => new THREE.LineBasicMaterial({ color, depthTest: false }),
	);
	private readonly pointGeometry = new THREE.CircleGeometry(0.045, 16);
	private readonly pointMaterials = levelColors.map(
		(color) => new THREE.MeshBasicMaterial({ color, depthTest: false }),
	);
	private readonly pointSubscriptions = new Map<Point, () => void>();
	private readonly dynamicGeometries: THREE.BufferGeometry[] = [];
	private readonly dynamicMeshes: THREE.Mesh[] = [];
	private readonly unsubscribeFromPoints: () => void;
	private parameter = 0.5;
	private showConstruction = false;
	private showIntermediatePoints = false;

	constructor(
		private readonly scene: THREE.Scene,
		private readonly points: PointManager,
		private readonly viewport: Viewport,
	) {
		this.group.renderOrder = 5;
		this.scene.add(this.group);
		this.unsubscribeFromPoints = points.subscribe(this.syncPoints);
		this.syncPoints();
	}

	public setOptions(
		parameter: number,
		showConstruction: boolean,
		showIntermediatePoints: boolean,
	): void {
		this.parameter = Math.min(parameterMax, Math.max(parameterMin, parameter));
		this.showConstruction = showConstruction;
		this.showIntermediatePoints = showIntermediatePoints;
		this.update();
	}

	private readonly syncPoints = (): void => {
		const currentPoints = new Set(this.points.getPoints());
		for (const [point, unsubscribe] of this.pointSubscriptions) {
			if (!currentPoints.has(point)) {
				unsubscribe();
				this.pointSubscriptions.delete(point);
			}
		}
		for (const point of currentPoints) {
			if (!this.pointSubscriptions.has(point)) {
				this.pointSubscriptions.set(point, point.subscribe(this.update));
			}
		}
		this.update();
	};

	private readonly update = (): void => {
		this.clearGeometry();
		const controlPoints = this.points.getPoints().map(
			(point) => new THREE.Vector3(point.x, point.y, 0.5),
		);
		if (controlPoints.length < 2) {
			this.viewport.render();
			return;
		}

		const curve: THREE.Vector3[] = [];
		for (let sample = 0; sample <= curveSamples; sample++) {
			const t = parameterMin + (parameterMax - parameterMin) * (sample / curveSamples);
			curve.push(this.evaluate(controlPoints, t));
		}
		this.addLine(curve, this.curveMaterial, 0.55);

		if (this.showConstruction || this.showIntermediatePoints) {
			let level = controlPoints;
			let levelIndex = 0;
			while (level.length > 1) {
				const nextLevel: THREE.Vector3[] = [];
				for (let index = 0; index < level.length - 1; index++) {
					nextLevel.push(level[index].clone().lerp(level[index + 1], this.parameter));
				}
				levelIndex++;
				const colorIndex = (levelIndex - 1) % levelColors.length;
				if (this.showConstruction) {
					this.addLine(level, this.constructionMaterials[colorIndex], 0.6 + levelIndex * 0.001);
				}
				if (this.showIntermediatePoints) {
					for (const position of nextLevel) {
						const mesh = new THREE.Mesh(this.pointGeometry, this.pointMaterials[colorIndex]);
						mesh.position.copy(position);
						mesh.position.z = 0.7 + levelIndex * 0.001;
						mesh.renderOrder = 6;
						this.group.add(mesh);
						this.dynamicMeshes.push(mesh);
					}
				}
				level = nextLevel;
			}
		}
		this.viewport.render();
	};

	private evaluate(points: THREE.Vector3[], t: number): THREE.Vector3 {
		let level = points.map((point) => point.clone());
		while (level.length > 1) {
			level = level.slice(0, -1).map((point, index) =>
				point.lerp(level[index + 1], t),
			);
		}
		return level[0];
	}

	private addLine(points: THREE.Vector3[], material: THREE.LineBasicMaterial, z: number): void {
		if (points.length < 2) return;
		const geometry = new THREE.BufferGeometry().setFromPoints(
			points.map((point) => new THREE.Vector3(point.x, point.y, z)),
		);
		const line = new THREE.Line(geometry, material);
		line.renderOrder = 5;
		this.group.add(line);
		this.dynamicGeometries.push(geometry);
	}

	private clearGeometry(): void {
		for (const child of [...this.group.children]) this.group.remove(child);
		for (const geometry of this.dynamicGeometries) geometry.dispose();
		this.dynamicGeometries.length = 0;
		this.dynamicMeshes.length = 0;
	}

	public dispose(): void {
		this.unsubscribeFromPoints();
		for (const unsubscribe of this.pointSubscriptions.values()) unsubscribe();
		this.pointSubscriptions.clear();
		this.clearGeometry();
		this.scene.remove(this.group);
		this.curveMaterial.dispose();
		for (const material of this.constructionMaterials) material.dispose();
		for (const material of this.pointMaterials) material.dispose();
		this.pointGeometry.dispose();
	}
}
