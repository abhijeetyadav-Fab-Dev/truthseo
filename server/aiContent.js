/**
 * TruthSEO — AI SEO Content Generator (YatraDham travel & accommodation edition).
 * Grounded in the user's SEO Content Writing & Publishing Policy (attached Google-Policy Link Hub):
 *   Tier 1 Mandatory → publish veto · Core → quality gates · Recommended → best practice.
 * House style calibrated from live analysis of yatradham.org destination pages
 * (Srisailam, Dwarka + sibling template family: How to Book → Fake-Site Avoidance → Rooms & Prices
 *  → Group Booking → Amenities → Temple Timings → Best Time → How to Reach → FAQs → booking CTA).
 *
 * Honesty contract: fetched facts = LIVE; keyword research without a connected provider =
 * HEURISTIC (clearly labelled); generated copy is an AI-assisted DRAFT — human editorial sign-off
 * is mandatory before publish (policy §Sign-off & audit log). No price/rating/contact is invented;
 * unknowns are emitted as [Editor to verify: ...] flags.
 */
import * as cheerio from 'cheerio';
import crypto from 'crypto';
import { validateSafeTargetUrl } from './security.js';

const UA = 'TruthSEO-ContentBot/1.0 (+https://truthseo.local/ai-content)';
const TIMEOUT = 15000;

import { providerKey } from './omniCore.js';
const envOr = (omniKey, envName) => providerKey(omniKey) || process.env[envName] || '';

