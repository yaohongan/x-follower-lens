# 隐私政策 / Privacy Policy

**粉丝透镜 Follower Lens** · 最后更新:2026-12-30

## 中文

**一句话:这个扩展不收集、不上传、不出售你的任何数据。**

### 它会读取什么
扩展只在 `x.com`、`twitter.com` 和 `pro.x.com`(X Pro)运行。它读取的是 **X 网页自己已经收到的数据**(用户名、粉丝数、关注数、注册时间、推文互动数、你与对方的关注关系,以及页面里自带的账号状态标记,如是否受保护、是否认证、X 加的风险提示),用来在页面上显示徽标和悬停卡片。

### 它会保存什么
以下内容保存在你浏览器的本地存储(`chrome.storage.local`)里,不会离开你的设备:
- **你的设置**(各开关、徽标位置等)。
- **见过的账号的公开数字**(v0.38 起):你在 X 上刷到过的账号的用户名、显示名、粉丝数、关注数、注册时间、是否互关和账号状态标记,最多 2000 个,用于刷新页面后仍能显示徽标。只在本地,可在设置面板里点"清除记录"删除。
- **运行状态**:最近一次检查时间、页面上推文条数、是否抓到数据(几个数字,不含任何内容),用于弹窗里的「运行状态」。
- **粉丝数历史记录**:你浏览过的账号的用户名与粉丝数、记录时间,用于显示"近 7 天变化"。最多保存 3000 个账号、每个账号 40 个数据点。你可以随时在扩展的设置面板里点"清除记录"删除,或关闭"本地记录粉丝数变化"。
- **原创奖励进度**:你打开 X 的「原创内容奖励」页时,扩展读取页面上显示的累计曝光数字(一个数),按日期存在本机(最多 120 天),用于在弹窗里画进度。同时在该页和「账号分析」页上,扩展会把与曝光、奖励有关的几条页面响应原样存在本机(最多 10 条,已隐去令牌、Cookie 一类字段),仅用于排查和你手动复制;**不会上传**。可在设置里关闭「记录原创奖励进度」,「清除记录」会清掉原始响应。
- **每日曝光**:你打开「账号分析」页时,扩展读取 X 页面自己收到的每日曝光数据(按日期的整体曝光和蓝 V 曝光),存在本机(最多 120 天),用于弹窗里的每日表。不上传。
- **单价和校准数据(v0.34 起)**:你在设置里填的单价只存在本机。「复制我的校准数据」只是把一段文字(发放日期、金额、那一期蓝 V 曝光、每千次蓝 V 曝光多少美元、粉丝量级,不含账号名)放进你的剪贴板,是否发给开发者由你决定,扩展不会自动发送。
- **收益预估快照(v0.32 起)**:为了在发放后对比「估的 vs 实际」,扩展在本机保存每一期最后一次的预估金额(区间和第几天),最多 8 期。只在本机。
- **奖励发放信息(v0.31 起)**:加入原创内容奖励计划后,你打开(或开启「每天自动更新」时后台代开)奖励页,扩展读取页面上显示的「累计收益发放」金额、付款记录(日期和金额)和「下次发放日期」,存在本机,用于弹窗里的发放周期和提醒。不读取、不保存你的收款账户或支付设置(那是另一个页面,扩展不会打开)。「设置 → 清除记录」不会清掉奖励记录;卸载扩展即全部删除。
- **存放位置(v0.30 起)**:粉丝数历史、回复记录存放在扩展自己的 IndexedDB 数据库里(只有本扩展能读,X 网站读不到),设置和奖励数字仍在扩展的 chrome.storage 里。都只在本机。
- **回复复盘**:你在 X 上发出回复时,扩展从 X 页面自己收到的响应里记下这条回复的编号、回复的是哪条帖子和哪个账号、回复开头 40 个字,以及之后再刷到时它被看了多少次;保留 60 天,只在本机,用于弹窗里的回复复盘。可在「设置 → 清除记录」清掉。
- **弹窗摘要**:为了让弹窗打开得快,扩展另存一个很小的摘要(记录了多少个账号、你自己的粉丝数记录),以及弹窗最近一次的打开耗时,都只存本机。
- **你自己的用户名**:为了在弹窗里显示你的粉丝达标预测,扩展会记下你当前登录的用户名(取自页面左侧「个人资料」链接),只存本机。
- **推文复盘**只用你浏览时已经在页面里的推文数据(浏览量、发布时间、互动数、开头几十个字),**只保存在当前页面的内存里**,关闭或刷新页面就没有了,不写入存储。

