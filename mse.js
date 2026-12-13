// Vercel serverless: /api/mse?id=510  -> MSE company page-аң бағасын оқиды (сервер жағынан, CORS жоқ)
module.exports = async (req, res) => {
  const id = String((req.query && req.query.id) || "").replace(/\D/g, "");
  if (!id) return res.status(400).json({ error: "id керек (mse.mn/en/company/ID)" });
  try {
    const r = await fetch("https://mse.mn/en/company/" + id, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AkshaDapter/1.0)", "Accept-Language": "en" },
    });
    if (!r.ok) return res.status(502).json({ error: "MSE жауабы: " + r.status });
    const html = await r.text();
    const txt = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&nbsp;/g, " ")
      .replace(/[ \t]+/g, " ");
    const num = (s) => (s == null ? null : parseFloat(String(s).replace(/,/g, "")));
    const g = (re) => { const m = txt.match(re); const v = m ? num(m[1]) : null; return Number.isFinite(v) ? v : null; };
    const r52 = txt.match(/52 weeks data:\s*([\d,.]+)\s*-\s*([\d,.]+)/i);
    const out = {
      id,
      price: g(/Closing price:\s*([\d,.]+)/i),
      prev: g(/Previous closing price:\s*([\d,.]+)/i),
      open: g(/Opening price:\s*([\d,.]+)/i),
      vwap: g(/VWAP:\s*([\d,.]+)/i),
      volume: g(/Trade volume:\s*([\d,.]+)/i),
      turnover: g(/Turnover:\s*([\d,.]+)/i),
      marketCap: g(/Market Cap:\s*([\d,.]+)/i),
      shares: g(/Outstanding shares:\s*([\d,.]+)/i),
      low52: r52 ? num(r52[1]) : null,
      high52: r52 ? num(r52[2]) : null,
      isin: (txt.match(/ISIN:\s*([A-Z0-9]{12})/) || [])[1] || null,
      ts: Date.now(),
      source: "mse.mn",
    };
    if (out.price == null && out.prev == null) return res.status(502).json({ error: "Бағаны оқи алмады (бет құрылымы өзгерген болуы мүмкін)" });
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ error: "MSE-ге қосыла алмады" });
  }
};
