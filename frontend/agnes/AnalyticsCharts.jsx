import React, { useState, useId } from 'react';
import { countBy, executionTimeline } from './chart-data';

export function BarChart({ title, rows, note, onSelect }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return <section className="analytics-chart" aria-label={title}>
    <h2>{title}</h2>{note && <p>{note}</p>}
    {!rows.length ? <p className="chart-empty">No records in this view.</p> :
      <div className="horizontal-bars">{rows.map((row, i) => {
        const content = <><span className="chart-row-label">{row.label}</span><span className="chart-track"><span className="chart-fill" style={{width:`${100 * row.value / max}%`}} /></span><strong>{row.value.toLocaleString()}</strong></>;
        return onSelect ? <button className="chart-row" key={row.id || row.label} onClick={() => onSelect(row)} title={`${row.label}: ${row.value}`}>{content}</button> :
          <div className="chart-row" key={row.id || `${row.label}-${i}`} tabIndex={0} title={`${row.label}: ${row.value}`}>{content}</div>;
      })}</div>}
  </section>;
}

export function TimelineChart({ traces }) {
  const { rows, undated, omitted } = executionTimeline(traces);
  const [active, setActive] = useState(null);
  const id = useId();
  const max = Math.max(1, ...rows.map(r => r.success + r.failed + r.other));
  const width = 600, left = 36, right = 12, top = 16, bottom = 154;
  const step = (width - left - right) / Math.max(1, rows.length);
  const value = active && rows.find(r => r.label === active);
  return <section className="analytics-chart" aria-label="Execution volume">
    <h2>Execution volume</h2><p>Daily counts in UTC. Up to 14 days ending at the latest selected execution.</p>
    {!rows.length ? <p className="chart-empty">No dated executions in this view.</p> : <>
      <div className="chart-legend"><span className="legend-success">Successful</span><span className="legend-failed">Failed</span><span className="legend-other">Other</span></div>
      <svg className="timeline-chart" viewBox="0 0 600 194" role="img" aria-labelledby={id}>
        <title id={id}>Daily execution counts from {rows[0].label} to {rows.at(-1).label}</title>
        {[0, .5, 1].map((fraction, i) => <g key={fraction}><line className="chart-grid" x1={left} x2={width-right} y1={bottom-fraction*(bottom-top)} y2={bottom-fraction*(bottom-top)}/><text x={left-9} y={bottom-fraction*(bottom-top)+4} textAnchor="end">{Number((fraction*max).toFixed(1))}</text></g>)}
        {rows.map((row, i) => {
          const scale = (bottom-top)/max, w = Math.min(44,step*.64), x = left+i*step+(step-w)/2;
          const total = row.success+row.failed+row.other;
          return <g className="timeline-column" key={row.label} tabIndex={0} role="img" aria-label={`${row.label}: ${row.success} successful, ${row.failed} failed, ${row.other} other`} onMouseEnter={()=>setActive(row.label)} onMouseLeave={()=>setActive(null)} onFocus={()=>setActive(row.label)} onBlur={()=>setActive(null)}>
            <title>{row.label}: {total} executions</title>
            <rect className="chart-hit" x={left+i*step} y={top} width={step} height={bottom-top}/>
            <rect className="series-success" x={x} y={bottom-row.success*scale} width={w} height={row.success*scale}/>
            <rect className="series-failed" x={x} y={bottom-(row.success+row.failed)*scale} width={w} height={row.failed*scale}/>
            <rect className="series-other" x={x} y={bottom-total*scale} width={w} height={row.other*scale}/>
            {(i===0||i===rows.length-1||(rows.length>5&&i===Math.floor(rows.length/2)))&&<text x={x+w/2} y={179} textAnchor="middle">{row.label.slice(5)}</text>}
          </g>;
        })}
      </svg>
      <p className="chart-readout" aria-live="polite">{value?`${value.label}: ${value.success} successful, ${value.failed} failed, ${value.other} other`:'Hover or focus a column to inspect its counts.'}</p>
      <details className="chart-data"><summary>View chart data</summary><table><thead><tr><th>UTC date</th><th>Successful</th><th>Failed</th><th>Other</th></tr></thead><tbody>{rows.map(r=><tr key={r.label}><td>{r.label}</td><td>{r.success}</td><td>{r.failed}</td><td>{r.other}</td></tr>)}</tbody></table></details>
    </>}
    {(undated>0||omitted>0)&&<p>{undated} undated executions excluded. {omitted} earlier executions outside this chart window.</p>}
  </section>;
}

export function FailureChart({ clusters, onSelect }) {
  return <BarChart title="Failure concentration" note="Occurrences by agent, category, and step in the selected trace range." rows={clusters.map(c=>({id:c.id,label:`${c.agent_id || 'Agent'} / ${c.error_type} / ${c.step}`,value:c.frequency}))} onSelect={onSelect}/>;
}
export function StatusChart({ records, title }) {
  return <BarChart title={title} note="Counts of stored records by status, for the selected agent." rows={countBy(records,'status')}/>;
}
