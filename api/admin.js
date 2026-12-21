const c = require("crypto");
const { redis, body, getMissions } = require("../lib/util");

const CATS = ["소통", "생활", "탐색", "참여"];

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const key = process.env.ADMIN_KEY;
    if (!key) return res.status(500).json({ error: "서버에 ADMIN_KEY 환경 변수가 없어요" });
    if ((Number(await redis.get("afail")) || 0) >= 10)
      return res.status(429).json({ error: "시도가 너무 많아요. 10분 뒤에 다시 해 주세요" });
    const got = Buffer.from(String(req.headers["x-admin-key"] || "")), want = Buffer.from(key);
    if (got.length !== want.length || !c.timingSafeEqual(got, want)) {
      await redis.incr("afail");
      await redis.expire("afail", 600);
      return res.status(401).json({ error: "관리자 키가 맞지 않아요" });
    }
    await redis.del("afail");

    let list = await getMissions();
    const b = req.method === "POST" ? body(req) : {};
    const uidRe = /^[^:\s]+:[A-Za-z0-9_-]+$/;
    if (req.method === "POST") {
      if (b.action === "add") {
        const m = {
          id: "m" + Date.now().toString(36),
          k: String(b.k),
          t: String(b.t || "").trim().slice(0, 40),
          d: String(b.d || "").trim().slice(0, 120),
          p: Math.floor(Number(b.p)),
          lv: Math.floor(Number(b.lv)),
        };
        if (!CATS.includes(m.k) || !m.t || !(m.p >= 1 && m.p <= 100) || !(m.lv >= 1 && m.lv <= 141))
          return res.status(400).json({ error: "입력값을 확인해 주세요 (점수 1~100, 해금 레벨 1~141)" });
        list.push(m);
        await redis.set("missions", list);
      } else if (b.action === "del") {
        list = list.filter((x) => x.id !== b.id);
        await redis.set("missions", list);
      } else if (b.action === "give") {
        // 한 사람에게만 주는 미션
        const uid = String(b.uid || "");
        const g = {
          id: "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
          k: String(b.k),
          t: String(b.t || "").trim().slice(0, 40),
          d: "[개인 미션] " + (String(b.d || "").trim().slice(0, 100) || "관리자가 정해 준 미션이에요."),
          p: Math.floor(Number(b.p)),
        };
        if (!uidRe.test(uid) || !(await redis.get("user:" + uid))) return res.status(400).json({ error: "받을 사람을 골라 주세요" });
        if (!CATS.includes(g.k) || !g.t || !(g.p >= 1 && g.p <= 100))
          return res.status(400).json({ error: "입력값을 확인해 주세요 (점수 1~100)" });
        const cur = (await redis.get("assign:" + uid)) || [];
        if (cur.length >= 30) return res.status(400).json({ error: "한 사람에게 줄 수 있는 미션은 30개까지예요" });
        cur.push(g);
        await redis.set("assign:" + uid, cur);
      } else if (b.action === "ungive") {
        const uid = String(b.uid || "");
        if (!uidRe.test(uid)) return res.status(400).json({ error: "잘못된 요청이에요" });
        const cur = ((await redis.get("assign:" + uid)) || []).filter((x) => x.id !== b.id);
        await redis.set("assign:" + uid, cur);
      } else if (b.action === "deluser") {
        const id = String(b.id || "");
        if (!uidRe.test(id)) return res.status(400).json({ error: "잘못된 요청이에요" });
        await Promise.all([redis.del("state:" + id, "user:" + id, "dg:" + id, "assign:" + id), redis.zrem("rank", id), redis.hdel("rkm", id)]);
      } else return res.status(400).json({ error: "잘못된 요청이에요" });
    }

    const z = await redis.zrange("rank", 0, 199, { rev: true, withScores: true });
    const ids = [], sc = [];
    for (let i = 0; i < z.length; i += 2) { ids.push(String(z[i])); sc.push(Number(z[i + 1])); }
    const meta = ids.length ? (await redis.hmget("rkm", ...ids)) || {} : {};
    const users = ids.map((id, i) => {
      let m = meta[id] || {};
      if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { m = {}; } }
      return { id, n: m.n || "?", sc: sc[i] };
    });
    list.sort((a, b) => a.lv - b.lv);
    const q = String((req.query && req.query.uid) || b.uid || "");
    const gives = uidRe.test(q) ? (await redis.get("assign:" + q)) || [] : [];
    return res.status(200).json({ missions: list, users, gives });
  } catch (e) {
    return res.status(500).json({ error: "서버 오류가 났어요" });
  }
};
