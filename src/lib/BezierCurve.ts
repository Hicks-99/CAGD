import * as THREE from "three";
import type { Point, PointManager } from "./Point";
import type { VectorManager } from "./Vector";
import type { Viewport } from "./Viewport";

export type CurveAlgorithm = "deCasteljau" | "bernstein";

export const parameterRanges: Record<CurveAlgorithm, { min: number; max: number }> = {
	deCasteljau: { min: -1, max: 2 },
	bernstein: { min: 0, max: 1 },
};

export interface BezierCurveOptions {
	algorithm: CurveAlgorithm;
	parameter: number;
	showControlPolygon: boolean;
	showConstruction: boolean;
	showIntermediatePoints: boolean;
}

const samplesPerUnit = 200;
const levelColors = [0x2563eb, 0x16a34a, 0x9333ea, 0xd97706, 0x0891b2];

export function binomialCoefficient(n: number, k: number): number {
	if (k < 0 || k > n) return 0;
	let result = 1;
	for (let index = 1; index <= k; index++) {
		result = (result * (n - index + 1)) / index;
	}
	return result;
}

/** Bernstein polynomial B_i^n(t) = C(n, i) * t^i * (1 - t)^(n - i). */
export function bernsteinPolynomial(n: number, i: number, t: number): number {
	return binomialCoefficient(n, i) * t ** i * (1 - t) ** (n - i);
}

export class BezierCurve {
	private readonly group = new THREE.Group();
	private readonly curveMaterial = new THREE.LineBasicMaterial({
		color: 0xe11d48,
		depthTest: false,
	});
	private readonly extrapolatedCurveMaterial = new THREE.LineBasicMaterial({
		color: 0xfda4af,
		depthTest: false,
	});
	private readonly controlPolygonMaterial = new THREE.LineBasicMaterial({
		color: 0x9ca3af,
		depthTest: false,
	});
	private readonly constructionMaterials = levelColors.map(
		(color) => new THREE.LineBasicMaterial({ color, depthTest: false }),
	);
	private readonly pointGeometry = new THREE.CircleGeometry(0.045, 16);
	private readonly curvePointGeometry = new THREE.CircleGeometry(0.07, 24);
	private readonly curvePointMaterial = new THREE.MeshBasicMaterial({
		color: 0xe11d48,
		depthTest: false,
	});
	private readonly pointMaterials = levelColors.map(
		(color) => new THREE.MeshBasicMaterial({ color, depthTest: false }),
	);
	private readonly pointSubscriptions = new Map<Point, () => void>();
	private readonly dynamicGeometries: THREE.BufferGeometry[] = [];
	private readonly unsubscribeFromPoints: () => void;
	private readonly unsubscribeFromVectors: () => void;
	private options: BezierCurveOptions = {
		algorithm: "deCasteljau",
		parameter: 0.5,
		showControlPolygon: true,
		showConstruction: false,
		showIntermediatePoints: false,
	};

	constructor(
		private readonly scene: THREE.Scene,
		private readonly points: PointManager,
		private readonly vectors: VectorManager,
		private readonly viewport: Viewport,
	) {
		this.group.renderOrder = 5;
		this.scene.add(this.group);
		this.unsubscribeFromPoints = points.subscribe(this.syncPoints);
		this.unsubscribeFromVectors = vectors.subscribe(this.update);
		this.syncPoints();
	}

