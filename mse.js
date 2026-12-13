// Vercel serverless: /api/mse?id=510
// mse.mn/en/company/ID бетінен: баға, күнделікті тарих, соңғы қаржылық есеп (таза пайда, міндеттеме, дивиденд...)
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
    const flat = txt.replace(/\s+/g, " ");
    const num = (s) => (s == null ? null : parseFloat(String(s).replace(/,/g, "")));
    const g = (re, src) => { const m = (src || txt).match(re); const v = m ? num(m[1]) : null; return Number.isFinite(v) ? v : null; };

    // --- күнделікті тарих: № High Low Open Close Volume Value Date
    const rowRe = /(?:^| )(\d+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,.]+) ([\d,]+) ([\d,]+) (\d{4}-\d{2}-\d{2})/g;
    const seen = {};
    let m;
    while ((m = rowRe.exec(flat))) {
      const d = m[8];
      seen[d] = [d, num(m[5]), num(m[6])]; // [күні, жабылу бағасы, көлем]
    }
    const hist = Object.values(seen).filter((x) => x[1] > 0).sort((a, b) => a[0].localeCompare(b[0])).slice(-400);

    // --- қаржылық есеп блоктары (жаңадан ескіге деп есептейміз); бірінші толтырылған блокты аламыз
    let fund = null;
    const chunks = txt.split(/Balance sheet/i).slice(1);
    for (const c of chunks) {
      const ta = g(/Total assets\s*([-\d,.]+)/i, c);
      if (ta && ta > 0) {
        fund = {
          assets: ta,
          liabilities: g(/Total liabilities\s*([-\d,.]+)/i, c),
          equity: g(/Total owner`?s equity\s*([-\d,.]+)/i, c),
          revenue: g(/Income from Opertaions\s*([-\d,.]+)/i, c),
          preTax: g(/Pre-tax profit\s*([-\d,.]+)/i, c),
          netIncome: g(/Net income\s*([-\d,.]+)/i, c),
          dividend: g(/Dividend \/common\/\s*([-\d,.]+)/i, c),
          bookValue: g(/Book value per share\s*([-\d,.]+)/i, c),
          note: "Сайттағы соңғы толтырылған есеп (кезеңін mse.mn-нан тексеріңіз)",
        };
        break;
      }
    }
    const r52 = txt.match(/52 weeks data:\s*([\d,.]+)\s*-\s*([\d,.]+)/i);
    const out = {
      id,
      price: g(/Closing price:\s*([\d,.]+)/i) || (hist.length ? hist[hist.length - 1][1] : null),
      prev: g(/Previous closing price:\s*([\d,.]+)/i),
      volume: g(/Trade volume:\s*([\d,.]+)/i),
      marketCap: g(/Market Cap:\s*([\d,.]+)/i),
      shares: g(/Outstanding shares:\s*([\d,.]+)/i),
      low52: r52 ? num(r52[1]) : null,
      high52: r52 ? num(r52[2]) : null,
      isin: (txt.match(/ISIN:\s*([A-Z0-9]{12})/) || [])[1] || null,
      hist, fund,
      ts: Date.now(),
      source: "mse.mn",
    };
    if (out.price == null) return res.status(502).json({ error: "Бағаны оқи алмады (бет құрылымы өзгерген болуы мүмкін)" });
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ error: "MSE-ге қосыла алмады" });
  }
};
