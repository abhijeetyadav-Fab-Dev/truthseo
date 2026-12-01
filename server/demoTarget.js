import express from 'express';

export const demoTargetRouter = express.Router();

// Configurable live repair state so users can "Fix & Re-Audit" in real time to verify Trend Dashboard improvements!
export const demoSiteState = {
  fixedCheckout502: false,
  fixedServicesBrokenLink: false,
  fixedAustinMetadata: false,
  fixedAiBlogFiller: false
};

demoTargetRouter.post('/toggle-fix', express.json(), (req, res) => {
  const { key, value } = req.body || {};
  if (key in demoSiteState) {
    demoSiteState[key] = typeof value === 'boolean' ? value : !demoSiteState[key];
  } else if (key === 'all') {
    const target = typeof value === 'boolean' ? value : true;
    Object.keys(demoSiteState).forEach((k) => { demoSiteState[k] = target; });
  }
  res.json({ state: demoSiteState });
});

demoTargetRouter.get('/state', (req, res) => {
  res.json({ state: demoSiteState });
});

demoTargetRouter.get('/robots.txt', (req, res) => {
  const base = `${req.protocol}://${req.get('host')}/demo-target`;
  res.type('text/plain').send(
`User-agent: *
Disallow: /demo-target/private-admin
Crawl-delay: 0
Sitemap: ${base}/sitemap.xml
`
  );
});

demoTargetRouter.get('/sitemap.xml', (req, res) => {
  const base = `${req.protocol}://${req.get('host')}/demo-target`;
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc></url>
  <url><loc>${base}/services</loc></url>
  <url><loc>${base}/plumbing/austin</loc></url>
  <url><loc>${base}/pricing</loc></url>
  <url><loc>${base}/blog/ai-plumbing-guide</loc></url>
  <url><loc>${base}/checkout</loc></url>
  <url><loc>${base}/emergency-warranty-orphan</loc></url>
</urlset>`);
});

// Home page
demoTargetRouter.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Apex Flow Plumbing &amp; Drain — 24/7 Licensed Plumbers in Austin TX</title>
  <meta name="description" content="Licensed, insured 24/7 emergency plumbing, slab leak repair, and hydro-jetting across Austin, TX. Upfront pricing and 60-minute dispatch." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/" />
  <link rel="icon" href="/demo-target/favicon.ico" />
  <meta property="og:title" content="Apex Flow Plumbing Austin" />
  <meta property="og:description" content="24/7 Emergency Plumbing in Austin, TX." />
  <meta name="twitter:card" content="summary_large_image" />
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "name": "Apex Flow Plumbing",
    "telephone": "+1-512-555-0194",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "412 Congress Ave",
      "addressLocality": "Austin",
      "addressRegion": "TX",
      "postalCode": "78701"
    }
  }
  </script>
</head>
<body>
  <a href="#main">Skip to content</a>
  <header>
    <nav aria-label="Primary Navigation">
      <a href="/demo-target/">Home</a>
      <a href="/demo-target/services">Services</a>
      <a href="/demo-target/plumbing/austin">Austin Emergency</a>
      <a href="/demo-target/pricing">Pricing &amp; FAQ</a>
      <a href="/demo-target/blog/ai-plumbing-guide">Blog</a>
      <a href="/demo-target/checkout">Book &amp; Pay</a>
      <a href="/demo-target/legacy-redirect">Special Offers</a>
      <a href="/demo-target/privacy">Privacy Policy</a>
      <a href="/demo-target/zero-content">Special Offers Outlet</a>
      <a href="/demo-target/thin-content">Tankless Quote</a>
    </nav>
  </header>
  <main id="main">
    <h1>24/7 Emergency Plumbing &amp; Drain Repair in Austin, TX</h1>
    <p>When a burst pipe or water heater failure strikes, our master plumbers (TX License #M-40921) arrive in 60 minutes with fully stocked trucks, thermal leak cameras, and written warranties.</p>
    <img src="/demo-target/hero-team.jpg" width="1200" height="630" />
    <h2>Why Austin Homeowners Trust Apex Flow</h2>
    <p>Over 1,450 verified 4.9-star local reviews, transparent flat-rate estimates before work begins, and 10-year parts &amp; labor protection. Call (512) 555-0194 or book online today.</p>
    <a href="/demo-target/services">Explore Plumbing Services</a>
  </main>
  <footer>
    <p>412 Congress Ave, Austin, TX 78701 | (512) 555-0194 | <a href="/demo-target/privacy">Privacy &amp; Cookie Preferences</a></p>
  </footer>
</body>
</html>`);
});

