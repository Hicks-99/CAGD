<script lang="ts">
	import { onMount } from "svelte";
	import * as THREE from "three";
	import { getContext } from "svelte";
	import { Viewport } from "../Viewport";
	import { CoordSystem } from "../CoordSystem";
	import { Tools } from "../tools.svelte.ts";
	import { type Toolbar, SceneState } from "../state.svelte.ts";
	import { PointManager } from "../Point";
	import { VectorManager } from "../Vector";
	import { BezierCurve, parameterRanges, type CurveAlgorithm } from "../BezierCurve";
	import BernsteinPlot from "./BernsteinPlot.svelte";

	let { polygon }: { polygon: THREE.Vector2[] | null } = $props();
	const toolbar: Toolbar = getContext("toolbar");
	let sceneState: SceneState | null = $state(null);
	let bezierCurve: BezierCurve | null = $state(null);
	let isInitialized = $state(false);
	let parameter = $state(0.5);
	let algorithm = $state<CurveAlgorithm>("bernstein");
	let showControlPolygon = $state(true);
	let showConstruction = $state(false);
	let showIntermediatePoints = $state(false);
	let showBernsteinPolynomials = $state(true);
	let controlPointCount = $state(0);
	let parameterRange = $derived(parameterRanges[algorithm]);

	function onAlgorithmChange(): void {
		parameter = Math.min(parameterRange.max, Math.max(parameterRange.min, parameter));
	}

	function curveOptions() {
		return {
			algorithm,
			parameter,
			showControlPolygon,
			showConstruction,
			showIntermediatePoints,
		};
	}

	let canvasRef!: HTMLCanvasElement;
	let canvasWidth = $state(0);
	let canvasHeight = $state(0);
	let canvasAspect = $derived.by(() => {
		if (canvasHeight === 0) {
			return 1;
		}
		return canvasWidth / canvasHeight;
	});

	const frustumSize = 10;

	let scene: THREE.Scene;
	let camera: THREE.OrthographicCamera;
	let renderer: THREE.WebGLRenderer;
	let viewport: Viewport | null = $state(null);

	function centerView(): void {
		if (!viewport || !sceneState) {
			return;
		}

		viewport.centerOnPoints(
			sceneState.PointManager.getPoints().map(
				(point) => new THREE.Vector2(point.x, point.y),
			),
		);
	}

	onMount(() => {
		scene = new THREE.Scene();
		scene.background = new THREE.Color(0xffffff);
		camera = new THREE.OrthographicCamera(
			(-frustumSize * canvasAspect) / 2,
			(frustumSize * canvasAspect) / 2,
			frustumSize / 2,
			-frustumSize / 2,
			0.1,
			1000,
		);
		camera.position.z = 3;

		renderer = new THREE.WebGLRenderer({ canvas: canvasRef, antialias: true });
		renderer.setSize(canvasWidth, canvasHeight);
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

		viewport = new Viewport(canvasRef, scene, camera, renderer);

		const coordSystem = new CoordSystem(scene, camera, canvasRef);
		viewport.addToRenderLoop(() => coordSystem.update());

		const pointManager = new PointManager(scene, viewport);
		const vectorManager = new VectorManager(scene, viewport);
		sceneState = new SceneState(pointManager, vectorManager);
		const unsubscribeFromPointCount = pointManager.subscribe(() => {
			controlPointCount = pointManager.getPoints().length;
		});
		bezierCurve = new BezierCurve(scene, pointManager, vectorManager, viewport);
		bezierCurve.setOptions(curveOptions());

		new Tools(canvasRef, scene, viewport, toolbar, sceneState);
		isInitialized = true;
		viewport.render();

		return () => {
			unsubscribeFromPointCount();
			bezierCurve?.dispose();
			coordSystem.dispose();
			viewport?.dispose();
		};
	});

	$effect(() => {
		if (bezierCurve) {
			bezierCurve.setOptions(curveOptions());
		}
	});

	$effect(() => {
		if (
			!isInitialized ||
			!polygon ||
			!sceneState ||
			!scene ||
			!camera ||
			!viewport
		) {
			return;
		}

		const pointManager = sceneState.PointManager;
		const vectorManager = sceneState.VectorManager;
		const importedPoints = polygon.map((point) =>
			pointManager.addPoint(point.x, point.y),
		);
		const importedVectors = importedPoints.map((point, index) =>
			vectorManager.addVector(
				point,
				importedPoints[(index + 1) % importedPoints.length],
			),
		);

		viewport.centerOnPoints(polygon);

		return () => {
			for (const vector of importedVectors) {
				vectorManager.removeVector(vector);
			}
			for (const point of importedPoints) {
				pointManager.removePoint(point);
			}
			viewport?.render();
		};
	});

	$effect(() => {
		if (!renderer || !camera) {
			return;
		}

		camera.left = (-frustumSize * canvasAspect) / 2;
		camera.right = (frustumSize * canvasAspect) / 2;
		camera.updateProjectionMatrix();
		renderer.setSize(canvasWidth, canvasHeight);
		renderer.render(scene, camera);
	});
