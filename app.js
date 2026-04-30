/**
 * ============================================================
 *  SUPER HERO ODDS BOT — Cloud Edition
 *  Scraper + Web Dashboard for Railway/Render
 * ============================================================
 */

const express   = require('express');
const puppeteer = require('puppeteer');
const { jsPDF } = require('jspdf');

// ─── CONFIG ──────────────────────────────────────────────────
const CONFIG = {
  phone:          process.env.PHONE    || 'YOUR_PHONE_HERE',
  password:       process.env.PASSWORD || 'YOUR_PASSWORD_HERE',
  maxOdds:        50,
  pollIntervalMs: 3000,
};
// ─────────────────────────────────────────────────────────────

const sleep = ms => new Promise(r => setTimeout(r, ms));

// In-memory odds store
let oddsHistory  = [];
let botStatus    = 'Starting...';
let sessionStart = new Date();
let uid          = 0;

function tier(val) {
  if (val >= 10)  return 'Epic';
  if (val >= 2)   return 'High';
  if (val >= 1.5) return 'Mid';
  return 'Low';
}

function log(msg) {
  const ts = new Date().toLocaleTimeString();
  console.log(`[${ts}] ${msg}`);
  botStatus = msg;
}

// ─── SCRAPER ─────────────────────────────────────────────────
async function startScraper() {
  log('Launching headless browser...');

  const browser = await puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--disable-gpu',
    ],
  });

  const page = await browser.newPage();
  await page.setUserAgent(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
  );

  // Navigate to site
  log('Navigating to football.com/ng...');
  await page.goto('https://www.football.com/ng', { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(2000);

  // Click login button
  log('Clicking login button...');
  try {
    await page.click('a[href*="login"], [data-op="login"], button[class*="login"]');
  } catch (_) {}
  await sleep(2000);

  const allFrames = () => [page, ...page.frames()];
  let loginFrame = null;

  // Login form loads inside an iframe — search all frames
  log('Waiting for login form (iframe search)...');
  for (let attempt = 0; attempt < 10; attempt++) {
    for (const frame of allFrames()) {
      try {
        const el = await frame.$('input[placeholder="Mobile Number"]');
        if (el) { loginFrame = frame; break; }
      } catch (_) {}
    }
    if (loginFrame) break;
    if (attempt === 3) {
      await page.goto('https://www.football.com/ng/m/independent_login', { waitUntil: 'networkidle2', timeout: 15000 }).catch(()=>{});
    }
    await sleep(1500);
  }
  loginFrame = loginFrame || page;

  // Fill phone — exact selector from DevTools inspection
  log('Filling phone number...');
  try {
    await loginFrame.waitForSelector('input[placeholder="Mobile Number"]', { timeout: 8000 });
    await loginFrame.click('input[placeholder="Mobile Number"]');
    await loginFrame.type('input[placeholder="Mobile Number"]', CONFIG.phone, { delay: 80 });
    log('Phone filled OK.');
  } catch (e) { log('Phone error: ' + e.message); }
  await sleep(600);

  // Fill password — inside data-op="login-pswd" wrapper
  log('Filling password...');
  try {
    const passInput = await loginFrame.$('[data-op="login-pswd"] input, input[type="password"]');
    if (passInput) { await passInput.click(); await passInput.type(CONFIG.password, { delay: 60 }); log('Password filled OK.'); }
  } catch (e) { log('Password error: ' + e.message); }
  await sleep(600);

  // Submit — exact selector from DevTools: data-op="login-btn"
  const submitSelectors = ['[data-op="login-btn"]', 'button.login-btn', 'button[type="submit"]'];
  for (const sel of submitSelectors) {
    try { const el = await page.$(sel); if (el) { await el.click(); break; } } catch (_) {}
  }
  await sleep(3000);
  log('Login submitted. Navigating to games...');

  // Navigate to games
  await page.goto('https://www.football.com/ng/games', { waitUntil: 'networkidle2', timeout: 30000 });
  await sleep(2000);

  // Click Super Hero game
  log('Looking for Super Hero game...');
  const gameSelectors = ['a[href*="superhero"]','[class*="superhero"]','[data-game="superhero"]','img[alt*="Super Hero"]','img[alt*="super-hero"]'];
  for (const sel of gameSelectors) {
    try { const el = await page.$(sel); if (el) { await el.click(); break; } } catch (_) {}
  }
  await sleep(3000);

  log('✓ Bot is recording odds...');

  // Poll for new odds
  let lastSeen = null;
  const SELECTORS = ['.history-item','[class*="history"] span','[class*="coefficient"]','[class*="multiplier"]','[class*="crash-history"] div','[class*="round-history"] span'];

  setInterval(async () => {
    try {
      const frames = [page, ...page.frames()];
      for (const frame of frames) {
        for (const sel of SELECTORS) {
          try {
            const els = await frame.$$(sel);
            if (!els.length) continue;
            const text = await frame.evaluate(el => el.textContent.trim(), els[0]);
            const val  = parseFloat(text.replace(/[^\d.]/g, ''));
            if (!isNaN(val) && val >= 1 && val !== lastSeen) {
              lastSeen = val;
              oddsHistory.unshift({ id: uid++, val, tier: tier(val), timestamp: new Date().toISOString() });
              if (oddsHistory.length > CONFIG.maxOdds) oddsHistory.pop();
              log(`Recorded: ${val.toFixed(2)}x [${tier(val)}] — total: ${oddsHistory.length}`);
            }
          } catch (_) {}
        }
      }
    } catch (err) {
      log('Poll error: ' + err.message);
    }
  }, CONFIG.pollIntervalMs);
}

// ─── PDF GENERATOR ───────────────────────────────────────────
function generatePDF() {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const now = new Date();

  doc.setFillColor(20, 20, 40);
  doc.rect(0, 0, 210, 297, 'F');

  doc.setTextColor(200, 180, 255);
  doc.setFontSize(22);
  doc.setFont('helvetica', 'bold');
  doc.text('SUPER HERO — Odds Report', 105, 22, { align: 'center' });

  doc.setFontSize(10);
  doc.setTextColor(150, 140, 200);
  doc.setFont('helvetica', 'normal');
  doc.text(`football.com/ng  |  Generated: ${now.toLocaleString()}`, 105, 30, { align: 'center' });

  if (!oddsHistory.length) {
    doc.text('No odds recorded yet.', 105, 50, { align: 'center' });
    return doc.output('arraybuffer');
  }

  const vals = oddsHistory.map(o => o.val);
  const avg  = (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
  const high = Math.max(...vals).toFixed(2);
  const low  = Math.min(...vals).toFixed(2);
  const counts = { Epic: 0, High: 0, Mid: 0, Low: 0 };
  oddsHistory.forEach(o => counts[o.tier]++);

  doc.setFillColor(35, 30, 60);
  doc.roundedRect(14, 36, 182, 28, 3, 3, 'F');
  const stats = [['Total', oddsHistory.length],['Average', avg+'x'],['Highest', high+'x'],['Lowest', low+'x'],['Epic', counts.Epic],['High', counts.High],['Mid', counts.Mid],['Low', counts.Low]];
  doc.setFontSize(9);
  stats.forEach((s, i) => {
    const col = 14 + (i % 4) * 46, row = i < 4 ? 42 : 52;
    doc.setTextColor(130, 120, 180);
    doc.setFont('helvetica', 'normal');
    doc.text(String(s[0]), col + 2, row);
    doc.setTextColor(220, 210, 255);
    doc.setFont('helvetica', 'bold');
    doc.text(String(s[1]), col + 2, row + 6);
  });

  let y = 74;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(130, 120, 180);
  doc.text('#', 16, y); doc.text('Multiplier', 30, y); doc.text('Tier', 80, y); doc.text('Recorded at', 120, y);
  doc.setDrawColor(60, 50, 100); doc.line(14, y + 2, 196, y + 2); y += 7;

  const colors = { Epic: [120,180,255], High: [100,220,150], Mid: [255,200,80], Low: [255,100,100] };

  oddsHistory.forEach((o, i) => {
    if (y > 280) { doc.addPage(); doc.setFillColor(20,20,40); doc.rect(0,0,210,297,'F'); y = 20; }
    doc.setFillColor(...(i % 2 === 0 ? [30,25,55] : [25,20,50]));
    doc.rect(14, y - 4, 182, 8, 'F');
    doc.setTextColor(150, 140, 200); doc.text(String(i + 1), 16, y);
    const c = colors[o.tier];
    doc.setTextColor(...c); doc.setFont('helvetica','bold'); doc.text(o.val.toFixed(2)+'x', 30, y);
    doc.setFont('helvetica','normal'); doc.text(o.tier, 80, y);
    doc.setTextColor(150, 140, 200); doc.text(new Date(o.timestamp).toLocaleString(), 120, y);
    y += 8;
  });

  doc.setFontSize(8); doc.setTextColor(80,70,130);
  doc.text('football.com/ng — Super Hero Crash Game', 105, 290, { align: 'center' });
  return doc.output('arraybuffer');
}

// ─── WEB SERVER (mobile dashboard) ───────────────────────────
const app = express();

app.get('/api/odds', (req, res) => {
  const vals = oddsHistory.map(o => o.val);
  res.json({
    status:    botStatus,
    uptime:    Math.floor((Date.now() - sessionStart) / 1000),
    total:     oddsHistory.length,
    avg:       vals.length ? (vals.reduce((a,b)=>a+b,0)/vals.length).toFixed(2) : null,
    highest:   vals.length ? Math.max(...vals).toFixed(2) : null,
    lowest:    vals.length ? Math.min(...vals).toFixed(2) : null,
    odds:      oddsHistory,
  });
});

app.get('/export-pdf', (req, res) => {
  try {
    const buf = generatePDF();
    const date = new Date().toISOString().slice(0, 10);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="superhero-odds-${date}.pdf"` });
    res.send(Buffer.from(buf));
  } catch (err) {
    res.status(500).send('PDF generation failed: ' + err.message);
  }
});

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Super Hero Odds Bot</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#14142a;color:#e0d8ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;min-height:100vh;padding:16px}
h1{font-size:20px;font-weight:700;color:#c8b4ff;text-align:center;margin-bottom:4px}
.sub{font-size:12px;color:#7a6eb4;text-align:center;margin-bottom:16px}
.status{background:#1e1c3a;border-radius:10px;padding:10px 14px;font-size:12px;color:#a09ac8;margin-bottom:14px;border:1px solid #302860}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px}
.stat{background:#1e1c3a;border-radius:10px;padding:12px;border:1px solid #302860}
.stat-label{font-size:11px;color:#7a6eb4;margin-bottom:4px}
.stat-val{font-size:22px;font-weight:600}
.btn-pdf{display:block;width:100%;background:#2a1e5a;color:#c8b4ff;border:1px solid #5a3eb4;border-radius:10px;padding:12px;font-size:15px;font-weight:600;text-align:center;text-decoration:none;margin-bottom:16px}
.list{display:flex;flex-direction:column;gap:8px}
.item{background:#1e1c3a;border-radius:10px;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;border:1px solid #302860}
.item-left{display:flex;align-items:center;gap:10px}
.item-num{font-size:12px;color:#5a5480;width:24px}
.item-val{font-size:20px;font-weight:700}
.item-val.Epic{color:#78b4ff}.item-val.High{color:#64dc96}.item-val.Mid{color:#ffc850}.item-val.Low{color:#ff6464}
.badge{font-size:11px;padding:3px 9px;border-radius:6px;font-weight:600}
.badge.Epic{background:#0e2040;color:#78b4ff}.badge.High{background:#0e2818;color:#64dc96}.badge.Mid{background:#2a2010;color:#ffc850}.badge.Low{background:#2a1010;color:#ff6464}
.item-time{font-size:11px;color:#5a5480}
.empty{text-align:center;padding:40px;color:#5a5480;font-size:14px}
</style>
</head>
<body>
<h1>🦸 Super Hero Odds Bot</h1>
<div class="sub">football.com/ng — Live odds recorder</div>
<div class="status" id="status">Loading...</div>
<div class="stats">
  <div class="stat"><div class="stat-label">Rounds</div><div class="stat-val" id="s-total">—</div></div>
  <div class="stat"><div class="stat-label">Average</div><div class="stat-val" id="s-avg">—</div></div>
  <div class="stat"><div class="stat-label">Highest</div><div class="stat-val" style="color:#64dc96" id="s-high">—</div></div>
  <div class="stat"><div class="stat-label">Lowest</div><div class="stat-val" style="color:#ff6464" id="s-low">—</div></div>
</div>
<a class="btn-pdf" href="/export-pdf">⬇ Download PDF Report</a>
<div class="list" id="list"><div class="empty">Waiting for first odds...</div></div>
<script>
async function refresh(){
  try{
    const d=await(await fetch('/api/odds')).json();
    document.getElementById('status').textContent='Status: '+d.status+'  |  Uptime: '+Math.floor(d.uptime/60)+'m';
    document.getElementById('s-total').textContent=d.total+'/50';
    document.getElementById('s-avg').textContent=d.avg?d.avg+'x':'—';
    document.getElementById('s-high').textContent=d.highest?d.highest+'x':'—';
    document.getElementById('s-low').textContent=d.lowest?d.lowest+'x':'—';
    const list=document.getElementById('list');
    if(!d.odds.length){list.innerHTML='<div class="empty">Waiting for first odds...</div>';return;}
    list.innerHTML=d.odds.map((o,i)=>\`
      <div class="item">
        <div class="item-left">
          <span class="item-num">\${i+1}</span>
          <span class="item-val \${o.tier}">\${o.val.toFixed(2)}x</span>
          <span class="badge \${o.tier}">\${o.tier}</span>
        </div>
        <span class="item-time">\${new Date(o.timestamp).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
      </div>
    \`).join('');
  }catch(e){}
}
refresh();
setInterval(refresh,4000);
</script>
</body>
</html>`);
});

// ─── START ────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  log(`Dashboard running on port ${PORT}`);
  startScraper().catch(err => log('Scraper error: ' + err.message));
});
