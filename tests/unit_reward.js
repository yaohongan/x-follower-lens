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
// ---- 本期收益预估 ----
const dk = (ms) => new Date(ms).toISOString().slice(0, 10);
// 加入前:奖励累计每天 +7500,同一天蓝 V 曝光 10000 → 合格比例 0.75
const preDays = {}; const preDaily = {}; let cum = 300000;
for (let k = 30; k >= 1; k--) { const d = dk(now - k * D); cum += 7500; preDays[d] = { v: cum, at: 1 }; preDaily[d] = { t: 20000, v: 10000 }; }
const qr = P.qualRatio({ days: preDays }, { days: preDaily });
check("合格比例:从加入前的数据测出 0.75,样本 29 天", qr.measured && Math.abs(qr.f - 0.75) < 1e-9 && qr.n === 29, qr);
check("合格比例:数据不够(少于 4 天)就按 70% 假设并标明没测到", (() => { const r = P.qualRatio({ days: {} }, { days: {} }); return !r.measured && r.f === 0.7; })());
const mk = (payments, extraDaily) => ({ rec: { state: "joined", stateAt: now, at: 0, days: preDays, joined: { total: 0, next: "2026-12-18", payments: payments || [], at: now } }, daily: { at: now, days: Object.assign({}, preDaily, extraDaily || {}) } });
const m0 = mk([]);
const f0 = P.incomeForecast(m0.rec, m0.daily, now);
check("第一笔发放前:模式 prior,把握「低」,单价按社区 0.55/0.79/1.27 每千次 × 合格比例", f0.mode === "prior" && f0.confidence === "低" && Math.abs(f0.per.mid - 0.79 / 1000 * 0.75) < 1e-12 && Math.abs(f0.per.low - 0.55 / 1000 * 0.75) < 1e-12, f0);
check("整期蓝 V 曝光预计 = 日均 10000 × 14 = 140000;区间 low < mid < high", Math.abs(f0.vFull - 140000) < 1e-6 && f0.full.low < f0.full.mid && f0.full.mid < f0.full.high, f0.full);
check("中位金额 = 140000 × 0.79/1000 × 0.75 ≈ $82.95", Math.abs(f0.full.mid - 140000 * 0.79 / 1000 * 0.75) < 1e-6, f0.full);
check("门槛反推:按中位单价,整期需要 30 ÷ (0.79/1000 × 0.75) ≈ 50633 蓝 V 曝光;预计是它的 2.8 倍 → 大概率过线", Math.abs(f0.needV - 30 / (0.79 / 1000 * 0.75)) < 1e-6 && f0.coverage > 2.5 && f0.verdict === "likely", f0);
const lowDaily = {}; for (let k = 1; k <= 9; k++) lowDaily[dk(now - k * D)] = { t: 800, v: 300 };
const m1 = mk([], lowDaily), f1 = P.incomeForecast(m1.rec, m1.daily, now);
check("曝光很低:整期最高也不到 $30 → 「大概率不够」", f1.verdict === "unlikely" && f1.full.high < 30, f1.full);
// 有一笔发放:12/4 发 $42.50,那一期(11/20~12/3)蓝 V 曝光 14 × 10000
const m2 = mk([{ d: "2026-12-04", a: 42.5 }]), f2 = P.incomeForecast(m2.rec, m2.daily, now);
check("有一笔发放:改用真实单价 42.5 ÷ 140000,模式 calibrated、把握「中」,区间 ±50%", f2.mode === "calibrated" && f2.confidence === "中" && Math.abs(f2.per.mid - 42.5 / 140000) < 1e-12 && Math.abs(f2.per.low - f2.per.mid * 0.5) < 1e-12 && Math.abs(f2.per.high - f2.per.mid * 1.5) < 1e-12, f2.per);
check("真实单价下整期预计 ≈ 140000 × 42.5/140000 = $42.5", Math.abs(f2.full.mid - 42.5) < 1e-6, f2.full);
const older = {}; for (let k = 31; k <= 50; k++) older[dk(now - k * D)] = { t: 20000, v: 10000 };   // 再往前的每日曝光(第一笔发放那一期要用)
const m3 = mk([{ d: "2026-11-20", a: 30 }, { d: "2026-12-04", a: 60 }], older), f3 = P.incomeForecast(m3.rec, m3.daily, now);
check("两笔发放:区间按两笔的真实波动(最小 / 最大),单价中位", f3.mode === "calibrated" && f3.payN === 2 && Math.abs(f3.per.low - 30 / 140000) < 1e-12 && Math.abs(f3.per.high - 60 / 140000) < 1e-12, f3.per);
check("那一期的每日曝光记得不全:不用它校准,退回社区区间", (() => { const m = mk([{ d: "2026-12-04", a: 42.5 }]); m.daily.days = { [dk(now - D)]: { t: 1, v: 1 } }; const f = P.incomeForecast(m.rec, m.daily, now); return f.mode === "none" || f.mode === "prior"; })());
const snap = P.snapshotForecast(m0.rec, m0.daily, {}, now);
check("快照:按发放日存一份预估(区间 + 模式 + 第几天)", snap && snap["2026-12-18"] && snap["2026-12-18"].mode === "prior" && snap["2026-12-18"].dayIdx === 9, snap);
check("快照:数据没变就不重复写", P.snapshotForecast(m0.rec, m0.daily, snap, now) === null);
const rv = P.forecastReview([{ d: "2026-12-18", a: 70 }], snap);
check("发放后对比:估 $83、实际 $70 → 偏差 -16%、在区间内", rv.length === 1 && rv[0].inRange && Math.abs(rv[0].err - (70 - snap["2026-12-18"].mid) / snap["2026-12-18"].mid) < 1e-9, rv);
check("发放日期差 2 天以内算同一期;没有对应快照就不对比", P.forecastReview([{ d: "2026-12-20", a: 70 }], snap).length === 1 && P.forecastReview([{ d: "2027-03-01", a: 70 }], snap).length === 0);
console.log(ok ? "ALL PASS" : "SOME FAIL"); process.exit(ok ? 0 : 1);