// Services page (has broken link /demo-target/old-page unless fixed, plus vague anchor text & mixed HTTP image)
demoTargetRouter.get('/services', (req, res) => {
  const serviceHref = demoSiteState.fixedServicesBrokenLink
    ? '/demo-target/pricing'
    : '/demo-target/old-page';
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Plumbing Services in Austin — Leak Detection, Heaters &amp; Drains</title>
  <meta name="description" content="Full-service residential and commercial plumbing in Austin: trenchless sewer repair, tankless water heaters, and slab leak detection." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/services" />
  <link rel="icon" href="/demo-target/favicon.ico" />
</head>
<body>
  <nav><a href="/demo-target/">Home</a> | <a href="/demo-target/pricing">Pricing</a></nav>
  <h1>Our Austin Plumbing &amp; Drain Services</h1>
  <p>We diagnose and fix complex residential and commercial plumbing emergencies using non-invasive acoustic sensors and HD sewer cameras.</p>
  <ul>
    <li>Slab Leak Detection &amp; Copper Repiping</li>
    <li>Tankless Water Heater Installation &amp; Flushing</li>
    <li>Hydro-Jetting &amp; Main Sewer Line Replacement</li>
  </ul>
  <p>Ready to inspect our service packages?</p>
  <a href="${serviceHref}">View Our Services</a>
  <p>For seasonal discounts, <a href="/demo-target/pricing">click here</a>.</p>
  <img src="http://insecure-assets.example.com/truck-banner.jpg" alt="Plumbing service van" />
</body>
</html>`);
});

// Austin landing page (missing meta description, short duplicate/generic title, multiple H1s, missing viewport & lang unless fixed)
demoTargetRouter.get('/plumbing/austin', (req, res) => {
  if (demoSiteState.fixedAustinMetadata) {
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emergency Plumber in Austin, TX — 60-Min Response | Apex</title>
  <meta name="description" content="Need an emergency plumber in Austin? Licensed technicians available 24/7 for burst pipes, sewer backups, and water heaters. Call (512) 555-0194." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/plumbing/austin" />
  <link rel="icon" href="/demo-target/favicon.ico" />
</head>
<body>
  <a href="#main">Skip to content</a>
  <main id="main">
    <h1>Emergency Plumber in Austin, TX</h1>
    <h2>Rapid 60-Minute Dispatch Across All Austin Zip Codes</h2>
    <p>Serving Downtown Austin, South Congress, Round Rock, Cedar Park, and Westlake with licensed master plumbers, upfront pricing, and 2-year labor warranties.</p>
    <a href="/demo-target/checkout">Book Austin Emergency Dispatch</a>
  </main>
</body>
</html>`);
  }

  res.send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Home</title>
</head>
<body>
  <h1>Austin Plumber</h1>
  <h1>Best Plumbing Company</h1>
  <h4>Why Call Us</h4>
  <p>We fix pipes fast in the local area. Contact our team.</p>
  <form action="/demo-target/contact" method="POST">
    <input type="text" name="phone" placeholder="Enter your phone number" />
    <button type="submit">Send</button>
  </form>
