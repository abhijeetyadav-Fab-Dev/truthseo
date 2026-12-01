import React from 'react';
import { TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Activity } from 'lucide-react';

export default function TrendChart({ history = [], comparison = {}, currentIssues = [], darkMode = true }) {
  const width = 620;
  const height = 190;
  const padX = 42;
  const padY = 24;

  const points = history.map((h, idx) => {
    const x = history.length === 1
      ? width / 2
      : padX + (idx / (history.length - 1)) * (width - padX * 2);
    const y = padY + ((100 - (h.overall_score || 0)) / 100) * (height - padY * 2);
    return { ...h, x, y };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');

  const cardBg = darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const subBg = darkMode ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200';

  const catDeltas = comparison?.categoryDeltas || {};
  const upAreas = Object.entries(catDeltas).filter(([, v]) => v > 0);
  const downAreas = Object.entries(catDeltas).filter(([, v]) => v < 0);

  return (
    <div className="space-y-5">
      {/* Score Over Time SVG Chart */}
      <div className={`rounded-xl border p-5 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              Overall Website Truth Score Over Time
            </h3>
            <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              Historical progression across {history.length} recorded crawl(s) for this domain
            </p>
          </div>
          {comparison?.hasPrevious && (
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${
              comparison.scoreDelta > 0
                ? 'bg-emerald-500/20 text-emerald-300'
                : comparison.scoreDelta < 0
                  ? 'bg-red-500/20 text-red-300'
                  : 'bg-slate-700 text-slate-200'
            }`}>
              {comparison.trendLabel}: {comparison.scoreDelta > 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} pts vs Audit #{comparison.previousAuditId}
            </span>
          )}
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full max-w-3xl h-48"
            role="img"
            aria-label="Line graph showing Overall Website Truth Score progression across audits"
          >
            {[0, 40, 60, 80, 100].map((val) => {
              const y = padY + ((100 - val) / 100) * (height - padY * 2);
              return (
                <g key={val}>
                  <line x1={padX} y1={y} x2={width - padX} y2={y} stroke={darkMode ? '#1e293b' : '#e2e8f0'} strokeDasharray="4 4" />
                  <text x={8} y={y + 4} fontSize="10" fill={darkMode ? '#94a3b8' : '#475569'}>{val}</text>
                </g>
              );
            })}

            {points.length > 1 && (
              <polyline
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polyline}
              />
            )}

            {points.map((p, i) => (
              <g key={p.id}>
                <circle cx={p.x} cy={p.y} r="6" fill="#10b981" stroke="#0f172a" strokeWidth="2" />
                <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="11" fontWeight="bold" fill={darkMode ? '#f8fafc' : '#0f172a'}>
                  {p.overall_score}
                </text>
                <text x={p.x} y={height - 4} textAnchor="middle" fontSize="9" fill={darkMode ? '#94a3b8' : '#475569'}>
                  Run #{i + 1} (#{p.id})
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      {/* Explicit 4-Quadrant Truth Trend Breakdown required by Spec */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={`rounded-xl border p-4 ${subBg}`}>
          <h4 className="text-sm font-bold text-emerald-400 flex items-center gap-1.5 mb-2">
            <TrendingUp className="h-4 w-4" /> Where you are up
          </h4>
          {comparison?.hasPrevious ? (
            <ul className="text-xs space-y-1.5">
              <li><strong>Issues Resolved Since Previous Audit:</strong> {comparison.issuesFixed?.length || 0}</li>
              <li><strong>Broken Links Fixed:</strong> {comparison.brokenLinksFixed || 0}</li>
              {upAreas.map(([k, v]) => (
                <li key={k} className="text-emerald-300">• Category <strong>{k}</strong> improved by +{v} pts</li>
              ))}
              {(comparison.issuesFixed || []).slice(0, 4).map((txt, idx) => (
                <li key={idx} className="inline-flex items-start gap-1 text-emerald-300/90 block">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 inline mr-1" /> {txt}
                </li>
              ))}
              {upAreas.length === 0 && (comparison.issuesFixed?.length || 0) === 0 && (
                <li className="text-slate-400">No positive score delta yet — apply fixes or toggle simulated live repairs on the Demo Testbed and re-audit!</li>
              )}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">Run a second audit after applying fixes to see verified improvements here.</p>
          )}
        </div>

        <div className={`rounded-xl border p-4 ${subBg}`}>
          <h4 className="text-sm font-bold text-rose-400 flex items-center gap-1.5 mb-2">
            <TrendingDown className="h-4 w-4" /> Where you are down
          </h4>
          {comparison?.hasPrevious ? (
            <ul className="text-xs space-y-1.5">
              <li><strong>New Issues Introduced:</strong> {comparison.newIssues?.length || 0}</li>
              <li><strong>Broken Links Newly Found:</strong> {comparison.brokenLinksNew || 0}</li>
              {downAreas.map(([k, v]) => (
                <li key={k} className="text-rose-300">• Category <strong>{k}</strong> declined by {v} pts</li>
              ))}
              {(comparison.newIssues || []).slice(0, 4).map((txt, idx) => (
                <li key={idx} className="text-rose-300/90">• New regression: {txt}</li>
              ))}
              {downAreas.length === 0 && (comparison.newIssues?.length || 0) === 0 && (
                <li className="text-emerald-300">Zero regressions introduced since previous audit.</li>
              )}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">Baseline snapshot recorded. Future regressions will be highlighted here.</p>
          )}
        </div>

        <div className={`rounded-xl border p-4 ${subBg}`}>
          <h4 className="text-sm font-bold text-sky-400 mb-2">What changed</h4>
          {comparison?.hasPrevious ? (
            <div className="text-xs space-y-1">
              <p>Previous Audit #{comparison.previousAuditId} ({comparison.previousDate} UTC): <strong>{comparison.previousScore}/100</strong></p>
              <p>Net Score Delta: <strong>{comparison.scoreDelta >= 0 ? `+${comparison.scoreDelta}` : comparison.scoreDelta} points</strong></p>
              <p>Resolved {comparison.issuesFixed?.length || 0} issue(s) · Detected {comparison.newIssues?.length || 0} new issue(s).</p>
            </div>
          ) : (
            <p className="text-xs text-slate-400">First audit recorded for this domain. Use "Trigger Re-Audit" anytime to compare deltas.</p>
          )}
        </div>

        <div className={`rounded-xl border p-4 ${subBg}`}>
          <h4 className="text-sm font-bold text-amber-400 flex items-center gap-1.5 mb-2">
            <AlertCircle className="h-4 w-4" /> What needs immediate action
          </h4>
          <ul className="text-xs space-y-1.5">
            {currentIssues.slice(0, 4).map((iss) => (
              <li key={iss.id}>
                <span className="font-bold text-rose-400">[{iss.severity}]</span> {iss.title} — <code className="font-mono">{iss.affected_url}</code>
              </li>
            ))}
            {currentIssues.length === 0 && <li className="text-emerald-400">All critical and high-priority issues resolved!</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
