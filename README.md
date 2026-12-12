# VisionSY Dashboard

VisionSY 的独立管理组件，与 [VisionSY_Daemon](https://github.com/noah-dreamer/VisionSY_Daemon) 配合使用。项目统一维护一套产品，不再区分 Private 与公开版本。Daemon 负责业务账号、媒体与数据库，Dashboard 负责管理交互。

独立媒体管理界面：[https://visionsy-dashboard.pages.dev](https://visionsy-dashboard.pages.dev)。
Cloudflare Pages 通过 GitHub 集成跟随本仓库 `main` 自动构建和发布。

浏览器直接访问 daemon 的管理 API。Pages Functions 只处理控制台登录和连接配置同步，
不会连接 daemon、转发媒体或下载数据库备份。界面沿用原有布局。

## 从图库找到素材

在「图库管理」输入名称、说明或部分标签，点「素材」进入该图库。也可以从「媒体素材」按图库名称搜索，用方向键和回车选择。关键词、精确标签、类型、素材状态和预览状态可以同时使用。点击标签按完整名称筛选，只移除一个条件可保留其他条件。刷新或使用浏览器前进、后退时，地址中的筛选与页码会恢复。

编辑图片、视频或图库时，可用回车、逗号或分号添加标签，点单个标签旁的删除按钮移除。每项最多 12 个标签，每个最多 80 个字符。图库标签用于查找图库，不会自动加给其中的照片和视频。封面从当前图库已有缩略图的可用素材中选择，支持清除。

先升级 Daemon，再升级 Dashboard。新版面板检查管理 API 的 `library_ux_v2` 能力。连接到旧版时，图库和素材页会给出升级提示。服务更新后点「重新检查服务版本」即可，其他管理页面仍可访问。

## 云端账号与 KV

生产 KV：`VisionSY_Dashboard`，绑定名称 `DASHBOARD_KV`。

KV 保存控制台管理员用户名、登录校验值、加密连接配置、配置版本、短期登录失败计数及退出会话记录。
管理员密码在浏览器经 PBKDF2-SHA256（600,000 次）派生密钥；AES-256-GCM 加密的连接配置才上传 KV。
发送到登录接口的是独立用途的派生校验值，服务端进一步加盐哈希存储。
浏览器解密密钥和 daemon 明文连接密钥均不上传云端，密钥不放入 URL。
Cookie 使用 HttpOnly / Secure / SameSite=Strict，写接口检查来源与 CSRF，密码变化使其他会话失效。

首次访问填写自选管理员用户名、密码及部署时生成的初始化授权码。授权码只用于首次初始化，
服务端仅保存其哈希；公开访客无法直接抢先注册。本站不开放注册第二个管理员。
当前部署的授权码保存在部署工作区被 Git 忽略的 `.local/初始化授权码.txt`，不在 GitHub 和网页中公开。
旧浏览器本地账号不会自动变成云端账号；首次设置云端账号后，需要重新添加 daemon。

此后换设备或清除浏览器数据，可使用同一云端账号登录获取连接配置。
刷新页面后仍需输入密码解密连接。密码丢失无法解密原有连接，重置需由部署管理员执行并重新添加连接。
KV 是最终一致性存储：跨地区修改与会话撤销可能延迟 60 秒以上；配置保存携带版本号，
发现过期版本会要求重新登录，但 KV 不提供原子比较写入。请避免多设备同时修改同一套连接配置。
登录失败计数也是尽力限制；大型公网部署可额外配置 Cloudflare 速率限制。

生产环境需要三个绑定/变量（在 Cloudflare 项目设置中管理，不写进源码）：

- `DASHBOARD_KV`：KV namespace 绑定。
- `DASHBOARD_SESSION_SECRET`：随机会话签名密钥，secret_text。
- `DASHBOARD_SETUP_HASH`：随机初始化授权码的 SHA-256 哈希，secret_text。

Preview 自动部署已关闭；不要将未经审查的预览代码连接生产 KV。

## 本地静态运行

```bash
npm ci
npm run build
npm start
```

默认 `http://localhost:8090`，监听可由 `HOST`、`PORT` 调整。生产推荐直接使用现有 Cloudflare Pages，不再提供 Docker 部署入口。
没有 Pages Functions 的本地静态服务器仍使用原有浏览器本地加密存储，不连接生产 KV。
本地账号和云端账号各自独立。加密依赖随静态文件提供，无第三方 CDN 或遥测。

### 本地持久账号

需要在多台设备使用同一个本地控制台时，可启用磁盘存储，复用 Pages 的账号和加密连接协议：

```bash
HOST=0.0.0.0 PORT=8090 \
DASHBOARD_DATA_DIR=/absolute/private/dashboard-data \
DASHBOARD_LOCAL_HTTP=1 npm start
```

首次启动在数据目录生成 `setup-token.txt`，在页面创建账号时填写该文件中的授权码。
账号及加密连接保存在该目录，换浏览器、清除网站数据或重启服务后，使用原账号登录即可。
账号长期保留；登录会话有效期为 12 小时，刷新页面仍需用密码解锁连接。
原静态模式的浏览器账号与网站数据不会被删除，需将使用的连接添加到新的持久账号。

数据目录必须位于网站和 Git 仓库外，并作为整体备份；不要删除目录后重新初始化。
其中包含会话密钥和加密连接，一次只运行一个使用该目录的服务进程。
`DASHBOARD_LOCAL_HTTP=1` 仅用于可信本地 HTTP 环境，使用独立的本地 Cookie；
未启用时保留 Secure Cookie。此开关不改变 Pages Functions，也不连接生产 KV。
默认不设置 `DASHBOARD_DATA_DIR` 时，仍是原来的纯静态浏览器存储模式。

## 连接 daemon

在 daemon 配置面板的实际来源：

```dotenv
MANAGEMENT_ALLOWED_ORIGINS=https://visionsy-dashboard.pages.dev,http://localhost:8090
```

填写管理员电脑能够访问的 daemon 地址、端口、协议和连接密钥。`127.0.0.1` 指向管理员电脑。
云端面板使用 HTTPS，因此 daemon 也需要 HTTPS；HTTP 局域网 daemon 可继续用本地 HTTP 面板测试。
允许来源需包含协议和非默认端口，不带路径或结尾斜杠。daemon 修改环境后需重新创建容器。
浏览器可能询问访问本地网络的权限。所有用户/图库/素材/任务/邮件/备份操作都由浏览器直接请求 daemon，
管理 API 使用 Bearer 头，不携带媒体站 Cookie。控制台不提供独立密钥管理页。

## Pages 构建设置

| 配置 | 值 |
| --- | --- |
| GitHub 仓库 | `noah-dreamer/VisionSY_Dashboard` |
| Pages 项目 | `visionsy-dashboard` |
| 生产分支 | `main`，开启 Git 推送自动部署 |
| 框架预设 | None |
| 根目录 | 仓库根目录 |
| 构建命令 | `npm run build` |
| 输出目录 | `public` |
| Node 版本 | `22`（`.node-version`） |

Pages 自动按 lockfile 安装依赖并编译 `functions/`；无需启动 server.mjs，也无需 Direct Upload 或 GitHub Actions 部署。
`public/_headers` 设置静态响应头；Functions 自身设置 JSON 安全响应头及 no-store。
`public/_routes.json` 限制 Functions 只处理 `/api/*`；`404.html` 禁止不存在的地址回退到 SPA。
业务页面继续使用 URL hash 路由，无需改写规则。

## 验证

```bash
npm test
PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs node test/direct.browser.mjs
PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs node test/layout.browser.mjs
```

Node 测试覆盖本地加密存储、跨设备云端同步、密码轮换、旧会话失效、过期配置拒绝、来源/认证校验和静态服务器。
浏览器联调默认使用 `~/docker-compose/visionsy-test/credentials.json`，或通过
`VISIONSY_LAYOUT_CREDENTIALS` 指定绝对路径，不输出凭据。云端账号流程不使用该本地测试凭据。

完整的[验收矩阵与证据边界](https://github.com/noah-dreamer/VisionSY_Daemon/blob/readiness/20261207/docs/RELEASE-READINESS.md)和[隔离恢复手册](https://github.com/noah-dreamer/VisionSY_Daemon/blob/readiness/20261207/deploy/RESTORE-REHEARSAL.md)记录实际 SMTP、业务邮箱验证/激活、图片/视频/RAW、权限、SMB、重启及备份恢复。测试收件器成功不代表生产 SMTP 已验收。

图库回归使用独立自动化实例，长期开给用户的手测实例只运行 `local-account.browser.mjs` 一类的只读检查。先准备带有 `acceptance-scan` 的两个测试源、系统 Chrome、Playwright 和 ffmpeg。

- `library-ux.browser.mjs` 生成图片和 1 秒视频，真实上传并保留本次合成图库。将其输出的图库 ID 传给 `VISIONSY_QUALITY_GALLERY_ID` 再运行 `entity-picker.browser.mjs` 和 `dashboard-tags.browser.mjs`，验证选择封面、离线重试、改名、筛选历史，以及一次点击保存并移除标签。
- `upload-select.browser.mjs` 通过可见下拉菜单切换存储源，检查图库范围、键盘和窄屏。每个测试源至少需要一个图库。
- `picker-pagination.browser.mjs` 创建足够的空图库以验证加载下一页，结束后移除本次创建的目录和记录。`page-range.browser.mjs` 验证失效页码和空结果。
- `stale-response.browser.mjs` 延迟真实的用户列表响应，检查切换到图库后编辑内容是否正确。

其他浏览器回归入口

- `mail.browser.mjs`：本地 Mailpit 真实 SMTP、验证码、重发/错误恢复、密码重置；设置 `VISIONSY_PROBE_CONTAINER` 可覆盖专用固定探测服务停启。邮件码和重置链接只在内存中使用。
- `media.browser.mjs`、`native-resource.browser.mjs`：真实上传、预览、原件校验、限额、禁用/组权限恢复和原生素材操作。后者明确指定 `VISIONSY_RAW_FIXTURE` 与 `VISIONSY_RAW_NO_PREVIEW_FIXTURE`，只使用公开样本；实际文件移除/扫描/重新上传均限制在专用夹具目录。
- `storage-outage.browser.mjs`、`smb-recovery.browser.mjs`：可读空底目录、实际本机 CIFS 重挂、任务重试、重建预览/下载。共享必须是专用测试服务，不可指向真实 NAS。重试/忘记任务只选择本轮创建的明确 UUID。
- `vault.browser.mjs`、`persistence.browser.mjs`：本地密码轮换、多标签锁定、同一浏览器实际重启 Daemon 后的会话/数据及 worker 重启。
- `recovery.browser.mjs`：显式 `VISIONSY_RECOVERY_DIR`，snapshot/verify；`VISIONSY_RECOVERY_FIXTURES=1` 另覆盖公开 RAW 和合成视频。先按手册准备独立卷及完整备份，不直接对现有服务导入 SQL。

`pages-runtime.browser.mjs` 与原有内存 KV 测试不同：它运行本机 Pages Functions/workerd 和持久化本地 KV，并实际重启运行时。测试副本只包含公开源码、已构建静态文件和独立临时 `.dev.vars`，不得复制生产绑定。其临时账号 JSON 包含 `dashboard_url`、`username`、`password`、`setup_token`，URL 固定为 `http://localhost:8091`。`.dev.vars` 中设置独立 `DASHBOARD_SESSION_SECRET` 和该临时授权码的 `DASHBOARD_SETUP_HASH`。命令示例：

```bash
VISIONSY_LAYOUT_CREDENTIALS=/absolute/private/restore-18082.credentials.json \
VISIONSY_PAGES_WORKSPACE=/absolute/private/pages-source-copy \
VISIONSY_PAGES_STATE=/absolute/private/local-kv \
VISIONSY_PAGES_CREDENTIALS=/absolute/private/pages-account.json \
WRANGLER_BIN=/absolute/path/to/wrangler/bin/wrangler.js \
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
node test/pages-runtime.browser.mjs
```

该套件只连接本机恢复实例 `127.0.0.1:18082`；其允许来源需含 `http://localhost:8091`。运行时由测试启动/停止，不会部署到 Cloudflare。它验证本地运行时行为，不证明生产 KV 跨地区一致性。Pages 本地开发方式见 [官方说明](https://developers.cloudflare.com/pages/functions/local-development/)。
