# -*- coding: utf-8 -*-
"""X 2026-12 改版回归:页面上没有任何 data-testid、推文头部没有 <time>、没有 role=link、列表行是 li。
结构按真实页面量出来的样子手搭(见 xdom.js 注释)。粉丝透镜必须照样出徽标、流速标、头像环、列表徽标、名片图标。
运行:python3 tests/e2e_newx.py"""
import json, tempfile, hashlib, os, subprocess, time
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
def user(h,fol,fing,created,fby=False,ifo=False): return {"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":h,"created_at":created},"relationship_counts":{"followers":fol,"following":fing},"relationship_perspectives":{"followed_by":fby,"following":ifo},"tweet_counts":{"tweets":4321}}
def tweet(i,u,views,likes,created_ms):
    # 改版后的推文格式:legacy 里只剩 lang 之类,点赞数在 counts,发布时间(毫秒)和正文在 details
    return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(views)},"legacy":{"lang":"en"},"counts":{"favorite_count":likes,"retweet_count":0,"reply_count":0,"quote_count":0,"bookmark_count":0},"details":{"created_at_ms":created_ms,"full_text":"hello"},"core":{"user_results":{"result":u}}}
big=user("bigv",520000,300,"Mon Jan 01 00:00:00 +0000 2016",True,True); farm=user("farm",2000,1900,"Mon Jan 01 00:00:00 +0000 2023")
me=user("meme",800,300,"Mon Jan 01 00:00:00 +0000 2020")
created=int((time.time()-3600)*1000)
AV="https://pbs.twimg.com/profile_images/1/x_normal.jpg"
def art(h,tid):
    # 新版:名字区(头像 + 显示名 + @ID + 时间)是头部行的直接子元素;没有 <time>;操作栏里没有 analytics 链接
    return (f'<article role="none"><div style="display:flex;flex-direction:column;width:560px">'
      f'<div style="display:flex;flex-direction:row;width:560px;height:20px"><div style="display:flex;flex-direction:row;flex:1;position:relative"><div style="display:flex;flex-direction:row;height:40px">'
      f'<div style="position:relative;width:40px;height:40px"><a href="/{h}" tabindex="-1"><img src="{AV}" width=40 height=40 style="border-radius:50%"></a><span style="position:absolute;left:0;bottom:0;width:34px;height:8px"><i style="display:block;width:64px;height:8px"></i></span></div>'
      f'<div style="display:flex;flex-direction:row;margin-left:8px"><span><a href="/{h}">{h}</a></span><span><a href="/{h}"><span dir="ltr">@{h}</span></a></span></div></div>'
      f'<span style="margin-left:6px"><a href="/{h}/status/{tid}">1小时</a></span></div>'
      f'<div style="width:32px"><button aria-label="更多">…</button></div></div>'
      f'<div dir="auto">tweet text</div><div role="group" aria-label="1 条回复" style="display:flex;flex-direction:row;justify-content:space-between;width:534px;height:20px"><div style="width:142px"><button>r</button></div><div style="width:142px"><button>t</button></div><div style="width:142px"><button>l</button></div><div style="width:108px"><button>g</button><button>b</button><button>s</button></div></div></div></article>')
def lite(h,tid):
    # X 的简化版操作栏(新帖子先渲染成这样):没有 role="group",每个按钮外面包一层 data-engagement-action
    a=art(h,tid).replace(' role="group"','')
    for k,c in (("reply","r"),("retweet","t"),("like","l")):
        a=a.replace(f'<div style="width:142px"><button>{c}</button></div>',f'<div data-engagement-action="{k}" style="width:142px"><button>{c}</button></div>')
    return a
def li(h): return (f'<li><div role="link"><a href="/{h}"></a><div><div><a href="/{h}"><div><img src="{AV}" width=40 height=40></div></a>'
      f'<div><div><div><span><a href="/{h}"><div dir="auto">{h}</div></a></span><span><a href="/{h}"><span dir="ltr">@{h}</span></a></span></div><span>关注了你</span><button>关注</button></div></div></div></div></div></li>')
