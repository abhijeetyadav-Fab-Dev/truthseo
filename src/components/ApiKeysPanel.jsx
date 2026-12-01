import React, { useEffect, useState } from 'react';
import { KeyRound, CheckCircle2, AlertCircle, Eye, EyeOff, Trash2, Mail, Shield } from 'lucide-react';

const KEY_GROUPS = [
  {
    title: 'Google Core Web Vitals & Field Telemetry',
    description: 'Enables live PageSpeed Insights lab audits and 40-week Chrome UX Report (CrUX) field histories in OmniSEO Command Deck.',
    fields: [
      { key: 'psiKey', envKey: 'psi', label: 'Google PageSpeed Insights API Key', envVar: 'PAGESPEED_API_KEY', placeholder: 'AIza...' },
      { key: 'cruxKey', envKey: 'crux', label: 'Chrome UX Report (CrUX) API Key', envVar: 'CRUX_API_KEY', placeholder: 'AIza... (or uses PSI key)' }
    ]
  },
  {
    title: 'AI & Content Generation LLMs',
    description: 'Powers OmniSEO AI Copilot and the v5.0 AI Content Generator. Without a key, TruthSEO uses its deterministic rule-based engine.',
    fields: [
      { key: 'geminiKey', envKey: 'gemini', label: 'Google Gemini API Key', envVar: 'GEMINI_API_KEY', placeholder: 'AIza...' },
      { key: 'openaiKey', envKey: 'openai', label: 'OpenAI API Key', envVar: 'OPENAI_API_KEY', placeholder: 'sk-...' },
      { key: 'openrouterKey', envKey: 'openrouter', label: 'OpenRouter API Key', envVar: 'OPENROUTER_API_KEY', placeholder: 'sk-or-...' },
      { key: 'nvidiaKey', envKey: 'nvidia', label: 'NVIDIA NIM API Key', envVar: 'NVIDIA_NIM_API_KEY', placeholder: 'nvapi-...' }
    ]
  },
  {
    title: 'Keyword Search Volume & Backlink Intelligence',
    description: 'Replaces heuristic keyword tiers with live search volumes & CPC from DataForSEO, and enables backlink API integration.',
    fields: [
      { key: 'dataForSeoLogin', envKey: 'dataForSeo', label: 'DataForSEO API Login', envVar: 'DATAFORSEO_LOGIN', placeholder: 'login@domain.com', isText: true },
      { key: 'dataForSeoPassword', envKey: 'dataForSeo', label: 'DataForSEO API Password', envVar: 'DATAFORSEO_PASSWORD', placeholder: 'API password' },
      { key: 'backlinkApiKey', envKey: 'backlink', label: 'Ahrefs / Backlink API Key', envVar: 'AHREFS_API_KEY', placeholder: 'Bearer token / API key' }
    ]
  }
];

