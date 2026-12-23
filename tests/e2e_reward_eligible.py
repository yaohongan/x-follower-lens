# -*- coding: utf-8 -*-
"""达到 50 万之后:X 的奖励页改成「让帖子开始为你赚取收益 / 申请加入 / 下一步」,没有累计数。插件要认出「已达标」,不能一直停在旧数还说「约 1 天后达标」。
运行:python3 tests/e2e_reward_eligible.py"""
import json, tempfile, time, os, hashlib
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM")
ok=True
def check(n,c,e=""):
    global ok; print(("PASS " if c else "FAIL ")+n,e if not c else ""); ok&=bool(c)
ELIG='''<!doctype html><html><head><meta charset="utf-8"></head><body><div data-testid="primaryColumn"><h2>原创内容奖励</h2><div><span>让帖子开始为你赚取收益</span></div><div><span>申请加入原创内容奖励计划,开始赚取内容收益。</span></div><button>下一步</button></div></body></html>'''
LOADING='''<!doctype html><html><head><meta charset="utf-8"></head><body><div data-testid="primaryColumn"><div>加载中</div></div></body></html>'''
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":700,"height":700})
    page_body={"b":LOADING}
    ctx.route("https://x.com/i/jf/creators/original_content_rewards**",lambda r:r.fulfill(status=200,content_type="text/html",body=page_body["b"]))
    eid="".join(chr(ord("a")+int(c,16)) for c in hashlib.sha256(EXT.encode()).hexdigest()[:32])
    pop=ctx.new_page(); pop.goto(f"chrome-extension://{eid}/popup.html?all=1"); pop.wait_for_timeout(500)
    old=int(time.time()*1000)-30*3600*1000
    pop.evaluate("(a)=>new Promise(r=>chrome.storage.local.set({fl_reward:a},r))",{"v":494600,"at":old,"target":500000,"days":{}})
    # 1. 页面还在加载(没有数字也没有「申请加入」):什么都不记
    pg=ctx.new_page(); pg.goto("https://x.com/i/jf/creators/original_content_rewards"); pg.wait_for_timeout(4500)
    rec=pop.evaluate("new Promise(r=>chrome.storage.local.get('fl_reward',o=>r(o.fl_reward)))")
    check("页面没渲染完:不误判成已达标",not rec.get("state"),rec)
    # 2. 达标页:记下 eligible
    page_body["b"]=ELIG; pg.reload(); pg.wait_for_timeout(4500)
    rec=pop.evaluate("new Promise(r=>chrome.storage.local.get('fl_reward',o=>r(o.fl_reward)))")
    check("达标页(申请加入 / 下一步):记下状态 eligible,旧累计 494600 保留",rec.get("state")=="eligible" and rec.get("v")==494600,rec)
    pop.reload(); pop.wait_for_timeout(800)
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("弹窗:写「已达标,可以申请了」,按钮「去申请加入」;不再显示进度条和「约 N 天后达标」",("已达标,可以申请了" in txt) and ("去申请加入" in txt) and ("天后" not in txt) and ("还差" not in txt),txt[:400])
    # 3. 已经申请、审核中:X 页面显示「账户审核 / 申请审核中 / 感谢提交」
    page_body["b"]='<!doctype html><html><head><meta charset="utf-8"></head><body><div data-testid="primaryColumn"><h2>账户审核</h2><div><span>申请审核中</span></div><div><span>感谢提交!你很快会收到更新。</span></div><button>完成</button></div></body></html>'
    pg.reload(); pg.wait_for_timeout(4500)
    rec=pop.evaluate("new Promise(r=>chrome.storage.local.get('fl_reward',o=>r(o.fl_reward)))")
    check("申请后(审核中):记下状态 pending",rec.get("state")=="pending",rec)
    pop.reload(); pop.wait_for_timeout(800)
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("弹窗:写「已达标,申请审核中」,按钮「查看 X 审核状态」",("申请审核中" in txt) and ("查看 X 审核状态" in txt),txt[:300])
    # 4. 审核通过:奖励页变成「累计收益发放 / 付款 / 下次发放日期」。弹窗不能再写「申请审核中」
    nxt=time.strftime("%b %d, %Y",time.gmtime(time.time()+6*86400))
    page_body["b"]='<!doctype html><html><head><meta charset="utf-8"></head><body><div data-testid="primaryColumn"><p>原创内容奖励</p><p>收益每两周结算一次。最低发放金额为 $30。收益不累计至下期。</p><p>$0.00</p><p>累计收益发放</p><p>付款</p><p>下次发放日期</p><p>'+nxt+'</p></div></body></html>'
    pg.reload(); pg.wait_for_timeout(4500)
    rec=pop.evaluate("new Promise(r=>chrome.storage.local.get('fl_reward',o=>r(o.fl_reward)))")
    j=rec.get("joined") or {}
    check("审核通过:记下状态 joined、累计发放 $0、下次发放日期",rec.get("state")=="joined" and j.get("total")==0 and j.get("next")==time.strftime("%Y-%m-%d",time.gmtime(time.time()+6*86400)),rec)
    pop.reload(); pop.wait_for_timeout(800)
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("弹窗:写「原创内容奖励已启用」和下次发放日、还有 6 天;不再有「申请审核中」「去申请」",("原创内容奖励已启用" in txt) and ("还有 6 天" in txt) and ("申请审核中" not in txt) and ("去申请" not in txt),txt[:300])
    # 5. 本期收益预估:有每日曝光就出金额(区间 + 把握低),并写明以实际发放为准
    import datetime
    dl={(datetime.datetime.utcnow()-datetime.timedelta(days=k)).strftime("%Y-%m-%d"):{"t":20000,"v":10000} for k in range(1,60)}
    pop.evaluate("(a)=>new Promise(r=>chrome.storage.local.set({fl_daily:a},r))",{"at":int(time.time()*1000),"days":dl})
    pop.reload(); pop.wait_for_timeout(900)
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("弹窗「本期收益预估」:有金额(≈ $)、区间、「把握:低」、要拿到 $30 需要的曝光",all(s in txt for s in ("本期收益预估","≈ $","区间","把握:低","要拿到 $30")),txt[:500])
    check("第一笔发放前:写明没有官方单价、社区说法、旧计划约 1 美分的可能、以实际发放为准",all(s in txt for s in ("没有官方单价","社区的说法","1 美分","实际发放为准")),txt[-400:])
    fc=pop.evaluate("new Promise(r=>chrome.storage.local.get('fl_fc',o=>r(o.fl_fc)))")
    check("预估快照已存(发放之后用来和实际对比)",bool(fc) and all(v.get("mode")=="prior" for v in fc.values()),fc)
    # 弹窗是后台标签页,定时器会被浏览器压到秒级:轮询等结果出现,不死等固定时间。(扩展页面不让用 wait_for_function)
    def wait_text(t):
        for _ in range(80):
            if t in pop.evaluate("document.getElementById('insight').innerText"): return
            pop.wait_for_timeout(100)
    # 6. 自己填单价:填 2 → 按「每千次蓝 V 曝光 $2」估算,写明是你填的
    pop.fill("#rewardRate","2"); wait_text("按你在设置里填的单价")
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("设置里填单价 2:卡片改成按你填的单价估算,把握写「按你填的单价」,有区间",all(s in txt for s in ("按你在设置里填的单价","把握:按你填的单价","区间")),txt[:420])
    pop.fill("#rewardRate",""); wait_text("把握:低")
    txt=pop.evaluate("document.getElementById('insight').innerText.replace(/\\s+/g,' ')")
    check("清空单价:退回默认区间(把握:低)",("把握:低" in txt) and ("每个人的单价不一样" in txt),txt[:300])
    ctx.close()
print("ALL PASS" if ok else "SOME FAIL")