HTML=('<!doctype html><html><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a href="/home">h</a><a aria-label="个人资料" href="/meme">me</a></nav>'
  f'<main style="width:600px">{art("bigv",1)}{lite("farm",2)}<ul>{li("bigv")}{li("farm")}</ul></main><aside style="width:380px"><section><ul>{li("bigv")}</ul></section></aside>'
  '<script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/abc/HomeTimeline");x.send()</script></body></html>')
farm["relationship_perspectives"]={"followed_by":True,"following":False}
data=json.dumps({"data":[tweet(1,big,100000,6000,created),tweet(2,farm,300,2,created),me]})
PROF=('<!doctype html><html><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav><main style="width:600px">'
  f'<div style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;width:570px;height:68px"><a href="/bigv/photo" aria-label="打开个人资料照片" style="display:block;width:136px;height:136px"><div><img src="{AV}" width=136 height=136></div></a><div style="width:0"></div><div style="width:0"></div>'
  '<div style="display:flex;flex-direction:row;height:36px;align-items:flex-end"><div style="width:36px;height:36px"><button aria-label="更多">…</button></div><div style="width:36px;height:36px"><button>关注</button></div></div></div>'
  '<div><span><h1>bigv</h1></span><span>@bigv</span></div></div>'
  '<script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/abc/UserByScreenName");x.send()</script></main></body></html>')
# 直接打开/刷新页面时,X 把第一屏的接口原文当字符串写进内联脚本(执行完把自己删掉),一个接口请求都不发
ssr_user=user("ssrguy",88000,100,"Mon Jan 01 00:00:00 +0000 2016")
ssr_str=json.dumps(json.dumps({"data":[tweet(11,ssr_user,43210,500,created)],"note":"a<b 中文 \\x41 \"q\""},ensure_ascii=False),ensure_ascii=False).replace("<","\\x3C")
SSR=('<!doctype html><html><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav>'
  f'<main style="width:600px">{art("ssrguy",11)}</main>'
  f'<script>(function(d){{window.__ssr=d}})({ssr_str});document.currentScript.remove()</script></body></html>')
# 新版详情页主帖:「头像占位 | 名字列」两栏,真正的头像 + 名字在名字列里、用负外边距拉回左边,右边是一组按钮;发布时间不在头部
def focal(h):
    return ('<article><div style="display:flex;flex-direction:column;width:560px"><div style="display:flex;flex-direction:column;gap:12px">'
      '<div style="display:flex;flex-direction:row;gap:8px;height:40px"><div style="display:flex;flex-direction:column;width:40px;flex:none"></div>'
      '<div style="display:flex;flex-direction:column;flex:1;min-width:0"><div style="display:flex;flex-direction:row;justify-content:space-between;gap:8px">'
      f'<div style="display:flex;flex-direction:row;gap:8px;margin-left:-48px;min-width:0"><div style="width:40px;height:40px"><a href="/{h}"><img src="{AV}" width=40 height=40></a></div>'
      f'<div style="display:flex;flex-direction:column"><span><a href="/{h}">{h}</a></span><span><a href="/{h}"><span dir="ltr">@{h}</span></a></span></div></div>'
      '<div style="display:flex;flex-direction:row;height:30px"><span><button aria-label="解释这个帖子" style="width:32px;height:32px">G</button></span><button aria-label="更多" style="width:32px;height:32px">…</button></div>'
      '</div></div></div><div dir="auto">focal text</div></div>'
      '<div role="group" style="display:flex;flex-direction:row;height:20px"><button>r</button><button>t</button><button>l</button></div></div></article>')
asahi=user("asahi",2899,100,"Mon Jan 01 00:00:00 +0000 2020")
FOCAL=('<!doctype html><html><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav>'
  f'<main style="width:600px">{focal("asahi")}</main><script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/abc/TweetDetail");x.send()</script></body></html>')
# 2026-12-30 起的写法:第一屏数据是一个纯 JSON 脚本块
ssr2_user=user("jsonguy",66000,100,"Mon Jan 01 00:00:00 +0000 2016")
ssr2=json.dumps([{"kind":1,"requestId":1,"key":"k","result":{"kind":1,"value":{"data":[tweet(21,ssr2_user,54321,500,created)]}}}],ensure_ascii=False).replace("<","\\u003c")
SSR2=('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:20px;font-family:sans-serif"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav>'
  f'<main style="width:600px">{art("jsonguy",21)}</main><script type="application/json" data-graphql-request-stream>{ssr2}</script></body></html>')
