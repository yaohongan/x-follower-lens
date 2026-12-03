# -*- coding: utf-8 -*-
"""用新版无头模式(--headless=new,扩展能正常加载)运行一个测试文件:python3 tests/_headless.py tests/e2e_core.py"""
import sys, runpy
from playwright.sync_api import BrowserType
_o = BrowserType.launch_persistent_context
def patched(self, *a, **k):
    k["headless"] = False
    k["args"] = list(k.get("args") or []) + ["--headless=new"]
    return _o(self, *a, **k)
BrowserType.launch_persistent_context = patched
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
