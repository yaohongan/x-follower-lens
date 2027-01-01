// 纯函数:从 GraphQL JSON 里递归提取用户与推文统计,并判断质量标签。
// 字段解析集中在这里,X 改版时只改此文件。
(function (root) {
  const num = (v) => (typeof v === "number" ? v : Number(v) || 0);

  const DEFAULTS = {
    enabled: true,        // 总开关
    showRatio: false,     // 徽标里显示粉丝/关注比
    tierColors: true,     // 按粉丝量分级配色
    hoverCard: true,      // 悬停详情卡
    trackHistory: true,   // 本地记录粉丝数变化
    dimLowQuality: true,  // 在关注/粉丝列表里淡化疑似互粉号、低活跃号
    flow: true,           // 推文流速标注(每小时浏览量)
    flowMode: "abs",      // abs 绝对流速 / rel 相对流速(按粉丝量折算)
    cardBtn: true,        // 个人主页上显示「生成名片」按钮
    shotBtn: true,        // 每条推文操作栏里的「截图」按钮
    replyMark: true,      // 评论区:大 V 回复高亮
    replyDim: false,      // 评论区:疑似互粉号/低活跃号的回复淡化(默认关)
    cardsHidden: "",     // 弹窗「数据」页里隐藏的卡片 id(逗号分隔):reward / daily / replies / followers
    rewardRate: "",      // 你自己的单价:每千次蓝 V 曝光多少美元(留空 = 用默认区间;有了自己的发放记录就以真实发放为准)
    rewardAuto: true,     // 每天自动更新奖励累计和每日曝光:后台悄悄打开奖励页、账号分析页让 X 自己加载,读完就关(默认开)
    rewardCard: true,     // 记录「原创内容奖励」页上的进度数字(只在你自己打开那个页面时读),弹窗里显示进度、还差多少、预计几天;并在奖励页/账号分析页本地记录原始响应供排查
    replyMark: true,      // 评论区:大 V 的回复高亮
    replyDim: false,      // 评论区:疑似互粉号/低活跃号的回复淡化(默认关)
    reviewBtn: true,      // 个人主页上的"推文复盘"小图标
    viewsPos: "bar",      // 阅读量显示位置:bar 操作栏(默认,X 把阅读量藏起来后,补回原来的位置)/ header 头部时间旁 / off 不显示
    pot: true,            // 潜力标:被看次数是粉丝数的几倍(按发出多久打折),挨着流速标显示
    potFx: true,          // 潜力标动效:只给 💎 👑 🏆 三档和「低粉新爆」,其余档静态
    potMaxFans: "5000",   // 多少粉以内算"低粉"(只影响要不要动起来,不影响倍数)
    flowSize: "m",        // 流速标大小:m 标准 / l 大 / xl 特大
    avatarSpin: false,    // 头像环转起来(默认静态,不晃眼)
    avatarFx: true,       // 头像特效:按这条推文的流速,给作者头像加圈和小角色
    flowFx: true,         // 流速动效:🚀 火箭和 ⚡ 光速两档带流光、发光等动画
    hideForeign: true,    // 有我们的流速标时,把别的插件的流速标隐藏掉(换成我们的,不再重复、也不会遮挡时间)
    flowPos: "corner",    // 流速位置:corner 替换(默认,排进标题行 + 隐藏别人的)/ header 头部(让到别人的左边)/ auto 自动 / bar 底部
    layout: "below",      // 徽标位置:below 单独一行(默认)/ auto 自动 / inline 行内。昵称后面再跟一串标签太长,放到下一行更干净
    maxTags: 3,           // 徽标里最多显示几个标签(0 = 只显示粉丝数)
    debug: false,         // 左下角调试条
    tags: {
      relation: true,     // 互关 / 关注了你
      bigV: true,
      farm: true,         // 疑似互粉号
      newAcct: true,
      oldAcct: true,
      engaged: true,      // 高互动
      lowActive: true,
      domain: true,       // 内容方向(AI编程、出海变现……)
    },
    customDomains: "",    // 自定义方向,每行一个:名称=关键词1,关键词2
  };

  function mergeSettings(saved) {
    const s = saved || {};
    return Object.assign({}, DEFAULTS, s, { tags: Object.assign({}, DEFAULTS.tags, s.tags) });
  }

  function readUser(u) {
    const legacy = u.legacy || {};
    const core = u.core || {};
    const handle = core.screen_name || legacy.screen_name;
    if (!handle) return null;
    const rc = u.relationship_counts || {};
    const followers = rc.followers ?? legacy.followers_count ?? u.followers_count;
    const following = rc.following ?? legacy.friends_count ?? u.friends_count;
    if (followers === undefined) return null;
    const rp = u.relationship_perspectives || {};
    const tc = u.tweet_counts || {};
    const bio = (u.profile_bio && u.profile_bio.description) || legacy.description || "";
    return {
      handle: String(handle).toLowerCase(),
      name: core.name || legacy.name || "",
      bio,
      followers: num(followers),
      following: num(following),
      tweets: tc.tweets ?? legacy.statuses_count ?? null,
      createdAt: core.created_at || legacy.created_at || (core.created_at_ms > 0 ? new Date(Number(core.created_at_ms)).toISOString() : null),   // 改版后叫 created_at_ms(毫秒),而且只在个人主页的数据里有
      avatar: (u.avatar && u.avatar.image_url) || legacy.profile_image_url_https || u.profile_image_url_https || "",
      followedBy: rp.followed_by === true,   // 对方关注了我
      iFollow: rp.following === true,        // 我关注了对方
      st: readStatus(u, legacy, rp),         // 账号状态(X 页面数据里自带的标记)
    };
  }

  // 账号状态:只读 X 页面自己已经带着的字段(受保护、敏感内容提示、认证、恶搞号标注、屏蔽关系……),不发任何请求
  function readStatus(u, legacy, rp) {
    const meta = u.profile_metadata || {};
    const vi = u.verification_info || {};
    const since = vi.reason && Number(vi.reason.verified_since_msec);
    const label = u.affiliates_highlighted_label && u.affiliates_highlighted_label.label;
    const parody = u.parody_commentary_fan_label;
    const wh = u.withheld_in_countries || legacy.withheld_in_countries;
    return {
      prot: (u.privacy && u.privacy.protected === true) || legacy.protected === true,
      sens: u.possibly_sensitive === true || legacy.possibly_sensitive === true,
      inter: String(meta.profile_interstitial_type || ""),
      parody: parody && parody !== "None" ? String(parody) : "",
      blue: u.is_blue_verified === true,
      ver: (u.verification && u.verification.verified === true) || legacy.verified === true,
      idv: vi.is_identity_verified === true,
      since: since > 0 ? since : 0,
      wh: Array.isArray(wh) && wh.length ? wh.map(String) : null,
      blockedBy: rp.blocked_by === true, blocking: rp.blocking === true, muting: rp.muting === true,
      org: label && label.description ? String(label.description) : "",
    };
  }

  // 把账号状态翻成人话。level: 2 = 要留意(红点)、1 = 提醒(黄点)、0 = 只是信息、-1 = 好事(认证)
  const INTERSTITIAL = {
    fake_account: "X 给这个账号加了「疑似虚假账号」提示",
    offensive_profile_content: "X 提示这个账号的资料可能含冒犯内容",
    timeout: "这个账号目前被 X 临时限制",
    sensitive_media: "X 提示这个账号可能含敏感媒体",
  };
  function statusOf(u) {
    const s = u && u.st;
    if (!s) return { items: [], risk: 0 };
    const items = [];
    const add = (icon, text, level) => items.push({ icon, text, level });
    if (s.inter && s.inter !== "none") add("⚠️", INTERSTITIAL[s.inter] || `X 给这个账号加了提示(${s.inter})`, 2);
    if (s.wh) add("🌐", `在 ${s.wh.length} 个地区被屏蔽(${s.wh.slice(0, 6).join("、")}${s.wh.length > 6 ? "…" : ""})`, 2);
    if (s.sens) add("🔞", "账号被标记为可能含敏感内容", 1);
    if (s.blockedBy) add("🚫", "TA 屏蔽了你", 1);
    if (s.prot) add("🔒", "受保护账号:只有 TA 的关注者看得到推文", 0);
    if (s.parody) add("🎭", { Parody: "恶搞账号(账号自己声明的)", Commentary: "评论账号(账号自己声明的)", Fan: "粉丝账号(账号自己声明的)" }[s.parody] || `账号标注:${s.parody}`, 0);
    if (s.blocking) add("⛔", "你屏蔽了 TA", 0);
    if (s.muting) add("🔇", "你静音了 TA", 0);
    const ym = s.since ? (() => { const d = new Date(s.since); return ` · 自 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })() : "";
    if (s.idv) add("✅", `已通过身份认证${ym}`, -1);
    else if (s.ver) add("✅", `旧版认证${ym}`, -1);
    else if (s.blue) add("☑️", `蓝标${ym}(订阅得来的,不等于核实过身份)`, -1);
    if (s.org) add("🏢", `隶属组织:${s.org}`, 0);
    return { items, risk: items.reduce((m, i) => Math.max(m, i.level), 0) };
  }

  // ---- 推文复盘 ----
  // items: [{ id, views, createdAt, inter, text }]。只算浏览量 ≥ 1 的
  const HOUR_BLOCKS = [["凌晨 0–6 点", 0, 6], ["上午 6–12 点", 6, 12], ["下午 12–18 点", 12, 18], ["晚上 18–24 点", 18, 24]];
  function tweetsSummary(items, now) {
    const t = (items || []).filter((x) => x.views >= 1 && x.createdAt);
    const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const mature = t.filter((x) => (now - new Date(x.createdAt).getTime()) / 3600e3 >= 24);   // 发出一天以上,浏览量基本到位
    const blocks = HOUR_BLOCKS.map(([name, lo, hi]) => {
      const vs = mature.filter((x) => { const h = new Date(x.createdAt).getHours(); return h >= lo && h < hi; }).map((x) => x.views);
      return { name, n: vs.length, avg: vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : 0 };
    });
    const totV = t.reduce((a, x) => a + x.views, 0), totI = t.reduce((a, x) => a + (x.inter || 0), 0);
    const ranked = blocks.filter((b) => b.n >= 2).sort((a, b) => b.avg - a.avg);
    return {
      n: t.length, nMature: mature.length, median: median(t.map((x) => x.views)),
      er: totV ? totI / totV : null,
      top: [...t].sort((a, b) => b.views - a.views).slice(0, 10),
      blocks, best: ranked.length >= 2 ? ranked[0] : null,
    };
  }

  // X 自动翻译出来的全文:挂在推文节点上(或它下面一层),不往引用帖 / 转帖里找
  function translationOf(t) {
    for (const o of [t, t.details, t.legacy, t.note_tweet, t.translation_results]) {
      const g = o && o.grok_translated_post_with_availability;
      const s = g && g.data && (g.data.translation || g.data.preview_translation);
      if (s) return s;
    }
    for (const k in t) {
      if (/quoted|retweeted|reply|core/.test(k)) continue;
      const g = t[k] && t[k].grok_translated_post_with_availability;
      if (g && g.data && g.data.translation) return g.data.translation;
    }
    return "";
  }

  function readTweet(t, author) {
    // 旧格式:点赞数、时间、正文都在 legacy。2026-12 改版后:点赞等数字在 counts,时间(毫秒)和正文在 details,
    // 「回复的是哪条」在 reply_to_results。两种都认,字段缺哪个就用另一个
    const legacy = t.legacy || {};
    const counts = t.counts || {};
    const details = t.details || {};
    const fav = counts.favorite_count !== undefined ? counts.favorite_count : legacy.favorite_count;
    if (!t.rest_id || fav === undefined) return null;
    const views = t.views && t.views.count !== undefined ? num(t.views.count) : 0;
    const likes = num(fav);
    const ms = Number(details.created_at_ms);
    const createdAt = legacy.created_at || (ms > 0 ? new Date(ms).toISOString() : null);
    const pick = (k) => (counts[k] !== undefined ? counts[k] : legacy[k]);
    const full = legacy.full_text || details.full_text || "";
    const rt = t.reply_to_results && t.reply_to_results.rest_id;
    return {
      id: t.rest_id,
      author,
      views,
      createdAt,
      likes,
      replies: num(pick("reply_count")),
      reposts: num(pick("retweet_count")) + num(pick("quote_count")),   // X 页面上的「转发」= 转发 + 引用
      tr: translationOf(t),
      article: !!(t.article && t.article.article_results),   // 这条帖子发的是长文章(不做截图)
      // 全文:长推在 full_text 里只有开头,完整的在 note_tweet 里(截图要用)
      full: (((t.note_tweet || details.note_tweet || {}).note_tweet_results || {}).result || {}).text || full,
      replyTo: legacy.in_reply_to_status_id_str || rt || null,   // 这条本身是回复(回复的回复不值得去抢)
      text: full && !/^RT @/.test(full) ? full : "",   // 转推的正文不是作者写的,不算
      interactions:
        num(fav) + num(pick("retweet_count")) +
        num(pick("reply_count")) + num(pick("quote_count")),
    };
  }

  // 返回 { users: [...], tweets: [...] }
  function extract(json) {
    const users = [];
    const tweets = [];
    // 广告:时间线里的广告条目带 promotedMetadata(改版后也可能叫 promoted_metadata 之类),条目编号以 promoted 开头。
    // 不认死一个字段名:条目自己身上有 promoted 开头、有值的字段,或编号以 promoted 开头,它下面的那条推文就记成广告。
    // 只记"这一条":推文里面引用的别人的帖子不算广告(走进推文以后就不再往下传)

    // JSON.parse 出来的是树,没有环,不需要 WeakSet 去重(对几百 KB 的响应能省不少)
    (function walk(node, promo) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) walk(node[i], promo); return; }

      if (!promo) {
        if (typeof node.entryId === "string" && node.entryId.startsWith("promoted")) promo = true;
        else for (const k in node) if (k.charCodeAt(0) === 112 && k.startsWith("promoted") && node[k] && typeof node[k] === "object") { promo = true; break; }
      }
      let inner = promo;
      if (node.__typename === "User") {
        const u = readUser(node);
        if (u) users.push(u);
      } else if (node.__typename === "Tweet" && node.core && node.core.user_results) {
        const au = node.core.user_results.result;
        const author = au && readUser(au);
        if (author) {
          const t = readTweet(node, author.handle);
          if (t) { if (promo) t.promoted = true; tweets.push(t); }
        }
        inner = false;
      }
      for (const k in node) walk(node[k], inner);
    })(json, false);

    return { users, tweets };
  }

  const ratioOf = (u) => (u.following > 0 ? u.followers / u.following : u.followers);

  function engagementOf(stat) {
    if (!stat || stat.views < 2000) return null;
    return stat.interactions / stat.views;
  }

  // 质量标签。阈值是经验值,放在这里方便调。按展示优先级排序。
  function tags(user, stat, now, cfg, extra) {
    const on = (cfg && cfg.tags) || DEFAULTS.tags;
    const out = [];
    const { followers, following } = user;
    const ratio = ratioOf(user);

    if (on.relation) {
      if (user.followedBy && user.iFollow) out.push({ key: "relation", text: "互关", cls: "rel" });
      else if (user.followedBy) out.push({ key: "relation", text: "关注了你", cls: "rel" });
    }
    if (on.domain && extra && extra.domain) out.push({ key: "domain", text: extra.domain.name, cls: "dom", dom: extra.domain.key });
    if (on.bigV && followers >= 10000 && ratio >= 10) out.push({ key: "bigV", text: "大V", cls: "hi" });
    if (on.farm && following >= 1000 && ratio > 0.8 && ratio < 1.25 && followers < 5000)
      out.push({ key: "farm", text: "疑似互粉号", cls: "warn" });

    const days = user.createdAt ? (now - new Date(user.createdAt).getTime()) / 86400000 : null;
    if (on.newAcct && days !== null && days >= 0 && days < 90) out.push({ key: "newAcct", text: "新号", cls: "warn" });

    const er = engagementOf(stat);
    if (er !== null) {
      if (on.engaged && er >= 0.03) out.push({ key: "engaged", text: "高互动", cls: "hi" });
      else if (on.lowActive && er < 0.001 && followers >= 5000)
        out.push({ key: "lowActive", text: "低活跃", cls: "warn" });
    }
    // 老号信息量最低,排最后(徽标最多展示前 3 个)
    if (on.oldAcct && days !== null && days > 365 * 8) out.push({ key: "oldAcct", text: "老号", cls: "" });
    return out;
  }

  // ---- 粉丝质量指数(0-100):名片上的大数字。纯启发式、全部来自公开数字,只是参考,不是判决 ----
  // 四项:粉丝/关注比 35 分、互动率 30 分(样本不足按中间值 15,并标明)、账号年龄 20 分、内容产出 15 分;疑似互粉号扣 15 分。
  function qualityScore(user, stat, now) {
    const ratio = ratioOf(user);
    const rScore = ratio >= 10 ? 35 : ratio >= 3 ? 28 : ratio >= 1 ? 20 : ratio >= 0.5 ? 12 : 5;
    const days = user.createdAt ? (now - new Date(user.createdAt).getTime()) / 86400000 : null;
    const aScore = days === null ? 8 : days >= 1825 ? 20 : days >= 730 ? 15 : days >= 365 ? 10 : days >= 90 ? 6 : 2;
    const er = engagementOf(stat);
    const eScore = er === null ? 15 : er >= 0.03 ? 30 : er >= 0.01 ? 24 : er >= 0.003 ? 16 : er >= 0.001 ? 9 : 3;
    const t = user.tweets;
    const pScore = t === null || t === undefined ? 7 : t >= 3000 ? 15 : t >= 500 ? 11 : t >= 100 ? 7 : 3;
    const farm = user.following >= 1000 && ratio > 0.8 && ratio < 1.25 && user.followers < 5000;
    const score = Math.max(0, Math.min(100, rScore + aScore + eScore + pScore - (farm ? 15 : 0)));
    const label = score >= 80 ? "优质" : score >= 60 ? "良好" : score >= 40 ? "一般" : "存疑";
    return {
      score, label, farm, er,
      parts: [
        { name: "粉丝关注比", got: rScore, max: 35, note: fmtRatio(ratio) },
        { name: "互动率", got: eScore, max: 30, note: er === null ? "样本不足" : (er * 100).toFixed(2) + "%" },
        { name: "账号年龄", got: aScore, max: 20, note: days === null ? "未知" : days >= 365 ? (days / 365).toFixed(1).replace(/\.0$/, "") + " 年" : Math.max(1, Math.round(days / 30.44)) + " 个月" },
        { name: "内容产出", got: pScore, max: 15, note: t === null || t === undefined ? "未知" : Number(t).toLocaleString() + " 条" },
      ],
    };
  }

  // 粉丝量分级 0..4,用于徽标配色
  function tier(followers) {
    if (followers >= 1e6) return 4;
    if (followers >= 1e5) return 3;
    if (followers >= 1e4) return 2;
    if (followers >= 1e3) return 1;
    return 0;
  }

  // 1 万以内显示精确值,以上用"万"、"亿"
  function fmt(n) {
    if (n < 10000) return String(n);
    if (n < 1e8) return (n / 1e4).toFixed(n < 1e5 ? 2 : 1).replace(/\.?0+$/, "") + "万";
    return (n / 1e8).toFixed(2).replace(/\.?0+$/, "") + "亿";
  }

  function fmtRatio(r) {
    return r >= 100 ? String(Math.round(r)) : r >= 10 ? r.toFixed(0) : r.toFixed(1);
  }

  // 淡化条件:疑似互粉号或低活跃号(且对应标签开关打开)
  function shouldDim(tagList) {
    return tagList.some((t) => t.key === "farm" || t.key === "lowActive");
  }

  // 历史变化:在 history(数组 [[ts, followers], ...])里找约 7 天前的基准点
  function deltaFrom(history, current, now) {
    if (!history || history.length < 2) return null;
    const MIN_AGE = 20 * 3600e3;
    const WEEK = 7 * 86400e3;
    let best = null;
    for (const [ts, f] of history) {
      const age = now - ts;
      if (age < MIN_AGE) continue;
      if (!best || Math.abs(age - WEEK) < Math.abs(now - best.ts - WEEK)) best = { ts, f };
    }
    if (!best) return null;
    return { days: Math.max(1, Math.round((now - best.ts) / 86400e3)), diff: current - best.f, base: best.f };
  }

  // ---- 内容方向:按账号简介和刷到过的推文,判断博主主要做什么 ----
  // 词典来自对真实时间线样本的观察:这个圈子几乎人人带"AI",能区分的是"用 AI 做什么"。
  // weight < 1 的方向(泛词多)需要更多证据才显示。拉丁词按单词边界匹配,中文词按子串匹配。
  const DOMAINS = [
    { key: "code", name: "AI编程", weight: 1, kw: ["vibe coding", "vibecoding", "vibe coder", "cursor", "claude code", "codex", "copilot", "windsurf", "程序员", "开发者", "独立开发", "全栈", "前端", "后端", "coding", "developer", "software engineer", "软件工程师", "ai engineer", "engineering", "code", "coder", "programmer", "unity", "开源项目", "编程", "写代码", "程序猿", "github"] },
    { key: "agent", name: "智能体", weight: 1, kw: ["agent", "智能体", "工作流", "workflow", "mcp", "fde", "skills", "skill", "自动化", "n8n", "dify", "coze", "langchain", "openclaw", "multi-agent"] },
    { key: "video", name: "AI视频", weight: 1, kw: ["ai视频", "ai电影", "视频生成", "短视频", "可灵", "即梦", "sora", "veo", "runway", "kling", "seedance", "海螺", "剪辑", "影视", "视效", "分镜", "数字人", "video generation", "ai video", "电影"] },
    { key: "design", name: "AI设计", weight: 1, kw: ["设计师", "设计", "midjourney", "生图", "绘画", "绘图", "插画", "视觉", "海报", "comfyui", "stable diffusion", "flux", "nano banana", "figma", "ui", "ux", "design", "designer", "文生图", "美术"] },
    { key: "model", name: "大模型", weight: 1, kw: ["大模型", "llm", "研究员", "算法", "模型评测", "论文", "本地模型", "强化学习", "rl", "research", "researcher", "机器学习", "deep learning", "transformer", "预训练", "微调", "fine-tuning", "ai研究", "frontier"] },
    { key: "biz", name: "出海变现", weight: 1, kw: ["出海", "变现", "副业", "赚钱", "赚美金", "美金", "美刀", "saas", "增长黑客", "seo", "一人公司", "一人事业", "mrr", "月入", "创业", "startup", "indie", "build in public", "building in public", "arr", "营收"] },
    { key: "tools", name: "AI工具", weight: 1, fallback: true, kw: ["ai工具", "工具实战", "工具分享", "好用工具", "效率工具", "提效", "薅羊毛", "tools", "实用技巧", "教程", "横评", "实测"] },
    { key: "creator", name: "自媒体", weight: 1, kw: ["自媒体", "涨粉", "运营", "内容创作", "公众号", "小红书", "抖音", "社群", "博主", "创作者", "newsletter", "youtube", "youtuber", "播客", "写作"] },
    { key: "invest", name: "投资", weight: 1, kw: ["美股", "a股", "港股", "股票", "投资", "投研", "基金", "量化", "期权", "财经", "宏观", "财报", "交易", "investor", "invest", "stock", "trading", "全球资产"] },
    { key: "web3", name: "Web3", weight: 1, kw: ["web3", "crypto", "btc", "比特币", "eth", "以太坊", "defi", "nft", "链上", "solana", "空投", "airdrop", "铭文", "gamefi", "币圈", "meme", "加密", "dex", "alpha"] },
    { key: "product", name: "产品", weight: 0.8, kw: ["产品经理", "产品", "pm", "apm", "product manager", "product", "用户体验"] },
    { key: "life", name: "成长", weight: 0.5, fallback: true, kw: ["学习", "成长", "读书", "随笔", "日常", "生活", "思考", "复盘", "记录", "认知", "感悟", "长期主义", "life", "journal"] },
    { key: "ai", name: "AI", weight: 0.4, fallback: true, kw: ["ai", "aigc", "人工智能", "gpt", "chatgpt", "claude", "gemini", "deepseek", "grok", "openai", "anthropic"] },
  ];
  const DOMAIN_MIN = 3;   // 加权得分达到才显示:简介命中 1 个词 = 3 分,推文命中 1 条 = 1 分

  const escRx = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function compileDomain(d) {
    return { key: d.key, name: d.name, weight: d.weight, fallback: !!d.fallback, rxs: d.kw.map((w) => /^[\x00-\x7f]+$/.test(w) ? new RegExp("(?<![a-z0-9])" + escRx(w.toLowerCase()) + "(?![a-z0-9])") : new RegExp(escRx(w.toLowerCase()))) };
  }
  const BUILTIN = DOMAINS.map(compileDomain);

  // 自定义方向:每行"名称=关键词1,关键词2"。排在内置之前,权重 1.2(你写的优先)
  const customCache = { text: null, rows: [] };
  function parseCustomDomains(text) {
    if (customCache.text === text) return customCache.rows;     // 词典没变就复用,别每个账号都重新编译
    const out = [];
    String(text || "").split(/\r?\n/).forEach((line, i) => {
      const m = line.match(/^\s*([^=]{1,8}?)\s*[=＝]\s*(.+)$/);
      if (!m) return;
      const kw = m[2].split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
      if (kw.length) out.push(compileDomain({ key: "custom" + i, name: m[1].trim(), weight: 1.2, kw }));
    });
    customCache.text = text; customCache.rows = out;
    return out;
  }

  // 每个方向命中了几个不同的词。"ai 视频"这种中间有空格的先去掉空格
  function domainHits(text, domains) {
    // 先去掉链接和 @账号名(里面的词不是内容,比如 @t3dotcodes),再把"ai 视频"这种中间的空格去掉
    const t = String(text || "").toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/@\w+/g, " ").replace(/ai\s+(?=[\u4e00-\u9fff])/g, "ai");
    const out = {};
    for (const d of domains) { let n = 0; for (const rx of d.rxs) if (rx.test(t)) n++; if (n) out[d.key] = n; }
    return out;
  }

  // bio: 简介文本;tweetScores: { 方向key: 命中的推文条数 }(累计);custom: 自定义词典文本
  // 返回 [{key,name,score}] 从高到低,只含够分数的
  function pickDomains(bio, tweetScores, custom) {
    const domains = [...parseCustomDomains(custom), ...BUILTIN];
    const hits = domainHits(bio, domains);
    const ts = tweetScores || {};
    const rows = [];
    domains.forEach((d, order) => {
      const raw = Math.min(hits[d.key] || 0, 2) * 3 + Math.min(ts[d.key] || 0, 6);
      const score = raw * d.weight;
      if (score >= DOMAIN_MIN) rows.push({ key: d.key, name: d.name, score, order, fallback: d.fallback });
    });
    // 兜底方向(AI工具、成长、泛 AI)只在没有更具体方向时才作数
    const specific = rows.filter((r) => !r.fallback);
    const list = specific.length ? specific : rows;
    return list.sort((a, b) => b.score - a.score || a.order - b.order).map(({ key, name, score }) => ({ key, name, score }));
  }

  // 一条推文属于哪些方向(用来累计 tweetScores)
  function tweetDomains(text, custom) {
    return Object.keys(domainHits(text, [...parseCustomDomains(custom), ...BUILTIN]));
  }

  // ---- 流速:推文发布后平均每小时的浏览量 ----
  const FLOW_TIERS = [
    { emoji: "🌱", name: "萌芽" },
    { emoji: "🍃", name: "起风" },
    { emoji: "🌊", name: "涌浪" },
    { emoji: "🔥", name: "沸腾" },
    { emoji: "🌋", name: "喷发" },
  ];
  const FLOW_ABS = [18, 90, 480, 2400];    // 每小时浏览量的分档线(= 每分钟 0.3 / 1.5 / 8 / 40 次)
  const FLOW_REL = [0.5, 2, 8, 30];        // 每小时、每千粉丝的浏览量
  const FLOW_MIN_AGE_H = 1 / 60;           // 发布不足 1 分钟:太早,不算
  const FLOW_FRESH_MIN_H = 0.25;           // 15 分钟内算"刚发布":浏览量还少,数字不稳,低档位(龟速)会误导,不显示
  const FLOW_MIN_VIEWS = 1;                // 至少 1 次浏览(0 次没有速度可言)。不再设"样本太小不算"的门槛,和别的流速插件一样都显示
  const FLOW_MIN_V = [0, 0, 10, 50, 200];  // 每一档至少要有这么多次浏览才给:样本太少,速度是推出来的,不能把刚发几分钟、几十次浏览的推文标成 沸腾/喷发
  const FLOW_FRESH_H = 24;                 // 24 小时内:"实时流速",带趋势箭头
  const FLOW_MAX_AGE_H = 720;              // 超过 30 天不算。24 小时~30 天之间是"发布以来的平均速度"(old: true)

  // t: { views, createdAt }  返回 null 表示不显示
  function flowOf(t, followers, now, mode) {
    if (!t || !t.createdAt || !(t.views >= FLOW_MIN_VIEWS)) return null;
    const ageH = (now - new Date(t.createdAt).getTime()) / 3600e3;
    if (!(ageH >= FLOW_MIN_AGE_H) || ageH > FLOW_MAX_AGE_H) return null;
    const rate = t.views / ageH;
    const rel = mode === "rel";
    const value = rel ? rate / Math.max((followers || 0) / 1000, 1) : rate;
    const lines = rel ? FLOW_REL : FLOW_ABS;
    let idx = 0;
    while (idx < lines.length && value >= lines[idx]) idx++;
    while (idx > 0 && t.views < FLOW_MIN_V[idx]) idx--;
    return { rate, ageH, tier: idx, old: ageH > FLOW_FRESH_H, fresh: ageH < FLOW_FRESH_MIN_H, ...FLOW_TIERS[idx] };
  }

  // 趋势:用同一条推文的几次观察(浏览量 + 时间),算"最近这一阵"的速度,和发布以来的平均速度比。
  // obs: [{ views, at }, ...] 按时间从早到晚;avgRate:发布以来平均每小时浏览量
  // 基准取"距最新一次观察至少 minGapMs 之前"里最近的一次,间隔太短算出来是噪音。
  function trendOf(obs, avgRate, minGapMs) {
    if (!obs || obs.length < 2 || !(avgRate > 0)) return null;
    const gapMin = minGapMs === undefined ? 120000 : minGapMs;
    const last = obs[obs.length - 1];
    let base = null;
    for (let i = obs.length - 2; i >= 0; i--) {
      if (last.at - obs[i].at >= gapMin) { base = obs[i]; break; }
    }
    if (!base) return null;
    const dv = last.views - base.views;
    if (dv < 10) return null;                                   // 增量太小,不下结论
    const recent = dv / ((last.at - base.at) / 3600e3);
    const ratio = recent / avgRate;
    return { recent, ratio, dir: ratio >= 1.3 ? "up" : ratio <= 0.5 ? "down" : "flat" };
  }

  // 标上显示的速度:每分钟被看多少次(rate 是每小时的)
  function fmtPace(rate) {
    const m = rate / 60;
    return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k" : m >= 10 ? String(Math.round(m)) : m >= 1 ? m.toFixed(1).replace(/\.0$/, "") : "<1";
  }

  // ---- 潜力值:被看次数是粉丝数的几倍,再按发出多久打个折 ----
  // 用来找"能复刻的帖子"。和流速不同:流速只看快不快(大号天然快),潜力只看"超出粉丝盘子多少",
  // 粉丝少、却被看了很多次,说明是内容本身被推荐出去了,换谁发都有机会。不看粉丝质量,只看粉丝多少。
  // 档位按倍数每档约 ×3(对数上均匀,和流速标的分档思路一样),最上面加一档 ≥1000。用 20 个账号 3783 条原创帖核过分布(粉丝数用现在的):
  //   <1 倍 89%、1~3 倍 5.9%、3~10 倍 2.8%、10~30 倍 1.2%、30~100 倍 0.6%、≥100 倍 0.2%。
  //   ≥300 倍的几乎都是点赞率极低的投放帖,所以 100 以上不再细分,交给「疑似投放」去筛。
  // 每一档都显示(和流速标一样),只有最高三档带动效;「低粉新爆」另外单独带最猛的动效。
  const POT_TIERS = [
    { emoji: "🫧", name: "圈内" },   // 被看次数还没粉丝多
    { emoji: "🔹", name: "圈边" },   // 刚过粉丝数,还在粉丝圈子附近
    { emoji: "💠", name: "破圈" },   // 好几倍了才算破圈
    { emoji: "✨", name: "出圈" },
    { emoji: "💎", name: "爆款" },
    { emoji: "👑", name: "神帖" },
    { emoji: "🏆", name: "传奇" },   // ≥1000:粉丝按 1000 起算,所以至少被看 100 万次
  ];
  const POT = {
    lines: [1, 3, 10, 30, 100, 1000],    // 打折后的潜力值分档线
    // 粉丝不到 1000 的按 1000 算:把"被看次数本身够不够多"也算进来。21 粉被看 8000 次,按真实粉丝是 386 倍,
    // 可 8000 次算不上爆;按 1000 算是 8 倍(💠 破圈)。这样每一档自带浏览量门槛:✨ 至少 1 万次、💎 3 万、👑 10 万、🏆 100 万,
    // 标上的数和颜色也始终对得上(不用再"浏览量不够就降档")。粉丝过千的号不受影响
    fanFloor: 1000,
    hot: { maxAgeH: 72, minTimes: 10 },   // 短时间内的低粉爆贴:3 天内、≥10 倍(粉丝按 1000 起算,所以至少 1 万次)、作者在"低粉"线以内、不是回复
    ad: { minViews: 50000, maxLikeRate: 0.001 },           // 疑似花钱投放:5 万次以上,点赞率却不到 0.1%(自然帖子一般 0.3%~2%;实测投放帖多在 0.01%~0.09%)
  };
  // 时间折扣:1 / √(1 + 天数/30)。昨天 ≈ 不打折,7 天 9 折,30 天 7 折,90 天 5 折,一年约 3 折
  function potAgeWeight(ageH) { return 1 / Math.sqrt(1 + Math.max(0, ageH) / 24 / 30); }

  // t: { views, likes, createdAt, replyTo, promoted };返回 null 表示不显示(没有浏览量、时间不对)
  function potentialOf(t, followers, now, maxFans) {
    if (!t || !t.createdAt || !(t.views >= 1) || !(followers >= 0)) return null;
    const ageH = (now - new Date(t.createdAt).getTime()) / 3600e3;
    if (!(ageH >= 1 / 60)) return null;
    const times = t.views / Math.max(followers, POT.fanFloor);
    const weight = potAgeWeight(ageH);
    const score = times * weight;
    let tier = 0;
    while (tier < POT.lines.length && score >= POT.lines[tier]) tier++;
    const likeRate = t.likes >= 0 && t.views > 0 ? t.likes / t.views : null;
    const promoted = !!t.promoted;
    const ad = promoted || (likeRate !== null && t.views >= POT.ad.minViews && likeRate < POT.ad.maxLikeRate);
    const lowFan = followers <= (Number(maxFans) || 5000);
    const reply = !!t.replyTo;
    if (tier === 0 && !ad) return null;   // 被看次数还没粉丝多:约九成帖子都在这档,标出来只是噪音(投放照样提醒)
    const hot = !ad && !reply && lowFan && ageH <= POT.hot.maxAgeH && times >= POT.hot.minTimes;
    return { times, weight, score, tier, ageH, likeRate, ad, promoted, lowFan, reply, hot, floored: followers < POT.fanFloor, ...POT_TIERS[tier] };
  }
  // 倍数的写法:≥10 取整,<10 留一位小数
  function fmtTimes(x) { return x >= 10 ? String(Math.round(x)) : x >= 0.1 ? x.toFixed(1).replace(/\.0$/, "") : "<0.1"; }

  // TA 平时的水平:同一作者已经"发酵完"(发出 ≥24 小时、≤90 天)的其它推文,浏览量的中位数。样本不足 3 条返回 null。
  // items: [{ id, views, createdAt }];selfId 本条不算进去
  function usualViews(items, selfId, now) {
    const v = [];
    for (const t of items || []) {
      if (t.id === selfId || !(t.views >= 1) || !t.createdAt) continue;
      const ageH = (now - new Date(t.createdAt).getTime()) / 3600e3;
      if (ageH >= 24 && ageH <= 2160) v.push(t.views);
    }
    if (v.length < 3) return null;
    v.sort((a, b) => a - b);
    const mid = v.length >> 1;
    return { median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, n: v.length };
  }

  function fmtRate(r) {
    return r >= 10000 ? (r / 1000).toFixed(0) + "k" : r >= 1000 ? (r / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(Math.round(r));
  }

  // ---- 原创内容奖励进度 ----
  // 页面上写的是「373.1K」这样的缩写(精度到 100)。K/M/万 都认。
  function parseCount(s) {
    const m = /^\s*([\d][\d,]*(?:\.\d+)?)\s*([KkMm万wW])?\s*$/.exec(String(s || ""));
    if (!m) return null;
    const n = parseFloat(m[1].replace(/,/g, ""));
    const u = (m[2] || "").toLowerCase();
    const v = u === "k" ? n * 1e3 : u === "m" ? n * 1e6 : (u === "万" || u === "w") ? n * 1e4 : n;
    return isFinite(v) ? Math.round(v) : null;
  }
  const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);   // 和 X 的统计日一样按 UTC 划分
  // rec: { target, v, at, days: { "YYYY-MM-DD": { v, at } } }。累计数是「过去 90 天」滚动的,相邻两天的差 = 净变化(含到期移出),不是当天新增
  function rewardSummary(rec, now) {
    // 已加入计划:奖励页变成「累计收益发放 / 下次发放日期」,没有累计曝光数了。以后只看发放信息(见 payoutSummary)
    if (rec && rec.state === "joined" && rec.joined && (rec.stateAt || 0) >= (rec.at || 0)) return { phase: "joined", eligible: true, reached: true, stateAt: rec.stateAt || 0, at: rec.at || 0, v: rec.v || 0, target: rec.target || 500000, pct: 100, remain: 0, bars: [], n: 0, avg: null, etaDays: null, stale: false };
    if (!rec || !(rec.v >= 0)) return null;
    const target = rec.target > 0 ? rec.target : 500000;
    const days = rec.days || {};
    const keys = Object.keys(days).sort();
    const lastDay = keys.length ? keys[keys.length - 1] : dayKey(rec.at || now);   // 以最近一条每日记录为准(X 在 UTC 02:30 后才更新,读到的算「昨天」的累计)
    const bars = [];
    for (let i = 6; i >= 0; i--) {
      const d = dayKey(new Date(lastDay + "T00:00:00Z").getTime() - i * 86400e3);
      const p = dayKey(new Date(lastDay + "T00:00:00Z").getTime() - (i + 1) * 86400e3);
      bars.push({ day: d, diff: days[d] && days[p] ? days[d].v - days[p].v : null });
    }
    const diffs = bars.filter((b) => b.diff !== null).map((b) => b.diff);
    const avg = diffs.length >= 3 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : null;
    const remain = Math.max(0, target - rec.v);
    const etaDays = remain === 0 ? 0 : avg !== null && avg > 0 ? Math.ceil(remain / avg) : null;
    // 达标后 X 的奖励页改成「让帖子开始为你赚取收益 / 申请加入 / 下一步」,页面上不再有累计数:这时记的是状态 eligible(比最后一次读到的数更新才算)
    const phase = (rec.state === "eligible" || rec.state === "pending") && (rec.stateAt || 0) >= (rec.at || 0) ? rec.state : "progress";   // progress 进度中 / eligible 已达标可申请 / pending 已申请、审核中
    const eligible = phase !== "progress";
    return { phase, eligible, stateAt: rec.stateAt || 0, v: rec.v, target, pct: eligible ? 100 : Math.min(100, rec.v / target * 100), remain: eligible ? 0 : remain, reached: eligible || rec.v >= target, bars, avg, n: diffs.length, etaDays, at: rec.at || 0, stale: now - (rec.at || 0) > 36 * 3600e3 };
  }
  // X 每天 UTC 02:30(北京时间 10:30)后才更新奖励累计。这之后读到的数记为「昨天」的累计;之前读到的是旧数,不写进每日历史。返回应写入的日期,或 null
  function rewardDayFor(at) {
    const d = new Date(at);
    if (d.getUTCHours() * 60 + d.getUTCMinutes() < 150) return null;
    return dayKey(at - 86400e3);
  }
  // 发放窗口内(要盯着页面等「下次发放日期」更新):后台放宽每天次数和间隔
  function autoUrgent(rw, now) {
    if (!rw || rw.state !== "joined" || !rw.joined || !rw.joined.next) return false;
    const moment = Date.parse(rw.joined.next + "T00:00:00Z") + PAYOUT_HOUR * 3600e3;
    return now >= moment - 3600e3 && now < moment + 48 * 3600e3;
  }
  // 每天自动更新:此刻应该已有的最新一天(UTC 02:30 前是前天,之后是昨天)还没记的,返回要去读的页面 ["reward","daily"]
  function autoNeed(rw, dl, now) {
    const expect = dayKey(now - 2.5 * 3600e3 - 86400e3);
    const need = [];
    // 已加入计划:累计数没有了,奖励页只会在「发放日」之后变。平时不去开;发放日过了才去读一次(X 还没更新就一天最多再试一次)。
    // 账号分析页一次返回约 27 天的每日曝光,所以 3 天读一次就一天都不会漏,不用天天读。
    if (rw && rw.state === "joined" && rw.joined) {
      const read = rw.stateAt || 0;
      const nextMs = rw.joined.next ? Date.parse(rw.joined.next + "T00:00:00Z") : 0;
      // 发放前后:X 还没把「下次发放日期」改掉(= 还没发)时,从发放时刻前 1 小时起每 2 小时读一次,发放后页面日期一变就停;超过 2 天还没变,退回一天一次
      const moment = nextMs + PAYOUT_HOUR * 3600e3;
      const gap = now < moment + 48 * 3600e3 ? 2 * 3600e3 : 86400e3;
      if (!nextMs ? now - read > 86400e3 : (now >= moment - 3600e3 && now - read > gap) || now - read > 21 * 86400e3) need.push("reward");
      if (!dl || !dl.at || now - dl.at > 3 * 86400e3) need.push("daily");
      return need;
    }
    const eligibleFresh = rw && (rw.state === "eligible" || rw.state === "pending") && now - (rw.stateAt || 0) < 20 * 3600e3;   // 已达标:今天看过一次就够了,别反复去开页面
    if (!eligibleFresh && (!rw || !rw.days || (!rw.days[expect] && rewardDayFor(now) !== null))) need.push("reward");
    if (!dl || !dl.days || !dl.days[expect]) need.push("daily");
    return need;
  }
  // 账号分析页的「每日曝光」响应:current_time_series 里 engagement_type 为 Displayed 的就是曝光,is_engaging_user_verified 区分蓝 V;timestamp 是 UTC 日。
  // 整体曝光 = 蓝 V + 非蓝 V。返回 { "YYYY-MM-DD": { t: 整体, v: 蓝V } },没有就返回 null
  function parseOverviewDaily(json) {
    const r = json && json.data && json.data.viewer_v2 && json.data.viewer_v2.user_results && json.data.viewer_v2.user_results.result;
    const ts = r && r.current_time_series;
    if (!Array.isArray(ts)) return null;
    const days = {}; let n = 0;
    for (const e of ts) {
      if (!e || e.engagement_type !== "Displayed" || !(Number(e.count) >= 0) || !e.timestamp) continue;
      const d = new Date(Number(e.timestamp)).toISOString().slice(0, 10);
      const o = days[d] || (days[d] = { t: 0, v: 0 });
      o.t += Number(e.count);
      if (e.is_engaging_user_verified === true || e.is_engaging_user_verified === "true") o.v += Number(e.count);
      n++;
    }
    return n ? days : null;
  }
  // 弹窗里的每日表:最近 7 个完整的 UTC 日(到昨天为止),每天 整体曝光 / 蓝 V 曝光 / 计入奖励(奖励累计的净变化)
  function rewardDaily(rec, daily, now) {
    const today = dayKey(now), t0 = new Date(today + "T00:00:00Z").getTime();
    const dd = (daily && daily.days) || {}, rd = (rec && rec.days) || {};
    const out = [];
    for (let i = 7; i >= 1; i--) {
      const d = dayKey(t0 - i * 86400e3), p = dayKey(t0 - (i + 1) * 86400e3);
      out.push({ day: d, total: dd[d] ? dd[d].t : null, verified: dd[d] ? dd[d].v : null, counted: rd[d] && rd[p] ? rd[d].v - rd[p].v : null });
    }
    return out;
  }

  // 粉丝达标预测:用本地记录的粉丝数变化,算近两周平均每天涨多少、到下一档还要几天
  const FOLLOW_LADDER = [500, 1000, 2000, 3000, 5000, 10000, 20000, 30000, 50000, 100000, 200000, 300000, 500000, 1000000, 2000000];
  function followerEta(arr, now) {
    if (!arr || arr.length < 2) return null;
    const last = arr[arr.length - 1];
    let base = null;
    for (const p of arr) { if (now - p[0] <= 14 * 86400e3 && last[0] - p[0] >= 20 * 3600e3) { base = p; break; } }
    if (!base) return null;
    const spanDays = (last[0] - base[0]) / 86400e3;
    const perDay = (last[1] - base[1]) / spanDays;
    const next = FOLLOW_LADDER.find((x) => x > last[1]) || null;
    return { cur: last[1], perDay, spanDays, next, etaDays: next && perDay > 0 ? Math.ceil((next - last[1]) / perDay) : null };
  }

  // ---- 已加入计划后的奖励页:累计收益发放 / 付款记录 / 下次发放日期 ----
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const pad2 = (n) => String(n).padStart(2, "0");
  // 页面上的日期写法(英文 Dec 18, 2026 / 2026-12-18 / 2026年12月18日 / 12/18/2026)统一成 YYYY-MM-DD;认不出来返回 null
  function parseDateText(s) {
    s = String(s || "").trim();
    let m, y, mo, d;
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s))) { mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; d = +m[2]; y = +m[3]; }
    else if ((m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s))) { d = +m[1]; mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; y = +m[3]; }
    else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { mo = +m[1]; d = +m[2]; y = +m[3]; }
    else return null;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2100)) return null;
    return `${y}-${pad2(mo)}-${pad2(d)}`;
  }
  const parseMoney = (s) => { const m = /^\s*(?:US)?\$\s*([\d,]+(?:\.\d{1,2})?)\s*$/.exec(String(s || "")); return m ? parseFloat(m[1].replace(/,/g, "")) : null; };
  // tokens:奖励页上按顺序排列的一个个文字片段。已加入时页面大致是:「$0.00 / 累计收益发放 / 付款 / (付款记录…) / 下次发放日期 / Dec 18, 2026」
  // 返回 { total, next, payments:[{d,a}], raw } 或 null(不是这种页面)。付款记录我还没见过真实样子(目前是空的),所以按「金额 + 最近的日期」配对,并把原始片段留在 raw 里供排查
  function parseJoinedPage(tokens) {
    const t = (tokens || []).map((s) => String(s).trim()).filter(Boolean);
    const iNext = t.findIndex((s) => /^(下次发放日期|Next payout( date)?)$/i.test(s));
    const iTotal = t.findIndex((s) => /^(累计收益发放|Total (earnings|payouts?)( paid)?)$/i.test(s));
    const iPay = t.findIndex((s) => /^(付款|Payments?|Payouts?)$/i.test(s));
    if (iNext < 0 && iTotal < 0) return null;
    let total = null;
    if (iTotal >= 0) {
      for (let i = iTotal - 1; i >= Math.max(0, iTotal - 3) && total === null; i--) total = parseMoney(t[i]);
      for (let i = iTotal + 1; i <= Math.min(t.length - 1, iTotal + 2) && total === null; i++) total = parseMoney(t[i]);
    }
    let next = null;
    if (iNext >= 0) for (let i = iNext + 1; i < Math.min(t.length, iNext + 4) && !next; i++) next = parseDateText(t[i]);
    const payments = [], raw = [];
    if (iPay >= 0) {
      const seg = t.slice(iPay + 1).filter((_, k) => { const g = iPay + 1 + k; return g !== iNext && g !== iNext + 1; });   // 去掉「下次发放日期」和它后面的日期
      // 付款记录是「金额 / 日期」一行一行排着的;连续 3 个既不是金额也不是日期的片段(比如右侧栏的「推荐关注」)就说明付款记录结束了
      let cut = seg.length, other = 0;
      for (let i = 0; i < Math.min(seg.length, 40); i++) { if (parseMoney(seg[i]) !== null || parseDateText(seg[i])) other = 0; else if (++other >= 3) { cut = i - 2; break; } }
      seg.length = Math.min(cut, 40);
      raw.push(...seg.slice(0, 12));
      // 按页面顺序两两配对,每个金额、每个日期只用一次(网页版是「金额 → 日期」一行行排,反过来排的也认)。
      // 以前是「金额配最近的日期」:两笔以上时,中间的金额离上一行和自己这行的日期一样近,会配到上一行的日期
      let open = null;
      for (const s of seg) {
        const a = parseMoney(s), d = a === null ? parseDateText(s) : null;
        if (a === null && !d) continue;
        const cur = a !== null ? { a } : { d };
        if (open && ("a" in open) !== ("a" in cur)) { payments.push({ d: cur.d || open.d, a: "a" in cur ? cur.a : open.a }); open = null; }
        else open = cur;
      }
    }
    const seen = new Set(), uniq = payments.filter((p) => { const k = p.d + "|" + p.a; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => (a.d < b.d ? -1 : 1));
    return { total, next, payments: uniq, raw };
  }
  // 一个发放日只有一笔。旧版本配错过(把上一期的金额又记到了新日期上),本地存的错记录要在读取时挑掉:
  // 同一天有多笔时,去掉「金额在别的日期也出现过」的那笔
  function cleanPayments(list) {
    const all = list || [];
    return all.filter((p) => {
      const same = all.filter((q) => q.d === p.d);
      if (same.length < 2) return true;
      const elsewhere = (x) => all.some((q) => q.d !== x.d && q.a === x.a);
      return same.every(elsewhere) || !elsewhere(p);
    });
  }
  // 存盘时合并:页面上这次读到的日期以页面为准,页面上没列出的旧记录保留
  function mergePayments(old, fresh) {
    const dates = new Set((fresh || []).map((p) => p.d)), seen = new Set();
    return cleanPayments([...(old || []).filter((p) => !dates.has(p.d)), ...(fresh || [])])
      .filter((p) => { const k = p.d + "|" + p.a; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-40);
  }
  // 本期发放周期:X 每两周结算一次,每个人的发放日不一样。周期不用猜:页面直接给了「下次发放日期」,往前推 14 天就是本期起点。
  // 本期已累计的蓝 V 曝光 = 本期内每天的蓝 V 曝光之和(来自账号分析页)。折算美元:要有最近一次发放才行——用「那次发放金额 ÷ 那一期的蓝 V 曝光」当单价。
  // 单价不是固定的(X 说不同订阅等级用户看到的价值不同),所以只是粗估。
  function payoutSummary(rec, daily, now) {
    const j = rec && rec.joined;
    if (!j) return null;
    const DAY = 864e5, PERIOD = 14, MIN = 30;
    const nextMs = j.next ? Date.parse(j.next + "T00:00:00Z") : null;       // 页面上的日期(美国日期)的零点
    const dd = (daily && daily.days) || {};
    let daysLeft = null, dayIdx = null, overdue = false, sumV = 0, sumT = 0, known = 0, expected = 0;
    if (nextMs) {
      const start = nextMs - PERIOD * DAY, todayMs = new Date(dayKey(now) + "T00:00:00Z").getTime();
      overdue = now >= nextMs + PAYOUT_HOUR * 3600e3;   // 实际发放时刻 = 页面日期当天 UTC 16:00(你第一笔:页面写 12/18,北京时间 12/19 零点到账)
      daysLeft = Math.max(0, Math.ceil((nextMs - now) / DAY));
      dayIdx = Math.min(PERIOD, Math.max(1, Math.floor((now - start) / DAY) + 1));
      for (let ms = start; ms < Math.min(nextMs, todayMs); ms += DAY) { expected++; const d = dd[dayKey(ms)]; if (d) { sumV += d.v; sumT += d.t; known++; } }
    }
    const pays = cleanPayments(j.payments).slice().sort((a, b) => (a.d < b.d ? -1 : 1));
    const last = pays[pays.length - 1];
    let rate = null;
    if (last && last.a > 0) {
      const pe = Date.parse(last.d + "T00:00:00Z"), ps = pe - PERIOD * DAY;
      let sv = 0, k = 0;
      for (let ms = ps; ms < pe; ms += DAY) { const d = dd[dayKey(ms)]; if (d) { sv += d.v; k++; } }
      if (k >= PERIOD * 0.8 && sv > 0) rate = last.a / sv;   // 那一期的每日曝光记得够全才折算
    }
    const est = rate !== null ? rate * sumV : null;
    const projected = rate !== null && known > 0 ? rate * (sumV / known) * PERIOD : null;
    return { total: j.total, next: j.next || "", daysLeft, dayIdx, period: PERIOD, overdue, sumV, sumT, known, expected, payments: pays.slice(-5).reverse(), rate, est, projected, min: MIN, below: projected !== null && projected < MIN, at: j.at || 0 };
  }

  // ---- 本期收益预估 ----
  // 收益 = 合格曝光 × 单价。合格曝光能从你自己的数据推出来;单价 X 没公布过,所以:
  //   第一笔发放之前:用社区的说法给一个「区间」,明确标「把握低」,并反推「要过最低发放额需要多少曝光」(这一项是准的);
  //   有了发放记录:改用你自己的真实单价(发放金额 ÷ 那一期蓝 V 曝光),区间按你自己的波动算,每期还会对比「估的 vs 实际」。
  // 社区的说法(每千次合格曝光多少美元):Circleboom 文章称中位数 $0.79,多数在 $0.55~$1.27。它是卖排期工具的公司,没写样本,无法验证;
  // 旧的分成计划有创作者说每百万曝光 $8~12(每千次约 1 美分),差了近 100 倍。X 官方没有公布过。
  // 2026-12 更新:作者的第一笔真实发放 $376.41,对应约 17.8 万蓝 V 曝光 → 每千次蓝 V 曝光约 $2.1,按合格比例 75% 折成每千次合格曝光约 $2.8。
  // 比社区说法(中位 $0.79)高近 4 倍,所以默认区间改成:低端取社区低值 $0.55,高端取这个实测值附近 $3.0,中位取两者几何平均 ≈ $1.5。
  // 只有一个实测样本,别当成通用单价:每个人的观众里 Super / Plus 订阅比例不同,价值不同。有了你自己的发放记录就以你自己的为准。
  const PRIOR_PER_K = { low: 0.55, mid: 0.79, high: 1.27 };   // 社区说法(每千次合格曝光):Circleboom 文章称中位 $0.79、多数 $0.55~$1.27,无法验证
  // 参考表:真实发放换算出来的「每千次蓝 V 曝光多少美元」。每个人的单价不一样(观众里 Super / Plus 订阅的比例不同),没有发放记录的人只能参考别人。
  // 怎么增加:用户发放后在弹窗里点「复制我的校准数据」,愿意的话发给开发者,整理后加到这里,随版本更新。不自动上传任何东西。
  // t = 当时的粉丝量级, k = 每千次蓝 V 曝光的美元数, n = 样本里有几期发放
  const RATE_REFS = [
    { t: "2K–5K", k: 2.1, n: 1, when: "2026-12", note: "作者第一笔发放 $376.41,约 17.8 万蓝 V 曝光" },
  ];
  const DEFAULT_QUAL = 0.7;
  const PAYOUT_HOUR = 16;   // 发放实际发生在页面日期当天的 UTC 16:00(= 美国太平洋时间 8 点 = 北京时间次日 0 点),按作者第一笔的观察
  // 没有发放记录、也没填单价时的默认区间(每蓝 V 曝光多少美元)。
  // 社区说法换算到蓝 V 曝光(× 合格比例 f);有参考表就拿真实发放的数当主要依据:高端 = 取社区高端和参考表最大值(×1.3 留余量)里大的,
  // 低端 = 取社区低端和参考表最小值里小的,中位 = 参考表 ≥3 条用中位数,1~2 条就和社区中位取几何平均(只有个别样本,不全信)
  function priorPerVerified(f) {
    const cLow = PRIOR_PER_K.low / 1000 * f, cMid = PRIOR_PER_K.mid / 1000 * f, cHigh = PRIOR_PER_K.high / 1000 * f;
    const real = RATE_REFS.map((r) => r.k / 1000);
    if (!real.length) return { low: cLow, mid: cMid, high: cHigh, refs: 0 };
    const rMid = medianOf(real);
    return { low: Math.min(cLow, Math.min(...real)), mid: real.length >= 3 ? rMid : Math.sqrt(cMid * rMid), high: Math.max(cHigh, Math.max(...real) * 1.3), refs: real.length };
  }
  const medianOf = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };   // 偶数个取中间两个的平均(只取一个的话,两笔发放时中位 = 最高价,预估一直偏高)
  // 合格曝光 ÷ 蓝 V 曝光:取加入前每天「奖励累计的变化」除以「当天蓝 V 曝光」的中位数(去重、只算原创、只算首页,所以小于 1)。样本不够就按 70% 假设
  function qualRatio(rec, daily) {
    const days = (rec && rec.days) || {}, dd = (daily && daily.days) || {};
    const rs = [];
    for (const d of Object.keys(days)) {
      const p = dayKey(Date.parse(d + "T00:00:00Z") - 864e5);
      if (!days[p] || !dd[d] || !(dd[d].v > 0)) continue;
      const diff = days[d].v - days[p].v;
      if (diff > 0) rs.push(diff / dd[d].v);
    }
    if (rs.length < 4) return { f: DEFAULT_QUAL, n: rs.length, measured: false };
    return { f: Math.min(1, Math.max(0.3, medianOf(rs))), n: rs.length, measured: true };
  }
  // 一笔发放对应的「每蓝 V 曝光多少美元」:发放金额 ÷ 那一期(发放日前 14 天)的蓝 V 曝光;那一期的每日曝光记得不够全就返回 null
  function payRate(p, dd) {
    if (!p || !(p.a > 0)) return null;
    const pe = Date.parse(p.d + "T00:00:00Z"), DAY = 864e5;
    let sv = 0, k = 0;
    for (let ms = pe - 14 * DAY; ms < pe; ms += DAY) { const d = dd[dayKey(ms)]; if (d) { sv += d.v; k++; } }
    // 那一期的每日曝光记得 7 天以上就能折算(缺的天按已有天数的日均补齐);太少就不折算
    return k >= 7 && sv > 0 ? p.a / (sv * 14 / k) : null;
  }
  function incomeForecast(rec, daily, now, opt) {
    const ps = payoutSummary(rec, daily, now);
    if (!ps || !ps.dayIdx) return null;
    const dd = (daily && daily.days) || {};
    const q = qualRatio(rec, daily);
    const out = { period: ps.period, dayIdx: ps.dayIdx, daysLeft: ps.daysLeft, known: ps.known, expected: ps.expected, sumV: ps.sumV, min: ps.min, next: ps.next, f: q.f, fMeasured: q.measured, fN: q.n, mode: "none" };
    if (!(ps.known > 0)) return out;                       // 本期还没有每日曝光
    out.vFull = (ps.sumV / ps.known) * ps.period;          // 整期蓝 V 曝光预计(按已记天数的日均)
    // 上一期(再往前 14 天)的蓝 V 曝光:钱比上次多还是少,看的就是它。记得不够 12 天就不比
    const start = Date.parse(ps.next + "T00:00:00Z") - ps.period * 864e5;
    let pv = 0, pk = 0;
    for (let i = 1; i <= ps.period; i++) { const d = dd[dayKey(start - i * 864e5)]; if (d) { pv += d.v; pk++; } }
    out.prevV = pk >= 12 && pv > 0 ? pv * ps.period / pk : null;
    const rs = cleanPayments(rec.joined.payments).map((p) => payRate(p, dd)).filter((x) => x !== null);
    let per;                                               // 每蓝 V 曝光多少美元
    if (rs.length) {
      const mid = medianOf(rs);
      per = rs.length >= 2 ? { low: Math.min(...rs), mid, high: Math.max(...rs) } : { low: mid * 0.5, mid, high: mid * 1.5 };   // 只有一笔:没法知道波动,先留 ±50%
      out.mode = "calibrated"; out.confidence = rs.length >= 3 ? "高" : "中"; out.payN = rs.length;
    } else if (opt && opt.userRate > 0) {                  // 你自己填的单价(每千次蓝 V 曝光多少美元):上下留 ±30%
      per = { low: opt.userRate * 0.7 / 1000, mid: opt.userRate / 1000, high: opt.userRate * 1.3 / 1000 };
      out.mode = "manual"; out.confidence = "按你填的单价";
    } else {
      per = priorPerVerified(q.f); out.refs = per.refs;
      out.mode = "prior"; out.confidence = "低";
    }
    out.userRateIgnored = !!(rs.length && opt && opt.userRate > 0);   // 已经有真实发放,你填的单价没用上
    out.per = per;
    out.soFar = { low: ps.sumV * per.low, mid: ps.sumV * per.mid, high: ps.sumV * per.high };
    out.full = { low: out.vFull * per.low, mid: out.vFull * per.mid, high: out.vFull * per.high };
    out.needV = ps.min / per.mid;                          // 按中位单价,拿到最低发放额需要的整期蓝 V 曝光
    out.needVLow = ps.min / per.low;                       // 单价取低端时需要的
    out.coverage = out.vFull / out.needV;                  // 预计曝光 ÷ 所需曝光
    out.verdict = out.full.low >= ps.min ? "likely" : out.full.high < ps.min ? "unlikely" : "maybe";
    return out;
  }
  // 「复制我的校准数据」:最近一笔发放折算出来的单价,不含账号名。你自己决定发不发给开发者(用来整理参考表)
  function calibrationSample(rec, daily, followers, now) {
    const j = rec && rec.joined;
    if (!j || !(j.payments || []).length) return null;
    const dd = (daily && daily.days) || {};
    const p = cleanPayments(j.payments).slice().sort((a, b) => (a.d < b.d ? -1 : 1)).pop();
    const rate = payRate(p, dd);
    if (rate === null) return null;
    const pe = Date.parse(p.d + "T00:00:00Z");
    let sv = 0, k = 0;
    for (let ms = pe - 14 * 864e5; ms < pe; ms += 864e5) { const d = dd[dayKey(ms)]; if (d) { sv += d.v; k++; } }
    const tier = !(followers > 0) ? "未知" : followers < 1000 ? "<1K" : followers < 2000 ? "1K–2K" : followers < 5000 ? "2K–5K" : followers < 10000 ? "5K–10K" : followers < 50000 ? "10K–50K" : "50K+";
    const q = qualRatio(rec, daily);
    const perK = rate * 1000;
    const lines = ["粉丝透镜 · 单价校准样本", `发放日期(页面上的日期):${p.d}`, `发放金额:$${p.a.toFixed(2)}`, `那一期的蓝 V 曝光:约 ${Math.round(sv * 14 / k).toLocaleString()}(记了 ${k}/14 天${k < 14 ? ",缺的按日均补齐" : ""})`,
      `每千次蓝 V 曝光:$${perK.toFixed(2)}`, `合格比例(你加入前测的):${q.measured ? Math.round(q.f * 100) + "%" : "没测到"}`, `粉丝量级:${tier}`, "(不含账号名;愿意的话把这段发给开发者,用来整理参考表)"];
    return { text: lines.join("\n"), perK, tier, amount: p.a, date: p.d };
  }

  // 每天(popup 打开时、后台定时检查时)把当期的预估存一份快照,发放之后拿来和实际对比。fc: { 发放日: { dayIdx, low, mid, high, mode, at } }
  function snapshotForecast(rec, daily, fc, now, opt) {
    const f = incomeForecast(rec, daily, now, opt);
    if (!f || f.mode === "none" || !f.next) return null;
    const cur = (fc || {})[f.next];
    if (cur && cur.dayIdx > f.dayIdx) return null;        // 保留这一期里最晚(最准)的那一份
    if (cur && cur.dayIdx === f.dayIdx && Math.abs(cur.mid - f.full.mid) <= Math.max(0.01, cur.mid * 0.01)) return null;   // 没变化就不重复写
    const out = Object.assign({}, fc || {});
    out[f.next] = { dayIdx: f.dayIdx, low: f.full.low, mid: f.full.mid, high: f.full.high, mode: f.mode, at: now };
    const keys = Object.keys(out).sort();
    while (keys.length > 8) delete out[keys.shift()];
    return out;
  }
  // 发放后:把当时的预估和实际发的对比。发放日期和预估快照的日期差 2 天以内就算同一期
  function forecastReview(payments, fc) {
    const out = [];
    for (const p of cleanPayments(payments)) {
      const t = Date.parse(p.d + "T00:00:00Z");
      const key = Object.keys(fc || {}).find((k) => Math.abs(Date.parse(k + "T00:00:00Z") - t) <= 2 * 864e5);
      if (!key) continue;
      const s = fc[key];
      out.push({ d: p.d, actual: p.a, mid: s.mid, low: s.low, high: s.high, mode: s.mode, dayIdx: s.dayIdx, err: s.mid > 0 ? (p.a - s.mid) / s.mid : null, inRange: p.a >= s.low && p.a <= s.high });
    }
    return out.sort((a, b) => (a.d < b.d ? 1 : -1));
  }

  // 粉丝数历史的存储格式:每个账号一串「分钟(36进制):粉丝数(36进制)」用 ; 隔开。
  // 原来是 [[时间戳, 粉丝数], ...] 的嵌套数组:3000 个账号 × 24 个点 = 7 万多个小数组,Chrome 每次读写都要逐个转换,弹窗和页面都会被拖慢;
  // 换成每个账号一个字符串,转换量少两个数量级,体积也小一半。读的时候两种格式都认。
  const encHist = (arr) => arr.map((p) => Math.round(p[0] / 60000).toString(36) + ":" + Math.max(0, Math.round(p[1])).toString(36)).join(";");
  const decHist = (v) => Array.isArray(v) ? v : typeof v === "string" && v ? v.split(";").map((s) => { const i = s.indexOf(":"); return [parseInt(s.slice(0, i), 36) * 60000, parseInt(s.slice(i + 1), 36)]; }).filter((p) => p[0] > 0 && p[1] >= 0) : [];

  const api = { cleanPayments, mergePayments, calibrationSample, priorPerVerified, RATE_REFS, payRate, autoUrgent, qualRatio, incomeForecast, snapshotForecast, forecastReview, PRIOR_PER_K, parseDateText, parseJoinedPage, payoutSummary, encHist, decHist, parseCount, rewardSummary, rewardDayFor, autoNeed, parseOverviewDaily, rewardDaily, followerEta, FOLLOW_LADDER, pickDomains, tweetDomains, parseCustomDomains, DOMAINS, FLOW_TIERS, flowOf, POT, POT_TIERS, potAgeWeight, potentialOf, fmtTimes, trendOf, fmtRate, DEFAULTS, mergeSettings, extract, tags, tier, fmt, fmtRatio, ratioOf, engagementOf, shouldDim, deltaFrom, qualityScore, fmtPace, usualViews, statusOf, tweetsSummary };
  if (typeof module !== "undefined") module.exports = api;
  else root.FollowerLensParse = api;
})(typeof window !== "undefined" ? window : globalThis);