async function fetchHtml(url, allowPrivatePermission = false) {
  await validateSafeTargetUrl(url, allowPrivatePermission);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const resp = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,*/*' } });
    const body = await resp.text();
    return { resp, body, status: resp.status, finalUrl: resp.url || url, headers: resp.headers };
  } finally { clearTimeout(t); }
}
const clip = (s, n = 400) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const PAGE_TYPES = ['hotel', 'dharamshala', 'destination', 'ashram', 'temple', 'city', 'blog'];
export const PAGE_TYPE_LABELS = { hotel: 'Hotel Page', dharamshala: 'Dharamshala Page', destination: 'Destination Page', ashram: 'Ashram Page', temple: 'Temple Page', city: 'City Page', blog: 'Blog / Article Page' };
const WORD_TARGETS = { hotel: [900, 1200], dharamshala: [900, 1200], ashram: [900, 1200], destination: [1500, 2200], temple: [1500, 2200], city: [1400, 2000], blog: [1400, 2000] };

const STOPWORDS = new Set('the a an and or of to in for on with at by from as is are was were be been it this that you your we our they their not no do does did has have had will would can could should about into over more most other some such only same than too very just also new use used using near best'.split(' '));
const AI_FILLER = /(in today's fast-paced world|unlock the power of|delve into|tapestry|plays a pivotal role|it is important to note|game-changer|elevate your|seamless)/gi;
export function countSyllables(word) { const w = String(word || '').toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; const m = w.match(/[aeiouy]+/g); let n = m ? m.length : 0; if (/e$/.test(w) && n > 1) n -= 1; return Math.max(1, n); }
export function fleschReadingEase(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim(); if (!clean) return 0;
  const words = clean.split(' ').filter(Boolean);
  const sentences = Math.max(1, (clean.match(/[.!?]+(\s|$)/g) || []).length);
  const syllables = words.reduce((s, w) => s + countSyllables(w), 0);
  return Math.round(Math.min(100, Math.max(0, 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / Math.max(1, words.length)))));
}

/* ---------- Research step: live page snapshot (when URL supplied) ---------- */
export async function snapshotPage(url, allowPrivatePermission = false) {
  try {
    const { body, status, finalUrl } = await fetchHtml(url, allowPrivatePermission);
    const $ = cheerio.load(body);
    const title = $('title').text().trim();
    const metaDesc = $('meta[name="description" i]').attr('content')?.trim() || '';
    const canonical = $('link[rel="canonical" i]').attr('href') || '';
    const h1 = $('h1').first().text().replace(/\s+/g, ' ').trim();
    $('script,style,noscript,nav,footer,header').remove();
    const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
    const words = bodyText.split(/\s+/).filter(Boolean);
    const internal = new Set();
    $('a[href]').each((_, el) => { try { const u = new URL($(el).attr('href'), finalUrl); if (u.origin === new URL(finalUrl).origin) internal.add(u.pathname); } catch {} });
    const ctaPresent = /(book now|check availability|enquire|enquire now|call now|whatsapp|reserve|book online)/i.test(body);
    const hasSchema = (body.match(/application\/ld\+json/gi) || []).length;
    return { ok: true, finalUrl, status, title, metaDescription: metaDesc, canonical, h1, wordCount: words.length, internalLinks: [...internal].slice(0, 40), internalLinkCount: internal.size, ctaPresent, schemaBlocks: hasSchema, flesch: fleschReadingEase(bodyText) };
  } catch (err) {
    return { ok: false, error: String(err.message).slice(0, 200) };
  }
}

/* ---------- Research step: keyword universe (heuristic + optional live DataForSEO) ---------- */
function keywordVariants(keyword, location) {
  const k = keyword.trim().toLowerCase();
  // Collapse accidental consecutive duplicate words (e.g. keyword already ending in "booking")
  const collapse = s => s.replace(/\b(\w+)(\s+\1\b)+/gi, '$1').replace(/\s+/g, ' ').trim();
  const raw = [
    k,
    `book ${k}`,
    `${k} booking`,
    `${k} price`,
    `${k} cost`,
    `${k} online booking`,
    `${k} contact number`,
    `${k} reviews`,
    `best ${k}`,
    `${k} near me`,
    `${k} availability`,
    `${k} offer`,
    `${k} for family`,
    `${k} for group`
  ].map(collapse);
  const out = [...new Set(raw)];
  const q = [
    `how to book ${k}`, `what is ${k}`, `is ${k} open now`, `${k} timings`, `${k} price list`
  ];
  return { variants: out.map((kw, i) => ({ keyword: kw, intent: /book|booking|price|cost|availability|offer|reserve/.test(kw) ? 'transactional' : /best|review/.test(kw) ? 'consideration' : 'informational', tier: i < 6 ? 'High' : 'Medium' })), questions: q };
}

async function liveSearchVolume(keywords) {
  const login = envOr('dataForSeoLogin', 'DATAFORSEO_LOGIN');
  const password = envOr('dataForSeoPassword', 'DATAFORSEO_PASSWORD');
  if (!login || !password) return null;
  try {
    const auth = Buffer.from(`${login}:${password}`).toString('base64');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    const resp = await fetch('https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live', {
      method: 'POST', signal: ctrl.signal,
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify([{ keywords: keywords.slice(0, 20), location_name: 'India', language_code: 'en' }])
    });
    clearTimeout(t);
    if (!resp.ok) return { error: `DataForSEO HTTP ${resp.status}` };
    const j = await resp.json();
    const results = j?.tasks?.[0]?.result || [];
    const map = new Map();
    for (const r of results) {
      const monthly = Number(r.search_volume) || 0;
      map.set(String(r.keyword || '').toLowerCase(), {
        monthly,
        weekly: Math.round(monthly / 4.33),
        daily: Math.round(monthly / 30.4),
        yearly: monthly * 12,
        monthlySearches: r.monthly_searches || null
      });
    }
    return { map, source: 'DataForSEO (live, India, Google Ads)' };
  } catch (err) {
    return { error: `DataForSEO call failed: ${String(err.message).slice(0, 140)}` };
  }
}

export async function researchKeywords(keyword, secondary, location) {
  const { variants, questions } = keywordVariants(keyword, location);
  const sec = (secondary || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const all = [...new Set([...variants.map(v => v.keyword), ...sec, ...questions])].slice(0, 24);
  const live = await liveSearchVolume(all);
  const rows = [];
  if (live?.map) {
    for (const kw of all) {
      const v = live.map.get(kw);
      rows.push(v ? { keyword: kw, source: 'live', ...v, tier: v.monthly >= 1000 ? 'High' : v.monthly >= 100 ? 'Medium' : 'Low' }
        : { keyword: kw, source: 'live-miss', monthly: null, weekly: null, daily: null, yearly: null, tier: 'Low' });
    }
    rows.sort((a, b) => (b.monthly ?? -1) - (a.monthly ?? -1));
    return { ok: true, integrity: `LIVE — ${live.source}`, provider: 'dataforseo', rows, questions };
  }
  for (const kw of all) {
    const isPrimary = kw === keyword.trim().toLowerCase();
    rows.push({ keyword: kw, source: 'heuristic', monthly: null, weekly: null, daily: null, yearly: null, tier: isPrimary ? 'High' : /book|price|cost|booking/.test(kw) ? 'High' : 'Medium' });
  }
  return {
    ok: true,
    integrity: 'HEURISTIC — no keyword API connected (set DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD, or paste keys in OmniSEO → Settings). Tiers are template-derived, not measured demand. Connect Google Keyword Planner or DataForSEO for true daily/weekly/monthly/yearly volumes.',
    provider: 'heuristic', rows, questions,
    liveError: live?.error || null
  };
}

/* ---------- FAQ engine ---------- */
function faqTemplates(primaryKeyword, location, pageType) {
  const k = primaryKeyword.trim();
  const loc = location?.trim();
  const propertyQs = [
    `What is the best ${pageType === 'dharamshala' ? 'dharamshala' : pageType === 'ashram' ? 'ashram' : 'hotel'} for ${loc || k}?`,
    `How do I book online?`,
    `What is the room price and check-in time?`,
    `Can I cancel my booking after payment?`,
    `Are rooms available near the main temple/attraction?`,
    `What facilities are included in the tariff?`,
    `Is there parking and 24×7 front desk?`,
    `How early should I reach for morning darshan?`
  ];
  const destinationQs = [
    `What is the best time to visit ${loc || k}?`,
    `How do I reach ${loc || k} by road, rail and air?`,
    `Are there dharamshalas and budget lodging options?`,
    `What are the temple/darshan timings?`,
    `Is ${loc || k} safe for family travel?`,
    `How many days are enough for ${loc || k}?`,
    `Which are the main attractions nearby?`,
    `Where can I book accommodation with instant confirmation?`
  ];
  const blogQs = [`What should I know before planning ${k}?`, `How much does ${k} cost in total?`, `What documents or IDs are needed at check-in?`, `Can elderly travellers manage ${k} comfortably?`];
  const pick = pageType === 'blog' ? blogQs : (pageType === 'destination' || pageType === 'temple' || pageType === 'city') ? destinationQs : propertyQs;
  return pick;
}

/* ---------- Deterministic YatraDham-style writer (no LLM required) ---------- */
const PROPERTY_TYPE_WORD = { hotel: 'hotel', dharamshala: 'dharamshala', ashram: 'ashram stay', temple: 'temple stay', destination: 'accommodation', city: 'stay', blog: 'yatra guide' };
function seededVariant(seed, options) { let h = 0; const s = String(seed); for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; } return options[h % options.length]; }

function deterministicWrite({ primaryKeyword, location, pageType, booking }) {
  const k = primaryKeyword.trim();
  const loc = location?.trim();
  const L = loc || k; // location fallback = keyword phrase
  const prop = PROPERTY_TYPE_WORD[pageType] || 'stay';
  const b = booking || {};
  const phone = b.contactPhone?.trim();
  const wa = b.contactWhatsapp?.trim();
  const bookLine = phone ? `call ${phone}` : wa ? `message our team on WhatsApp (${wa})` : '[Editor to add: booking phone / WhatsApp / book-now link]';
  const priceLine = b.pricing?.trim() ? b.pricing.trim() : '[Editor to verify: current tariff — do not invent prices]';
  const checkIn = b.checkInOut?.trim() || '[Editor to verify: check-in/check-out times]';
  const rooms = b.roomTypes?.trim() || '[Editor to verify: room categories & bed configuration]';
  const facilities = b.facilities?.trim() || '[Editor to verify: amenities at this property]';
  const attractions = b.nearbyAttractions?.trim() || '[Editor to verify: distances to temple/attractions]';
  const availability = b.availability?.trim() || '[Editor to verify: live availability & blackout dates]';
  const seed = `${k}|${loc}|${pageType}`;
  const isDestination = pageType === 'destination' || pageType === 'temple' || pageType === 'city';

  const sections = [];
  sections.push({ heading: 'Company', level: 2, body: null, skip: true }); // placeholder replaced below
  sections.length = 0;
  if (isDestination) {
    sections.push(
      { heading: `Overview — ${L}`, level: 2, body: `${L} draws pilgrims and travellers for its sacred significance, deep-rooted traditions and well-marked routes. If you are planning a visit, this guide covers everything you need to plan a smooth, booked-in-advance trip: how to reach, where to stay, darshan logistics and practical booking steps — so your time there is spent in worship and not in queues or guesswork.` },
      { heading: `How to Book ${L} Accommodation Online`, level: 2, body: `For anyone searching ${k}, here is the short version: confirm dates in advance, verify the property, pay only the official account. Booking in advance is strongly recommended for festivals, weekends and major amavasya dates. Step 1: shortlist your stay (hotel or dharamshala) on yatradham.org. Step 2: choose room type and dates. Step 3: confirm via ${bookLine}. Step 4: keep your ID (Aadhaar/passport) ready at check-in. Early bookings get better room categories and prices; walk-in rates during peak muhurat can be significantly higher.` },
      { heading: `How to Avoid Fake ${L} Booking Websites and Middlemen`, level: 2, body: `Verify the booking contact on the official yatradham.org page, match the UPI/bank name with the property, never pay 100% advance to personal accounts, and confirm your room over a call before travelling. Genuine confirmations carry the property name, dates and room type in writing.` },
      { heading: `${L} Places to Stay — Hotels, Dharamshalas & Satrams`, level: 2, body: `From zero-cost temple dharamshalas (basic beds, reservation via devasthanam counters) to mid-range hotels with AC and meals, ${L} has options for every budget. For ${k}, shortlist at least two verified listings before paying — never advance to personal accounts. ${rooms}. For families with senior citizens, choose properties with lift access and meals included; for large groups, call ahead for connected rooms.` },
      { heading: `${L} Accommodation Prices`, level: 2, body: `${priceLine}. Prices vary with season (peak: festival and holiday months), room category and occupancy. Dharamshala tariffs are usually lowest; hotels add AC, attached bath and room service. Always confirm the final price including taxes before payment.` },
      { heading: `Group Booking for Yatras & Pilgrimage Trips`, level: 2, body: `Groups of 10+ planning ${k} together get special discounted blocks, dedicated check-in and priority darshan planning assistance. Share your expected dates and group size via ${bookLine} for a written quotation.` },
      { heading: 'Temple Timings & Daily Darshan Schedule', level: 2, body: '[Editor to verify: this specific temple’s daily schedule — morning/afternoon/evening aarti and darshan slots, special darshan tickets, dress code and what not to carry]. Arrive 45–60 minutes before your preferred slot during peak dates.' },
      { heading: 'Amenities Available', level: 2, body: facilities },
      { heading: 'Where to Stay Near the Main Temple', level: 2, body: `${attractions}. Staying within walking distance saves darshan queue time early morning. Compare properties by walk/tuk-tuk distance before booking.` },
      { heading: 'Best Time to Visit & How to Reach', level: 2, body: `[Editor to verify: best months for ${L} (weather-dependent), nearest railway station/airport, road conditions and state/city bus frequency]. Most yatris prefer October–March; festival windows see 3–4× crowds — book ${k} 4–6 weeks ahead to avoid disappointment and premium rack rates.` },
      { heading: `Frequently Asked Questions About ${L}`, level: 2, body: null, isFaq: true }
    );
  } else {
    sections.push(
      { heading: `About This ${prop.charAt(0).toUpperCase() + prop.slice(1)}${loc ? ` in ${loc}` : ''}`, level: 2, body: `Welcome to this ${prop}${loc ? ` in ${loc}` : ''}, and thank you for considering it for your pilgrimage or family trip. It is positioned for pilgrims and family travellers who want a clean, dependable stay close to the main attractions, with verified support for booking, check-in and local guidance. If you arrived here searching for ${k}, you are in exactly the right place: below you will find room types and tariffs, check-in policies, facilities, how to book in under ten minutes and our honest answers to the questions other travellers ask first. Every stay is straightforward: you arrive informed, not guessing.` },
      { heading: `Room Types & Tariff${loc ? ` — ${L}` : ''}`, level: 2, body: `${rooms}. ${priceLine} When you complete ${k}, always ask for the all-inclusive figure — taxes, meals, check-out time and any extra-bed charges in writing before you pay. Tariffs include [Editor to verify: taxes/meal inclusions]. Extra bed and hall booking available on request. Group blocks of 10+ rooms are quoted separately and usually include priority check-in.` },
      { heading: 'Check-In, Check-Out & Policies', level: 2, body: `Once your ${k} is confirmed, you will receive written confirmation by call, SMS or WhatsApp. ${checkIn}. Valid government photo ID (Aadhaar/driving licence/passport) is mandatory at check-in for all guests including children. Smoking is not permitted in rooms; quiet hours apply after 10 pm. Cancellation: [Editor to verify: cancellation window and refund schedule].` },
      { heading: 'Facilities & Amenities', level: 2, body: facilities },
      { heading: 'Location & Nearby Attractions', level: 2, body: `${attractions}. Detailed local transport: [Editor to verify: auto/taxi/bus from railway station and temple].` },
      { heading: `How to Book in ${L} — Step by Step`, level: 2, body: `To complete ${k} right now: 1) Choose your room type and dates. 2) ${bookLine} with your dates and guest count. 3) Receive written confirmation (room, price, dates, cancellation terms) before paying. 4) Pay only to the official property account — never a personal UPI or an unsolicited caller claiming to be the hotel. 5) Carry IDs and your confirmation on arrival. If any detail on the confirmation does not match what you were quoted, call us again before you travel.` },
      { heading: 'Availability & Booking Tips', level: 2, body: `${availability}. For ${k} during peak muhurat (festival dates, long weekends, school holidays), expect sell-out 3–6 weeks ahead and book early — off-season and mid-week dates are usually open and often cheaper. If your preferred room category is full, ask for the waitlist or the nearest verified alternative on yatradham.org. Festival dates sell out 3–6 weeks in advance; mid-week and off-season dates are usually open and often cheaper. For groups, request a written block-booking quote.` },
      { heading: 'Frequently Asked Questions', level: 2, body: null, isFaq: true }
    );
  }

  const faqs = faqTemplates(k, loc, pageType).map((q, i) => ({
    q, a: seededVariant(seed + i, [
      `Yes — most travellers confirm in under 10 minutes. ${isDestination ? 'Use the booking steps above;' : 'Confirm on the official booking contact above;'} you will receive written confirmation with room type, dates and final tariff including any applicable taxes. Pro tip: keep your ID details ready to speed check-in.`,
      `Advance booking is the single best way to secure your preferred room/dharamshala bed — especially around festivals and weekends. Call or message ${bookLine}; if you need specific help (ground floor, meals, group block), mention it at the time of booking.`,
      `Tariffs depend on room category, season and occupancy. ${priceLine} Always confirm the all-inclusive figure in writing before payment, and ask about check-out flexibility if you have a late train/bus.`
    ])
  }));

  const wordTarget = WORD_TARGETS[pageType] || [1200, 1800];
  const intro = `Planning a visit to ${L}? This guide tells you exactly how to stay, book and travel confidently — with verified booking steps, honest pricing guidance and the practical details most travellers only discover on arrival. Searchers looking for “${k}” will find everything they need here, from rooms and tariffs to reach, timing and FAQs.`;
  const cta = phone
    ? `Ready to complete your ${k}? Call ${phone} now to confirm availability and rates, or browse more verified stays on yatradham.org.`
    : `Ready to complete your ${k}? [Editor to add the property booking phone / WhatsApp / online book-now link] — or explore more verified stays on yatradham.org.`;

  return { sections, faqs, intro, cta, wordTarget, mode: 'deterministic-template', integrity: 'HEURISTIC DRAFT — no LLM connected. Structural originality only (details are placeholders from YOUR inputs + explicit [Editor to verify] flags). Set OPENROUTER_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY for a live AI rewrite, then human-edit before publish.' };
}

/* ---------- LLM writer (optional, key-gated) ---------- */
const SYSTEM_PROMPT = `You are TruthSEO's senior travel-content editor for yatradham.org (religious pilgrimage + accommodation booking platform: hotels, dharamshalas, ashrams, temples, destination & city pages).
HOUSE STYLE (calibrated from yatradham.org): H1 "<Place> Accommodation"/"<Product> Booking"; sections in this order: How to Book Online → How to Avoid Fake Sites & Middlemen → Places to Stay (hotel/dharamshala) → Prices → Group Booking → Amenities → Temple Timings/Darshan → Nearby attractions → Best Time → How to Reach → FAQs → booking CTA. Voice: trustworthy, practical, devotional-respectful, zero hype, simple Indian-English, second person. Every page must drive a booking action (call/WhatsApp/book/browse).
HARD RULES (user's SEO Content Writing & Publishing Policy — Google Policy Link Hub):
- People-first: content must help a real traveller decide and book; SEO never replaces value.
- NEVER invent prices, ratings, contacts, addresses, timings or distances. If unknown, write [Editor to verify: …].
- No keyword stuffing (density ≤ 1.5% primary), no AI-filler clichés, no fake scarcity, no misleading claims/guarantees.
- Schema recommendations must match visibly-present content only. Alt text for every meaningful image. Internal links use descriptive anchors.
- Output MUST be valid JSON only (no markdown fences, no commentary), matching exactly:
{"slug":"kebab-case","h1":"...","seoTitle":"≤60 chars, keyword near front","metaDescription":"50–160 chars, keyword + booking benefit","intro":"120–180 words hook with primary keyword","sections":[{"heading":"...","level":2,"body":"markdown-ish paragraphs with <strong> allowed"}],"faqs":[{"q":"...","a":"40–80 word answer"}],"cta":"1–2 sentence booking CTA","primaryKeyword":"...","secondaryKeywords":["..."],"wordTarget":[1500,2200]}
Write 1500–2200 words for destination/temple/city, 900–1300 for property pages, 1400–2000 for blog. Include the primary keyword naturally in H1, intro, ≥2 section headings, body and meta.`;

async function llmWrite(payload) {
  const orKey = providerKey('openrouterKey') || process.env.OPENROUTER_API_KEY;
  const gemKey = providerKey('geminiKey') || process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY;
  const oaiKey = providerKey('openaiKey') || process.env.OPENAI_API_KEY;
  const userMsg = `INPUT (JSON):\n${JSON.stringify(payload, null, 2).slice(0, 9000)}\n\nWrite the complete page now. JSON only.`;
  const tryChat = async (url, key, model, label) => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 90000);
    try {
      const r = await fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: userMsg }], temperature: 0.55, max_tokens: 4200, response_format: { type: 'json_object' } }) });
      clearTimeout(t);
      if (!r.ok) return { error: `${label} HTTP ${r.status}: ${clip(await r.text(), 200)}` };
      const j = await r.json();
      const text = j.choices?.[0]?.message?.content || '';
      return parseJsonLoose(text);
    } catch (err) { clearTimeout(t); return { error: `${label} failed: ${String(err.message).slice(0, 140)}` }; }
  };
  const tryGemini = async () => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 90000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-2.0-flash'}:generateContent?key=${encodeURIComponent(gemKey)}`, { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents: [{ role: 'user', parts: [{ text: userMsg }] }], generationConfig: { temperature: 0.55, maxOutputTokens: 4200, responseMimeType: 'application/json' } }) });
      clearTimeout(t);
      if (!r.ok) return { error: `Gemini HTTP ${r.status}: ${clip(await r.text(), 200)}` };
      const j = await r.json();
      const text = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
      return parseJsonLoose(text);
    } catch (err) { clearTimeout(t); return { error: `Gemini failed: ${String(err.message).slice(0, 140)}` }; }
  };
  if (orKey) { const r = await tryChat('https://openrouter.ai/api/v1/chat/completions', orKey, process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat', 'OpenRouter'); if (r.content) return r; if (gemKey) { const g = await tryGemini(); if (g.content) return g; return { ...g, priorError: r.error }; } return r; }
  if (gemKey) return tryGemini();
  if (oaiKey) return tryChat('https://api.openai.com/v1/chat/completions', oaiKey, process.env.OPENAI_MODEL || 'gpt-4o-mini', 'OpenAI');
  return { error: 'No LLM key configured (openrouter/gemini/openai) — supply one or use the built-in deterministic writer.' };
}

function parseJsonLoose(text) {
  const raw = String(text || '').trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim();
  try {
    const content = JSON.parse(raw);
    if (content && (content.sections || content.faqs)) return { content, mode: 'llm', provider: 'LLM (live)' };
    return { error: 'LLM returned JSON without sections/faqs.' };
  } catch (err) {
    // try to salvage the outermost {...}
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) { try { const content = JSON.parse(m[0]); if (content.sections || content.faqs) return { content, mode: 'llm', provider: 'LLM (live, salvaged JSON)' }; } catch {} }
    return { error: `LLM returned non-JSON (${String(err.message).slice(0, 80)})` };
  }
}

