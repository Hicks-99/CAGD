<script lang="ts">
	import { bernsteinPolynomial } from "../BezierCurve";

	let { degree, parameter }: { degree: number; parameter: number } = $props();

	const colors = ["#2563eb", "#16a34a", "#9333ea", "#d97706", "#0891b2", "#db2777", "#65a30d", "#4f46e5"];
	const width = 300;
	const height = 180;
	const margin = { top: 12, right: 12, bottom: 26, left: 34 };
	const plotWidth = width - margin.left - margin.right;
	const plotHeight = height - margin.top - margin.bottom;
	const samples = 120;
	const ticks = [0, 0.25, 0.5, 0.75, 1];

	let parameterInRange = $derived(parameter >= 0 && parameter <= 1);

	const toX = (t: number) => margin.left + t * plotWidth;
	const toY = (value: number) => margin.top + (1 - value) * plotHeight;

	let polynomials = $derived(
		Array.from({ length: degree + 1 }, (_, i) => ({
			i,
			color: colors[i % colors.length],
			path: Array.from({ length: samples + 1 }, (_, sample) => {
				const t = sample / samples;
				return `${toX(t).toFixed(2)},${toY(bernsteinPolynomial(degree, i, t)).toFixed(2)}`;
			}).join(" "),
			value: bernsteinPolynomial(degree, i, parameter),
		})),
	);
</script>

<figure class="bernstein-plot">
	<figcaption>Bernsteinpolynome B<sub>i</sub><sup>{degree}</sup>(t), t ∈ [0, 1]</figcaption>
	<svg viewBox="0 0 {width} {height}">
		{#each ticks as tick (tick)}
			<line class="grid" x1={toX(tick)} x2={toX(tick)} y1={toY(0)} y2={toY(1)} />
			<line class="grid" x1={toX(0)} x2={toX(1)} y1={toY(tick)} y2={toY(tick)} />
			<text class="tick" x={toX(tick)} y={toY(0) + 14} text-anchor="middle">{tick}</text>
			<text class="tick" x={toX(0) - 6} y={toY(tick) + 3} text-anchor="end">{tick}</text>
		{/each}
		<line class="axis" x1={toX(0)} x2={toX(1)} y1={toY(0)} y2={toY(0)} />
		<line class="axis" x1={toX(0)} x2={toX(0)} y1={toY(0)} y2={toY(1)} />

		{#each polynomials as polynomial (polynomial.i)}
			<polyline points={polynomial.path} fill="none" stroke={polynomial.color} stroke-width="1.75" />
		{/each}

		{#if parameterInRange}
			<line class="parameter" x1={toX(parameter)} x2={toX(parameter)} y1={toY(0)} y2={toY(1)} />
			{#each polynomials as polynomial (polynomial.i)}
				<circle cx={toX(parameter)} cy={toY(polynomial.value)} r="2.75" fill={polynomial.color} />
			{/each}
		{/if}
	</svg>
	<ul class="legend">
		{#each polynomials as polynomial (polynomial.i)}
			<li style:--color={polynomial.color}>
				B<sub>{polynomial.i}</sub><sup>{degree}</sup>({parameter.toFixed(2)}) = {polynomial.value.toFixed(3)}
			</li>
		{/each}
	</ul>
</figure>

<style>
	.bernstein-plot {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-radius: 6px;
		background: rgb(255 255 255 / 92%);
		color: #111827;
		font: 0.75rem system-ui, sans-serif;
		width: 300px;
	}

	svg {
		display: block;
		width: 100%;
		height: auto;
	}

	.grid {
		stroke: #e5e7eb;
		stroke-width: 1;
	}

	.axis {
		stroke: #374151;
		stroke-width: 1;
	}

	.tick {
		fill: #6b7280;
		font-size: 9px;
	}

	.parameter {
		stroke: #e11d48;
		stroke-width: 1;
		stroke-dasharray: 3 2;
	}

	.legend {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
		gap: 0.1rem 0.75rem;
		margin: 0.35rem 0 0;
		padding: 0;
		list-style: none;
	}

	.legend li::before {
		content: "";
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-right: 0.3rem;
		border-radius: 2px;
		background: var(--color);
		vertical-align: middle;
	}
</style>
