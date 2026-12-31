# -*- coding: utf-8 -*-
"""潜力标:倍数档位、广告识别不误伤、详情页认主帖不串到引用卡片/回复上、和流速标不打架。
运行:python3 tests/e2e_pot.py"""
import json, tempfile, os, time
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
def U(h,f=3000): return {"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":h},"relationship_counts":{"followers":f,"following":100}}
created=int((time.time()-3600)*1000)
def T(i,h,v,f=3000,like=None): return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(v)},"legacy":{"lang":"en"},"counts":{"favorite_count":v//100 if like is None else like,"retweet_count":0,"reply_count":0,"quote_count":0},"details":{"created_at_ms":created,"full_text":"hello"},"core":{"user_results":{"result":U(h,f)}}}
# promotedTrendsEnabled 这种布尔开关不能把整包都当广告
data=json.dumps({"promotedTrendsEnabled":True,"data":[T(1,"hot",80000),T(2,"poll",80000),T(3,"cheap",90000,like=20),T(4,"meta",80000),T(5,"mine",80000),T(6,"low",900),T(7,"promo",80000),T(51,"meme",8000),T(50,"meme",31600)],
  "entries":[{"entryId":"tweet-4","content":{"promotedMetadata":{"advertiser":"x"},"tweet":T(4,"meta",80000)}}]})
AV="https://pbs.twimg.com/profile_images/1/x_normal.jpg"
def head(h,tid=None,mark=""):
    t=f'<span style="margin-left:6px"><a href="/{h}/status/{tid}">1小时</a></span>' if tid else ''
    return (f'<div style="display:flex;width:560px;height:40px"><div style="display:flex;height:40px;flex:1"><div style="display:flex">'
      f'<div style="width:40px;height:40px"><a href="/{h}"><img src="{AV}" width=40 height=40></a></div>'
      f'<div style="display:flex;margin-left:8px"><span><a href="/{h}">{h}</a></span><span><a href="/{h}"><span dir="ltr">@{h}</span></a></span></div></div>{t}</div>'
      f'{mark}<div style="width:32px"><button>…</button></div></div>')
BAR='<div role="group" style="display:flex;justify-content:space-between;width:534px;height:20px"><div style="width:142px"><button>r</button></div><div style="width:142px"><button>t</button></div><div style="width:142px"><button>l</button></div><div style="width:108px"><button>g</button><button>b</button></div></div>'
# 真实页面的结构:名字区有 User-Name 标记,右边依次是「推广」链接、Grok 按钮、更多按钮
def promo_head():
    return (f'<div style="display:flex;width:560px;height:40px"><div data-testid="User-Name" style="display:flex;width:260px;height:20px"><span><a href="/promo">promo</a></span><span><a href="/promo"><span dir="ltr">@promo</span></a></span><span><a href="/promo/status/7">1小时</a></span></div>'
            '<div style="flex:1"></div><div style="display:flex;width:122px"><a href="/promo/quick_promote_web/intro" style="display:block;flex:none;width:62px;height:32px">推广</a><button style="width:20px">g</button><button style="width:32px">…</button></div></div>')
def card(h,qid): return (f'<div data-slot="embedded-tweet-frame" role="link" tabindex="0"><article>{head(h)}<div>quoted body</div><a href="/{h}/status/{qid}/photo/1">图</a></article></div>')
def wrap(x): return f'<article role="none"><div style="display:flex;flex-direction:column;width:560px">{x}</div></article>'
TL=(wrap(head("hot",1)+'<div>a</div>'+BAR)
   +wrap(head("poll",2)+'<div>投票</div><div><span>广告</span></div><div><span>Ad</span></div>'+BAR)   # 正文下面的投票选项
   +wrap(head("cheap",3)+'<div>b</div>'+BAR)
   +wrap(head("meta",4)+'<div>c</div>'+BAR)
   +wrap(head("low",6)+'<div>e</div>'+BAR)   # 900 次 / 3000 粉,不到 1 倍
   +wrap(head("mine",5,"<button><span>推广</span></button>")+'<div>d</div>'+BAR)
   +wrap(promo_head()+'<div>d</div>'+BAR))   # 自己帖子头部的「推广」按钮
DT=wrap(head("meme")+'<div>quote</div>'+card("meme",50)+BAR)+wrap(head("meme",99)+'<div>self reply</div>'+BAR)
def page(body): return ('<!doctype html><html><body style="margin:20px"><nav aria-label="主要"><a aria-label="个人资料" href="/me">me</a></nav>'
    f'<main style="width:600px">{body}</main><script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/a/TweetDetail");x.send()</script></body></html>')
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,"" if c else e)
Q="""[...document.querySelectorAll('main > article')].map(a=>({pot:[...a.querySelectorAll('.fl-pot')].map(e=>e.innerText.trim()),flow:a.querySelectorAll('.fl-flow').length,hit:a.querySelectorAll('.fl-hit').length}))"""
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":900,"height":900})
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    def open_(path,body):
        pg=ctx.new_page(); pg.route("https://x.com"+path,lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=page(body)))
        pg.goto("https://x.com"+path); pg.wait_for_timeout(3000); return pg
    pg=open_("/home",TL); s=pg.evaluate(Q); print(s)
    t=lambda i:(s[i]["pot"] or [""])[0]
    check("3000 粉 8 万次:低粉新爆 27倍",len(s[0]["pot"])==1 and "27" in t(0) and "✨" in t(0),s[0])
    check("投票选项里写着「广告」不算广告;布尔开关也不算",len(s[1]["pot"])==1 and "💰" not in t(1) and "💰" not in t(0),s)
    check("9 万次只有 20 个赞:疑似投放","疑似投放" in t(2) or t(2)=="💰",s[2])
    check("接口带 promotedMetadata:广告","广告" in t(3) or t(3)=="💰",s[3])
    check("不到 1 倍的不显示潜力标,流速标照常",s[4]["pot"]==[] and s[4]["flow"]==1,s[4])
    check("自己帖子上的「推广」按钮不算广告",len(s[5]["pot"])==1 and "💰" not in t(5),s[5])
    check("不再有旧的低粉爆款标记",all(x["hit"]==0 for x in s),s)
    hit=pg.evaluate("""(()=>{const a=[...document.querySelectorAll('main > article')].pop();const l=a.querySelector('a[href*=quick_promote]').getBoundingClientRect();return [...a.querySelectorAll('.fl-pot,.fl-flow')].map(e=>e.getBoundingClientRect()).filter(r=>r.right>l.left&&r.left<l.right&&r.bottom>l.top&&r.top<l.bottom).length+'/'+a.querySelectorAll('.fl-pot,.fl-flow').length})()""")
    check("头部的「推广」链接不被标盖住",hit.startswith("0/") and hit!="0/0",hit)
    # 多等几轮复查(1.5 / 4 / 9 秒),两个标不能来回换
    sig="""(()=>[...document.querySelectorAll('.fl-pot,.fl-flow')].map(e=>e.innerText+'|'+e.dataset.flPlace).join(';'))()"""
    pg.wait_for_timeout(2000); a=pg.evaluate(sig); pg.wait_for_timeout(6500); b=pg.evaluate(sig)
    check("流速标和潜力标稳定不闪",a==b,(a,b)); pg.close()
    pg=open_("/meme/status/51",DT)
    n=pg.evaluate("""({all:document.querySelectorAll('main .fl-pot').length,card:document.querySelectorAll('[data-slot] .fl-pot, [data-slot] .fl-flow').length,main:[...document.querySelector('main > article').querySelectorAll('.fl-pot')].filter(e=>!e.closest('[data-slot]')).map(e=>e.innerText)})""")
    check("详情页主帖没有时间链接也能认出",len(n["main"])==1,n)
    check("同作者的引用卡片和自回复不借用主帖的数",n["card"]==0 and n["all"]==1,n); pg.close()
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
