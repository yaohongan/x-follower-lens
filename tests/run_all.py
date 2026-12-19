# -*- coding: utf-8 -*-
"""并行跑全部 e2e 测试(每套用自己的浏览器,互不干扰),最后汇总。
用法:python3 tests/run_all.py            全部
      python3 tests/run_all.py reward core  只跑名字里含这些词的
环境变量:JOBS 并行数(默认 6),CHROMIUM 浏览器路径"""
import os, sys, glob, time, subprocess
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.setdefault("CHROMIUM", "/Users/yaohongan/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
SERIAL = {"e2e_rewardauto"}   # 开后台标签页、固定端口 8443:单独跑
files = sorted(glob.glob(os.path.join(HERE, "e2e_*.py")))
if sys.argv[1:]: files = [f for f in files if any(k in os.path.basename(f) for k in sys.argv[1:])]
def run(f):
    t0 = time.time()
    p = subprocess.run([sys.executable, os.path.join(HERE, "_headless.py"), f], capture_output=True, text=True, timeout=600)
    out = p.stdout + p.stderr
    ok = "ALL PASS" in out
    fails = [l for l in out.splitlines() if l.startswith("FAIL")]
    if not ok and not fails: fails = [out.strip().splitlines()[-1][:200] if out.strip() else f"退出码 {p.returncode}"]
    r = (os.path.basename(f)[:-3], ok, round(time.time() - t0), fails)
    print(("  ✓ " if ok else "  ✗ ") + f"{r[0]} ({r[2]}s)", flush=True)   # 跑完一套就打印,能看到进度
    return r
# 先跑纯函数单元测试(node,几毫秒)
for u in sorted(glob.glob(os.path.join(HERE, "unit_*.js"))):
    if sys.argv[1:] and not any(k in os.path.basename(u) for k in sys.argv[1:]): continue
    r = subprocess.run(["node", u], capture_output=True, text=True)
    print(("  ✓ " if r.returncode == 0 else "  ✗ ") + os.path.basename(u)[:-3] + " (单元测试)", flush=True)
    if r.returncode != 0: print("\n".join(l for l in r.stdout.splitlines() if l.startswith("FAIL")))
T0 = time.time()
par = [f for f in files if os.path.basename(f)[:-3] not in SERIAL]
ser = [f for f in files if os.path.basename(f)[:-3] in SERIAL]
with ThreadPoolExecutor(max_workers=int(os.environ.get("JOBS", "6"))) as ex:
    res = list(ex.map(run, par))
res += [run(f) for f in ser]   # 要开后台标签页、每个只等 30 秒的,和别的测试同时跑会超时:放到最后单独跑
bad = [r for r in res if not r[1]]
for name, ok, sec, fails in sorted(res, key=lambda r: r[1]):
    print(("PASS " if ok else "FAIL ") + f"{name} ({sec}s)" + ("" if ok else "\n   " + "\n   ".join(fails[:4])))
print(f"\n{len(res) - len(bad)}/{len(res)} 套通过,总耗时 {round(time.time() - T0)} 秒")
sys.exit(1 if bad else 0)