export default function ApiKeysPanel({ darkMode }) {
  const [status, setStatus] = useState({ providers: {}, envDetected: {} });
  const [values, setValues] = useState({});
  const [revealed, setRevealed] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // SMTP state
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [savingSmtp, setSavingSmtp] = useState(false);

  const panelClass = darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm';
  const subCardClass = darkMode ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50 border-slate-200';
  const inputClass = darkMode
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';

  const loadSettings = async () => {
    setLoading(true);
    setErr('');
    try {
      const [omniRes, smtpRes] = await Promise.all([
        fetch('/api/omni/settings'),
        fetch('/api/smtp/status')
      ]);
      const omniData = await omniRes.json();
      const smtpData = await smtpRes.json();
      if (!omniRes.ok) throw new Error(omniData.error || 'Failed to load API key settings');
      setStatus({ providers: omniData.providers || {}, envDetected: omniData.envDetected || {} });
      setSmtpConfigured(Boolean(smtpData.configured));
      if (smtpData.host) setSmtpHost(smtpData.host);
      if (smtpData.port) setSmtpPort(smtpData.port);
      if (smtpData.user) setSmtpUser(smtpData.user);
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveAllKeys = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const payload = {};
      for (const [k, v] of Object.entries(values)) {
        if (typeof v === 'string' && v.trim()) payload[k] = v.trim();
      }
      if (Object.keys(payload).length === 0) {
        setErr('Enter at least one API key before saving.');
        setSaving(false);
        return;
      }
      const res = await fetch('/api/omni/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save API keys');
      setValues({});
      setMsg(`Saved ${data.applied} API key(s) into server memory (never written to disk).`);
      await loadSettings();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleClearSingleKey = async (keyName) => {
    setErr('');
    setMsg('');
    try {
      const res = await fetch(`/api/omni/settings/${encodeURIComponent(keyName)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clear key');
      setMsg(`Cleared runtime key: ${keyName}`);
      await loadSettings();
    } catch (e) {
      setErr(e.message);
    }
  };

  const handleClearAll = async () => {
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/omni/settings', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clear keys');
      setValues({});
      setMsg('All runtime API keys cleared from server memory.');
      await loadSettings();
    } catch (e) {
      setErr(e.message);
    }
  };

  const handleSaveSmtp = async (e) => {
    e.preventDefault();
    setSavingSmtp(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/smtp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: smtpHost, port: Number(smtpPort), user: smtpUser, pass: smtpPass })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save SMTP config');
      setSmtpPass('');
      setSmtpConfigured(true);
      setMsg('SMTP email delivery configured in server memory.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSavingSmtp(false);
    }
  };

  const connectedCount = Object.values(status.providers || {}).filter(Boolean).length +
    Object.entries(status.envDetected || {}).filter(([k, v]) => v && !status.providers?.[k]).length;

  return (
    <div className="space-y-6">
      <section className={`rounded-2xl border p-6 ${panelClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-400" />
              API Keys &amp; External Integrations
            </h2>
            <p className={`text-xs mt-1 max-w-2xl ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              Enter your API keys once here to unlock live PageSpeed Insights, CrUX field history, DataForSEO keyword volumes,
              LLM-powered AI Content Generation, and SMTP email delivery across all TruthSEO tabs.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-semibold text-emerald-300">
              <Shield className="h-3.5 w-3.5" /> Memory-Only (RAM) · Never Written to Disk
            </span>
          </div>
        </div>

        {msg && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
          </div>
        )}
        {err && (
          <div role="alert" className="mt-4 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" /> {err}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">Checking configured providers...</div>
        ) : (
          <form onSubmit={handleSaveAllKeys} className="mt-5 space-y-5">
            {KEY_GROUPS.map((group) => (
              <div key={group.title} className={`rounded-xl border p-4 space-y-3 ${subCardClass}`}>
                <div>
                  <h3 className="text-sm font-bold">{group.title}</h3>
                  <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>{group.description}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {group.fields.map((f) => {
                    const hasRuntime = Boolean(status.providers?.[f.key]);
                    const hasEnv = Boolean(status.envDetected?.[f.envKey]);
                    const isRevealed = Boolean(revealed[f.key]);
                    return (
                      <div key={f.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`apikey-${f.key}`} className="text-xs font-semibold">
                            {f.label}
                          </label>
                          {hasRuntime ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              ✓ Connected (Runtime)
                            </span>
                          ) : hasEnv ? (
                            <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-300">
                              ✓ Connected ({f.envVar})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                              Not Connected
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`apikey-${f.key}`}
                            type={f.isText || isRevealed ? 'text' : 'password'}
                            autoComplete="off"
                            value={values[f.key] || ''}
                            onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                            placeholder={hasRuntime ? '•••••••• (saved in RAM — enter new value to replace)' : f.placeholder}
                            className={`flex-1 rounded-lg border px-3 py-1.5 text-xs font-mono ${inputClass}`}
                          />
                          {!f.isText && (
                            <button
                              type="button"
                              aria-label={isRevealed ? `Hide ${f.label}` : `Show ${f.label}`}
                              onClick={() => setRevealed((prev) => ({ ...prev, [f.key]: !prev[f.key] }))}
                              className="rounded-lg border border-slate-700 px-2 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                            >
                              {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          )}
                          {hasRuntime && (
                            <button
                              type="button"
                              title={`Clear ${f.label}`}
                              onClick={() => handleClearSingleKey(f.key)}
                              className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-400 hover:bg-red-500/20 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-400">
                Active providers detected: <strong>{connectedCount}</strong> · Leave a field blank to keep its existing value.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  Clear All Runtime Keys
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-5 py-2 text-xs font-extrabold text-slate-950 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save API Keys to Server Memory'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* SMTP Configuration Card */}
      <section className={`rounded-2xl border p-6 ${panelClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Mail className="h-4 w-4 text-indigo-400" />
              SMTP Email Report Delivery
            </h3>
            <p className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              Optional: send PDF + HTML audit reports directly to stakeholders. When unconfigured, reports are saved in the Email Reports Outbox.
            </p>
          </div>
          <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${smtpConfigured ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
            {smtpConfigured ? '✓ SMTP Configured' : 'Outbox Mode (No SMTP)'}
          </span>
        </div>

        <form onSubmit={handleSaveSmtp} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="api-smtp-host" className="block font-semibold mb-1">SMTP Host</label>
            <input id="api-smtp-host" type="text" required value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
          </div>
          <div>
            <label htmlFor="api-smtp-port" className="block font-semibold mb-1">SMTP Port</label>
            <input id="api-smtp-port" type="number" required value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
          </div>
          <div>
            <label htmlFor="api-smtp-user" className="block font-semibold mb-1">SMTP User / Email</label>
            <input id="api-smtp-user" type="text" required value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="alerts@yourdomain.com" className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
          </div>
          <div>
            <label htmlFor="api-smtp-pass" className="block font-semibold mb-1">SMTP App Password</label>
            <input id="api-smtp-pass" type="password" required value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} placeholder="App password" className={`w-full rounded-lg border px-3 py-1.5 ${inputClass}`} />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
            <button type="submit" disabled={savingSmtp} className="rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 px-5 py-2 font-bold text-white cursor-pointer">
              {savingSmtp ? 'Saving SMTP...' : 'Save SMTP Credentials'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
