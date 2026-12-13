import { useMemo, useState } from 'react';
import { curveLinear } from 'd3-shape';
import { LineChart, Line } from './components/charts/line-chart';
import { Grid } from './components/charts/grid';
import { XAxis } from './components/charts/x-axis';
import { ChartTooltip } from './components/charts/tooltip/chart-tooltip';
import { useChartStable } from './components/charts/chart-context';
import { benchmarkSeries, comparisonPoints, shapeLabel } from './benchmark-data';

function YAxis({ unit }) {
  const { yScale } = useChartStable();
  return <g>{yScale.ticks(4).map(tick => <text key={tick} x={-9} y={yScale(tick)} textAnchor="end" dominantBaseline="middle" fill="#99ad9a" fontSize={10}>
    {unit === '×' ? tick.toFixed(1) + '×' : Number(tick.toPrecision(3))}
  </text>)}</g>;
}
YAxis.displayName = 'YAxis';

function Plot({ data, series, unit }) {
  const labels = data.map(row => row.label);
  return <LineChart data={data} aspectRatio="" style={{ height: 260 }} margin={{ top: 20, right: 18, bottom: 40, left: 60 }} animationDuration={550}>
    <Grid stroke="#243026" numTicksRows={4} />
    <YAxis unit={unit} />
    {series.map(item => <Line key={item.key} dataKey={item.key} stroke={item.color} strokeWidth={2}
      strokeDasharray={item.key === 'baseline' ? '5,5' : undefined} fadeEdges={false} curve={curveLinear} showMarkers />)}
    <XAxis labels={labels} numTicks={Math.min(labels.length, 5)} />
    <ChartTooltip dateLabels={labels} datePillAnimation="static" showDatePill={false}
      content={({ point }) => <div className="benchmark-tooltip"><strong>{point.label}</strong>
        {series.map(item => <p key={item.key}><span style={{ color: item.color }}>{item.label}</span>
          <b>{Number.isFinite(point[item.key]) ? (unit === 'ms' ? point[item.key].toFixed(6) : point[item.key].toFixed(2)) + unit : 'Not measured'}</b></p>)}
      </div>} />
  </LineChart>;
}

export default function BenchmarkCharts({ candidates }) {
  const series = useMemo(() => benchmarkSeries(candidates), [candidates]);
  const [selection, setSelection] = useState('');
  const selected = series.find(item => item.id === selection) ?? series[0];
  const speedups = useMemo(() => comparisonPoints(series), [series]);
  const latency = useMemo(() => selected?.results.map((row, index) => ({ date: new Date(Date.UTC(2000, 0, index + 1)),
    label: shapeLabel(row), baseline: row.baseline.median_ms, candidate: row.candidate.median_ms })) ?? [], [selected]);
  if (!series.length) return <section className="benchmark-empty" aria-label="Benchmark charts"><h3>Measured performance</h3>
    <p>Evaluate a candidate to see latency and speedup graphs. Charts show verified GPU measurements.</p></section>;
  return <section className="benchmark-charts" aria-label="Measured benchmark graphs">
    <article className="benchmark-chart" aria-labelledby="latency-heading">
      <div className="chart-heading"><div><p className="chart-kicker">EXECUTION TIME · MS</p><h3 id="latency-heading">PyTorch vs. Triton</h3></div>
        <label className="chart-select">Candidate<select aria-label="Candidate for latency comparison" value={selected.id} onChange={event => setSelection(event.target.value)}>
          {series.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label></div>
      <div className="chart-legend"><span style={{ '--series-color': '#a6b4a4' }}>PyTorch baseline</span><span style={{ '--series-color': '#91ed78' }}>Triton candidate</span></div>
      <div role="img" aria-label={`Median GPU latency across ${latency.length} shapes for ${selected.label}; exact values appear in the benchmark table below.`}>
        <Plot key={selected.id} data={latency} series={[{ key: 'baseline', label: 'PyTorch', color: '#a6b4a4' }, { key: 'candidate', label: 'Triton', color: '#91ed78' }]} unit="ms" />
      </div><p className="chart-note">Lower is faster. Median kernel time; provisioning and compilation are excluded.</p>
    </article>
    <article className="benchmark-chart" aria-labelledby="speedup-heading">
      <div className="chart-heading"><div><p className="chart-kicker">RELATIVE PERFORMANCE · ×</p><h3 id="speedup-heading">Candidate speedup</h3></div><span className="chart-baseline">1× = PyTorch</span></div>
      <div className="chart-legend">{series.map(item => <span key={item.id} title={item.id} style={{ '--series-color': item.color }}>{item.label}</span>)}</div>
      <div role="img" aria-label={`Verified candidate speedups across ${speedups.length} shapes; exact values appear in the benchmark tables below.`}>
        <Plot data={speedups} series={[{ key: 'baseline', label: 'Baseline', color: '#7d8e7d' }, ...series]} unit="×" />
      </div><p className="chart-note">Higher is faster. Shapes are evenly spaced; hover for exact measurements.</p>
    </article>
  </section>;
}