</script>

<div bind:clientHeight={canvasHeight} bind:clientWidth={canvasWidth} class="canvas-container">
	<div class="curve-controls" aria-label="Bézier-Kurveneinstellungen">
		<label>
			<span>Algorithmus</span>
			<select bind:value={algorithm} onchange={onAlgorithmChange} aria-label="Kurvenalgorithmus">
				<option value="deCasteljau">de Casteljau</option>
				<option value="bernstein">Bernsteinpolynome</option>
			</select>
		</label>
		<label>
			<span class="parameter-label">t = {parameter.toFixed(2)}</span>
			<span class="range-bound">{parameterRange.min}</span>
			<input
				type="range"
				min={parameterRange.min}
				max={parameterRange.max}
				step="0.01"
				bind:value={parameter}
				aria-label="Kurvenparameter t von {parameterRange.min} bis {parameterRange.max}"
			/>
			<span class="range-bound">{parameterRange.max}</span>
		</label>
		<label><input type="checkbox" bind:checked={showControlPolygon} /> Kontrollpolygon</label>
		{#if algorithm === "deCasteljau"}
			<label><input type="checkbox" bind:checked={showConstruction} /> Konstruktion</label>
			<label><input type="checkbox" bind:checked={showIntermediatePoints} /> Zwischenpunkte</label>
		{:else}
			<label><input type="checkbox" bind:checked={showBernsteinPolynomials} /> Bernsteinpolynome</label>
		{/if}
		<span class="point-count">
			{controlPointCount} Kontrollpunkte (Grad {Math.max(controlPointCount - 1, 0)})
		</span>
		<div class="view-controls" aria-label="Ansichtssteuerung">
			<button type="button" onclick={() => viewport?.zoomBy(1.2)} aria-label="Vergrößern" title="Vergrößern">+</button>
			<button type="button" onclick={() => viewport?.zoomBy(1 / 1.2)} aria-label="Verkleinern" title="Verkleinern">−</button>
			<button type="button" onclick={centerView} aria-label="Ansicht auf Polygonzug zentrieren" title="Ansicht auf Polygonzug zentrieren">Zentrieren</button>
		</div>
	</div>
	{#if algorithm === "bernstein" && showBernsteinPolynomials && controlPointCount >= 2}
		<div class="bernstein-overlay">
			<BernsteinPlot degree={controlPointCount - 1} {parameter} />
		</div>
	{/if}
    <canvas bind:this={canvasRef}></canvas>
</div>

<style>
    .canvas-container {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        border-radius: 8px;
    }

	.curve-controls {
		position: absolute;
		z-index: 2;
		top: 0.75rem;
		left: 0.75rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		max-width: calc(100% - 1.5rem);
		padding: 0.5rem 0.75rem;
		border-radius: 6px;
		background: rgb(255 255 255 / 90%);
		color: #111827;
		font: 0.8rem system-ui, sans-serif;
	}

	.curve-controls label {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.curve-controls input[type="range"] {
		width: 8rem;
	}

	.curve-controls select {
		max-width: 10rem;
	}

	.point-count {
		color: #4b5563;
	}

	.view-controls {
		display: inline-flex;
		gap: 0.25rem;
	}

	.view-controls button {
		min-width: 1.75rem;
		padding: 0.2rem 0.4rem;
		border: 1px solid #9ca3af;
		border-radius: 4px;
		background: white;
		color: #111827;
		cursor: pointer;
		font: inherit;
	}

	.bernstein-overlay {
		position: absolute;
		z-index: 2;
		right: 0.75rem;
		bottom: 0.75rem;
	}

    canvas {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        display: block;
        cursor: grab;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
    }

    canvas:active {
        cursor: grabbing;
    }
</style>