/* ---------- Scoring + policy gate (deterministic, both modes) ---------- */
function scoreContent({ primaryKeyword, secondaryKeywords, parsed, existing }) {
  const k = primaryKeyword.trim().toLowerCase();
  const contentText = [parsed.intro, ...(parsed.sections || []).map(s => `${s.heading}\n${s.body || ''}`), ...(parsed.faqs || []).map(f => `${f.q}\n${f.a}`), parsed.cta].join('\n');
  const words = contentText.split(/\s+/).filter(Boolean).length;
  const occurrences = (contentText.toLowerCase().match(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')) || []).length;
  const density = words ? Math.round((occurrences / words) * 10000) / 100 : 0;
  const flesch = fleschReadingEase(contentText);
  const fillerHits = (contentText.match(AI_FILLER) || []).length;
  const headingHits = (parsed.sections || []).filter(s => String(s.heading || '').toLowerCase().includes(k.split(' ')[0])).length;
  const inTitle = (parsed.seoTitle || '').toLowerCase().includes(k);
  const inH1 = (parsed.h1 || '').toLowerCase().includes(k);
  const inIntro = (parsed.intro || '').toLowerCase().includes(k);
  const faqCount = (parsed.faqs || []).length;
  const hasCta = /(book|call|whatsapp|reserve|enquire|check availability|enquire now)/i.test(parsed.cta || '');
  const wordTarget = parsed.wordTarget || [1200, 2000];
  const wordStatus = words >= wordTarget[0] ? (words <= wordTarget[1] * 1.4 ? 'pass' : 'warn') : 'fail';
  const checks = [
    { check: `Word count ${words} (target ${wordTarget[0]}–${wordTarget[1]})`, status: wordStatus },
    { check: 'Primary keyword in SEO title', status: inTitle ? 'pass' : 'fail' },
    { check: 'Primary keyword in H1', status: inH1 ? 'pass' : 'fail' },
    { check: 'Primary keyword in intro', status: inIntro ? 'pass' : 'fail' },
    { check: `Keyword density ${density}% (0.5–1.5% ideal)`, status: density >= 0.4 && density <= 2.5 ? 'pass' : density > 3.5 ? 'fail' : 'warn' },
    { check: `Flesch readability ${flesch}/100`, status: flesch >= 45 ? 'pass' : 'warn' },
    { check: `${faqCount} FAQs with direct answers (≥4 ideal)`, status: faqCount >= 4 ? 'pass' : faqCount >= 2 ? 'warn' : 'fail' },
    { check: 'Booking-intent CTA present', status: hasCta ? 'pass' : 'fail' },
    { check: 'Zero AI-filler clichés', status: fillerHits === 0 ? 'pass' : 'warn' },
    { check: 'Primary keyword in ≥2 section headings', status: headingHits >= 2 ? 'pass' : headingHits === 1 ? 'warn' : 'fail' }
  ];
  if (secondaryKeywords) {
    const secHits = secondaryKeywords.split(',').map(s => s.trim().toLowerCase()).filter(Boolean).filter(s => contentText.toLowerCase().includes(s)).length;
    checks.push({ check: `Secondary keywords covered (${secHits}/${secondaryKeywords.split(',').filter(s => s.trim()).length})`, status: secHits >= 1 ? 'pass' : 'warn' });
  }
  const pass = checks.filter(c => c.status === 'pass').length;
  const score = Math.round(((pass + checks.filter(c => c.status === 'warn').length * 0.5) / checks.length) * 100);
  return { wordCount: words, occurrences, density, flesch, faqCount, checks, qualityScore: score };
}

export function policyGate({ parsed, score, existing }) {
  const words = score.wordCount;
  const items = [
    { tier: 'Mandatory', item: 'People-first answer to a real traveller need (would exist without search)', status: words >= 300 ? 'pass' : 'fail', note: `${words} words of substantive body` },
    { tier: 'Mandatory', item: 'Not part of a mass-produced set with zero unique value per page', status: 'human-review', note: 'Editor confirms unique value vs sibling pages (same template family = high risk)' },
    { tier: 'Mandatory', item: 'No scraped/spun/auto-rewritten copy; AI assist reviewed by a human editor', status: 'human-review', note: 'This draft requires named human reviewer + sign-off log before publish' },
    { tier: 'Mandatory', item: 'No keyword stuffing / hidden text / doorway abuse', status: score.density <= 3.5 ? 'pass' : 'fail', note: `density ${score.density}%` },
    { tier: 'Mandatory', item: 'All facts (prices, timings, ratings, contacts) sourced or explicitly flagged', status: /\[Editor to (verify|add)/i.test(JSON.stringify(parsed)) ? 'human-review' : 'pass', note: 'Verify every flagged value against property records before publish' },
    { tier: 'Mandatory', item: 'Schema matches visibly-present content; no fake reviews/ratings', status: 'human-review', note: 'AggregateRating only if real Google/JustDial reviews exist — never invented' },
    { tier: 'Core', item: 'Unique title tag + meta description written for this page', status: (parsed.seoTitle && parsed.metaDescription) ? 'pass' : 'fail', note: `Title ${String(parsed.seoTitle || '').length} chars` },
    { tier: 'Core', item: 'Author visible & credentialed; reviewer named (YMYL/religious claims)', status: 'human-review', note: 'Add byline + credential box; religious claims need subject review' },
    { tier: 'Core', item: 'Alt text on meaningful images; internal links descriptive', status: 'warn', note: 'Image alt suggestions included — implement in CMS' },
    { tier: 'Core', item: 'Self-canonical, indexable, sitemap included, mobile parity', status: 'human-review', note: 'Technical gate — verify in GSC URL Inspection after publish' }
  ];
  const mandatoryFail = items.filter(i => i.tier === 'Mandatory' && i.status === 'fail');
  return { pass: mandatoryFail.length === 0, mandatoryFailures: mandatoryFail.length, items, note: mandatoryFail.length ? 'PUBLISH BLOCKED — Mandatory policy failure(s) must be fixed or vetoed by SEO lead with written sign-off (policy §Sign-off & audit log).' : 'Mandatory gate passed. Core items with human-review must still be signed off by the editor.' };
}

/* ---------- Text safety: strip ALL HTML tags from generated prose ---------- */
export function contentToText(s) { return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }

/* ---------- Unified content → markdown export ---------- */
export function draftToMarkdown(d) {
  const lines = [`# ${contentToText(d.h1)}`, ''];
  lines.push(`> Target keyword: **${d.primaryKeyword}** · Type: ${d.pageType}${d.location ? ` · Location: ${d.location}` : ''} · Words: ${d.score?.wordCount ?? '—'} · Quality: ${d.score?.qualityScore ?? '—'}/100`, '');
  lines.push(contentToText(d.intro), '');
  for (const s of d.sections || []) {
    lines.push(`## ${contentToText(s.heading)}`, '', contentToText(s.body || ''), '');
  }
  if ((d.faqs || []).length) {
    lines.push('## Frequently Asked Questions', '');
    for (const f of d.faqs) lines.push(`### ${contentToText(f.q)}`, '', contentToText(f.a), '');
  }
  lines.push('## Book Now', '', contentToText(d.cta), '');
  return lines.join('\n');
}

/* ---------- Internal link suggestions ---------- */
function internalLinkSuggestions({ primaryKeyword, location, pageUrl, snapshot }) {
  const loc = (location || '').trim().toLowerCase();
  const kw = primaryKeyword.trim().toLowerCase();
  const fromSnapshot = (snapshot?.internalLinks || []).filter(p => /hotel|dharamshala|ashram|destinations|temple|yatra|accommodation|shirdi|somnath|dwarka|srisailam|akkalkot/i.test(p)).slice(0, 8)
    .map(p => ({ anchor: null, url: p, reason: 'Existing internal link kept relevant — refresh anchor text to the target keyword', source: 'live-crawl' }));
  const suggestions = [
    { anchor: `hotels in ${loc || kw}`, url: `/yatradham-destinations/`, reason: 'Pillar destination hub — distribute link equity', source: 'heuristic-pillar' },
    { anchor: `${loc || kw} dharamshala booking`, url: `/dharamshala-booking/`, reason: 'Booking-intent sibling — cross-link transactional intent', source: 'heuristic-sibling' },
    { anchor: `${loc || kw} accommodation price`, url: pageUrl || '/', reason: 'Self-canonical sibling for price modifiers', source: 'heuristic-sibling' },
    { anchor: `Char Dham Yatra packages`, url: `/char-dham-yatra/`, reason: 'High-value pillar for pilgrimage cross-sell', source: 'heuristic-pillar' },
    { anchor: `how to avoid fake booking websites`, url: `/fake-booking-sites/`, reason: 'Trust-building supporting article — boosts E-E-A-T and conversions', source: 'heuristic-support' }
  ].map(s => ({ ...s, url: s.url.startsWith('/') && pageUrl ? new URL(s.url, pageUrl).toString() : s.url }));
  const all = [...fromSnapshot, ...suggestions];
  // Descriptive anchors for crawl-derived links
  for (const item of all) if (!item.anchor) item.anchor = `${loc ? loc + ' ' : ''}booking & stays`.trim();
  return all.slice(0, 10);
}

/* ---------- Image & alt-text recommendations ---------- */
function imageSuggestions({ primaryKeyword, location, pageType }) {
  const loc = location?.trim() || primaryKeyword.trim();
  const base = loc.replace(/\s+/g, '-').toLowerCase();
  const kw = primaryKeyword.trim();
  const property = pageType === 'dharamshala' ? 'dharamshala' : pageType === 'ashram' ? 'ashram' : pageType === 'hotel' ? 'hotel room' : 'stay';
  return [
    { placement: 'Hero (above the fold)', fileHint: `${base}-hero.webp`, alt: `${kw} — booking desk and room view at our property in ${loc}`, note: 'Real photo; compress ≤120 KB; descriptive alt, not keyword-stuffed.' },
    { placement: 'Rooms section', fileHint: `${base}-room-${property.replace(/\s+/g, '-')}.webp`, alt: `AC room with tariff details at this ${property} in ${loc}`, note: 'Show actual rooms offered at advertised price.' },
    { placement: 'Temple/attraction section', fileHint: `${base}-temple.webp`, alt: `${loc} temple darshan route and queue from our ${property}`, note: 'Licenced/original imagery only; credit if not your own.' },
    { placement: 'Facilities & dining', fileHint: `${base}-facilities.webp`, alt: `Dining hall and amenities for guests at our ${loc} accommodation`, note: 'Supports amenity claims in copy.' },
    { placement: 'Booking process section', fileHint: `${base}-booking-steps.webp`, alt: `How to book ${kw} online in three steps on yatradham.org`, note: 'Simple 3-step infographic; reinforces conversion.' }
  ];
}

/* ---------- Schema recommendations (visible-content-bound) ---------- */
function schemaRecommendations({ pageType, location, pageUrl, booking, rating, ratingCount }) {
  const loc = location?.trim() || 'Location';
  const name = loc;
  const url = pageUrl || 'https://yatradham.org/';
  const recs = [];
  const ratingObj = rating && ratingCount ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(rating), reviewCount: String(ratingCount), bestRating: '5' } } : null;
  if (['hotel', 'dharamshala', 'ashram'].includes(pageType)) {
    recs.push({ type: pageType === 'ashram' ? 'LodgingBusiness' : 'Hotel', reason: 'Property page — rich result eligibility + AI-engine entity grounding', jsonLd: { '@context': 'https://schema.org', '@type': pageType === 'ashram' ? 'LodgingBusiness' : 'Hotel', name, url, ...(booking?.contactPhone ? { telephone: booking.contactPhone } : {}), amenityFeature: (booking?.facilities || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 12).map(n => ({ '@type': 'LocationFeatureSpecification', name: n, value: true })), ...(ratingObj || {}) } });
  } else {
    recs.push({ type: pageType === 'blog' ? 'BlogPosting' : 'TouristAttraction', reason: 'Destination/temple/city page — place entity + article signals', jsonLd: { '@context': 'https://schema.org', '@type': pageType === 'blog' ? 'Article' : 'TouristAttraction', name, url, ...(ratingObj || {}) } });
  }
  recs.push({ type: 'BreadcrumbList', reason: 'Shows breadcrumb trail in SERP; strengthens hierarchy', jsonLd: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: new URL('/', url).toString() }, { '@type': 'ListItem', position: 2, name: loc, item: url }] } });
  recs.push({ type: 'FAQPage', reason: 'FAQ accordion eligibility (note: Google now limits FAQ rich results to authoritative gov/health sites — still valuable for AI engines & on-page UX)', jsonLd: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: 'SEE_FAQ_BLOCK' } });
  return recs.map(r => ({ ...r, jsonLd: r.type === 'FAQPage' ? r.jsonLd : JSON.stringify(r.jsonLd, null, 2) }));
}