</body>
</html>`);
});

// Pricing page (has FAQ questions in HTML, missing FAQPage schema, unoptimized large image marker)
demoTargetRouter.get('/pricing', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Transparent Plumbing Pricing &amp; Financing | Apex Flow Austin</title>
  <meta name="description" content="See upfront Austin plumbing rates for drain cleaning ($149), water heater installs, and leak detection. Zero hidden dispatch fees." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/pricing" />
  <link rel="icon" href="/demo-target/favicon.ico" />
  <meta property="og:title" content="Transparent Plumbing Pricing" />
</head>
<body>
  <nav><a href="/demo-target/">Home</a> | <a href="/demo-target/services">Services</a></nav>
  <h1>Upfront Plumbing Rates &amp; Service Packages</h1>
  <p>Every job starts with a written flat-rate diagnostic so you know the exact cost before any wrench turns. Includes parts, labor, and city permit filing.</p>
  <h2>Frequently Asked Questions</h2>
  <div class="faq-item">
    <h3>Do you charge extra for weekend or midnight emergency plumbing calls?</h3>
    <p>No. Apex Flow charges the same standard diagnostic fee 24 hours a day, 7 days a week.</p>
  </div>
  <div class="faq-item">
    <h3>Are your Austin plumbers licensed and insured?</h3>
    <p>Yes, every lead technician holds a Texas State Board Master or Journeyman license and $2M liability coverage.</p>
  </div>
  <div class="faq-item">
    <h3>What warranty comes with water heater and sewer repairs?</h3>
    <p>All installations include a 6-to-10 year manufacturer warranty plus our 2-year workmanship guarantee.</p>
  </div>
</body>
</html>`);
});

// AI-Content Risk blog page
demoTargetRouter.get('/blog/ai-plumbing-guide', (req, res) => {
  if (demoSiteState.fixedAiBlogFiller) {
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>How Hard Water in Austin Affects Tankless Heaters (2026 Field Data)</title>
  <meta name="description" content="Field study from 310 Austin tankless water heater descaling jobs: hardness levels in 78701-78759, vinegar flush intervals, and scale filter ROI." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/blog/ai-plumbing-guide" />
  <link rel="icon" href="/demo-target/favicon.ico" />
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": "How Hard Water in Austin Affects Tankless Heaters",
    "author": { "@type": "Person", "name": "Carlos Mendez, Master Plumber #M-40921" },
    "datePublished": "2026-10-12",
    "dateModified": "2026-11-20"
  }
  </script>
</head>
<body>
  <article>
    <h1>How Hard Water in Austin Affects Tankless Heaters (Field Study)</h1>
    <p class="byline">By Carlos Mendez, TX Master Plumber #M-40921 | Published Oct 12, 2026 | Updated Nov 20, 2026</p>
    <p>Across 310 Rinnai and Navien heat-exchanger flushes we performed in Travis County during 2026, municipal water measured 165–210 ppm calcium carbonate (Austin Water Quality Report 2026). Without annual food-grade citric acid descaling, thermal efficiency dropped by 19% within 18 months.</p>
    <h2>Measured Descaling Intervals by Austin Neighborhood</h2>
    <p>Homes on well systems near Lakeway exceeded 280 ppm hardness and required a polyphosphate pre-filter plus 9-month service intervals. Refer to <a href="https://www.austintexas.gov/department/water-quality-reports">Austin Water Quality Data</a> for municipal benchmarks.</p>
  </article>
</body>
</html>`);
  }

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ultimate Guide to Plumbing Maintenance</title>
  <meta name="description" content="In today's fast-paced world, unlock the power of plumbing maintenance with our comprehensive guide." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/blog/ai-plumbing-guide" />
</head>
<body>
  <article>
    <h1>Ultimate Guide to Plumbing Maintenance</h1>
    <p>In today's fast-paced world, plumbing plays a pivotal role in modern homeownership. Let's delve into how you can unlock the power of seamless pipes and elevate your household comfort to the next level.</p>
    <p>Whether you're a seasoned homeowner or just starting out, it is important to note that regular maintenance is a game-changer. Ask ChatGPT for generic checklists, or read on as we tapestry together the essentials. Every home loses 50% of its value overnight from minor drips.</p>
    <p>In conclusion, maintaining your plumbing system is crucial for peace of mind and optimal efficiency.</p>
  </article>
</body>
</html>`);
});

// Intentionally EMPTY page: homepage-level shell with no extractable body copy
demoTargetRouter.get('/zero-content', (req, res) => {
  res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Special Offers Outlet</title>
  <meta name="description" content="" />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/zero-content" />
</head>
<body>
  <main id="main">
  </main>
</body>
</html>`);
});

// Intentionally THIN page: only a headline + one vague line (<20 words of body copy)
demoTargetRouter.get('/thin-content', (req, res) => {
  res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Tankless Quote</title>
  <meta name="description" content="Fast tankless quotes available now." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/thin-content" />
</head>
<body>
  <main id="main">
    <h1>Tankless Quote</h1>
    <p>Best tankless deals. Call now.</p>
    <a href="/demo-target/pricing">read more</a>
  </main>
</body>
</html>`);
});

