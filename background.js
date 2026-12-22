// 每天自动更新「原创奖励累计」和「账号分析每日曝光」:
// 插件自己不发任何请求。做法是在后台悄悄打开 X 的这两个页面(不抢焦点),让 X 页面自己加载数据,
// 内容脚本读完(和你手动打开时读的是同一份)就通知这里,马上把标签页关掉。每个页面最多等 30 秒。
// 触发:① 你打开 x.com 的任何页面时,内容脚本发现"该有的数据还没记"会来叫这里;② 浏览器开着时,后台每 30 分钟自己查一次(不用你打开 X)。
// 都受频率限制:每天最多 4 次、两次至少隔 30 分钟。v0.28 起默认开。
importScripts("parse.js", "store.js");
const P = self.FollowerLensParse;
const URLS = {
  reward: "https://x.com/i/jf/creators/original_content_rewards?fl_auto=1",
  daily: "https://x.com/i/account_analytics?fl_auto=1",
};
const WAIT_MS = 30000, MIN_GAP = 30 * 60e3, MAX_TRIES = 4;
const tabs = new Map();          // tabId -> { kind, done, timer }
let running = false;

function finish(id) {
  const s = tabs.get(id);
  if (!s) return;
  clearTimeout(s.timer);
  tabs.delete(id);
  chrome.tabs.remove(id, () => void chrome.runtime.lastError);
  s.done();
}

function openAndWait(kind) {
  return new Promise((done) => {
    chrome.tabs.create({ url: URLS[kind], active: false }, (tab) => {
      if (chrome.runtime.lastError || !tab) { done(); return; }
      tabs.set(tab.id, { kind, done, timer: setTimeout(() => finish(tab.id), WAIT_MS) });
    });
  });
}

async function run(need) {
  if (running) return;
  running = true;
  try { for (const kind of need) if (URLS[kind]) await openAndWait(kind); }
  finally { running = false; }
}

let lastManual = 0;
chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  // 大数据仓库(IndexedDB)的读写
  if (m && typeof m.type === "string" && m.type.startsWith("db-")) {
    self.FollowerLensStore.handle(m).then((r) => sendResponse(r), () => sendResponse(null));
    return true;
  }
  // 弹窗里点「刷新」:马上去读一次(不占每天 4 次的自动额度;2 分钟内只认一次,防止连点)
  if (m && m.type === "fl-refresh" && !sender.tab) {
    if (running || Date.now() - lastManual < 120000) return;
    lastManual = Date.now();
    run(["reward", "daily"]);
    return;
  }
  if (!m || !sender.tab) return;
  if (m.type === "fl-captured") {                       // 内容脚本已经把数据存好了
    for (const [id, s] of tabs) if (id === sender.tab.id && s.kind === m.kind) setTimeout(() => finish(id), 800);
    return;
  }
  if (m.type === "fl-auto" && Array.isArray(m.need) && m.need.length) tryAuto(m.need);
});

function tryAuto(need) {
  chrome.storage.local.get(["fl_auto", "fl_settings", "fl_reward"], (o) => {
    const urgent = P.autoUrgent(o.fl_reward, Date.now());
    const s = P.mergeSettings(o.fl_settings);
    if (s.rewardAuto !== true || s.rewardCard === false || s.enabled === false) return;
    const day = new Date().toISOString().slice(0, 10), a = o.fl_auto && o.fl_auto.day === day ? o.fl_auto : { day, tries: 0, last: 0 };
    // 发放窗口内(盯着页面等「下次发放日期」更新):每天最多 14 次、间隔 90 分钟;平时每天最多 4 次、间隔 30 分钟
    if (running || a.tries >= (urgent ? 14 : MAX_TRIES) || Date.now() - a.last < (urgent ? 90 * 60e3 : MIN_GAP)) return;
    a.tries++; a.last = Date.now();
    chrome.storage.local.set({ fl_auto: a }, () => run(need.filter((k) => k === "reward" || k === "daily")));
  });
}

// 后台定时检查:不用打开 X 也会每天自己读一次
function checkDue() {
  chrome.storage.local.get(["fl_reward", "fl_daily", "fl_fc", "fl_settings"], (o) => {
    const snap = P.snapshotForecast(o.fl_reward, o.fl_daily, o.fl_fc, Date.now(), { userRate: Number(P.mergeSettings(o.fl_settings).rewardRate) || 0 });   // 每次定时检查顺手存一份本期收益预估快照(发放后对比用)
    if (snap) chrome.storage.local.set({ fl_fc: snap });
    const need = P.autoNeed(o.fl_reward, o.fl_daily, Date.now());
    if (need.length) tryAuto(need);
  });
}
// 只在还没有这个定时器时才建:后台脚本每次被唤醒都会重跑这里,直接 create 会把下次触发时间一直往后推
chrome.alarms.get("fl-auto", (a) => { if (!a) chrome.alarms.create("fl-auto", { delayInMinutes: 1, periodInMinutes: 30 }); });
chrome.alarms.onAlarm.addListener((al) => { if (al.name === "fl-auto") checkDue(); });

// v0.28 起默认开:老用户以前存过「关」(当时的默认值),升级时打开一次;之后你自己再关,就不会被改回来
function migrate28(cb) {
  chrome.storage.local.get(["fl_settings", "fl_mig28"], (o) => {
    if (o.fl_mig28) { if (cb) cb(); return; }
    const patch = { fl_mig28: 1 };
    if (o.fl_settings && o.fl_settings.rewardAuto === false) patch.fl_settings = Object.assign({}, o.fl_settings, { rewardAuto: true });
    chrome.storage.local.set(patch, () => { if (cb) cb(); });
  });
}
// 扩展刷新或更新后,Chrome 不会给已经打开的 X 页面补装新脚本:旧脚本失联后页面上什么都没了,
// 站内跳转(点通知、加载新帖)也不会重新装,只有整页刷新才回来。这里主动补装。
async function reinject(reason) {
  if (reason !== "install" && reason !== "update") return;
  const manifest = chrome.runtime.getManifest();
  const main = manifest.content_scripts.find((c) => c.world === "MAIN");
  const page = manifest.content_scripts.find((c) => c.world !== "MAIN");
  for (const tab of await chrome.tabs.query({ url: page.matches })) {
    if (tab.discarded) continue;   // 休眠的标签点开时本来就会整页加载
    const target = { tabId: tab.id };
    const skip = () => {};
    // 抓数脚本在页面主世界,更新时它还在,再装一遍会重复挂钩;只有第一次安装时页面里才没有它
    if (reason === "install") chrome.scripting.executeScript({ target, files: main.js, world: "MAIN" }).catch(skip);
    chrome.scripting.insertCSS({ target, files: page.css }).then(() => chrome.scripting.executeScript({ target, files: page.js })).catch(skip);
  }
}
chrome.runtime.onInstalled.addListener((details) => { migrate28(); self.FollowerLensStore.migrate(); reinject(details.reason).catch(() => {}); });

chrome.tabs.onRemoved.addListener((id) => { if (tabs.has(id)) finish(id); });
