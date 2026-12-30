// 运行在页面主世界:只读 X 自己发出的 GraphQL 响应,不主动发任何请求。
// 对 X 自己的请求尽量不添乱:
//   1. 只给"可能带粉丝数"的接口挂钩(时间线、推文、搜索、关注列表、用户资料……),通知数、私信设置这类直接放过
//   2. fetch 不包成 async 函数(那会让 X 的每个请求多等一个微任务),直接把原来的 Promise 还给 X
//   3. 响应里没有粉丝数就丢掉,不传给内容脚本(原生字符串查找,很快)
(() => {
  if (window.__followerLensHook) return;   // 同一个页面只挂一次钩(安装时补装可能和清单注入撞上)
  window.__followerLensHook = true;
  const SOURCE = "follower-lens";
  const isGraphql = (url) => typeof url === "string" && (url.includes("/i/api/graphql/") || /^https?:\/\/api\.(?:x|twitter)\.com\/graphql\//.test(url));   // 2026-12 起 X 把接口从 x.com/i/api/graphql 搬到了 api.x.com/graphql
  // 接口名(URL 里 /graphql/<哈希>/<接口名>)里带这些词的才可能有用户/推文数据
  const WANT = /\/graphql\/[^/]+\/[A-Za-z]*(?:Timeline|Tweet|Search|Follow|User|List|Bookmark|Like|Notification|Communit|Explore|Retweeter|Favoriter|Conversation|Thread|Profile|Trend|Topic|Article|Mute|Block|Home|Recommend|Sidebar|Page|Quote|Space|Post|Detail|Status|Reply|Replies)/i;   // Post/Detail/Status:X 把「推文」改叫「帖子」以后,详情页的接口可能叫 PostDetail 之类
  const relevant = (text) => typeof text === "string" && (text.includes('"relationship_counts"') || text.includes('"followers_count"'));
  // 帖子详情页(直接在地址栏打开帖子链接时)不挑接口名:不管叫什么,带粉丝数的响应都收。这一页请求不多,不影响速度
  const onStatusPage = () => /^\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(location.pathname);
  const wanted = (url) => isGraphql(url) && (WANT.test(url) || onStatusPage());

  // 接口名(URL 里 /graphql/<哈希>/<接口名>)一起传过去:内容脚本靠它认出"粉丝列表"这种响应
  // 接口名统一成旧写法:2026-12 起 X 有些接口改成了首字母小写 + Query 后缀(followersQuery),内容脚本按旧名认
  const CANON = { blueverifiedfollowers: "BlueVerifiedFollowers", followers: "Followers", following: "Following", notificationstimeline: "NotificationsTimeline", createtweet: "CreateTweet" };
  const opOf = (url) => { const m = /\/graphql\/[^/]+\/([A-Za-z0-9_]+)/.exec(url); if (!m) return ""; return CANON[m[1].replace(/Query$/, "").toLowerCase()] || m[1]; };
  // 最近的数据留一份(只在内存里,最多 40 包 / 约 12MB):扩展刷新或更新后,新装上的内容脚本靠它把屏幕上已有的帖子补齐
  const recent = [];
  let recentSize = 0, seq = 0;
  const emit = (text, url) => {
    // 你自己发出的回复(CreateTweet)不一定带粉丝数,也要转给内容脚本:回复复盘要用
    if (!relevant(text) && opOf(url) !== "CreateTweet") return;
    const msg = { source: SOURCE, body: text, op: opOf(url), seq: `${Date.now()}-${++seq}` };
    recent.push(msg);
    recentSize += text.length;
    while (recent.length > 1 && (recent.length > 40 || recentSize > 12e6)) recentSize -= recent.shift().body.length;
    window.postMessage(msg, "*");
  };
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === SOURCE + "-replay") for (const m of recent) window.postMessage(m, "*");
  });

  // 实验:只在「原创内容奖励」页和「账号分析」页上,把和曝光/奖励有关的响应原样发给内容脚本,存在本地,供排查(这两页用的是 X 的另一套接口)
  const onDiagPage = () => /^\/i\/(?:jf\/creators|account_analytics)/.test(location.pathname);
  const diagUrl = (url) => typeof url === "string" && (url.includes("/i/api/") || url.includes("api.x.com/")) && !/\.(?:png|jpe?g|gif|webp|css|js)(?:\?|$)/.test(url);
  const emitDiag = (text, url, status) => {
    if (typeof text !== "string" || text.length < 80 || text.length > 4e6) return;
    if (!/impression|reward|creator|monetiz|eligib|verified_home|analytics|revenue/i.test(text)) return;
    window.postMessage({ source: SOURCE, dx: { url: String(url).replace(/\?.*$/, "").slice(0, 160), status, body: text.slice(0, 60000), at: Date.now() } }, "*");
  };

  // 账号分析页的「每日曝光」查询:整体曝光、蓝 V 曝光都在里面。只认这一个接口,响应里有 current_time_series 才转发
  const isAO = (url) => typeof url === "string" && /\/graphql\/[^/]+\/accountOverviewDailyQuery(?:\?|$)/.test(url);
  const emitAO = (t) => { if (typeof t === "string" && t.includes("current_time_series") && t.length < 8e6) window.postMessage({ source: SOURCE, ao: t }, "*"); };

  // 直接打开或刷新个人主页等页面时,X 把第一屏的接口原文当字符串写进内联脚本,一个接口请求都不发(脚本执行完还会删掉自己)。
  // 只监听请求的话,第一屏什么数据都没有,要往下滚出新请求才有标。这里只读脚本文字里的字符串,按 JSON 解码,不执行任何东西
  const unescapeJs = (lit) => JSON.parse(lit.replace(/\\(x([0-9a-fA-F]{2})|[\s\S])/g, (m, a, hex) => (hex ? "\\u00" + hex : m)));   // JS 比 JSON 多一种 \x3C 写法
  const scanScript = (el) => {
    try {
      const code = el.textContent;
      if (!code || (!code.includes("relationship_counts") && !code.includes("followers_count"))) return;
      // 2026-12-30 起:第一屏数据放在纯 JSON 脚本块里(type="application/json"),整段直接就是数据
      if (el.type === "application/json") { if (code.length < 8e6) emit(code, ""); return; }
      for (const lit of code.match(/"(?:[^"\\]+|\\[\s\S])*"/g) || []) {
        if (!lit.includes("relationship_counts") && !lit.includes("followers_count")) continue;
        try {
          const text = unescapeJs(lit);
          if (text.charCodeAt(0) === 123) emit(text, "");   // 只要 { 开头的整包 JSON
        } catch (_) {}
      }
    } catch (_) {}
  };
  if (document.readyState === "loading") {
    // 脚本节点刚插进来时文字可能还没收全:等它后面出现了别的节点、或它把自己删了,再读
    const waiting = new Set();
    const flush = (all) => { for (const s of waiting) if (all || !s.isConnected || s.nextSibling) { waiting.delete(s); scanScript(s); } };
    const mo = new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) if (n.nodeName === "SCRIPT" && !n.src) waiting.add(n);
      flush(false);
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", () => { flush(true); mo.disconnect(); }, { once: true });
  } else {
    // 扩展刷新 / 更新后装进已经打开的页面:网页里的数据块还在,补读一次
    document.querySelectorAll('script[type="application/json"]').forEach(scanScript);
  }

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const p = origFetch.apply(this, args);               // X 拿到的就是它自己的 Promise,不多等任何东西
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0] && args[0].url;
      if (isAO(url)) p.then((res) => { try { res.clone().text().then(emitAO).catch(() => {}); } catch (_) {} }, () => {});
      if (onDiagPage() && diagUrl(url)) p.then((res) => { try { res.clone().text().then((t) => emitDiag(t, url, res.status)).catch(() => {}); } catch (_) {} }, () => {});
      if (wanted(url)) p.then((res) => {
        try { res.clone().text().then((t) => emit(t, url)).catch(() => {}); } catch (_) {}
      }, () => {});
    } catch (_) {}
    return p;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (isAO(url)) this.addEventListener("load", () => { try { if (this.responseType === "" || this.responseType === "text") emitAO(this.responseText); } catch (_) {} });
    if (onDiagPage() && diagUrl(url)) this.addEventListener("load", () => { try { if (this.responseType === "" || this.responseType === "text") emitDiag(this.responseText, url, this.status); } catch (_) {} });
    if (wanted(url)) {
      this.addEventListener("load", () => {
        try { emit(this.responseText, url); } catch (_) {}
      });
    }
    return origOpen.call(this, method, url, ...rest);
  };
})();
