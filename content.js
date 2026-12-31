(() => {
  // 同一个版本的脚本只跑一份(安装时补装可能和清单注入撞上);扩展刷新后旧的那份已经失联,新的照常接手
  if (window.__followerLensRunning && window.__followerLensRunning()) return;
  const P = window.FollowerLensParse;
  // 节奏系数:只有自动化测试的假页面会在 <html> 上打 data-fl-test-fast 标记,把自动加载、定时保存的等待缩到十分之一;真实的 X 页面没有这个标记
  const PACE = () => (document.documentElement.hasAttribute("data-fl-test-fast") ? 0.1 : 1);
  const SETTINGS_KEY = "fl_settings";
  const HIST_KEY = "fl_hist";
  const DOM_KEY = "fl_dom";
  const USERS_KEY = "fl_users", USERS_MAX = 2000;   // 见过的账号的几个公开数字(本地):X 刷新页面或不走接口时,靠它还能显示徽标
  const HIST_MAX_USERS = 3000;
  const HIST_MAX_POINTS = 24;
  const HIST_MIN_GAP = 6 * 3600e3;

  // ---------- 扩展被重新加载/更新后,旧页面里的内容脚本会变成"孤儿" ----------
  // 已经打开的 X 页面里,旧脚本还在跑,但它和扩展的连接已经断了:这时任何 chrome.* 调用都会抛 "Extension context invalidated"
  // (在 chrome://extensions 的错误页里一条接一条)。根因是孤儿脚本不知道自己已经死了,还在用定时器和事件继续调用 chrome.*。
  // 所以:统一的存活检查 + 死了就自己收拾干净(清掉画上去的东西、所有定时器和事件入口都不再动),新脚本会在新页面里接手
  // 扩展刷新/更新后,后台会把新脚本补装进这个页面:新的一来,先让还没走的旧脚本立刻收摊,免得它晚一步把新画的标清掉
  document.dispatchEvent(new Event("fl-takeover"));
  let dead = false;
  const alive = () => { try { return !!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };
  window.__followerLensRunning = () => !dead && alive();
  function die() {
    if (dead) return;
    dead = true;
    try { cleanup(); document.querySelectorAll("#fl-tip, #fl-hud").forEach((n) => n.remove()); delete document.documentElement.dataset.flPerf; } catch (_) {}
  }
  // 有时 chrome.runtime.id 还读得出来、但调用已经失效:所以也按错误信息认「死了」
  const deadErr = (e) => /context invalidated/i.test(String((e && (e.message || e.reason && e.reason.message)) || e || ""));
  document.addEventListener("fl-takeover", die);
  window.addEventListener("unhandledrejection", (e) => { if (deadErr(e.reason) || !alive()) { e.preventDefault(); die(); } });
  window.addEventListener("error", (e) => { if (deadErr(e.error || e.message)) { e.preventDefault(); die(); } });
  function every(fn, ms) {
    const id = setInterval(() => { if (dead || !alive()) { clearInterval(id); die(); return; } try { fn(); } catch (e) { if (deadErr(e) || !alive()) { clearInterval(id); die(); } else throw e; } }, ms);
    return id;
  }

  // 自我计时:插件自己累计占用了多少主线程时间(毫秒),写到 <html data-fl-perf>,方便排查"是不是插件拖慢了页面"
  const perf = { packets: 0, bytes: 0, handleMs: 0, renderMs: 0, renders: 0, mutMs: 0, mutCalls: 0, since: Date.now() };
  let perfShown = "";
  every(() => {
    const s = JSON.stringify({ ...perf, handleMs: Math.round(perf.handleMs), renderMs: Math.round(perf.renderMs), mutMs: Math.round(perf.mutMs), totalMs: Math.round(perf.handleMs + perf.renderMs + perf.mutMs) });
    if (s !== perfShown) { perfShown = s; document.documentElement.dataset.flPerf = s; }
  }, 2000);

  const users = new Map();      // handle -> user
  const tweetSeen = new Set();  // 去重,避免同一条推文重复累计
  const stats = new Map();      // handle -> { views, interactions }
  const authorTweets = new Map();  // 作者 -> Map(推文 id -> { id, views, createdAt, inter, text }),算"TA 平时的水平"和推文复盘用
  const tweetInfo = new Map();  // 推文 id -> { views, createdAt, author }(浏览量取最新一次)
  let settings = null;          // 读完存储后才渲染
  let settingsVer = 0;
  const domScores = new Map();   // handle -> { n: 命中总数, ts: 最后更新时间, s: { 方向key: 命中的推文条数 } }
  let domDirty = false;
  const userTs = new Map();     // handle -> 最后一次见到的时间(超过上限时丢最旧的)
  let usersDirty = false;
  let lastDataAt = 0;           // 这个页面最近一次从 X 的数据里解析出用户/推文的时间(给弹窗的「运行状态」用)
  const loadTs = Date.now();
  let histDirty = false;
  let msgCount = 0;
  const pending = [];           // 设置读完之前收到的数据包

  // ---------- 设置与历史 ----------
  const storage = (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) || null;

  function init() {
    if (!storage) { settings = P.mergeSettings(); flush(); return; }
    // 第一性原理:启动时只读马上要用的。粉丝/关注库最多 5MB、粉丝数历史约 2MB,在每个 x.com 页面都整份读出来再解析,
    // 会白白占主线程几百毫秒(量过:大库比空库首个徽标晚 ~280ms),而绝大多数页面根本用不到。
    // 所以:粉丝/关注库只在粉丝/关注页(或第一次需要时)才读;历史等页面空闲时再读。
    // v0.30 起:粉丝/关注库和粉丝数历史放在扩展自己的 IndexedDB(后台脚本管),按需按条读写,不再整份进出 chrome.storage
    storage.get([SETTINGS_KEY, DOM_KEY, USERS_KEY], (res) => {
      settings = P.mergeSettings(res && res[SETTINGS_KEY]);
      // 用上次见到的数据垫底(只补页面上还没拿到新数据的账号;新数据一到就覆盖)
      const su = (res && res[USERS_KEY]) || {};
      for (const h in su) {
        const r = su[h];
        if (!Array.isArray(r) || users.has(h)) continue;
        users.set(h, { handle: h, name: r[4] || "", bio: "", followers: r[0], following: r[1], tweets: null, createdAt: r[2] ? new Date(r[2]).toISOString() : null, avatar: "", followedBy: !!(r[3] & 1), iFollow: !!(r[3] & 2), st: r[5] || null, stale: true });
        userTs.set(h, r[6] || 0);
      }
      const saved = (res && res[DOM_KEY]) || {};
      for (const h in saved) domScores.set(h, { ts: saved[h][0], s: saved[h][1], n: Object.values(saved[h][1]).reduce((a, b) => a + b, 0) });
      applyDebug(); applyHtml();
      flush();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.fl_cleared) { histPending.clear(); histSent.clear(); histCache.clear(); userTs.clear(); usersDirty = false; scheduleRender(); }  // 弹窗里清除了记录。users 留在内存里给当前页面用:清掉 userTs 就不会再写回磁盘,徽标才能按清除后的状态重画
      if (changes[DOM_KEY] && changes[DOM_KEY].newValue === undefined) { domScores.clear(); scheduleRender(); }
      if (!changes[SETTINGS_KEY]) return;
      settings = P.mergeSettings(changes[SETTINGS_KEY].newValue);
      settingsVer++;
      applyDebug(); applyHtml();
      scheduleRender();
    });
  }

  // 把"隐藏别的插件的流速标"落到 <html> 的类上,由样式表生效(只在这条推文有我们的流速标时才隐藏)
  function applyHtml() {
    document.documentElement.classList.toggle("fl-hide-foreign", !!(settings && settings.enabled && settings.flow && settings.hideForeign));
    for (const s of ["l", "xl"]) document.documentElement.classList.toggle("fl-size-" + s, !!(settings && settings.flowSize === s));   // 流速标大小
  }

  function flush() {
    while (pending.length) queue.push(pending.shift());
    if (queue.length && !draining) { draining = true; setTimeout(drain, 0); }
    scheduleRender();
  }

  // ---- 和后台仓库(IndexedDB)通信 ----
  const dbCall = (m) => new Promise((res) => { try { chrome.runtime.sendMessage(m, (r) => { void chrome.runtime.lastError; res(r); }); } catch (_) { res(null); } });

  // ---- 回复复盘 ----
  const myReplyIds = new Set();    // 你近 14 天发出的回复 id(再刷到时更新浏览量)
  const replyViewQ = new Map();
  dbCall({ type: "db-reply-ids" }).then((ids) => { if (Array.isArray(ids)) ids.forEach((id) => myReplyIds.add(id)); });
  // 你发出了一条回复:记下回的是谁(之后再刷到这条回复时,会补上它被看了多少次)
  function noteMyTweet(json) {
    let tw = null;
    (function walk(n) { if (!n || typeof n !== "object" || tw) return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.__typename === "Tweet" && n.rest_id && n.legacy) { tw = n; return; } for (const k in n) walk(n[k]); })(json);
    const lg = tw && tw.legacy;
    if (!lg || !lg.in_reply_to_status_id_str) return;
    const parent = lg.in_reply_to_status_id_str, pinfo = tweetInfo.get(parent), pa = pinfo && users.get(pinfo.author);
    const rec = { id: tw.rest_id, parent, parentAuthor: String(lg.in_reply_to_screen_name || (pinfo && pinfo.author) || "").toLowerCase(), parentFollowers: pa ? pa.followers : 0,
      at: Date.now(), views: 0, text: String(lg.full_text || "").replace(/^(@\w+\s+)+/, "").slice(0, 40) };
    myReplyIds.add(rec.id);
    dbCall({ type: "db-reply-put", rec });
  }

  // ---- 粉丝数历史:新见到的点攒着,一两分钟交给后台一次(后台按账号逐条追加);悬停卡要用时再按账号去取 ----
  const histPending = new Map();   // 还没交给后台的点:handle -> [时间, 粉丝数]
  const histSent = new Map();      // 这个页面里已经交过的点(6 小时内同一个账号不再交)
  const histCache = new Map();     // 悬停卡要用的历史:handle -> 数组;null = 正在取
  let lastHistSave = 0;
  const HIST_SAVE_GAP = 15000;   // 每次只交新增的几个点,很便宜:攒十几秒就交,不指望关页面那一刻(那时发给后台的消息常常送不到)

  function recordHistory(u, now) {
    if (!settings.trackHistory) return;
    const p = histPending.get(u.handle) || histSent.get(u.handle);
    if (p && now - p[0] < HIST_MIN_GAP) return;
    histPending.set(u.handle, [now, u.followers]);
    histDirty = true;
  }
  function flushHist() {
    histDirty = false; lastHistSave = Date.now();
    if (!histPending.size) return;
    const points = [];
    for (const [h, p] of histPending) {
      points.push([h, p[0], p[1]]);
      histSent.set(h, p);
      const c = histCache.get(h);
      if (c) { const last = c[c.length - 1]; if (!last || p[0] - last[0] >= HIST_MIN_GAP) c.push(p); }
    }
    histPending.clear();
    dbCall({ type: "db-hist-append", points });
  }
  function histFor(handle) {
    if (histCache.has(handle)) return histCache.get(handle);
    histCache.set(handle, null);
    dbCall({ type: "db-hist-get", handles: [handle] }).then((r) => {
      histCache.set(handle, (r && r[handle]) || []);
      if (tipBadge && tipBadge.isConnected && tipBadge.dataset.flHandle === handle && tip && tip.style.display !== "none") showTip(tipBadge);   // 悬停卡还开着:补上「近 7 天变化」
    });
    return null;
  }

  let saveTimer = null;
  function doSave(force) {
    saveTimer = null;
    const out = {};
    if (histDirty && (force || Date.now() - lastHistSave >= HIST_SAVE_GAP * PACE())) {
      flushHist();
      if (replyViewQ.size) { dbCall({ type: "db-reply-views", list: [...replyViewQ].map(([id, views]) => ({ id, views })) }); replyViewQ.clear(); }
    }
    if (domDirty) {
      domDirty = false;
      const rows = [...domScores.entries()].sort((a, b) => b[1].ts - a[1].ts).slice(0, HIST_MAX_USERS);
      const obj = {};
      for (const [h, v] of rows) obj[h] = [v.ts, v.s];
      out[DOM_KEY] = obj;
    }
    if (usersDirty) {
      usersDirty = false;
      const rows = [...userTs.entries()].sort((a, b) => b[1] - a[1]).slice(0, USERS_MAX);
      const obj = {};
      for (const [h, ts] of rows) {
        const u = users.get(h);
        if (u && u.followers !== undefined) obj[h] = [u.followers, u.following, u.createdAt ? new Date(u.createdAt).getTime() || 0 : 0, (u.followedBy ? 1 : 0) | (u.iFollow ? 2 : 0), String(u.name || "").slice(0, 30), u.st || 0, ts];
      }
      out[USERS_KEY] = obj;
    }
    // 每个键单独存:chrome.storage 有总量上限(约 10MB),一个键存不进去不能连累其它键(比如历史记录)
    if (storage) for (const k of Object.keys(out)) { try { storage.set({ [k]: out[k] }, () => void chrome.runtime.lastError); } catch (_) {} }
    if (histDirty) scheduleSave();   // 历史还没到保存时间:过会儿再来
  }
  // 平时 20 秒才存一次(整份历史序列化不小,滚动时别频繁存);页面切到后台或关闭时立刻存,不丢数据
  function scheduleSave() {
    if (!storage || saveTimer) return;
    saveTimer = setTimeout(doSave, 20000 * PACE());
  }
  function flushSave() {
    if (saveTimer) { clearTimeout(saveTimer); doSave(true); }
    else if (histDirty || usersDirty) doSave(true);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) flushSave(); });
  window.addEventListener("pagehide", flushSave);

  // ---------- 数据包处理 ----------
  // 数据包排队,分片处理:每次最多占 12ms 就让出主线程(不卡页面),但不等"空闲"
  // (空闲回调在页面刚打开最忙的时候会被饿很久,标就出来得慢)
  const queue = [];
  let draining = false;
  function drain() {
    if (dead || !alive()) { queue.length = 0; draining = false; die(); return; }
    const t0 = performance.now();
    do { const q = queue.shift(); handleMessage(q.body, q.op); } while (queue.length && performance.now() - t0 < 12);
    scheduleRender();
    if (queue.length) setTimeout(drain, 0); else draining = false;
  }
  function enqueue(body, op) {
    // 总开关关着:数据包直接丢掉,不解析、不记录历史、不排队。这样关掉总开关就能干净地对比"有没有这个插件"
    if (!settings.enabled) return;
    queue.push({ body, op });
    if (!draining) { draining = true; setTimeout(drain, 0); }
  }

  const seenSeq = new Set();
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "follower-lens") return;
    if (dead || !alive()) { die(); return; }
    if (e.data.seq) { if (seenSeq.has(e.data.seq)) return; seenSeq.add(e.data.seq); }   // 补发的和现场收到的是同一包时只算一次
    msgCount++;
    if (e.data.dx) { noteDx(e.data.dx); return; }
    if (e.data.ao) { noteAO(e.data.ao); return; }
    if (!settings) { pending.push({ body: e.data.body, op: e.data.op }); return; }
    enqueue(e.data.body, e.data.op);
  });
  window.postMessage({ source: "follower-lens-replay" }, "*");   // 把装上之前页面已经收到的数据要过来

  // ---------- 原创内容奖励:进度记录 + 原始响应(实验) ----------
  // 奖励页上只有一个累计数(过去 90 天已验证首页曝光)。每次你打开那个页面,插件把它记下来(按天一条,只存本地),弹窗里用它画进度。
  // 另外在「奖励页」和「账号分析页」上,把和曝光有关的响应原样存下最近 10 条(隐去令牌),用来研究每日明细从哪里取;弹窗里「复制奖励页诊断」可以拿出来。
  const REDACT = /"([^"]*(?:token|csrf|auth|cookie|secret|password)[^"]*)"\s*:\s*"[^"]*"/gi;
  function noteDx(dx) {
    if (!settings || !settings.enabled || !settings.rewardCard || !storage || !dx || typeof dx.body !== "string") return;
    const body = dx.body.replace(REDACT, '"$1":"[已隐去]"');
    storage.get("fl_flowdiag").then((o) => {
      const arr = (o.fl_flowdiag || []).filter((x) => !(x.url === dx.url && x.len === dx.body.length));
      arr.push({ url: dx.url, status: dx.status, at: dx.at, page: location.pathname, len: dx.body.length, body });
      while (arr.length > 10 || arr.reduce((s, x) => s + x.body.length, 0) > 500000) arr.shift();
      storage.set({ fl_flowdiag: arr });
    }).catch(() => {});
  }
  // 账号分析页的每日曝光:合并进 fl_daily(按 UTC 日一条,最多 120 天)
  function noteAO(text) {
    if (!settings || !settings.enabled || !settings.rewardCard || !storage) return;
    let days = null;
    try { days = P.parseOverviewDaily(JSON.parse(text)); } catch (_) {}
    if (!days) return;
    storage.get("fl_daily").then((o) => {
      const rec = o.fl_daily || { days: {} };
      rec.days = Object.assign(rec.days || {}, days);
      rec.at = Date.now();
      const keys = Object.keys(rec.days).sort();
      while (keys.length > 120) delete rec.days[keys.shift()];
      storage.set({ fl_daily: rec }, () => tellDone("daily"));
    }).catch(() => {});
  }
  let rewardLast = { v: -1, at: 0 }, meLast = "";
  function captureReward() {
    if (!settings || !settings.enabled || !settings.rewardCard || !storage) return;
    const meH = XD.meHandle();
    if (meH && meH !== meLast) { meLast = meH; storage.set({ fl_me: meLast }); }
    if (!/^\/i\/jf\/creators\/original_content_rewards/.test(location.pathname)) return;
    const main = XD.primaryColumn();
    if (!main) return;
    // 真实页面上累计数(如 373.1K)是一个单独的 <p>,紧跟在「过去 90 天内…已验证首页时间线曝光」那段说明后面。
    // 所以不挑标签和字号:取说明之后第一个"整段就是一个数字"的叶子节点;数字要么带 K/M/万,要么 ≥1000;和目标(50 万)相同的跳过。
    const leaves = [...main.querySelectorAll("*")].filter((el) => !el.children.length);
    const ai = leaves.findIndex((el) => /90\s*天|90\s*days|已验证首页|home\s*timeline/i.test(el.textContent || ""));
    // 已加入计划后,页面是「累计收益发放 / 付款 / 下次发放日期」,不再有累计曝光数
    const joinedInfo = P.parseJoinedPage(leaves.map((el) => (el.textContent || "").trim()));
    if (joinedInfo) { noteRewardJoined(joinedInfo); return; }
    let best = null;
    for (let i = Math.max(ai + 1, 0); i < leaves.length && !best; i++) {
      const tx = (leaves[i].textContent || "").trim();
      if (tx.length > 9 || !/\d/.test(tx)) continue;
      const v = P.parseCount(tx);
      if (v === null || v === 500000 || (v < 1000 && !/[KkMm万wW]$/.test(tx))) continue;
      best = { v };
    }
    if (!best) {
      // 页面上没有累计数:可能是还没渲染完,也可能是已经达标(X 把页面换成了「让帖子开始为你赚取收益 / 申请加入 / 下一步」)
      const txt = main.innerText || "";
      if (ai < 0 && /申请审核中|账户审核|感谢提交|under review|in review/i.test(txt)) noteRewardState("pending");
      else if (ai < 0 && /让帖子开始为你赚取收益|申请加入原创内容奖励|start earning|apply to join|apply for/i.test(txt)) noteRewardState("eligible");
      return;
    }
    const now = Date.now();
    if (best.v === rewardLast.v && now - rewardLast.at < 30 * 60e3) return;
    rewardLast = { v: best.v, at: now };
    let target = 500000;
    const tm = /(\d[\d,]*)\s*万\s*次/.exec(main.innerText || "");
    if (tm) { const t = Number(tm[1].replace(/,/g, "")) * 1e4; if (t >= 100000 && t <= 1e8) target = t; }
    storage.get("fl_reward").then((o) => {
      const rec = o.fl_reward || { days: {} };
      rec.v = best.v; rec.at = now; rec.target = target;
      rec.days = rec.days || {};
      const dk = P.rewardDayFor(now);              // UTC 02:30 之前读到的是旧数,不写进每日历史
      if (dk) rec.days[dk] = { v: best.v, at: now };
      const keys = Object.keys(rec.days).sort();
      while (keys.length > 120) delete rec.days[keys.shift()];
      storage.set({ fl_reward: rec }, () => tellDone("reward"));
    }).catch(() => {});
  }
  let joinedLast = 0;
  function noteRewardJoined(info) {
    const now = Date.now();
    if (now - joinedLast < 10 * 60e3) { tellDone("reward"); return; }
    joinedLast = now;
    storage.get("fl_reward").then((o) => {
      const rec = o.fl_reward || { days: {} };
      const old = (rec.joined && rec.joined.payments) || [];
      const seen = new Set(), pays = [...old, ...info.payments].filter((p) => { const k = p.d + "|" + p.a; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-40);   // 付款记录只增不减
      rec.state = "joined"; rec.stateAt = now;
      rec.joined = { total: info.total, next: info.next, payments: pays, raw: info.raw && info.raw.length ? info.raw : undefined, at: now };
      storage.set({ fl_reward: rec }, () => tellDone("reward"));
    }).catch(() => {});
  }
  let stateLast = 0;
  function noteRewardState(state) {
    const now = Date.now();
    if (now - stateLast < 30 * 60e3) { tellDone("reward"); return; }
    stateLast = now;
    storage.get("fl_reward").then((o) => {
      const rec = o.fl_reward || { days: {} };
      rec.state = state; rec.stateAt = now;
      storage.set({ fl_reward: rec }, () => tellDone("reward"));
    }).catch(() => {});
  }
  every(captureReward, 3000);

  // 每天自动更新:今天该有的数据还没记,就请后台脚本去悄悄开页面(最多每 5 分钟问一次,真正的次数限制在后台)
  const AUTO_TAB = /[?&]fl_auto=1/.test(location.search);
  let autoAsk = 0;
  function maybeAutoFetch() {
    if (!settings || !settings.enabled || !settings.rewardCard || settings.rewardAuto !== true || !storage || AUTO_TAB) return;
    if (document.visibilityState !== "visible" || /^\/i\/(?:jf\/creators|account_analytics)/.test(location.pathname)) return;
    if (Date.now() - autoAsk < 5 * 60e3) return;
    autoAsk = Date.now();
    storage.get(["fl_reward", "fl_daily"]).then((o) => {
      const need = P.autoNeed(o.fl_reward, o.fl_daily, Date.now());
      if (need.length) { try { chrome.runtime.sendMessage({ type: "fl-auto", need }); } catch (_) {} }
    }).catch(() => {});
  }
  every(maybeAutoFetch, 20000);
  setTimeout(maybeAutoFetch, 4000);
  const tellDone = (kind) => { try { chrome.runtime.sendMessage({ type: "fl-captured", kind }); } catch (_) {} };

  function handleMessage(body, op) {
    const t0 = performance.now();
    perf.packets++; perf.bytes += body.length;
    try { handleMessageInner(body, op); } finally { perf.handleMs += performance.now() - t0; }
  }

  function handleMessageInner(body, op) {
    let json;
    try { json = JSON.parse(body); } catch (_) { return; }
    const { users: us, tweets } = P.extract(json);
    const now = Date.now();
    if (us.length || tweets.length) lastDataAt = now;
    if (op === "CreateTweet") noteMyTweet(json);
    for (const u of us) {
      const prev = users.get(u.handle);
      if (prev && !u.createdAt && prev.createdAt) u.createdAt = prev.createdAt;   // 时间线里的用户数据不带注册时间,别把个人主页上拿到的覆盖掉
      users.set(u.handle, u);
      userTs.set(u.handle, now); usersDirty = true;
      recordHistory(u, now);
    }
    for (const t of tweets) {
      // 记录观察历史(浏览量变了才追加),最多留 8 条,用来算趋势
      const prevInfo = tweetInfo.get(t.id);
      const obs = prevInfo ? prevInfo.obs : [];
      if (!obs.length || obs[obs.length - 1].views !== t.views) {
        obs.push({ views: t.views, at: Date.now() });
        if (obs.length > 8) obs.shift();
      }
      // promoted 一旦见过就记住:同一条推文从别的接口(主页、详情页)再拿到时不带广告标记,但播放量里照样有买来的那部分
      tweetInfo.set(t.id, { views: t.views, likes: t.likes, promoted: !!(t.promoted || (prevInfo && prevInfo.promoted)), createdAt: t.createdAt, author: t.author, obs, replies: t.replies, replyTo: t.replyTo,
        reposts: t.reposts, full: prevInfo && prevInfo.full && prevInfo.full.length > t.full.length ? prevInfo.full : t.full,
        tr: t.tr || (prevInfo && prevInfo.tr) || "", article: !!(t.article || (prevInfo && prevInfo.article)) });
      if (myReplyIds.has(t.id) && t.views > 0) { replyViewQ.set(t.id, t.views); histDirty = true; scheduleSave(); }   // 你自己的回复又刷到了:更新它被看了多少次
      let ai = authorTweets.get(t.author);
      if (!ai) authorTweets.set(t.author, (ai = new Map()));
      ai.set(t.id, { id: t.id, views: t.views, createdAt: t.createdAt, inter: t.interactions, text: t.text ? t.text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 48) : "" });
      if (tweetSeen.has(t.id)) continue;
      tweetSeen.add(t.id);
      if (t.text && settings.tags.domain) {
        const keys = P.tweetDomains(t.text, settings.customDomains);
        if (keys.length) {
          const d = domScores.get(t.author) || { n: 0, ts: 0, s: {} };
          for (const k of keys) d.s[k] = (d.s[k] || 0) + 1;
          d.n += keys.length; d.ts = Date.now();
          domScores.set(t.author, d); domDirty = true;
        }
      }
      const s = stats.get(t.author) || { views: 0, interactions: 0 };
      s.views += t.views;
      s.interactions += t.interactions;
      stats.set(t.author, s);
    }
    if (histDirty || domDirty || usersDirty) scheduleSave();
    pruneMemory();
  }

  // 刷一整天 X 也不能让内存一直涨:各个表超过上限就丢最老的(Map 按插入顺序)
  function pruneMemory() {
    const cap = (m, max, keep) => { if (m.size > max) { let n = m.size - keep; for (const k of m.keys()) { if (n-- <= 0) break; m.delete(k); } } };
    cap(tweetInfo, 30000, 20000);
    cap(users, 30000, 20000);
    cap(stats, 30000, 20000);
    if (tweetSeen.size > 60000) tweetSeen.clear();
    cap(authorTweets, 5000, 4000);
    for (const ai of authorTweets.values()) cap(ai, 600, 400);
  }

  // ---------- 渲染 ----------
  const XD = window.FollowerLensDom;
  const handleOf = (container) => XD.handleOf(container);

  function buildBadge(handle, compact) {
    const u = users.get(handle);
    if (!u) return null;
    const stat = stats.get(handle);
    const doms = settings.tags.domain ? P.pickDomains(u.bio, (domScores.get(handle) || {}).s, settings.customDomains) : [];
    const list = P.tags(u, stat, Date.now(), settings, { domain: doms[0] || null });

    const wrap = document.createElement("span");
    wrap.className = "fl-badge";
    wrap.dataset.flHandle = handle;
    // 徽标在名字链接里时,鼠标移上来不应触发 X 自己的资料悬浮卡:
    // 不让这些事件冒泡给 X(它靠这几个事件判断悬停),我们自己的详情卡直接监听徽标。
    for (const ev of ["mouseover", "mouseout", "pointerover", "pointerout", "mousemove", "pointermove"]) {
      wrap.addEventListener(ev, (e) => e.stopPropagation());
    }
    wrap.addEventListener("mouseenter", () => showTip(wrap));
    wrap.addEventListener("mouseleave", hideTip);

    const main = document.createElement("span");
    main.className = "fl-main" + (settings.tierColors ? " t" + P.tier(u.followers) : "");
    main.textContent = `${P.fmt(u.followers)} 粉丝`;
    wrap.append(main);
    const risk = P.statusOf(u).risk;
    if (risk >= 1) { const dot = document.createElement("span"); dot.className = "fl-dot r" + risk; dot.setAttribute("aria-hidden", "true"); wrap.append(dot); }

    if (settings.showRatio && u.following > 0) {
      const r = document.createElement("span");
      r.className = "fl-ratio";
      r.textContent = `比 ${P.fmtRatio(P.ratioOf(u))}`;
      wrap.append(r);
    }

    if (!compact) {
      for (const t of list.slice(0, settings.maxTags)) {
        const el = document.createElement("span");
        el.className = "fl-tag " + t.cls;
        el.textContent = t.text;
        if (t.dom) {
          el.dataset.dom = t.dom;
          // 自定义方向没有预设颜色:按名字算一个固定的色相(同一个名字永远同一个颜色)
          if (t.dom.startsWith("custom")) {
            let h = 0;
            for (const ch of t.text) h = (h * 31 + ch.charCodeAt(0)) % 360;
            el.style.background = `hsl(${h}, 62%, 40%)`;
            el.style.color = "#fff";
          }
        }
        wrap.append(el);
      }
    }
    return { wrap, list };
  }

  function sigOf(handle, compact) {
    const u = users.get(handle), s = stats.get(handle);
    const d = domScores.get(handle);
    const st = u.st;
    return [u.followers, s ? s.views : 0, u.followedBy, u.iFollow, settingsVer, compact ? 1 : 0, d ? d.n : 0, st ? [st.inter, st.wh ? 1 : 0, st.sens ? 1 : 0, st.blockedBy ? 1 : 0].join("") : ""].join("|");
  }

  // ----- 推文头部:行内 / 单独一行 / 自动 -----
  const placed = new WeakMap();   // User-Name 元素 -> { badge, line, sig }
  const flowTier = new WeakMap(); // article -> 这条推文的流速档位(-1 = 没有),给头像装饰用

  // 头部整行(名字区 + 其它插件的小标 + 菜单)。结构不符就返回 null,调用方退回行内。
  function headerRow(un) {
    const row = un.parentElement && un.parentElement.parentElement && un.parentElement.parentElement.parentElement;
    const host = row && row.parentElement;
    if (!row || !host) return null;
    const rs = getComputedStyle(row), hs = getComputedStyle(host);
    // 行里最后一项是「右边的菜单区」,我们的标插在它前面。它要是包着名字区,说明数过头了:
    // 新版详情页主帖的最外层是「头像 | 名字列」两栏,插进去会插到头像和名字中间,把名字挤到中间、标冲出正文栏
    if (rs.display === "flex" && rs.flexDirection === "row" && hs.flexDirection === "column" && !row.lastElementChild.contains(un)) return row;
    // 新版结构:名字区(头像+名字+@ID+时间)是头部整行的直接子元素,右边是「更多」菜单按钮。往上找 4 层内的"横向 flex 行,父级纵向 flex,行里有名字区之外的按钮"
    let e = un.parentElement;
    for (let i = 0; e && i < 4; i++, e = e.parentElement) {
      const hst = e.parentElement;
      if (!hst) return null;
      const a = getComputedStyle(e), b = getComputedStyle(hst);
      if (a.display === "flex" && a.flexDirection === "row" && b.flexDirection === "column" && !e.lastElementChild.contains(un) && [...e.querySelectorAll("button")].some((x) => !un.contains(x))) return e;
    }
    return null;
  }

  // 名字或 @ID 因为空间不够被省略(...)了吗
  function crowded(un, badge) {
    for (const n of un.querySelectorAll("*")) {
      if (n === badge || badge.contains(n)) continue;
      // 只有会裁掉内容的元素才算「放不下」:头像上的排名牌、特效圈本来就允许超出盒子,不裁任何字
      if (n.clientWidth > 0 && n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== "visible") return true;
    }
    // 只差零点几像素也会出省略号,而 scrollWidth / clientWidth 都是取整的,看不出来:设了省略号、宽度又刚好卡住的,量一下文字的实际宽度
    for (const n of un.querySelectorAll("*")) {
      if (n === badge || badge.contains(n) || !(n.clientWidth > 0) || n.scrollWidth < n.clientWidth || getComputedStyle(n).textOverflow !== "ellipsis") continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      if (r.getBoundingClientRect().width > n.getBoundingClientRect().width + 0.01) return true;
    }
    return false;
  }

  function placeBelow(un, badge) {
    const row = headerRow(un);
    if (!row) return null;
    const line = document.createElement("div");
    line.className = "fl-line";
    line.append(badge);
    row.after(line);
    // 新版结构里头像是头部那一行的一部分(40px 高,头部行只有 20px),这一行从头像下面开始会被头像盖住一截:量一下,避开头像
    try {
      const art = un.closest("article"), av = art && XD.avatarOf(art);
      if (av) {
        const a = av.el.getBoundingClientRect(), l = line.getBoundingClientRect();
        if (a.width > 0 && a.bottom > l.top + 1 && a.right > l.left && a.left < l.left + 40) line.style.marginLeft = Math.round(a.right - l.left + 12) + "px";
      }
    } catch (_) {}
    return line;
  }

  function decorateTweet(un) {
    const handle = handleOf(un);
    if (!handle || !users.has(handle)) return;
    const sig = sigOf(handle, false);
    const rec = placed.get(un);
    if (rec && rec.badge.isConnected && rec.sig === sig) return;
    if (rec) { rec.badge.remove(); if (rec.line) rec.line.remove(); }

    const built = buildBadge(handle, false);
    if (!built) return;
    let line = null;
    if (settings.layout === "below") {
      line = placeBelow(un, built.wrap);
      if (!line) un.append(built.wrap);
    } else {
      un.append(built.wrap);
      // 自动:放进去之后名字被挤省略了,就挪到下一行(只判断这一次,不来回挪)
      const art = un.closest("article");
      const corner = art && art.querySelector(".fl-flow-c");
      const hitsCorner = corner && built.wrap.getBoundingClientRect().right > corner.getBoundingClientRect().left && built.wrap.getBoundingClientRect().left < corner.getBoundingClientRect().right;
      if (settings.layout === "auto" && (crowded(un, built.wrap) || hitsCorner)) line = placeBelow(un, built.wrap);
    }
    placed.set(un, { badge: built.wrap, line, sig });
  }

  // ----- 关注 / 粉丝列表里的用户行 -----
  function decorateCell(cell, anchor) {
    const handle = handleOf(cell);
    if (!handle || !users.has(handle)) return;
    const compact = XD.inSidebar(cell);
    const sig = sigOf(handle, compact);
    const old = cell.querySelector(".fl-badge");
    if (old && old.dataset.flHandle === handle && old.dataset.flSig === sig) return;
    if (old) old.remove();
    const built = buildBadge(handle, compact);
    if (!built) return;
    built.wrap.dataset.flSig = sig;
    // 列表里 X 自己已经写了「关注了你」时,我们不再写一遍
    if ([...cell.querySelectorAll("span, div")].some((s) => !s.children.length && !s.closest(".fl-badge") && /^(关注了你|關注了你|Follows you)$/.test(s.textContent.trim()))) {
      built.wrap.querySelectorAll(".fl-tag").forEach((t) => { if (t.textContent === "关注了你") t.remove(); });
    }
    if (anchor) anchor.append(built.wrap);
    cell.classList.toggle("fl-dim", settings.dimLowQuality && P.shouldDim(built.list));
  }

  // ----- 推文流速:放在底部操作栏"浏览量"那一格的空位里,不占挤满的头部 -----
  function tweetIdOf(article) {
    // 推文自己的编号。认出了自己是哪条,就只用自己的数:接口里还没它的数据就什么都不显示,
    // 绝不退而去抓页面上别的 /status/ 链接(引用卡片里原帖的),不然 1320 次浏览的引用帖会标成原帖的 3 万
    const own = XD.ownStatusId(article);
    if (own) return tweetInfo.has(own) ? own : null;
    // 详情页的主帖:头部没有时间链接(时间挪到了正文下面,改版后有时连那个链接都没有)。地址栏里就是它的编号,作者对得上就用
    const pm = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(location.pathname);
    if (pm && tweetInfo.has(pm[2]) && !XD.inQuote(article) && isFocal(article)) {
      const un = XD.userName(article), h = un && XD.handleOf(un);
      if (h && tweetInfo.get(pm[2]).author === String(h).toLowerCase()) return pm[2];
    }
    // 下面只给旧版页面兜底(发布时间链接里有 <time>)
    for (const a of article.querySelectorAll('a[href*="/status/"]')) {
      if (XD.inQuote(a) || !a.querySelector("time")) continue;
      const m = a.getAttribute("href").match(/\/status\/(\d+)/);
      if (m) return tweetInfo.has(m[1]) ? m[1] : null;
    }
    return null;
  }

  // 详情页上认不出自己编号的那些推文里,只有第一条能算主帖;后面的(同作者的自回复等)认不出就不显示,不借主帖的数
  function isFocal(article) {
    for (const a of XD.tweets()) if (!XD.inQuote(a) && !XD.ownStatusId(a)) return a === article;
    return false;
  }

  // 别的插件的流速标。SoPilot 在时间线上是挂在 article 下的绝对定位浮层,在推文详情页上却是 position: static、
  // 直接嵌在标题行里,所以不能靠"绝对定位 + article 直接子元素"来找,要按它自己的标识找,不管它在哪。
  const FOREIGN_SEL = '[class*="sopilot-x-velocity-host"], [class*="xvm-badge"]';
  function findForeignChip(article) {
    const ar = article.getBoundingClientRect();
    for (const el of article.querySelectorAll(FOREIGN_SEL)) {
      if (isOurs(el)) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;                                 // display:none 的(没数据的推文)不算
      if (r.right <= ar.left || r.left >= ar.right || r.bottom <= ar.top || r.top >= ar.bottom) continue;   // 得真的落在这条推文范围内
      return el;
    }
    return null;
  }

  // 压在头部这一行右边的"别人的东西":别人的流速标 + 其它绝对定位的浮层。
  function headerOverlays(article, row) {
    const rowRect = row.getBoundingClientRect();
    const out = [];
    const foreign = findForeignChip(article);
    if (foreign) out.push(foreign);
    for (const el of article.children) {
      if (el.contains(row) || isOurs(el) || el === foreign || (foreign && el.contains(foreign))) continue;   // 自己的元素不算"别人的浮层"
      const pos = getComputedStyle(el).position;
      if (pos !== "absolute" && pos !== "fixed") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom <= rowRect.top || r.top >= rowRect.bottom) continue;
      if (r.right <= rowRect.left || r.left >= rowRect.right) continue;   // 横向也要真的压在这一行上
      out.push(el);
    }
    return out;
  }

  // 固定放头部时:让到浮层的左边,不盖也不被盖
  function avoidOverlays(chip, article, row, menu) {
    const menuLeft = menu.getBoundingClientRect().left;
    let gap = 8;
    for (const el of headerOverlays(article, row)) gap = Math.max(gap, menuLeft - el.getBoundingClientRect().left + 6);
    const v = Math.round(gap) + "px";
    if (chip.style.marginRight !== v) chip.style.marginRight = v;
  }

  // 页面底色:body 的背景;是透明的就看 html 的;还是透明就用白色。角落标要用它当底色才盖得住别人的标。
  function pageBg() {
    for (const el of [document.body, document.documentElement]) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && !/^rgba\(.*,\s*0\)$/.test(bg) && bg !== "transparent") return bg;
    }
    return "#fff";
  }



  // 图标单独包一层(动效要让图标单独抖动),其余是文字
  function setChip(chip, text, emoji) {
    chip.textContent = "";
    if (chip.classList.contains("fl-fx")) {      // 动效的渐变层(放在最底下,不挡文字)
      const bg = document.createElement("span");
      bg.className = "fl-fxbg";
      chip.append(bg);
    }
    const e = document.createElement("span");
    e.className = "fl-emo";
    e.textContent = emoji;
    chip.append(e, document.createTextNode(text.slice(emoji.length)));
  }
  const fmtAge = (h) => (h < 1 ? Math.round(h * 60) + " 分钟" : h < 48 ? h.toFixed(1) + " 小时" : Math.round(h / 24) + " 天");

  const flowRechecked = new WeakSet();   // 每条推文只在放好后复查一次位置
  const flowCardData = new WeakMap();    // article -> 悬停信息卡要用的数据(芯片和头像特效共用)

  // 从详细到简略的几档写法(d = 标上显示的内容:图标、档名、倍数文字)
  function flowLevels(place, d, arrow) {
    const full = `${d.emoji} ${d.name} ${d.text}${arrow}`;
    return place !== "b"
      ? [{ t: full }, { t: `${d.emoji} ${d.text}${arrow}` }, { t: `${d.emoji}${arrow}` }]
      : [{ t: `${d.emoji} ${d.text}${arrow}` }, { t: `${d.emoji}${arrow}` }, { t: d.emoji }];
  }

  // 悬停信息卡:鼠标放到流速标、头像上的小图标时,立刻显示这条推文的流速信息(不用等浏览器原生提示的 1 秒延迟)
  function flowCardHtml(d) {
    const { flow, trend, views, usual } = d;
    const MOOD = ["刚冒头", "有人在看", "势头不错", "正在升温", "全面爆发"];
    const rows = [];
    rows.push(["每分钟被看", `<b>${flow.rate / 60 >= 10 ? Math.round(flow.rate / 60) : (flow.rate / 60).toFixed(1)} 次</b>`]);
    rows.push(["累计被看", Number(views).toLocaleString() + " 次"]);
    rows.push(["已发出", fmtAge(flow.ageH)]);
    if (usual) {
      const x = views / usual.median;
      const t = x >= 10 ? Math.round(x) : x.toFixed(1).replace(/\.0$/, "");
      rows.push(["比 TA 平时", flow.ageH < 24 ? `<b>已是 ${t} 倍</b>(还在涨)` : `<b>${t} 倍</b>`]);
    }
    if (trend) rows.push(["近段走势", `约 ${(trend.recent / 60).toFixed(trend.recent >= 600 ? 0 : 1)} 次/分钟 ${trend.dir === "up" ? '<span class="up">↗ 越传越快</span>' : trend.dir === "down" ? '<span class="down">↘ 慢下来了</span>' : "和全程差不多"}`]);
    const scale = `<div class="fl-tip-r"><span>速度刻度</span><b style="font-weight:400;font-size:11.5px">🌱&lt;0.3 🍃&lt;1.5 🌊&lt;8 🔥&lt;40 🌋≥40(次/分钟)</b></div>`;
    const notes = [
      "速度 = 累计被看 ÷ 已发出的时长",
      usual ? `“TA 平时” = 这位作者发出一天以上的 ${usual.n} 条推文,浏览量的中位数` : "",
      flow.fresh ? "刚发出来,数字还会变" : flow.old ? "发出已久,这是整段时间的平均值" : "",
    ].filter(Boolean);
    return `<div class="fl-tip-h">${flow.emoji} ${flow.name} · ${MOOD[flow.tier] || ""}</div>` + rows.map(([k, v]) => `<div class="fl-tip-r"><span>${k}</span><b>${v}</b></div>`).join("") + scale + notes.map((n) => `<div class="fl-tip-n">${n}</div>`).join("");
  }

  // 悬停时才算"TA 平时的水平",平时不花时间
  function withUsual(d) {
    const ai = authorTweets.get(d.author);
    return { ...d, usual: ai ? P.usualViews([...ai.values()], d.id, Date.now()) : null };
  }

  function bindFlowHover(el, article) {
    if (el.dataset.flHover) return;
    el.dataset.flHover = "1";
    el.addEventListener("mouseenter", () => { const d = flowCardData.get(article); if (d && settings.hoverCard) placeTip(el, flowCardHtml(withUsual(d))); });
    el.addEventListener("mouseleave", hideTip);
  }

  // 贴靠:流速标放在头部时,让它的右边缘紧贴头部右边"看得见的"按钮(Grok、菜单、Boost),上下和这个按钮居中对齐。
  // 不依赖 X 的容器结构:直接量按钮的实际位置,再用相对偏移(position:relative; left / top)挪过去。相对偏移不影响布局。
  // 注意要跳过 visibility:hidden 的按钮:被我们隐藏的别家流速标仍然占着位置,不能拿它当对齐目标。
  // X 的头部按钮是陆续渲染出来的、评论区的节点还会被回收复用,所以不只放好后量几次:watchAlign 会盯着头部,变了就重新对齐。
  function snapRight(chip) {
    if (!chip || !chip.isConnected || chip.dataset.flPlace === "b") return;
    if (settings.flowPos === "header" && !settings.hideForeign) return;   // 这个模式要让到别家流速标的左边,由 avoidOverlays 负责
    const art = chip.closest("article");
    const un = art && XD.userName(art);
    if (!un) return;
    const ur = un.getBoundingClientRect(), cr = chip.getBoundingClientRect();
    // 潜力标挨在流速标左边:两个当成一组挪,"不压名字"按潜力标的左边缘算
    const prev = chip.classList.contains("fl-flow") ? chip.previousElementSibling : null;
    const pot = prev && prev.classList.contains("fl-pot") ? prev : null;
    const leftEdge = pot ? pot.getBoundingClientRect().left : cr.left;
    let L = Infinity, ref = null;
    // 链接也要让开:自己帖子右上角的「推广」是个链接不是按钮,只看按钮的话标会贴到更右边的按钮旁、正好压住它
    for (const b of art.querySelectorAll('button, [role="button"], a[href]')) {
      if (chip.contains(b) || b.contains(chip) || un.contains(b) || (pot && pot.contains(b))) continue;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || r.top < ur.top - 12 || r.top > ur.bottom + 4 || r.left <= ur.left + 60) continue;
      if (b.tagName === "A" && (r.top > ur.top + 24 || b.closest('[data-testid="tweetText"]'))) continue;   // 正文里的链接不算头部的东西
      if (r.left >= L) continue;
      const cs = getComputedStyle(b);
      if (cs.visibility === "hidden" || cs.opacity === "0" || cs.display === "none") continue;
      L = r.left; ref = r;
    }
    const syncPot = () => { if (pot && (pot.style.left !== chip.style.left || pot.style.top !== chip.style.top)) { pot.style.position = "relative"; pot.style.left = chip.style.left; pot.style.top = chip.style.top; } };
    if (L === Infinity) { syncPot(); return; }
    let dx = Math.round(L - 8 - cr.right);
    if (Math.abs(dx) <= 3 || dx > 900 || dx < -900) dx = 0;
    if (dx && leftEdge + dx < ur.right + 4) dx = Math.round(ur.right + 4 - leftEdge);   // 绝不压到名字
    if (Math.abs(dx) <= 3) dx = 0;
    let dy = Math.round(ref.top + ref.height / 2 - (cr.top + cr.height / 2));        // 和最近的可见按钮上下居中
    if (Math.abs(dy) <= 1 || Math.abs(dy) > 16) dy = 0;
    if (dx || dy) {
      chip.style.position = "relative";
      if (dx) chip.style.left = `${(parseFloat(chip.style.left) || 0) + dx}px`;
      if (dy) chip.style.top = `${(parseFloat(chip.style.top) || 0) + dy}px`;
    }
    syncPot();
    if (settings.debug) selfCheck(chip, art, un, ref);
  }

  // 自检(只在开了"调试条"时):对齐之后量一遍,左右应该是 8px、上下应该居中;还对不上就把头部结构摘要记下来,设置里可以复制发给我
  function selfCheck(chip, art, un, ref) {
    const c = chip.getBoundingClientRect(), gap = Math.round(ref.left - c.right), dyc = Math.round(ref.top + ref.height / 2 - (c.top + c.height / 2));
    if (Math.abs(gap - 8) <= 4 && Math.abs(dyc) <= 2) return;
    const row = headerRow(un);
    const sk = (e, d) => ({ t: e.tagName.toLowerCase() + (e.getAttribute("data-testid") ? "#" + e.getAttribute("data-testid") : "") + (e.getAttribute("role") ? "[" + e.getAttribute("role") + "]" : ""), r: [Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)], c: d > 0 ? [...e.children].slice(0, 8).map((k) => sk(k, d - 1)) : undefined });
    const rec = { at: new Date().toISOString(), path: location.pathname, gap, dy: dyc, chip: [Math.round(c.left), Math.round(c.top), Math.round(c.width), Math.round(c.height)], row: row ? sk(row, 3) : null };
    console.warn("[粉丝透镜] 位置对不上", rec);
    if (storage) storage.get("fl_diag").then((o) => storage.set({ fl_diag: [...(o.fl_diag || []), rec].slice(-10) }));
  }

  // 盯着头部:它的尺寸变了(按钮晚到、节点被回收重画、窗口变窄)就重新对齐。
  // 对齐只改 left/top(相对偏移),不改尺寸也不改子节点,所以不会触发自己
  const alignWatched = new WeakSet();
  const alignQueue = new Set();
  let alignRaf = 0;
  function queueAlign(art) {
    alignQueue.add(art);
    if (alignRaf) return;
    alignRaf = requestAnimationFrame(() => {
      alignRaf = 0;
      for (const a of alignQueue) { const c = a.isConnected && (a.querySelector(".fl-flow") || a.querySelector(".fl-pot")); if (c) snapRight(c); }
      alignQueue.clear();
    });
  }
  function watchAlign(art, row) {
    if (!row || alignWatched.has(row)) return;
    alignWatched.add(row);
    const ro = new ResizeObserver(() => queueAlign(art));
    ro.observe(row);
    if (row.lastElementChild) ro.observe(row.lastElementChild);
    new MutationObserver((ms) => { if (ms.some((m) => !(m.target.closest && m.target.closest(".fl-flow, .fl-pot")) && !(m.target.classList && (m.target.classList.contains("fl-flow") || m.target.classList.contains("fl-pot"))))) queueAlign(art); })
      .observe(row, { childList: true, subtree: true });
  }

  function decorateFlow(article) {
    const old = article.querySelector(".fl-flow");
    const id = tweetIdOf(article);
    const info = id && tweetInfo.get(id);
    const author = info && users.get(info.author);
    // 所有档位、所有年龄(1 分钟 ~ 30 天)的推文都显示,和别人的流速插件对齐;不再藏任何一档
    const flow = settings.flow && info ? P.flowOf(info, author ? author.followers : 0, Date.now(), settings.flowMode) : null;
    if (!flow) { flowTier.set(article, -1); if (old) old.remove(); flowCardData.delete(article); return; }

    const trend = flow.old ? null : P.trendOf(info.obs, flow.rate);
    const arrow = trend ? (trend.dir === "up" ? " ↗" : trend.dir === "down" ? " ↘" : "") : "";
    const disp = { tier: flow.tier, emoji: flow.emoji, name: flow.name, text: `${P.fmtPace(flow.rate)}/分` };
    flowTier.set(article, flow.tier);
    // key = 结构(档位 + 设置);sig0 = 结构 + 数字。
    // 稳态快路径:什么都没变,直接返回,不读任何布局(getComputedStyle / getBoundingClientRect 会强制同步重排)
    const key = `${disp.tier}|${settingsVer}`;
    const sig0 = `${key}|${disp.text}|${arrow}`;
    if (old && old.isConnected && old.dataset.flSig0 === sig0) return;
    flowCardData.set(article, { flow, trend, views: info.views, id, author: info.author });
    // 只是数字变了(每次刷新浏览量都会变一点):原地改文字。不删不重建、不重新定位、动画也不会重新开始
    if (old && old.isConnected && old.dataset.flKey === key) {
      const levels = flowLevels(old.dataset.flPlace, disp, arrow);
      const lv = levels[Math.min(+old.dataset.flLevel || 0, levels.length - 1)];
      const node = [...old.childNodes].find((n) => n.nodeType === 3);
      if (node) node.nodeValue = lv.t.slice(disp.emoji.length);
      old.dataset.flSig0 = sig0;
      snapRight(old);
      return;
    }

    const un = XD.userName(article);
    const link = article.querySelector('[role="group"] a[href$="/analytics"]');
    // 位置:corner(替换,默认)= 排进标题行(菜单区左边),并把别的插件的流速标隐藏掉,换成我们的;
    //       header = 同样排进标题行,但不隐藏别人的、并让到别人的标左边;auto = 标题行右侧没被占就放标题行,否则放底部;bar = 底部
    const row = un && headerRow(un);
    const menu = row && row.lastElementChild;
    const headerOk = !!menu && !menu.classList.contains("fl-flow");
    const cell = link && link.parentElement;
    const mode = settings.flowPos;
    const overlaid = headerOk && !settings.hideForeign && headerOverlays(article, row).length > 0;   // 别人的标被隐藏了就不算"占着"
    let place = headerOk && (mode === "header" || mode === "corner" || (mode === "auto" && !overlaid)) ? "h" : cell ? "b" : headerOk ? "h" : "";
    if (!place) { if (old) old.remove(); return; }

    if (old) old.remove();
    const potOld = article.querySelector(".fl-pot");
    if (potOld) potOld.remove();

    const chip = document.createElement("span");
    chip.className = `fl-flow f${disp.tier}` + (place === "h" ? " fl-flow-h" : "") + (settings.flowFx && disp.tier >= 3 ? " fl-fx" : "");
    chip.dataset.flKey = key;
    chip.dataset.flSig0 = sig0;
    bindFlowHover(chip, article);

    // 从详细到简略,放得下哪个就用哪个;记下选了第几档,之后原地更新文字时沿用
    let levels = flowLevels(place, disp, arrow);
    let level = 0;
    if (place === "h") {
      // 先撤下这条推文已有的粉丝徽标,等流速标就位后,render 会按"放得下行内、放不下换行"重新放
      const rec = placed.get(un);
      if (rec) { rec.badge.remove(); if (rec.line) rec.line.remove(); placed.delete(un); }
      menu.before(chip);
      let fitted = false;
      for (let i = 0; i < levels.length; i++) { level = i; setChip(chip, levels[i].t, disp.emoji); if (!crowded(un, chip)) { fitted = true; break; } }
      // 连图标都会压住名字或时间(名字特别长的时候):改放到底部浏览量旁,绝不遮挡文字
      if (!fitted && cell) {
        place = "b"; chip.classList.remove("fl-flow-h"); chip.remove();
        cell.append(chip);
        levels = flowLevels("b", disp, arrow);
        for (let i = 0; i < levels.length; i++) { level = i; setChip(chip, levels[i].t, disp.emoji); if (cell.scrollWidth <= cell.clientWidth + 1) break; }
      } else if (mode === "header" && !settings.hideForeign) avoidOverlays(chip, article, row, menu);
      snapRight(chip);
      if (place === "h") watchAlign(article, row);
    } else {
      cell.append(chip);
      for (let i = 0; i < levels.length; i++) { level = i; setChip(chip, levels[i].t, disp.emoji); if (cell.scrollWidth <= cell.clientWidth + 1) break; }
    }
    chip.dataset.flPlace = place;
    chip.dataset.flLevel = String(level);
    chip._flLevels = levels; chip._flEmoji = disp.emoji;   // 潜力标放不下时会借用:把流速标缩短一档

    // 放好 1.5 秒和 4 秒后各复查一次(别的插件的标可能晚到)。只在"位置决策真的变了"时才重建,否则不动
    if (!flowRechecked.has(article)) {
      flowRechecked.add(article);
      const recheck = () => {
        const c2 = article.querySelector(".fl-flow");
        if (!c2 || !c2.isConnected) return;
        const un2 = XD.userName(article);
        const row2 = un2 && headerRow(un2);
        if (!row2) return;
        snapRight(c2);
        const pl = c2.dataset.flPlace, md = settings.flowPos;
        if (pl === "h" && md === "header" && !settings.hideForeign) { avoidOverlays(c2, article, row2, row2.lastElementChild); return; }
        if (md === "auto" && !settings.hideForeign) {
          const want = headerOverlays(article, row2).length > 0 ? "b" : "h";
          if (want !== pl) { c2.dataset.flKey = ""; c2.dataset.flSig0 = ""; scheduleRender(); }
        }
      };
      setTimeout(recheck, 1500);
      setTimeout(recheck, 4000);
      setTimeout(recheck, 9000);
    }
  }

  // ----- 潜力标:被看次数是粉丝数的几倍(按发出多久打折),挨在流速标左边 -----
  // 流速看"快不快",大号天然快;潜力看"超出粉丝盘子多少",用来找能复刻的帖子。
  // 没有流速标的推文(发出超过 30 天、或关了流速标)也照样标:一年前的爆贴打完折仍有参考价值。
  const potCardData = new WeakMap();
  const potNoRoom = new WeakMap();   // article -> 上次放不下时的情形
  function potLevels(d) {
    if (d.ad) return [{ t: `💰 ${d.promoted ? "广告" : "疑似投放"}` }, { t: "💰" }];
    return d.hot
      ? [{ t: `${d.emoji} 低粉新爆 ${d.x}倍` }, { t: `${d.emoji} ${d.x}倍` }, { t: d.emoji }]
      : [{ t: `${d.emoji} ${d.x}倍` }, { t: d.emoji }];
  }
  function setPot(chip, text, emoji) {
    chip.textContent = "";
    if (chip.classList.contains("fl-pfx")) chip.append(mk("fl-fxbg"));
    chip.append(mk("fl-emo", emoji), document.createTextNode(text.slice(emoji.length)));
  }
  function potCardHtml(d) {
    const { pot, views, followers } = d;
    const pct = (r) => (r * 100).toFixed(r >= 0.01 ? 1 : r >= 0.001 ? 2 : 3) + "%";
    const head = pot.ad ? `💰 ${pot.promoted ? "X 标了这是广告" : "疑似花钱投放"}` : `${pot.emoji} 潜力 · ${pot.name}${pot.hot ? " · 短时间内的低粉爆贴" : ""}`;
    const rows = [
      ["作者粉丝", P.fmt(followers) + (pot.floored ? ' <span class="dim">(不到 1000 按 1000 算)</span>' : pot.lowFan ? ' <span class="dim">低粉</span>' : "")],
      ["累计被看", Number(views).toLocaleString() + " 次"],
      ["是粉丝数的", `${P.fmtTimes(pot.times)} 倍`],
      ["已发出", `${fmtAge(pot.ageH)} <span class="dim">时间折扣 ×${pot.weight.toFixed(2)}</span>`],
      ["潜力值(标上的数)", `<b>${P.fmtTimes(pot.times)} × ${pot.weight.toFixed(2)} = ${P.fmtTimes(pot.score)} 倍</b>`],
    ];
    if (pot.likeRate !== null) rows.push(["点赞率", pct(pot.likeRate) + (pot.ad ? ' <span class="dim">(自然帖子一般 0.3%~2%)</span>' : "")]);
    const scale = `<div class="fl-tip-r"><span>潜力刻度</span><b style="font-weight:400;font-size:11.5px">🔹≥1 💠≥3 ✨≥10 💎≥30 👑≥100 🏆≥1000</b></div>`;
    const notes = [
      "潜力值 = 累计被看 ÷ 粉丝数 × 时间折扣(7 天 9 折、30 天 7 折、90 天 5 折、一年约 3 折)",
      "只看粉丝多少,不看粉丝质量:粉丝越少还被看得越多,越说明是内容本身被推荐出去了",
      pot.hot ? `3 天内、作者 ${P.fmt(Number(settings.potMaxFans) || 5000)} 粉以内、被看超过粉丝数 10 倍:可以直接照着这个写法发` : "",
      pot.tier === 1 && !pot.ad ? "比粉丝数多一点,还在粉丝圈子附近,没破圈" : "",
      pot.floored ? `作者只有 ${P.fmt(followers)} 粉,按 1000 算:按真实粉丝是 ${P.fmtTimes(views / Math.max(followers, 1))} 倍,但被看次数本身也得够多才算爆` : "",
      pot.ad ? (pot.promoted ? "播放里有花钱买的部分,不能当自然爆款看(当投放素材参考可以)" : "被看这么多、点赞却这么少,多半是花钱投放买来的播放,不能当自然爆款看(当投放素材参考可以)") : "",
      pot.reply ? "这是一条回复,流量多半来自被回复的那条帖子" : "",
      pot.ageH < 24 ? "发出不到一天,倍数还会涨" : "",
      pot.ageH > 24 * 30 ? "粉丝数是现在的,发帖那会儿可能更少,实际倍数会更高" : "",
    ].filter(Boolean);
    return `<div class="fl-tip-h">${head}</div>` + rows.map(([k, v]) => `<div class="fl-tip-r"><span>${k}</span><b>${v}</b></div>`).join("") + (pot.ad ? "" : scale) + notes.map((n) => `<div class="fl-tip-n">${n}</div>`).join("");
  }
  function bindPotHover(el, article) {
    el.addEventListener("mouseenter", () => { const d = potCardData.get(article); if (d && settings.hoverCard) placeTip(el, potCardHtml(d)); });
    el.addEventListener("mouseleave", hideTip);
  }

  // 页面上 X 自己打的广告标(时间线里广告帖的时间位置写着「Ad / 广告 / 推广」)。
  // 接口里的广告字段改版后可能换名字,这里再从页面上认一遍,两边哪个认出来都算;认出来就记在这条推文上(点进详情页也还记得)
  const AD_WORDS = new Set(["ad", "ads", "promoted", "sponsored", "广告", "推广", "已推广", "廣告", "推廣", "プロモーション", "광고"]);
  const adSeen = new WeakMap();   // article -> 已经查过的推文编号(X 会回收 article 节点给别的推文用,所以按编号记)
  function domAd(article, id) {
    const rec = adSeen.get(article);
    if (rec && rec.id === id && rec.n >= 3) return rec.ad;   // 同一条查过 3 次(广告标可能比正文晚一点画出来)就不再查
    let ad = false;
    // 只认头部那一行(名字 / 菜单那一带):正文下面的投票选项、链接卡片标题里写着「广告」「Ad」的,不是广告标
    const un = XD.userName(article), ur = un && un.getBoundingClientRect();
    if (!ur || !ur.height) return !!(rec && rec.id === id && rec.ad);
    for (const el of article.querySelectorAll("span, div")) {
      if (el.firstElementChild || el.closest('[data-testid="tweetText"], .fl-pot, .fl-flow, .fl-badge, .fl-line, .fl-views, a[href^="/"], button, [role="button"]')) continue;   // 按钮里的字不算:自己帖子右上角的「推广」是投广告的入口,不是广告标
      const t = (el.textContent || "").trim();
      if (!(t.length <= 12 && AD_WORDS.has(t.toLowerCase())) || XD.inQuote(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height && r.top >= ur.top - 16 && r.top < ur.bottom) { ad = true; break; }
    }
    adSeen.set(article, { id, n: rec && rec.id === id ? rec.n + 1 : 1, ad: ad || !!(rec && rec.id === id && rec.ad) });
    return ad || !!(rec && rec.id === id && rec.ad);
  }

  function decoratePot(article) {
    const old = article.querySelector(".fl-pot");
    const id = tweetIdOf(article);
    const info = id && tweetInfo.get(id);
    const author = info && users.get(info.author);
    if (info && !info.promoted && settings.pot && domAd(article, id)) info.promoted = true;
    const pot = settings.pot && author ? P.potentialOf(info, author.followers, Date.now(), settings.potMaxFans) : null;
    if (!pot) {
      if (old) {
        old.remove();
        // 流速标之前为了给潜力标让地方缩短过:让它下一轮按没有潜力标重新排一次
        const fc = article.querySelector(".fl-flow");
        if (fc && fc.dataset.flLevel && fc.dataset.flLevel !== "0") { fc.dataset.flKey = ""; fc.dataset.flSig0 = ""; scheduleRender(); }
      }
      potCardData.delete(article);
      return;
    }
    potCardData.set(article, { pot, views: info.views, followers: author.followers });
    // 标上写打折后的潜力值:档位(颜色、动效)也是按它定的,数字和颜色才对得上(以前写没打折的倍数,30 天前的 120 倍会显示成紫色 💎「120倍」,看着像神帖却是爆款的样子)
    const d = { emoji: pot.ad ? "💰" : pot.emoji, x: P.fmtTimes(pot.score), hot: pot.hot, ad: pot.ad, promoted: pot.promoted };
    // 动效只给最高三档(💎 爆款、👑 神帖、🏆 传奇),低档只靠颜色区分;「低粉新爆」不管哪档都带最猛的动效;💰 投放不动
    const fx = settings.potFx && !pot.ad && (pot.hot || pot.tier >= 4) ? " fl-pfx" : "";
    const flowChip = article.querySelector(".fl-flow");
    const key = `${pot.ad ? "ad" + (pot.promoted ? 1 : 0) : pot.tier}|${pot.hot ? 1 : 0}|${fx}|${settingsVer}`;
    // 位置还对吗:有流速标就得紧挨在它左边;没有就待在原地
    // (流速标在标题行、潜力标因为放不下去了底部,也算对;否则每次渲染都会重建)
    const posOk = old && old.isConnected && (!flowChip || old.nextElementSibling === flowChip || (old.dataset.flPlace === "b" && flowChip.dataset.flPlace !== "b"));
    if (posOk && old.dataset.flKey === key) {
      // 只是倍数变了:原地改文字,不重建(动画不会重新开始)
      const levels = potLevels(d);
      const t = levels[Math.min(+old.dataset.flLevel || 0, levels.length - 1)].t;
      const node = [...old.childNodes].find((n) => n.nodeType === 3);
      if (node && node.nodeValue !== t.slice(d.emoji.length)) node.nodeValue = t.slice(d.emoji.length);
      return;
    }
    if (old) old.remove();
    const missKey = `${key}|${article.clientWidth}|${flowChip ? flowChip.dataset.flSig0 : ""}`;
    if (potNoRoom.get(article) === missKey) return;

    const chip = document.createElement("span");
    chip.className = `fl-pot ${pot.ad ? "pad" : "p" + pot.tier}` + (pot.hot ? " hot" : "") + fx;
    chip.dataset.flKey = key;
    bindPotHover(chip, article);
    const levels = potLevels(d);
    const un = XD.userName(article);
    const link = article.querySelector('[role="group"] a[href$="/analytics"]');
    const cell = link && link.parentElement;
    const fitCell = (host) => host.scrollWidth <= host.clientWidth + 1;
    let place = "", level = 0;
    const tryLevels = (fits) => { for (let i = 0; i < levels.length; i++) { level = i; setPot(chip, levels[i].t, d.emoji); if (fits()) return true; } return false; };

    let ok = false;
    if (flowChip && flowChip.isConnected) {
      place = flowChip.dataset.flPlace === "b" ? "b" : "h";
      if (place === "h") chip.classList.add("fl-pot-h");
      flowChip.before(chip);
      const fits = () => (place === "h" ? !(un && crowded(un, chip)) : fitCell(chip.parentElement));
      ok = tryLevels(fits);
      // 「低粉新爆」优先保住文字:放不下时先把流速标缩短一档(去掉档名,留速度)再试
      const fl = flowChip._flLevels;
      if (pot.hot && level > 0 && fl && (+flowChip.dataset.flLevel || 0) === 0 && fl.length > 2) {
        const before = level;
        setChip(flowChip, fl[1].t, flowChip._flEmoji);
        flowChip.dataset.flLevel = "1";
        ok = tryLevels(fits);
        if (level >= before) { setChip(flowChip, fl[0].t, flowChip._flEmoji); flowChip.dataset.flLevel = "0"; ok = tryLevels(fits); }   // 缩了也没多放下:流速标还原
      }
      // 标题行连图标都放不下:改放到底部浏览量旁
      if (!ok && place === "h" && cell) { place = "b"; chip.classList.remove("fl-pot-h"); cell.append(chip); ok = tryLevels(() => fitCell(cell)); }
    } else {
      // 没有流速标:自己排进标题行(菜单区左边),放不下就放到底部浏览量旁
      const row = un && headerRow(un);
      const menu = row && row.lastElementChild;
      if (settings.flowPos !== "bar" && menu && !menu.classList.contains("fl-pot")) {
        place = "h"; chip.classList.add("fl-pot-h"); menu.before(chip);
        ok = tryLevels(() => !crowded(un, chip));
        if (!ok && cell) { place = "b"; chip.classList.remove("fl-pot-h"); cell.append(chip); ok = tryLevels(() => fitCell(cell)); }
      } else if (cell) { place = "b"; cell.append(chip); ok = tryLevels(() => fitCell(cell)); }
      if (place === "h") watchAlign(article, row);
    }
    if (!place || !ok) { chip.remove(); potNoRoom.set(article, missKey); return; }
    chip.dataset.flPlace = place;
    chip.dataset.flLevel = String(level);
    if (place === "h") snapRight(flowChip && flowChip.isConnected && flowChip.dataset.flPlace !== "b" ? flowChip : chip);
  }

  // ----- 头像光环:按这条推文的流速,每一档配不一样的光环 -----
  // 头像是圆的还是方的:true 圆 / false 方 / null 还读不到(图片没加载完,圆角样式还没落下来)
  // 个人头像圆角是 9999px,企业号的方头像是几 px 的小圆角。
  function roundness(container) {
    let e = container.querySelector("img") || container, up = 0, passed = false;
    while (e && up <= 4) {
      const r = getComputedStyle(e).borderRadius;
      if (r && r !== "0px") {
        const px = parseFloat(r);
        return r.includes("%") || px >= 20;
      }
      if (e === container) passed = true;
      if (passed) up++;
      e = e.parentElement;
    }
    return null;
  }

  // ----- 头像速度环:一圈彗星环 + 一个沿环跑的小图标,转速就是流速 -----
  // 动画只用 transform(合成线程)。方形头像(企业号)不转,只留静态圈和角标。
  const AV_EMOJI = ["🌱", "🍃", "🌊", "🔥", "🌋"];
  const mk = (cls, text) => { const s = document.createElement("span"); s.className = cls; if (text) s.textContent = text; return s; };

  function removeAvatarFx(container) {
    container.querySelectorAll(":scope > .fl-ring, :scope > .fl-ring-badge, :scope > .fl-avx").forEach((n) => n.remove());
  }

  function buildAvatarFx(container, tier, round, article) {
    if (round) {
      const w = mk(`fl-avx ax${tier}` + (settings.avatarSpin ? " spin" : ""));
      const orbit = mk("fl-orbit"); orbit.append(mk("fl-orbit-i", AV_EMOJI[tier])); w.append(orbit);
      container.append(w);
    }
    // 鼠标放到头像(含小图标)上,立刻显示这条推文的流速信息
    if (!container.dataset.flHover) {
      container.dataset.flHover = "1";
      container.addEventListener("mouseenter", () => { const d = flowCardData.get(article); if (d && settings.hoverCard) placeTip(container, flowCardHtml(withUsual(d))); });
      container.addEventListener("mouseleave", hideTip);
    }
  }

  // 别的东西(X 自己的认证角标、其它插件加的「4929」名次牌之类)压在头像下沿时,我们的环和小图标要让开,别把它挡住:
  // 找头像外面一层里,不是我们加的、有文字、又小又扁、和头像下半部重叠的元素。找到了就在头像上打个标,样式据此把环和小图标放到它下面、并把小图标挪到左上
  // 返回牌子顶边到头像下沿的距离(px),没有牌子返回 0。
  // 注意:只靠 z-index 压不住——别人的牌子常藏在头像自己的层叠上下文里(比如 XHunt 的名次牌在 x-avatar 里,z-index 只在那个小层里有效),
  // 我们的环作为后来者永远画在上面。所以环要真的在牌子那一截「断开」(见 content.css 的 clip-path),而不是赌层级
  function foreignBadge(container) {
    const host = container.parentElement || container;
    const cr = container.getBoundingClientRect();
    if (!cr.width) return 0;
    const lowTop = cr.top + cr.height * 0.55;
    for (const n of host.querySelectorAll("*")) {
      if (n === container || n.contains(container)) continue;
      if (n.closest(".fl-ring, .fl-avx, .fl-ring-badge, .fl-flow, .fl-pot, .fl-badge, .fl-line")) continue;
      if (n.children.length > 3 || !/\S/.test(n.textContent || "")) continue;
      const r = n.getBoundingClientRect();
      if (r.width < 10 || r.height < 8 || r.height > 28 || r.width > cr.width * 1.8) continue;
      if (r.bottom >= lowTop && r.top <= cr.bottom + 6 && r.right > cr.left && r.left < cr.right) return Math.max(6, Math.round(cr.bottom + 4 - r.top + 1));
    }
    return 0;
  }
  function markForeign(container) {
    const k = +container.dataset.flPillChk || 0, now = Date.now();
    // 别人的牌子可能晚几秒才出现(XHunt 的名次牌先是个「加载中」的小点,过会儿才变成数字):前 30 次里每 1.5 秒量一次,之后不再量
    if (k >= 30 || now - (+container.dataset.flPillAt || 0) < 1500) return;
    container.dataset.flPillChk = String(k + 1); container.dataset.flPillAt = String(now);
    const cut = foreignBadge(container);
    if (cut) { container.dataset.flPill = "1"; container.style.setProperty("--fl-cut", cut + "px"); }
    else { delete container.dataset.flPill; container.style.removeProperty("--fl-cut"); }
  }

  function decorateAvatar(article) {
    const av = XD.avatarOf(article);
    const container = av && av.el;
    if (!container) return;
    const tier = flowTier.get(article);
    const want = settings.avatarFx && tier >= 0 ? tier : -1;   // 每一档都有(慢档低调,快档华丽);只有没有流速标的推文没有
    const sig = `${want}|${settings.avatarSpin ? 1 : 0}`;
    const ring = container.querySelector(":scope > .fl-ring");
    if (want < 0) { if (ring) removeAvatarFx(container); return; }
    markForeign(container);
    if (ring && ring.dataset.flTier === sig) {
      // 稳态快路径。只有"形状还没读到"的,在前几次渲染里补判一次(之后不再读样式)
      if (ring.dataset.flShape === "?" && (+ring.dataset.flChecks || 0) < 4) {
        ring.dataset.flChecks = String((+ring.dataset.flChecks || 0) + 1);
        const sh = roundness(container);
        if (sh === false) { removeAvatarFx(container); scheduleRender(); }   // 其实是方的:拆掉重建成方形版(没有绕圈角色)
        else if (sh === true) ring.dataset.flShape = "r";
      }
      return;
    }
    const shape = roundness(container);               // 读不到就按圆形(绝大多数是个人头像),稍后补判
    const round = shape !== false;
    if (ring) removeAvatarFx(container);
    const el = mk(`fl-ring r${want}` + (settings.avatarSpin ? " spin" : "") + (round ? " round" : " square"));
    el.dataset.flTier = sig;
    el.dataset.flShape = shape === null ? "?" : round ? "r" : "s";
    container.append(el);
    // 角标只给方形头像(它不转);圆形头像已经有沿环跑的小图标
    if (want >= 3 && !round) container.append(mk("fl-ring-badge", want === 4 ? "🌋" : "🔥"));
    buildAvatarFx(container, want, round, article);
  }


  // ---------- 阅读量:X 改版后时间线上不再显示,把接口里本来就有的数字补回来 ----------
  const EYE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  function decorateViews(article) {
    const old = article.querySelector(".fl-views");
    const pos = settings.viewsPos;
    const id = tweetIdOf(article);
    const info = id && tweetInfo.get(id);
    // 帖子详情页整页不补(主帖 X 自己就显示阅读量,评论区也不加),只在时间线这类列表里补;没数(刚发出)的也不画
    const detail = /\/status\/\d+(\/(photo|video)\/\d+|\/analytics)?\/?$/.test(location.pathname);
    const listed = settings.enabled && !detail && info && info.views >= 1;
    let host = null, ref = null;
    // 操作栏里跟在点赞后面:放进点赞那一格的右半边空档,X 自己的按钮一个都不挪(插在分享前面的话,会挤进收藏和分享中间)
    const likeSlot = (bar) => {
      const kids = [...bar.children].filter((c) => !c.matches(".fl-views, .fl-pot"));
      const hit = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action*="like" i]';
      const cell = kids.find((c) => c.matches(hit) || c.querySelector(hit)) || kids[2];
      if (!cell) return [bar, bar.lastElementChild];
      return cell.tagName === "DIV" && cell.firstElementChild ? [cell, null] : [bar, cell.nextSibling];
    };
    if (listed && pos === "header") { const slot = XD.timeSlot(article); if (slot && slot.parentElement) { host = slot.parentElement; ref = slot.nextSibling; } }
    else if (listed && pos === "bar") { const bar = XD.actionBar(article); if (bar && !bar.native && !(bar.el.clientWidth && bar.el.clientWidth < 320)) { [host, ref] = likeSlot(bar.el); } }   // 窄到 320 以下连回复和转推都要挤在一起,不放
    if (!host) { if (old) old.remove(); return; }
    const text = P.fmt(info.views);
    const sig = pos + "|" + text;
    if (old && old.isConnected && old.dataset.flSig === sig && old.parentElement === host) return;
    if (old) old.remove();
    const el = document.createElement("span");
    el.className = "fl-views " + pos;
    el.dataset.flSig = sig;
    el.title = "阅读量 " + Number(info.views).toLocaleString();
    el.innerHTML = EYE + "<i></i>";
    el.lastChild.textContent = text;
    host.insertBefore(el, ref && ref.parentNode === host ? ref : null);
  }

  // ---------- 帖子截图:入口在 X 的「分享」菜单里 + 快捷键 C(画图在 shot.js) ----------
  // 不在操作栏放按钮:那里是回复、点赞这些高频按钮的地方,再塞一个就挤了;截图是偶尔用的分享动作,跟「复制链接」放一起
  const CAMERA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  const shotOn = () => !!(settings && settings.enabled && settings.shotBtn);
  // 长文章(X 的 Article)不做截图:只截短帖这类内容。认三样:接口里标了是文章 / 页面里有指向 /article/ 的链接 / 卡片上那行「文章」字样
  function isLongArticle(article) {
    const id = tweetIdOf(article), info = id && tweetInfo.get(id);
    if (info && info.article) return true;
    if ([...article.querySelectorAll('a[href*="/article/"]')].some((a) => !XD.inQuote(a))) return true;
    return [...article.querySelectorAll("span")].some((s) => s.childElementCount <= 1 && /^(文章|Article)$/.test(s.textContent.trim()) && !XD.inQuote(s) && !s.closest("a[href], .fl-line, .fl-badge"));
  }
  // 分享菜单是点开时才临时生成、挂在页面最外层的;认出它是哪条帖子的(靠展开中的分享按钮),照着现成的菜单项复制一项插到最上面
  function addShareItem() {
    if (!shotOn()) return;
    // 分享按钮:新版有 data-engagement-action;旧版(X 会把一部分人切回去)什么标记都没有,只能认按钮的说明文字
    const btn = [...document.querySelectorAll('article button[aria-haspopup="menu"][aria-expanded="true"]')]
      .find((b) => b.dataset.engagementAction === "share" || /分享|Share/i.test(b.getAttribute("aria-label") || ""));
    const article = btn && btn.closest("article");
    if (!article || isLongArticle(article)) return;
    const menu = document.getElementById(btn.getAttribute("aria-controls")) || document.querySelector('[role="menu"][data-share-menu], [role="menu"]:has([data-testid="Dropdown"])');
    const tpl = menu && !menu.querySelector(".fl-shot-item") && menu.querySelector('[role="menuitem"]');
    if (!tpl) return;
    const wrap = tpl.parentElement !== menu && tpl.parentElement.children.length === 1 ? tpl.parentElement : null;   // 新版每个菜单项外面单独包一层;旧版是所有项装在一个盒子里
    const row = (wrap || tpl).cloneNode(true);
    const item = row.matches('[role="menuitem"]') ? row : row.querySelector('[role="menuitem"]');
    item.removeAttribute("id"); item.removeAttribute("data-highlighted");
    item.classList.add("fl-shot-item");
    const icon = item.firstElementChild, label = item.lastElementChild;
    if (!icon || !label || icon === label) return;
    const oldSvg = icon.querySelector("svg"), svgClass = oldSvg && oldSvg.getAttribute("class");
    icon.innerHTML = CAMERA;
    if (svgClass) icon.firstElementChild.setAttribute("class", svgClass);   // 沿用 X 的图标尺寸和颜色
    let slot = label;   // 文字样式挂在最里层那个元素上,直接改外层会丢样式
    while (slot.children.length === 1) slot = slot.firstElementChild;
    slot.textContent = "生成分享图";
    const key = document.createElement("span"); key.className = "fl-shot-key"; key.textContent = "C"; slot.append(key);
    item.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      // 收起菜单:新版再点一下分享按钮;旧版的菜单盖住了整页,发一个 Esc 给它
      if (btn.dataset.engagementAction) btn.click();
      else for (const type of ["keydown", "keyup"]) item.dispatchEvent(new KeyboardEvent(type, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      hideTip(); openShot(article);
    });
    const first = wrap || tpl;
    first.parentElement.insertBefore(row, first);
  }
  // 快捷键 C:鼠标停着的那条;用 J/K 翻帖子时是选中的那条。S 是 X 自己的「分享帖子」,不能占
  let lastG = 0, byKeys = false;
  document.addEventListener("mousemove", () => { byKeys = false; }, { passive: true, capture: true });
  document.addEventListener("keydown", (e) => {
    if (e.code === "KeyJ" || e.code === "KeyK") byKeys = true;
    if (e.code === "KeyG") lastG = Date.now();
    if (e.code !== "KeyC" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || !shotOn()) return;
    if (Date.now() - lastG < 1500) return;   // G 再按 C 是 X 的「创作者工作室」
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"]')) return;
    if (document.querySelector("#fl-shot-modal, #fl-card-modal, #fl-fans-modal")) return;
    const picked = document.activeElement && document.activeElement.closest("article");
    const article = (byKeys && picked) || document.querySelector("article:hover") || picked;
    if (!article || isLongArticle(article)) return;
    e.preventDefault(); hideTip(); openShot(article);
  }, true);
  function openShot(article) {
    const un = XD.userName(article);
    const id = tweetIdOf(article), info = (id && tweetInfo.get(id)) || {};
    const handle = (un && handleOf(un)) || info.author;
    if (!handle) return;
    const u = users.get(handle) || {};
    const got = window.FollowerLensShot.collect(article, [info.tr, info.full], XD.handleLink(article));
    const av = XD.avatarOf(article), img = av && av.el.querySelector("img");
    const avatar = String((img && img.src) || u.avatar || "").replace(/_(normal|bigger|200x200|reasonably_small|mini|x96)(\.[a-z]+)$/i, "_200x200$2");
    const t = info.createdAt ? new Date(info.createdAt) : null, two = (n) => String(n).padStart(2, "0"), day = t || new Date();
    window.FollowerLensShot.open({
      ...got, handle, name: u.name || handle, avatar,
      stats: { likes: info.likes, reposts: info.reposts, replies: info.replies, views: info.views, followers: u.followers },
      date: t ? `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日` : "",
      dateEn: day.toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      stamp: `'${two(day.getFullYear() % 100)} ${two(day.getMonth() + 1)} ${two(day.getDate())}`,
    });
  }

  // 低粉爆款:说的是"相对作者的粉丝数爆了",所以挂在粉丝数徽标里、紧跟「N 粉丝」,读帖子开头就能看到
  // ---------- 评论区:大 V 的回复高亮,低质量账号的回复可选淡化 ----------
  function markReplies(arts) {
    const m = location.pathname.match(/^\/[A-Za-z0-9_]{1,15}\/status\/(\d+)/);
    for (const a of arts) {
      let vip = false, dim = false;
      if (m && settings.enabled && (settings.replyMark || settings.replyDim)) {
        const un = XD.userName(a);
        const handle = un && handleOf(un);
        const u = handle && users.get(handle);
        // 只有认得出是回复的才画:名字区带发布时间链接、编号不是主帖。主帖的名字区没有时间链接,长文章页的正文也一样;
        // 按「编号对不上就是回复」来猜,会给整篇文章画一条竖线
        const link = un && un.querySelector('a[href*="/status/"]');
        const rid = link && !XD.inQuote(a) && /\/status\/(\d+)/.exec(link.getAttribute("href"));
        if (u && rid && rid[1] !== m[1]) {
          const list = P.tags(u, stats.get(handle), Date.now(), settings, null);
          vip = settings.replyMark && list.some((t) => t.key === "bigV");
          dim = settings.replyDim && P.shouldDim(list);
        }
      }
      if (a.classList.contains("fl-vip") !== vip) a.classList.toggle("fl-vip", vip);
      if (a.classList.contains("fl-dimreply") !== dim) a.classList.toggle("fl-dimreply", dim);
    }
  }

  const csvCell = (v) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;   // 推文开头是 = + - @ 时,Excel 会当公式执行;加个单引号让它只是文字
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  function downloadCsv(name, lines) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
    a.download = name; document.body.append(a); a.click(); a.remove();
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.getElementById("fl-fans-modal")) closeFans(); });
  function closeFans() { const m = document.getElementById("fl-fans-modal"); if (m) m.remove(); }
  function modalShell(title) {
    closeFans();
    const modal = document.createElement("div"); modal.id = "fl-fans-modal";
    const box = document.createElement("div"); box.className = "fl-fans-box";
    const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
    box.append(h("div", "fl-fans-h", title));
    modal.append(box);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeFans(); });
    document.documentElement.append(modal);
    return { box, h };
  }

  // ---------- 推文复盘:这个账号你刷到过的推文,哪几条最好、什么时段发得最好 ----------
  const REVIEW_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><rect x="5" y="11" width="3.2" height="6" rx="1"/><rect x="10.4" y="6" width="3.2" height="11" rx="1"/><rect x="15.8" y="9" width="3.2" height="8" rx="1"/></svg>';
  function ensureReviewBtn() {
    const old = document.querySelector(".fl-rev-btn");
    const handle = settings.reviewBtn ? profileHandle() : null;
    const card = handle && document.querySelector(".fl-card-btn.in-row");
    const act = handle && XD.profileAct();
    const row = act && act.parentElement && act.parentElement.getBoundingClientRect().height ? act.parentElement : null;
    // 名片图标开着就挨着它放;名片图标被关掉了,也要能单独出现在那排按钮的最左边
    if (!handle || !users.has(handle) || !(card || row)) { if (old) old.remove(); return; }
    if (old && old.dataset.h === handle && old.isConnected && (card ? old.previousElementSibling === card : row.firstElementChild === old)) return;
    if (old) old.remove();
    const b = document.createElement("button");
    b.type = "button"; b.className = "fl-rev-btn in-row"; b.dataset.h = handle; b.setAttribute("aria-label", "推文复盘");
    b.innerHTML = REVIEW_ICON;
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); hideTip(); openReview(handle); });
    b.addEventListener("mouseenter", () => placeTip(b, '<div class="fl-tip-h">📈 推文复盘</div><div class="fl-tip-n">你刷到过的这个账号的推文:哪几条最好、什么时段发得最好</div>'));
    b.addEventListener("mouseleave", hideTip);
    if (card) card.insertAdjacentElement("afterend", b); else row.insertBefore(b, row.firstElementChild);
    if (act) { alignCardBtn(b, act); setTimeout(() => alignCardBtn(b, act), 800); setTimeout(() => alignCardBtn(b, act), 2500); }
  }

  function openReview(handle) {
    const ai = authorTweets.get(handle), items = ai ? [...ai.values()] : [], now = Date.now();
    const u = users.get(handle) || {};
    const { box, h } = modalShell(`<b>@${esc(handle)}</b> 的推文复盘`);
    const sum = P.tweetsSummary(items, now);
    box.append(h("div", "fl-fans-cov", sum.n ? `已统计 <b>${sum.n}</b> 条推文(只算你已经刷到、并且有浏览量的),其中发出一天以上的 ${sum.nMature} 条用来看发帖时段。在个人主页多往下滚几屏,统计会更完整。` : "还没有数据。到这个账号的个人主页往下滚动,粉丝透镜会边看边统计它的推文。"));
    if (sum.n) {
      const key = h("div", "fl-fans-key");
      key.append(h("div", "fl-fans-k", `<b>${Math.round(sum.median).toLocaleString()}</b><span>浏览量中位数</span><i>${u.followers ? "约粉丝量的 " + (sum.median / u.followers * 100).toFixed(sum.median / u.followers >= 0.1 ? 0 : 1) + "%" : ""}</i>`));
      key.append(h("div", "fl-fans-k", `<b>${sum.er === null ? "—" : (sum.er * 100).toFixed(2) + "%"}</b><span>平均互动率</span><i>点赞+转发+回复+引用 ÷ 浏览</i>`));
      key.append(h("div", "fl-fans-k", `<b>${sum.top[0].views.toLocaleString()}</b><span>最高浏览量</span><i>${esc(sum.top[0].text || "")}</i>`));
      box.append(key);
      box.append(h("div", "fl-rev-sec", "发帖时段(按发出一天以上的推文平均浏览量)"));
      const maxAvg = Math.max(...sum.blocks.map((b) => b.avg), 1);
      const bl = h("div", "fl-fans-bands");
      for (const b of sum.blocks) {
        const best = sum.best && sum.best.name === b.name;
        bl.append(h("div", "fl-fans-band" + (best ? " on" : ""), `<span class="n">${esc(b.name)}</span><span class="b"><i style="width:${b.n ? Math.max(2, b.avg / maxAvg * 100) : 0}%"></i></span><span class="c">${b.n ? Math.round(b.avg).toLocaleString() : "—"}<em>${b.n} 条${best ? " ★" : ""}</em></span>`));
      }
      box.append(bl);
      box.append(h("div", "fl-fans-extra", sum.best ? `平均浏览量最高的时段是 <b>${esc(sum.best.name)}</b>(样本不大,仅供参考)。` : "样本还不够下结论(至少要有两个时段,各有 2 条以上发出一天的推文)。"));
      box.append(h("div", "fl-rev-sec", "浏览量最高的 10 条"));
      const list = h("div", "fl-rev-list");
      list.innerHTML = sum.top.map((t, i) => {
        const f = P.flowOf({ views: t.views, createdAt: t.createdAt }, 0, now);
        const er = t.views ? (t.inter || 0) / t.views : 0;
        return `<a href="https://x.com/${esc(handle)}/status/${esc(t.id)}" target="_blank" rel="noreferrer"><b>${i + 1}</b><span class="t">${esc(t.text || "(没有文字)")}</span><span class="v">${t.views.toLocaleString()}</span><span class="m">${f ? f.emoji : ""} ${(er * 100).toFixed(1)}%</span></a>`;
      }).join("");
      box.append(list);
    }
    const foot = h("div", "fl-fans-foot");
    const mk = (txt, fn, cls) => { const b = h("button", cls || "", txt); b.type = "button"; b.addEventListener("click", fn); return b; };
    if (sum.n) foot.append(mk("导出 CSV", () => downloadCsv(`tweets-${handle}.csv`, ["id,发布时间,浏览量,互动数,互动率,开头", ...items.filter((x) => x.views >= 1).sort((a, b) => b.views - a.views).map((x) => [x.id, x.createdAt ? new Date(x.createdAt).toISOString() : "", x.views, x.inter || 0, x.views ? ((x.inter || 0) / x.views).toFixed(4) : "", x.text || ""].map(csvCell).join(","))])));
    foot.append(mk("关闭", closeFans, "ghost"));
    box.append(foot);
  }

  function flushSaveNow() { if (saveTimer) clearTimeout(saveTimer); saveTimer = null; doSave(true); }

  // ---------- 账号名片(个人主页上的「生成名片」)----------
  const RESERVED = new Set(["home", "explore", "notifications", "messages", "i", "settings", "search", "compose", "login", "signup", "tos", "privacy", "intent", "share", "hashtag", "jobs", "lists", "bookmarks", "communities", "premium", "verified-orgs-signup"]);
  function profileHandle() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/(?:with_replies|replies|reposts|highlights|media|articles))?\/?$/);
    return m && !RESERVED.has(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
  }
  // 名片入口:一个小图标,放在个人主页头部右侧那排圆形按钮(更多、私信、编辑资料)的最左边,不占新的一行。
  // 找不到那排按钮(X 改版)时,退回放在用户名下面,仍然只是一个小图标
  const CARD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M5.8 16.2c.7-1.5 1.9-2.2 3.2-2.2s2.5.7 3.2 2.2"/><path d="M14.5 10h3.5M14.5 14h2.5"/></svg>';
  function ensureCardBtn() {
    const old = document.querySelector(".fl-card-btn");
    const handle = settings.cardBtn ? profileHandle() : null;
    const un = handle && XD.profileName();
    if (!un || !users.has(handle)) { if (old) old.remove(); return; }
    const act = XD.profileAct();
    const row = act && act.parentElement && act.parentElement.getBoundingClientRect().height ? act.parentElement : null;
    if (old && old.dataset.h === handle && old.isConnected && (row ? old.parentElement === row && row.firstElementChild === old : old.previousElementSibling === un)) return;
    if (old) old.remove();
    const b = document.createElement("button");
    b.type = "button"; b.className = "fl-card-btn" + (row ? " in-row" : ""); b.dataset.h = handle; b.setAttribute("aria-label", "生成账号名片");
    b.innerHTML = CARD_ICON;
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); hideTip(); openCard(handle); });
    b.addEventListener("mouseenter", () => placeTip(b, '<div class="fl-tip-h">🔍 生成账号名片</div><div class="fl-tip-n">一键生成这个账号的体检卡,可下载或复制</div>'));
    b.addEventListener("mouseleave", hideTip);
    if (row) {
      row.insertBefore(b, row.firstElementChild);
      alignCardBtn(b, act);
      setTimeout(() => alignCardBtn(b, act), 800);
      setTimeout(() => alignCardBtn(b, act), 2500);
    } else un.insertAdjacentElement("afterend", b);
  }
  // X 这一排按钮是底对齐(align-items:flex-end),每个按钮自带 margin-bottom:12px 才显得居中。
  // 照抄旁边按钮的上下外边距,再量一次中心,差多少补多少
  function alignCardBtn(b, act) {
    if (!b.isConnected || !act.isConnected) return;
    const cs = getComputedStyle(act);
    b.style.marginTop = cs.marginTop; b.style.marginBottom = cs.marginBottom;
    const ra = act.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const dy = Math.round(ra.top + ra.height / 2 - (rb.top + rb.height / 2));
    if (Math.abs(dy) > 1 && Math.abs(dy) <= 24) { b.style.position = "relative"; b.style.top = `${(parseFloat(b.style.top) || 0) + dy}px`; }
  }

  function cardData(handle, avatar) {
    const u = users.get(handle), now = Date.now(), stat = stats.get(handle);
    const sc = P.qualityScore(u, stat, now);
    const doms = settings.tags.domain ? P.pickDomains(u.bio, (domScores.get(handle) || {}).s, settings.customDomains) : [];
    const all = Object.assign({}, settings, { tags: { relation: false, bigV: true, farm: true, newAcct: true, oldAcct: true, engaged: true, lowActive: true, domain: true } });
    const tags = P.tags(u, stat, now, all, { domain: doms[0] }).map((t) => t.text);
    if (doms[1]) tags.splice(1, 0, doms[1].name);
    const d = new Date(now);
    return {
      name: u.name, handle: u.handle, avatar, followers: u.followers.toLocaleString(), following: u.following.toLocaleString(),
      ratio: P.fmtRatio(P.ratioOf(u)), ageText: u.createdAt ? accountAge(u.createdAt, now).split(" · ")[1] || "—" : "—", score: sc, tags,
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    };
  }

  // 头像:大图(400x400)在 X 的图片服务器上第一次请求要现场缩放,有时要好几秒。
  // 所以:只等大图 0.45 秒;还没到就先用页面上已经显示着的小图(浏览器里已缓存),立刻画出来;大图后面到了,再通过 onBetter 换上去重画
  function imgLoad(src, ms) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image(); img.crossOrigin = "anonymous";
      const t = setTimeout(() => resolve(null), ms);
      img.onload = () => { clearTimeout(t); resolve(img); };
      img.onerror = () => { clearTimeout(t); resolve(null); };
      img.src = src;
    });
  }
  async function loadAvatar(handle, onBetter) {
    const u = users.get(handle);
    const cont = XD.avatarFor(handle);
    const img0 = (cont && cont.querySelector("img")) || document.querySelector('a[href$="/photo"] img');
    const small = (img0 && img0.src) || (u && u.avatar) || "";
    const big = small && small.replace(/_(normal|bigger|200x200|reasonably_small|mini|x96)(\.[a-z]+)$/i, "_400x400$2");
    const bigSrc = (u && u.avatar && u.avatar.replace(/_(normal|bigger|200x200|reasonably_small|mini|x96)(\.[a-z]+)$/i, "_400x400$2")) || big;
    if (!bigSrc) return null;
    const bigP = imgLoad(bigSrc, 20000);
    const first = await Promise.race([bigP, new Promise((r) => setTimeout(() => r(null), 450))]);
    if (first) return first;
    const fallback = small && small !== bigSrc ? await imgLoad(small, 3000) : null;
    if (fallback) { bigP.then((b) => { if (b && onBetter) onBetter(b); }); return fallback; }
    return bigP;   // 小图也没有:继续等大图(最多 20 秒)
  }

  function closeCard() { const m = document.getElementById("fl-card-modal"); if (m) m.remove(); document.removeEventListener("keydown", onCardKey, true); }
  function onCardKey(e) { if (e.key === "Escape") { e.stopPropagation(); closeCard(); } }

  async function openCard(handle) {
    closeCard();
    const m = document.createElement("div"); m.id = "fl-card-modal";
    m.innerHTML = '<div class="fl-card-box"><canvas class="fl-card-cv"></canvas><div class="fl-card-themes"></div><div class="fl-card-bar"><button data-a="dl">⬇ 下载图片</button><button data-a="cp">📋 复制图片</button><button data-a="x" class="ghost">关闭</button></div><div class="fl-card-msg"></div></div>';
    m.addEventListener("click", (e) => { if (e.target === m) closeCard(); });
    document.documentElement.append(m);
    document.addEventListener("keydown", onCardKey, true);
    const cv = m.querySelector("canvas"), msg = m.querySelector(".fl-card-msg");
    msg.textContent = "生成中…";
    let upgrade = null;
    const avatar = await loadAvatar(handle, (b) => { if (upgrade) upgrade(b); });
    if (!users.has(handle) || !m.isConnected) return;
    const cd = cardData(handle, avatar);
    let theme = "bento";
    try { theme = localStorage.getItem("fl_card_theme") || "bento"; } catch (_) {}
    if (!window.FollowerLensCard.THEMES.some(([k]) => k === theme)) theme = "bento";   // 以前存的旧风格名(极光/暗夜/纸质/年度)已经没有了
    const paint = () => {
      window.FollowerLensCard.draw(cv, cd, theme);
      m.querySelectorAll(".fl-card-themes button").forEach((b) => b.classList.toggle("on", b.dataset.t === theme));
    };
    const tb = m.querySelector(".fl-card-themes");
    for (const [k, label] of window.FollowerLensCard.THEMES) { const b = document.createElement("button"); b.dataset.t = k; b.textContent = label; tb.append(b); }
    tb.addEventListener("click", (e) => { const k = e.target.dataset && e.target.dataset.t; if (!k) return; theme = k; try { localStorage.setItem("fl_card_theme", k); } catch (_) {} paint(); });
    paint();
    upgrade = (b) => { if (!m.isConnected) return; cd.avatar = b; paint(); };   // 大图后到了:换上去重画
    msg.textContent = avatar ? "" : "头像没取到,用首字代替(不影响其它内容)";
    const blob = () => new Promise((res) => cv.toBlob(res, "image/png"));
    m.querySelector(".fl-card-bar").addEventListener("click", async (e) => {
      const a = e.target.dataset && e.target.dataset.a; if (!a) return;
      if (a === "x") return closeCard();
      try {
        const b = await blob();
        if (a === "dl") { const l = document.createElement("a"); l.href = URL.createObjectURL(b); l.download = `粉丝透镜-${handle}.png`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 2000); msg.textContent = "已下载"; }
        else { await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); msg.textContent = "已复制,去 X 的发推框里直接粘贴"; }
      } catch (err) { msg.textContent = a === "cp" ? "复制失败,请用「下载图片」" : "保存失败:" + (err && err.message); }
    });
  }

  function cleanup() {
    document.querySelectorAll(".fl-card-btn").forEach((n) => n.remove()); closeCard();
    document.querySelectorAll(".fl-shot-item").forEach((n) => n.remove()); window.FollowerLensShot.close();
    document.querySelectorAll(".fl-ring, .fl-ring-badge, .fl-avx").forEach((r) => r.remove());
    document.documentElement.classList.remove("fl-hide-foreign");
    document.querySelectorAll(".fl-flow, .fl-pot, .fl-views").forEach((f) => f.remove());
    document.querySelectorAll(".fl-line").forEach((l) => l.remove());
    document.querySelectorAll(".fl-badge").forEach((b) => b.remove());
    document.querySelectorAll(".fl-dim").forEach((c) => c.classList.remove("fl-dim"));
    document.querySelectorAll(".fl-vip, .fl-dimreply").forEach((c) => c.classList.remove("fl-vip", "fl-dimreply"));
    document.querySelectorAll(".fl-rev-btn").forEach((n) => n.remove()); closeFans();
  }

  // 只给"屏幕附近"的推文做装饰。X 的时间线会把远处的推文也留在页面里,用户根本看不到,给它们加特效纯属浪费。
  // 用 IntersectionObserver 记下哪些推文在屏幕上下各 600px 以内;进入这个范围时再装饰。
  const near = new WeakSet();
  const watched = new WeakSet();
  const io = new IntersectionObserver((entries) => {
    let entered = false;
    for (const e of entries) {
      if (e.isIntersecting) { near.add(e.target); entered = true; }
      else { near.delete(e.target); if (!e.target.isConnected) { io.unobserve(e.target); ioVis.unobserve(e.target); } }
    }
    if (entered) scheduleRender();
  }, { rootMargin: "600px 600px 600px 600px" });   // 左右也留 600px:X Pro 是多栏横向排列,刚好在屏幕外的栏要提前装饰好

  // 第二个观察器:真正在屏幕上的才让动画跑,在屏幕外的(上下 600px 缓冲区里,已装饰好但看不到)暂停动画。
  // 用"暂停"类而不是"运行"类:这个类万一被 X 重绘冲掉,最坏结果只是多转一会儿,不会卡住不动
  const ioVis = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle("fl-paused", !e.isIntersecting);
  });

  function nearArticles() {
    const out = [];
    for (const a of XD.tweets()) {
      if (!watched.has(a)) { watched.add(a); io.observe(a); ioVis.observe(a); }
      if (near.has(a)) out.push(a);
    }
    return out;
  }

  function render() {
    if (!settings) return;
    if (!settings.enabled) { cleanup(); return; }
    const t0 = performance.now();
    perf.renders++;
    applyHtml();
    const arts = nearArticles();
    // 先放流速标,再放粉丝徽标:头部放不下时,让粉丝徽标换行,流速标保留文字
    arts.forEach(decorateFlow);
    arts.forEach(decoratePot);   // 潜力标挨着流速标,所以放在流速标之后
    for (const a of arts) { const un = XD.userName(a); if (un) decorateTweet(un); }
    arts.forEach(decorateAvatar);
    arts.forEach(decorateViews);
    XD.userCells().forEach((cell) => decorateCell(cell, XD.cellAnchor(cell)));
    markReplies(arts);
    ensureCardBtn();
    ensureReviewBtn();
    updateHud();
    perf.renderMs += performance.now() - t0;
  }

  let timer = null;
  function scheduleRender() {
    if (dead) return;
    if (!alive()) { die(); return; }
    if (timer) return;
    timer = setTimeout(() => { timer = null; render(); }, 50);
  }

  // 只关心推文和用户行的变化。我们自己插入的东西、页面上无关区域的变动(计时器、悬停、视频进度……)一律忽略。
  const REL = 'article, li, h1, [data-testid="cellInnerDiv"], [data-testid="UserCell"], [data-testid="UserName"]';
  function isOurs(n) { return n.nodeType === 1 && (n.id === "fl-tip" || n.id === "fl-hud" || n.id === "fl-card-modal" || n.id === "fl-shot-modal" || (typeof n.className === "string" && n.className.includes("fl-"))); }
  const OURS_SEL = ".fl-badge, .fl-views, .fl-rev-btn, #fl-fans-modal, .fl-flow, .fl-pot, .fl-ring, .fl-ring-badge, .fl-line, .fl-avx, .fl-card-btn, #fl-card-modal, .fl-shot-item, #fl-shot-modal, #fl-tip, #fl-hud";   // 明确的类名选择器,比 [class*="fl-"] 快得多
  new MutationObserver((muts) => {
    const t0 = performance.now();
    try { onMutations(muts); } finally { perf.mutMs += performance.now() - t0; perf.mutCalls++; }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // 菜单要单独扫一遍:点分享时帖子里也同时在变,下面那个循环一碰到推文变动就返回了,排在后面的菜单会被漏掉
  function watchMenu(muts) {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1 || isOurs(n) || !(n.matches('[role="menu"]') || n.querySelector('[role="menu"]') || n.closest('[role="menu"]'))) continue;
      setTimeout(addShareItem, 0); setTimeout(addShareItem, 80);
      return;
    }
  }
  function onMutations(muts) {
    watchMenu(muts);
    for (const m of muts) {
      const t = m.target;
      if (t.nodeType === 1 && t.closest && t.closest(OURS_SEL)) continue;   // 我们自己的元素里的变动
      let hit = false;
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1 || isOurs(n)) continue;
        if (n.matches(REL) || n.querySelector(REL)) { hit = true; break; }
      }
      // X 重绘推文时会把我们加的标/光环/徽标顺手删掉。只听"新增"就不知道,要等别的变动才补回来——表现就是"一会有一会没"
      if (!hit) for (const n of m.removedNodes) { if (isOurs(n) && t.isConnected) { hit = true; break; } }
      if (!hit && t.nodeType === 1 && t.closest && t.closest(REL) && [...m.addedNodes].some((n) => n.nodeType === 1 && !isOurs(n))) hit = true;   // 推文内部新长出的节点(操作栏、头像……)
      if (hit) { scheduleRender(); return; }
    }
  }


  // ---------- 运行状态:X 再改版时,别让插件静默坏掉 ----------
  // 每 15 秒(页面可见、有推文时)记一笔:页面上有几条推文、能定位到头部的有几条、这个页面收到过几个数据包、最近一次抓到数据是什么时候。
  // 弹窗的「运行状态」据此判断:是页面结构变了(推文找不到头部),还是接口数据变了(很久没抓到数据)
  function healthTick() {
    if (!storage || !settings || !settings.enabled || document.hidden) return;
    const arts = XD.tweets();
    const named = arts.filter((a) => XD.userName(a)).length;
    storage.get(["fl_health"], (r) => {
      const prev = (r && r.fl_health) || {};
      const dataAt = Math.max(lastDataAt, prev.dataAt || 0);
      if (!arts.length && dataAt === (prev.dataAt || 0)) return;   // 没推文的页面(通知、设置……)不覆盖上一次有意义的记录
      try { storage.set({ fl_health: arts.length ? { t: Date.now(), arts: arts.length, named, msgs: msgCount, age: Date.now() - loadTs, dataAt, v: chrome.runtime.getManifest().version } : { ...prev, dataAt } }, () => void chrome.runtime.lastError); } catch (_) {}
    });
  }
  setTimeout(healthTick, 4000);
  every(healthTick, 15000);

  // ---------- 调试条 ----------
  let hud = null;
  function applyDebug() {
    if (settings.debug && !hud) {
      hud = document.createElement("div");
      hud.id = "fl-hud";
      document.documentElement.append(hud);
    } else if (!settings.debug && hud) {
      hud.remove();
      hud = null;
    }
    updateHud();
  }
  function updateHud() {
    if (!hud) return;
    const shown = document.querySelectorAll(".fl-badge").length;
    const text = `FL v${(chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "?"} 数据包:${msgCount} 用户:${users.size} 已显示:${shown} 插件累计耗时:${Math.round(perf.handleMs + perf.renderMs + perf.mutMs)}ms`;
    if (hud.textContent !== text) hud.textContent = text;
  }

  // ---------- 悬停详情卡 ----------
  let tip = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function accountAge(createdAt, now) {
    const d = new Date(createdAt);
    if (isNaN(d)) return "";
    const months = Math.floor((now - d.getTime()) / (30.44 * 86400e3));
    const y = Math.floor(months / 12), m = months % 12;
    const span = y > 0 ? `${y} 年${m ? ` ${m} 个月` : ""}` : `${m} 个月`;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")} · ${span}`;
  }

  function tipHtml(handle) {
    const u = users.get(handle);
    if (!u) return "";
    const now = Date.now();
    const stat = stats.get(handle);
    const er = P.engagementOf(stat);
    const rows = [];
    rows.push(["粉丝", u.followers.toLocaleString()]);
    rows.push(["关注", u.following.toLocaleString()]);
    rows.push(["粉丝/关注比", P.fmtRatio(P.ratioOf(u))]);
    if (u.tweets !== null && u.tweets !== undefined) rows.push(["推文数", Number(u.tweets).toLocaleString()]);
    if (u.createdAt) rows.push(["注册", accountAge(u.createdAt, now)]);
    rows.push(["互动率", er === null ? `<span class="dim">样本不足(需浏览量合计 ≥ 2000)</span>` : `${(er * 100).toFixed(2)}%`]);
    if (settings.trackHistory) {
      const d = P.deltaFrom(histFor(handle), u.followers, now);
      if (d) {
        const sign = d.diff > 0 ? "+" : d.diff < 0 ? "" : "±";
        const cls = d.diff > 0 ? "up" : d.diff < 0 ? "down" : "";
        const pct = d.base > 0 ? ` (${sign}${((d.diff / d.base) * 100).toFixed(1)}%)` : "";
        rows.push([`近 ${d.days} 天`, `<span class="${cls}">${sign}${d.diff.toLocaleString()}${pct}</span>`]);
      } else {
        rows.push(["变化", `<span class="dim">已开始记录,明天起显示</span>`]);
      }
    }
    if (settings.tags.domain) {
      const doms = P.pickDomains(u.bio, (domScores.get(handle) || {}).s, settings.customDomains).slice(0, 2);
      rows.push(["内容方向", doms.length ? doms.map((x) => x.name).join(" · ") : `<span class="dim">还看不出来(多刷几条 TA 的推文)</span>`]);
    }
    const rel = u.followedBy && u.iFollow ? "互相关注" : u.followedBy ? "TA 关注了你" : u.iFollow ? "你关注了 TA" : "";
    if (rel) rows.push(["关系", rel]);
    const st = P.statusOf(u);
    const stLines = st.items.map((i) => `<div class="fl-tip-st l${i.level}">${i.icon} ${esc(i.text)}</div>`).join("");
    const stBlock = `<div class="fl-tip-sec">账号状态</div>` + (st.risk >= 1 ? "" : `<div class="fl-tip-st dim">没发现风险标记</div>`) + stLines;
    return `<div class="fl-tip-h">@${esc(handle)}</div>` +
      rows.map(([k, v]) => `<div class="fl-tip-r"><span>${k}</span><b>${v}</b></div>`).join("") + stBlock;
  }

  function placeTip(anchor, html) {
    if (!tip) {
      tip = document.createElement("div");
      tip.id = "fl-tip";
      document.documentElement.append(tip);
    }
    tip.innerHTML = html;
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255];
    tip.dataset.theme = (+m[0] * 299 + +m[1] * 587 + +m[2] * 114) / 1000 < 128 ? "dark" : "light";
    tip.style.display = "block";
    const r = anchor.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - tw - 8);
    let top = r.bottom + 6;
    if (top + th > window.innerHeight - 8) top = Math.max(8, r.top - th - 6);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  let tipBadge = null;
  function showTip(badge) {
    tipBadge = badge;
    if (!settings || !settings.hoverCard) return;
    placeTip(badge, tipHtml(badge.dataset.flHandle));
  }
  function hideTip() { if (tip) tip.style.display = "none"; }

  window.addEventListener("scroll", hideTip, { passive: true });

  init();
})();
