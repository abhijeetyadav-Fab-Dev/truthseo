import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Code2,
  UserCheck,
  RefreshCw,
  Wrench,
  Eye,
  Sparkles,
  X
} from 'lucide-react';

export function severityBadgeStyle(severity, darkMode) {
  switch (severity) {
    case 'Critical':
      return darkMode
        ? 'bg-red-500/20 text-red-300 border-red-500/50'
        : 'bg-red-100 text-red-800 border-red-300';
    case 'High':
      return darkMode
        ? 'bg-orange-500/20 text-orange-300 border-orange-500/50'
        : 'bg-orange-100 text-orange-800 border-orange-300';
    case 'Medium':
      return darkMode
        ? 'bg-yellow-500/20 text-yellow-200 border-yellow-500/50'
        : 'bg-yellow-100 text-yellow-800 border-yellow-300';
    default:
      return darkMode
        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
        : 'bg-sky-100 text-sky-800 border-sky-300';
  }
}

export default function ErrorTruthCard({
  issue,
  developers = [],
  currentRole = 'owner',
  darkMode = true,
  onUpdateIssue,
  onTriggerReaudit
}) {
  const [copied, setCopied] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [showInlineWorkbench, setShowInlineWorkbench] = useState(false);
  const [inlineMode, setInlineMode] = useState('diff'); // 'diff' | 'preview'
  const [workbenchData, setWorkbenchData] = useState(null);
  const [loadingWorkbench, setLoadingWorkbench] = useState(false);

  const lineMatch = String(issue.code_location || '').match(/\bLine\s+~?(\d+)/i);
  const exactLine = issue.line_number || (lineMatch ? Number(lineMatch[1]) : 1);
  const refLineMatch = String(issue.evidence || '').match(/Linked from:\s*(https?:\/\/[^\s(]+)\s*\(line\s+(\d+)\)/i);
  const isRefLinkIssue = issue.rule_code === 'TRAILING_SLASH_DUPLICATE_URL' && Boolean(refLineMatch);

  // Use clean /goto HTTP 302 redirect route so clicking ALWAYS redirects cleanly to exact #L{line}!
  const backendGotoSourceHref = `/api/issues/${issue.id}/goto`;
  const backendGotoPreviewHref = `/api/issues/${issue.id}/goto?view=preview`;

  const displayLineLabel = isRefLinkIssue
    ? `Line ${refLineMatch[2]} (Referring Page)`
    : `Line ${exactLine}`;

  const openInlinePanel = async (mode) => {
    if (showInlineWorkbench && inlineMode === mode) {
      setShowInlineWorkbench(false);
      return;
    }
    setInlineMode(mode);
    setShowInlineWorkbench(true);
    if (!workbenchData) {
      setLoadingWorkbench(true);
      try {
        const q = isRefLinkIssue ? '?format=json&ref=1' : '?format=json';
        const res = await fetch(`/api/issues/${issue.id}/source${q}`);
        const data = await res.json();
        setWorkbenchData(data);
      } catch {
        // ignore
      } finally {
        setLoadingWorkbench(false);
      }
    }
  };

  const handleCopyFix = async () => {
    try {
      await navigator.clipboard.writeText(issue.fixed_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  const handleStatusChange = async (newStatus) => {
    setUpdating(true);
    await onUpdateIssue(issue.id, { resolutionStatus: newStatus });
    setUpdating(false);
  };

  const handleAssigneeChange = async (e) => {
    const assignedTo = e.target.value ? Number(e.target.value) : null;
    setUpdating(true);
    await onUpdateIssue(issue.id, { assignedTo, resolutionStatus: assignedTo ? 'in_progress' : issue.resolution_status });
    setUpdating(false);
  };

  const cardSurface = darkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  const mutedText = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <article
      className={`rounded-xl border p-5 transition-all ${cardSurface} ${
        issue.resolution_status === 'fixed' ? 'opacity-75 ring-1 ring-emerald-500/40' : ''
      }`}
      aria-label={`${issue.severity} issue: ${issue.title}`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-700/40 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${severityBadgeStyle(issue.severity, darkMode)}`}>
              {issue.severity === 'Critical' ? <AlertOctagon className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {issue.severity}
            </span>
            <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium ${darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'}`}>
              {issue.category}
            </span>
            <span className={`rounded-md px-2.5 py-0.5 text-xs font-medium ${darkMode ? 'bg-indigo-500/15 text-indigo-300' : 'bg-indigo-50 text-indigo-700'}`}>
              Effort: {issue.effort}
            </span>
            {issue.http_status && (
              <span className={`rounded-md px-2.5 py-0.5 text-xs font-mono font-semibold ${darkMode ? 'bg-slate-800 text-amber-300' : 'bg-amber-50 text-amber-800'}`}>
                HTTP: {issue.http_status}
              </span>
            )}
            <a
              href={backendGotoSourceHref}
              target="_blank"
              rel="noreferrer"
              title="Redirects directly to exact error line in Backend Source & highlights it in red"
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/60 bg-rose-500/20 hover:bg-rose-500/35 px-2.5 py-0.5 text-xs font-mono font-bold text-rose-200 transition"
            >
              <Code2 className="h-3.5 w-3.5" /> Open Backend &amp; Highlight {displayLineLabel} <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={backendGotoPreviewHref}
              target="_blank"
              rel="noreferrer"
              title="Opens Live Before-vs-After Visual & Rendered Page Preview after code repair"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/60 bg-emerald-500/20 hover:bg-emerald-500/35 px-2.5 py-0.5 text-xs font-bold text-emerald-200 transition"
            >
              <Sparkles className="h-3.5 w-3.5" /> Live After-Repair Preview <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <h3 className="text-base sm:text-lg font-bold leading-snug">{issue.title}</h3>

          <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${mutedText}`}>
            <span className="inline-flex items-center gap-1 font-mono break-all">
              <strong>Affected URL:</strong>{' '}
              <a
                href={issue.affected_url}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                {issue.affected_url} <ExternalLink className="h-3 w-3" />
              </a>
            </span>
            <span className="inline-flex items-center gap-1 font-mono break-all">
              <strong>Backend Error Redirect:</strong>{' '}
              <a
                href={backendGotoSourceHref}
                target="_blank"
                rel="noreferrer"
                className="text-rose-400 hover:underline inline-flex items-center gap-1 font-bold"
              >
                {backendGotoSourceHref} → #{displayLineLabel} <ExternalLink className="h-3 w-3" />
              </a>
            </span>
          </div>
        </div>

        {/* Workflow & Role Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openInlinePanel('diff')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              showInlineWorkbench && inlineMode === 'diff'
                ? 'border-rose-500 bg-rose-500/25 text-rose-100'
                : darkMode
                  ? 'border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200'
                  : 'border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            Code Line Diff
          </button>

          <button
            type="button"
            onClick={() => openInlinePanel('preview')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              showInlineWorkbench && inlineMode === 'preview'
                ? 'border-emerald-500 bg-emerald-500/25 text-emerald-100'
                : darkMode
                  ? 'border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            After-Repair Preview
          </button>

          <label className="sr-only" htmlFor={`assign-${issue.id}`}>Assign issue to developer</label>
          <div className="flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <select
              id={`assign-${issue.id}`}
              value={issue.assigned_to || ''}
              onChange={handleAssigneeChange}
              disabled={updating}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                darkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <option value="">Unassigned</option>
              {developers.map((dev) => (
                <option key={dev.id} value={dev.id}>
                  {dev.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={updating}
            onClick={() => handleStatusChange(issue.resolution_status === 'fixed' ? 'open' : 'fixed')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              issue.resolution_status === 'fixed'
                ? 'bg-emerald-500 text-slate-950'
                : darkMode
                  ? 'bg-slate-800 hover:bg-emerald-500/20 text-slate-200 border border-slate-700'
                  : 'bg-slate-100 hover:bg-emerald-100 text-slate-800 border border-slate-300'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {issue.resolution_status === 'fixed' ? 'Marked Fixed' : 'Mark as Fixed'}
          </button>

          {currentRole === 'developer' && onTriggerReaudit && (
            <button
              type="button"
              onClick={onTriggerReaudit}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Re-Audit
            </button>
          )}
        </div>
      </div>

      {/* Inline Expandable Backend Source Diff + Live After-Repair Visual Preview */}
      {showInlineWorkbench && (
        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-slate-950 overflow-hidden shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3.5 py-2.5 border-b border-slate-800 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInlineMode('diff')}
                className={`rounded-md px-2.5 py-1 font-bold cursor-pointer ${inlineMode === 'diff' ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                1. Backend Source Before vs After (#L{workbenchData?.focusLine || exactLine})
              </button>
              <button
                type="button"
                onClick={() => setInlineMode('preview')}
                className={`rounded-md px-2.5 py-1 font-bold cursor-pointer ${inlineMode === 'preview' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                2. Visual Preview After Code Repair ✨
              </button>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={inlineMode === 'preview' ? backendGotoPreviewHref : backendGotoSourceHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-xs font-bold text-white"
              >
                Open Full-Screen Workbench &amp; Live Page Split-Preview <ExternalLink className="h-3 w-3" />
              </a>
              <button type="button" onClick={() => setShowInlineWorkbench(false)} className="text-slate-400 hover:text-white p-1 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {loadingWorkbench ? (
            <div className="p-5 text-xs font-mono text-slate-400">Loading exact backend line highlight &amp; building repaired preview...</div>
          ) : inlineMode === 'diff' && workbenchData?.excerpt ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 font-mono text-xs">
              <div>
                <div className="bg-red-950/60 text-red-200 px-3 py-1.5 font-sans font-bold text-[11px] border-b border-red-500/30">
                  ✖ BEFORE REPAIR — Highlighted Error Line #{workbenchData.focusLine}
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full border-collapse">
                    <tbody>
                      {workbenchData.excerpt.map((row) => (
                        <tr
                          key={row.line}
                          className={row.isErrorLine ? 'bg-rose-500/25 border-l-4 border-rose-500 text-rose-100 font-semibold' : 'text-slate-400'}
                        >
                          <td className={`w-12 select-none text-right pr-2.5 py-0.5 border-r border-slate-800 ${row.isErrorLine ? 'text-rose-300 font-extrabold bg-rose-950/70' : 'text-slate-600'}`}>
                            {row.line}
                          </td>
                          <td className="pl-2.5 pr-3 py-0.5 whitespace-pre-wrap break-all">{row.text || ' '}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="bg-emerald-950/60 text-emerald-200 px-3 py-1.5 font-sans font-bold text-[11px] border-b border-emerald-500/30">
                  ✔ AFTER CODE REPAIR — Patched Backend Source
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full border-collapse">
                    <tbody>
                      {(workbenchData.repairedExcerpt || []).map((row) => (
                        <tr
                          key={row.line}
                          className={row.isFixedLine ? 'bg-emerald-500/25 border-l-4 border-emerald-500 text-emerald-100 font-semibold' : 'text-slate-400'}
                        >
                          <td className={`w-12 select-none text-right pr-2.5 py-0.5 border-r border-slate-800 ${row.isFixedLine ? 'text-emerald-300 font-extrabold bg-emerald-950/70' : 'text-slate-600'}`}>
                            {row.line}
                          </td>
                          <td className="pl-2.5 pr-3 py-0.5 whitespace-pre-wrap break-all">{row.text || ' '}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : workbenchData?.visualImpactHtml ? (
            <div className="p-4">
              <style>{`
                .impact-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
                @media (max-width: 900px) { .impact-grid { grid-template-columns: 1fr; } }
                .impact-card { border-radius: 10px; padding: 12px; }
                .impact-card.bad { background: #1c1017; border: 1px solid #ef444466; }
                .impact-card.good { background: #071f1a; border: 1px solid #10b98166; }
                .impact-hdr { font-size: 11px; font-weight: 800; text-transform: uppercase; margin-bottom: 8px; }
                .impact-card.bad .impact-hdr { color: #fca5a5; }
                .impact-card.good .impact-hdr { color: #6ee7b7; }
                .serp-box { background: #ffffff; color: #202124; border-radius: 8px; padding: 12px 14px; font-family: Arial, sans-serif; }
                .serp-url { font-size: 11px; color: #202124; margin-bottom: 2px; word-break: break-all; }
                .serp-title { font-size: 16px; color: #1a0dab; font-weight: 600; margin-bottom: 3px; }
                .serp-stars { font-size: 12px; color: #f59e0b; font-weight: 700; margin-bottom: 3px; }
                .serp-stars span { color: #4b5563; font-weight: 400; }
                .serp-desc { font-size: 12px; color: #4d5156; }
                .schema-alert-bad { margin-top: 8px; padding: 6px 9px; background: #fef2f2; color: #991b1b; border-left: 3px solid #ef4444; border-radius: 4px; font-size: 11.5px; font-weight: 600; }
                .schema-alert-good { margin-top: 8px; padding: 6px 9px; background: #ecfdf5; color: #065f46; border-left: 3px solid #10b981; border-radius: 4px; font-size: 11.5px; font-weight: 600; }
                .mini-pre { padding: 8px; border-radius: 6px; font-family: monospace; font-size: 11.5px; white-space: pre-wrap; word-break: break-all; }
                .bad-pre { background: #2d0a10; color: #fecaca; }
                .good-pre { background: #042f2e; color: #a7f3d0; }
              `}</style>
              <div dangerouslySetInnerHTML={{ __html: workbenchData.visualImpactHtml }} />
            </div>
          ) : null}
        </div>
      )}

      {/* Impacts & Evidence Grid */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
        <div className={`rounded-lg p-3 ${darkMode ? 'bg-slate-950/60 border border-slate-800' : 'bg-slate-50 border border-slate-200'}`}>
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-1">SEO Impact</div>
          <p className="text-xs sm:text-sm leading-relaxed">{issue.seo_impact}</p>
        </div>
        <div className={`rounded-lg p-3 ${darkMode ? 'bg-slate-950/60 border border-slate-800' : 'bg-slate-50 border border-slate-200'}`}>
          <div className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-1">User Impact</div>
          <p className="text-xs sm:text-sm leading-relaxed">{issue.user_impact}</p>
        </div>
      </div>

      {/* Detected vs Expected + Crawl Evidence */}
      <div className={`mt-3 rounded-lg p-3 text-xs space-y-1.5 ${darkMode ? 'bg-slate-950/80 border border-slate-800/80' : 'bg-slate-50 border border-slate-200'}`}>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            <strong>Code Location:</strong>{' '}
            <a
              href={backendGotoSourceHref}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-sky-400 hover:underline inline-flex items-center gap-1"
            >
              {issue.code_location} ({displayLineLabel}) <ExternalLink className="h-3 w-3" />
            </a>
          </span>
          {issue.detected_value && <span><strong>Detected:</strong> <code className="font-mono text-rose-400">{issue.detected_value}</code></span>}
          {issue.expected_value && <span><strong>Expected:</strong> <code className="font-mono text-emerald-400">{issue.expected_value}</code></span>}
        </div>
        <div className={mutedText}>
          <strong className={darkMode ? 'text-slate-200' : 'text-slate-800'}>Crawl Evidence:</strong> {issue.evidence}
        </div>
      </div>

      {/* Red Highlighted Problem Code vs Exact Fixed Code Snippet */}
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-lg border border-red-500/40 bg-red-950/35 overflow-hidden">
          <div className="flex items-center justify-between bg-red-950/70 px-3 py-1.5 border-b border-red-500/30">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-300">
              <Code2 className="h-3.5 w-3.5" /> Problem Code (Red Highlighted)
            </span>
            <a
              href={backendGotoSourceHref}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-mono text-red-200 hover:underline inline-flex items-center gap-1"
            >
              Go to Error #{displayLineLabel} <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <pre className="p-3 text-xs font-mono text-red-200 overflow-x-auto whitespace-pre-wrap bg-red-950/50 border-l-4 border-red-500">
            <code>{issue.problem_code}</code>
          </pre>
        </div>

        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 overflow-hidden">
          <div className="flex items-center justify-between bg-emerald-950/60 px-3 py-1.5 border-b border-emerald-500/30">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Wrench className="h-3.5 w-3.5" /> Proper Fixed Code Snippet
            </span>
            <div className="flex items-center gap-1.5">
              <a
                href={backendGotoPreviewHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded bg-sky-500/20 hover:bg-sky-500/35 px-2 py-0.5 text-[11px] font-semibold text-sky-200"
              >
                <Sparkles className="h-3 w-3" /> Preview Repair ↗
              </a>
              <button
                type="button"
                onClick={handleCopyFix}
                className="inline-flex items-center gap-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 cursor-pointer"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied!' : 'Copy Fix'}
              </button>
            </div>
          </div>
          <pre className="p-3 text-xs font-mono text-emerald-200 overflow-x-auto whitespace-pre-wrap bg-emerald-950/40 border-l-4 border-emerald-500">
            <code>{issue.fixed_code}</code>
          </pre>
        </div>
      </div>

      {/* Step-by-Step Implementation Instructions + Testing + Expected SEO Outcome */}
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
        <div className={`lg:col-span-2 rounded-lg p-3 ${darkMode ? 'bg-slate-950/50 border border-slate-800' : 'bg-slate-50 border border-slate-200'}`}>
          <div className="font-bold uppercase tracking-wider text-slate-300 mb-1.5">Step-by-Step Implementation Instructions</div>
          <ol className="list-decimal list-inside space-y-1 leading-relaxed">
            {(issue.fixInstructions || []).map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ol>
        </div>

        <div className={`rounded-lg p-3 space-y-2 ${darkMode ? 'bg-slate-950/50 border border-slate-800' : 'bg-slate-50 border border-slate-200'}`}>
          <div>
            <div className="font-bold uppercase tracking-wider text-sky-400">Testing &amp; Re-Audit</div>
            <p className="mt-0.5 leading-relaxed">{issue.testing_method}</p>
          </div>
          <div>
            <div className="font-bold uppercase tracking-wider text-emerald-400">Expected SEO Impact After Fixing</div>
            <p className="mt-0.5 leading-relaxed">{issue.expected_result}</p>
          </div>
        </div>
      </div>
    </article>
  );
}
