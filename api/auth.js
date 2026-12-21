const { redis, hm, mk, body } = require("../lib/util");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") return res.status(405).json({ error: "잘못된 요청이에요" });
    if (!process.env.AUTH_SECRET)
      return res.status(500).json({ error: "서버에 AUTH_SECRET 환경 변수가 없어요" });
    const b = body(req);
    const name = String(b.username || "").trim();
    const birth = String(b.birth || "");
    if (!/^[A-Za-z0-9가-힣_]{2,12}$/.test(name))
      return res.status(400).json({ error: "이름은 2~12자의 한글·영문·숫자·_ 만 쓸 수 있어요" });
    const mm = +birth.slice(2, 4), dd = +birth.slice(4, 6);
    if (!/^\d{6}$/.test(birth) || mm < 1 || mm > 12 || dd < 1 || dd > 31)
      return res.status(400).json({ error: "생년월일 6자리를 확인해 주세요 (예: 050312)" });

    const u = name.toLowerCase();
    // 같은 이름이라도 생년월일이 다르면 다른 계정
    const uid = u + ":" + hm("b:" + u + ":" + birth).slice(0, 12);
    const key = "user:" + uid;

    if (b.action === "signup") {
      const ok = await redis.set(key, { name }, { nx: true });
      if (!ok) return res.status(409).json({ error: "같은 이름과 생년월일로 이미 가입했어요. 로그인해 주세요" });
      return res.status(200).json({ token: mk(uid), name, id: uid });
    }

    if (b.action === "login") {
      const fk = "fail:" + u;
      if ((Number(await redis.get(fk)) || 0) >= 10)
        return res.status(429).json({ error: "시도가 너무 많아요. 10분 뒤에 다시 해 주세요" });
      const d = await redis.get(key);
      if (!d) {
        await redis.incr(fk);
        await redis.expire(fk, 600);
        return res.status(401).json({ error: "이름 또는 생년월일이 맞지 않아요" });
      }
      await redis.del(fk);
      return res.status(200).json({ token: mk(uid), name: d.name, id: uid });
    }
    return res.status(400).json({ error: "잘못된 요청이에요" });
  } catch (e) {
    return res.status(500).json({ error: "서버 오류가 났어요" });
  }
};
