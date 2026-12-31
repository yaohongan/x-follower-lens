// X 页面结构的定位层。
// 为什么要有它:插件以前直接靠 X 的 data-testid 标记找元素(User-Name、UserCell、primaryColumn……)。
// 2026-12 X 改版,几乎所有 data-testid 都被删了(首页只剩一个搜索框的),插件就什么都找不到,图标全部消失。
// X 随时可能再改,所以这里不绑死任何一种写法:每个定位函数都是「旧标记还在就用旧的,否则按语义找」。
// 语义 = 不容易变的东西:article / main / aside / nav / li / [role=group] / [data-engagement-action] / [role=tablist] / 指向 /用户名 的链接 / 头像图片地址(profile_images)/ 带 @ 的文字。
// 这个文件只碰 DOM,不碰插件状态,所以也能整段粘到真实页面的控制台里验证。
(function (root) {
  const PROFILE_RE = /^\/([A-Za-z0-9_]{1,15})$/;
  const RESERVED = new Set(["home", "explore", "notifications", "messages", "i", "settings", "search", "compose", "login", "signup", "tos", "privacy", "intent", "share", "hashtag", "jobs", "lists", "bookmarks", "communities", "premium", "verified-orgs-signup"]);
  const AVATAR_IMG = 'img[src*="profile_images"]';
  const q1 = (r, s) => r.querySelector(s);

  // 指向 @用户名 的链接(文字以 @ 开头)。旧版是 a[role=link],新版没有 role,所以不看 role
  function handleLink(el) {
    for (const a of el.querySelectorAll('a[href^="/"]')) {
      if (PROFILE_RE.test(a.getAttribute("href")) && (a.textContent || "").trim().startsWith("@")) return a;
    }
    return null;
  }
  function handleOf(el) {
    const a = handleLink(el);
    return a ? PROFILE_RE.exec(a.getAttribute("href"))[1].toLowerCase() : null;
  }
  // 列表行 / 侧栏行里的用户名:先找带 @ 的链接;侧栏新版不显示 @,就用「头像所在的那条指向 /用户名 的链接」
  function cellHandle(el) {
    const h = handleOf(el);
    if (h) return h;
    for (const a of el.querySelectorAll('a[href^="/"]')) {
      const m = PROFILE_RE.exec(a.getAttribute("href"));
      if (m && !RESERVED.has(m[1].toLowerCase()) && a.querySelector(AVATAR_IMG)) return m[1].toLowerCase();
    }
    for (const a of el.querySelectorAll('a[href^="/"]')) {
      const m = PROFILE_RE.exec(a.getAttribute("href"));
      if (m && !RESERVED.has(m[1].toLowerCase())) return m[1].toLowerCase();
    }
    return null;
  }

  // ---- 栏目 ----
  const primaryColumn = () => q1(document, '[data-testid="primaryColumn"]') || q1(document, "main");
  const sidebarColumn = () => q1(document, '[data-testid="sidebarColumn"]') || q1(document, "aside");
  const inSidebar = (el) => !!el.closest('[data-testid="sidebarColumn"], aside');
  // 我自己的用户名:左边导航里指向 /用户名 的那条链接(旧版有 AppTabBar_Profile_Link)
  function meHandle() {
    const old = q1(document, 'a[data-testid="AppTabBar_Profile_Link"]');
    const pick = (a) => { const m = a && PROFILE_RE.exec(a.getAttribute("href") || ""); return m && !RESERVED.has(m[1].toLowerCase()) ? m[1] : null; };
    if (old) return pick(old);
    for (const a of document.querySelectorAll('nav a[href^="/"], header a[href^="/"]')) { const h = pick(a); if (h) return h; }
    return null;
  }

  // ---- 推文 ----
  // 操作栏有两种:完整版带 role="group";简化版(新帖子先渲染成这样,滚动/互动后 X 才换成完整版)没有,
  // 只能靠每个按钮外面那层 data-engagement-action 认。只认前者的话,简化版的帖子整条不被当成推文,什么标都没有
  const BAR = '[role="group"], div:has(> [data-engagement-action])';
  const isTweet = (a) => a.matches('[data-testid="tweet"]') || !!a.querySelector(BAR);
  function tweets(rootEl) {
    return [...(rootEl || document).querySelectorAll("article")].filter(isTweet);
  }
  const unCache = new WeakMap();
  // 「名字区」:头像(新版在里面)+ 显示名 + @ID + 发布时间,不含右边的「更多」菜单。旧版 = [data-testid=User-Name]。
  // 新版做法:从 @ID 链接往上走,第一个同时包含「发布时间链接(/status/)」的块就是;详情页的发布时间在正文下面,走不到,就退回「个子不高、不含操作栏和按钮」的最大一层
  function userName(article) {
    const old = q1(article, '[data-testid="User-Name"]');
    if (old) return old;
    const c = unCache.get(article);
    if (c && c.isConnected && article.contains(c)) return c;
    const h = handleLink(article);
    if (!h) return null;
    let found = null, e = h.parentElement;
    for (let i = 0; e && e !== article && i < 8; i++, e = e.parentElement) {
      if (e.querySelector(BAR)) break;
      if (e.querySelector('a[href*="/status/"]')) { found = e; break; }
    }
    if (found && found.getBoundingClientRect().height > 90) found = null;
    if (!found) {
      e = h.parentElement;
      for (let i = 0; e && e !== article && i < 8; i++, e = e.parentElement) {
        if (e.querySelector(`${BAR}, button, [role="button"]`) && e !== h.parentElement) break;
        if (e.getBoundingClientRect().height <= 72) found = e; else break;
      }
    }
    if (found) unCache.set(article, found);
    return found;
  }
  // 引用卡片(被引用的那条推文)。里面的链接、编号都是别人的。新版 embedded-tweet-frame;
  // 旧版没有专门标记,是一个「可点击的块,里面又有一个名字区」
  const QUOTE = '[data-testid="quoteTweet"], [data-slot="embedded-tweet-frame"], div[role="link"]:has([data-testid="User-Name"])';
  const inQuote = (el) => !!el.closest(QUOTE);
  // 这条推文自己的编号。时间线:名字区里的那条 /status/ 链接(发布时间)。
  // 详情页:发布时间在正文和引用卡片下面,不在名字区里 → 找「卡片之外、地址正好是 /作者/status/编号(或后面带 /analytics)」的链接。认不出就返回 null,绝不猜
  function ownStatusId(article) {
    const un = userName(article);
    const a = un && un.querySelector('a[href*="/status/"]');
    const m = a && !inQuote(a) && /\/status\/(\d+)/.exec(a.getAttribute("href"));
    if (m) return m[1];
    const author = un && handleOf(un);
    if (!author) return null;
    for (const l of article.querySelectorAll('a[href*="/status/"]')) {
      const p = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(\/analytics)?$/.exec(l.getAttribute("href"));
      if (p && p[1].toLowerCase() === author && !inQuote(l) && l.closest("article") === article) return p[2];
    }
    return null;
  }
  // 头像:旧版 [data-testid^=UserAvatar-Container-];新版 = 指向 /用户名、里面是 profile_images 头像图的那条链接(取它外面那层,让光环有地方贴)
  function avatarOf(article) {
    const old = q1(article, '[data-testid^="UserAvatar-Container-"]');
    if (old) return { el: old, handle: old.getAttribute("data-testid").slice(21).toLowerCase() };
    for (const a of article.querySelectorAll('a[href^="/"]')) {
      const m = PROFILE_RE.exec(a.getAttribute("href"));
      if (m && a.querySelector(AVATAR_IMG)) {
        const p = a.parentElement, ra = a.getBoundingClientRect(), rp = p && p.getBoundingClientRect();
        const el = p && rp && Math.abs(rp.width - ra.width) <= 2 && Math.abs(rp.height - ra.height) <= 2 && getComputedStyle(p).display !== "inline" ? p : a;
        return { el, handle: m[1].toLowerCase() };
      }
    }
    return null;
  }
  // 某个账号在页面上的头像(个人主页用:名片要取它的图)
  function avatarFor(handle) {
    for (const e of document.querySelectorAll('[data-testid^="UserAvatar-Container-"]')) if (e.getAttribute("data-testid").slice(21).toLowerCase() === handle) return e;
    for (const a of document.querySelectorAll('a[href^="/"]')) {
      const m = PROFILE_RE.exec(a.getAttribute("href"));
      if (m && m[1].toLowerCase() === handle && a.querySelector(AVATAR_IMG)) return a;
    }
    const big = q1(document, 'a[href$="/photo"] img');
    return big ? big.closest("a") : null;
  }

  // 操作栏(回复 / 转帖 / 点赞 / 书签 / 分享)。旧版里面有 /analytics 链接(= X 自己显示阅读量,native);新版没有阅读量了,
  // 按「横向 flex、≥3 个按钮、不高」认。视频播放器的控制条也是 role=group,但按钮少、也不是这个高度
  function actionBar(article) {
    for (const g of article.querySelectorAll(BAR)) {
      if (g.querySelector('a[href$="/analytics"]')) return { el: g, native: true };
      if (g.querySelectorAll("button").length < 3) continue;
      const cs = getComputedStyle(g);
      if (cs.display === "flex" && cs.flexDirection === "row" && g.getBoundingClientRect().height <= 60) return { el: g, native: false };
    }
    return null;
  }
  // 发布时间链接所在的那一格(阅读量放头部时挨着它)
  function timeSlot(article) {
    const un = userName(article);
    const a = un && un.querySelector('a[href*="/status/"]');
    return a ? a.closest("span") || a.parentElement : null;
  }

  // ---- 列表里的用户行(关注者 / 正在关注 / 侧栏推荐)----
  // 旧版 [data-testid=UserCell];新版 = main / aside 里的 li,里面有头像图和指向用户的链接
  function userCells() {
    const old = document.querySelectorAll('[data-testid="UserCell"]');
    if (old.length) return [...old];
    const out = [];
    for (const li of document.querySelectorAll("main li, aside li")) {
      if (li.querySelector("article")) continue;                    // 推文不是用户行
      if (li.querySelector(AVATAR_IMG) && cellHandle(li)) out.push(li);
    }
    return out;
  }
  // 用户行里放徽标的位置:旧版是名字块的上一层;新版名字块(第一个 dir=ltr 的 @ID 所在的 div)本身,徽标放在它的最下面
  function cellAnchor(cell) {
    const nameBlock = (q1(cell, '[dir="ltr"]') || cell).closest("div");
    if (cell.matches('[data-testid="UserCell"]')) return nameBlock && nameBlock.parentElement;
    return nameBlock;
  }

  // ---- 个人主页 ----
  // 大头像链接(指向 /用户名/photo)。名片、复盘、粉丝构成三个图标要放在它右边那排按钮里
  const bigAvatarLink = () => q1(document, 'main a[href$="/photo"]:has(img)') || null;
  // 那排按钮(更多 / 私信 / 编辑资料 / 关注)的容器,和其中第一个按钮(act)。旧版 act = userActions / editProfileButton
  function profileAct() {
    const old = q1(document, '[data-testid="userActions"], [data-testid="editProfileButton"]');
    if (old) return old;
    const av = bigAvatarLink();
    if (!av) return null;
    let sib = av.parentElement;
    // 头像所在的那一行(头像 + 右边那排按钮):往上找到有 ≥2 个子元素的块,取头像之后、里面有按钮或链接的那一格
    for (let i = 0; sib && i < 3; i++, sib = sib.parentElement) {
      const kids = [...sib.children];
      const idx = kids.findIndex((k) => k === av || k.contains(av));
      if (idx >= 0 && kids.length >= 2) {
        const box = kids.slice(idx + 1).find((k) => k.querySelector("button, a"));
        // box 里每个按钮各包一层(更多 / 私信 / 关注 / 编辑资料),返回第一格:它的父级就是那排按钮,图标插在最左边
        if (box) return box.matches("button, a") ? box : box.firstElementChild && box.firstElementChild.querySelector("button, a") ? box.firstElementChild : box.querySelector("button, a");
      }
    }
    return null;
  }
  // 名字块:显示名(h1)+ @ID。旧版 [data-testid=UserName]
  function profileName() {
    const old = q1(document, '[data-testid="UserName"]');
    if (old) return old;
    const h1 = q1(document, "main h1");
    if (!h1) return null;
    let e = h1.parentElement;
    for (let i = 0; e && i < 4; i++, e = e.parentElement) if (handleOf(e) || /@[A-Za-z0-9_]/.test(e.textContent || "")) return e;
    return h1.parentElement;
  }

  root.FollowerLensDom = { PROFILE_RE, RESERVED, handleLink, handleOf, cellHandle, primaryColumn, sidebarColumn, inSidebar, meHandle, isTweet, tweets, userName, actionBar, timeSlot, QUOTE, inQuote, ownStatusId, avatarOf, avatarFor, userCells, cellAnchor, bigAvatarLink, profileAct, profileName };
})(typeof window !== "undefined" ? window : globalThis);
