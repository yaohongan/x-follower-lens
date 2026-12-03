# -*- coding: utf-8 -*-
"""粉丝数历史搬到扩展自己的 IndexedDB(后台脚本管),旧版 chrome.storage 里的自动搬过来;弹窗只要一个小摘要。运行:python3 tests/e2e_histfmt.py"""
import json, tempfile, time, os, hashlib
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM")
ok=True
def check(n,c,e=""):
    global ok; print(("PASS " if c else "FAIL ")+n,e if not c else ""); ok&=bool(c)
def U(h,f): return {"__typename":"User","rest_id":h+"1","core":{"screen_name":h,"name":h,"created_at":"Mon Jan 01 00:00:00 +0000 2016"},"relationship_counts":{"followers":f,"following":100}}
data=json.dumps({"data":[U("alice",1200),U("bobby",3400),U("meuser",2501)]})
PAGE='<!doctype html><html data-fl-test-fast><head><meta charset="utf-8"></head><body><a data-testid="AppTabBar_Profile_Link" href="/meuser">me</a><script>addEventListener("load",function(){var x=new XMLHttpRequest();x.open("GET","/i/api/graphql/a/UserByScreenName");x.send()});</script></body></html>'
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":700,"height":500})
    ctx.route("https://x.com/i/api/**",lambda r:r.fulfill(status=200,content_type="application/json",body=data))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html",body=PAGE))
    eid="".join(chr(ord("a")+int(c,16)) for c in hashlib.sha256(EXT.encode()).hexdigest()[:32])
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(400)
    old=int(time.time()*1000)-3*86400000
    pop.evaluate("(h)=>new Promise(r=>chrome.storage.local.set({fl_hist:h},r))",{"meuser":[[old,2300]],"alice":[[old,1000]]})   # 旧格式
    pg=ctx.new_page(); pg.goto("https://x.com/home"); pg.wait_for_timeout(6000)   # 测试页 2 秒就交一次
    pg.close(); pop.wait_for_timeout(800)   # 关页面时立刻保存
    ask=lambda m: pop.evaluate("(m)=>new Promise(r=>chrome.runtime.sendMessage(m,r))",m)
    legacy=pop.evaluate("new Promise(r=>chrome.storage.local.get(['fl_hist','fl_meta'],o=>r(Object.keys(o))))")
    check("旧版 chrome.storage 里的整份历史已经搬走(不再占着 chrome.storage)",legacy==[],legacy)
    h=ask({"type":"db-hist-get","handles":["meuser","alice","bobby"]}) or {}
    check("历史在扩展自己的 IndexedDB 里:旧的点没丢,新点接在后面(meuser 2 个点,alice 2 个点,bobby 1 个点)",[len(h.get(k,[])) for k in ("meuser","alice","bobby")]==[2,2,1],h)
    s=ask({"type":"db-summary","me":"meuser"}) or {}
    check("给弹窗的小摘要:3 个账号,你自己(@meuser)两次记录 2300 → 2501",s.get("n")==3 and [x[1] for x in s.get("meHist",[])]==[2300,2501],s)
    pop.reload(); pop.wait_for_timeout(600)
    txt=pop.evaluate("document.getElementById('insight').textContent+'|'+document.getElementById('histCount').textContent")
    check("弹窗不读整份历史,也能显示粉丝数和「已记录 3 个账号」",("2,501" in txt) and txt.endswith("|3"),txt[-80:])
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
