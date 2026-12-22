# -*- coding: utf-8 -*-
"""生成商店截图 3「阅读量补回时间线」:用真扩展在手搭的新版 X 结构上渲染,再嵌进和其它截图同风格的底图里。
运行:python3 store/make_screenshot_views.py   输出 store/screenshot-3.png(1280x800)"""
import json, tempfile, os, time, base64
from playwright.sync_api import sync_playwright
EXT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE=os.environ.get("CHROMIUM","/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
def svg(c1,c2): return "data:image/svg+xml;base64,"+base64.b64encode(f'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/></svg>'.encode()).decode()
def user(h,name,fol,fing): return {"__typename":"User","rest_id":h,"core":{"screen_name":h,"name":name,"created_at_ms":1546300800000},"relationship_counts":{"followers":fol,"following":fing},"relationship_perspectives":{"followed_by":False,"following":False},"tweet_counts":{"tweets":3200},"profile_bio":{"description":"独立开发 出海 AI编程"}}
def tw(i,u,views,likes,mins): return {"__typename":"Tweet","rest_id":str(i),"views":{"count":str(views)},"legacy":{"lang":"zh"},"counts":{"favorite_count":likes,"retweet_count":likes//6,"reply_count":likes//9,"quote_count":0},"details":{"created_at_ms":int((time.time()-mins*60)*1000),"full_text":"x"},"core":{"user_results":{"result":u}}}
U=[("ajie_dev","阿杰写代码",8000,420,"#f59e0b","#6366f1","今天用 Claude Code 把一个老项目重构完了。",180,2400,120000,8),
   ("xiaolin_go","小林出海记",1500,300,"#a855f7","#3b82f6","独立开发第 90 天,MRR 第一次破 1000 美金。",412,5200,98000,35),
   ("design_miao","设计喵",45000,210,"#10b981","#06b6d4","用 Midjourney 做了一组海报,提示词全部公开。",96,830,42000,240)]
data=json.dumps({"data":[tw(i+1,user(h,n,f,g),v,l,m) for i,(h,n,f,g,c1,c2,t,rep,l,v,m) in enumerate(U)]})
def art(i,h,n,c1,c2,t,rep,likes,m):
    ago=f"{m}分钟" if m<60 else f"{m//60}小时"
    return (f'<article role="none" style="padding:12px 16px;border-bottom:1px solid #eff3f4"><div style="display:flex;flex-direction:column"><div style="display:flex;flex-direction:row;height:20px"><div style="display:flex;flex-direction:row;flex:1;position:relative"><div style="display:flex;flex-direction:row;height:40px"><div style="position:relative;width:40px;height:40px"><a href="/{h}" tabindex="-1"><img src="{svg(c1,c2)}#profile_images" width=40 height=40 style="border-radius:50%"></a></div>'
      f'<div style="display:flex;flex-direction:row;margin-left:12px;font-size:15px"><span><a href="/{h}" style="font-weight:700;color:#0f1419;text-decoration:none">{n}</a></span><span style="margin-left:4px"><a href="/{h}" style="color:#536471;text-decoration:none"><span dir="ltr">@{h}</span></a></span></div></div><span style="margin-left:6px;color:#536471;font-size:15px"><a href="/{h}/status/{i}" style="color:#536471;text-decoration:none">· {ago}</a></span></div><div style="width:32px;color:#536471"><button style="border:0;background:none;color:#536471">⋯</button></div></div>'
      f'<div dir="auto" style="margin:4px 0 10px 52px;font-size:15px;color:#0f1419">{t}</div>'
      f'<div role="group" style="display:flex;flex-direction:row;justify-content:space-between;margin-left:52px;width:462px;height:20px;color:#536471;font-size:13px"><div style="width:124px"><button style="border:0;background:none;color:#536471;font-size:13px">💬 {rep}</button></div><div style="width:124px"><button style="border:0;background:none;color:#536471;font-size:13px">🔁 {rep//5}</button></div><div style="width:124px"><button style="border:0;background:none;color:#536471;font-size:13px">♡ {likes}</button></div><div style="width:90px"><button style="border:0;background:none;color:#536471">✦</button><button style="border:0;background:none;color:#536471">🔖</button><button style="border:0;background:none;color:#536471">↗</button></div></div></div></article>')
HTML='<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font-family:-apple-system,system-ui,sans-serif;background:#fff"><nav aria-label="主要"><a aria-label="个人资料" href="/meme"></a></nav><main style="width:600px">'+"".join(art(i+1,h,n,c1,c2,t,rep,l,m) for i,(h,n,f,g,c1,c2,t,rep,l,v,m) in enumerate(U))+'<script>var x=new XMLHttpRequest();x.open("GET","https://api.x.com/graphql/abc/HomeTimeline");x.send()</script></main></body></html>'
SLIDE='''<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;width:1280px;height:800px;background:linear-gradient(135deg,#0f1226 0%,#2b2166 100%);font-family:-apple-system,'PingFang SC',system-ui,sans-serif;position:relative;overflow:hidden;color:#fff">
<div style="position:absolute;left:66px;top:165px;font-size:44px;font-weight:400;letter-spacing:1px">X 不显示的阅读量,补回来了</div>
<ul style="position:absolute;left:66px;top:280px;margin:0;padding:0;list-style:none;font-size:22px;line-height:2.1;color:#dfe2ff">
<li><span style="color:#7c83f5">●</span>&nbsp; 每条推文被看了多少次,直接在时间线上显示</li><li><span style="color:#7c83f5">●</span>&nbsp; 放在操作栏点赞右边,小灰字不碍事</li><li><span style="color:#7c83f5">●</span>&nbsp; 也可以放头部时间旁,或者关掉</li></ul>
<div style="position:absolute;left:66px;bottom:44px;font-size:22px;color:#8a8fb8">粉丝透镜 Follower Lens</div>
<div style="position:absolute;left:660px;top:200px;width:560px;height:373px;border-radius:26px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.45);background:#fff"><img src="data:image/png;base64,@@IMG@@" style="width:560px;display:block"></div></body></html>'''
with sync_playwright() as p:
    ctx=p.chromium.launch_persistent_context(tempfile.mkdtemp(),executable_path=EXE,headless=True,args=[f"--disable-extensions-except={EXT}",f"--load-extension={EXT}"],viewport={"width":600,"height":400},device_scale_factor=2)
    ctx.route("https://api.x.com/graphql/**",lambda r:r.fulfill(status=200,content_type="application/json",headers={"access-control-allow-origin":"https://x.com"},body=data))
    ctx.route("https://x.com/home",lambda r:r.fulfill(status=200,content_type="text/html; charset=utf-8",body=HTML))
    pg=ctx.new_page(); pg.goto("https://x.com/home"); pg.wait_for_timeout(3500)
    png=pg.screenshot(clip={"x":0,"y":0,"width":600,"height":400})
    pg2=ctx.new_page(); pg2.set_viewport_size({"width":1280,"height":800})
    pg2.set_content(SLIDE.replace("@@IMG@@",base64.b64encode(png).decode())); pg2.wait_for_timeout(500)
    out=os.path.join(EXT,"store","screenshot-3.png"); pg2.screenshot(path=out)
    from PIL import Image   # 商店要求恰好 1280x800、无透明层:2 倍渲染后缩回
    Image.open(out).convert("RGB").resize((1280,800),Image.LANCZOS).save(out)
    ctx.close()
print("ok")
