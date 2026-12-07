const { redis, who } = require("../lib/util");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const u = who(req);

    // 랭킹: 레벨 우선, 같으면 누적 점수 순
    if (req.query && req.query.rank) {
      const z = await redis.zrange("rank", 0, 19, { rev: true, withScores: true });
      const rows = [];
      for (let i = 0; i < z.length; i += 2) {
        const sc = Number(z[i + 1]);
        rows.push({ n: String(z[i]), lv: Math.floor(sc / 1e6), sum: sc % 1e6 });
      }
      let me = null;
      if (u) {
        const d = await redis.get("user:" + u);
        if (d) me = await redis.zrevrank("rank", d.name);
      }
      return res.status(200).json({ rows, me });
    }

    if (!u) return res.status(401).json({ error: "login" });
    const sk = "state:" + u;

    if (req.method === "GET") {
      return res.status(200).json({ state: (await redis.get(sk)) || null });
    }

    if (req.method === "PUT") {
      const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const s = b.state;
      if (!s || typeof s !== "object" || JSON.stringify(s).length > 200000)
        return res.status(400).json({ error: "bad state" });
      const lv = Math.max(1, Math.min(999, Math.floor(Number(s.lv) || 1)));
      const sum = Math.max(0, Math.min(999999, Math.floor(Number(s.sum) || 0)));
      await redis.set(sk, s);
      const d = await redis.get("user:" + u);
      if (d) await redis.zadd("rank", { score: lv * 1e6 + sum, member: d.name });
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server error" });
  }
};
