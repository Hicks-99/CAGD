import * as THREE from "three";
import type { Point, PointManager } from "./Point";
import type { Viewport } from "./Viewport";

const deCasteljauParameterMin = -1;
const deCasteljauParameterMax = 2;
const curveSamples = 240;

export type CurveAlgorithm = "deCasteljau" | "bernstein";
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
	private algorithm: CurveAlgorithm = "bernstein";
	private showConstruction = false;
	private showBernsteinPolynomials = true;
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
		algorithm: CurveAlgorithm = "deCasteljau",
		showBernsteinPolynomials = false,
	): void {
		this.algorithm = algorithm;
		this.parameter = algorithm === "bernstein"
			? Math.min(1, Math.max(0, parameter))
			: Math.min(deCasteljauParameterMax, Math.max(deCasteljauParameterMin, parameter));
		this.showConstruction = showConstruction;
		this.showIntermediatePoints = showIntermediatePoints;
		this.showBernsteinPolynomials = showBernsteinPolynomials;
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
			const progress = sample / curveSamples;
			const t = this.algorithm === "bernstein"
				? progress
				: deCasteljauParameterMin +
					(progress * (deCasteljauParameterMax - deCasteljauParameterMin));
			curve.push(
				this.algorithm === "bernstein"
					? this.evaluateBernstein(controlPoints, t)
					: this.evaluateDeCasteljau(controlPoints, t),
			);
		}
		this.addLine(curve, this.curveMaterial, 0.55);

		if (this.showBernsteinPolynomials) {
			this.drawBernsteinPolynomials(controlPoints.length);
		}

		if (this.algorithm === "deCasteljau" && (this.showConstruction || this.showIntermediatePoints)) {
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

	private evaluateDeCasteljau(points: THREE.Vector3[], t: number): THREE.Vector3 {
		let level = points.map((point) => point.clone());
		while (level.length > 1) {
			level = level.slice(0, -1).map((point, index) =>
				point.lerp(level[index + 1], t),
			);
		}
		return level[0];
	}

	private evaluateBernstein(points: THREE.Vector3[], t: number): THREE.Vector3 {
		const degree = points.length - 1;
		const result = new THREE.Vector3();
		for (let index = 0; index <= degree; index++) {
			const weight = this.binomialCoefficient(degree, index) *
				(1 - t) ** (degree - index) * t ** index;
			result.addScaledVector(points[index], weight);
		}
		return result;
	}

	private binomialCoefficient(n: number, k: number): number {
		let result = 1;
		for (let index = 1; index <= k; index++) {
			result = (result * (n - index + 1)) / index;
		}
		return result;
	}

	private drawBernsteinPolynomials(controlPointCount: number): void {
		const domainStart = 0;
		const domainEnd = 1;
		const amplitude = Math.max(0.8, Math.min(2.5, controlPointCount * 0.25));
		for (let index = 0; index < controlPointCount; index++) {
			const samples: THREE.Vector3[] = [];
			for (let sample = 0; sample <= curveSamples; sample++) {
				const t = sample / curveSamples;
				const value = this.binomialCoefficient(controlPointCount - 1, index) *
					(1 - t) ** (controlPointCount - index - 1) * t ** index;
				samples.push(new THREE.Vector3(domainStart + t * (domainEnd - domainStart), value * amplitude, 0));
			}
			this.addLine(samples, this.constructionMaterials[index % levelColors.length], 0.4 + index * 0.001);
		}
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
