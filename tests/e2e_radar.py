# -*- coding: utf-8 -*-
"""回复机会雷达 + 回复复盘。运行:python3 tests/run_all.py radar"""
import json, tempfile, time, os, hashlib
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM")
eid="".join(chr(ord("a")+int(c,16)) for c in hashlib.sha256(EXT.encode()).hexdigest()[:32])
now=time.time()+20; ago=lambda m: time.strftime("%a %b %d %H:%M:%S +0000 %Y", time.gmtime(now-m*60))
ok=True
def check(n,c,e=""):
    global ok; print(("PASS " if c else "FAIL ")+n,e if not c else ""); ok&=bool(c)
def user(h,f,bio=""): return {"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":h,"created_at":"Mon Jan 01 00:00:00 +0000 2016"},"relationship_counts":{"followers":f,"following":100},"profile_bio":{"description":bio}}
def tw(i,u,views,mins,replies=3,reply_to=None):
    lg={"favorite_count":1,"retweet_count":0,"reply_count":replies,"quote_count":0,"created_at":ago(mins),"full_text":"x"}
    if reply_to: lg["in_reply_to_status_id_str"]=reply_to
    return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(views)},"legacy":lg,"core":{"user_results":{"result":u}}}
BIG=user("bigguy",30000,"出海 独立开发 SEO 建站 变现"); AI=user("aiguy",40000,"AI 视频 生成 可灵 sora 剪辑"); SMALL=user("smallguy",800,"出海"); ME=user("meuser",2800,"出海")
T=[tw(101,BIG,600,10),        # 刚发 10 分钟、每分钟 60 次、3 万粉、回复少 → 标
   tw(102,BIG,9000,300),      # 5 小时前 → 太久了,不标
   tw(103,SMALL,600,10),      # 作者才 800 粉 → 不标
   tw(104,BIG,600,10,reply_to="1"),   # 这条本身是回复 → 不标
   tw(105,ME,600,10),         # 我自己的 → 不标
   tw(106,AI,600,10)]         # 方向是 AI 视频(选了「只看出海变现」时不标)
