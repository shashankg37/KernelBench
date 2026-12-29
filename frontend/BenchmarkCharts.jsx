import DropdownSelect from './DropdownSelect';
import { useMemo, useState } from 'react';
import { curveLinear } from 'd3-shape';
import { LineChart, Line } from './components/charts/line-chart';
import { BarChart } from './components/charts/bar-chart';
import { Bar } from './components/charts/bar';
import { BarXAxis } from './components/charts/bar-x-axis';
import { Grid } from './components/charts/grid';
import { XAxis } from './components/charts/x-axis';
import { ChartTooltip } from './components/charts/tooltip/chart-tooltip';
import { useChartStable } from './components/charts/chart-context';
import { benchmarkSeries, comparisonPoints, shapeLabel } from './benchmark-data';

// Shared semantic colors for every run and generation round.
const barColors = Object.freeze({ highest: '#38bdf8', lowest: '#991b1b', other: '#eab308' });

function YAxis({ unit }) {
  const { yScale } = useChartStable();
  return <g>{yScale.ticks(3).map(tick => <text key={tick} x={-9} y={yScale(tick)} textAnchor="end" dominantBaseline="middle" fill="#dedee8" fontSize={10}>
    {unit === '×' ? tick.toFixed(1) + '×' : Number(tick.toPrecision(3))}
  </text>)}</g>;
}
YAxis.displayName = 'YAxis';

function BarBaseline() {
  const { yScale, innerWidth } = useChartStable();
  return <line x1={0} x2={innerWidth} y1={yScale(0)} y2={yScale(0)} stroke="#777984" strokeWidth={1.5} />;
}
BarBaseline.displayName = 'BarBaseline';

function Plot({ data, series, unit }) {
  const labels = data.map(row => row.label);
  const values = data.flatMap(row => series.map(item => row[item.key])).filter(Number.isFinite);
  const min = Math.min(...values), max = Math.max(...values);
  const padding = Math.max((max - min) * 0.15, 0.02);
  return <LineChart data={data} yDomainOverrides={unit === '×' ? { left: [Math.max(0, min - padding), max + padding] } : undefined} aspectRatio="" style={{ height: 300 }} margin={{ top: 20, right: 18, bottom: 40, left: 60 }} animationDuration={550}>
    <Grid stroke="#6b6b77" strokeOpacity={0.65} numTicksRows={3} />
    <YAxis unit={unit} />
    {series.map(item => <Line key={item.key} dataKey={item.key} stroke={item.color} strokeWidth={item.key === 'baseline' ? 1.25 : 1.75}
      strokeDasharray={item.key === 'baseline' ? '5,5' : undefined} fadeEdges={false} curve={curveLinear} showMarkers={item.key !== 'baseline'}
      markers={{ radius: 4.5, strokeWidth: 0, ringGap: 0, fadeOnHover: false, enterBlur: 0, showActiveHighlight: false }} />)}
    <XAxis labels={labels} numTicks={Math.min(labels.length, 5)} />
    <ChartTooltip backgroundColor="#111318" panelStyle={{ color: '#fff', borderColor: '#69717d', zIndex: 50 }} animateSize={false} dateLabels={labels} datePillAnimation="static" showDatePill={false} dotSize={3} dotHaloScale={0} dotScale={1}
      content={({ point }) => <div className="benchmark-tooltip benchmark-bar-tooltip"><strong>{point.label}</strong>
        {series.map(item => <p key={item.key}><span><i className="benchmark-tooltip-swatch" style={{ background: item.color }} />{item.label}</span>
          <b>{Number.isFinite(point[item.key]) ? (unit === 'ms' ? point[item.key].toFixed(6) : point[item.key].toFixed(2)) + unit : 'Not measured'}</b></p>)}
      </div>} />
  </LineChart>;
}

