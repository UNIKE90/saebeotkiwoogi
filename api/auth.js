const c = require("crypto");
const { redis, mk } = require("../lib/util");

const hash = (pw, salt) => c.scryptSync(pw, salt, 32).toString("hex");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") return res.status(405).json({ error: "잘못된 요청이에요" });
    if (!process.env.AUTH_SECRET)
      return res.status(500).json({ error: "서버에 AUTH_SECRET 환경 변수가 없어요" });
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const name = String(b.username || "").trim();
    const pw = String(b.password || "");
    if (!/^[A-Za-z0-9가-힣_]{2,12}$/.test(name))
      return res.status(400).json({ error: "이름은 2~12자의 한글·영문·숫자·_ 만 쓸 수 있어요" });
    if (pw.length < 6 || pw.length > 64)
      return res.status(400).json({ error: "비밀번호는 6자 이상으로 해 주세요" });
    const u = name.toLowerCase();
    const key = "user:" + u;

    if (b.action === "signup") {
      const salt = c.randomBytes(16).toString("hex");
      const ok = await redis.set(key, { name, salt, hash: hash(pw, salt) }, { nx: true });
      if (!ok) return res.status(409).json({ error: "이미 쓰고 있는 이름이에요" });
      return res.status(200).json({ token: mk(u), name });
    }

    if (b.action === "login") {
      const fk = "fail:" + u;
      const f = Number(await redis.get(fk)) || 0;
      if (f >= 10) return res.status(429).json({ error: "시도가 너무 많아요. 10분 뒤에 다시 해 주세요" });
      const d = await redis.get(key);
      const ok = d && c.timingSafeEqual(Buffer.from(hash(pw, d.salt)), Buffer.from(d.hash));
      if (!ok) {
        await redis.incr(fk);
        await redis.expire(fk, 600);
        return res.status(401).json({ error: "이름 또는 비밀번호가 맞지 않아요" });
      }
      await redis.del(fk);
      return res.status(200).json({ token: mk(u), name: d.name });
    }
    return res.status(400).json({ error: "잘못된 요청이에요" });
  } catch (e) {
    return res.status(500).json({ error: "서버 오류가 났어요" });
  }
};