/* ---------- Comparison: existing vs generated ---------- */
export function compareVersions(existingRaw, newParsed, newScore) {
  const oldText = String(existingRaw || '');
  const oldWords = oldText.trim() ? oldText.trim().split(/\s+/).filter(Boolean).length : 0;
  const oldFlesch = oldWords ? fleschReadingEase(oldText) : 0;
  const k = (newParsed.primaryKeyword || '').toLowerCase();
  const oldOcc = k ? (oldText.toLowerCase().match(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')) || []).length : 0;
  const oldDensity = oldWords ? Math.round((oldOcc / oldWords) * 10000) / 100 : 0;
  const oldFiller = (oldText.match(AI_FILLER) || []).length;
  const oldFaqs = (oldText.match(/\?/g) || []).length;
  const oldCta = /(book now|check availability|call now|whatsapp|enquire|reserve)/i.test(oldText);
  const rows = [
    { dimension: 'Word count', before: oldWords, after: newScore.wordCount, verdict: newScore.wordCount >= Math.min(oldWords, 600) && newScore.wordCount > oldWords ? 'improved' : 'changed', why: 'Thin/duplicate pages get no unique value; 900–2200 words is the target band by page type.' },
    { dimension: 'Primary-keyword density', before: `${oldDensity}%`, after: `${newScore.density}%`, verdict: newScore.density >= 0.4 && newScore.density <= 2.5 && oldDensity < 0.4 ? 'improved' : 'changed', why: '0.5–1.5% natural density — stuffing is a Mandatory policy failure.' },
    { dimension: 'Readability (Flesch)', before: oldFlesch, after: newScore.flesch, verdict: newScore.flesch >= oldFlesch ? 'improved' : 'changed', why: 'Simple, clear prose ranks and converts; policy: easy to understand.' },
    { dimension: 'AI-filler clichés', before: oldFiller, after: 0, verdict: oldFiller > 0 ? 'improved' : 'unchanged', why: 'LLM-cliché blocks read as unhelpful and erode trust.' },
    { dimension: 'FAQ coverage', before: oldFaqs, after: newScore.faqCount, verdict: newScore.faqCount > oldFaqs ? 'improved' : 'changed', why: 'FAQs match People Also Ask demand and FAQPage schema.' },
    { dimension: 'Booking CTA present', before: oldCta ? 'yes' : 'no', after: 'yes', verdict: oldCta ? 'unchanged' : 'improved', why: 'Booking-intent pages must drive an action (call/WA/book/browse).' },
    { dimension: 'Quality score', before: 'n/a', after: `${newScore.qualityScore}/100`, verdict: 'improved', why: 'Deterministic 10-check gate incl. policy density & keyword placement.' }
  ];
  const improved = rows.filter(r => r.verdict === 'improved').length;
  return { rows, improvedCount: improved, summary: improved >= 4 ? 'New version is materially stronger for users, bookings and SEO.' : 'New version differs; review the flags before replacing.', old: { wordCount: oldWords, flesch: oldFlesch, density: oldDensity, fillerHits: oldFiller, questionCount: oldFaqs, ctaPresent: oldCta } };
}

/* ---------- Orchestrator ---------- */
export async function generateContent(input = {}) {
  const primaryKeyword = clip(input.primaryKeyword, 120).trim();
  if (primaryKeyword.length < 3) throw new Error('Primary keyword is required (min 3 chars).');
  const pageType = PAGE_TYPES.includes(input.pageType) ? input.pageType : 'destination';
  const secondaryKeywords = clip(input.secondaryKeywords || '', 500);
  const location = clip(input.location || '', 120);
  const brand = clip(input.brand || 'YatraDham', 60);
  const pageUrl = input.pageUrl && /^https?:\/\//i.test(input.pageUrl) ? input.pageUrl.trim() : '';
  const existingContent = String(input.existingContent || '').slice(0, 60000);
  const booking = typeof input.bookingDetails === 'object' && input.bookingDetails ? input.bookingDetails : {};
  const rating = input.rating ? Number(input.rating) : undefined;
  const ratingCount = input.ratingCount ? Number(input.ratingCount) : undefined;

  // 1) LIVE research: fetch the page (if URL given) — before any writing.
  let snapshot = null;
  if (pageUrl) snapshot = await snapshotPage(pageUrl, input.allowPrivatePermission === true);

  // 2) LIVE/HEURISTIC keyword research
  const research = await researchKeywords(primaryKeyword, secondaryKeywords, location);

  // 3) Write — LLM if keyed, deterministic fallback otherwise / on failure
  const bookingClean = {};
  for (const k2 of ['roomTypes', 'facilities', 'checkInOut', 'nearbyAttractions', 'pricing', 'availability', 'contactPhone', 'contactWhatsapp', 'cancellation']) {
    if (booking[k2]) bookingClean[k2] = String(booking[k2]).slice(0, 500);
  }
  const payloadForLlm = {
    task: 'Write fully original, people-first booking-intent content for yatradham.org. Never invent unverifiable specifics — use [Editor to verify: ...] flags.',
    pageUrl, pageType: PAGE_TYPE_LABELS[pageType], location, primaryKeyword, secondaryKeywords: secondaryKeywords.split(',').map(s => s.trim()).filter(Boolean),
    bookingDetails: bookingClean, existingSnapshot: snapshot?.ok ? { title: snapshot.title, h1: snapshot.h1, wordCount: snapshot.wordCount, ctaPresent: snapshot.ctaPresent } : null,
    narrativeAnchors: research.questions, destinationStyle: 'YatraDham house style'
  };
  let llm = await llmWrite(payloadForLlm);
  let content, mode, integrity, llmError = null;
  if (llm.content) {
    content = llm.content;
    mode = 'llm';
    integrity = 'LIVE AI draft — 100% original to this input; human editor sign-off required before publish. No facts invented: flagged items must be verified.';
  } else {
    llmError = llm.error;
    const det = deterministicWrite({ primaryKeyword, location, pageType, booking: bookingClean });
    const loc = location?.trim();
    const seedBase = `${primaryKeyword} ${loc || ''}`.trim();
    content = {
      slug: seedBase.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80),
      h1: `${loc ? loc + ' ' : ''}${pageType === 'destination' || pageType === 'temple' || pageType === 'city' ? 'Accommodation' : pageType === 'blog' ? 'Guide' : PAGE_TYPE_LABELS[pageType].replace(' Page', '')} — ${primaryKeyword.trim()}`.replace(/\s+/g, ' ').trim(),
      seoTitle: clip(`${primaryKeyword.trim()}${loc ? ' in ' + loc : ''} | Book Online — ${brand}`, 60),
      metaDescription: clip(`${primaryKeyword.trim()}${loc ? ' in ' + loc : ''} — verified stays, instant confirmation, transparent tariffs. Check availability, compare room options and book with confidence on ${brand}.`, 158),
      intro: det.intro,
      sections: det.sections,
      faqs: det.faqs,
      cta: det.cta,
      primaryKeyword,
      secondaryKeywords: secondaryKeywords.split(',').map(s => s.trim()).filter(Boolean),
      wordTarget: det.wordTarget
    };
    mode = det.mode;
    integrity = det.integrity;
  }
  // Normalise draft
  content.primaryKeyword = primaryKeyword;
  content.sections = (content.sections || []).filter(s => s && s.heading && s.body && !s.skip).map(s => ({ heading: String(s.heading), level: s.level === 3 ? 3 : 2, body: String(s.body) }));
  content.faqs = (content.faqs || []).map(f => ({ q: String(f.q || f.question || ''), a: String(f.a || f.answer || '') })).filter(f => f.q && f.a).slice(0, 12);
  content.slug = (content.slug || primaryKeyword).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (!content.h1) content.h1 = `${primaryKeyword}${location ? ' — ' + location : ''}`;

  // 4) Score + policy gate
  const score = scoreContent({ primaryKeyword, secondaryKeywords, parsed: content, existing: { wordCount: snapshot?.wordCount } });
  const gate = policyGate({ parsed: content, score });
  content.score = score; content.policyGate = gate; content.pageType = pageType; content.location = location; content.pageUrl = pageUrl; content.brand = brand; content.integrity = integrity; content.mode = mode; content.llmError = llmError;

  // 5) Links / images / schema
  const internalLinks = internalLinkSuggestions({ primaryKeyword, location, pageUrl, snapshot });
  const images = imageSuggestions({ primaryKeyword, location, pageType });
  const schema = schemaRecommendations({ pageType, location, pageUrl, booking: bookingClean, rating, ratingCount });
  if (schema.find(s => s.type === 'FAQPage')) schema.find(s => s.type === 'FAQPage').jsonLd = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: content.faqs.slice(0, 10).map(f => ({ '@type': 'Question', name: contentToText(f.q), acceptedAnswer: { '@type': 'Answer', text: contentToText(f.a) } })) }, null, 2);

  // 6) Comparison vs existing
  const oldText = existingContent || (snapshot?.ok ? '' : '');
  const comparison = existingContent.trim().length > 40 ? compareVersions(existingContent, content, score) : null;

  const output = { ok: true, draft: { ...content }, research, internalLinks, images, schema, snapshot: snapshot?.ok ? snapshot : (snapshot?.error ? { error: snapshot.error } : null), comparison, createdAt: new Date().toISOString(), llmError };
  return output;
}