	public setOptions(options: BezierCurveOptions): void {
		const range = parameterRanges[options.algorithm];
		this.options = {
			...options,
			parameter: Math.min(range.max, Math.max(range.min, options.parameter)),
		};
		this.vectors.setVisible(this.options.showControlPolygon);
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

	private evaluate(controlPoints: THREE.Vector3[], t: number): THREE.Vector3 {
		return this.options.algorithm === "bernstein"
			? this.evaluateBernstein(controlPoints, t)
			: this.evaluateDeCasteljau(controlPoints, t);
	}

	private sampleCurve(controlPoints: THREE.Vector3[], from: number, to: number): THREE.Vector3[] {
		const samples = Math.max(2, Math.ceil((to - from) * samplesPerUnit));
		const curve: THREE.Vector3[] = [];
		for (let sample = 0; sample <= samples; sample++) {
			curve.push(this.evaluate(controlPoints, from + ((to - from) * sample) / samples));
		}
		return curve;
	}

	private getConnectedPointGroups(): Point[][] {
		const points = this.points.getPoints();
		const vectors = this.vectors.getVectors();
		const neighbors = new Map<Point, Set<Point>>();
		const outgoing = new Map<Point, Point[]>();
		const incomingCount = new Map<Point, number>();

		for (const point of points) {
			neighbors.set(point, new Set());
			outgoing.set(point, []);
			incomingCount.set(point, 0);
		}
		for (const vector of vectors) {
			neighbors.get(vector.from)?.add(vector.to);
			neighbors.get(vector.to)?.add(vector.from);
			outgoing.get(vector.from)?.push(vector.to);
			incomingCount.set(vector.to, (incomingCount.get(vector.to) ?? 0) + 1);
		}

		const visited = new Set<Point>();
		const groups: Point[][] = [];
		for (const point of points) {
			if (visited.has(point) || (neighbors.get(point)?.size ?? 0) === 0) continue;

			const component: Point[] = [];
			const pending = [point];
			visited.add(point);
			while (pending.length > 0) {
				const current = pending.pop()!;
				component.push(current);
				for (const neighbor of neighbors.get(current) ?? []) {
					if (!visited.has(neighbor)) {
						visited.add(neighbor);
						pending.push(neighbor);
					}
				}
			}

			const hasBranch = component.some(
				(candidate) =>
					(outgoing.get(candidate)?.length ?? 0) > 1 ||
					(incomingCount.get(candidate) ?? 0) > 1,
			);
			if (hasBranch) continue;

			const start = component.find((candidate) => incomingCount.get(candidate) === 0) ??
				points.find((candidate) => candidate === point)!;
			const ordered: Point[] = [];
			let current: Point | undefined = start;
			while (current && !ordered.includes(current)) {
				ordered.push(current);
				current = outgoing.get(current)?.[0];
			}
			if (ordered.length === component.length) groups.push(ordered);
		}
		return groups;
	}

	private readonly update = (): void => {
		this.clearGeometry();

		if (this.options.showControlPolygon) {
			for (const vector of this.vectors.getVectors()) {
				this.addLine(
					[
						new THREE.Vector3(vector.from.x, vector.from.y, 0),
						new THREE.Vector3(vector.to.x, vector.to.y, 0),
					],
					this.controlPolygonMaterial,
					0.45,
				);
			}
		}

		for (const group of this.getConnectedPointGroups()) {
			const controlPoints = group.map((point) => new THREE.Vector3(point.x, point.y, 0));
			const { min, max } = parameterRanges[this.options.algorithm];
			if (min < 0) {
				this.addLine(this.sampleCurve(controlPoints, min, 0), this.extrapolatedCurveMaterial, 0.5);
			}
			this.addLine(this.sampleCurve(controlPoints, 0, 1), this.curveMaterial, 0.55);
			if (max > 1) {
				this.addLine(this.sampleCurve(controlPoints, 1, max), this.extrapolatedCurveMaterial, 0.5);
			}

			if (
				this.options.algorithm === "deCasteljau" &&
				(this.options.showConstruction || this.options.showIntermediatePoints)
			) {
				this.drawDeCasteljauConstruction(controlPoints);
			}

			this.addPoint(
				this.evaluate(controlPoints, this.options.parameter),
				this.curvePointGeometry,
				this.curvePointMaterial,
				0.8,
			);
		}
		this.viewport.render();
	};

	private drawDeCasteljauConstruction(controlPoints: THREE.Vector3[]): void {
		const t = this.options.parameter;
		let level = controlPoints;
		let levelIndex = 0;
		while (level.length > 1) {
			const nextLevel: THREE.Vector3[] = [];
			for (let index = 0; index < level.length - 1; index++) {
				nextLevel.push(level[index].clone().lerp(level[index + 1], t));
			}
			levelIndex++;
			const colorIndex = (levelIndex - 1) % levelColors.length;
			if (this.options.showConstruction) {
				for (let index = 0; index < level.length - 1; index++) {
					const segment = [level[index], level[index + 1], nextLevel[index]];
					const ordered = this.orderAlongSegment(segment, t);
					this.addLine(ordered, this.constructionMaterials[colorIndex], 0.6 + levelIndex * 0.001);
				}
			}
			if (this.options.showIntermediatePoints) {
				for (const position of nextLevel) {
					this.addPoint(position, this.pointGeometry, this.pointMaterials[colorIndex], 0.7 + levelIndex * 0.001);
				}
			}
			level = nextLevel;
		}
	}

	private orderAlongSegment([a, b, p]: THREE.Vector3[], t: number): THREE.Vector3[] {
		if (t < 0) return [p, b];
		if (t > 1) return [a, p];
		return [a, b];
	}

	private evaluateDeCasteljau(points: THREE.Vector3[], t: number): THREE.Vector3 {
		let level = points.map((point) => point.clone());
		while (level.length > 1) {
			level = level.slice(0, -1).map((point, index) => point.lerp(level[index + 1], t));
		}
		return level[0];
	}

	private evaluateBernstein(points: THREE.Vector3[], t: number): THREE.Vector3 {
		const degree = points.length - 1;
		const result = new THREE.Vector3();
		for (let index = 0; index <= degree; index++) {
			result.addScaledVector(points[index], bernsteinPolynomial(degree, index, t));
		}
		return result;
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

	private addPoint(
		position: THREE.Vector3,
		geometry: THREE.BufferGeometry,
		material: THREE.Material,
		z: number,
	): void {
		const mesh = new THREE.Mesh(geometry, material);
		mesh.position.set(position.x, position.y, z);
		mesh.renderOrder = 6;
		this.group.add(mesh);
	}

	private clearGeometry(): void {
		for (const child of [...this.group.children]) this.group.remove(child);
		for (const geometry of this.dynamicGeometries) geometry.dispose();
		this.dynamicGeometries.length = 0;
	}

	public dispose(): void {
		this.unsubscribeFromPoints();
		this.unsubscribeFromVectors();
		this.vectors.setVisible(true);
		for (const unsubscribe of this.pointSubscriptions.values()) unsubscribe();
		this.pointSubscriptions.clear();
		this.clearGeometry();
		this.scene.remove(this.group);
		this.curveMaterial.dispose();
		this.extrapolatedCurveMaterial.dispose();
		this.controlPolygonMaterial.dispose();
		this.curvePointMaterial.dispose();
		for (const material of this.constructionMaterials) material.dispose();
		for (const material of this.pointMaterials) material.dispose();
		this.pointGeometry.dispose();
		this.curvePointGeometry.dispose();
	}
}
