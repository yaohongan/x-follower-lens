// 用户数据的新旧格式:注册时间旧叫 created_at(字符串),改版后叫 created_at_ms(毫秒,且只在个人主页的数据里)
const assert = require("assert");
const P = require("../parse.js");
const rd = (core, extra) => P.extract({ u: Object.assign({ __typename: "User", rest_id: "1", core: Object.assign({ screen_name: "x", name: "x" }, core), relationship_counts: { followers: 5, following: 1 } }, extra) }).users[0];
assert.strictEqual(rd({ created_at_ms: 1688169600000 }).createdAt, "2023-07-01T00:00:00.000Z", "新格式:毫秒");
assert.strictEqual(rd({ created_at: "Mon Jan 01 00:00:00 +0000 2016" }).createdAt, "Mon Jan 01 00:00:00 +0000 2016", "旧格式:字符串");
assert.strictEqual(rd({}).createdAt, null, "两种都没有:null,不是 1970 年");
console.log("PASS unit_user");

// 低粉爆款:5000 粉以内、7 天内、≥1 万次且 ≥ 粉丝数 5 倍
const now = Date.parse("2026-12-22T12:00:00Z"), at = (h) => new Date(now - h * 3600e3).toISOString();
const hit = (views, f, h) => P.lowFanHit({ views, createdAt: at(h) }, f, now);
assert.strictEqual(hit(31600, 3000, 5) > 10, true);
assert.strictEqual(hit(9999, 100, 5), null, "不到 1 万次");
assert.strictEqual(hit(20000, 4500, 5), null, "不到 5 倍");
assert.strictEqual(hit(500000, 6000, 5), null, "超过 5000 粉");
assert.strictEqual(hit(31600, 3000, 170), null, "超过 7 天");
assert.strictEqual(hit(31600, undefined, 5), null, "不知道粉丝数");
assert.strictEqual(Math.floor(hit(121000, 1643, 72)), 73, "三天前爆的也要标");
console.log("PASS unit lowFanHit");