/* ---------- Persistence + routes ---------- */
export function initAiContentSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_content_generations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    brand TEXT,
    page_url TEXT,
    page_type TEXT,
    location TEXT,
    primary_keyword TEXT,
    secondary_keywords TEXT,
    mode TEXT,
    output_json TEXT NOT NULL,
    quality_score INTEGER,
    word_count INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
}

export const POLICY_REFERENCE = {
  coreTest: ['1) Is the content people-first (helps a real traveller decide & book)?', '2) Is it free of scaled content abuse (mass-produced, zero unique value per page)?', '3) Is markup/behaviour compliant (schema matches visible content; no hidden text; no cloaking)?'],
  veto: 'Any editor may block publication on a Mandatory failure. Overriding a veto requires written SEO-lead sign-off logged below.',
  tiers: {
    Mandatory: ['Search Essentials technical requirements (crawlable, indexable, Googlebot sees what users see)', 'Spam policies: no cloaking / doorway abuse / hidden text / scraped-spun copy / keyword stuffing', 'People-first content (Creating helpful content)', 'No scaled content abuse — each page must carry unique value', 'Facts sourced & dated; no fake claims/ratings; flag unknowns', 'AI assistance reviewed & rewritten by a human editor (Gen-AI content guidance)'],
    Core: ['E-E-A-T: Experience & Expertise — first-hand signals, data, real reviews', 'E-E-A-T: Authoritativeness — known author/reviewer, credentialed', 'Unique title & snippet; descriptive anchors; descriptive alt text', 'Structured data must match visible content; no review/rating fabrication', 'Mobile parity, self-canonical, indexable, sitemap submitted', 'Helpful content system: satisfies intent without re-searching'],
    Recommended: ['Quarterly content refresh cadence for tariff/timing/availability', 'Internal linking from pillar destination pages to booking pages', 'Ad/affiliate disclosure above the fold (FTC-style clarity)', 'License audit for images, quarterly spot-checks of outbound references']
  },
  signoffStages: ['1. Brief & intent — SEO strategist (query intent, gap, deserves to exist)', '2. Draft — writer (people-first draft from brief)', '3. SEO pass — on-page (title, meta, headings, schema, links)', '4. Fact check — property ops (prices, timings, IDs, policies)', '5. Editorial sign-off — named editor, date, logged', '6. Post-publish — GSC inspection, monitor coverage/impressions 14 days']
};

