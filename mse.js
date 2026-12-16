// Vercel serverless function.
//  /api/mse?market=1   -> барлық акцияның соңғы ~35 күндік бағасы (mse.mn/en/trade_history/КҮН беттерінен)
//  /api/mse?id=563     -> компания беті: баға, тарих, қаржылық есеп
const HEAD = { "User-Agent": "Mozilla/5.0 (compatible; AkshaDapter/1.0)", "Accept-Language": "en" };
const num = (s) => (s == null ? null : parseFloat(String(s).replace(/,/g, "")));

function parseDay(html) {
  const ids = {};
  let m;
  const ar = /href="[^"]*company\/(\d+)[^"]*"[^>]*>\s*([A-Z][A-Z0-9]{1,5})\s*</g;
  while ((m = ar.exec(html))) ids[m[2]] = m[1];
  const txt = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
  const rows = {};
  const rr = /(?:^| )([A-Z][A-Z0-9]{1,5}) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) (-?[\d,.]+) (-?[\d.]+)% ([\d,]+) ([\d,]+)/g;
  while ((m = rr.exec(txt))) rows[m[1]] = [num(m[2]), num(m[3]), num(m[4]), num(m[5]), num(m[6]), num(m[9]), num(m[10])];
  return { rows, ids };
}

async function market() {
  const days = [];
  const now = Date.now() + 8 * 3600e3; // Ұланбатыр UTC+8
  for (let i = 0; i < 35; i++) {
    const d = new Date(now - i * 864e5);
    const w = d.getUTCDay();
    if (w > 0 && w < 6) days.push(d.toISOString().slice(0, 10));
  }
  const out = {}, ids = {};
  for (let i = 0; i < days.length; i += 8) {
    await Promise.all(
      days.slice(i, i + 8).map(async (dt) => {
        try {
          const r = await fetch("https://mse.mn/en/trade_history/" + dt, { headers: HEAD });
          if (!r.ok) return;
          const p = parseDay(await r.text());
          if (Object.keys(p.rows).length) out[dt] = p.rows;
          Object.assign(ids, p.ids);
        } catch (e) {}
      })
    );
  }
  return { ts: Date.now(), days: out, ids, source: "mse.mn" };
}

async function company(id) {
  const r = await fetch("https://mse.mn/en/company/" + id, { headers: HEAD });
  if (!r.ok) throw new Error("MSE жауабы: " + r.status);
  const html = await r.text();
  const txt = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ");
  const flat = txt.replace(/\s+/g, " ");
  const g = (re, src) => { const m = (src || txt).match(re); const v = m ? num(m[1]) : null; return Number.isFinite(v) ? v : null; };
  const seen = {};
  const rowRe = /(?:^| )(\d+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,]+) ([\d,]+) (\d{4}-\d{2}-\d{2})/g;
  let m;
  while ((m = rowRe.exec(flat))) seen[m[8]] = [m[8], num(m[5]), num(m[6])];
  const hist = Object.values(seen).filter((x) => x[1] > 0).sort((a, b) => a[0].localeCompare(b[0])).slice(-400);
  let fund = null;
  for (const c of txt.split(/Balance sheet/i).slice(1)) {
    const ta = g(/Total assets\s*([-\d,.]+)/i, c);
    if (ta && ta > 0) {
      fund = {
        assets: ta,
        liabilities: g(/Total liabilities\s*([-\d,.]+)/i, c),
        equity: g(/Total owner`?s equity\s*([-\d,.]+)/i, c),
        netIncome: g(/Net income\s*([-\d,.]+)/i, c),
        dividend: g(/Dividend \/common\/\s*([-\d,.]+)/i, c),
      };
      break;
    }
  }
  const r52 = txt.match(/52 weeks data:\s*([\d,.]+)\s*-\s*([\d,.]+)/i);
  const out = {
    id,
    price: g(/Closing price:\s*([\d,.]+)/i) || g(/Previous closing price:\s*([\d,.]+)/i) || (hist.length ? hist[hist.length - 1][1] : null),
    prev: g(/Previous closing price:\s*([\d,.]+)/i),
    shares: g(/Outstanding shares:\s*([\d,.]+)/i),
    low52: r52 ? num(r52[1]) : null,
    high52: r52 ? num(r52[2]) : null,
    hist, fund, ts: Date.now(),
  };
  if (out.price == null) throw new Error("Бағаны оқи алмады");
  return out;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.query && req.query.market) {
      const j = await market();
      if (!Object.keys(j.days).length) return res.status(502).json({ error: "MSE бетінен деректі оқи алмады" });
      res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=1800");
      return res.status(200).json(j);
    }
    const id = String((req.query && req.query.id) || "").replace(/\D/g, "");
    if (!id) return res.status(400).json({ error: "market=1 немесе id керек" });
    const j = await company(id);
    res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json(j);
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
};
