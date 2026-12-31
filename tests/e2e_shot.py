# -*- coding: utf-8 -*-
"""推文截图:操作栏有相机按钮;弹窗里 12 套样式都能真的导出 PNG;长推用接口里的全文;开关能关掉。
运行:python3 tests/e2e_shot.py  (设 SHOT_OUT=目录 可以把导出的图留下来看)"""
import base64, json, os, struct, tempfile, time, zlib
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
OUT=os.environ.get("SHOT_OUT") or tempfile.mkdtemp()
def png(w,h,rgb):
    raw=b"".join(b"\x00"+bytes(c for x in range(w) for c in (rgb[0],(rgb[1]+x*120//w)%256,(rgb[2]+y*120//h)%256)) for y in range(h))
    chunk=lambda t,d: struct.pack(">I",len(d))+t+d+struct.pack(">I",zlib.crc32(t+d))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b"")
FULL="第一笔订单来了。\n做出海站第三周，回头看做对的就三件事：\n\n1. 先找有人搜的词，再动手\n2. 一天上线，不打磨\n3. 上线当天就接收款\n\n别等准备好。"
user={"__typename":"User","rest_id":"u","core":{"screen_name":"example","name":"示例作者 <b>&","created_at":"Mon Jan 01 00:00:00 +0000 2020"},"relationship_counts":{"followers":2000,"following":100},"relationship_perspectives":{},"tweet_counts":{"tweets":100}}
def tweet(i,text,note=None):
    t={"__typename":"Tweet","rest_id":str(i),"views":{"count":"32000"},"legacy":{"lang":"zh"},"counts":{"favorite_count":286,"retweet_count":12,"reply_count":43,"quote_count":25},"details":{"created_at_ms":int((time.time()-3600)*1000),"full_text":text},"core":{"user_results":{"result":user}}}
    if note: t["note_tweet"]={"note_tweet_results":{"result":{"text":note}}}
    return t
AV="https://pbs.twimg.com/profile_images/1/x_normal.jpg"
def art(tid,body,extra=""):
    return (f'<article role="none"><div style="display:flex;flex-direction:column;width:560px"><div style="display:flex;height:40px"><a href="/example"><img src="{AV}" width=40 height=40></a>'
      f'<span><a href="/example">示例作者</a></span><span><a href="/example"><span dir="ltr">@example</span></a></span><span><a href="/example/status/{tid}">1小时</a></span></div>{body}{extra}'
      '<div role="group" style="display:flex;flex-direction:row;justify-content:space-between;width:534px;height:20px"><div><button>r</button></div><div><button>t</button></div><div><button>l</button></div><div><button>g</button><button>b</button><button data-engagement-action="share" aria-haspopup="menu" aria-expanded="false">s</button></div></div></div></article>')
body1=f'<div dir="auto" lang="zh" style="white-space:pre-wrap">{FULL}</div>'
body2='<div><div dir="auto" lang="zh"><span>长推开头。\n\n第 1 段：这是只有…</span><button lang="zh-cn">显示更多</button></div></div>'
VIDEO='<div><video poster="https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/v.jpg" width=300></video></div>'
MEDIA='<div><img src="https://pbs.twimg.com/media/aaa?format=png&amp;name=small" width=300></div>'
QUOTE=('<div data-slot="embedded-tweet-frame"><div dir="auto">被引用的人</div><span dir="ltr">@quoted</span><div dir="auto" lang="zh">被引用帖子的正文。</div>'
       '<img src="https://pbs.twimg.com/media/quoteimg?format=png&amp;name=small" width=100></div>')
ARTICLEQ=('<div data-slot="embedded-tweet-frame"><div dir="auto">长文作者</div><span dir="ltr">@writer</span><div>文章</div><div dir="auto">长文标题</div><div dir="auto">长文摘要内容</div></div>')
# X 自动翻译过的长推:页面上那块没有 lang,折叠着;接口里同时有英文原文和中文译文
TRBODY='<div><div dir="auto"><span>2026，作为一名独立创业者\n\n💰 靠我的公司赚了钱</span><button lang="zh-cn">显示更多</button></div></div>'
EN="2026 as a solo entrepreneur\n\n💰 Made money with my startups\n⛔️ 0 meetings"
ZH="2026，作为一名独立创业者\n\n💰 靠我的公司赚了钱\n⛔️ 0 次会议，这行只有完整译文里有"
CARD='<div><img src="https://pbs.twimg.com/media/cover?format=png&amp;name=small" width=300><div><span><svg width=10 height=10></svg>文章</span></div><div dir="auto">长文章标题</div><div dir="auto">长文章摘要</div></div>'
LONG="长推开头。\n"+"\n\n".join(f"第 {i} 段：这是只有接口全文里才有的内容，用来确认截图拿到的是完整版本。" for i in range(1,9))+"\nhttps://t.co/abc123"
MENUJS="""var IT=t=>'<div><div role="menuitem" id="m'+t+'" data-slot="xds-menu-item" style="display:flex"><span><svg width="20" height="20"></svg></span><div>'+t+'</div></div></div>'; document.addEventListener("click",e=>{const b=e.target.closest('[data-engagement-action=share]');if(!b)return;const open=b.getAttribute("aria-expanded")==="true";  const old=document.getElementById("menuportal");if(old)old.remove();document.querySelectorAll('[data-engagement-action=share]').forEach(x=>x.setAttribute("aria-expanded","false"));if(open)return;  b.setAttribute("aria-expanded","true");b.parentElement.append(document.createElement("i"));b.setAttribute("aria-controls","menu1");const d=document.createElement("div");d.id="menuportal";  d.innerHTML='<div role="menu" id="menu1" data-share-menu="" style="position:fixed;top:10px;right:10px;width:220px;background:#fff;border:1px solid #ccc"><div>'+IT("通过聊天发送")+IT("复制链接")+'</div></div>';document.body.append(d)})"""
# X 的旧版页面(2026-12-31 又出现):分享按钮没有任何标记;引用帖只是个可点击的块;菜单项全装在一个 Dropdown 盒子里
OLDQUOTE=('<div role="link" tabindex="0"><div data-testid="User-Name"><div dir="ltr"><span>旧版被引用的人</span></div><div dir="ltr"><span>@oldq</span></div></div>'
       '<div data-testid="tweetText" lang="zh">旧版引用帖的正文。</div><img src="https://pbs.twimg.com/media/oldq?format=png&amp;name=small" width=100></div>')
# 旧版正文前面藏着一个看不见的订阅提示;第二条是只发图、没有文字的帖子
HIDDEN='<div dir="auto" style="width:0;height:0;overflow:hidden">点击 订阅 到 example</div>'
def oldfocal(tid,body,extra): return oldart(tid,body,extra).replace('<article role="none">','<article data-testid="tweet">')
def oldart(tid,body,extra):
    h=art(tid,body,extra).replace('data-engagement-action="share"','aria-label="分享帖子"')
    return h.replace('<div style="display:flex;height:40px">','<div data-testid="User-Name" style="display:flex;height:40px">')
OLDMENUJS="""var OI=t=>'<div role="menuitem" style="display:flex"><div><svg class="r-icon" width="18" height="18"></svg></div><div><div dir="ltr"><span>'+t+'</span></div></div></div>';
var closeOld=()=>{const o=document.getElementById("oldlayer");if(o)o.remove();document.querySelectorAll('[aria-label="分享帖子"]').forEach(x=>x.setAttribute("aria-expanded","false"))};
document.addEventListener("click",e=>{const b=e.target.closest('[aria-label="分享帖子"]');if(!b)return;b.setAttribute("aria-expanded","true");const d=document.createElement("div");d.id="oldlayer";
d.innerHTML='<div role="menu" style="position:fixed;top:10px;right:10px;width:220px;background:#fff;border:1px solid #ccc"><div><div data-testid="Dropdown">'+OI("通过聊天发送")+OI("复制链接")+'</div></div></div>';
d.addEventListener("keydown",k=>{if(k.key==="Escape")closeOld()});document.body.append(d)})"""
def photo(n,w,h): return f'<div data-testid="tweetPhoto" style="width:{w}px;height:{h}px;flex:none;overflow:hidden"><img src="https://pbs.twimg.com/media/{n}?format=png&amp;name=small" style="width:100%;height:100%;object-fit:cover"></div>'
TWO=f'<div style="display:flex;gap:4px;width:540px">{photo("p1",300,500)}{photo("p2",230,500)}</div>'
SLIDE=f'<div style="display:flex;gap:4px;width:540px;overflow:auto">{photo("s1",250,500)}{photo("s2",250,500)}{photo("s3",250,500)}</div>'
OLDBODY=f'<div dir="auto" lang="zh" data-testid="tweetText" style="white-space:pre-wrap">{FULL}</div>'
HTML=('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav>'
  f'<main style="width:600px">{art(1,body1)}{art(2,body2)}{art(3,body1,MEDIA+QUOTE)}{art(4,body1,ARTICLEQ)}{art(5,TRBODY)}{art(6,"",CARD)}{art(7,body1)}{oldart(8,body1,MEDIA+OLDQUOTE)}{art(9,body1,VIDEO)}{oldfocal(10,HIDDEN+OLDBODY,MEDIA)}{oldfocal(11,HIDDEN,MEDIA)}{oldfocal(12,OLDBODY,"")}{oldfocal(13,OLDBODY,TWO)}{oldfocal(14,OLDBODY,SLIDE)}</main>'
  '<script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/abc/HomeTimeline");x.send();'+MENUJS+';'+OLDMENUJS+'</script></body></html>')
data=json.dumps({"data":[tweet(1,FULL),tweet(2,"长推开头。\n\n第 1 段：这是只有…",LONG),tweet(3,FULL),tweet(4,FULL),dict(tweet(5,EN),grok_translated_post_with_availability={"data":{"translation":ZH}}),tweet(6,""),dict(tweet(7,FULL),article={"article_results":{"result":{}}}),tweet(8,FULL),tweet(9,FULL),tweet(10,FULL),tweet(11,""),tweet(12,FULL),tweet(13,FULL),tweet(14,FULL)]})
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,e)
ROOT="document.getElementById('fl-shot-modal').shadowRoot"
def poll(pg,js,sec=15):
    for _ in range(int(sec*10)):
        if pg.evaluate(js): return True
        pg.wait_for_timeout(100)
    return False
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,accept_downloads=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":1200,"height":800})
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    ctx.route("https://pbs.twimg.com/**",lambda r:r.fulfill(status=200,content_type="image/png",headers={"access-control-allow-origin":"*"},body=png(320,200,(90,60,40))))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html",body=HTML))
    pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto("https://x.com/home"); pg.wait_for_timeout(3000)
    check("操作栏里不再放相机按钮",pg.evaluate("!document.querySelector('.fl-shot')"))
    MENU="(()=>{const m=document.querySelector('[role=menu]');return m?[...m.querySelectorAll('[role=menuitem]')].map(i=>i.innerText.replace(/\\s+/g,'')):null})()"
    def share(i): pg.click(f"article >> nth={i} >> [data-engagement-action=share]"); pg.wait_for_timeout(350)
    got=[]
    for i in range(7):
        share(i); got.append(pg.evaluate(MENU)); share(i)
    check("分享菜单第一项是「生成分享图」(只插一次)",all(g and g[0]=="生成分享图C" and len(g)==3 for g in got[:5]),got[:5])
    check("长文章(卡片字样 / 接口标记)的分享菜单不加",all(g and len(g)==2 for g in got[5:]),got[5:])
    READY=f"!!{ROOT}.querySelector('[data-a=dl]:not([disabled])') && !!{ROOT}.querySelector('.stage .cv')"
    OPEN="!!document.getElementById('fl-shot-modal')"
    share(0); pg.click(".fl-shot-item")
    check("点菜单项:弹窗打开,菜单收起",poll(pg,f"{OPEN} && {READY}") and pg.evaluate("!document.querySelector('[role=menu]')"))
    pg.keyboard.press("Escape")
    def open_shot(i):
        pg.hover(f"article >> nth={i} >> [dir=auto] >> nth=0"); pg.keyboard.press("c"); return poll(pg,f"{OPEN} && {READY}")
    def no_open(): pg.wait_for_timeout(300); return not pg.evaluate(OPEN)
    pg.hover("article >> nth=0"); pg.keyboard.press("g"); pg.keyboard.press("c")
    check("G 再按 C(X 的创作者工作室)不触发",no_open())
    pg.wait_for_timeout(1600); pg.keyboard.press("Meta+c")
    check("⌘C 复制不触发",no_open())
    pg.evaluate("const i=document.createElement('input');i.id='ti';document.querySelector('article').append(i);i.focus()"); pg.keyboard.press("c")
    check("在输入框里打 c 不触发",no_open() and pg.evaluate("ti.value")=="c")
    pg.evaluate("ti.remove()")
    pg.hover("article >> nth=6 >> [dir=auto]" if False else "article >> nth=5"); pg.keyboard.press("c")
    check("长文章上按 C 不触发",no_open())
    def card(): return pg.evaluate(f"(()=>{{const c={ROOT}.querySelector('.stage .cv');return {{text:c.innerText,title:(c.querySelector('.title')||{{}}).innerText,li:c.querySelectorAll('li').length,end:(c.querySelector('.end')||{{}}).innerText,imgs:[...c.querySelectorAll('img')].map(i=>i.src.slice(0,11)),quote:(c.querySelector('.quote')||{{}}).innerText,h:c.offsetHeight,over:c.scrollWidth>c.clientWidth+1}}}})()")
    def download(name):
        with pg.expect_download(timeout=20000) as d: pg.click("#fl-shot-modal [data-a=dl]")
        path=os.path.join(OUT,name+".png"); d.value.save_as(path); b=open(path,"rb").read()
        return struct.unpack(">II",b[16:24]), len(b)
    check("指着帖子按 C:弹窗打开",open_shot(0))
    c=card()
    check("第一句当大标题、清单认成 3 条、末行当结尾句",c["title"]=="第一笔订单来了" and c["li"]==3 and c["end"]=="别等准备好。",c)
    check("作者名里的尖括号按文字显示,不当标签",'示例作者 <b>&' in c["text"],c["text"][:40])
    check("数据行:点赞、阅读、超粉丝量",all(s in c["text"] for s in ("286","3.2万","超粉丝量 16 倍")),c["text"][-80:])
    check("头像转成了 data: 地址",c["imgs"]==["data:image/"],c["imgs"])
    check("转发数和页面一致(转发 + 引用)","↻ 37" in c["text"],c["text"][-80:])
    ids=pg.evaluate(f"[...{ROOT}.querySelectorAll('button[data-t]')].map(b=>b.dataset.t)")
    check("12 套样式",len(ids)==12,ids)
    for i,t in enumerate(ids):
        pg.click(f"#fl-shot-modal button[data-t={t}]"); pg.wait_for_timeout(150)
        h=card()["h"]; size,bytes_=download(f"{i+1:02d}_{t}")
        check(f"样式 {t} 导出 PNG",size[0]==1080 and abs(size[1]-h*2)<=2 and bytes_>20000,(size,h,bytes_))
    pg.click("#fl-shot-modal input.data"); pg.wait_for_timeout(200)
    check("取消勾选后图上没有点赞数据","286" not in card()["text"])
    pg.click("#fl-shot-modal input.data"); pg.keyboard.press("Escape")
    check("Esc 关闭弹窗",pg.evaluate("!document.getElementById('fl-shot-modal')"))
    open_shot(1); c=card()
    check("长推:用接口里的全文,去掉结尾短链",  "第 8 段" in c["text"] and "t.co" not in c["text"],c["text"][:60])
    download("long"); pg.keyboard.press("Escape")
    open_shot(2); c=card()
    check("配图和引用帖都进了图,引用帖的图不混进配图",len(c["imgs"])==2 and "被引用帖子的正文" in (c["quote"] or "") and "@quoted" in c["quote"],c)
    check("普通配图上没有 ▶",pg.evaluate(f"!{ROOT}.querySelector('.stage .play')"))
    ORDER=f"(()=>{{const c={ROOT}.querySelector('.stage .cv'),e=c.querySelector('.end'),m=c.querySelector('.media');return !!e&&!!(e.compareDocumentPosition(m)&4)&&c.querySelectorAll('.end').length===1}})()"
    for t in ids:
        pg.click(f"#fl-shot-modal button[data-t={t}]"); pg.wait_for_timeout(80)
        check(f"样式 {t}:结尾那句在图片上面(和原帖顺序一致)",pg.evaluate(ORDER))
    for t in ("polaroid","magazine","cream"):
        pg.click(f"#fl-shot-modal button[data-t={t}]"); pg.wait_for_timeout(200); download("media_"+t)
    pg.screenshot(path=os.path.join(OUT,"modal.png"))
    pg.keyboard.press("Escape")
    open_shot(3); c=card()
    check("引用的是长文章:标题和摘要进引用框","长文标题" in (c["quote"] or "") and "长文摘要内容" in c["quote"] and "长文作者" in c["quote"],c["quote"])
    pg.keyboard.press("Escape")
    open_shot(4); c=card()
    em=pg.evaluate(f"[...{ROOT}.querySelectorAll('.stage .em')].map(e=>({{icon:e.firstElementChild.textContent,indent:e.lastElementChild.offsetLeft>e.firstElementChild.offsetLeft+8}}))")
    check("表情开头的行分两栏,换行后和文字对齐",[e["icon"] for e in em]==["💰","⛔️"] and all(e["indent"] for e in em),em)
    download("emoji")
    check("X 翻译过的帖子:截译文(折叠的用完整译文),不是英文原文","0 次会议，这行只有完整译文里有" in c["text"] and "solo entrepreneur" not in c["text"] and c["title"]=="2026，作为一名独立创业者",c["text"][:80])
    pg.keyboard.press("Escape")
    pg.click('article >> nth=7 >> [aria-label=分享帖子]'); pg.wait_for_timeout(350)
    g=pg.evaluate(MENU)
    check("旧版页面:分享菜单里也有「生成分享图」",g and g[0]=="生成分享图C" and len(g)==3,g)
    check("旧版页面:图标沿用 X 的样式类",pg.evaluate("document.querySelector('.fl-shot-item svg').getAttribute('class')")=="r-icon")
    pg.add_style_tag(content=".r-icon{fill:currentColor}")
    check("旧版页面:相机是线条图标,不被 X 的样式涂成实心",pg.evaluate("getComputedStyle(document.querySelector('.fl-shot-item svg')).fill")=="none")
    pg.click(".fl-shot-item")
    check("旧版页面:点菜单项打开弹窗,菜单收起",poll(pg,f"{OPEN} && {READY}") and pg.evaluate("!document.querySelector('[role=menu]')"))
    c=card()
    check("旧版页面:引用帖单独成框,它的图不混进配图",len(c["imgs"])==2 and all(s in (c["quote"] or "") for s in ("旧版被引用的人","@oldq","旧版引用帖的正文")),c)
    pg.keyboard.press("Escape")
    open_shot(8); c=card()
    check("视频封面上画 ▶",pg.evaluate(f"{ROOT}.querySelectorAll('.stage .m .play').length")==1 and len(c["imgs"])==2,c["imgs"])
    download("video"); pg.keyboard.press("Escape")
    def open_by_key(i):
        pg.hover(f"article >> nth={i} >> img >> nth=0"); pg.keyboard.press("c"); return poll(pg,f"{OPEN} && {READY}")
    def layout(i):
        page=pg.evaluate(f"(()=>{{const a=document.querySelectorAll('article')[{i}];return [...a.querySelectorAll('img[src*=\"/media/\"]')].filter(n=>!n.closest('[data-slot=embedded-tweet-frame],[role=link]')).map(n=>{{const r=n.getBoundingClientRect();return r.width/r.height}})}})()")
        shot=pg.evaluate(f"[...{ROOT}.querySelectorAll('.stage .media .m')].map(n=>n.offsetWidth/n.offsetHeight)")
        return page,shot
    open_by_key(12); c=card(); want,got_=layout(12)
    boxes=pg.evaluate(f"[...{ROOT}.querySelectorAll('.stage .media .m')].map(n=>[n.offsetLeft,n.offsetTop,n.offsetWidth,n.offsetHeight])")
    check("两张高矮不同比例的图:版式照搬页面(并排、宽窄不同、不裁成一样高)",len(got_)==2 and all(abs(a-b)<0.03 for a,b in zip(want,got_)) and abs(boxes[0][1]-boxes[1][1])<=1 and boxes[0][2]>boxes[1][2]*1.2,(want,got_,boxes))
    download("layout"); pg.keyboard.press("Escape")
    open_by_key(13); c=card(); ratios=pg.evaluate(f"[...{ROOT}.querySelectorAll('.stage .media img')].map(n=>n.offsetWidth/n.offsetHeight)")
    check("横向滑动的相册:每张按页面上的比例,不裁",len(ratios)==3 and all(abs(r-0.5)<0.03 for r in ratios),ratios); pg.keyboard.press("Escape")
    open_by_key(9); c=card()
    check("旧版页面:正文前藏着订阅提示,截的还是真正文",c["title"]=="第一笔订单来了" and "订阅" not in c["text"],c["text"][:60]); pg.keyboard.press("Escape")
    open_by_key(10); c=card()
    check("旧版页面:只有图的帖子,不拿看不见的提示当正文","订阅" not in c["text"],c["text"][:60]); pg.keyboard.press("Escape")
    eid=ctx.service_workers[0].url.split("/")[2] if ctx.service_workers else ctx.wait_for_event("serviceworker").url.split("/")[2]
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(600)
    pop.click('input[data-key=shotBtn]'); pop.wait_for_timeout(300); pg.bring_to_front()
    pg.wait_for_timeout(800); share(0); g=pg.evaluate(MENU); share(0); pg.hover("article >> nth=0"); pg.keyboard.press("c")
    check("弹窗里关掉开关:菜单项和快捷键都停用",g and len(g)==2 and no_open(),g)
    check("页面没有 JS 错误",not errs,errs)
    ctx.close()
print("ALL PASS" if ok else "SOME FAILED"); raise SystemExit(0 if ok else 1)
