const { Redis } = require("@upstash/redis");
const c = require("crypto");

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN,
});

const sign = (p) => c.createHmac("sha256", process.env.AUTH_SECRET || "").update(p).digest("base64url");

// 로그인 토큰 발급 (30일)
const mk = (u) => {
  const p = Buffer.from(JSON.stringify({ u, e: Date.now() + 30 * 864e5 })).toString("base64url");
  return p + "." + sign(p);
};

// 요청의 토큰을 검증해서 아이디(소문자)를 돌려줌
const who = (req) => {
  try {
    if (!process.env.AUTH_SECRET) return null;
    const t = (req.headers.authorization || "").replace(/^Bearer /, "");
    const [p, s] = t.split(".");
    if (!p || !s) return null;
    const a = Buffer.from(s), b = Buffer.from(sign(p));
    if (a.length !== b.length || !c.timingSafeEqual(a, b)) return null;
    const d = JSON.parse(Buffer.from(p, "base64url").toString());
    return d.e > Date.now() ? d.u : null;
  } catch (e) {
    return null;
  }
};

module.exports = { redis, mk, who };
