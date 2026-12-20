# VisionSY Dashboard

VisionSY 的独立管理组件，与 [VisionSY_Daemon](https://github.com/noah-dreamer/VisionSY_Daemon) 配合使用。项目统一维护一套产品，不再区分 Private 与公开版本。Daemon 负责业务账号、媒体与数据库，Dashboard 负责管理交互。

## 直连媒体服务

用管理员浏览器打开面板，填写可访问的完整服务地址（例如 `http://localhost:18080`）和 Daemon 生成的管理密钥。连接名称可选。点「测试连接」只验证产品和 API 版本，点「连接」验证成功后进入工作区。学生、投稿者和管理员的账号、用户组及权限都由 Daemon 管理。

这版参考 [Yacd-meta 的多后端入口](https://github.com/MetaCubeX/Yacd-meta/blob/master/CHANGELOG.md)。可以添加、切换、编辑或删除服务。更改服务地址需要重新输入密钥。请勿将密钥放入网址或截图。

默认连接只放在当前标签页的会话存储，刷新仍可用。勾选记住会将管理密钥明文保存在该浏览器的网站数据中，仅限可信个人设备。断开连接会清除本标签页的会话，已记住的条目需另行忘记。丢失设备时应在 Daemon 撤销关联密钥。

升级前请先确认持有管理密钥。旧面板账号、加密连接与云端同步均已退出产品流程，旧密码不能用于直连。每台设备需要重新添加连接。此版本不会解密或清理旧数据。服务端无需面板账号、Functions 或 KV。

## 从图库找到素材

在「图库管理」输入名称、说明或部分标签，点「素材」进入该图库。也可以从「媒体素材」按图库名称搜索，用方向键和回车选择。关键词、精确标签、类型、素材状态和预览状态可以同时使用。点击标签按完整名称筛选，只移除一个条件可保留其他条件。刷新或使用浏览器前进、后退时，地址中的筛选与页码会恢复。

编辑图片、视频或图库时，可用回车、逗号或分号添加标签，点单个标签旁的删除按钮移除。每项最多 12 个标签，每个最多 80 个字符。图库标签用于查找图库，不会自动加给其中的照片和视频。封面可以从当前图库已有缩略图的可用素材中选择，也可以恢复自动选择。

先升级 Daemon，再升级 Dashboard。新版面板检查管理 API 的 `library_ux_v2` 能力。连接到旧版时，图库和素材页会给出升级提示。服务更新后点「重新检查服务版本」即可，其他管理页面仍可访问。

仅供稿账号可修改素材信息，管理人员可单独变更归档状态。素材可以按手工署名、拍摄日期（如 `2026-10-08`）查找。拍摄日期以手工校正值优先，缺省采用文件拍摄时间。自动图库封面取最近入库的可用照片和视频海报，满四张拼图，数量不足时用最新一张。在「图库管理」点「管理封面」可手选或恢复自动。手选素材不可用时会回退。

## 静态运行与部署

```bash
npm ci
npm run build
HOST=127.0.0.1 PORT=8090 npm start
```

构建检查静态模块，发布目录为 `public`。生产 Pages 项目的 Git 集成跟踪 `main`，验收分支变更并不等同于已发布。无需配置面板服务端凭据。

在 daemon 配置面板的实际来源：

```dotenv
MANAGEMENT_ALLOWED_ORIGINS=https://visionsy-dashboard.pages.dev,http://localhost:8090
```

填写管理员电脑能够访问的 daemon 地址、端口、协议和连接密钥。`127.0.0.1` 指向管理员电脑。
云端面板使用 HTTPS，因此 daemon 也需要 HTTPS；HTTP 局域网 daemon 可继续用本地 HTTP 面板测试。
允许来源需包含协议和非默认端口，不带路径或结尾斜杠。daemon 修改环境后需重新创建容器。
浏览器可能询问访问本地网络的权限。所有用户/图库/素材/任务/邮件/备份操作都由浏览器直接请求 daemon，
管理 API 使用 Bearer 头，不携带媒体站 Cookie。控制台不提供独立密钥管理页。

## 验证

```bash
npm test
PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs node test/direct.browser.mjs
PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs node test/layout.browser.mjs
```

测试使用独立自动化实例。默认读取 `~/docker-compose/visionsy-test/credentials.json` 或 `VISIONSY_LAYOUT_CREDENTIALS` 指定的私有文件。直连需要 `dashboard_url`、`daemon_url`、`api_key`，原生上传还需测试管理员邮箱和密码。写入型套件不得指向手测库或生产库。

- `startup.browser.mjs`、`remember.browser.mjs` 验证静态入口、错误密钥、记住与忘记。后者需要有封面的图库。
- 将 `VISIONSY_QUALITY_GALLERY_ID` 设为独立质检图库编号，执行 `watermark.browser.mjs` 生成四张合成图片，验证角标、预览和下载。接着用 `cover-management.browser.mjs` 选视频海报再恢复自动。图库需含已生成海报的视频。
- 将 `VISIONSY_QUALITY_RESOURCE_ID` 设为上述合成图片的编号，执行 `public-metadata.browser.mjs` 检查两个入口的编辑与检索。`library-position.browser.mjs` 检查列表、第二页和单图库返回位置，需已有两页素材。

- `library-ux.browser.mjs` 生成图片和 1 秒视频，真实上传并保留本次合成图库。将其输出的图库 ID 传给 `VISIONSY_QUALITY_GALLERY_ID` 再运行 `entity-picker.browser.mjs` 和 `dashboard-tags.browser.mjs`，验证选择封面、离线重试、改名、筛选历史，以及一次点击保存并移除标签。
- `upload-select.browser.mjs` 通过可见下拉菜单切换存储源，检查图库范围、键盘和窄屏。每个测试源至少需要一个图库。
- `picker-pagination.browser.mjs` 创建足够的空图库以验证加载下一页，结束后移除本次创建的目录和记录。`page-range.browser.mjs` 验证失效页码和空结果。
- `stale-response.browser.mjs` 延迟真实的用户列表响应，检查切换到图库后编辑内容是否正确。

其他浏览器回归入口

- `mail.browser.mjs`：本地 Mailpit 真实 SMTP、验证码、重发/错误恢复、密码重置；设置 `VISIONSY_PROBE_CONTAINER` 可覆盖专用固定探测服务停启。邮件码和重置链接只在内存中使用。
- `media.browser.mjs`、`native-resource.browser.mjs`：真实上传、预览、原件校验、限额、禁用/组权限恢复和原生素材操作。后者明确指定 `VISIONSY_RAW_FIXTURE` 与 `VISIONSY_RAW_NO_PREVIEW_FIXTURE`，只使用公开样本；实际文件移除/扫描/重新上传均限制在专用夹具目录。
- `storage-outage.browser.mjs`、`smb-recovery.browser.mjs`：可读空底目录、实际本机 CIFS 重挂、任务重试、重建预览/下载。共享必须是专用测试服务，不可指向真实 NAS。重试/忘记任务只选择本轮创建的明确 UUID。
- `persistence.browser.mjs` 检查同一浏览器实际重启 Daemon 后的会话/数据及 worker 重启。
- `recovery.browser.mjs`：显式 `VISIONSY_RECOVERY_DIR`，snapshot/verify；`VISIONSY_RECOVERY_FIXTURES=1` 另覆盖公开 RAW 和合成视频。先按手册准备独立卷及完整备份，不直接对现有服务导入 SQL。

### 校园影像界面回归

准备独立的本机自动化实例及已生成预览的照片。在测试凭据文件中提供原生管理员与面板连接信息，设置 `PLAYWRIGHT_MODULE` 和 `VISIONSY_QUALITY_RESOURCE_ID`（照片编号）。测试命令如下。

```bash
node test/edition.browser.mjs
node test/native-layout.browser.mjs
node test/layout.browser.mjs
```

第一项通过实际登录检查首页检索、键盘聚焦和大图查看，退出大图应恢复焦点且不触发原图下载。手机首页使用独立访客会话。第二项检查登录弹窗与键盘操作。第三项覆盖管理面板的桌面侧栏和手机导航。单独运行图库封面写入回归前，确认选中的是独立质检图库。集中切换多个页面时，缩略图请求可能达到服务端每分钟限额，建议将封面回归与布局巡检错开。

`public/campus.webp` 为配套 Daemon 中已有的校园实景。保留原文件透明度，连接页用 SVG 滤镜呈现。发布静态文件时应包含该图及 `edition.css`。
