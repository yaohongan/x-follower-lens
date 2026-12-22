// 用户数据的新旧格式:注册时间旧叫 created_at(字符串),改版后叫 created_at_ms(毫秒,且只在个人主页的数据里)
const assert = require("assert");
const P = require("../parse.js");
const rd = (core, extra) => P.extract({ u: Object.assign({ __typename: "User", rest_id: "1", core: Object.assign({ screen_name: "x", name: "x" }, core), relationship_counts: { followers: 5, following: 1 } }, extra) }).users[0];
assert.strictEqual(rd({ created_at_ms: 1688169600000 }).createdAt, "2023-07-01T00:00:00.000Z", "新格式:毫秒");
assert.strictEqual(rd({ created_at: "Mon Jan 01 00:00:00 +0000 2016" }).createdAt, "Mon Jan 01 00:00:00 +0000 2016", "旧格式:字符串");
assert.strictEqual(rd({}).createdAt, null, "两种都没有:null,不是 1970 年");
console.log("PASS unit_user");
