// 用户数据的新旧格式:注册时间旧叫 created_at(字符串),改版后叫 created_at_ms(毫秒,且只在个人主页的数据里)
const assert = require("assert");
const P = require("../parse.js");
const rd = (core, extra) => P.extract({ u: Object.assign({ __typename: "User", rest_id: "1", core: Object.assign({ screen_name: "x", name: "x" }, core), relationship_counts: { followers: 5, following: 1 } }, extra) }).users[0];
assert.strictEqual(rd({ created_at_ms: 1688169600000 }).createdAt, "2023-07-01T00:00:00.000Z", "新格式:毫秒");
assert.strictEqual(rd({ created_at: "Mon Jan 01 00:00:00 +0000 2016" }).createdAt, "Mon Jan 01 00:00:00 +0000 2016", "旧格式:字符串");
assert.strictEqual(rd({}).createdAt, null, "两种都没有:null,不是 1970 年");
console.log("PASS unit_user");

// 潜力标:被看次数 ÷ 粉丝数(不到 1000 按 1000),按发出多久打折
const now = Date.parse("2026-12-22T12:00:00Z"), at = (h) => new Date(now - h * 3600e3).toISOString();
const pot = (views, f, h, more) => P.potentialOf(Object.assign({ views, likes: views / 100, createdAt: at(h) }, more), f, now, "5000");
assert.strictEqual(pot(80000, 3000, 5).tier, 3); assert.strictEqual(pot(80000, 3000, 5).hot, true);
assert.strictEqual(pot(8000, 21, 5).tier, 2, "粉丝按 1000 起算"); assert.strictEqual(pot(8000, 21, 5).hot, false);
assert.strictEqual(pot(80000, 3000, 100).hot, false, "超过 3 天");
assert.strictEqual(pot(80000, 3000, 5, { replyTo: "1" }).hot, false, "回复不算");
assert.strictEqual(pot(90000, 3000, 5, { likes: 20 }).ad, true, "点赞率太低");
assert.strictEqual(pot(80000, 3000, 5, { promoted: true }).ad, true);
assert.strictEqual(pot(80000, undefined, 5), null, "不知道粉丝数");
assert.strictEqual(P.extract({ promotedOn: true, t: { __typename: "Tweet", rest_id: "9", legacy: { favorite_count: 1 }, core: { user_results: { result: { __typename: "User", core: { screen_name: "a" }, relationship_counts: { followers: 1 } } } } } }).tweets[0].promoted, undefined, "布尔开关不算广告");
assert.strictEqual(pot(900, 3000, 5), null, "不到 1 倍不显示");
assert.strictEqual(pot(60000, 90000, 5, { likes: 20 }).ad, true, "不到 1 倍的投放照样提醒");
console.log("PASS unit potential");
