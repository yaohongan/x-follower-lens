(() => {
  const T0 = performance.now();
  const KEY = "fl_settings";
  const HIST_KEY = "fl_hist";
  const DOM_KEY = "fl_dom";
  const DEFAULTS = {
    enabled: true, showRatio: false, tierColors: true, hoverCard: true,
    trackHistory: true, dimLowQuality: true, flow: true, flowFx: true, replyMark: true, replyDim: false, fansBar: true, radar: true, radarMinFollowers: 5000, radarWindow: 60, radarDomains: "", rewardCard: true, rewardAuto: true, fansAuto: false, fansBtn: true, followsAuto: false, followsBar: true, reviewBtn: true, flowSize: "m", notifyMark: true, notifyLine: 10000, fansLines: "3000,10000,30000,50000,100000", cardBtn: true, avatarFx: true, avatarSpin: false, flowPos: "corner", hideForeign: true, layout: "below", maxTags: 3, debug: false,
    customDomains: "",
    tags: { domain: true, relation: true, bigV: true, farm: true, newAcct: true, oldAcct: true, engaged: true, lowActive: true },
  };
  let settings = null;
  const $ = (id) => document.getElementById(id);
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  $("ver").textContent = "v" + chrome.runtime.getManifest().version;

  // ---- 标签页:记住上次看的是哪一页 ----
  function showTab(name) {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.dataset.pane === name));
    lsSet("fl_tab", name);
  }
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  if (/[?&]all=1/.test(location.search)) document.body.classList.add("all");   // 自动化测试用:所有标签页一起展开
  const savedTab = lsGet("fl_tab");
  if (savedTab && document.querySelector(`.pane[data-pane="${savedTab}"]`)) showTab(savedTab);

  const merge = (s) => Object.assign({}, DEFAULTS, s, { tags: Object.assign({}, DEFAULTS.tags, s && s.tags) });
  const save = () => chrome.storage.local.set({ [KEY]: settings });

  function paint() {
    document.querySelectorAll('input[type="checkbox"][data-key]').forEach((el) => { el.checked = !!settings[el.dataset.key]; });
    document.querySelectorAll('input[type="radio"][data-key]').forEach((el) => { el.checked = String(settings[el.dataset.key]) === el.value; });
    document.querySelectorAll("input[data-tag]").forEach((el) => { el.checked = !!settings.tags[el.dataset.tag]; });
    const ta = $("customDomains");
    if (document.activeElement !== ta) ta.value = settings.customDomains || "";
    const fl = $("fansLines");
    if (document.activeElement !== fl) fl.value = settings.fansLines || "";
    const nl = $("notifyLine");
    if (document.activeElement !== nl) nl.value = String(settings.notifyLine || 10000);
    $("panel").classList.toggle("off", !settings.enabled);
    const rm = $("radarMinFollowers");
    if (document.activeElement !== rm) rm.value = String(settings.radarMinFollowers || 0);
    const want = String(settings.radarDomains || "").split(",").filter(Boolean);
    document.querySelectorAll("input[data-radar-domain]").forEach((el) => { el.checked = want.includes(el.dataset.radarDomain); });
  }
  // 雷达的方向选项:内置方向 + 你在「自定义内容方向」里写的
  function buildRadarChips() {
    const box = $("radarDomains");
    const P0 = window.FollowerLensParse;
    const list = [...P0.parseCustomDomains(settings ? settings.customDomains : ""), ...P0.DOMAINS];
    box.innerHTML = list.map((d) => `<label class="chip"><input type="checkbox" data-radar-domain="${d.key}"><span>${d.name}</span></label>`).join("");
  }

  // ---- 数据页:原创奖励 + 每日曝光 + 粉丝达标预测 ----
  const P = window.FollowerLensParse;
  const REWARD_URL = "https://x.com/i/jf/creators/original_content_rewards";
  const ANALYTICS_URL = "https://x.com/i/account_analytics";
  const fmtK = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n));
  const fmtDays = (d) => d <= 0 ? "已达到" : d > 365 ? "超过一年" : d <= 1 ? "约 1 天" : `约 ${d} 天`;
  const dateAfter = (d) => { const t = new Date(Date.now() + d * 86400e3); return `${t.getMonth() + 1}月${t.getDate()}日`; };
  const when = (ms) => {
    if (!ms) return "";
    const d = new Date(ms), hh = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    const today = new Date(), y = new Date(Date.now() - 86400e3);
    return (d.toDateString() === today.toDateString() ? "今天" : d.toDateString() === y.toDateString() ? "昨天" : `${d.getMonth() + 1}月${d.getDate()}日`) + " " + hh;
  };
  const ICON = {
    refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    open: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  };

  function dailyRows(rows) {
    const f = (n) => n === null ? "—" : fmtK(n);
    return rows.slice().reverse().map((x) => {
      const pct = x.total ? Math.round(x.verified / x.total * 100) + "%" : "";
      return `<tr><td>${Number(x.day.slice(5, 7))}/${Number(x.day.slice(8))}</td><td>${f(x.total)}</td><td>${f(x.verified)}<em>${pct}</em></td><td>${x.counted === null ? "—" : (x.counted >= 0 ? "+" : "") + fmtK(x.counted)}</td></tr>`;
    }).join("");
  }

  function rewardCard(r, now) {
    const rw = P.rewardSummary(r.fl_reward, now);
    const rows = P.rewardDaily(r.fl_reward, r.fl_daily, now);
    const hasDaily = rows.some((x) => x.total !== null || x.counted !== null);
    const lastAt = Math.max(rw ? (rw.stateAt || 0) : 0, rw ? rw.at : 0, (r.fl_daily && r.fl_daily.at) || 0);
    const head = `<div class="card-h"><div><b>原创内容奖励</b><small>曝光进度和每日变化</small></div>
<div class="card-act"><span class="muted">${when(lastAt)}</span><button type="button" class="ic" data-act="refresh" title="现在去 X 读一次最新数据">${ICON.refresh}</button><a class="ic" href="${REWARD_URL}" target="_blank" rel="noreferrer" title="打开 X 的原创内容奖励页">${ICON.open}</a></div></div>`;
    let body = "";
    if (!rw) {
      body = `<div class="empty">还没有数据。点右上角的刷新,或打开一次 X 的「原创内容奖励」页,插件就会把累计曝光记下来。</div>`;
    } else if (rw.phase === "pending") {
      body = `<div class="status ok"><div class="status-h">${ICON.check}<b>已达标,申请审核中</b></div>
<p>恭喜通关!过去 90 天的已验证曝光达到了 50 万门槛,X 已收到你的申请,正在审核。审核结果以 X 页面为准。</p>
<a class="btn" href="${REWARD_URL}" target="_blank" rel="noreferrer">查看 X 审核状态</a>
<p class="fine">最后一次看到的累计是 ${fmtK(rw.v)}(${when(rw.at)})。达标后 X 不再显示这个数,所以这里不再更新;每日曝光照常更新。</p></div>`;
    } else if (rw.phase === "eligible") {
      body = `<div class="status ok"><div class="status-h">${ICON.check}<b>已达标,可以申请了</b></div>
<p>过去 90 天的已验证曝光达到了 50 万门槛。去 X 的奖励页点「下一步」,申请加入原创内容奖励计划。</p>
<a class="btn" href="${REWARD_URL}" target="_blank" rel="noreferrer">去申请加入</a>
<p class="fine">最后一次看到的累计是 ${fmtK(rw.v)}(${when(rw.at)})。达标后 X 不再显示这个数;每日曝光照常更新。</p></div>`;
    } else {
      let eta;
      if (rw.reached) eta = "累计已达到门槛。这个数是滚动 90 天的,以后可能掉回去,以 X 页面为准。";
      else if (rw.etaDays !== null) eta = `按近 ${rw.n} 天平均净增 +${fmtK(rw.avg)}/天,${fmtDays(rw.etaDays)}后(${dateAfter(rw.etaDays)})达标。这是估算,旧曝光会不断滚出 90 天窗口。`;
      else if (rw.n >= 3) eta = "近几天净增是 0 或负数(旧曝光滚出得比新增快),按现在的趋势暂时追不上。";
      else eta = `再多记 ${Math.max(1, 3 - rw.n)} 天数据,就能估算几天达标。`;
      const max = Math.max(1, ...rw.bars.map((b) => Math.abs(b.diff || 0)));
      const bars = rw.bars.map((b) => `<div class="bar${b.diff === null ? " na" : b.diff < 0 ? " neg" : ""}" style="height:${b.diff === null ? 14 : Math.max(8, Math.round(Math.abs(b.diff) / max * 100))}%" title="${b.day}:${b.diff === null ? "没有记录" : (b.diff >= 0 ? "+" : "") + fmtK(b.diff)}"></div>`).join("");
      const lbs = rw.bars.map((b) => `<span>${Number(b.day.slice(5, 7))}/${Number(b.day.slice(8))}</span>`).join("");
      body = `<div class="prog"><div class="big">${fmtK(rw.v)}<small> / ${fmtK(rw.target)}</small></div><span class="pill">${rw.pct.toFixed(1)}%</span></div>
<div class="pbar"><i style="width:${rw.pct}%"></i></div>
<div class="sub"><span>每天北京时间 10:30 后更新</span><span>${rw.reached ? "已达标" : "还差 " + fmtK(rw.remain)}</span></div>
<p class="eta">${eta}</p>
<div class="bars">${bars}</div><div class="lbs">${lbs}</div>`;
    }
    const latest = rows.slice().reverse().find((x) => x.total !== null);
    const kpi = latest ? `<div class="kpi"><div><small>${Number(latest.day.slice(5, 7))}/${Number(latest.day.slice(8))} 整体曝光</small><b>${fmtK(latest.total)}</b></div><div><small>蓝 V 曝光</small><b>${fmtK(latest.verified)}</b></div><div><small>计入奖励</small><b>${latest.counted === null ? "—" : (latest.counted >= 0 ? "+" : "") + fmtK(latest.counted)}</b></div></div>` : "";
    const open = lsGet("fl_daily_open") === "1";
    const detail = hasDaily
      ? `${kpi}<button type="button" class="more${open ? " open" : ""}" data-act="daily">近 7 天每日明细 ${ICON.chev}</button>
<div class="detail${open ? " on" : ""}"><table class="dtab"><thead><tr><th>日期</th><th>整体曝光</th><th>蓝 V 曝光</th><th>计入奖励</th></tr></thead><tbody>${dailyRows(rows)}</tbody></table>
<p class="fine">「计入奖励」是相邻两天累计数的差(净变化,含到期移出),不是当天新增。达标后 X 不再给累计数,这一列不再有新数字。</p></div>`
      : `<p class="fine">每日整体曝光和蓝 V 曝光:点刷新,或打开一次 <a href="${ANALYTICS_URL}" target="_blank" rel="noreferrer">账号分析</a> 页就会记下最近几十天。</p>`;
    return `<div class="card">${head}${body}${detail}</div>`;
  }

  function followerCard(meta, now) {
    const arr = meta && Array.isArray(meta.meHist) ? meta.meHist : [];
    if (!meta || !meta.me || !arr.length) return "";
    const cur = arr[arr.length - 1][1];
    const fe = P.followerEta(arr, now);
    const head = `<div class="card-h"><div><b>粉丝增长</b><small>@${meta.me} · 按本地记录估算</small></div></div>`;
    if (!fe) return `<div class="card">${head}<div class="prog"><div class="big">${cur.toLocaleString()}<small> 位粉丝</small></div></div><p class="fine">需要至少相隔一天的两次记录才能预测。每天打开 X 看一眼就会自动记。</p></div>`;
    const prog = fe.next ? Math.min(100, fe.cur / fe.next * 100) : 100;
    return `<div class="card">${head}<div class="prog"><div class="big">${fe.cur.toLocaleString()}<small> 位粉丝</small></div><span class="pill">${fe.perDay >= 0 ? "+" : ""}${fe.perDay.toFixed(1)}/天</span></div>
<div class="pbar"><i style="width:${prog}%"></i></div>
<div class="sub"><span>近 ${Math.max(1, Math.round(fe.spanDays))} 天</span><span>${fe.next ? "下一档 " + fe.next.toLocaleString() : ""}</span></div>
${fe.next ? `<p class="eta">${fe.etaDays !== null ? `按这个速度,${fmtDays(fe.etaDays)}后(${dateAfter(fe.etaDays)})到 ${fe.next.toLocaleString()}。这是估算。` : "近期粉丝没有增长,暂时算不出。"}</p>` : ""}</div>`;
  }

  // ---- 回复复盘:你回复过的帖子,雷达标过的(🎯)和没标的,回复各被看了多少次 ----
  function replyCard(list, now) {
    if (!list.length) return "";
    const week = list.filter((x) => now - x.at < 7 * 86400e3);
    const withV = (arr) => arr.filter((x) => x.views > 0);
    const avg = (arr) => { const a = withV(arr); return a.length ? Math.round(a.reduce((s, x) => s + x.views, 0) / a.length) : null; };
    const hot = list.filter((x) => x.radar), cold = list.filter((x) => !x.radar);
    const ah = avg(hot), ac = avg(cold);
    const top = withV(list).sort((a, b) => b.views - a.views).slice(0, 3);
    const cmp = ah !== null && ac !== null && ac > 0 ? `回复 🎯 标过的帖子,平均每条被看 <b>${fmtK(ah)}</b> 次,其它回复平均 <b>${fmtK(ac)}</b> 次(${(ah / ac).toFixed(1)} 倍)。` : "回复被看的次数要等你之后再刷到这些回复(比如打开自己主页的「回复」页)才会更新,攒几天就能对比。";
    return `<div class="card"><div class="card-h"><div><b>回复复盘</b><small>近 14 天你发出的回复</small></div></div>
<div class="kpi"><div><small>近 7 天回复</small><b>${week.length}</b></div><div><small>回复 🎯 帖子</small><b>${hot.length}</b></div><div><small>有浏览数据</small><b>${withV(list).length}</b></div></div>
<p class="eta">${cmp}</p>
${top.length ? `<table class="dtab"><thead><tr><th>回复了谁</th><th></th><th>被看</th></tr></thead><tbody>${top.map((x) => `<tr><td>@${x.parentAuthor || "?"}</td><td>${x.radar ? "🎯" : ""}</td><td>${fmtK(x.views)}</td></tr>`).join("")}</tbody></table>` : ""}</div>`;
  }

  let refreshing = 0;
  function renderInsight() {
    // 只读几个很小的键。整份粉丝数历史(约 2MB)弹窗不碰:「记了多少个账号」和你自己那一条由内容脚本另存在 fl_meta 里
    chrome.storage.local.get(["fl_reward", "fl_daily", "fl_me"], (r) => {
      // 大数据在后台的 IndexedDB 里:只要一个小摘要(记了多少个账号、你自己那一条、最近的回复)
      chrome.runtime.sendMessage({ type: "db-summary", me: r.fl_me || "" }, (sum) => {
      void chrome.runtime.lastError;
      sum = sum || { n: 0, meHist: [], replies: [] };
      const now = Date.now();
      let html = rewardCard(r, now) + replyCard(sum.replies || [], now) + followerCard({ me: r.fl_me, meHist: sum.meHist }, now);
      if (refreshing && now - refreshing < 45000) html = `<div class="toast">正在后台打开 X 的奖励页和账号分析页读取,几秒后自动更新…</div>` + html;
      $("insight").innerHTML = html;
      $("histCount").textContent = sum.n || 0;
      if (!perf.insight) { perf.insight = Math.round(performance.now() - T0); showPerf(); }   // 只记第一次打开时的耗时
      });
    });
  }
  $("insight").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "daily") { const open = lsGet("fl_daily_open") !== "1"; lsSet("fl_daily_open", open ? "1" : "0"); renderInsight(); }
    if (b.dataset.act === "refresh") { refreshing = Date.now(); try { chrome.runtime.sendMessage({ type: "fl-refresh" }); } catch (_) {} renderInsight(); setTimeout(renderInsight, 46000); }
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    if (ch.fl_reward || ch.fl_daily) { if (refreshing) refreshing = 0; renderInsight(); }
  });

  // ---- 弹窗打开耗时:记下来,方便排查「点了半天才出来」 ----
  const perf = { settings: 0, insight: 0 };
  function showPerf() {
    const nav = performance.getEntriesByType("navigation")[0];
    const startup = nav ? Math.round(nav.domContentLoadedEventEnd) : 0;
    $("popupPerf").textContent = `页面就绪 ${startup}ms · 读设置 ${perf.settings}ms · 数据卡 ${perf.insight}ms(从脚本开始算)`;
    try { chrome.storage.local.set({ fl_popup_perf: { at: Date.now(), startup, settings: perf.settings, insight: perf.insight } }); } catch (_) {}
  }

  chrome.storage.local.get(KEY, (r) => {
    settings = merge(r[KEY]);
    buildRadarChips();
    paint();
    perf.settings = Math.round(performance.now() - T0);
    renderInsight();
  });

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!settings) return;
    if (el.dataset.radarDomain) { const set = new Set(String(settings.radarDomains || "").split(",").filter(Boolean)); el.checked ? set.add(el.dataset.radarDomain) : set.delete(el.dataset.radarDomain); settings.radarDomains = [...set].join(","); save(); return; }
    if (el.type === "radio" && el.dataset.key) settings[el.dataset.key] = (el.dataset.key === "maxTags" || el.dataset.key === "radarWindow") ? Number(el.value) : el.value;
    else if (el.type !== "checkbox") return;
    else if (el.dataset.key) settings[el.dataset.key] = el.checked;
    else if (el.dataset.tag) settings.tags[el.dataset.tag] = el.checked;
    paint();
    save();
  });

  let taTimer = null;
  $("fansLines").addEventListener("input", (e) => {
    clearTimeout(taTimer);
    taTimer = setTimeout(() => { if (settings) { settings.fansLines = e.target.value; save(); } }, 400);
  });

  $("notifyLine").addEventListener("input", (e) => {
    clearTimeout(taTimer);
    taTimer = setTimeout(() => {
      const m = String(e.target.value).trim().match(/^([\d.]+)\s*(万|w)?$/i);
      const n = m ? Number(m[1]) * (m[2] ? 10000 : 1) : NaN;
      if (settings && n > 0) { settings.notifyLine = Math.round(n); save(); }
    }, 400);
  });

  $("radarMinFollowers").addEventListener("input", (e) => {
    clearTimeout(taTimer);
    taTimer = setTimeout(() => {
      const m = String(e.target.value).trim().match(/^([\d.]+)\s*(万|w)?$/i);
      const n = m ? Number(m[1]) * (m[2] ? 10000 : 1) : NaN;
      if (settings && n >= 0) { settings.radarMinFollowers = Math.round(n); save(); }
    }, 400);
  });

  $("customDomains").addEventListener("input", (e) => {
    clearTimeout(taTimer);
    taTimer = setTimeout(() => { if (settings) { settings.customDomains = e.target.value; save(); } }, 400);
  });

  $("copyDiag").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    chrome.storage.local.get("fl_diag", (r) => {
      const txt = (r.fl_diag || []).length ? JSON.stringify(r.fl_diag) : "";
      if (!txt) { btn.textContent = "还没有记录"; setTimeout(() => (btn.textContent = "复制诊断"), 1500); return; }
      navigator.clipboard.writeText(txt).then(() => { btn.textContent = "已复制"; setTimeout(() => (btn.textContent = "复制诊断"), 1500); });
    });
  });

  $("copyFlow").addEventListener("click", (e) => {
    const btn = e.currentTarget, old = btn.textContent;
    chrome.storage.local.get(["fl_flowdiag", "fl_reward", "fl_popup_perf"], (r) => {
      const txt = (r.fl_flowdiag || []).length || r.fl_reward ? JSON.stringify({ reward: r.fl_reward, popup: r.fl_popup_perf, responses: r.fl_flowdiag }) : "";
      if (!txt) { btn.textContent = "还没有记录"; setTimeout(() => (btn.textContent = old), 1500); return; }
      navigator.clipboard.writeText(txt).then(() => { btn.textContent = "已复制"; setTimeout(() => (btn.textContent = old), 1500); });
    });
  });

  $("clearHist").addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "db-clear" }, () => {
      void chrome.runtime.lastError;
      chrome.storage.local.remove([HIST_KEY, DOM_KEY, "fl_fans", "fl_follows", "fl_flowdiag", "fl_meta"], () => { chrome.storage.local.set({ fl_cleared: Date.now() }); renderInsight(); });   // 粉丝/关注列表统计也一起清掉;通知已打开的 X 页面清掉内存里的
    });
  });
})();
