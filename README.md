# 交大课表 for MiniMax Code

在 MiniMax Code 中查看上海交通大学本科生、研究生课表，并让 Agent 查询已同步的课程。页面、解析和日期查询逻辑复制、改编自 [Dela](https://github.com/Chang-Yo/Dela)，独立安装和运行。

这是社区项目，与上海交通大学、MiniMax 官方无隶属关系。版本 **0.1.0**，采用 **GPL-3.0-only**。

## 安装

需要 MiniMax Code 桌面版 **3.1.20 或更新版本**、本地会话，以及本机已安装的 **Microsoft Edge 或 Google Chrome**。登录需要可访问学校教学信息网的网络和本人 jAccount。安装包不包含浏览器，不会自动安装浏览器。

在 MiniMax Code 插件页的「创建 → 轻应用 / Mini App → 从 Git 仓库导入」中粘贴：

```text
https://github.com/Dela-Agent-Project/sjtu-timetable-miniapp/tree/main/packages/sjtu-timetable
```

安装包已包含页面、Node 服务和浏览器驱动，无需运行 npm install。也可以从 [Releases](https://github.com/Dela-Agent-Project/sjtu-timetable-miniapp/releases) 下载 ZIP，解压后将完整的 `sjtu-timetable` 目录放入 MiniMax 的 `<dataDir>/plugins/`，保留 `.minimax-plugin` 隐藏目录后重启客户端。默认 `<dataDir>` 为用户主目录下的 `.minimax`。

## 登录与同步

1. 打开「交大课表」，选择学期，点击「登录并同步」。
2. 应用会打开独立的 Edge／Chrome 窗口。在学校官网自行完成 jAccount 登录和验证。
3. 登录成功后自动读取课表；本科课表为空时，继续读取研究生平台。完成后登录窗口自动关闭。
4. 如果学校未提供开学日期，在页面设置开学第一天，核对第 1 教学周。

不要把密码、验证码或 Cookie 发进聊天。应用不读取日常浏览器配置，也不读取 Dela 的登录数据。后续点刷新可复用课表服务会话；过期时会提示重新登录。同步失败、返回空课表或中途取消时保留原有课程。

## 功能

- 沿用 Dela 的周课表、窄屏课程列表、课程详情、课程配色和当前时间线。
- 学期与教学周切换、回到本周、设置开学日期。
- 本科／研究生课程解析、单双周、连续节次合并、重叠课程分列。
- 按学期保存本机缓存，离线查看上次同步结果。课表是只读的，不执行选课、退课或其他学校写操作。
- 同包 MCP 与 curriculum Skill：在本地会话中 `@` 选择「交大课表」，询问“我明天有什么课”。无需另配端口或密钥。

MCP 的 `timetable_status` 查看缓存状态；`query_schedule` 按上海时区查询日期范围，返回课程、教室、同步时间和完整性提示。缺少缓存或开学日期时，不能把查询结果解释为“当天没课”。工具只读取缓存，登录和同步由用户在页面发起。

个人日程、作业、考试、临时调课不包含在这份课表中，以学校通知为准。默认学期沿用 Dela 的月份规则，必要时自行切换。

## Data & access

- jAccount 密码与验证码只在学校登录页输入。应用只保存 `i.sjtu.edu.cn`、`yjs.sjtu.edu.cn` 的课表服务 Cookie，不保存 jAccount 单点登录 Cookie 或网站本地存储。
- Windows 下，会话经过 DPAPI 加密后写入宿主 `context.dataDir/session.dpapi`，绑定当前 Windows 用户；其他系统只在本次运行内保留会话。
- 课程、教师、教室、学期和同步时间保存在同一应用数据目录的 `timetable.json`。这是本机明文缓存，备份和分享时应按个人信息处理。
- 课表服务会话代表账号访问权限；安装前应确认信任此应用。会话只用于固定的两个学校域名，不接受任意目标地址，数据接口拒绝跟随重定向。
- MCP 返回的课程信息会进入当前模型对话。它不返回 Cookie，不开放登录、同步、文件读写或学校写操作。
- 应用未申请主动运行 Agent、读取聊天或调用其他插件工具的权限。学校服务故障时保留缓存，不用空响应覆盖已有课表。

## 开发

使用 Node.js 24（具体版本见 `.node-version`）。

```sh
npm ci
npm run format
npm run check
npm run build
npm run package
npm run verify:package
```

源码在 `src/`，可直接导入的成品在 `packages/sjtu-timetable/`。两者随同一提交发布，GitHub Actions 会重新构建并核对成品。使用 React、Vite、TanStack Query、TypeScript、Oxlint 和 Oxfmt。

文件边界、登录方案与发布步骤见 [开发说明](docs/development.md)。来源和改编范围见 [架构说明](docs/architecture.md)。

## Tested environment

最低要求 MiniMax Code 3.1.20。自动检查使用虚构课表和独立临时数据目录，不读取本机校园账号。覆盖本科／研究生字段解析、周次、上海时区查询、缓存保存、MCP 和成品入口。Windows 下已由账号本人完成 jAccount 登录，并确认真实本科课表信息正确；研究生账号和 macOS 尚未实机验证。

Windows 本机已验证 MiniMax 安装、启动与页面打开；Chrome 页面检查覆盖 1200 px 周视图、600 px 课程列表、明暗主题、重叠课程和课程详情。

构建保留主脚本超过 500 kB 的提示。官方包校验会对 Playwright 通用代码中的 stdout 和其他服务器实现给出静态提示；本应用使用浏览器管道连接和 API 请求，不使用其 CLI、追踪查看器或浏览器服务器模式。Mini App 入口只监听宿主提供的 node:http 地址。

## 许可证

本项目采用 [GPL-3.0-only](LICENSE)。每个 Release 标签和 Source code 下载提供对应源码、锁文件和构建脚本。Dela 作者信息、beautiful-ui 的 MIT 许可和依赖许可证均保留，见 [NOTICE](NOTICE)、[LICENSES](LICENSES) 和安装包中的 `THIRD_PARTY_NOTICES.txt`。

官方文档核对日期：2026-12-10。

- [Mini App 包结构](https://agent.minimaxi.com/docs/miniapp/authors/package)
- [Node 运行时](https://agent.minimaxi.com/docs/miniapp/authors/node-runtime)
- [Node 工具接口的范围](https://agent.minimaxi.com/docs/miniapp/reference/node-api#tool)
- [托管 MCP 与 Skill](https://agent.minimaxi.com/docs/miniapp/authors/agent)
- [Playwright 使用 Edge／Chrome](https://playwright.dev/docs/browsers#google-chrome--microsoft-edge)
