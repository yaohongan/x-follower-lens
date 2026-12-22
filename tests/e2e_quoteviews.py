# -*- coding: utf-8 -*-
"""新版结构的引用帖:阅读量 / 流速只能算自己这条,绝不能拿卡片里原帖的;详情页不显示我们的阅读量。
结构照 2026-12 真实页面:引用卡片 = div[data-slot=embedded-tweet-frame],详情页的发布时间链接在正文和卡片下面。
运行:python3 tests/e2e_quoteviews.py"""
import json, tempfile, os, time
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
def U(h): return {"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":h},"relationship_counts":{"followers":3000,"following":100}}
created=int((time.time()-3600)*1000)
def T(i,h,v): return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(v)},"legacy":{"lang":"en"},"counts":{"favorite_count":1,"retweet_count":0,"reply_count":0,"quote_count":0},"details":{"created_at_ms":created,"full_text":"hello"},"core":{"user_results":{"result":U(h)}}}
data=json.dumps({"data":[T(51,"meme",1320),T(50,"orig",31600),T(60,"orig",31600),T(52,"other",800)]})
AV="https://pbs.twimg.com/profile_images/1/x_normal.jpg"
def head(h,tid=None):
    t=f'<span style="margin-left:6px"><a href="/{h}/status/{tid}">1小时</a></span>' if tid else ''
    return (f'<div style="display:flex;width:560px;height:40px"><div style="display:flex;height:40px;flex:1"><div style="display:flex">'
      f'<div style="width:40px;height:40px"><a href="/{h}"><img src="{AV}" width=40 height=40></a></div>'
      f'<div style="display:flex;margin-left:8px"><span><a href="/{h}">{h}</a></span><span><a href="/{h}"><span dir="ltr">@{h}</span></a></span></div></div>{t}</div>'
      f'<div style="width:32px"><button>…</button></div></div>')
def card(qid): return (f'<div data-slot="embedded-tweet-frame" role="link" tabindex="0" style="border:1px solid #ccc"><a href="/orig/status/{qid}" tabindex="-1"></a>'
      f'<article><div>orig @orig</div><a href="/orig/status/{qid}/photo/1">图</a></article></div>')
BAR='<div role="group" style="display:flex;flex-direction:row;justify-content:space-between;width:534px;height:20px"><div style="width:142px"><button>r</button></div><div style="width:142px"><button>t</button></div><div style="width:142px"><button>l</button></div><div style="width:108px"><button>g</button><button>b</button><button>s</button></div></div>'
def wrap(x): return f'<article role="none"><div style="display:flex;flex-direction:column;width:560px">{x}</div></article>'
# 时间线:自己的链接在名字区;第二条的自己编号(99)接口里没给数
TL=wrap(head("meme",51)+'<div>quote</div>'+card(50)+BAR)+wrap(head("meme",99)+'<div>quote</div>'+card(60)+BAR)+wrap(head("orig",60)+'<div>hit</div>'+BAR)
# 详情页:卡片在前,自己的时间链接在后;下面跟一条回复
DT=(wrap(head("meme")+'<div>quote</div>'+card(50)+'<div><span><a href="/meme/status/51">19:45 · 2026年12月21日</a></span> · <a href="/meme/status/51/analytics">1,320浏览</a></div>'+BAR)
    +wrap(head("other",52)+'<div>reply</div>'+BAR))
def page(body): return ('<!doctype html><html><body style="margin:20px"><nav aria-label="主要"><a aria-label="个人资料" href="/meme">me</a></nav>'
    f'<main style="width:600px">{body}</main><script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/a/TweetDetail");x.send()</script></body></html>')
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,"" if c else e)
Q="""[...document.querySelectorAll('main > article')].map(a=>({hit:[...a.querySelectorAll('.fl-badge .fl-hit')].map(e=>e.textContent),views:[...a.querySelectorAll('.fl-views')].map(e=>e.innerText.trim()),flow:[...a.querySelectorAll('.fl-flow')].map(e=>e.innerText.trim())}))"""
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":900,"height":800})
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    def run(path,body):
        pg=ctx.new_page(); pg.route("https://x.com"+path,lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=page(body)))
        pg.goto("https://x.com"+path); pg.wait_for_timeout(3000); s=pg.evaluate(Q); pg.close(); return s
    s=run("/home",TL); print(s)
    check("时间线引用帖:阅读量是自己的 1320,不是原帖的 3.2万",s[0]["views"]==["1320"] or s[0]["views"]==["1,320"],s[0])
    check("时间线引用帖,自己那条还没数:宁可不显示,也不拿原帖的顶",s[1]["views"]==[] and s[1]["flow"]==[],s[1])
    check("低粉爆款:3000 粉、3.16 万次 → 粉丝徽标里标 10倍(操作栏不标);1320 次的不标",s[2]["hit"]==["💎 低粉爆款 10倍"] and "💎" not in s[2]["views"][0] and s[0]["hit"]==[],s)
    d=run("/meme/status/51",DT); print(d)
    check("详情页:主帖和回复都不显示我们的阅读量",d[0]["views"]==[] and d[1]["views"]==[],d)
    check("详情页引用帖:流速按自己的 1320 算(约 22/分),不是原帖的 500+/分",len(d[0]["flow"])==1 and "22" in d[0]["flow"][0],d[0])
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
