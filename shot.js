// 推文截图:把一条推文排成好看的图片(12 套样式),预览后下载或复制。
// 画法:先用 HTML + CSS 排版(放在 shadow root 里,不受 X 和插件样式影响),再把同一段 HTML 装进 SVG 画到 canvas 上导出,
// 所以看到什么就导出什么。图片(头像、配图)先转成 data: 地址,除了向 X 的图片服务器取这些图,不联网。
(() => {
  const W = 540, MIN_H = 675, S = 2;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 用表情开头的行(💰 靠…赚了…)分成两栏:换行后和文字对齐,不会顶到表情下面
  const EMOJI_LINE = /^((?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*))[ \t]*(\S.*)$/u;
  function lines(list) {
    let out = "", plain = false;
    for (const l of list) {
      const m = EMOJI_LINE.exec(l);
      if (m) { out += `<span class="em"><span class="ei">${esc(m[1])}</span><span class="tx">${esc(m[2])}</span></span>`; plain = false; }
      else { out += (plain ? "\n" : "") + esc(l); plain = true; }   // 两栏的行自己会换行,只有两行普通文字之间要补换行符
    }
    return out;
  }

  // ---------- 读内容 ----------
  // 元素里的文字:表情有时是 <img alt>,换行是 <br> 或 \n
  function textOf(el) {
    let out = "";
    (function walk(n) {
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeName === "IMG") out += n.alt || "";
      else if (n.nodeName === "BR") out += "\n";
      else if (n.nodeName !== "BUTTON" && !(n.classList && [...n.classList].some((c) => c.startsWith("fl-")))) n.childNodes.forEach(walk);
    })(el);
    return out;
  }
  const tidy = (s) => String(s || "").replace(/(\s*https:\/\/t\.co\/\w+)+/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
  const QUOTE = window.FollowerLensDom.QUOTE;

  // 页面上的配图版式。能整排看全 → boxes(每张在整块里的百分比位置)+ frame(整块的高宽比、占正文栏的宽度);
  // 横向滑动的相册(有的图在画面外)→ 只给每张的高宽比,截图里排两列、每张按页面上的比例,不裁
  function mediaLayout(rects, article, body) {
    if (!rects.length || rects.some((r) => r.width < 20 || r.height < 20)) return {};
    const x = Math.min(...rects.map((r) => r.left)), y = Math.min(...rects.map((r) => r.top));
    const w = Math.max(...rects.map((r) => r.right)) - x, h = Math.max(...rects.map((r) => r.bottom)) - y;
    const a = article.getBoundingClientRect();
    if (x < a.left - 2 || x + w > a.right + 2) return { ratios: rects.map((r) => r.width / r.height) };
    const col = body ? body.getBoundingClientRect().width : 0;
    const pct = (v, base) => +(v / base * 100).toFixed(3);
    return {
      boxes: rects.map((r) => [pct(r.left - x, w), pct(r.top - y, h), pct(r.width, w), pct(r.height, h)]),
      frame: { aspect: +(w / h).toFixed(4), width: col > w + 8 ? pct(w, col) : 100 },
    };
  }

  const letters = (s) => String(s || "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  // 从页面上的这条推文里取正文、配图、引用帖。以页面上显示的文字为准(X 翻译过的就截译文)。
  // fulls = 接口里的全文 [译文, 原文]:只在页面把长推折叠了时用,挑和页面开头对得上的那个。after = @用户名 链接(正文在它后面)
  function collect(article, fulls, after) {
    const own = (e) => !e.closest(QUOTE);
    // 旧版页面的正文有专门标记,只认它(没有 = 这条没配文字,不能拿别的文字顶上:正文前面藏着「点击订阅某某」这种看不见的提示)。
    // 新版没有标记:原文那块带 lang,X 换成译文后那块没有 lang,所以认 div[dir=auto];显示名也是它,靠「在 @用户名 后面」排除
    const legacy = article.matches('[data-testid="tweet"]');
    const body = [...article.querySelectorAll(legacy ? '[data-testid="tweetText"]' : 'div[dir="auto"]')].find((e) => own(e) && !e.closest('a, button, [role="button"]') &&
      e.getBoundingClientRect().height > 0 &&   // 看不见的不算
      (!after || (!e.contains(after) && !!(after.compareDocumentPosition(e) & 4))));
    const truncated = !!body && ([...body.parentElement.querySelectorAll('button, [role="button"], a')].some((b) => /^(显示更多|顯示更多|Show more)$/.test((b.textContent || "").trim())));
    let text = body ? textOf(body) : "";
    let complete = !truncated;
    if (truncated) {
      const head = letters(text).slice(0, 10);
      const full = (fulls || []).find((f) => f && f.length > text.length && letters(f).startsWith(head));
      if (full) { text = full; complete = true; }
    }
    const media = [], video = [], rects = [];   // rects[i] = 第 i 张在页面上实际占的位置,截图照着摆   // video[i] = 第 i 张是视频 / 动图的封面(图上要画 ▶,不然看着像张普通图甚至黑块)
    for (const n of article.querySelectorAll('img[src*="pbs.twimg.com/"], video[poster]')) {
      const src = n.tagName === "VIDEO" ? n.poster : n.src;
      if (!own(n) || !/pbs\.twimg\.com\/(media|tweet_video_thumb|ext_tw_video_thumb|amplify_video_thumb|card_img)\//.test(src)) continue;
      const url = src.replace(/([?&]name=)\w+/, "$1medium");
      if (!media.includes(url) && media.length < 4) {
        media.push(url); video.push(n.tagName === "VIDEO" || /video_thumb\//.test(src));
        rects.push((n.closest('[data-testid="tweetPhoto"]') || n).getBoundingClientRect());   // 看得见的那个框,图在里面按「铺满、居中」放
      }
    }
    let quote = null;
    const q = article.querySelector(QUOTE);
    if (q) {
      const qb = q.querySelector('[data-testid="tweetText"], div[dir="auto"][lang]');
      const at = [...q.querySelectorAll('span, div[dir="ltr"]')].map((e) => (e.textContent || "").trim()).find((t) => /^@\w{1,15}$/.test(t)) || "";
      const nm = q.querySelector('[data-testid="User-Name"] [dir]') || q.querySelector('[dir="auto"]');
      quote = { name: nm && nm !== qb ? textOf(nm).trim() : "", handle: at, text: qb ? tidy(textOf(qb)) : "" };
      // 引用的是长文章:没有带 lang 的正文,只有标题和摘要两块
      if (!quote.text) quote.text = [...q.querySelectorAll('div[dir="auto"]')].filter((e) => e !== nm).map((e) => tidy(textOf(e))).filter(Boolean).join("\n");
      if (!quote.text && !quote.handle) quote = null;
    }
    return { text: tidy(text), media, video, ...mediaLayout(rects, article, body), quote, cut: !complete };
  }

  // ---------- 排版结构 ----------
  const LI = /^\s*(?:\d{1,2}\s*[.、)）:：](?!\d)|[①-⑳]|[1-9]️⃣|[-–—•·▪▫◆◇▶►✅✔☑→👉🔹🔸📌]️?)\s*/u;
  const len = (s) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 0.55 : 1), 0);
  // 正文拆成:大标题(第一句够短才有)、段落、清单、结尾金句(最后一行短、前面空了一行)
  function parse(text) {
    const lines = String(text || "").split("\n").map((s) => s.trim());
    let title = "", end = "";
    if (lines.length && lines[0]) {
      const first = lines[0];
      const m = /^[\s\S]{2,}?(?:[。！？!?](?![。！？!?])|$)/.exec(first);
      const head = m ? m[0] : first;
      if (len(head) <= 18 && !LI.test(first) && (lines.length > 1 || head.length < first.length)) {
        title = head.replace(/[。，,:：]+$/, "");
        lines[0] = first.slice(head.length).trim();
      }
    }
    while (lines.length && !lines[0]) lines.shift();
    if (lines.length >= 3 && !lines[lines.length - 2] && len(lines[lines.length - 1]) <= 16 && !LI.test(lines[lines.length - 1])) end = lines.pop();
    const blocks = [];
    for (const l of lines) {
      const last = blocks[blocks.length - 1];
      if (!l) { if (last) last.closed = true; continue; }
      if (LI.test(l)) {
        if (last && last.items && !last.closed) last.items.push(l.replace(LI, ""));
        else blocks.push({ items: [l.replace(LI, "")] });
      } else if (last && last.lines && !last.closed) last.lines.push(l);
      else blocks.push({ lines: [l] });
    }
    return { title, blocks, end };
  }

  // ---------- 装饰 ----------
  const flower = (cls, c, c2) => `<svg class="d ${cls}" viewBox="0 0 100 100">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="50" cy="26" rx="18" ry="24" fill="${c}" transform="rotate(${a} 50 50)"></ellipse>`).join("")}<circle cx="50" cy="50" r="11" fill="${c2 || "#ffe27a"}"></circle></svg>`;
  const star = (cls) => `<svg class="d ${cls}" viewBox="0 0 24 24"><path fill="#fff" d="M12 0c1 7 5 11 12 12-7 1-11 5-12 12-1-7-5-11-12-12C7 11 11 7 12 0z"></path></svg>`;
  const div = (cls, inner) => `<div class="d ${cls}">${inner || ""}</div>`;

  // ---------- 12 套样式 ----------
  const R = '"Yuanti SC","PingFang SC","Microsoft YaHei",sans-serif';
  const SONG = '"Songti SC","STSong","Noto Serif SC",SimSun,serif';
  const KAI = '"Kaiti SC","STKaiti",KaiTi,serif';
  const DIDOT = 'Didot,"Bodoni 72","Times New Roman",serif';
  const MONO = 'Menlo,Consolas,"PingFang SC",monospace';
  const num = (i) => String(i + 1).padStart(2, "0");
  const T = [
    { id: "cream", name: "奶油手账", group: "少女", marker: (i) => i + 1,
      deco: () => div("tape") + flower("f1", "#ffc2b4") + flower("f2", "#c9e4ca"),
      css: `.cv{background:linear-gradient(#eee2cb 1px,transparent 1px) 0 0/26px 26px,linear-gradient(90deg,#eee2cb 1px,transparent 1px) 0 0/26px 26px,#fbf3e4;padding:52px 34px 44px;color:#5b4636}
.sheet{background:#fffdf8;border-radius:6px;box-shadow:0 18px 40px rgba(150,110,60,.18);padding:44px 34px 36px}
.av{background:linear-gradient(135deg,#ffb4a2,#e5989b)}.hd,.st{color:#b09a86}.title{font-family:${R};font-size:40px}.title span{background:linear-gradient(transparent 62%,#ffd6a5 62%)}
li{font-family:${R};font-weight:700;border-bottom:2px dashed #eadbc4;padding:12px 0}.mk{width:28px;height:28px;border-radius:50%;background:#ffc8a2;text-align:center;line-height:28px;font-size:14px}li:nth-child(3n+2) .mk{background:#b5e2c4}li:nth-child(3n) .mk{background:#c7d2fe}
.end{font-family:${KAI};font-size:24px;color:#d9776b;text-align:right}
.tape{left:195px;top:32px;width:150px;height:36px;background:rgba(255,183,160,.65);transform:rotate(-3deg);z-index:3}.f1{right:6px;bottom:8px;width:96px;height:96px}.f2{left:-20px;bottom:30px;width:76px;height:76px}` },
    { id: "peach", name: "蜜桃果冻", group: "少女", marker: (i) => ["🍑", "🍓", "🌸"][i % 3],
      deco: () => star("s1") + star("s2") + star("s3") + star("s4"),
      css: `.cv{background:radial-gradient(60% 45% at 12% 12%,#ffd3a5 0,transparent 70%),radial-gradient(55% 45% at 92% 20%,#ff9ec4 0,transparent 70%),radial-gradient(70% 55% at 60% 100%,#c9a7ff 0,transparent 70%),#ffc4cf;padding:66px 34px 56px;color:#7a2e4a}
.sheet{border-radius:40px;background:linear-gradient(160deg,rgba(255,255,255,.88),rgba(255,255,255,.66));border:2px solid #fff;box-shadow:0 30px 60px rgba(214,80,130,.28);padding:36px 32px}
.av{background:linear-gradient(135deg,#ff8fab,#ffb86b)}.hd,.st{color:#c4809a}.title{font-size:42px;color:#ff5c7f}
li{margin:10px 0;padding:12px 16px;border-radius:24px;background:#fff;box-shadow:0 6px 16px rgba(230,100,140,.14);font-weight:700}
.end{font-family:${R};color:#ff5c8a;text-align:center}.st{justify-content:center}
.s1{left:44px;top:28px;width:30px;height:30px}.s2{right:22px;top:40px;width:44px;height:44px}.s3{left:16px;top:45%;width:18px;height:18px}.s4{right:12px;bottom:34px;width:28px;height:28px}` },
    { id: "polaroid", name: "拍立得", group: "少女", marker: (i) => num(i),
      deco: () => div("tape") + flower("f1", "#fff") + star("s1") + star("s2"),
      css: `.cv{background:linear-gradient(160deg,#cfe6ff,#e8dcff 55%,#ffe0ec);padding:50px 44px 42px;color:#fff}
.sheet{background:linear-gradient(165deg,#86bdf7,#ab97ee 52%,#f6a9c6);border:18px solid #fff;border-bottom-width:0;padding:32px 28px;box-shadow:0 26px 50px rgba(70,80,140,.28)}
.foot{background:#fff;color:#4a4a68;padding:14px 22px 18px;box-shadow:0 26px 50px rgba(70,80,140,.28)}
.av{background:linear-gradient(135deg,#ffc3d8,#8ec5fc)}.title,li,p{text-shadow:0 2px 10px rgba(70,50,140,.35)}.title{font-size:44px}li{font-weight:700;margin-top:8px}.mk{opacity:.9}
.foot .end{font-family:${KAI};font-weight:400;font-size:26px;text-align:center;margin:4px 0 6px}.foot .st{color:#9a9ab5;justify-content:center;border:0;padding:0;margin:0}
.tape{left:205px;top:32px;width:130px;height:34px;background:rgba(255,236,150,.85);transform:rotate(-4deg);z-index:3}.f1{right:8px;top:14px;width:82px;height:82px;z-index:3}.s1{left:12px;top:110px;width:32px;height:32px}.s2{right:14px;bottom:20px;width:24px;height:24px}`, footer: true },
    { id: "dopamine", name: "多巴胺", group: "少女", marker: (i) => i + 1,
      deco: () => div("c1") + div("c2") + div("c3"),
      css: `.cv{background:#ff5fa2;padding:44px 36px 52px;color:#16121f}
.sheet{background:#fffef7;border:3px solid #16121f;border-radius:26px;box-shadow:10px 10px 0 #16121f;padding:30px 28px}
.av{background:#4d7cff}.hd{color:#6c6680}.title{font-size:42px}.title span{background:linear-gradient(transparent 55%,#ffd93d 55%)}
li{margin:11px 0;padding:11px 14px;border:2.5px solid #16121f;border-radius:14px;background:#ffe3f0;font-weight:800}li:nth-child(3n+2){background:#dcfff0}li:nth-child(3n){background:#e3e9ff}
.end{color:#ff3d8b}.st{font-weight:700;border:0}
.c1{width:340px;height:340px;border-radius:50%;background:#ffd93d;right:-130px;top:-120px}.c2{width:300px;height:300px;border-radius:50%;background:#3ddc97;left:-140px;bottom:-110px}.c3{width:90px;height:90px;background:#4d7cff;right:10px;bottom:16px;transform:rotate(18deg);border-radius:20px}` },
    { id: "magazine", name: "杂志封面", group: "时尚", marker: (i) => num(i),
      top: (d) => `<div class="mast">DAILY</div><div class="issue"><span>@${esc(d.handle)}</span><span>${esc(d.dateEn)}</span></div>`,
      css: `.cv{background:linear-gradient(180deg,#e9e4dc,#d8cfc2);padding:20px 30px 24px;color:#1a1a1a}
.mast{font-family:${DIDOT};font-weight:700;font-size:96px;line-height:1.05;letter-spacing:8px;color:#b3261e;text-align:center}
.issue{display:flex;justify-content:space-between;border-top:2px solid #222;border-bottom:1px solid #222;padding:5px 0;font-family:${DIDOT};font-size:12px;letter-spacing:2px;text-transform:uppercase}
.sheet{padding:24px 0 0}.av{background:linear-gradient(135deg,#b3261e,#e8a87c)}.hd,.st{color:#666}.title,p,li,.end{font-family:${SONG}}.title{font-size:54px;font-weight:900}
li{border-bottom:1px solid rgba(0,0,0,.18);font-weight:700;padding:9px 0;align-items:baseline}.mk{font-family:${DIDOT};font-style:italic;font-size:24px;color:#b3261e}.end{border-top:2px solid #222;padding-top:12px}` },
    { id: "mono", name: "黑白高级", group: "时尚", marker: () => "—",
      deco: () => div("big", "“"),
      css: `.cv{background:#f4f2ee;padding:46px 46px 32px;color:#111}
.av{background:#111}.hd,.st{color:#8b877f}.title{font-family:${SONG};font-weight:400;font-size:48px;letter-spacing:3px}.title:after{content:"";display:block;width:56px;height:3px;background:#111;margin-top:16px}
p,li,.end{font-family:${SONG}}li{border-bottom:1px solid #d5d0c6;padding:13px 0}.mk{color:#aaa}
.big{right:26px;top:40px;font-family:${DIDOT};font-size:300px;line-height:1;color:#e3dfd6}` },
    { id: "sunset", name: "落日胶片", group: "时尚", marker: (i) => `${i + 1} —`,
      deco: (d) => div("sun") + div("sea") + div("stamp", esc(d.stamp)),
      css: `.cv{background:linear-gradient(180deg,#2b1b4e 0%,#7c3468 45%,#e86a5c 80%,#ffc371 100%);padding:40px 44px 24px;color:#fff}
.av{background:linear-gradient(135deg,#ffc371,#ff5f6d)}.hd{color:rgba(255,255,255,.66)}.title{font-size:48px;text-shadow:0 4px 24px rgba(0,0,0,.4)}p,li{text-shadow:0 2px 12px rgba(0,0,0,.45)}li{font-weight:600;margin-top:9px}.mk{color:#ffd98a}
.sheet{padding-bottom:196px}.end{font-family:${KAI};font-weight:400;font-size:30px;color:#ffe9c9;text-align:center;position:relative}.st{color:rgba(255,255,255,.72);justify-content:center;border:0}
.sun{left:160px;bottom:-30px;width:220px;height:220px;border-radius:50%;background:linear-gradient(#fff3c4,#ff8a5c);box-shadow:0 0 80px rgba(255,179,115,.6)}.sea{left:0;right:0;bottom:0;height:128px;background:linear-gradient(180deg,#5a2352,#1d1030)}.stamp{right:22px;bottom:112px;font-family:${MONO};font-weight:700;font-size:14px;color:#ff9d2e;text-shadow:0 0 6px #ff7a00}` },
    { id: "garden", name: "春日花园", group: "时尚", marker: () => "❀",
      deco: () => flower("f1", "#ffb7c9") + flower("f2", "#fff", "#ffd166") + flower("f3", "#c3b1ff", "#fff3a8") + flower("f4", "#ffc6a8") + flower("f5", "#b9e3c6", "#fff"),
      css: `.cv{background:linear-gradient(170deg,#e8f5e4,#fdf6ee 60%,#fde7ef);padding:80px 46px 70px;color:#2f4a3a}
.sheet{background:rgba(255,255,255,.9);border-radius:210px 210px 28px 28px;box-shadow:0 24px 50px rgba(120,150,110,.22);padding:58px 34px 28px;text-align:center}
.who{flex-direction:column;gap:6px}.av{background:linear-gradient(135deg,#8fd3a8,#ffb7c9)}.hd,.st{color:#8a9a86}
.title,p,li{font-family:${SONG}}.title{font-size:36px;font-weight:900}li{border-top:1px dashed #cfdcc9;justify-content:center;padding:11px 0;font-weight:700}.mk{color:#e06b8b}
.end{font-family:${KAI};font-weight:400;font-size:26px;color:#e06b8b}.st{justify-content:center;border:0}.quote{text-align:left}
.f1{left:-50px;top:-46px;width:200px;height:200px}.f2{left:100px;top:-28px;width:84px;height:84px}.f3{right:16px;top:14px;width:108px;height:108px}.f4{right:-36px;bottom:20px;width:150px;height:150px}.f5{left:-40px;bottom:-20px;width:150px;height:150px}` },
    { id: "aurora", name: "极光玻璃", group: "科技", marker: (i) => num(i),
      css: `.cv{background:radial-gradient(55% 40% at 15% 18%,#22d3ee 0,transparent 70%),radial-gradient(50% 45% at 90% 30%,#a855f7 0,transparent 70%),radial-gradient(60% 45% at 40% 95%,#10b981 0,transparent 70%),#070b1a;padding:52px 34px;color:#fff}
.sheet{border-radius:28px;background:linear-gradient(150deg,rgba(10,14,34,.55),rgba(10,14,34,.38));border:1px solid rgba(255,255,255,.28);box-shadow:0 30px 80px rgba(0,0,0,.55);padding:34px 30px}
.av{background:linear-gradient(135deg,#22d3ee,#a855f7)}.hd,.st{color:rgba(255,255,255,.62)}.title{font-size:40px;color:#a9f4ff}
li{margin:10px 0;padding:13px 16px;border-radius:14px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.13);font-weight:600}.mk{font-family:${MONO};font-weight:800;font-size:13px;color:#7ff0ff}` },
    { id: "neon", name: "霓虹赛博", group: "科技", marker: (i) => `&gt;${i + 1}`,
      deco: () => div("grid") + div("tag", "HOT"),
      css: `.cv{background:#0a0014;padding:52px 34px 70px;color:#fff}
.sheet{border:2px solid #22f5ff;box-shadow:0 0 22px rgba(34,245,255,.65),inset 0 0 26px rgba(34,245,255,.2);background:rgba(13,2,34,.94);padding:40px 30px 30px}
.av{background:linear-gradient(135deg,#ff2bd6,#22f5ff)}.hd{color:#22f5ff}.title{font-size:42px;text-shadow:0 0 6px #fff,0 0 22px #ff2bd6,0 0 44px #ff2bd6}
li{font-weight:700;border-bottom:1px solid rgba(34,245,255,.22);padding:12px 0}.mk{font-family:${MONO};color:#22f5ff}.end{color:#f9ff5c;text-shadow:0 0 12px rgba(249,255,92,.6)}.st{color:#9d8fd0}
.grid{left:0;right:0;bottom:0;height:62px;background:linear-gradient(rgba(255,43,214,.6) 1px,transparent 1px) 0 0/100% 14px,linear-gradient(90deg,rgba(255,43,214,.6) 1px,transparent 1px) 0 0/36px 100%}.tag{right:60px;top:42px;z-index:3;background:#ff2bd6;font-family:${MONO};font-weight:800;font-size:11px;letter-spacing:3px;padding:3px 12px}` },
    { id: "terminal", name: "终端代码", group: "科技", marker: (i) => i + 1,
      top: (d) => `<div class="bar"><i></i><i></i><i></i><span>@${esc(d.handle)} — post.log</span></div>`,
      css: `.cv{background:linear-gradient(135deg,#0f2027,#203a43 55%,#2c5364);padding:52px 30px;color:#c9d1d9;font-family:${MONO}}
.bar{display:flex;align-items:center;gap:8px;height:40px;padding:0 16px;background:#161b22;border-radius:16px 16px 0 0;box-shadow:0 0 0 1px #30363d}.bar i{width:12px;height:12px;border-radius:50%;background:#ff5f56}.bar i:nth-child(2){background:#ffbd2e}.bar i:nth-child(3){background:#27c93f}.bar span{margin:0 auto;color:#8b949e;font-size:12px}
.sheet{background:#0d1117;border-radius:0 0 16px 16px;box-shadow:0 34px 70px rgba(0,0,0,.6),0 0 0 1px #30363d;padding:26px}
.av{background:#238636}.hd,.st{color:#8b949e}p{font-size:.9em}.title{font-size:34px;color:#3fb950}.title span:before{content:"✓ "}li{font-size:.9em;margin-top:8px}.mk{color:#6e7681}li .tx{color:#a5d6ff}.end{color:#d2a8ff}.end:before{content:"> "}` },
    { id: "holo", name: "镭射全息", group: "科技", marker: (i) => i + 1,
      deco: () => div("ray r1") + div("ray r2") + div("ray r3") + star("s1") + star("s2") + star("s3"),
      css: `.cv{background:linear-gradient(125deg,#a8edea 0%,#c4b5fd 22%,#fbc2eb 40%,#fff1b8 56%,#a7f3d0 74%,#a5b4fc 100%);padding:58px 36px;color:#2a2350}
.sheet{border-radius:30px;background:rgba(255,255,255,.88);box-shadow:0 26px 60px rgba(100,80,200,.3),0 0 0 6px rgba(255,255,255,.4);padding:34px 30px}
.av{background:conic-gradient(#a78bfa,#f472b6,#fbbf24,#34d399,#60a5fa,#a78bfa)}.hd,.st{color:#8a84b0}.title{font-size:42px;color:#6d4ef0}
li{font-weight:700;margin:12px 0;align-items:center}.mk{width:34px;height:34px;line-height:34px;text-align:center;border-radius:11px;color:#fff;background:linear-gradient(135deg,#8b5cf6,#60a5fa)}li:nth-child(3n+2) .mk{background:linear-gradient(135deg,#ec4899,#f9a8d4)}li:nth-child(3n) .mk{background:linear-gradient(135deg,#f59e0b,#fbbf24)}
.ray{top:-10%;width:70px;height:130%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.65),transparent);transform:rotate(24deg)}.r1{left:60px}.r2{left:310px;width:28px}.r3{left:430px;width:110px}.s1{left:22px;top:22px;width:34px;height:34px}.s2{right:20px;bottom:16px;width:40px;height:40px}.s3{right:30px;top:22px;width:20px;height:20px}` },
  ];

  const BASE = `.cv{position:relative;box-sizing:border-box;width:${W}px;min-height:${MIN_H}px;overflow:hidden;display:flex;flex-direction:column;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;font-size:17px;line-height:1.6;letter-spacing:normal;text-align:left;font-style:normal}
:where(.cv *){box-sizing:border-box;margin:0;padding:0}
.cv.long{font-size:15.5px}.cv.xlong{font-size:14px}
.d{position:absolute;pointer-events:none}
.sheet,.foot,.mast,.issue,.bar{position:relative;z-index:2}
.who{display:flex;gap:11px;align-items:center}.av{width:46px;height:46px;border-radius:50%;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:19px}.av img{width:100%;height:100%;object-fit:cover}
.nm{font-weight:800;font-size:15.5px;line-height:1.35}.hd{font-size:12.5px;line-height:1.35}
.cv .title{font-weight:900;line-height:1.28;margin-top:24px;word-break:break-word}
.cv p{margin-top:14px;white-space:pre-wrap;word-break:break-word}
.cv ul{list-style:none;margin-top:14px}.cv li{display:flex;gap:12px;align-items:baseline;word-break:break-word}.mk{flex:none}.tx{min-width:0}
.cv .em{display:flex;align-items:baseline;gap:.4em}.ei{flex:none}
.cv .media{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:18px}.media img{width:100%;height:170px;object-fit:cover;border-radius:12px;display:block}.media.one{display:block}.media.one img{height:auto;max-height:520px}.media.three .m:first-child{grid-column:span 2}.media.three .m:first-child img{height:220px}
.cv .m{position:relative;min-width:0}.cv .play{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(0,0,0,.6);border:2px solid #fff}.play:after{content:"";position:absolute;left:19px;top:14px;border-left:20px solid #fff;border-top:12px solid transparent;border-bottom:12px solid transparent}
.cv .media.as{display:block;position:relative;overflow:hidden;border-radius:14px}.cv .media.as .m{position:absolute}.cv .media.as img{width:100%;height:100%;max-height:none;border-radius:0}
.cv .media.free{align-items:start}.cv .media.free .m{grid-column:auto}.cv .media.free .m img{height:auto;max-height:none}
.cv .quote{margin-top:16px;padding:12px 14px;border:1px solid rgba(128,128,128,.34);border-radius:14px;font-size:.84em;line-height:1.55}.quote b{margin-right:6px}.quote span{opacity:.65}.cv .quote p{margin-top:4px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:8;overflow:hidden}
.cv .end{font-weight:900;font-size:20px;margin-top:22px}
.cv .st{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:20px;padding-top:13px;border-top:1px solid rgba(128,128,128,.22);font-size:12.5px;line-height:1.5}`;

  const fmt = (n) => (n < 10000 ? String(n) : n < 1e8 ? (n / 1e4).toFixed(n < 1e5 ? 2 : 1).replace(/\.?0+$/, "") + "万" : (n / 1e8).toFixed(2).replace(/\.?0+$/, "") + "亿");
  function statLine(d, showData) {
    const out = [];
    if (showData) {
      const s = d.stats || {};
      for (const [icon, v] of [["♡", s.likes], ["↻", s.reposts], ["💬", s.replies], ["👁", s.views]]) if (v > 0) out.push(`<span>${icon} ${fmt(v)}</span>`);
      const times = s.views && s.followers ? s.views / Math.max(s.followers, 1000) : 0;
      if (times >= 3) out.push(`<span>📈 超粉丝量 ${times >= 10 ? Math.round(times) : times.toFixed(1).replace(/\.0$/, "")} 倍</span>`);
    }
    if (d.date) out.push(`<span>${esc(d.date)}</span>`);
    return out.length ? `<div class="st">${out.join("")}</div>` : "";
  }

  // d: { name, handle, avatar, text, media[], quote, stats, date, dateEn, stamp }
  function html(d, id, showData) {
    const t = T.find((x) => x.id === id) || T[0];
    const { title, blocks, end } = parse(d.text);
    const size = len(d.text || "") > 600 ? " xlong" : len(d.text || "") > 260 ? " long" : "";
    const av = d.avatar ? `<img src="${esc(d.avatar)}" alt=""/>` : esc([...(d.name || d.handle || "?")][0].toUpperCase());
    const who = `<div class="who"><div class="av">${av}</div><div><div class="nm">${esc(d.name || d.handle)}</div><div class="hd">@${esc(d.handle)}</div></div></div>`;
    const body = blocks.map((b) => b.items
      ? `<ul>${b.items.map((x, i) => `<li><span class="mk">${t.marker(i)}</span><span class="tx">${esc(x)}</span></li>`).join("")}</ul>`
      : `<p>${lines(b.lines)}</p>`).join("");
    const n = d.media ? d.media.length : 0, boxed = d.boxes && d.boxes.length === n, rated = d.ratios && d.ratios.length === n;
    const tile = (m, i, style) => `<div class="m"${style ? ` style="${style}"` : ""}><img src="${esc(m)}" alt=""${rated ? ` style="aspect-ratio:${+d.ratios[i]}"` : ""}/>${d.video && d.video[i] ? '<i class="play"></i>' : ""}</div>`;
    const media = !n ? "" : boxed
      ? `<div class="media as" style="width:${+d.frame.width}%;aspect-ratio:${+d.frame.aspect}">${d.media.map((m, i) => tile(m, i, d.boxes[i].map((v, k) => `${["left", "top", "width", "height"][k]}:${+v}%`).join(";"))).join("")}</div>`
      : `<div class="media${rated ? " free" : ""}${n === 1 ? " one" : n === 3 ? " three" : ""}">${d.media.map((m, i) => tile(m, i)).join("")}</div>`;
    const q = d.quote ? `<div class="quote"><b>${esc(d.quote.name)}</b><span>${esc(d.quote.handle)}</span><p>${esc(d.quote.text)}</p></div>` : "";
    // 顺序和原帖一致:结尾那句是正文的一部分,有配图或引用帖时要排在它们前面
    const closing = end ? `<div class="end">${esc(end)}</div>` : "";
    const lead = media || q ? closing : "";
    const tail = (lead ? "" : closing) + statLine(d, showData);
    return `<div class="cv t-${t.id}${size}">${t.deco ? t.deco(d) : ""}${t.top ? t.top(d) : ""}<div class="sheet">${who}${title ? `<div class="title"><span>${esc(title)}</span></div>` : ""}${body}${lead}${media}${q}${t.footer ? "" : tail}</div>${t.footer ? `<div class="foot">${tail}</div>` : ""}</div>`;
  }
  const cssOf = (id) => BASE + "\n" + (T.find((x) => x.id === id) || T[0]).css;

  // ---------- 导出 ----------
  // 排好版的节点 → PNG。SVG 必须用 data: 地址(用 blob: 地址画过的 canvas 会被浏览器锁住,读不出来)
  async function toBlob(node, css) {
    const w = node.offsetWidth, h = node.offsetHeight;
    const wrap = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    const st = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
    st.textContent = css;
    wrap.append(st, node.cloneNode(true));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * S}" height="${h * S}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${new XMLSerializer().serializeToString(wrap)}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("生成图片失败")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
    const cv = document.createElement("canvas");
    cv.width = w * S; cv.height = h * S;
    cv.getContext("2d").drawImage(img, 0, 0);
    return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error("生成图片失败"))), "image/png"));
  }
  // 图片地址 → data: 地址;取不到返回 null
  async function inline(url) {
    if (!url) return null;
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(url, { signal: ctl.signal, credentials: "omit" });
      const b = await r.blob();
      clearTimeout(timer);
      if (!r.ok) return null;
      return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(null); f.readAsDataURL(b); });
    } catch (_) { return null; }
  }

  // ---------- 弹窗 ----------
  const UI = `:host{all:initial}
.mask{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center;gap:24px;padding:20px;font-family:system-ui,-apple-system,"PingFang SC",sans-serif}
.view{height:100%;width:${W * 0.9 + 8}px;max-width:60vw;overflow:auto;display:flex;flex-direction:column;align-items:center}
.stage{margin:auto 0;flex:none}.stage>.cv{transform-origin:0 0;border-radius:0}
.side{width:300px;max-height:100%;overflow:auto;color:#fff;font-size:13px;display:flex;flex-direction:column;gap:10px}
.gp{opacity:.65;margin-top:2px}.row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
button{font:inherit;border:0;border-radius:999px;padding:9px 0;background:rgba(255,255,255,.14);color:#fff;cursor:pointer;font-weight:600}
button.on{background:#fff;color:#111}button.main{background:#1d9bf0;font-size:15px}button:disabled{opacity:.5;cursor:default}
label{display:flex;gap:8px;align-items:center;cursor:pointer;margin-top:4px}.msg{min-height:36px;opacity:.85;line-height:1.5}
@media (max-width:720px){.mask{flex-direction:column}.view{height:auto;flex:1;min-height:0;max-width:100%}}`;
  let host = null, onKey = null;
  function close() {
    if (host) host.remove(); host = null;
    if (onKey) document.removeEventListener("keydown", onKey, true); onKey = null;
  }
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) {} return null; };

  // data 里的 avatar / media 是网址,这里转成 data: 地址
  async function open(data) {
    close();
    const h = (host = document.createElement("div"));
    h.id = "fl-shot-modal";
    const root = h.attachShadow({ mode: "open" });
    const groups = [...new Set(T.map((t) => t.group))];
    root.innerHTML = `<style>${UI}</style><style class="theme"></style><div class="mask"><div class="view"><div class="stage"></div></div><div class="side">${
      groups.map((g) => `<div class="gp">${g}风</div><div class="row">${T.filter((t) => t.group === g).map((t) => `<button data-t="${t.id}">${t.name}</button>`).join("")}</div>`).join("")
    }<label><input type="checkbox" class="data"> 图上显示点赞、阅读等数据</label><button class="main" data-a="cp" disabled>复制图片</button><div class="row"><button data-a="dl" disabled>下载图片</button><button data-a="x">关闭</button></div><div class="msg">取图片中…</div></div></div>`;
    document.documentElement.append(h);
    onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    const q = (s) => root.querySelector(s), msg = q(".msg"), stage = q(".stage"), box = q(".data");
    let theme = store("fl_shot_theme"); if (!T.some((t) => t.id === theme)) theme = T[0].id;
    box.checked = store("fl_shot_data") !== "0";
    let d = null;
    const fit = () => {
      const card = stage.firstElementChild; if (!card) return;
      const view = q(".view"), k = Math.min(1, (view.clientWidth - 8) / W, Math.max(view.clientHeight / card.offsetHeight, 0.72));
      card.style.transform = `scale(${k})`;
      stage.style.width = `${W * k}px`; stage.style.height = `${card.offsetHeight * k}px`;
    };
    const paint = () => {
      root.querySelectorAll("button[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === theme));
      if (!d) return;
      q(".theme").textContent = cssOf(theme);
      stage.innerHTML = html(d, theme, box.checked);
      fit();
      stage.querySelectorAll("img").forEach((i) => i.addEventListener("load", fit));
    };
    const render = () => { const card = stage.firstElementChild.cloneNode(true); card.style.transform = ""; const ghost = document.createElement("div"); ghost.style.cssText = `position:absolute;left:-9999px;top:0;width:${W}px`; ghost.append(card); root.append(ghost); const p = toBlob(card, cssOf(theme)); return p.finally(() => ghost.remove()); };
    root.addEventListener("change", (e) => { if (e.target === box) { store("fl_shot_data", box.checked ? "1" : "0"); paint(); } });
    root.addEventListener("click", async (e) => {
      if (e.target.classList.contains("mask") || e.target.classList.contains("view")) return close();
      const { t, a } = e.target.dataset || {};
      if (t) { theme = t; store("fl_shot_theme", t); paint(); return; }
      if (a === "x") return close();
      if (!a || !d) return;
      try {
        if (a === "cp") {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": render() })]);
          msg.textContent = "已复制。去发帖框里直接粘贴(⌘V)就行";
        } else {
          const l = document.createElement("a");
          l.href = URL.createObjectURL(await render()); l.download = `推文截图-${d.handle}.png`; l.click();
          setTimeout(() => URL.revokeObjectURL(l.href), 2000);
          msg.textContent = "已下载";
        }
      } catch (err) { msg.textContent = a === "cp" ? "复制失败,请用「下载图片」" : "生成失败:" + (err && err.message); }
    });
    paint();
    const [avatar, ...media] = await Promise.all([data.avatar, ...(data.media || [])].map(inline));
    if (host !== h) return;
    const got = (list) => list && list.filter((_, i) => media[i]);
    // 有图没取到时版式对不上了,退回按比例排
    d = { ...data, avatar, media: media.filter(Boolean), video: got(data.video), ratios: got(data.ratios), boxes: media.every(Boolean) ? data.boxes : null };   // 没取到的图连同它的标记一起去掉
    paint();
    root.querySelectorAll("button:disabled").forEach((b) => (b.disabled = false));
    msg.textContent = data.cut ? "这条长推只拿到了开头。点进帖子详情页再截,就是全文" : media.length !== d.media.length || (data.avatar && !avatar) ? "有图片没取到,图里先省略了" : "";
  }

  window.FollowerLensShot = { open, close, collect, parse, html, cssOf, toBlob, THEMES: T.map((t) => [t.id, t.name]) };
})();
