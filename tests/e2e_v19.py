"""v0.19 三个功能:账号状态(徽标小点 + 悬停卡)、评论区大 V 高亮/低质量淡化、粉丝构成(列表页统计条 + 面板)。
运行:python3 tests/e2e_v19.py"""
import json, tempfile, time, os, hashlib
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
eid="".join(chr(ord("a")+int(c,16)) for c in hashlib.sha256(EXT.encode()).hexdigest()[:32])
now=time.time(); ago=lambda h: time.strftime("%a %b %d %H:%M:%S +0000 %Y", time.gmtime(now-h*3600))
def user(h,f,g=100,**extra):
    u={"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":h,"created_at":"Mon Jan 01 00:00:00 +0000 2016"},"relationship_counts":{"followers":f,"following":g}}
    u.update(extra); return u
def tw(i,u,v=1000,age=2): return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(v)},"legacy":{"favorite_count":1,"retweet_count":0,"reply_count":0,"quote_count":0,"created_at":ago(age)},"core":{"user_results":{"result":u}}}
def art(i,h): return f'''<article data-testid="tweet" style="position:relative;width:560px;padding:12px;box-sizing:border-box"><div style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;justify-content:space-between;width:100%"><div style="display:flex"><div style="display:flex;flex-direction:column"><div data-testid="User-Name"><div><a role="link" href="/{h}">{h}</a></div><div><a role="link" href="/{h}">@{h}</a><a href="/{h}/status/{i}"><time>2h</time></a></div></div></div></div><div style="display:flex;width:40px"><button>m</button></div></div><div role="group"><div><a href="/{h}/status/{i}/analytics">1</a></div></div></div></article>'''
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,e)

# ---- 1+2:同一个详情页里放主推文 + 几条回复(含账号状态各种情况)----
U={"main":user("mainguy",2000),
   "risky":user("riskyguy",500,fake=1,profile_metadata={"profile_interstitial_type":"fake_account"}),
   "prot":user("protguy",800,privacy={"protected":True}),
   "bigv":user("bigvguy",50000,100,is_blue_verified=True,verification_info={"is_identity_verified":True,"reason":{"verified_since_msec":"1781450372187"}},parody_commentary_fan_label="Parody"),
   "farm":user("farmguy",1500,1500),
   "clean":user("cleanguy",600,300)}
for k in U: U[k].pop("fake",None)
tweets=[tw(100,U["main"]),tw(101,U["risky"]),tw(102,U["prot"]),tw(103,U["bigv"]),tw(104,U["farm"]),tw(105,U["clean"])]
page_data=json.dumps({"data":tweets})
DETAIL='<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id=r></div><script>addEventListener("load",function(){document.getElementById("r").innerHTML='+json.dumps("".join(art(100+i,h) for i,h in enumerate(["mainguy","riskyguy","protguy","bigvguy","farmguy","cleanguy"])))+';var x=new XMLHttpRequest();x.open("GET","/i/api/graphql/h/TweetDetail");x.send()})</script></body></html>'

# ---- 长文章页:主帖的名字区没有时间链接,正文里还链了作者自己的另一条帖子 ----
FOCAL=art(999,"bigvguy").replace('<a href="/bigvguy/status/999"><time>2h</time></a>','').replace('<div role="group">','<div><a href="/bigvguy/status/103">我之前那条</a></div><div role="group">').replace('/status/999/analytics','/status/999/x')
ARTICLE='<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div id=r></div><script>addEventListener("load",function(){document.getElementById("r").innerHTML='+json.dumps(FOCAL+art(101,"riskyguy")+art(103,"bigvguy"))+';var x=new XMLHttpRequest();x.open("GET","/i/api/graphql/h/TweetDetail");x.send()})</script></body></html>'

# ---- 3:粉丝列表页 ----
fol=[]
fans_spec=[(100,50)]*5+[(2500,300)]*3+[(5000,400)]*4+[(15000,300)]*3+[(40000,100)]*2+[(70000,100)]*1+[(200000,50)]*1+[(1500,1500)]*2   # 共 21 位
for i,(f,g) in enumerate(fans_spec): fol.append(user(f"fan{i}",f,g))
owner=user("owneruser",21000,300)
fol_data=json.dumps({"data":{"owner":owner,"list":fol}})
FOL='<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div data-testid="primaryColumn"><div id="sticky" style="position:sticky;top:0;background:#fff"><div role="tablist"><div role="tab">认证关注者</div><div role="tab">关注者</div></div></div><div id=cells>cells</div></div><script>addEventListener("load",function(){var x=new XMLHttpRequest();x.open("GET","/i/api/graphql/h/Followers");x.send();var y=new XMLHttpRequest();y.open("GET","/i/api/graphql/h/SidebarUserRecommendations");y.send()})</script></body></html>'
rec_data=json.dumps({"data":[user("recommended1",9999),user("recommended2",8888)]})

