import React, { useState } from "react";

// Column chart (one series, or two stacked) on one axis, with hover tooltip and a table view.
// Colours validated with the dataviz palette checker: blue = served / paid, amber = misses.
export const SERIES = ["#1d64a8", "#b8741a"];

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
const compact = v => (v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${+(v / 1000).toFixed(1)}K` : String(v));

/**
 * rows: [{ label, values: [a, b?] }]; series: [{ name }] (1 or 2); format: value -> text for tooltip/table.
 */
export function BarChart({ title, rows, series, format = v => v.toLocaleString("en-IN"), height = 220 }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const W = 760, H = height, pad = { l: 44, r: 8, t: 12, b: 28 };
  const total = r => r.values.reduce((a, b) => a + (b || 0), 0);
  const max = niceMax(Math.max(0, ...rows.map(total)));
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const band = rows.length ? iw / rows.length : iw;
  const bw = Math.max(2, Math.min(24, band * 0.7));
  const y = v => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(rows.length / 8);

  return (
    <figure className="adm-chart">
      <figcaption>
        <span>{title}</span>
        {series.length > 1 && (
          <span className="adm-legend">{series.map((s, i) => <span key={s.name}><i style={{ background: SERIES[i] }} />{s.name}</span>)}</span>
        )}
        <button type="button" className="adm-link" onClick={() => setTable(t => !t)}>{table ? "Show chart" : "Show table"}</button>
      </figcaption>
      {!rows.length ? <p className="adm-empty">No data for this period.</p> : table ? (
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Period</th>{series.map(s => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.label}><td>{r.label}</td>{series.map((s, i) => <td key={s.name} className="num">{format(r.values[i] || 0)}</td>)}</tr>)}</tbody></table></div>
      ) : (
        <div className="adm-chart-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
            {ticks.map(t => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#c2c2c2" : "#e7e7e7"} strokeWidth="1" />
                <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="adm-tick">{compact(t)}</text>
              </g>
            ))}
            {rows.map((r, i) => {
              const x = pad.l + band * i + (band - bw) / 2;
              let base = 0;
              const segs = r.values.map((v, s) => {
                const y0 = y(base), y1 = y(base + (v || 0));
                base += v || 0;
                return { s, y: y1, h: Math.max(0, y0 - y1 - (s > 0 && v ? 2 : 0)) };
              });
              const top = segs.filter(sg => sg.h > 0).at(-1);
              return (
                <g key={r.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <rect x={pad.l + band * i} y={pad.t} width={band} height={ih} fill="transparent" />
                  {segs.map(sg => sg.h > 0 && (
                    <path key={sg.s} fill={SERIES[sg.s]} opacity={hover === null || hover === i ? 1 : 0.55}
                      d={sg === top
                        ? `M${x},${sg.y + sg.h}V${sg.y + Math.min(4, sg.h)}q0,-${Math.min(4, sg.h)} ${Math.min(4, bw / 2)},-${Math.min(4, sg.h)}H${x + bw - Math.min(4, bw / 2)}q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, sg.h)}V${sg.y + sg.h}Z`
                        : `M${x},${sg.y}h${bw}v${sg.h}h-${bw}Z`} />
                  ))}
                  {i % every === 0 && <text x={pad.l + band * i + band / 2} y={H - 8} textAnchor="middle" className="adm-tick">{r.label}</text>}
                </g>
              );
            })}
          </svg>
          {hover !== null && rows[hover] && (
            <div className="adm-tip" style={{ left: `${((pad.l + band * hover + band / 2) / W) * 100}%` }}>
              <strong>{rows[hover].label}</strong>
              {series.map((s, i) => <span key={s.name}><i style={{ background: SERIES[i] }} />{s.name}: {format(rows[hover].values[i] || 0)}</span>)}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
