# 开发与发布

```text
sjtu-timetable-miniapp/
├── .minimax-plugin/plugin.json
├── miniapp/miniapp.json
├── servers.mcp.json
├── skills/curriculum/SKILL.md
├── src/
│   ├── client/timetable/       # 课表页面
│   ├── client/ui/              # 页面实际使用的 Dela 基础组件
│   ├── server/                 # 登录、解析、缓存、HTTP 与 MCP
│   └── shared/                 # 类型、边界校验、节次表
├── scripts/                    # 构建、打包和校验
├── tests/                      # 虚构数据测试
├── packages/sjtu-timetable/    # 已构建的独立安装目录
├── docs/
├── LICENSES/
├── LICENSE
└── NOTICE
```

`miniapp/client` 和 `miniapp/node` 是本机构建输出。Playwright 驱动完整复制到 `miniapp/node/vendor/playwright-core`，不下载浏览器；不要手工编辑它们或成品目录。

`npm run check` 执行类型检查、依赖边界、Oxlint、Oxfmt 和测试。`npm run verify:package` 在独立临时数据目录启动成品，验证页面、MCP、请求来源和资源回收。它不打开登录窗口、不读取校园账号。

本地安装时向 MiniMax 的本地 Agent 提供 `packages/sjtu-timetable` 的绝对路径，让其使用 `miniapp publish`、`inspect`、`open`。随后本人在页面登录。MCP 验证先用空缓存或 `timetable_status`，不要将真实课程用于公开日志。

发布前同步根 package.json、锁文件和插件清单的版本，执行检查、构建、打包、成品验证与官方校验。提交源码和安装目录，等待 GitHub Actions 完成成品一致性检查，然后为同一提交创建版本标签和 Release。

安装 ZIP 从提交中的成品目录生成，保持仓库的 LF 换行：

```sh
git -c core.autocrlf=false archive --format=zip --prefix=sjtu-timetable/ --output=output/sjtu-timetable.zip HEAD:packages/sjtu-timetable
```

Release 同时提供 ZIP 的 SHA-256 与对应源码。GitHub 导入使用 `packages/sjtu-timetable` 的目录链接。

不要提交校园会话、真实课表、浏览器配置、截图和日志。运行数据只写入宿主 `context.dataDir`；开发截图与临时验证文件放在被忽略的 `output/`。