with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":700,"height":900})
    def api(r):
        u=r.request.url
        body=fol_data if u.endswith("/Followers") else rec_data if "SidebarUser" in u else page_data
        r.fulfill(status=200,content_type="application/json",body=body)
    ctx.route("https://x.com/i/api/**",api)
    ctx.route("https://x.com/mainguy/status/100",lambda r:r.fulfill(status=200,content_type="text/html",body=DETAIL))
    ctx.route("https://x.com/bigvguy/status/999",lambda r:r.fulfill(status=200,content_type="text/html",body=ARTICLE))
    ctx.route("https://x.com/owneruser/followers",lambda r:r.fulfill(status=200,content_type="text/html",body=FOL))
    pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto("https://x.com/mainguy/status/100"); pg.wait_for_timeout(2500)

    dots=pg.evaluate("[...document.querySelectorAll('article')].map(a=>{const d=a.querySelector('.fl-badge .fl-dot');return d?d.className:null})")
    check("账号状态:带「疑似虚假账号」提示的 → 红点;受保护的(只是信息)→ 没有点;干净的 → 没有点",dots[1]=="fl-dot r2" and dots[2] is None and dots[5] is None,dots)
    def tip(sel):
        pg.mouse.move(2,2); pg.hover(sel); pg.wait_for_timeout(300)
        return pg.evaluate("(()=>{const t=document.getElementById('fl-tip');return t&&t.style.display!=='none'?t.innerText.replace(/\\n/g,' | '):null})()")
    t1=tip('article:nth-of-type(2) .fl-badge'); check("悬停卡:有「账号状态」栏,写出人话(疑似虚假账号提示)",t1 and "账号状态" in t1 and "疑似虚假账号" in t1,t1)
    t2=tip('article:nth-of-type(3) .fl-badge'); check("受保护账号:悬停卡写「受保护账号」",t2 and "受保护账号" in t2,t2)
    t3=tip('article:nth-of-type(4) .fl-badge'); check("身份认证 + 恶搞号:写「已通过身份认证 · 自 2026-06」和「恶搞账号」",t3 and "身份认证" in t3 and "自 2026-06" in t3 and "恶搞账号" in t3,t3)
    t4=tip('article:nth-of-type(6) .fl-badge'); check("干净的账号:写「没发现风险标记」",t4 and "没发现风险标记" in t4,t4)
    pg.mouse.move(2,2)

    cls=pg.evaluate("[...document.querySelectorAll('article')].map(a=>[a.classList.contains('fl-vip'),a.classList.contains('fl-dimreply')])")
    check("评论区:大 V(5 万粉,关注 100)的回复高亮;主推文本身不高亮;低质量默认不淡化",cls[3]==[True,False] and cls[0]==[False,False] and all(not c[1] for c in cls),cls)
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(600)
    check("弹窗:评论区高亮默认开、淡化默认关",pop.evaluate("(()=>{const q=k=>document.querySelector('input[data-key='+k+']').checked;return q('replyMark')&&!q('replyDim')})()"))
    pop.click('input[data-key=replyDim]'); pop.wait_for_timeout(300); pg.bring_to_front(); pg.wait_for_timeout(1200)
    cls=pg.evaluate("[...document.querySelectorAll('article')].map(a=>a.classList.contains('fl-dimreply'))")
    check("打开淡化:疑似互粉号的回复变淡,大 V 和干净账号不淡",cls[4] is True and cls[3] is False and cls[5] is False,cls)
    pop.bring_to_front(); pop.click('input[data-key=replyMark]'); pop.wait_for_timeout(300); pg.bring_to_front(); pg.wait_for_timeout(1200)
    check("关掉高亮:大 V 回复不再高亮",pg.evaluate("!document.querySelector('article.fl-vip')"))
    pop.bring_to_front(); pop.click('input[data-key=replyMark]'); pop.click('input[data-key=replyDim]'); pop.wait_for_timeout(300)

    pg.bring_to_front(); pg.goto("https://x.com/bigvguy/status/999"); pg.wait_for_timeout(2500)
    cls=pg.evaluate("[...document.querySelectorAll('article')].map(a=>a.classList.contains('fl-vip'))")
    check("长文章页:正文(主帖)不画竖条,下面大 V 的回复照常高亮",cls==[False,False,True],cls)

    check("无页面报错",not errs,errs)
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
