# 来源与边界

本项目独立于 Dela 和水源 Mini App，不跨项目导入源码或读取运行数据。复制基线为 Dela `bcaa76dd1976f21567bfe8c644c00172098195f3`，复制日期 2026-12-10。

| 本项目                               | 来源与改编                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| src/client/timetable                 | Dela 的 sjtu/timetable/view，保留周视图、详情、日期选择和布局算法；IPC 换为本地 HTTP，登录进度用服务端状态驱动 |
| src/client/ui                        | Dela 的基础组件、样式与日期工具；部分沿用已在水源 Mini App 中适配的副本                                        |
| src/server/undergraduate.ts          | Dela main/api.ts 中的本科字段、节次和周次解析                                                                  |
| src/server/graduate.ts               | Dela main/graduate.ts 中的研究生字段、连续节次合并与开学日期推算                                               |
| src/server/schedule.ts               | Dela 的课程日期展开，按 Asia/Shanghai 查询                                                                     |
| src/server/mcp.ts、skills/curriculum | Dela curriculum Skill 的查询约定，改用托管 MCP                                                                 |
| src/server/credentials.ts            | 水源 Mini App 的 Windows DPAPI 实现，独立的会话格式与加密标识                                                  |

页面通过 client/api.ts 请求 Node。Node 的 index.ts 处理 HTTP、同步任务和生命周期；campus.ts 管理独立浏览器及固定学校接口；store.ts 保存分学期缓存。MCP 只接收缓存方法，与页面共用数据，不持有登录接口。

共享目录只放普通类型、校验规则和节次表。`npm run boundaries` 自动拒绝 client/server 相互引用、shared 反向依赖、Electron 导入及跨项目引用。

Mini App 没有 Electron BrowserWindow，也不能通过 Node tool API 调用宿主内置浏览器。使用 Playwright 驱动用户本机已安装的 Edge／Chrome，在独立临时浏览器配置中完成登录，不连接用户日常浏览器。课表请求共享该窗口的 Cookie，完成后仅保留课表服务 Cookie，关闭窗口；后续同步不必打开浏览器，失效时由用户重新登录。

为避免 Node 原生数据库的安装与 ABI 依赖，课表改用校验过的 JSON 缓存。保存串行执行，先写临时文件，再替换目标文件；只有完整解析成功且存在有效课程时才更新学期。解析失败或磁盘写入失败均保留旧缓存。

更新 Dela 时人工比较后复制，并记录新的基线。更新 MiniMax 时核对官方清单与生命周期；更新 Playwright 时核对已安装 Edge／Chrome 的兼容性。运行时不依赖这两个参考仓库。
