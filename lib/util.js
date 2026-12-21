const { Redis } = require("@upstash/redis");
const c = require("crypto");

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN,
});

const hm = (s) => c.createHmac("sha256", process.env.AUTH_SECRET || "").update(s).digest("base64url");

// 로그인 토큰 발급 (30일). uid = "이름(소문자):생년월일 해시"
const mk = (uid) => {
  const p = Buffer.from(JSON.stringify({ u: uid, e: Date.now() + 30 * 864e5 })).toString("base64url");
  return p + "." + hm(p);
};

// 요청의 토큰을 검증해서 uid를 돌려줌 (가입 기록이 없으면 null)
const who = async (req) => {
  try {
    if (!process.env.AUTH_SECRET) return null;
    const t = (req.headers.authorization || "").replace(/^Bearer /, "");
    const [p, s] = t.split(".");
    if (!p || !s) return null;
    const a = Buffer.from(s), b = Buffer.from(hm(p));
    if (a.length !== b.length || !c.timingSafeEqual(a, b)) return null;
    const d = JSON.parse(Buffer.from(p, "base64url").toString());
    if (!(d.e > Date.now())) return null;
    const usr = await redis.get("user:" + d.u);
    return usr ? { uid: d.u, name: usr.name } : null;
  } catch (e) {
    return null;
  }
};

const body = (req) => (typeof req.body === "string" ? JSON.parse(req.body) : req.body || {});

// 처음 한 번만 쓰이는 기본 미션 (이후에는 관리자 화면에서 추가/삭제)
const DEFAULT_MISSIONS = [
  {
    "id": "r10",
    "k": "탐색",
    "t": "기관 라운딩 참여하기",
    "d": "[Lv.1 필수] 기관 곳곳을 둘러보며 공간과 분위기를 익혀요.",
    "p": 20,
    "lv": 1
  },
  {
    "id": "r11",
    "k": "탐색",
    "t": "기관에 대해서 질문하기",
    "d": "[Lv.1 필수] 직원이나 회원 누구나에게 기관에 대해 궁금한 점을 물어보세요.",
    "p": 20,
    "lv": 1
  },
  {
    "id": "r12",
    "k": "소통",
    "t": "회원 한 명과 대화하기",
    "d": "[Lv.1 필수] 반갑게 인사를 건네고 오늘 기분이나 취미를 물어보세요!",
    "p": 20,
    "lv": 1
  },
  {
    "id": "r20",
    "k": "소통",
    "t": "회원 두 명과 대화하기",
    "d": "[Lv.2 필수] 서로 다른 회원 두 명과 이야기를 나눠 보세요.",
    "p": 20,
    "lv": 2
  },
  {
    "id": "r21",
    "k": "생활",
    "t": "새벗테리아 이용해보기",
    "d": "[Lv.2 필수] 새벗테리아를 직접 이용해 보세요.",
    "p": 20,
    "lv": 2
  },
  {
    "id": "r22",
    "k": "참여",
    "t": "업무 3개 이상 해보기",
    "d": "[Lv.2 필수] 오늘 맡은 업무를 3개 이상 해 보세요.",
    "p": 20,
    "lv": 2
  },
  {
    "id": "r30",
    "k": "소통",
    "t": "회원 3명 이름 외우기",
    "d": "[Lv.3 필수] 회원 세 명의 이름을 기억하고 불러 주세요.",
    "p": 20,
    "lv": 3
  },
  {
    "id": "r31",
    "k": "참여",
    "t": "새로운 업무 2개 이상 해보기",
    "d": "[Lv.3 필수] 처음 해보는 업무에 2개 이상 도전해 보세요.",
    "p": 20,
    "lv": 3
  },
  {
    "id": "r32",
    "k": "탐색",
    "t": "업무하면서 모르는 점 질문해보기",
    "d": "[Lv.3 필수] 업무 중 모르는 점은 망설이지 말고 물어보세요.",
    "p": 20,
    "lv": 3
  }
];

const getMissions = async () => {
  let m = await redis.get("missions");
  if (!Array.isArray(m)) {
    await redis.set("missions", DEFAULT_MISSIONS, { nx: true });
    m = (await redis.get("missions")) || DEFAULT_MISSIONS;
  }
  return m;
};

module.exports = { redis, hm, mk, who, body, getMissions };
