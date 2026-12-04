import { Point } from "./Point";
import * as THREE from "three";
import type { Viewport } from "./Viewport";

export class Vector {
	private readonly arrow: THREE.ArrowHelper;
	private readonly unsubscribeFrom: () => void;
	private readonly unsubscribeTo: () => void;

	constructor(
		public from: Point,
		public to: Point,
		private readonly scene: THREE.Scene,
	) {
		this.arrow = new THREE.ArrowHelper(
			new THREE.Vector3(0, 1, 0),
			new THREE.Vector3(from.x, from.y, 0),
			0,
			0x0000ff,
			0.18,
			0.08,
		);
		this.arrow.position.z = 1;

		this.unsubscribeFrom = this.from.subscribe(() => this.update());
		this.unsubscribeTo = this.to.subscribe(() => this.update());

		this.scene.add(this.arrow);
		this.update();
	}

	public dispose(): void {
		this.scene.remove(this.arrow);
		this.unsubscribeFrom();
		this.unsubscribeTo();
	}

	public setVisible(visible: boolean): void {
		this.arrow.visible = visible;
	}

	public update(): void {
		const start = new THREE.Vector3(this.from.x, this.from.y, 0);
		const end = new THREE.Vector3(this.to.x, this.to.y, 0);
		const direction = end.clone().sub(start);
		const length = direction.length();

		this.arrow.position.copy(start);
		this.arrow.setDirection(
			direction.lengthSq() > 0
				? direction.normalize()
				: new THREE.Vector3(0, 1, 0),
		);
		this.arrow.setLength(length, 0.18, 0.08);
	}
}

export class VectorManager {
	private readonly vectors: Vector[] = [];
	private readonly listeners = new Set<() => void>();
	private vectorsVisible = true;

	constructor(
		private readonly scene: THREE.Scene,
		private readonly viewport: Viewport,
	) {}

	public addVector(from: Point, to: Point): Vector {
		const vector = new Vector(from, to, this.scene);
		vector.setVisible(this.vectorsVisible);
		this.vectors.push(vector);
		this.notify();
		this.viewport.render();
		return vector;
	}

	public subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		for (const listener of this.listeners) listener();
	}

	public getVectors(): Vector[] {
		return this.vectors;
	}

	public setVisible(visible: boolean): void {
		if (this.vectorsVisible === visible) {
			return;
		}

		this.vectorsVisible = visible;
		for (const vector of this.vectors) {
			vector.setVisible(visible);
		}
		this.viewport.render();
	}

	public getVectorAtPosition(
		x: number,
		y: number,
		maxDistance: number,
	): { vector: Vector; point: THREE.Vector2 } | null {
		let closest:
			| { vector: Vector; point: THREE.Vector2; distanceSquared: number }
			| null = null;
		const maxDistanceSquared = maxDistance * maxDistance;

		for (const vector of this.vectors) {
			const dx = vector.to.x - vector.from.x;
			const dy = vector.to.y - vector.from.y;
			const lengthSquared = dx * dx + dy * dy;
			if (lengthSquared === 0) {
				continue;
			}

			const projection = Math.max(
				0,
				Math.min(
					1,
					((x - vector.from.x) * dx + (y - vector.from.y) * dy) /
						lengthSquared,
				),
			);
			const point = new THREE.Vector2(
				vector.from.x + projection * dx,
				vector.from.y + projection * dy,
			);
			const distanceSquared = (x - point.x) ** 2 + (y - point.y) ** 2;

			if (
				distanceSquared <= maxDistanceSquared &&
				(!closest || distanceSquared < closest.distanceSquared)
			) {
				closest = { vector, point, distanceSquared };
			}
		}

		return closest
			? { vector: closest.vector, point: closest.point }
			: null;
	}

	public removeVector(vector: Vector): void {
		const index = this.vectors.indexOf(vector);
		if (index === -1) {
			return;
		}

		vector.dispose();
		this.vectors.splice(index, 1);
		this.notify();
		this.viewport.render();
	}
}
