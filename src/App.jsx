import React, { useEffect, useState, useMemo } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  Mail,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  AlertOctagon,
  Globe,
  Moon,
  Sun,
  CalendarClock,
  Users,
  Sparkles,
  CheckCircle2,
  Scale,
  ServerCrash,
  Lock,
  ExternalLink,
  Sliders,
  Trash2,
  KeyRound
} from 'lucide-react';
import ErrorTruthCard from './components/ErrorTruthCard.jsx';
import EnterpriseSeoSuite from './components/EnterpriseSeoSuite.jsx';
import OmniSeoOps from './components/OmniSeoOps';
import AiContentGenerator from './components/AiContentGenerator';
import ApiKeysPanel from './components/ApiKeysPanel.jsx';
import TrendChart from './components/TrendChart.jsx';

function scoreColorClasses(score) {
  if (score >= 80) return { text: 'text-emerald-400', bar: 'bg-emerald-500', ring: 'border-emerald-500/40 bg-emerald-500/10', badge: 'Green (80–100)' };
  if (score >= 60) return { text: 'text-yellow-400', bar: 'bg-yellow-400', ring: 'border-yellow-500/40 bg-yellow-500/10', badge: 'Yellow (60–79)' };
  if (score >= 40) return { text: 'text-orange-400', bar: 'bg-orange-500', ring: 'border-orange-500/40 bg-orange-500/10', badge: 'Orange (40–59)' };
  return { text: 'text-red-400', bar: 'bg-red-500', ring: 'border-red-500/40 bg-red-500/10', badge: 'Red (0–39)' };
}

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [user, setUser] = useState(null);
  const [auditsList, setAuditsList] = useState([]);
  const [selectedAuditId, setSelectedAuditId] = useState(null);
  const [bundle, setBundle] = useState(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [crawling, setCrawling] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [toast, setToast] = useState('');

  // Crawl Form state
  const defaultDemoUrl = typeof window !== 'undefined' ? `${window.location.origin}/demo-target/` : 'http://127.0.0.1:4000/demo-target/';
  const [targetUrl, setTargetUrl] = useState(defaultDemoUrl);
  const [recipientEmail, setRecipientEmail] = useState('owner@example.com');
  const [maxPages, setMaxPages] = useState(50);
  const [maxDepth, setMaxDepth] = useState(3);
  const [allowSubdomains, setAllowSubdomains] = useState(false);
  const [useHeadlessBrowser, setUseHeadlessBrowser] = useState(true);
  const [showCrawlConfig, setShowCrawlConfig] = useState(false);

  // Active workspace tab
  const [activeTab, setActiveTab] = useState('overview');

  // Issue Filters
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [bulkUpdating, setBulkUpdating] = useState(false);

  // Bulk, Schedule, Competitor, Email & Admin states
  const [bulkText, setBulkText] = useState(`https://example.com\n${defaultDemoUrl}`);
  const [bulkResults, setBulkResults] = useState([]);
  const [bulkRunning, setBulkRunning] = useState(false);

  const [schedules, setSchedules] = useState([]);
  const [schedFreq, setSchedFreq] = useState('weekly');

  const [compPrimaryId, setCompPrimaryId] = useState('');
  const [compSecondaryId, setCompSecondaryId] = useState('');
  const [compResult, setCompResult] = useState(null);

  const [customEmailInput, setCustomEmailInput] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [previewEmailHtml, setPreviewEmailHtml] = useState(null);
  const [downloadingFormat, setDownloadingFormat] = useState('');

  // Live SMTP configuration state
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [showSmtpSetup, setShowSmtpSetup] = useState(false);

  const [wlName, setWlName] = useState('TruthSEO');
  const [adminData, setAdminData] = useState(null);
  const [cookieBannerDismissed, setCookieBannerDismissed] = useState(true);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4200);
  };

  const fetchInitial = async () => {
    try {
      const [meRes, listRes, schedRes, smtpRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/audits'),
        fetch('/api/schedules'),
        fetch('/api/smtp/status')
      ]);
      const meData = await meRes.json();
      const listData = await listRes.json();
      const schedData = await schedRes.json();
      const smtpData = await smtpRes.json();

      if (smtpData) {
        setSmtpConfigured(Boolean(smtpData.configured));
        if (smtpData.host) setSmtpHost(smtpData.host);
        if (smtpData.port) setSmtpPort(smtpData.port);
        if (smtpData.user) setSmtpUser(smtpData.user);
      }

      if (meData.user) {
        setUser(meData.user);
        setWlName(meData.user.white_label_name || 'TruthSEO');
      }
      setSchedules(schedData.schedules || []);
      const list = listData.audits || [];
      setAuditsList(list);
      if (list.length > 0 && !selectedAuditId) {
        setSelectedAuditId(list[0].id);
      }
    } catch (e) {
      setErrorBanner('Connecting to TruthSEO API server...');
    }
  };

  useEffect(() => {
    fetchInitial();
  }, []);

  const loadAuditDetail = async (id) => {
    if (!id) return;
    setLoadingAudit(true);
    try {
      const res = await fetch(`/api/audits/${id}`);
      const data = await res.json();
      if (res.ok) {
        setBundle(data);
        setCustomEmailInput(data.audit.recipient_email || 'owner@example.com');
        setErrorBanner('');
      }
    } catch (e) {
      setErrorBanner(e.message);
    } finally {
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    if (selectedAuditId) loadAuditDetail(selectedAuditId);
  }, [selectedAuditId]);

  const handleRunAudit = async (e, overrideUrl) => {
    if (e) e.preventDefault();
    const urlToScan = overrideUrl || targetUrl;
    setCrawling(true);
    setErrorBanner('');
    try {
      const res = await fetch('/api/audits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: urlToScan,
          maxPages: Number(maxPages),
          maxDepth: Number(maxDepth),
          allowSubdomains,
          useHeadlessBrowser,
          recipientEmail
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audit failed');

      const listRes = await fetch('/api/audits');
      const listData = await listRes.json();
      setAuditsList(listData.audits || []);
      setSelectedAuditId(data.auditId);
      await loadAuditDetail(data.auditId);
      showToast(`Website crawl & Truth Audit #${data.auditId} completed + Email report generated!`);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setCrawling(false);
    }
  };

  const handleRoleSwitch = async (role) => {
    const res = await fetch('/api/auth/switch-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role })
    });
    const data = await res.json();
    if (data.user) {
      setUser(data.user);
      setWlName(data.user.white_label_name || 'TruthSEO');
      showToast(`Switched active RBAC role to: ${data.user.name}`);
    }
  };

  const handleUpdateIssue = async (issueId, patch) => {
    const res = await fetch(`/api/issues/${issueId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      await loadAuditDetail(selectedAuditId);
      showToast('Issue workflow status updated.');
    }
  };

  const handleToggleDemoRepair = async (key) => {
    const res = await fetch('/demo-target/toggle-fix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key })
    });
    if (res.ok) {
      const d = await res.json();
      setBundle((prev) => prev ? { ...prev, demoSiteState: d.state } : prev);
      showToast('Live Demo Website patched! Click "Re-Crawl & Verify Progress" to measure your real score jump.');
    }
  };

  const handleDownloadReport = async (format) => {
    if (!audit) return;
    setDownloadingFormat(format);
    try {
      const res = await fetch(`/api/audits/${audit.id}/export/bundle?format=${format}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Export failed');

      // Decode base64 into Blob for reliable programmatic download
      const byteChars = atob(data.base64);
      const byteNumbers = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNumbers[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([new Uint8Array(byteNumbers)], { type: data.mimeType });
      const blobUrl = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = data.filename;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);

      showToast(`Exported ${data.filename} (also saved in workspace at ${data.workspacePath})`);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setDownloadingFormat('');
    }
  };

  const handleSaveSmtpConfig = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/smtp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: smtpHost, port: Number(smtpPort), user: smtpUser, pass: smtpPass })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save SMTP settings');
      setSmtpConfigured(true);
      setSmtpPass('');
      setShowSmtpSetup(false);
      showToast(`Live SMTP configured (${data.user} via ${data.host})! Future audit emails will deliver directly via authenticated SMTP.`);
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!selectedAuditId) return;
    setSendingEmail(true);
    try {
      const res = await fetch(`/api/audits/${selectedAuditId}/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientEmail: customEmailInput })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await loadAuditDetail(selectedAuditId);
      setPreviewEmailHtml(data.emailReport.html_body);
      if (data.deliveryNotice) {
        showToast(`${data.deliveryNotice}`);
      } else {
        showToast(`Email Report + PDF attachment sent to ${customEmailInput}!`);
      }
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setSendingEmail(false);
    }
  };

  const handleBulkAudit = async (e) => {
    e.preventDefault();
    setBulkRunning(true);
    try {
      const urls = bulkText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const res = await fetch('/api/audits/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, maxPages: 12, recipientEmail })
      });
      const data = await res.json();
      setBulkResults(data.results || []);
      const listRes = await fetch('/api/audits');
      const listData = await listRes.json();
      setAuditsList(listData.audits || []);
      showToast(`Completed bulk crawl across ${(data.results || []).length} domain(s).`);
    } finally {
      setBulkRunning(false);
    }
  };

  const handleCreateSchedule = async (e) => {
    e.preventDefault();
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl, frequency: schedFreq, recipientEmail, maxPages })
    });
    const data = await res.json();
    if (res.ok && data.schedule) {
      setSchedules((prev) => [data.schedule, ...prev]);
      showToast(`Scheduled ${schedFreq} recurring audit for ${targetUrl}`);
    }
  };

  const handleDeleteSchedule = async (id) => {
    await fetch(`/api/schedules/${id}`, { method: 'DELETE' });
    setSchedules((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCompareDomains = async () => {
    if (!compPrimaryId || !compSecondaryId) return;
    const res = await fetch(`/api/competitor-gap?primaryId=${compPrimaryId}&competitorId=${compSecondaryId}`);
    const data = await res.json();
    if (res.ok) setCompResult(data);
  };

  const handleSaveWhiteLabel = async (e) => {
    e.preventDefault();
    const res = await fetch('/api/auth/whitelabel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ whiteLabelName: wlName, whiteLabelColor: '#10b981' })
    });
    if (res.ok) {
      setUser((u) => ({ ...u, white_label_name: wlName }));
      showToast(`White-label agency brand updated to "${wlName}" for PDF & Email exports.`);
    }
  };

  const loadAdminOverview = async () => {
    const res = await fetch('/api/admin/overview');
    if (res.ok) setAdminData(await res.json());
  };

  useEffect(() => {
    if (activeTab === 'admin') loadAdminOverview();
  }, [activeTab]);

  const audit = bundle?.audit;
  const issues = bundle?.issues || [];
  const pages = bundle?.pages || [];
  const links = bundle?.links || [];

  const filteredIssues = useMemo(() => {
    return issues.filter((iss) => {
      if (severityFilter !== 'ALL' && iss.severity !== severityFilter) return false;
      if (categoryFilter !== 'ALL' && iss.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && (iss.resolution_status || 'open') !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${iss.title} ${iss.affected_url} ${iss.rule_code} ${iss.evidence} ${iss.problem_code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [issues, severityFilter, categoryFilter, statusFilter, searchQuery]);

  const handleBulkIssueUpdate = async (nextStatus) => {
    const openIds = filteredIssues.filter((i) => (i.resolution_status || 'open') === 'open').map((i) => i.id);
    if (openIds.length === 0) {
      showToast('No open issues in the current filter.');
      return;
    }
    setBulkUpdating(true);
    try {
      const res = await fetch('/api/issues/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueIds: openIds, resolutionStatus: nextStatus })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk update failed');
      await loadAuditDetail(selectedAuditId);
      showToast(`Updated ${data.updatedCount} issue(s) to ${nextStatus}.`);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleDeleteAudit = async (idToDelete) => {
    if (!idToDelete) return;
    try {
      const res = await fetch(`/api/audits/${idToDelete}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      const remaining = auditsList.filter((a) => a.id !== idToDelete);
      setAuditsList(remaining);
      if (selectedAuditId === idToDelete) {
        if (remaining.length > 0) {
          setSelectedAuditId(remaining[0].id);
        } else {
          setSelectedAuditId(null);
          setBundle(null);
        }
      }
      showToast(`Deleted audit #${idToDelete}.`);
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const scoreCards = audit ? [
    { area: 'Technical SEO', weight: '25%', score: audit.technical_score, measures: 'Crawlability, indexing, speed, redirects, sitemap, robots.txt, structured data, mobile support' },
    { area: 'On-Page / Organic SEO', weight: '25%', score: audit.onpage_score, measures: 'Titles, meta descriptions, headings, keywords, content depth, internal links, image SEO' },
    { area: 'Content Quality', weight: '15%', score: audit.content_score, measures: 'Originality, helpfulness, E-E-A-T expertise, freshness, readability, factual support' },
    { area: 'UX / Performance', weight: '10%', score: audit.ux_score, measures: 'Server TTFB / Core Web Vitals readiness, layout stability, mobile viewport, navigation clarity' },
    { area: 'Accessibility', weight: '10%', score: audit.accessibility_score, measures: 'WCAG alt text, form labels, keyboard focus, semantic HTML, heading order, html[lang]' },
    { area: 'Off-Page SEO', weight: '10%', score: audit.offpage_score, measures: 'Entity Organization/LocalBusiness schema, NAP consistency, outbound citation health, authority signals' },
    { area: 'Security & Privacy', weight: '5%', score: audit.security_score, measures: 'HTTPS, mixed content, CSP / X-Content-Type-Options headers, privacy policy & cookie transparency' },
    { area: 'AI-Content Risk & Trust', weight: 'Trust Review', score: audit.ai_risk_score, measures: 'Detects generic AI filler ("delve", "Ask ChatGPT", "In conclusion"), missing human E-E-A-T & citations' }
  ] : [];

  const shellClass = darkMode ? 'min-h-screen bg-slate-950 text-slate-100' : 'min-h-screen bg-slate-50 text-slate-900';
  const panelClass = darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const inputClass = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';

  const brandHeader = user?.white_label_name || 'TruthSEO';

  return (
    <div className={shellClass}>
      {/* Top Navbar */}
      <header className={`sticky top-0 z-30 border-b backdrop-blur-md ${darkMode ? 'bg-slate-950/90 border-slate-800' : 'bg-white/90 border-slate-200'}`}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight">{brandHeader}</span>
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-bold text-emerald-400">
                  EVIDENCE ENGINE v1.0
                </span>
              </div>
              <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                Website Truth Audit &amp; Exact Code-Fix Dashboard
              </p>
            </div>
          </div>

          {/* Role Switcher (Owner / Agency / Developer) + Dark Mode Toggle */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 px-2.5 py-1 text-xs">
              <Users className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <label htmlFor="role-switcher" className="font-semibold">Role:</label>
              <select
                id="role-switcher"
                value={user?.role || 'owner'}
                onChange={(e) => handleRoleSwitch(e.target.value)}
                className="bg-transparent font-bold text-emerald-400 focus:outline-none cursor-pointer"
              >
                <option value="owner" className="bg-slate-900 text-slate-100">Website Owner</option>
                <option value="agency" className="bg-slate-900 text-slate-100">SEO Agency / Consultant</option>
                <option value="developer" className="bg-slate-900 text-slate-100">Developer</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('api_keys')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === 'api_keys'
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700/60 hover:bg-slate-800/60 text-slate-300'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
              API Keys
            </button>

            {audit && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={downloadingFormat === 'pdf'}
                  onClick={() => handleDownloadReport('pdf')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> {downloadingFormat === 'pdf' ? 'Preparing...' : 'PDF Report'}
                </button>
                <button
                  type="button"
                  disabled={downloadingFormat === 'excel'}
                  onClick={() => handleDownloadReport('excel')}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'}`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> {downloadingFormat === 'excel' ? '...' : '.XLSX'}
                </button>
                <button
                  type="button"
                  disabled={downloadingFormat === 'csv'}
                  onClick={() => handleDownloadReport('csv')}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100'}`}
                >
                  <FileText className="h-3.5 w-3.5 text-sky-400" /> {downloadingFormat === 'csv' ? '...' : 'CSV'}
                </button>
                <a
                  href={`/api/audits/${audit.id}/export/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open direct PDF URL in new browser tab"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300' : 'border-slate-300 bg-white text-slate-700'}`}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className={`rounded-lg border p-2 transition ${darkMode ? 'border-slate-700 bg-slate-900 text-amber-300 hover:bg-slate-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl border border-emerald-400/50 bg-emerald-950/95 px-4 py-3 text-xs font-semibold text-emerald-100 shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <main id="main-content" className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-6">
        {/* Crawl Input Bar */}
        <section aria-label="Run Website Truth Audit" className={`rounded-2xl border p-5 ${panelClass}`}>
          <form onSubmit={handleRunAudit} className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-6">
                <label htmlFor="audit-url-input" className="block text-xs font-bold uppercase tracking-wider mb-1.5 text-emerald-400">
                  Website URL to Crawl &amp; Audit
                </label>
                <div className="relative">
                  <Globe className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                  <input
                    id="audit-url-input"
                    type="text"
                    required
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder="https://example.com"
                    className={`w-full rounded-xl border pl-10 pr-3 py-2.5 text-sm font-mono ${inputClass}`}
                  />
                </div>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="audit-email-input" className="block text-xs font-bold uppercase tracking-wider mb-1.5">
                  Send Audit Report To Email
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                  <input
                    id="audit-email-input"
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="you@company.com"
                    className={`w-full rounded-xl border pl-10 pr-3 py-2.5 text-sm ${inputClass}`}
                  />
                </div>
              </div>

              <div className="lg:col-span-3 flex items-end gap-2">
                <button
                  type="submit"
                  disabled={crawling}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 px-4 py-2.5 text-sm font-extrabold text-slate-950 transition cursor-pointer"
                >
                  {crawling ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  {crawling ? 'Crawling Live Site...' : 'Run Truth Audit'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCrawlConfig(!showCrawlConfig)}
                  aria-expanded={showCrawlConfig}
                  aria-label="Toggle crawler configuration"
                  className={`rounded-xl border p-2.5 ${darkMode ? 'border-slate-700 bg-slate-950 hover:bg-slate-800' : 'border-slate-300 bg-slate-50'}`}
                >
                  <Sliders className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Quick Presets & Crawler Settings */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className={darkMode ? 'text-slate-400' : 'text-slate-600'}>Quick Live Targets:</span>
                <button
                  type="button"
                  onClick={() => { setTargetUrl(defaultDemoUrl); handleRunAudit(null, defaultDemoUrl); }}
                  className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                >
                  Multi-Page Plumbing Testbed (502, 404, AI-Filler, Schema, Orphans)
                </button>
                <button
                  type="button"
                  onClick={() => { setTargetUrl('https://example.com'); handleRunAudit(null, 'https://example.com'); }}
                  className={`rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${darkMode ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700' : 'border-slate-300 bg-slate-100 text-slate-800'}`}
                >
                  https://example.com (Live Web)
                </button>
              </div>

              {auditsList.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="audit-history-select" className="font-semibold">Audit History ({auditsList.length}):</label>
                  <select
                    id="audit-history-select"
                    value={selectedAuditId || ''}
                    onChange={(e) => setSelectedAuditId(Number(e.target.value))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-mono ${inputClass}`}
                  >
                    {auditsList.map((a) => (
                      <option key={a.id} value={a.id}>
                        #{a.id} · {a.domain} · Score {a.overall_score}/100 ({a.created_at} UTC)
                      </option>
                    ))}
                  </select>
                  {audit && (
                    <>
                      <button
                        type="button"
                        disabled={crawling}
                        onClick={() => handleRunAudit(null, audit.target_url)}
                        title="Re-crawl this target and compute trend delta"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${crawling ? 'animate-spin' : ''}`} /> Re-Crawl
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAudit(audit.id)}
                        title="Delete this audit record"
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-400 hover:bg-red-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {showCrawlConfig && (
              <div className={`grid grid-cols-1 sm:grid-cols-4 gap-4 rounded-xl border p-4 text-xs ${darkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                <div>
                  <label htmlFor="cfg-max-pages" className="font-bold block mb-1">Max Pages Limit (1–200 — proper page audit)</label>
                  <input id="cfg-max-pages" type="number" min="1" max="200" value={maxPages} onChange={(e) => setMaxPages(e.target.value)} className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
                  <p className="mt-1 text-[10px] text-slate-500">Proper Page Audit enforces zero-content, critical/thin-content, SPA-shell, duplicates and orphan rules — not just title/meta length.</p>
                </div>
                <div>
                  <label htmlFor="cfg-max-depth" className="font-bold block mb-1">Max Crawl Depth (0–5)</label>
                  <input id="cfg-max-depth" type="number" min="0" max="5" value={maxDepth} onChange={(e) => setMaxDepth(e.target.value)} className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input id="cfg-subdomains" type="checkbox" checked={allowSubdomains} onChange={(e) => setAllowSubdomains(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
                  <label htmlFor="cfg-subdomains" className="font-semibold">Allow crawling subdomains</label>
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input id="cfg-headless" type="checkbox" checked={useHeadlessBrowser} onChange={(e) => setUseHeadlessBrowser(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
                  <label htmlFor="cfg-headless" className="font-semibold text-emerald-400">Headless Chromium CWV &amp; Contrast</label>
                </div>
              </div>
            )}
          </form>

          {errorBanner && (
            <div role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
              <strong>Security / Crawler Notice:</strong> {errorBanner}
            </div>
          )}
        </section>

        {/* Interactive Demo Live-Fix Sandbox Bar (when inspecting /demo-target) */}
        {audit && audit.target_url.includes('/demo-target') && bundle?.demoSiteState && (
          <section className={`rounded-2xl border p-4 ${darkMode ? 'bg-indigo-950/25 border-indigo-500/30' : 'bg-indigo-50 border-indigo-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" /> Interactive Live-Target Repair Simulator (/demo-target)
                </h2>
                <p className={`text-xs mt-0.5 ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  Toggle real server-side code fixes on the live target website, then click <strong>Re-Crawl &amp; Verify Progress</strong> to watch your Truth Score &amp; Trend Chart update honestly!
                </p>
              </div>
              <button
                type="button"
                disabled={crawling}
                onClick={() => handleRunAudit(null, audit.target_url)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${crawling ? 'animate-spin' : ''}`} /> Re-Crawl &amp; Verify Progress
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {[
                { key: 'fixedCheckout502', label: 'Fix /checkout 502 Bad Gateway' },
                { key: 'fixedServicesBrokenLink', label: 'Fix /services Broken 404 Link' },
                { key: 'fixedAustinMetadata', label: 'Fix /plumbing/austin Title, Meta, Viewport & H1' },
                { key: 'fixedAiBlogFiller', label: 'Rewrite AI-Filler Blog with Human E-E-A-T Data' }
              ].map((item) => {
                const active = bundle.demoSiteState[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleDemoRepair(item.key)}
                    className={`rounded-lg border px-3 py-1.5 font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : darkMode ? 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800' : 'bg-white border-slate-300 text-slate-800'
                    }`}
                  >
                    {active ? '✓ Patched: ' : 'Apply Live Patch: '} {item.label}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Navigation Tabs */}
        <nav aria-label="Audit Workspace Sections" className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2">
          {[
            { id: 'overview', label: 'Main Truth Dashboard' },
            { id: 'issues', label: `Error Truth Cards (${issues.length})` },
            { id: 'pages', label: `Crawled Pages & Links (${pages.length})` },
            { id: 'trends', label: 'Trend & History Comparison' },
            { id: 'ai_offpage', label: 'AI-Content & Off-Page Review' },
            { id: 'email', label: `Email Reports (${bundle?.emails?.length || 0})` },
            { id: 'bulk_schedule', label: 'Bulk, Schedules & Competitor Gap' },
            { id: 'admin', label: 'RBAC, White-Label & Security' },
            { id: 'enterprise', label: 'Enterprise SEO, Content & Research' }
            ,{ id: 'omni', label: 'OmniSEO Command Deck' }
            ,{ id: 'ai_content', label: 'AI Content Generator' }
            ,{ id: 'api_keys', label: 'API Keys & Integrations' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-emerald-500 text-slate-950'
                  : darkMode
                    ? 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {loadingAudit && !audit && (
          <div className="p-12 text-center text-sm text-slate-400">Loading verified crawl telemetry...</div>
        )}

        {/* TAB 1: MAIN TRUTH DASHBOARD */}
        {audit && activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Hero Truth Score + KPI Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Overall Truth Score Gauge Card */}
              <div className={`lg:col-span-4 rounded-2xl border p-6 flex flex-col justify-between ${panelClass}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Website Truth Score</span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${scoreColorClasses(audit.overall_score).ring} ${scoreColorClasses(audit.overall_score).text}`}>
                      {audit.score_status}
                    </span>
                  </div>

                  <div className="my-5 flex items-baseline gap-3">
                    <span className={`text-6xl font-black tracking-tight ${scoreColorClasses(audit.overall_score).text}`}>
                      {audit.overall_score}
                    </span>
                    <span className="text-xl font-bold text-slate-500">/ 100</span>
                  </div>

                  <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden mb-3">
                    <div
                      className={`h-full transition-all duration-500 ${scoreColorClasses(audit.overall_score).bar}`}
                      style={{ width: `${audit.overall_score}%` }}
                    />
                  </div>

                  <div className="text-xs space-y-1 text-slate-400">
                    <div><strong className="text-slate-200">Audited URL:</strong> <span className="font-mono break-all">{audit.target_url}</span></div>
                    <div><strong className="text-slate-200">Timestamp:</strong> {audit.created_at} UTC</div>
                    <div><strong className="text-slate-200">Render Mode:</strong> <span className="uppercase font-mono text-emerald-400">{audit.render_mode === 'hybrid_chromium_js' ? 'HYBRID + HEADLESS CHROMIUM (CWV & WCAG)' : audit.render_mode}</span></div>
                    <div><strong className="text-slate-200">CWV Telemetry:</strong> <span className="font-mono text-amber-300">{audit.cwv_status}</span></div>
                    <div>
                      <strong className="text-slate-200">Last Audit Comparison:</strong>{' '}
                      <span className="font-semibold text-sky-400">
                        {audit.comparison?.hasPrevious
                          ? `${audit.comparison.trendLabel} (${audit.comparison.scoreDelta >= 0 ? `+${audit.comparison.scoreDelta}` : audit.comparison.scoreDelta} pts)`
                          : 'Baseline (First Crawl)'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Transparent Weighted Formula Box */}
                <div className={`mt-5 rounded-xl border p-3 text-[11px] font-mono ${darkMode ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
                  <div className="font-sans font-bold text-emerald-400 mb-1">Transparent Scoring Formula:</div>
                  Overall = (Tech {audit.technical_score}×0.25) + (OnPage {audit.onpage_score}×0.25) + (Content {audit.content_score}×0.15) + (UX {audit.ux_score}×0.10) + (A11y {audit.accessibility_score}×0.10) + (OffPage {audit.offpage_score}×0.10) + (Sec {audit.security_score}×0.05) = <strong>{audit.overall_score}/100</strong>
                </div>
              </div>

              {/* 12 Core Crawl & Issue Telemetry Metrics */}
              <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Critical Issues', val: audit.critical_count, color: 'text-red-400', sub: 'Immediate fix required' },
                  { label: 'High-Priority Issues', val: audit.high_count, color: 'text-orange-400', sub: 'Ranking & UX impact' },
                  { label: 'Medium Issues', val: audit.medium_count, color: 'text-yellow-300', sub: 'Optimization needed' },
                  { label: 'Low Issues', val: audit.low_count, color: 'text-sky-400', sub: 'Hygiene & polish' },
                  { label: 'Pages Crawled', val: audit.pages_crawled, color: 'text-emerald-400', sub: `${audit.pages_indexed} indexable / ${audit.pages_not_indexed} non-indexable` },
                  { label: 'Blocked by robots.txt', val: audit.pages_blocked, color: 'text-amber-300', sub: 'Respected Disallow rules' },
                  { label: 'Links Checked', val: audit.internal_links_checked + audit.external_links_checked, color: 'text-slate-100', sub: `${audit.internal_links_checked} internal · ${audit.external_links_checked} external` },
                  { label: 'Broken Links Found', val: audit.broken_links_found, color: audit.broken_links_found > 0 ? 'text-red-400' : 'text-emerald-400', sub: '404 / 5xx / dead targets' },
                  { label: 'Avg Server Speed', val: `${audit.avg_response_ms} ms`, color: audit.avg_response_ms < 500 ? 'text-emerald-400' : 'text-yellow-300', sub: 'Measured HTTP TTFB' },
                  { label: 'Mobile Usability', val: audit.mobile_status.startsWith('Good') ? 'Good' : 'Action Needed', color: audit.mobile_status.startsWith('Good') ? 'text-emerald-400' : 'text-orange-400', sub: audit.mobile_status },
                  { label: 'XML Sitemap', val: audit.sitemap_found ? 'Verified' : 'Missing', color: audit.sitemap_found ? 'text-emerald-400' : 'text-red-400', sub: audit.sitemap_in_robots ? 'Declared in robots.txt' : 'Not in robots.txt' },
                  { label: 'AI-Content Trust', val: `${audit.ai_risk_score}/100`, color: scoreColorClasses(audit.ai_risk_score).text, sub: 'Human originality & E-E-A-T' }
                ].map((stat, idx) => (
                  <div key={idx} className={`rounded-xl border p-4 flex flex-col justify-between ${panelClass}`}>
                    <span className="text-xs font-semibold text-slate-400">{stat.label}</span>
                    <div className={`text-2xl font-extrabold my-1.5 ${stat.color}`}>{stat.val}</div>
                    <span className="text-[11px] text-slate-500 leading-tight">{stat.sub}</span>
                  </div>
                ))}

                {/* Core Web Vitals & Honest Verification Disclosure Banner */}
                <div className={`col-span-2 sm:col-span-4 rounded-xl border p-4 ${darkMode ? 'bg-amber-500/10 border-amber-500/30' : 'bg-amber-50 border-amber-300'}`}>
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-1">
                    Honest Verification Status (“Never Pretend a Check Passed”)
                  </div>
                  <div className="text-xs mb-1"><strong>Core Web Vitals Status:</strong> {audit.cwv_status}</div>
                  <ul className="text-xs space-y-1 list-disc list-inside text-slate-300">
                    {(audit.unverifiedChecks || []).map((u, i) => (
                      <li key={i} className={darkMode ? 'text-slate-300' : 'text-slate-800'}>
                        <strong>{u.area}:</strong> {u.status}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* 8 Color-Coded Category Score Cards */}
            <section aria-label="Category Score Cards">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-lg font-bold">8-Pillar SEO, UX, Security &amp; AI-Trust Scorecards</h2>
                <div className="flex items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Green 80–100</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-yellow-400" /> Yellow 60–79</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Orange 40–59</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Red 0–39</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {scoreCards.map((sc) => {
                  const col = scoreColorClasses(sc.score);
                  return (
                    <button
                      key={sc.area}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(sc.area === 'AI-Content Risk & Trust' ? 'AI-Content Risk' : sc.area);
                        setActiveTab('issues');
                      }}
                      className={`text-left rounded-xl border p-4 transition hover:scale-[1.01] cursor-pointer ${panelClass}`}
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <span className="font-bold">{sc.area}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">{sc.weight}</span>
                      </div>
                      <div className="flex items-baseline justify-between my-2">
                        <span className={`text-3xl font-black ${col.text}`}>{sc.score}</span>
                        <span className={`text-[11px] font-semibold ${col.text}`}>{col.badge}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden mb-2.5">
                        <div className={`h-full ${col.bar}`} style={{ width: `${sc.score}%` }} />
                      </div>
                      <p className={`text-xs leading-relaxed ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>{sc.measures}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Top Quick Wins (Highest Impact-to-Effort Leverage) */}
            {bundle?.quickWins && bundle.quickWins.length > 0 && (
              <section aria-label="Highest-Leverage Quick Wins" className={`rounded-2xl border p-5 ${panelClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-base font-bold flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-emerald-400" />
                      Priority Quick-Win Queue (Top {Math.min(5, bundle.quickWins.length)} High-Leverage Fixes)
                    </h2>
                    <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      Ranked by severity impact divided by implementation effort so developers lift Truth Score fastest.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setStatusFilter('open'); setCategoryFilter('ALL'); setSeverityFilter('ALL'); setActiveTab('issues'); }}
                    className="text-xs font-bold text-emerald-400 hover:underline cursor-pointer"
                  >
                    Open Full Triage Queue &rarr;
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {bundle.quickWins.slice(0, 5).map((qw) => (
                    <div
                      key={qw.id}
                      className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2 ${darkMode ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className={`font-bold px-2 py-0.5 rounded ${
                            qw.severity === 'Critical' ? 'bg-red-500/20 text-red-300' :
                            qw.severity === 'High' ? 'bg-orange-500/20 text-orange-300' :
                            qw.severity === 'Medium' ? 'bg-yellow-500/20 text-yellow-300' :
                            'bg-slate-700 text-slate-300'
                          }`}>{qw.severity}</span>
                          <span className="font-mono text-emerald-400">Impact {qw.priorityScore} · {qw.effort}</span>
                        </div>
                        <p className="text-xs font-bold leading-snug line-clamp-2">{qw.title}</p>
                        <p className="text-[11px] font-mono text-slate-400 truncate">{qw.affected_url}</p>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-slate-800/60 text-[11px]">
                        <button
                          type="button"
                          onClick={() => { setSearchQuery(qw.rule_code); setActiveTab('issues'); }}
                          className="font-semibold text-emerald-400 hover:underline cursor-pointer"
                        >
                          Inspect Fix &rarr;
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateIssue(qw.id, { resolutionStatus: 'fixed' })}
                          className="font-semibold text-slate-400 hover:text-emerald-300 cursor-pointer"
                        >
                          Mark Fixed
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Top Urgent Error Truth Cards Preview */}
            <section aria-label="Top Urgent Error Truth Cards" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <ServerCrash className="h-5 w-5 text-red-400" />
                  Urgent Evidence-Based Error Truth Cards (Top {Math.min(4, issues.length)} of {issues.length})
                </h2>
                <button
                  type="button"
                  onClick={() => { setCategoryFilter('ALL'); setSeverityFilter('ALL'); setActiveTab('issues'); }}
                  className="text-xs font-bold text-emerald-400 hover:underline cursor-pointer"
                >
                  Inspect All {issues.length} Error Truth Cards &rarr;
                </button>
              </div>

              <div className="space-y-4">
                {issues.slice(0, 4).map((iss) => (
                  <ErrorTruthCard
                    key={iss.id}
                    issue={iss}
                    developers={bundle.developers}
                    currentRole={user?.role}
                    darkMode={darkMode}
                    onUpdateIssue={handleUpdateIssue}
                    onTriggerReaudit={() => handleRunAudit(null, audit.target_url)}
                  />
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: ALL ERROR TRUTH CARDS & CODE FIXES */}
        {audit && activeTab === 'issues' && (
          <section className="space-y-4">
            <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${panelClass}`}>
              <div className="flex flex-wrap items-center gap-2">
                {['ALL', 'Critical', 'High', 'Medium', 'Low'].map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverityFilter(sev)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      severityFilter === sev ? 'bg-emerald-500 text-slate-950' : darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {sev}
                  </button>
                ))}

                <select
                  aria-label="Filter by audit category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${inputClass}`}
                >
                  <option value="ALL">All Categories</option>
                  <option value="Technical SEO">Technical SEO</option>
                  <option value="On-Page / Organic SEO">On-Page / Organic SEO</option>
                  <option value="Content Quality">Content Quality</option>
                  <option value="Accessibility">Accessibility</option>
                  <option value="UX / Performance">UX / Performance</option>
                  <option value="Security & Privacy">Security &amp; Privacy</option>
                  <option value="Off-Page SEO">Off-Page SEO</option>
                  <option value="AI-Content Risk">AI-Content Risk</option>
                </select>

                <select
                  aria-label="Filter by resolution status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${inputClass}`}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="fixed">Fixed</option>
                  <option value="ignored">Ignored</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkUpdating}
                  onClick={() => handleBulkIssueUpdate('in_progress')}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                >
                  Mark Open &rarr; In Progress
                </button>
                <button
                  type="button"
                  disabled={bulkUpdating}
                  onClick={() => handleBulkIssueUpdate('fixed')}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                >
                  Mark Open &rarr; Fixed
                </button>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search URL, 502, broken link, schema..."
                  aria-label="Search issues"
                  className={`rounded-lg border px-3 py-1.5 text-xs w-full sm:w-64 ${inputClass}`}
                />
              </div>
            </div>

            <div className="text-xs text-slate-400">
              Showing <strong>{filteredIssues.length}</strong> of {issues.length} evidence-backed findings.
            </div>

            <div className="space-y-4">
              {filteredIssues.map((iss) => (
                <ErrorTruthCard
                  key={iss.id}
                  issue={iss}
                  developers={bundle.developers}
                  currentRole={user?.role}
                  darkMode={darkMode}
                  onUpdateIssue={handleUpdateIssue}
                  onTriggerReaudit={() => handleRunAudit(null, audit.target_url)}
                />
              ))}
              {filteredIssues.length === 0 && (
                <div className={`rounded-xl border p-8 text-center text-sm ${panelClass}`}>
                  No issues match the current filter criteria.
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 3: CRAWLED PAGES & LINKS */}
        {audit && activeTab === 'pages' && (
          <div className="space-y-6">
            <div className={`rounded-xl border overflow-hidden ${panelClass}`}>
              <div className="p-4 border-b border-slate-800">
                <h2 className="text-base font-bold">Crawled Pages Inventory ({pages.length})</h2>
                <p className="text-xs text-slate-400">HTTP status, redirect chains, response times, metadata, word counts, orphan detection, and AI-content review status.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={darkMode ? 'bg-slate-950 text-slate-300' : 'bg-slate-100 text-slate-700'}>
                    <tr>
                      <th className="p-3">URL</th>
                      <th className="p-3">HTTP</th>
                      <th className="p-3">TTFB</th>
                      <th className="p-3">Title &amp; Meta</th>
                      <th className="p-3">Words / H1</th>
                      <th className="p-3">Schema</th>
                      <th className="p-3">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {pages.map((p) => (
                      <tr key={p.id}>
                        <td className="p-3 font-mono break-all max-w-xs">
                          <a href={p.url} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline inline-flex items-center gap-1">
                            {p.url} <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                          <div className="mt-1">
                            <a
                              href={`/api/audits/${audit.id}/source?url=${encodeURIComponent(p.url)}&line=1#L1`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-sky-300"
                            >
                              Inspect Backend Source ↗
                            </a>
                          </div>
                          {p.redirectChain?.length > 0 && (
                            <div className="text-[11px] text-amber-400 mt-0.5">
                              Redirects ({p.redirectChain.length} hop): {p.redirectChain.map((c) => c.status).join(' → ')}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono font-bold">
                          <span className={p.http_status >= 500 ? 'text-red-400' : p.http_status >= 400 ? 'text-orange-400' : 'text-emerald-400'}>
                            {p.http_status || p.error_type}
                          </span>
                        </td>
                        <td className="p-3 font-mono">{p.response_time_ms}ms</td>
                        <td className="p-3 max-w-xs">
                          <div className="font-semibold truncate">{p.title || <span className="text-red-400">[Missing Title]</span>}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {p.meta_description ? `Meta: ${p.meta_description_length} chars` : <span className="text-orange-400">Missing meta description</span>}
                          </div>
                        </td>
                        <td className="p-3 font-mono">{p.word_count}w · H1:{p.h1_count}</td>
                        <td className="p-3">{(p.schemaTypes || []).join(', ') || '—'}</td>
                        <td className="p-3 space-x-1">
                          {p.is_orphan === 1 && <span className="rounded bg-orange-500/20 text-orange-300 px-1.5 py-0.5 text-[10px] font-bold">ORPHAN</span>}
                          {p.ai_risk_label !== 'Low originality risk' && (
                            <span className="rounded bg-purple-500/20 text-purple-300 px-1.5 py-0.5 text-[10px] font-bold">{p.ai_risk_label}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className={`rounded-xl border overflow-hidden ${panelClass}`}>
              <div className="p-4 border-b border-slate-800">
                <h2 className="text-base font-bold">Checked Internal, External &amp; Asset Links ({links.length})</h2>
              </div>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left text-xs">
                  <thead className={darkMode ? 'bg-slate-950 text-slate-300' : 'bg-slate-100 text-slate-700'}>
                    <tr>
                      <th className="p-3">Status</th>
                      <th className="p-3">Source Page</th>
                      <th className="p-3">Target Link / Resource</th>
                      <th className="p-3">Anchor / Type</th>
                      <th className="p-3">Line</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {links.map((l) => (
                      <tr key={l.id} className={l.is_broken ? 'bg-red-950/20' : ''}>
                        <td className="p-3 font-mono font-bold">
                          <span className={l.is_broken ? 'text-red-400' : 'text-emerald-400'}>
                            {l.is_broken ? `BROKEN (${l.http_status || l.error_detail})` : `OK (${l.http_status ?? 'Verified'})`}
                          </span>
                        </td>
                        <td className="p-3 font-mono break-all">
                          <a
                            href={`/api/audits/${audit.id}/source?url=${encodeURIComponent(l.source_url)}&line=${l.line_number || 1}#L${l.line_number || 1}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-400 hover:underline inline-flex items-center gap-1"
                            title="Open Source Inspector & jump to line"
                          >
                            {l.source_url} <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </td>
                        <td className="p-3 font-mono break-all">{l.target_url}</td>
                        <td className="p-3">{l.anchor_text || l.resource_type}</td>
                        <td className="p-3 font-mono">
                          <a
                            href={`/api/audits/${audit.id}/source?url=${encodeURIComponent(l.source_url)}&line=${l.line_number || 1}#L${l.line_number || 1}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/30 px-2 py-0.5 text-rose-300 font-bold"
                            title="Jump directly to exact line & highlight"
                          >
                            #L{l.line_number || 1} ↗
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: TREND & PROGRESS DASHBOARD */}
        {audit && activeTab === 'trends' && (
          <TrendChart
            history={bundle.history || []}
            comparison={audit.comparison || {}}
            currentIssues={issues}
            darkMode={darkMode}
          />
        )}

        {/* TAB 5: AI-CONTENT TRUST & OFF-PAGE AUTHORITY REVIEW */}
        {audit && activeTab === 'ai_offpage' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-purple-400" />
                  AI Content &amp; E-E-A-T Trust Review
                </h2>
                <span className={`text-lg font-extrabold ${scoreColorClasses(audit.ai_risk_score).text}`}>
                  {audit.ai_risk_score}/100 Trust
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Google Search policy states automation/AI is not automatically spam, provided content is helpful, people-first, and demonstrates genuine E-E-A-T. Using automation to generate unoriginal filler primarily to manipulate rankings violates spam policies. AI detection is probabilistic — results are labeled transparently for editorial review.
              </p>
              <div className="space-y-2 text-xs">
                {pages.filter((p) => p.http_status === 200).map((p) => (
                  <div key={p.id} className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${darkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                    <span className="font-mono break-all">{p.url}</span>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 font-bold ${
                      p.ai_risk_label === 'Low originality risk'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {p.ai_risk_label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Layers className="h-5 w-5 text-sky-400" />
                  Off-Page Visibility, Entity &amp; Referral Signals
                </h2>
                <span className={`text-lg font-extrabold ${scoreColorClasses(audit.offpage_score).text}`}>
                  {audit.offpage_score}/100
                </span>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <div><strong>Backlinks &amp; Referring Domains:</strong> {audit.offpageSignals?.totalBacklinks}</div>
                  <div className="mt-1"><strong>Spam / Toxic Anchor Graph:</strong> {audit.offpageSignals?.toxicSpamRisk}</div>
                </div>
                <div className={`rounded-lg border p-3 space-y-1.5 ${darkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div><strong>Organization / LocalBusiness Entity Schema:</strong> {audit.offpageSignals?.entitySchemaPresent ? 'Verified in HTML' : 'Missing'}</div>
                  <div><strong>NAP (Name, Address, Phone) Footprint:</strong> {audit.offpageSignals?.napConsistencySignal}</div>
                  <div><strong>Linked Official Social Profiles:</strong> {audit.offpageSignals?.socialProfilesCount}</div>
                  <div><strong>Broken Outbound Citations:</strong> {audit.offpageSignals?.outboundBrokenCitations}</div>
                </div>
                <div className={`rounded-lg border p-3 ${darkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="font-bold text-emerald-400 mb-1">Actionable Digital PR &amp; Authority Opportunities (No Fake Ranking Guarantees)</div>
                  <ul className="list-disc list-inside space-y-1">
                    {(audit.offpageSignals?.digitalPrOpportunities || []).map((op, i) => (
                      <li key={i}>{op}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: EMAIL REPORT DISPATCH & LIVE PREVIEW */}
        {audit && activeTab === 'email' && (
          <div className="space-y-6">
            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">Send Complete Audit Report + PDF Attachment by Email</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Every report is also saved automatically to your workspace folder <code>/home/user/reports/</code> as PDF, Excel (<code>.xlsx</code>), and CSV.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSmtpSetup(!showSmtpSetup)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    smtpConfigured
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {smtpConfigured ? `✓ Live SMTP Connected (${smtpUser})` : '⚙ Configure Gmail / SMTP App Password for Direct Inbox Delivery'}
                </button>
              </div>

              {showSmtpSetup && (
                <form onSubmit={handleSaveSmtpConfig} className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4 text-xs">
                  <div>
                    <label className="font-bold block mb-1">SMTP Host</label>
                    <input type="text" value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inputClass}`} />
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Port (465 SSL / 587 TLS)</label>
                    <input type="number" value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inputClass}`} />
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Sender Email</label>
                    <input type="email" placeholder="you@gmail.com" value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} className={`w-full rounded-lg border px-2.5 py-1.5 ${inputClass}`} />
                  </div>
                  <div>
                    <label className="font-bold block mb-1">SMTP / Gmail App Password</label>
                    <input type="password" placeholder="16-char App Password" value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} className={`w-full rounded-lg border px-2.5 py-1.5 ${inputClass}`} />
                  </div>
                  <div className="sm:col-span-4 flex justify-end">
                    <button type="submit" className="rounded-lg bg-indigo-500 hover:bg-indigo-400 px-4 py-1.5 font-bold text-white cursor-pointer">
                      Save Live SMTP Credentials
                    </button>
                  </div>
                </form>
              )}

              <form onSubmit={handleSendEmail} className="flex flex-wrap gap-3">
                <input
                  type="email"
                  required
                  value={customEmailInput}
                  onChange={(e) => setCustomEmailInput(e.target.value)}
                  placeholder="client@company.com"
                  aria-label="Recipient email address"
                  className={`rounded-xl border px-3.5 py-2 text-sm flex-1 min-w-[240px] ${inputClass}`}
                />
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2 text-xs font-extrabold text-slate-950 cursor-pointer"
                >
                  {sendingEmail ? 'Sending...' : 'Send Detailed Email Report Now'}
                </button>
              </form>
            </div>

            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <h3 className="text-sm font-bold">Sent &amp; Captured Email Reports for Audit #{audit.id}</h3>
              {(bundle.emails || []).map((em) => (
                <div key={em.id} className={`rounded-xl border p-4 space-y-3 ${darkMode ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-emerald-400">To: {em.recipient_email}</span> · <span className="font-semibold">{em.subject}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">{em.delivery_mode} · {em.sent_at} UTC</span>
                      <button
                        type="button"
                        onClick={() => setPreviewEmailHtml(previewEmailHtml === em.html_body ? null : em.html_body)}
                        className="rounded bg-indigo-500/20 px-2.5 py-1 text-xs font-bold text-indigo-300 cursor-pointer"
                      >
                        {previewEmailHtml === em.html_body ? 'Hide HTML Preview' : 'Preview Rich Email'}
                      </button>
                    </div>
                  </div>
                  <pre className="text-xs font-mono whitespace-pre-wrap p-3 rounded-lg bg-slate-900 text-slate-300 max-h-52 overflow-y-auto">
                    {em.text_body}
                  </pre>
                </div>
              ))}

              {previewEmailHtml && (
                <div className="rounded-xl border border-emerald-500/40 overflow-hidden">
                  <div className="bg-emerald-950/60 px-4 py-2 text-xs font-bold text-emerald-200">Rendered HTML Email Preview</div>
                  <iframe
                    title="Rendered Audit Email Report"
                    srcDoc={previewEmailHtml}
                    className="w-full h-[540px] bg-slate-900"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 7: BULK DOMAIN AUDITS, SCHEDULED AUDITS & COMPETITOR GAP */}
        {activeTab === 'bulk_schedule' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Bulk Audit */}
            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <h2 className="text-base font-bold">Bulk Multi-Domain Audit</h2>
              <p className="text-xs text-slate-400">Enter one root domain or URL per line. Generates separate isolated crawl reports per domain.</p>
              <form onSubmit={handleBulkAudit} className="space-y-3">
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  aria-label="Bulk URLs list"
                  className={`w-full rounded-xl border p-3 text-xs font-mono ${inputClass}`}
                />
                <button
                  type="submit"
                  disabled={bulkRunning}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-extrabold text-slate-950 cursor-pointer"
                >
                  {bulkRunning ? 'Auditing Domains...' : 'Run Bulk Domain Audits'}
                </button>
              </form>
              {bulkResults.length > 0 && (
                <div className="space-y-2 pt-2 text-xs">
                  {bulkResults.map((r, i) => (
                    <div key={i} className="rounded-lg border border-slate-800 p-2.5 flex items-center justify-between">
                      {r.ok ? (
                        <>
                          <span><strong>{r.audit.domain}</strong> — Score {r.audit.overall_score}/100 ({r.audit.critical_count} Critical)</span>
                          <button type="button" onClick={() => { setSelectedAuditId(r.audit.id); setActiveTab('overview'); }} className="text-emerald-400 font-bold cursor-pointer">Open Report &rarr;</button>
                        </>
                      ) : (
                        <span className="text-red-400">{r.targetUrl}: {r.error}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Scheduled Audits */}
            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <h2 className="text-base font-bold flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-emerald-400" /> Scheduled Recurring Audits (Daily / Weekly / Monthly)
              </h2>
              <form onSubmit={handleCreateSchedule} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <input
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  aria-label="Schedule target URL"
                  className={`sm:col-span-2 rounded-xl border px-3 py-2 font-mono ${inputClass}`}
                />
                <select
                  aria-label="Schedule frequency"
                  value={schedFreq}
                  onChange={(e) => setSchedFreq(e.target.value)}
                  className={`rounded-xl border px-3 py-2 font-semibold ${inputClass}`}
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
                <button type="submit" className="sm:col-span-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 py-2 font-bold text-white cursor-pointer">
                  Save Recurring Crawl Schedule
                </button>
              </form>

              <div className="space-y-2 text-xs">
                {schedules.map((s) => (
                  <div key={s.id} className="rounded-lg border border-slate-800 p-3 flex items-center justify-between">
                    <div>
                      <div className="font-mono font-semibold">{s.target_url}</div>
                      <div className="text-slate-400 capitalize">{s.frequency} · Next run: {s.next_run_at} UTC</div>
                    </div>
                    <button type="button" onClick={() => handleDeleteSchedule(s.id)} aria-label="Delete schedule" className="text-red-400 hover:text-red-300 cursor-pointer">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Competitor Content & Technical Gap Analysis */}
            <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <h2 className="text-base font-bold flex items-center gap-2">
                <Scale className="h-5 w-5 text-amber-400" /> Evidence-Based Competitor Gap Comparison
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <select value={compPrimaryId} onChange={(e) => setCompPrimaryId(e.target.value)} aria-label="Select your domain audit" className={`rounded-xl border px-3 py-2 ${inputClass}`}>
                  <option value="">Select Primary Audit...</option>
                  {auditsList.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.domain} ({a.overall_score}/100)</option>)}
                </select>
                <span>vs.</span>
                <select value={compSecondaryId} onChange={(e) => setCompSecondaryId(e.target.value)} aria-label="Select competitor audit" className={`rounded-xl border px-3 py-2 ${inputClass}`}>
                  <option value="">Select Competitor Audit...</option>
                  {auditsList.map((a) => <option key={a.id} value={a.id}>#{a.id} {a.domain} ({a.overall_score}/100)</option>)}
                </select>
                <button type="button" onClick={handleCompareDomains} className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 cursor-pointer">
                  Compare Crawl Evidence
                </button>
              </div>

              {compResult && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2">
                  <div className="rounded-xl border border-slate-800 p-4">
                    <div className="font-bold text-emerald-400 mb-1">Primary: {compResult.primary.domain}</div>
                    <div>Truth Score: <strong>{compResult.primary.overall}/100</strong></div>
                    <div>Avg Content Depth: <strong>{compResult.primary.avgWords} words</strong></div>
                    <div>Avg TTFB: <strong>{compResult.primary.speedMs} ms</strong></div>
                    <div>Schemas: {compResult.primary.schemas.join(', ') || 'None'}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 p-4">
                    <div className="font-bold text-indigo-400 mb-1">Competitor: {compResult.competitor.domain}</div>
                    <div>Truth Score: <strong>{compResult.competitor.overall}/100</strong></div>
                    <div>Avg Content Depth: <strong>{compResult.competitor.avgWords} words</strong></div>
                    <div>Avg TTFB: <strong>{compResult.competitor.speedMs} ms</strong></div>
                    <div>Schemas: {compResult.competitor.schemas.join(', ') || 'None'}</div>
                  </div>
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                    <div className="font-bold text-amber-300 mb-1">Detected Competitive Gaps</div>
                    <div>Score Gap: <strong>{compResult.gaps.scoreDiff >= 0 ? `+${compResult.gaps.scoreDiff}` : compResult.gaps.scoreDiff} pts</strong></div>
                    <div>Word Depth Delta: <strong>{compResult.gaps.wordDepthDiff} words/page</strong></div>
                    <div>Missing Schemas vs Competitor: <strong>{compResult.gaps.missingSchemasVsCompetitor.join(', ') || 'None'}</strong></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 8: RBAC ROLES, AGENCY WHITE-LABEL, PRIVACY & SECURITY AUDIT LOG */}
        {activeTab === 'enterprise' && <EnterpriseSeoSuite darkMode={darkMode} />}
        {activeTab === 'omni' && <OmniSeoOps darkMode={darkMode} />}
        {activeTab === 'ai_content' && <AiContentGenerator darkMode={darkMode} />}
        {activeTab === 'api_keys' && <ApiKeysPanel darkMode={darkMode} />}

        {activeTab === 'admin' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className={`rounded-2xl border p-5 space-y-4 ${panelClass}`}>
              <h2 className="text-base font-bold flex items-center gap-2">
                <Users className="h-5 w-5 text-emerald-400" /> Multi-User RBAC &amp; Agency White-Label Branding
              </h2>
              <p className="text-xs text-slate-400">
                Active User: <strong>{user?.name}</strong> ({user?.email}) — Role: <strong className="uppercase text-emerald-400">{user?.role}</strong>
              </p>

              {user?.role === 'agency' ? (
                <form onSubmit={handleSaveWhiteLabel} className="space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4 text-xs">
                  <div className="font-bold text-indigo-300">SEO Agency White-Label Configuration</div>
                  <label htmlFor="wl-brand" className="block">Custom Agency Name on Dashboard, PDF &amp; Email Reports:</label>
                  <input
                    id="wl-brand"
                    type="text"
                    value={wlName}
                    onChange={(e) => setWlName(e.target.value)}
                    className={`w-full rounded-lg border px-3 py-2 ${inputClass}`}
                  />
                  <button type="submit" className="rounded-lg bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
                    Save White-Label Brand
                  </button>
                </form>
              ) : (
                <div className="rounded-xl border border-slate-800 p-3 text-xs text-slate-400">
                  Switch Role in the top header to <strong>SEO Agency / Consultant</strong> to customize White-Label report branding, or <strong>Developer</strong> to trigger direct code-card re-audits.
                </div>
              )}

              <div className="rounded-xl border border-slate-800 p-4 space-y-2 text-xs">
                <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <Lock className="h-4 w-4" /> Security, SSRF &amp; Data Privacy Controls
                </div>
                <ul className="list-disc list-inside space-y-1 text-slate-400">
                  <li>Passwords hashed with <code>bcryptjs</code> (cost factor 10); sessions use HttpOnly cookies.</li>
                  <li>SSRF protection blocks scanning loopback, RFC1918 private networks, and cloud metadata IPs (169.254.169.254).</li>
                  <li>Respects <code>robots.txt</code> Disallow &amp; Crawl-delay directives automatically.</li>
                  <li>Full GDPR/DPDP data deletion API (<code>DELETE /api/privacy/delete-data</code>) available.</li>
                </ul>
                <button
                  type="button"
                  onClick={() => setCookieBannerDismissed(false)}
                  className="mt-2 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Open Cookie &amp; Privacy Preference Center
                </button>
              </div>
            </div>

            <div className={`rounded-2xl border p-5 space-y-3 ${panelClass}`}>
              <h2 className="text-base font-bold">Immutable Security &amp; Audit Action Log</h2>
              <div className="max-h-80 overflow-y-auto space-y-1.5 text-xs font-mono">
                {(adminData?.logs || []).map((lg) => (
                  <div key={lg.id} className="rounded border border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2">
                    <span><strong className="text-emerald-400">{lg.action}</strong> · {lg.detail}</span>
                    <span className="text-slate-500 shrink-0">{lg.created_at}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Privacy & Cookie Consent Modal when opened */}
      {!cookieBannerDismissed && (
        <div role="dialog" aria-modal="true" aria-label="Cookie and Privacy Preferences" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-5 text-xs text-slate-200 shadow-2xl">
          <div className="font-bold text-sm text-emerald-400 mb-1">Privacy-First &amp; Cookie Consent Controls</div>
          <p className="text-slate-300 leading-relaxed mb-3">
            TruthSEO uses strictly essential session cookies for authentication and stores only crawled public webpage metadata you explicitly request. No third-party ad trackers or raw credentials are ever stored.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await fetch('/api/privacy/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 'essential_only' }) });
                setCookieBannerDismissed(true);
                showToast('Saved Essential-Only cookie preference.');
              }}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 cursor-pointer"
            >
              Essential Cookies Only
            </button>
            <button
              type="button"
              onClick={() => setCookieBannerDismissed(true)}
              className="rounded-lg border border-slate-700 px-3.5 py-1.5 font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