data=json.dumps({"data":T})
def art(i,h): return f'''<article data-testid="tweet" style="position:relative;width:560px;padding:12px;box-sizing:border-box"><div style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;justify-content:space-between;width:100%"><div style="display:flex"><div style="display:flex;flex-direction:column"><div data-testid="User-Name"><div><a role="link" href="/{h}">{h}</a></div><div><a role="link" href="/{h}">@{h}</a><a href="/{h}/status/{i}"><time>2h</time></a></div></div></div></div><div style="display:flex;width:40px"><button>m</button></div></div><div role="group"><div><a href="/{h}/status/{i}/analytics">1</a></div></div></div></article>'''
ARTS="".join(art(t["rest_id"],t["core"]["user_results"]["result"]["core"]["screen_name"]) for t in T)
PAGE='<!doctype html><html data-fl-test-fast><head><meta charset="utf-8"></head><body><a data-testid="AppTabBar_Profile_Link" href="/meuser">me</a><div id=r></div><script>addEventListener("load",function(){document.getElementById("r").innerHTML='+json.dumps(ARTS)+';var x=new XMLHttpRequest();x.open("GET","/i/api/graphql/a/HomeTimeline");x.send()});</script></body></html>'
CREATE=json.dumps({"data":{"create_tweet":{"tweet_results":{"result":{"__typename":"Tweet","rest_id":"900","legacy":{"in_reply_to_status_id_str":"101","in_reply_to_screen_name":"bigguy","full_text":"@bigguy 这个思路我也试过,关键是先找词","created_at":ago(0)}}}}}})
LATER=json.dumps({"data":[tw(900,ME,345,5,reply_to="101")]})
RADAR="(()=>[...document.querySelectorAll('article')].map(a=>{const h=a.querySelector('time').parentElement.getAttribute('href').split('/').pop();const p=a.querySelector('.fl-rd');return [h,a.classList.contains('fl-radar'),p?p.textContent:'',p?p.title:'']}))()"
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":700,"height":900})
    ctx.route("https://x.com/i/api/graphql/a/HomeTimeline**",lambda r:r.fulfill(status=200,content_type="application/json",body=data))
    ctx.route("https://x.com/i/api/graphql/c/CreateTweet**",lambda r:r.fulfill(status=200,content_type="application/json",body=CREATE))
    ctx.route("https://x.com/i/api/graphql/l/TweetDetail**",lambda r:r.fulfill(status=200,content_type="application/json",body=LATER))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html",body=PAGE))
    pg=ctx.new_page(); pg.goto("https://x.com/home"); pg.wait_for_timeout(5000)
    rows={r[0]:r for r in pg.evaluate(RADAR)}
    check("刚发 10 分钟、每分钟 60 次、作者 3 万粉、回复少:左边橙线 + 「🎯 抢回复」",rows["101"][1] and rows["101"][2]=="🎯 抢回复",rows["101"])
    check("鼠标放上去写明理由(发出几分钟、每分钟被看几次、作者几万粉、回复才几条)",all(s in rows["101"][3] for s in ("发出 10 分钟","每分钟被看","作者 3万 粉","回复才 3 条")),rows["101"][3])
    check("5 小时前的、作者 800 粉的、本身是回复的、我自己的:都不标",not any(rows[k][1] or rows[k][2] for k in ("102","103","104","105")),[rows[k][:3] for k in ("102","103","104","105")])
    check("不限方向时,AI 视频方向的大号也标",rows["106"][1],rows["106"][:3])
    # 只看「出海变现」方向
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(500)
    pop.click('input[data-radar-domain="biz"] + span'); pop.wait_for_timeout(400)
    pg.bring_to_front(); pg.wait_for_timeout(1500); pg.evaluate("document.body.append(document.createElement('div'))"); pg.wait_for_timeout(800)
    rows={r[0]:r for r in pg.evaluate(RADAR)}
    check("弹窗里只勾「出海变现」:出海方向的照样标,AI 视频方向的不再标",rows["101"][1] and not rows["106"][1],(rows["101"][:3],rows["106"][:3]))
    # 我回复了 101(被标过 🎯 的帖子)
    pg.evaluate("fetch('/i/api/graphql/c/CreateTweet',{method:'POST'}).then(r=>r.text())"); pg.wait_for_timeout(1500)
    ask=lambda m: pop.evaluate("(m)=>new Promise(r=>chrome.runtime.sendMessage(m,r))",m)
    s=ask({"type":"db-summary","me":"meuser"}) or {}
    rp=(s.get("replies") or [None])[-1]
    check("发出回复:记下回了 @bigguy、那条帖子当时标了 🎯、回复内容开头",rp and rp["parentAuthor"]=="bigguy" and rp["radar"]==1 and rp["parent"]=="101" and "关键是先找词" in rp["text"],rp)
    # 之后又刷到了这条回复:补上被看次数
    pg.evaluate("var x=new XMLHttpRequest();x.open('GET','/i/api/graphql/l/TweetDetail');x.send()"); pg.wait_for_timeout(3500)
    s=ask({"type":"db-summary","me":"meuser"}) or {}
    rp=(s.get("replies") or [None])[-1]
    check("之后又刷到这条回复:补上它被看了 345 次",rp and rp.get("views")==345,rp)
    pop.reload(); pop.wait_for_timeout(700)
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("弹窗「数据」页有回复复盘:近 7 天 1 条、回复 🎯 帖子 1 条、列出 @bigguy 被看 345",("回复复盘" in txt) and ("@bigguy" in txt) and ("345" in txt),txt[-300:])
    pop.click('input[data-key="radar"]'); pop.wait_for_timeout(400)
    pg.bring_to_front(); pg.evaluate("document.body.append(document.createElement('div'))"); pg.wait_for_timeout(1200)
    check("关掉雷达:标记全部去掉",not pg.evaluate("document.querySelectorAll('.fl-rd, article.fl-radar').length"))
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
