// 奖励相关纯函数的单元测试(不开浏览器,几毫秒跑完):node tests/unit_reward.js
const P = require("../parse.js");
let ok = true;
const check = (n, c, e) => { if (!c) ok = false; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(e))); };
const D = 864e5, now = Date.parse("2026-12-12T10:00:00Z");
// ---- 日期 / 页面解析 ----
check("日期:英文 / ISO / 中文 / 美式都认", ["Dec 18, 2026", "2026-12-18", "2026年12月18日", "12/18/2026"].every((s) => P.parseDateText(s) === "2026-12-18"));
check("日期:乱写的返回 null", P.parseDateText("下次") === null && P.parseDateText("2026-13-40") === null);
const real = ["原创内容奖励", "收益发放如何运作", "收益每两周结算一次。最低发放金额为 $30。收益不累计至下期。", "$0.00", "累计收益发放", "付款", "下次发放日期", "Dec 18, 2026"];
const pj = P.parseJoinedPage(real);
check("已启用页(你的真实页面):累计 $0、下次发放 12/18、没有付款记录", pj && pj.total === 0 && pj.next === "2026-12-18" && pj.payments.length === 0, pj);
const withPay = P.parseJoinedPage(["$73.60", "累计收益发放", "付款", "Dec 4, 2026", "$42.50", "Nov 20, 2026", "$31.10", "下次发放日期", "Dec 18, 2026"]);
check("有付款记录:金额和日期配对,按日期排序,不把「下次发放日期」当成付款", withPay && withPay.payments.length === 2 && withPay.payments[0].d === "2026-11-20" && withPay.payments[0].a === 31.1 && withPay.payments[1].a === 42.5 && withPay.next === "2026-12-18", withPay);
check("英文页面也认(Total payouts / Next payout date)", (P.parseJoinedPage(["$5.00", "Total payouts", "Payments", "Next payout date", "Dec 18, 2026"]) || {}).next === "2026-12-18");
check("没加入时的页面(累计曝光数)不会被当成已启用", P.parseJoinedPage(["过去 90 天内,累积至少 50 万次", "373.1K", "回复不计入曝光"]) === null);
// ---- 刷新节奏 ----
const joined = (over) => Object.assign({ state: "joined", stateAt: now - 3600e3, at: 0, days: {}, joined: { total: 0, next: "2026-12-18", payments: [], at: now - 3600e3 } }, over || {});
const fresh = { at: now - 3600e3, days: {} };
check("已启用、发放日没到:奖励页和账号分析页都不用去开", P.autoNeed(joined(), fresh, now).length === 0, P.autoNeed(joined(), fresh, now));
check("已启用:账号分析页超过 3 天没读,才去读(其它不读)", JSON.stringify(P.autoNeed(joined(), { at: now - 4 * D, days: {} }, now)) === '["daily"]');
const after = Date.parse("2026-12-18T09:00:00Z");
check("发放日过了、上次读是发放日之前:去读一次奖励页", P.autoNeed(joined({ stateAt: Date.parse("2026-12-12T00:00:00Z") }), { at: after - 3600e3, days: {} }, after).includes("reward"));
check("发放日过了、已经读过一次但 X 还没改日期:一天内不再读", !P.autoNeed(joined({ stateAt: after - 3600e3 }), { at: after - 3600e3, days: {} }, after).includes("reward"));
check("同样的情况,过了一天再试一次", P.autoNeed(joined({ stateAt: after - 3600e3 }), { at: after, days: {} }, after + 25 * 3600e3).includes("reward"));
check("还没达标的账号:照旧每天读(前一天的累计没记就读)", P.autoNeed({ v: 1, at: now, days: {} }, { at: now, days: {} }, now).includes("reward"));
// ---- 发放周期 ----
const daily = {}; for (let k = 1; k <= 40; k++) daily[new Date(now - k * D).toISOString().slice(0, 10)] = { t: 4000, v: 2000 };
const ps0 = P.payoutSummary(joined(), { at: now, days: daily }, now);
check("本期:12/18 发放 → 本期从 12/4 开始,今天(12/12)是第 9 天,还有 6 天", ps0.dayIdx === 9 && ps0.daysLeft === 6 && ps0.period === 14, ps0);
check("本期蓝 V 曝光 = 12/4 到 12/11 共 8 天 × 2000", ps0.sumV === 16000 && ps0.known === 8 && ps0.expected === 8, ps0);
check("没有付款记录:不折算美元(不乱估)", ps0.est === null && ps0.projected === null && !ps0.below);
const ps1 = P.payoutSummary(joined({ joined: { total: 42.5, next: "2026-12-18", payments: [{ d: "2026-12-04", a: 42.5 }], at: now } }), { at: now, days: daily }, now);
check("有上次发放:按「42.5 美元 ÷ 那一期蓝 V 曝光 28000」折算,本期目前约 $34,整期约 $59.5", Math.abs(ps1.est - 42.5 / 28000 * 16000) < 1e-6 && Math.abs(ps1.projected - 42.5 / 28000 * 2000 * 14) < 1e-6 && !ps1.below, ps1);
const poor = {}; for (let k = 1; k <= 40; k++) poor[new Date(now - k * D).toISOString().slice(0, 10)] = { t: 4000, v: k >= 9 ? 2000 : 300 };
const ps2 = P.payoutSummary(joined({ joined: { total: 42.5, next: "2026-12-18", payments: [{ d: "2026-12-04", a: 42.5 }], at: now } }), { at: now, days: poor }, now);
check("本期曝光掉得很低:预计整期不到 $30 → 提醒「不发放」", ps2.below === true, ps2);
check("上一期的每日曝光记得不全:不折算", P.payoutSummary(joined({ joined: { total: 42.5, next: "2026-12-18", payments: [{ d: "2026-12-04", a: 42.5 }], at: now } }), { at: now, days: { "2026-12-10": { t: 1, v: 1 } } }, now).rate === null);
check("rewardSummary:已启用的状态优先,不再是「待审核」", P.rewardSummary(joined({ state: "joined", v: 494600, at: now - 9 * D }), null, now).phase === "joined");
check("rewardSummary:之后又读到新的累计数(比已启用状态更新),就回到进度状态", P.rewardSummary(joined({ v: 1000, at: now + 1 }), null, now).phase === "progress");
console.log(ok ? "ALL PASS" : "SOME FAIL"); process.exit(ok ? 0 : 1);
