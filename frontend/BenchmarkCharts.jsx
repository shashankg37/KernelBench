import DropdownSelect from './DropdownSelect';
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
  return <g>{yScale.ticks(3).map(tick => <text key={tick} x={-9} y={yScale(tick)} textAnchor="end" dominantBaseline="middle" fill="#dedee8" fontSize={10}>
    {unit === '×' ? tick.toFixed(1) + '×' : Number(tick.toPrecision(3))}
  </text>)}</g>;
}
YAxis.displayName = 'YAxis';

function Plot({ data, series, unit }) {
  const labels = data.map(row => row.label);
  return <LineChart data={data} aspectRatio="" style={{ height: 260 }} margin={{ top: 20, right: 18, bottom: 40, left: 60 }} animationDuration={550}>
    <Grid stroke="#6b6b77" strokeOpacity={0.65} numTicksRows={3} />
    <YAxis unit={unit} />
    {series.map(item => <Line key={item.key} dataKey={item.key} stroke={item.color} strokeWidth={item.key === 'baseline' ? 1.25 : 1.75}
      strokeDasharray={item.key === 'baseline' ? '5,5' : undefined} fadeEdges={false} curve={curveLinear} showMarkers={item.key !== 'baseline'}
      markers={{ radius: 2.5, strokeWidth: 0, ringGap: 0, fadeOnHover: false, enterBlur: 0, showActiveHighlight: false }} />)}
    <XAxis labels={labels} numTicks={Math.min(labels.length, 5)} />
    <ChartTooltip dateLabels={labels} datePillAnimation="static" showDatePill={false} dotSize={3} dotHaloScale={0} dotScale={1}
      content={({ point }) => <div className="benchmark-tooltip"><strong>{point.label}</strong>
        {series.map(item => <p key={item.key}><span style={{ color: item.color }}>{item.label}</span>
          <b>{Number.isFinite(point[item.key]) ? (unit === 'ms' ? point[item.key].toFixed(6) : point[item.key].toFixed(2)) + unit : 'Not measured'}</b></p>)}
      </div>} />
  </LineChart>;
}

export default function BenchmarkCharts({ candidates }) {
  const series = useMemo(() => benchmarkSeries(candidates), [candidates]);
  const [selection, setSelection] = useState('');
  const [roundSelection, setRoundSelection] = useState(null);
  const [hiddenSeries, setHiddenSeries] = useState([]);
  const rounds = [...new Set(series.map(item => item.round))].sort((a, b) => a - b);
  const currentRound = rounds.includes(roundSelection) ? roundSelection : rounds.at(-1);
  const roundSeries = series.filter(item => item.round === currentRound);
  const visibleSeries = roundSeries.filter(item => !hiddenSeries.includes(item.id));
  const selected = series.find(item => item.id === selection) ?? series[0];
  const speedups = useMemo(() => comparisonPoints(roundSeries), [series, currentRound]);
  const latency = useMemo(() => selected?.results.map((row, index) => ({ date: new Date(Date.UTC(2000, 0, index + 1)),
    label: shapeLabel(row), baseline: row.baseline.median_ms, candidate: row.candidate.median_ms })) ?? [], [selected]);
  if (!series.length) return <section className="benchmark-empty" aria-label="Benchmark charts"><h3>Measured performance</h3>
    <p>Evaluate a candidate to see latency and speedup graphs. Charts show verified GPU measurements.</p></section>;
  return <section className="benchmark-charts" aria-label="Measured benchmark graphs">
    <article className="benchmark-chart" aria-labelledby="latency-heading">
      <div className="chart-heading"><div><p className="chart-kicker">EXECUTION TIME , MS</p><h3 id="latency-heading">PyTorch vs. Triton</h3></div>
        <label className="chart-select">Candidate<DropdownSelect aria-label="Candidate for latency comparison" value={selected.id} onChange={event => setSelection(event.target.value)}>
          {series.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </DropdownSelect></label></div>
      <div className="chart-legend"><span style={{ '--series-color': '#aeb4c2' }}>PyTorch baseline</span><span style={{ '--series-color': '#62de61' }}>Triton candidate</span></div>
      <div role="img" aria-label={`Median GPU latency across ${latency.length} shapes for ${selected.label}; exact values appear in the benchmark table below.`}>
        <Plot key={selected.id} data={latency} series={[{ key: 'baseline', label: 'PyTorch', color: '#aeb4c2' }, { key: 'candidate', label: 'Triton', color: '#62de61' }]} unit="ms" />
      </div>
    </article>
    <article className="benchmark-chart" aria-labelledby="speedup-heading">
      <div className="chart-heading"><div><p className="chart-kicker">RELATIVE PERFORMANCE , ×</p><h3 id="speedup-heading">Candidate speedup</h3></div><label className="chart-select">Round<DropdownSelect aria-label="Round for speedup comparison" value={currentRound} onChange={event => setRoundSelection(Number(event.target.value))}>
          {rounds.map(round => <option key={round} value={round}>Round {round + 1}</option>)}
        </DropdownSelect></label></div>
      <div className="chart-legend"><span style={{ '--series-color': '#aeb4c2' }}>PyTorch , 1×</span>{roundSeries.map(item =>
        <button key={item.id} type="button" aria-pressed={!hiddenSeries.includes(item.id)} title={item.label + ' , Toggle line'}
          style={{ '--series-color': item.color }} onClick={() => setHiddenSeries(previous => previous.includes(item.id) ? previous.filter(id => id !== item.id) : [...previous, item.id])}>{item.shortLabel}</button>)}</div>
      <div role="img" aria-label={`Verified candidate speedups across ${speedups.length} shapes; exact values appear in the benchmark tables below.`}>
        <Plot data={speedups} series={[{ key: 'baseline', label: 'Baseline', color: '#aeb4c2' }, ...visibleSeries]} unit="×" />
      </div>
    </article>
  </section>;
}