// Checkout page: returns real HTTP 502 Bad Gateway unless fixed!
demoTargetRouter.get('/checkout', (req, res) => {
  if (demoSiteState.fixedCheckout502) {
    return res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Book &amp; Confirm Dispatch | Apex Flow Plumbing Austin</title>
  <meta name="description" content="Schedule your licensed Austin plumber online with instant dispatch confirmation and secure encrypted checkout." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/checkout" />
  <link rel="icon" href="/demo-target/favicon.ico" />
</head>
<body>
  <a href="#main">Skip to content</a>
  <main id="main">
    <h1>Schedule Emergency or Same-Day Plumbing Dispatch</h1>
    <p>Upstream booking service healthy. Select your 2-hour arrival window below.</p>
    <form action="/demo-target/checkout" method="POST">
      <label for="fullname">Full Name</label>
      <input id="fullname" name="fullname" type="text" required />
      <button type="submit">Confirm Appointment</button>
    </form>
  </main>
</body>
</html>`);
  }

  res.status(502).send(`<!DOCTYPE html>
<html lang="en">
<head><title>502 Bad Gateway</title></head>
<body>
  <h1>502 Bad Gateway</h1>
  <p>nginx/1.26.2 — upstream booking-service (127.0.0.1:9009) prematurely closed connection while reading response header from upstream.</p>
</body>
</html>`);
});

// Redirect chain: /legacy-redirect -> /legacy-step-2 -> /pricing
demoTargetRouter.get('/legacy-redirect', (req, res) => {
  res.redirect(301, '/demo-target/legacy-step-2');
});
demoTargetRouter.get('/legacy-step-2', (req, res) => {
  res.redirect(302, '/demo-target/pricing');
});

// Orphan page (in sitemap.xml, not linked from any internal page)
demoTargetRouter.get('/emergency-warranty-orphan', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>10-Year Emergency Plumbing Warranty Terms | Apex Flow</title>
  <meta name="description" content="Read full warranty coverage details for repiping, sewer replacements, and tankless water heaters installed by Apex Flow Plumbing." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/emergency-warranty-orphan" />
</head>
<body>
  <h1>10-Year Parts &amp; Labor Warranty Coverage</h1>
  <p>This warranty page exists in the XML sitemap, but no internal navigation or footer link points to it, making it an orphan page.</p>
</body>
</html>`);
});

// Privacy policy
demoTargetRouter.get('/privacy', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Privacy Policy &amp; Cookie Consent | Apex Flow Plumbing</title>
  <meta name="description" content="How Apex Flow Plumbing collects, protects, and deletes customer service data and cookie preferences." />
  <link rel="canonical" href="${req.protocol}://${req.get('host')}/demo-target/privacy" />
  <link rel="icon" href="/demo-target/favicon.ico" />
</head>
<body>
  <a href="#main">Skip to content</a>
  <main id="main">
    <h1>Privacy Policy &amp; Data Protection</h1>
    <p>We collect only necessary dispatch contact details over TLS, never sell personal data, and provide granular cookie preference controls and data deletion upon request at privacy@apexflow-example.com.</p>
  </main>
</body>
</html>`);
});

// Assets
demoTargetRouter.get('/hero-team.jpg', (req, res) => {
  // Tiny valid SVG/JPEG simulation
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(Buffer.alloc(1024, 0xff));
});

demoTargetRouter.get('/favicon.ico', (req, res) => {
  res.setHeader('Content-Type', 'image/x-icon');
  res.status(200).send(Buffer.alloc(64, 0x00));
});

// Intentional 404 for /old-page and anything else under /demo-target
demoTargetRouter.use((req, res) => {
  res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head><title>404 Page Not Found</title></head>
<body><h1>404 Not Found</h1><p>The requested URL ${req.originalUrl} does not exist on this server.</p></body>
</html>`);
});