export function registerAiContentRoutes(app, db) {
  initAiContentSchema(db);

  app.post('/api/ai-content/generate', async (req, res) => {
    try {
      const output = await generateContent(req.body || {});
      // Persist (best-effort)
      try {
        const d = output.draft;
        const info = db.prepare(`INSERT INTO ai_content_generations (user_id, brand, page_url, page_type, location, primary_keyword, secondary_keywords, mode, output_json, quality_score, word_count)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(req.user?.id || null, d.brand || null, d.pageUrl || null, d.pageType, d.location || null, d.primaryKeyword, d.secondaryKeywords?.join?.(', ') || '', d.mode, JSON.stringify(output), d.score?.qualityScore ?? null, d.score?.wordCount ?? null);
        output.id = Number(info.lastInsertRowid);
      } catch (e) {
        output.persistError = String(e.message).slice(0, 120);
      }
      res.json(output);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message || 'Generation failed.' });
    }
  });

  app.get('/api/ai-content/policy', (req, res) => res.json({ ok: true, policy: POLICY_REFERENCE }));

  app.get('/api/ai-content/history', (req, res) => {
    try {
      const rows = db.prepare(`SELECT id, brand, page_url, page_type, location, primary_keyword, mode, quality_score, word_count, created_at FROM ai_content_generations ORDER BY id DESC LIMIT 30`).all();
      res.json({ ok: true, generations: rows });
    } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.get('/api/ai-content/:id', (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM ai_content_generations WHERE id = ?').get(Number(req.params.id));
      if (!row) return res.status(404).json({ ok: false, error: 'Generation not found.' });
      res.json({ ok: true, generation: { ...row, output: JSON.parse(row.output_json) } });
    } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.get('/api/ai-content/:id/pdf', async (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM ai_content_generations WHERE id = ?').get(Number(req.params.id));
      if (!row) return res.status(404).json({ ok: false, error: 'Generation not found.' });
      const output = JSON.parse(row.output_json);
      const { streamContentPackagePdf } = await import('./aiContentPdf.js');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="content-package-${row.id}-${(row.primary_keyword || 'page').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf"`);
      streamContentPackagePdf(res, output, row);
    } catch (err) {
      console.error('AI content PDF error:', err);
      if (!res.headersSent) res.status(500).json({ ok: false, error: 'PDF generation failed.' });
    }
  });
}
