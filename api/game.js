const { redis, who, body, getMissions } = require("../lib/util");

const DAILY = Number(process.env.DAILY_MAX) || 800; // 하루에 올릴 수 있는 점수 상한
const PER_SAVE = 400;                               // 한 번 저장에 늘 수 있는 점수 상한
const kst = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const int = (v) => Math.floor(Number(v) || 0);

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const me = await who(req);

    // 랭킹 (공개): 누적 점수 높은 순 상위 30명
    if (req.query && req.query.rank) {
      const z = await redis.zrange("rank", 0, 29, { rev: true, withScores: true });
      const ids = [], sc = [];
      for (let i = 0; i < z.length; i += 2) { ids.push(String(z[i])); sc.push(Number(z[i + 1])); }
      const meta = ids.length ? (await redis.hmget("rkm", ...ids)) || {} : {};
      const rows = ids.map((id, i) => {
        let m = meta[id] || {};
        if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { m = {}; } }
        return { id, n: m.n || "이름 없음", sc: sc[i], mo: m.mo || "", ms: m.ms || "", d: m.d || "" };
      });
      return res.status(200).json({ rows });
    }

    if (!me) return res.status(401).json({ error: "login" });
    const sk = "state:" + me.uid;

    // 개인에게 지정된 미션 (이미 끝나서 하루가 지난 것은 목록에서 정리)
    const mineOf = async (st) => {
      let mine = (await redis.get("assign:" + me.uid)) || [];
      if (st && st.dn && mine.length) {
        const keep = mine.filter((x) => !st.dn[x.id]);
        if (keep.length !== mine.length) { mine = keep; await redis.set("assign:" + me.uid, mine); }
      }
      return mine;
    };

    if (req.method === "GET" && req.query && req.query.m) {
      return res.status(200).json({ missions: await getMissions(), mine: await mineOf(await redis.get(sk)) });
    }

    if (req.method === "GET") {
      const st = (await redis.get(sk)) || null;
      return res.status(200).json({ state: st, missions: await getMissions(), mine: await mineOf(st) });
    }

    if (req.method === "PUT") {
      const s = body(req).state;
      if (!s || typeof s !== "object" || JSON.stringify(s).length > 400000)
        return res.status(400).json({ error: "bad state" });

      // 점수 조작 방지 (간단한 방식): 이전 저장값과 비교해 말이 안 되는 변화는 거절
      const old = await redis.get(sk);
      const o = { lv: old ? int(old.lv) : 1, sum: old ? int(old.sum) : 0, total: old ? int(old.total) : 0, pts: old ? int(old.pts) : 30 };
      const n = { lv: int(s.lv), sum: int(s.sum), total: int(s.total), pts: int(s.pts) };
      const dl = n.sum - o.sum, dlv = n.lv - o.lv, dt = n.total - o.total;
      let bad =
        n.lv < 1 || n.lv > 999 || n.sum < 0 || n.sum > 999999 || n.total < 0 || n.pts < 0 ||
        dl > PER_SAVE || dlv > 1 || dlv < -1 || dt > 60 ||
        n.pts > o.pts + 5 * Math.max(0, dt) + 10 * Math.max(0, dlv);
      const day = kst();
      let g = await redis.get("dg:" + me.uid);
      if (!g || g.d !== day) g = { d: day, g: 0 };
      if (!bad && dl > 0 && g.g + dl > DAILY) bad = true;
      if (bad) return res.status(409).json({ error: "reject", state: old || null });

      g.g = Math.max(0, g.g + dl);
      await redis.set("dg:" + me.uid, g, { ex: 172800 });
      s.lv = n.lv; s.sum = n.sum; s.total = n.total; s.pts = n.pts;
      await redis.set(sk, s);

      if (s.pick != null) {
        const f = s.feel && typeof s.feel === "object" ? s.feel : {};
        await redis.zadd("rank", { score: n.sum, member: me.uid });
        await redis.hset("rkm", {
          [me.uid]: { n: me.name, mo: String(f.e || "").slice(0, 4), ms: String(f.m || "").slice(0, 30), d: String(f.d || "").slice(0, 10) },
        });
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: "method" });
  } catch (e) {
    return res.status(500).json({ error: "server error" });
  }
};