### 它不会做什么
- 不向任何服务器发送数据,不含任何统计、广告或跟踪代码。
- 不主动向 X 或其它网站发起数据请求,只读取页面本来就在收发的数据。**唯一的例外**:你点击个人主页上的「生成账号名片」时,会读取该账号的头像图片(来自 X 自己的图片服务器,和页面上显示的是同一张),只用于在你的浏览器里画这张图,不上传任何东西。名片的下载和复制都在本地完成。点帖子下面的相机按钮做**推文截图**时同理:读取这条帖子的头像和配图(同样来自 X 的图片服务器),图片在本地生成,不上传。
- 「每天自动更新」默认开启(可在设置里关闭):扩展会在你每天第一次打开 X 之后,在后台打开「原创内容奖励」页和「账号分析」页(不抢焦点),等 X 页面自己加载完、读到数据后自动关闭,每天最多 4 次。这两个页面和你自己打开的一模一样,请求都是 X 页面自己发的;扩展本身不发请求,也不读取、不使用你的登录凭据。
- 不读取你的密码、私信、Cookie 或登录凭据。
- 不使用远程托管的代码,所有代码都在安装包里。

### 权限说明
- `storage`:保存上述设置和历史记录。
- 在 `x.com` / `twitter.com` 运行的内容脚本:读取页面数据并显示徽标。
- `scripting` 与 x.com / twitter.com / pro.x.com 的主机权限:扩展刷新或更新后,把新版本脚本装进你已经打开的 X 页面,不用手动刷新。只用于这一件事,只装扩展安装包里自带的脚本。
- 后台脚本(service worker):「每天自动更新」开启时,代为打开和关闭上述两个 X 页面。不使用 `tabs` 等额外权限。

### 联系方式
问题或建议请到 GitHub 提 issue:https://github.com/yaohongan/x-follower-lens/issues

---

## English

**In short: this extension does not collect, upload, or sell any of your data.**

**What it reads.** It runs only on `x.com`, `twitter.com` and `pro.x.com` (X Pro). It reads data that the X web page has *already received* (usernames, follower/following counts, account creation date, tweet engagement counts, and your follow relationship with each account) to render badges and hover cards on the page.

**What it stores.** Everything below stays in your browser (`chrome.storage.local` and the extension's own IndexedDB) and never leaves your device: your settings; public numbers of accounts you have seen (up to 2,000, so badges survive a reload); follower-count history (up to 3,000 accounts, 40 points each); your reward progress, daily impressions, payout history and the rate you enter; your reply review (60 days). You can clear the history in the popup; uninstalling removes everything.

**What it does not do.** It sends no data to any server and contains no analytics, ads, or trackers. It reads data the page already receives and makes no data requests of its own, with two exceptions: creating an account card or a tweet screenshot loads that avatar and the tweet's images from X's image server, and the daily auto-update (on by default, can be turned off) opens your X rewards and analytics pages in the background and closes them when read. It does not read passwords, direct messages, cookies, or credentials. It uses no remotely hosted code.

**Permissions.** `storage` (settings and history), `alarms` (the daily auto-update), content scripts on `x.com` / `twitter.com` / `pro.x.com`, and `scripting` plus host access to those same three sites, used only to load the extension's own bundled scripts into already-open X tabs after an install or update.

**Contact.** Open an issue at https://github.com/yaohongan/x-follower-lens/issues
