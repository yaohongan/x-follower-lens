// 大数据仓库:粉丝/关注库、粉丝数历史、回复记录放在扩展自己的 IndexedDB 里(只在后台脚本里打开)。
// 为什么不用 chrome.storage:它是给设置这类小数据设计的,每次读写都整份转换,写一次还会广播给所有 x.com 标签页;
// 几 MB 的库放在里面,页面和弹窗都会被拖慢。IndexedDB 能按条读写,只动需要的那一小块。
// 为什么只在后台脚本里打开:内容脚本里的 IndexedDB 属于 x.com 网站自己,X 的页面也能读到;扩展自己的库只有扩展能读。
(function (root) {
  const DB_NAME = "follower-lens", DB_VER = 1;
  const HIST_MIN_GAP = 6 * 3600e3, HIST_MAX_POINTS = 24, HIST_MAX_USERS = 3000;
  const LIST_MAX_OWNERS = 8, REPLY_KEEP_MS = 60 * 86400e3;
  const P = root.FollowerLensParse;
  let dbP = null;

  function db() {
    if (!dbP) dbP = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("hist")) d.createObjectStore("hist").createIndex("t", "t");      // handle → { s: 紧凑串, t: 最后一次记录时间 }
        if (!d.objectStoreNames.contains("fans")) d.createObjectStore("fans");                          // owner → { ts, full, vfull, rows }
        if (!d.objectStoreNames.contains("follows")) d.createObjectStore("follows");                    // owner → { ts, rows }
        if (!d.objectStoreNames.contains("replies")) d.createObjectStore("replies", { keyPath: "id" }).createIndex("at", "at");   // 你发出的回复
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbP = null; rej(r.error); };
    });
    return dbP;
  }
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  // ---- 从旧版 chrome.storage 搬过来(只搬一次;测试或旧版本又写进去的也会被搬走)----
  const LEGACY = ["fl_hist", "fl_fans", "fl_follows", "fl_meta"];
  let migP = null;
  function migrate() {
    if (migP) return migP;
    migP = new Promise((res) => chrome.storage.local.getBytesInUse(LEGACY, (n) => res(n || 0))).then((n) => {
      if (!n) return;
      return new Promise((res) => chrome.storage.local.get(LEGACY, res)).then(async (o) => {
        const d = await db();
        const t = d.transaction(["hist", "fans", "follows"], "readwrite");
        const h = o.fl_hist || {};
        for (const k in h) {
          const arr = P.decHist(h[k]);
          if (arr.length) t.objectStore("hist").put({ s: P.encHist(arr), t: arr[arr.length - 1][0] }, k);
        }
        for (const [key, store] of [["fl_fans", "fans"], ["fl_follows", "follows"]]) {
          const v = o[key] || {};
          for (const owner in v) t.objectStore(store).put(v[owner], owner);
        }
        await done(t);
        await new Promise((res) => chrome.storage.local.remove(LEGACY, res));
      });
    }).catch(() => {}).finally(() => { migP = null; });
    return migP;
  }

  // ---- 粉丝数历史 ----
  async function histAppend(points) {        // points: [[handle, ts, followers], ...]
    const d = await db();
    const t = d.transaction("hist", "readwrite"), s = t.objectStore("hist");
    for (const [h, ts, f] of points) {
      const g = s.get(h);
      g.onsuccess = () => {
        const arr = g.result ? P.decHist(g.result.s) : [];
        const last = arr[arr.length - 1];
        if (last && ts - last[0] < HIST_MIN_GAP) return;
        arr.push([ts, f]);
        while (arr.length > HIST_MAX_POINTS) arr.shift();
        s.put({ s: P.encHist(arr), t: ts }, h);
      };
    }
    await done(t);
    const n = await req(d.transaction("hist").objectStore("hist").count());
    if (n > HIST_MAX_USERS) {                // 超过上限:删掉最久没见过的账号
      const t2 = d.transaction("hist", "readwrite");
      let left = n - HIST_MAX_USERS;
      t2.objectStore("hist").index("t").openCursor().onsuccess = (e) => { const c = e.target.result; if (c && left-- > 0) { c.delete(); c.continue(); } };
      await done(t2);
    }
  }
  async function histGet(handles) {
    const d = await db(), s = d.transaction("hist").objectStore("hist"), out = {};
    await Promise.all(handles.map((h) => req(s.get(h)).then((v) => { if (v) out[h] = P.decHist(v.s); })));
    return out;
  }
  async function histCount() { const d = await db(); return req(d.transaction("hist").objectStore("hist").count()); }

  // ---- 粉丝/关注库:每个账号一条 ----
  async function listsGet(owner) {           // 给了 owner 就只取这一个账号那一条(页面只需要这一条);不给就全取
    const d = await db(), out = { fans: {}, follows: {} };
    for (const store of ["fans", "follows"]) {
      const s = d.transaction(store).objectStore(store);
      if (owner) { const v = await req(s.get(owner)); if (v) out[store][owner] = v; continue; }
      const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
      keys.forEach((k, i) => { out[store][k] = vals[i]; });
    }
    return out;
  }
  async function listPut(store, owner, value) {
    const d = await db();
    const t = d.transaction(store, "readwrite"), s = t.objectStore(store);
    s.put(value, owner);
    await done(t);
    const s2 = d.transaction(store).objectStore(store);
    const [keys, vals] = await Promise.all([req(s2.getAllKeys()), req(s2.getAll())]);
    if (keys.length > LIST_MAX_OWNERS) {      // 只留最近的几个账号
      const order = keys.map((k, i) => [k, (vals[i] && vals[i].ts) || 0]).sort((a, b) => b[1] - a[1]);
      const t3 = d.transaction(store, "readwrite");
      order.slice(LIST_MAX_OWNERS).forEach(([k]) => t3.objectStore(store).delete(k));
      await done(t3);
    }
  }
  async function listDel(store, owner) { const d = await db(); const t = d.transaction(store, "readwrite"); t.objectStore(store).delete(owner); await done(t); }

  // ---- 回复记录 ----
  async function replyPut(rec) { const d = await db(); const t = d.transaction("replies", "readwrite"); t.objectStore("replies").put(rec); await done(t); }
  async function replyViews(list) {           // [{ id, views }]
    const d = await db(); const t = d.transaction("replies", "readwrite"), s = t.objectStore("replies");
    for (const { id, views } of list) { const g = s.get(id); g.onsuccess = () => { if (g.result && views > (g.result.views || 0)) { g.result.views = views; g.result.viewsAt = Date.now(); s.put(g.result); } }; }
    await done(t);
  }
  async function repliesSince(ms) {
    const d = await db();
    const all = await req(d.transaction("replies").objectStore("replies").index("at").getAll(IDBKeyRange.lowerBound(ms)));
    return all;
  }
  async function replyIds() {
    const d = await db();
    return req(d.transaction("replies").objectStore("replies").index("at").getAllKeys(IDBKeyRange.lowerBound(Date.now() - 14 * 86400e3)));
  }
  async function repliesPrune() {
    const d = await db(); const t = d.transaction("replies", "readwrite");
    t.objectStore("replies").index("at").openCursor(IDBKeyRange.upperBound(Date.now() - REPLY_KEEP_MS)).onsuccess = (e) => { const c = e.target.result; if (c) { c.delete(); c.continue(); } };
    await done(t);
  }

  async function clearAll() {
    const d = await db(); const t = d.transaction(["hist", "fans", "follows", "replies"], "readwrite");
    for (const s of ["hist", "fans", "follows", "replies"]) t.objectStore(s).clear();
    await done(t);
  }

  // ---- 消息入口:内容脚本和弹窗都通过这里读写 ----
  async function handle(m) {
    await migrate();
    switch (m.type) {
      case "db-lists": return listsGet(m.owner);
      case "db-list-put": await listPut(m.store, m.owner, m.value); return true;
      case "db-list-del": await listDel(m.store, m.owner); return true;
      case "db-hist-append": if (Array.isArray(m.points) && m.points.length) await histAppend(m.points); return true;
      case "db-hist-get": return histGet(m.handles || []);
      case "db-summary": {                        // 弹窗用:记了多少个账号、你自己那一条、最近的回复
        const n = await histCount();
        const me = m.me ? (await histGet([m.me.toLowerCase()]))[m.me.toLowerCase()] || [] : [];
        const replies = await repliesSince(Date.now() - 14 * 86400e3);
        return { n, meHist: me, replies };
      }
      case "db-reply-put": await replyPut(m.rec); repliesPrune().catch(() => {}); return true;
      case "db-reply-views": await replyViews(m.list || []); return true;
      case "db-reply-ids": return replyIds();
      case "db-clear": await clearAll(); return true;
    }
    return null;
  }
  root.FollowerLensStore = { handle, migrate, db };
})(self);