export default function BenchmarkCharts({ candidates }) {
  const series = useMemo(() => benchmarkSeries(candidates), [candidates]);
  const [roundSelection, setRoundSelection] = useState(null);
  const [hiddenSeries, setHiddenSeries] = useState([]);
  const rounds = [...new Set(series.map(item => item.round))].sort((a, b) => a - b);
  const currentRound = rounds.includes(roundSelection) ? roundSelection : rounds.at(-1);
  const roundSeries = series.filter(item => item.round === currentRound);
  const visibleSeries = roundSeries.filter(item => !hiddenSeries.includes(item.id));
  const speedups = useMemo(() => comparisonPoints(roundSeries), [series, currentRound]);
  const barData = roundSeries.flatMap(item => {
    const values = item.results.map(row => row.speedup);
    const lowest = Math.min(...values);
    const highest = Math.max(...values);
    return item.results.map(row => ({ name: `${item.shortLabel.replace('Candidate ', '')} · ${shapeLabel(row)}`,
      speedup: row.speedup, color: row.speedup === highest ? barColors.highest : row.speedup === lowest ? barColors.lowest : barColors.other }));
  });
  const groupedBars = roundSeries.map(item => {
    const rows = barData.filter(row => row.name.startsWith(item.shortLabel.replace('Candidate ', '') + ' · '));
    return Object.assign({ name: item.shortLabel }, ...rows.map((row, index) => ({ [`shape${index}`]: row.speedup, [`color${index}`]: row.color, [`label${index}`]: shapeLabel(item.results[index]) })));
  });
  const shapeCount = Math.max(0, ...roundSeries.map(item => item.results.length));
  if (!series.length) return <section className="benchmark-empty" aria-label="Benchmark charts"><h3>Measured performance</h3>
    <p>Evaluate a candidate to see latency and speedup graphs. Charts show verified GPU measurements.</p></section>;
  return <section className="benchmark-charts" aria-label="Measured benchmark graphs">
    <article className="benchmark-chart" aria-labelledby="range-heading">
      <div className="chart-heading"><div><p className="chart-kicker">RELATIVE PERFORMANCE , ×</p><h3 id="range-heading">Speedup by candidate and shape</h3></div>
        <label className="chart-select">Round<DropdownSelect aria-label="Round for speedup range" value={currentRound} onChange={event => setRoundSelection(Number(event.target.value))}>
          {rounds.map(round => <option key={round} value={round}>Round {round + 1}</option>)}
        </DropdownSelect></label></div>
      <div className="chart-legend"><span style={{ '--series-color': barColors.highest }}>Highest per candidate</span><span style={{ '--series-color': barColors.lowest }}>Lowest per candidate</span><span style={{ '--series-color': barColors.other }}>Other shapes</span></div>
      <div className="range-chart" role="img" aria-label={`Verified speedup by candidate and input shape in round ${currentRound + 1}; sky blue marks each candidate's highest, dark red its lowest, and yellow the other shapes.`}>
        <BarChart data={groupedBars} barWidth={Math.min(120, shapeCount * 18 + Math.max(0, shapeCount - 1) * 6)} barGap={0.55} xDataKey="name" aspectRatio="" className="benchmark-bars" valueDomain={[0, 'auto']} margin={{ top: 20, right: 18, bottom: 40, left: 45 }} animationDuration={550}>
          <Grid stroke="#6b6b77" strokeOpacity={0.4} numTicksRows={3} />
          <BarBaseline />
          <YAxis unit="×" />
          {Array.from({ length: shapeCount }, (_, index) => <Bar key={index} dataKey={`shape${index}`} colorKey={`color${index}`} groupGap={6} fill={barColors.other} lineCap={4} roundTopOnly fadedOpacity={1} />)}
          <BarXAxis showAllLabels fadeOnHover={false} />
          <ChartTooltip showDatePill={false} backgroundColor="#111318" panelStyle={{ color: '#fff', borderColor: '#69717d', zIndex: 50 }} animateSize={false} dotSize={3} dotHaloScale={0} content={({ point }) => <div className="benchmark-tooltip benchmark-bar-tooltip"><strong>{point.name}</strong>
            {Array.from({ length: shapeCount }, (_, index) => Number.isFinite(point[`shape${index}`]) && <p key={index}><span><i className="benchmark-tooltip-swatch" style={{ background: point[`color${index}`] }} />{point[`label${index}`]}</span><b>{point[`shape${index}`].toFixed(2)}×</b></p>)}
          </div>} />
        </BarChart>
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

