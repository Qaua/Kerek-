// Vercel serverless: POST /api/ask  { question, context, lang }
// Vercel -> Settings -> Environment Variables: ANTHROPIC_API_KEY
const hits = {};
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST керек" });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: "ANTHROPIC_API_KEY орнатылмаған" });
  const origin = req.headers.origin || req.headers.referer || "";
  if (origin && !origin.includes(req.headers.host)) return res.status(403).json({ error: "Рұқсат жоқ" });
  const ip = String(req.headers["x-forwarded-for"] || "x").split(",")[0];
  const now = Date.now();
  hits[ip] = (hits[ip] || []).filter((t) => now - t < 600000);
  if (hits[ip].length >= 20) return res.status(429).json({ error: "Тым көп сұрау. 10 минуттан кейін қайталаңыз." });
  hits[ip].push(now);
  const { question, context, lang } = req.body || {};
  if (!question || String(question).length > 600) return res.status(400).json({ error: "Сұрақ қате" });
  const ctx = JSON.stringify(context || {}).slice(0, 12000);
  const system =
    "Сен жеке қаржы көмекшісісің (қазақша немесе моңғолша, пайдаланушы тіліне қарай: " + (lang === "mn" ? "моңғол" : "қазақ") + "). " +
    "ЕРЕЖЕ: 1) Тек CONTEXT ішіндегі сандарды қолдан, жаңа баға/дерек ойлап таппа. 2) Есептеуді қадам-қадам көрсет (формула + сан). " +
    "3) Табыс кепілін бермe; тәуекел, белгісіздік және балама жолды ата. 4) Акция/инвестиция бойынша нақты 'сатып ал' деме, тек талдау бер. " +
    "5) Жауап қысқа: 6–10 жол, нақты қадамдар. 6) Деректер жетпесе, не керегін айт.";
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 900,
        system,
        messages: [{ role: "user", content: "CONTEXT:\n" + ctx + "\n\nСҰРАҚ: " + question }],
      }),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: (j.error && j.error.message) || "AI қатесі" });
    const answer = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    return res.status(200).json({ answer });
  } catch (e) {
    return res.status(500).json({ error: "AI-ге қосыла алмады" });
  }
};
