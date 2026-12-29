import React, { useEffect, useRef, useState } from "react";

// Column chart (one series, or two stacked) on one axis, with a hover tooltip and a table view.
// Colours validated with the dataviz palette checker (all checks pass on white): blue = served / paid,
// amber = misses. Bars can be selected (click, or Tab + Enter/Space) when `onSelect` is given.
export const SERIES = ["#1d64a8", "#b8741a"];

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
const compact = v => (v >= 100000 ? `${+(v / 100000).toFixed(1)}L` : v >= 1000 ? `${+(v / 1000).toFixed(1)}K` : String(+v.toFixed(2)));

/** Width of an element in CSS pixels, kept up to date. */
function useWidth(ref, fallback = 760) {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * rows: [{ key, label, long?, values: [a, b?] }]; series: [{ name }] (1 or 2); format: value -> text.
 * onSelect(row) makes bars selectable; selected = the selected row's key; hint = text under the chart.
 */
export function BarChart({ title, rows, series, format = v => Number(v).toLocaleString("en-IN"), height = 240, onSelect, selected, hint }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const box = useRef(null);
  const W = useWidth(box);
  const H = height, pad = { l: 46, r: 10, t: 14, b: 30 };
  const total = r => r.values.reduce((a, b) => a + (b || 0), 0);
  const max = niceMax(Math.max(0, ...rows.map(total)));
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const band = rows.length ? iw / rows.length : iw;
  const bw = Math.max(3, Math.min(28, band - 2));      // 2px surface gap between neighbouring bars
  const y = v => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.max(1, Math.ceil(rows.length / Math.max(3, Math.floor(iw / 64))));
  const empty = !rows.length || rows.every(r => total(r) === 0);
  const sel = rows.findIndex(r => r.key === selected);
  const show = hover;
  const pick = r => onSelect && onSelect(r.key === selected ? null : r);

  return (
    <figure className="adm-chart">
      <figcaption>
        <span>{title}</span>
        {series.length > 1 && (
          <span className="adm-legend">{series.map((s, i) => <span key={s.name}><i style={{ background: SERIES[i] }} />{s.name}</span>)}</span>
        )}
        <button type="button" className="adm-link" onClick={() => setTable(t => !t)}>{table ? "Show chart" : "Show table"}</button>
      </figcaption>
      {empty ? <p className="adm-empty">No data for this period.</p> : table ? (
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Period</th>{series.map(s => <th key={s.name} className="num">{s.name}</th>)}{series.length > 1 && <th className="num">Total</th>}{onSelect && <th />}</tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.key} className={r.key === selected ? "adm-row-on" : undefined}>
              <td>{r.long || r.label}</td>
              {series.map((s, i) => <td key={s.name} className="num">{format(r.values[i] || 0)}</td>)}
              {series.length > 1 && <td className="num">{format(total(r))}</td>}
              {onSelect && <td>{total(r) > 0 && <button type="button" className="adm-link" onClick={() => pick(r)}>{r.key === selected ? "Hide" : "Details"}</button>}</td>}
            </tr>
          ))}</tbody></table></div>
      ) : (
        <div className="adm-chart-plot" ref={box}>
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label={title} onMouseLeave={() => setHover(null)}>
            {ticks.map(t => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#b9c2ca" : "#edf0f2"} strokeWidth="1" />
                {(t === 0 || t === max / 2 || t === max) && <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="adm-tick">{compact(t)}</text>}
              </g>
            ))}
            {rows.map((r, i) => {
              const x = pad.l + band * i + (band - bw) / 2;
              const on = r.key === selected;
              const dim = (sel >= 0 && !on) || (hover !== null && hover !== i && sel < 0);
              let base = 0;
              const segs = r.values.map((v, s) => {
                const y0 = y(base), y1 = y(base + (v || 0));
                base += v || 0;
                return { s, y: y1, h: Math.max(0, y0 - y1 - (s > 0 && v ? 2 : 0)) }; // 2px gap between stacked parts
              });
              const top = segs.filter(sg => sg.h > 0).at(-1);
              const sum = total(r);
              const name = `${r.long || r.label}: ${series.map((s, k) => `${s.name} ${format(r.values[k] || 0)}`).join(", ")}`;
              return (
                <g key={r.key} className={`adm-bar${onSelect && sum ? " pick" : ""}${on ? " on" : ""}`}
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                  onClick={() => sum && pick(r)}
                  {...(onSelect && sum ? { tabIndex: 0, role: "button", "aria-pressed": on, "aria-label": `${name}. Show details`,
                    onKeyDown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(r); } } } : { "aria-label": name })}>
                  <rect x={pad.l + band * i} y={pad.t} width={band} height={ih} fill={on ? "#eef4fa" : "transparent"} />
                  {segs.map(sg => sg.h > 0 && (
                    <path key={sg.s} fill={SERIES[sg.s]} opacity={dim ? 0.45 : 1}
                      d={sg === top
                        ? `M${x},${sg.y + sg.h}V${sg.y + Math.min(4, sg.h)}q0,-${Math.min(4, sg.h)} ${Math.min(4, bw / 2)},-${Math.min(4, sg.h)}H${x + bw - Math.min(4, bw / 2)}q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, sg.h)}V${sg.y + sg.h}Z`
                        : `M${x},${sg.y}h${bw}v${sg.h}h-${bw}Z`} />
                  ))}
                  {on && <rect x={x - 3} y={y(sum) - 3} width={bw + 6} height={Math.max(0, pad.t + ih - y(sum)) + 3} rx="5" fill="none" stroke="#0b2239" strokeWidth="2" />}
                  {(i % labelEvery === 0 || on) && <text x={pad.l + band * i + band / 2} y={H - 10} textAnchor="middle" className={`adm-tick${on ? " on" : ""}`}>{r.label}</text>}
                </g>
              );
            })}
          </svg>
          {show !== null && rows[show] && (
            <div className="adm-tip" style={{ left: `${Math.min(88, Math.max(12, ((pad.l + band * show + band / 2) / W) * 100))}%` }}>
              <strong>{rows[show].long || rows[show].label}</strong>
              {series.map((s, i) => <span key={s.name}><i style={{ background: SERIES[i] }} />{s.name}: <b>{format(rows[show].values[i] || 0)}</b></span>)}
              {series.length > 1 && <span className="adm-tip-total">Total: <b>{format(total(rows[show]))}</b></span>}
              {onSelect && total(rows[show]) > 0 && <span className="adm-tip-hint">{rows[show].key === selected ? "Click again to close" : "Click for details"}</span>}
            </div>
          )}
        </div>
      )}
      {hint && !empty && <p className="adm-chart-hint">{hint}</p>}
    </figure>
  );
}
