# -*- coding: utf-8 -*-
"""扩展刷新/更新后,已经打开的 X 页面不用整页刷新:标自己回来,页内跳转和新帖子照样有。
运行:python3 tests/e2e_reload.py"""
exec(open(__file__.replace("e2e_reload","e2e_pot"),encoding="utf-8").read().split("ok=True")[0].replace("os.path.abspath(__file__)","os.path.abspath(%r)" % __file__))
ok=True
def check(n,c,e=""):
    global ok; ok&=bool(c); print(("PASS " if c else "FAIL ")+n,"" if c else e)
Q="""(()=>{const c=s=>document.querySelectorAll(s).length;const f=document.querySelector('.fl-flow');return {tweets:c('main > article'),flow:c('.fl-flow'),pot:c('.fl-pot'),badge:c('.fl-badge'),views:c('.fl-views'),css:f?getComputedStyle(f).whiteSpace:null,foreign:document.documentElement.classList.contains('fl-hide-foreign')}})()"""
NEW="""(()=>{const a=document.querySelector('main > article').cloneNode(true);a.querySelectorAll('.fl-badge,.fl-flow,.fl-pot,.fl-views,.fl-line,.fl-ring,.fl-avx,.fl-ring-badge').forEach(e=>e.remove());document.querySelector('main').prepend(a)})()"""
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":900,"height":900})
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=page(TL)))
    pg=ctx.new_page(); pg.goto("https://x.com/home"); pg.wait_for_timeout(3000)
    before=pg.evaluate(Q); print("刷新扩展前",before)
    check("刷新前每条都有标",before["flow"]==5 and before["pot"]==5,before)
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    mgr=ctx.new_page(); mgr.goto("chrome://extensions"); eid=sw.url.split("/")[2]   # 和扩展页上点「刷新」是同一个操作
    mgr.evaluate("new Promise(r=>chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true},r))")
    mgr.evaluate("id=>chrome.developerPrivate.reload(id,{failQuietly:true})",eid); mgr.close(); pg.bring_to_front()
    pg.wait_for_timeout(5000); after=pg.evaluate(Q); print("刷新扩展后",after)
    check("扩展刷新后,页面没刷新,标自己回来了(含样式)",after==before,(before,after))
    pg.evaluate(NEW); pg.wait_for_timeout(2500); more=pg.evaluate(Q); print("来新帖子后",more)
    check("之后新来的帖子照样有标,且每条只有一份",more["tweets"]==6 and more["flow"]==6 and more["pot"]==6 and more["views"]==6,more)
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")