PROFDATA=json.dumps({"data":{"user":{"result":big}}})
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,e)
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":1100,"height":700})
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=HTML))
    pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)+" @ "+str(getattr(e,"stack","") or "")[:400]))
    pg.goto("https://x.com/home"); pg.wait_for_timeout(3000)
    n=pg.evaluate("document.querySelectorAll('[data-testid]').length"); check("夹具里没有任何 data-testid",n==0,n)
    s=pg.evaluate("[...document.querySelectorAll('article')].map(a=>{const b=a.querySelector('.fl-badge');return {badge:!!b,text:b?b.innerText:'',flow:!!a.querySelector('.fl-flow'),ring:!!a.querySelector('.fl-ring')}})")
    print(s)
    check("推文头部出粉丝徽标(52万 粉丝)","52万" in s[0]["text"],s[0])
    check("第二条推文也出徽标",s[1]["badge"],s[1])
    check("推文流速标出现(没有 <time>、没有 analytics 链接也能放)",s[0]["flow"],s[0])
    check("头像光环出现",s[0]["ring"],s[0])
    ft=pg.evaluate("document.querySelector('article .fl-flow').textContent")
    check("头像上有超出盒子的装饰(排名牌等)时,流速标照样带文字,不缩成只剩图标","/分" in ft,ft)
    lite_bar="document.querySelectorAll('article')[1].querySelector('[data-engagement-action]').parentElement"
    lt=pg.evaluate(f"(()=>{{const a=document.querySelectorAll('article')[1],e=a.querySelector('.fl-views');return {{group:!!a.querySelector('[role=group]'),badge:!!a.querySelector('.fl-badge'),ring:!!a.querySelector('.fl-ring'),views:!!e&&e.parentElement===a.querySelector('[data-engagement-action=like]')}}}})()")
    check("简化版操作栏(没有 role=group)的推文:徽标、头像环、阅读量照样出",not lt["group"] and lt["badge"] and lt["ring"] and lt["views"],lt)
    pg.evaluate(f"(()=>{{const b={lite_bar},n=b.cloneNode(true);n.querySelectorAll('.fl-views').forEach(x=>x.remove());n.setAttribute('role','group');b.replaceWith(n)}})()"); pg.wait_for_timeout(600)
    up=pg.evaluate("(()=>{const a=document.querySelectorAll('article')[1],g=a.querySelector('[role=group]');return {n:a.querySelectorAll('.fl-views').length,inBar:!!g.querySelector('.fl-views'),badge:a.querySelectorAll('.fl-badge').length}})()")
    check("X 把它换成完整版操作栏后:阅读量补回来,且不重复",up["n"]==1 and up["inBar"] and up["badge"]==1,up)
    v=pg.evaluate("[...document.querySelectorAll('article')].map(a=>{const e=a.querySelector('.fl-views'),g=a.querySelector('[role=group]');return e?{text:e.innerText.trim(),inLike:e.parentElement===g.children[2],gap:e.getBoundingClientRect().left-e.parentElement.querySelector('button').getBoundingClientRect().right,n:a.querySelectorAll('.fl-views').length}:null})")
    # 阅读量放进去前后,X 自己的按钮位置不能动
    BTN="[...document.querySelector('article [role=group]').querySelectorAll('button')].map(b=>Math.round(b.getBoundingClientRect().left))"
    moved=pg.evaluate(f"(()=>{{const a={BTN};const e=document.querySelector('article .fl-views'),h=e.parentElement;e.remove();const b={BTN};h.append(e);return [a,b]}})()")
    check("放进阅读量前后,回复/转推/点赞/分享的位置一点没动",moved[0]==moved[1],moved)
    # 窄窗口:真实页面的每一格是 flex:1 且能缩到 0,阅读量不能压到后面的按钮上,按钮重排后它也还在点赞右边
    narrow=pg.evaluate("""(()=>{const g=document.querySelector('article [role=group]'),cells=[...g.children],old=cells.map(c=>c.style.cssText);
      cells.slice(0,3).forEach(c=>{c.style.flex='1 1 0';c.style.minWidth='0'});g.style.width='360px';
      const v=g.querySelector('.fl-views'),like=cells[2].querySelector('button'),r=v.getBoundingClientRect();
      const out={over:r.right-cells[3].getBoundingClientRect().left};cells[2].append(like);out.after=v.getBoundingClientRect().left-like.getBoundingClientRect().right;
      g.style.width='';cells.forEach((c,i)=>c.style.cssText=old[i]);return out})()""")
    check("操作栏变窄时阅读量不压后面的按钮;点赞按钮重绘后它仍在右边",narrow["over"]<=0.5 and narrow["after"]>=0,narrow)
    print(v)
    check("阅读量默认放进点赞那一格的右半边(和点赞数隔开),只放一个",v[0] and v[0]["inLike"] and v[0]["gap"]>=10 and v[0]["n"]==1,v)
    check("阅读量文字:10 万次显示成「10万」;300 次显示「300」",v[0]["text"]=="10万" and v[1]["text"]=="300",[x and x["text"] for x in v])
    eid="".join(chr(ord("a")+int(c,16)) for c in hashlib.sha256(EXT.encode()).hexdigest()[:32])
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(600)
    pop.click('input[data-key=viewsPos][value=header] + span'); pop.wait_for_timeout(300); pg.bring_to_front(); pg.wait_for_timeout(1500)
    h=pg.evaluate("(()=>{const a=document.querySelector('article'),e=a.querySelector('.fl-views');const t=a.querySelector('a[href*=\"/status/\"]');return e?{inGroup:!!e.closest('[role=group]'),afterTime:e.previousElementSibling===t.closest('span'),n:a.querySelectorAll('.fl-views').length}:null})()")
    check("改成「头部时间旁」:阅读量跟在发布时间后面,操作栏里的没了",h and h["afterTime"] and not h["inGroup"] and h["n"]==1,h)
    pop.bring_to_front(); pop.click('input[data-key=viewsPos][value=off] + span'); pop.wait_for_timeout(300); pg.bring_to_front(); pg.wait_for_timeout(1500)
    check("选「不显示」:全部清除",pg.evaluate("document.querySelectorAll('.fl-views').length")==0)
    ov=pg.evaluate("""[...document.querySelectorAll('article')].map(a=>{const l=a.querySelector('.fl-line'),v=a.querySelector('img');if(!l||!v)return null;const b=l.querySelector('.fl-badge').getBoundingClientRect(),r=v.getBoundingClientRect();return b.left>=r.right-1||b.top>=r.bottom})""")
    check("新版结构:徽标行不被头像盖住",all(x for x in ov) and len(ov)>=1,ov)
    # ---- 头像下沿有别人的名次牌(如其它插件的「4929」):环和小图标要让开,不盖住它 ----
    pg.evaluate("""()=>{const r=document.querySelector('article .fl-ring');const c=r.parentElement;c.dataset.flPillChk='0';c.dataset.flPillAt='0';const h=c.parentElement;if(getComputedStyle(h).position==='static')h.style.position='relative';const p=document.createElement('div');p.id='fakepill';p.textContent='29.1k·4929';p.style.cssText='position:absolute;left:0;top:'+(c.offsetTop+c.offsetHeight-10)+'px;height:16px;padding:0 4px;font-size:11px;background:#fff;border:1px solid #888;z-index:2';h.appendChild(p);}""")
    pg.mouse.wheel(0,5); pg.wait_for_timeout(2000); pg.mouse.wheel(0,-5); pg.wait_for_timeout(2000)
    pl=pg.evaluate("""()=>{const r=document.querySelector('article .fl-ring');const c=r.parentElement;const z=(e)=>e&&getComputedStyle(e).zIndex;return {flag:c.dataset.flPill,ring:z(r),avx:z(c.querySelector('.fl-avx')),clip:getComputedStyle(r).clipPath,cut:c.style.getPropertyValue('--fl-cut')}}""")
    nf=pg.evaluate("[...document.querySelectorAll('article .fl-ring')].slice(1).map(r=>r.parentElement.dataset.flPill||'')")
    check("没有牌子的头像:不误判",all(x=="" for x in nf),nf)
    check("头像下沿有别人的牌子:打上标记,环在牌子那一截断开(不遮挡)",pl["flag"]=="1" and "inset" in pl["clip"] and pl["cut"].endswith("px"),pl)
    # ---- 运行状态:弹窗能看出「页面结构认得出 + 数据抓得到」----
    pg.wait_for_timeout(1500)
    pop.bring_to_front(); pop.reload(); pop.wait_for_timeout(800)
    hm=pop.inner_text("#healthMsg"); print(hm)
    check("弹窗「运行状态」:显示运行正常,并写明识别 2/2 条推文",("运行正常" in hm) and "2/2" in hm,hm)
    pg.bring_to_front()
    c=pg.evaluate("[...document.querySelectorAll('main ul li, aside li')].map(l=>{const b=l.querySelector('.fl-badge');return {badge:!!b,compact:!!b&&!b.querySelector('.fl-tag'),dim:l.classList.contains('fl-dim')}})")
    print(c)
    check("粉丝列表的行出徽标",c[0]["badge"] and c[1]["badge"],c)
    rel=pg.evaluate("(()=>{const t=e=>[...e.querySelectorAll('.fl-badge .fl-tag')].map(x=>x.textContent);return {cell:t(document.querySelectorAll('main ul li')[1]),head:t(document.querySelectorAll('article')[1])}})()")
    check("列表里 X 已经写了「关注了你」就不重复写;帖子头部照样写",("关注了你" not in rel["cell"]) and ("关注了你" in rel["head"]),rel)
    check("侧栏的行出精简徽标(无标签)",c[2]["badge"] and c[2]["compact"],c)
    check("互粉号的列表行被淡化",c[1]["dim"] and not c[0]["dim"],c)
    # ---- 本地缓存:刷新后 X 没走接口(没有任何数据包),见过的账号徽标仍应出现 ----
    ctx.unroute("https://api.x.com/graphql/**"); ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=json.dumps({"data":[]})))
    pg.goto("https://x.com/home"); pg.wait_for_timeout(3000)
    cb=pg.evaluate("[...document.querySelectorAll('article')].map(a=>{const b=a.querySelector('.fl-badge');return b?b.innerText.replace(/\\n/g,' '):''})")
    check("刷新后接口没返回数据:见过的账号仍然显示粉丝数徽标(来自本地缓存)",len(cb)==2 and "52万" in cb[0] and "2000" in cb[1],cb)
    ctx.unroute("https://api.x.com/graphql/**"); ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    ctx.route("https://x.com/ssrguy",lambda r:r.fulfill(status=200,content_type="text/html",body=SSR))
    pop.bring_to_front(); pop.reload(); pop.wait_for_timeout(600); pop.click('input[data-key=viewsPos][value=bar] + span'); pop.wait_for_timeout(300); pg.bring_to_front()
    pg.goto("https://x.com/ssrguy"); pg.wait_for_timeout(3000)
    sr=pg.evaluate("(()=>{const a=document.querySelector('article'),v=a.querySelector('.fl-views'),b=a.querySelector('.fl-badge');return {scripts:document.querySelectorAll('body script').length,views:v?v.innerText.trim():'',badge:b?b.innerText:'',flow:!!a.querySelector('.fl-flow')}})()")
    check("数据写在网页内联脚本里(没有任何接口请求):第一屏照样出徽标、阅读量、流速标",sr["views"]=="4.32万" and "8.8万" in sr["badge"] and sr["flow"] and sr["scripts"]==0,sr)
    ctx.unroute("https://api.x.com/graphql/**"); ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=json.dumps({"data":[]})))
    ctx.route("https://x.com/jsonguy",lambda r:r.fulfill(status=200,content_type="text/html",body=SSR2))
    pg.goto("https://x.com/jsonguy"); pg.wait_for_timeout(3000)
    sj=pg.evaluate("(()=>{const a=document.querySelector('article'),v=a.querySelector('.fl-views'),b=a.querySelector('.fl-badge');return {views:v?v.innerText.trim():'',badge:b?b.innerText:'',flow:!!a.querySelector('.fl-flow')}})()")
    check("第一屏数据是纯 JSON 脚本块(新写法):照样出徽标、阅读量、流速标",sj["views"]=="5.43万" and "6.6万" in sj["badge"] and sj["flow"],sj)
    ctx.unroute("https://api.x.com/graphql/**"); ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=json.dumps({"data":[tweet(12,asahi,42000,228,created)]})))
    ctx.route("https://x.com/asahi/status/12",lambda r:r.fulfill(status=200,content_type="text/html",body=FOCAL))
    pg.goto("https://x.com/asahi/status/12"); pg.wait_for_timeout(5000)
    fo=pg.evaluate("""(()=>{const a=document.querySelector('article'),R=a.getBoundingClientRect(),f=a.querySelector('.fl-flow'),p=a.querySelector('.fl-pot'),img=a.querySelector('img').getBoundingClientRect(),
      nm=a.querySelector('span[dir=ltr]').getBoundingClientRect(),btn=a.querySelector('button[aria-label]').getBoundingClientRect(),box=e=>e&&e.getBoundingClientRect(),l=box(a.querySelector('.fl-line .fl-badge'));
      const c=[box(p),box(f)].filter(Boolean);return {flow:!!f,pot:!!p,avatarX:Math.round(img.left-R.left),right:Math.round(Math.max(...c.map(r=>r.right))-btn.left),left:Math.round(Math.min(...c.map(r=>r.left))-nm.right),text:f?f.textContent+'|'+(p?p.textContent:''):'',line:l?[Math.round(l.left-R.left),Math.round(l.top-img.bottom)]:null}})()""")
    check("详情页主帖(头像|名字列两栏):头像名字不被挤走,标在名字右边、按钮左边,不冲出正文栏",fo["flow"] and fo["pot"] and fo["avatarX"]==0 and -12<=fo["right"]<=0 and fo["left"]>=0,fo)
    check("详情页主帖:粉丝徽标在名字下面,不盖头像",fo["line"] and fo["line"][1]>=-22 and fo["line"][0]>=40,fo["line"])
    ctx.route("https://x.com/bigv",lambda r:r.fulfill(status=200,content_type="text/html",body=PROF))
    ctx.unroute("https://api.x.com/graphql/**"); ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=PROFDATA))
    pg.goto("https://x.com/bigv"); pg.wait_for_timeout(3500)
    r=pg.evaluate("(()=>{const b=document.querySelector('.fl-card-btn');return b?{inRow:b.classList.contains('in-row'),first:b.parentElement.firstElementChild===b,siblings:b.parentElement.children.length}:null})()")
    check("个人主页:名片图标放进那排按钮的最左边(新结构没有 userActions)",r and r["inRow"] and r["first"],r)
    for tab in ("reposts","replies"):
        ctx.route("https://x.com/bigv/"+tab,lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=PROF))
        pg.goto("https://x.com/bigv/"+tab); pg.wait_for_timeout(3500)
        check(f"个人主页的 /{tab} 页:名片图标照样在",pg.evaluate("!!document.querySelector('.fl-card-btn.in-row')"))
    check("无页面报错",not errs,errs)
    # ---- 扩展被重新加载(开发者点刷新/商店更新):已打开页面里的旧脚本变孤儿,要自己收拾干净、不再报 Extension context invalidated ----
    pg.goto("https://x.com/home"); pg.wait_for_timeout(3000)
    before=pg.evaluate("document.querySelectorAll('.fl-badge, .fl-flow, .fl-ring').length")
    msgs=[]; pg.on("console",lambda m: msgs.append(m.text) if m.type=="error" else None)
    sw=[w for w in ctx.service_workers if eid in w.url][0]
    try: sw.evaluate("chrome.runtime.reload()")
    except Exception: pass
    pg.wait_for_timeout(9000)
    after=pg.evaluate("document.querySelectorAll('.fl-badge, .fl-flow, .fl-ring, .fl-views').length")
    check("扩展重新加载后:旧页面里残留的标记被清干净,且没有 Extension context invalidated 报错",before>0 and after==0 and not any("context invalidated" in m for m in msgs) and not any("context invalidated" in e for e in errs),[before,after,msgs[:2],errs[:2]])
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
