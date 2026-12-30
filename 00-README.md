# Planna 普拉清单：全套产品与研发实施文档

> 产品名称：Planna；中文名：普拉清单（商标/域名仍需核验）  
> 基线版本：v0.1 / 2026-11-03  
> 定位：面向中国大陆个人用户的现代化、轻量级、AI 原生、个人优先的智能任务与时间管理 App；隐私可控，多端离线优先。  
> **技术决策已锁定：后端 C# / ASP.NET Core（.NET 10.0）；简单 CRUD 使用 EF Core，复杂查询使用 Dapper，分别实现数据访问；桌面 Tauri 2（前端 Vue 3 + TypeScript）；Android Kotlin + Jetpack Compose；iOS Swift + SwiftUI。移动端不使用 Flutter、React Native 或 Tauri Mobile。**
>
> 桌面 Vue 界面按 `docs/12-DESKTOP-TAURI.md` 与 ADR-022 移除后重建：Raycast 风格（轻量、快捷、精致），组件和图标只在使用处按需引入。Rust commands、SQLite 与同步不随界面丢弃。

## 01. 如何使用本套文档

这些文档是**可供 AI 编码助手逐步实施的详细设计基线**，而不是已经开发完成的软件。先阅读产品目标和架构决策，再沿“功能切片”实施。未明确的产品选择均写成“建议/待验证”，不应自动当成真实用户数据或已获得许可。

| 顺序 | 文件 | 内容与使用场景 |
|---|---|---|
| 1 | `docs/01-PRD.md` | 定位、目标用户、完整产品需求、范围与非目标 |
| 2 | `docs/02-FUNCTIONAL-SPECS.md` | 详细业务规则、边界、验收标准 |
| 3 | `docs/03-UX-FLOWS.md` | 信息架构、页面清单、交互和状态设计 |
| 4 | `docs/04-ARCHITECTURE.md` | .NET 服务端、Tauri、双原生移动端总体架构 |
| 5 | `docs/05-DATA-DOMAIN.md` | 领域模型、表、字段、状态机与约束 |
| 6 | `docs/06-API-CONTRACT.md` | HTTP API、请求/响应、鉴权与错误规范 |
| 7 | `docs/07-OFFLINE-SYNC.md` | 离线优先、多端同步、冲突和幂等 |
| 8 | `docs/08-AI-CAPABILITIES.md` | AI 业务能力、用户确认、授权、记忆与体验 |
| 9 | `docs/09-AI-ORCHESTRATION.md` | 模型网关、Agent 工具、排程、评测和成本 |
| 10 | `docs/10-RECURRENCE-NOTIFICATION.md` | 重复规则、时区、提醒调度和通知可靠性 |
| 11 | `docs/11-DOTNET-BACKEND.md` | 后端工程结构、分层、依赖和并发实践 |
| 12 | `docs/12-DESKTOP-TAURI.md` | Tauri 2 Windows/macOS/Linux 客户端 |
| 13 | `docs/13-ANDROID.md` | Kotlin + Compose 原生 Android |
| 14 | `docs/14-IOS.md` | Swift + SwiftUI 原生 iOS |
| 15 | `docs/15-SECURITY-PRIVACY.md` | 权限、加密、个人信息和 AI 数据边界 |
| 16 | `docs/16-QUALITY-TESTING.md` | 自动化测试、质量门禁、测试矩阵 |
| 17 | `docs/17-DEVOPS.md` | 部署、CI/CD、备份、监控、恢复 |
| 18 | `docs/18-AI-CODING-GUIDE.md` | 让 Codex/Cursor/其他 AI 编码工具逐步实施 |
| 19 | `docs/19-ROADMAP-BACKLOG.md` | 版本、史诗、任务拆解、依赖和交付顺序 |
| 20 | `docs/20-BUSINESS-METRICS.md` | 会员、成本、指标及可行性验证 |
| 21 | `docs/21-ADR.md` | 已选方案、原因、备选、未来复审条件 |
| 22 | `docs/22-DESIGN-SYSTEM.md` | 设计 Token、组件标准和无障碍 |
| 23 | `docs/23-LEGAL-RISKS.md` | 中国大陆上线、资质、隐私与风险检查 |
| 24 | `docs/24-USER-STORIES.md` | 关键用户故事及 Given/When/Then 验收 |
| 25 | `docs/25-OPERATING-RUNBOOK.md` | 生产故障、提醒漏发、同步冲突应急预案 |
| 26 | `docs/26-LOCAL-SETUP.md` | 本地环境安装、平台工具链与首次启动 |
| 27 | `docs/27-TRACEABILITY.md` | 需求、API、数据、测试追踪矩阵 |
| 28 | `docs/28-SPEC-01.md` | V1.0 任务拆解、导出、账号删除与 AI 整份确认契约 |
| 29 | `docs/29-DATA-01.md` | EF Core 迁移起点、隔离库验证与当前限制 |
| 30 | `docs/30-TASK-01.md` | 创建任务 API、owner/幂等写入与 PostgreSQL 集成验证 |
| 31 | `docs/31-AUTH-01.md` | 邮箱验证码登录、设备会话与刷新令牌轮换 |
| 32 | `docs/32-AUTH-02.md` | 登录邮件加密 outbox、独立 Worker 与重试边界 |
| 33 | `docs/33-AUTH-03.md` | 认证队列告警信号与历史清理边界 |
| 34 | `docs/34-AUTH-04.md` | 登录验证码申请的 IP/设备限流与代理边界 |
| 35 | `docs/35-AUTH-05.md` | 验证码校验失败的跨邮箱 IP/设备限流 |
| 36 | `docs/36-AUTH-06.md` | 设备会话列表、版本化撤销与当前设备退出 |
| 37 | `docs/37-TASK-READ-01.md` | 任务分页读取 API、owner 过滤与游标分页 |
| 38 | `docs/38-TASK-UPDATE-01.md` | 任务详情读取、版本化更新与软删 |
| 39 | `docs/39-TASK-COMPLETE-01.md` | 任务完成与撤销完成 API、状态机与受信时间修正 |
| 40 | `docs/40-TASK-LIST-01.md` | 清单 CRUD、owner 权限、软删与 inbox 保护 |
| 41 | `docs/41-TAG-01A.md` | 标签 CRUD、名称唯一与软删 |
| 42 | `docs/42-TAG-01B.md` | 任务标签关联替换与按标签过滤 |
| 43 | `docs/43-STEP-01.md` | 任务步骤 CRUD、排序与软删 |
| 44 | `docs/44-SYNC-PULL-01.md` | 增量同步拉取、revision 游标与 410 到期 |
| 45 | `docs/45-SYNC-PUSH-01.md` | 批量 mutation 推送、幂等与冲突结果 |
| 46 | `docs/46-SYNC-BOOTSTRAP-01.md` | 一致快照引导、快照游标与增量衔接 |
| 47 | `docs/47-TIME-01A.md` | 循环规则 CRUD、occurrence 窗口与 DST 策略 |
| 48 | `docs/48-TIME-01B.md` | 按 occurrence 完成循环任务、受信时间与幂等 |
| 49 | `docs/49-TIME-01C.md` | after_completion 规则与下一次 occurrence 生成 |
| 50 | `docs/50-AI-01.md` | AI Provider 抽象与规则化自然语言解析 |
| 51 | `docs/51-AI-02.md` | 任务拆解草案、编辑重校验与确认应用 |
| 52 | `docs/52-AI-03-04.md` | 计划预览、冲突检测与整份确认应用 |
| 53 | `docs/53-PRIV-EXPORT-01.md` | 云端数据导出、快照与 24 小时下载 |
| 54 | `docs/54-TIME-01D.md` | occurrence 撤销完成、版本与同步记录 |
| 55 | `docs/55-PRIV-STEPUP-01.md` | 敏感操作邮件复核、短期确认 token |
| 56 | `docs/56-PRIV-DELETE-01.md` | 账号删除请求、会话撤销与离线设备 |
| 57 | `docs/57-AI-CONSENT-01.md` | AI 数据授权存储与 scope 校验 |
| 58 | `docs/58-PRIV-CLEANUP-01.md` | 账号删除后的保留期清理作业 |
| 59 | `docs/59-SEC-01A.md` | 服务端安全基线：安全头、异常兜底、请求上限、AI 限流 |
| 60 | `docs/60-DESK-01A.md` | 桌面离线核心：SQLite 本地事实源与原子 outbox |
| 61 | `docs/61-DESK-01B.md` | 桌面 Web UI、桥接层与前端单测 |
| 62 | `docs/62-DESK-01C.md` | Tauri 2 外壳、CSP/能力配置与 Rust 命令层 |
| 63 | `docs/63-DESK-01D.md` | 离线同步引擎（core）与桌面 HTTP 传输命令 |
| 64 | `docs/64-DESK-01E.md` | 同步重试/游标恢复与桌面登录/token 存储 |
| 65 | `docs/65-DESK-01F.md` | 桌面登录 UI、会话生命周期与手动同步 |
| 66 | `docs/66-DESK-01G.md` | 后台同步调度与服务端登出撤销 |
| 67 | `docs/67-DESK-01H.md` | 网络恢复同步、release 构建与桌面发布清单 |
| 68 | `docs/68-HAB-01A.md` | 习惯 CRUD：schedule 校验、版控与幂等 |
| 69 | `docs/69-HAB-01B.md` | 打卡日志：同日唯一、补签与窗口查询 |
| 70 | `docs/70-HAB-01C.md` | 连续天数规则与 streak 查询 |
| 71 | `docs/71-HAB-01D.md` | 云端导出 v2：习惯与打卡日志 |
| 72 | `docs/72-HAB-01E.md` | 习惯与打卡日志的同步 push |
| 73 | `docs/73-HAB-01F.md` | 桌面本地习惯/日志存储与 outbox |
| 74 | `docs/74-HAB-01G.md` | Tauri 习惯命令与 Vue 打卡面板 |
| 75 | `docs/75-HAB-01H.md` | 习惯暂停的同步与本地更新 |
| 76 | `docs/76-HAB-01I.md` | 暂停开关与连续天数 UI |
| 77 | `docs/77-HAB-01J.md` | 习惯本地提醒与通知适配 |
| 78 | `docs/78-HAB-01K.md` | 习惯编辑、冲突可见性与免打扰 |
| 79 | `docs/79-HAB-01L.md` | 同步冲突的列表与放弃处置 |
| 80 | `docs/80-HAB-01M.md` | weekly 日程编辑与 server-wins 冲突收敛 |
| 81 | `docs/81-HAB-01N.md` | 冲突三态处置与冲突台账 |
| 82 | `docs/82-HAB-01O.md` | 跨时区打卡/提醒与台账清理 |
| 83 | `docs/83-HAB-01P.md` | 冲突台账导出与通知验证边界 |
| 84 | `docs/84-FOCUS-01.md` | 专注会话服务端 API |
| 85 | `docs/85-FOCUS-02.md` | 桌面专注计时与恢复 |
| 86 | `docs/86-FOCUS-03.md` | 任务关联、完成时长修正与漂移提示 |
| 87 | `docs/87-FOCUS-04.md` | 专注统计聚合 API |
| 88 | `docs/88-GOAL-01.md` | 目标与里程碑服务端 API |
| 89 | `docs/89-TIME-01E.md` | 任务/occurrence 提醒调度 API |
| 90 | `docs/90-GOAL-02.md` | 目标/里程碑桌面 UI |
| 91 | `docs/91-FOCUS-05.md` | 专注统计 UI 与完成休息提示 |
| 92 | `docs/92-NOTE-01.md` | 轻笔记服务端 API |
| 93 | `docs/93-SEC-01.md` | 首发安全与隐私内部评审 |
| 94 | `docs/94-NOTE-02.md` | 账号导出 v3 纳入笔记 |
| 95 | `docs/95-REL-01.md` | 发布门禁与运维就绪包 |
| 96 | `docs/96-NOTE-03.md` | 桌面笔记 UI |
| 97 | `docs/97-FOCUS-06.md` | 休息倒计时与结束通知 |
| 98 | `docs/98-TIME-01F.md` | 单次 occurrence 编辑（跳过/改期） |
| 99 | `docs/99-FOCUS-07.md` | 任务专注入口、休息配置与统计切换 |
| 100 | `docs/100-UX-02.md` | 功能入口可见性（卡片级） |
| 101 | `docs/101-NOTE-04a.md` | 笔记关联任务 UI |
| 102 | `docs/102-FOCUS-08.md` | 任务详情专注历史与统计柱状图 |
| 103 | `docs/103-FOCUS-09a.md` | 按任务的专注历史 |
| 104 | `docs/104-NOTE-04b-1.md` | 笔记标题编辑 |
| 105 | `docs/105-GOAL-03a.md` | AI 目标拆解预览 API |
| 106 | `docs/106-GOAL-03b.md` | 桌面 AI 目标拆解与逐条添加 |
| 107 | `docs/107-GOAL-03c.md` | 目标编辑与里程碑删除 |
| 108 | `docs/108-GOAL-03d.md` | 里程碑排序 |
| 109 | `docs/109-FOCUS-09b-a.md` | 专注历史游标分页 API |
| 110 | `docs/110-FOCUS-09b-b.md` | 桌面专注历史分页消费 |
| 111 | `docs/111-FOCUS-09b-c.md` | 专注统计报表复制（CSV） |
| 112 | `docs/112-GOAL-03e.md` | AI 建议去重与目标归档过滤 |
| 113 | `docs/113-GOAL-03f.md` | 目标删除 |
| 114 | `docs/114-GOAL-03g-a.md` | 里程碑批量排序 API |
| 115 | `docs/115-GOAL-03g-b.md` | 桌面批量排序接入 |
| 116 | `docs/116-FOCUS-09b-d.md` | 专注报表导出到下载目录 |
| 117 | `docs/117-GOAL-03g-c.md` | AI 拆解重试与限流退避 |
| 118 | `docs/118-NOTE-04b-2a.md` | 笔记纳入同步推送/拉取（服务端） |
| 119 | `docs/119-TIME-01G-a.md` | 工作日覆盖 API（自定义节假日/调休） |
| 120 | `docs/120-TIME-01G-b-a.md` | 工作日判定 API |
| 121 | `docs/121-UX-03.md` | 导航入口、主题/密度与无障碍基础 |
| 122 | `docs/122-NOTE-04b-2b-a.md` | 桌面本地笔记存储与同步 outbox |
| 123 | `docs/123-NOTE-04b-2b-b-a.md` | 桌面拉取应用笔记变更 |
| 124 | `docs/124-NOTE-04b-2b-b-b.md` | 桌面笔记 UI 切换到本地存储 |
| 125 | `docs/125-UX-04.md` | 可访问确认对话框与响应式/动效偏好 |
| 126 | `docs/126-NOTE-04b-2b-b-c-a.md` | 笔记冲突“以服务端为准”落库 |
| 127 | `docs/127-NOTE-04b-2b-b-c-b-a.md` | 任务详情展示关联笔记 |
| 128 | `docs/128-TIME-01G-b-b-a.md` | 工作日覆盖批量导入 API |
| 129 | `docs/129-NOTE-04b-2b-b-c-b-b-a.md` | 任务详情内新建关联笔记 |
| 130 | `docs/130-NOTE-04b-2b-b-c-b-b-b-a.md` | 任务详情内编辑关联笔记 |
| 131 | `docs/131-FOCUS-09b-e-a.md` | 报表“另存为”对话框 |
| 132 | `docs/132-NOTE-04b-2b-b-c-b-b-b-b-a.md` | 本地笔记搜索下推 SQLite |
| 133 | `docs/133-REL-02-a.md` | 备份/恢复演练自动化（隔离库） |
| 134 | `docs/134-NOTE-05a.md` | 笔记附件服务端（上传/列表/下载/删除） |
| 135 | `docs/135-NOTE-05a-b.md` | 附件保留期清理（服务 + Worker） |
| 136 | `docs/136-NOTE-05b-a.md` | Tauri 附件命令层 |
| 137 | `docs/137-NOTE-05b-b.md` | 笔记附件面板 |
| 138 | `docs/138-SEC-02-a.md` | 依赖漏洞审计接入 CI |
| 139 | `docs/139-NOTE-05a-c.md` | 附件存储路径校验 |
| 140 | `docs/140-NOTE-05c-a.md` | 附件配额（单笔记数量 + owner 总字节） |
| 141 | `docs/141-NOTE-05c-b-a.md` | 附件配额并发安全与可配置 |
| 142 | `docs/142-NOTE-05c-b-b-a.md` | 并发上传配额验证与单文件上限配置 |
| 143 | `docs/143-UX-05-a.md` | axe 无障碍自动化测试（确认对话框） |
| 144 | `docs/144-TIME-01G-b-b-b-a.md` | 工作日历客户端与月视图 |
| 145 | `docs/145-UX-06-a.md` | 日历模块可见性与覆盖清除 |
| 146 | `docs/146-TIME-01G-b-b-b-b-a.md` | 工作日历批量导入 UI |
| 147 | `docs/147-NOTE-05c-b-b-b-a.md` | 附件上传限流 |
| 148 | `docs/148-UX-06-b-a.md` | 日历键盘导航与 ARIA 语义 |
| 149 | `docs/149-NOTE-05c-b-b-b-b-a.md` | 限流响应 Retry-After |
| 150 | `docs/150-UX-06-b-b.md` | 日历 roving tabindex 与 Home/End |
| 151 | `docs/151-NOTE-05c-b-b-b-b-b-a.md` | 动态 Retry-After |
| 152 | `docs/152-UX-06-b-c.md` | 日历跨月方向键与 PageUp/PageDown |
| 153 | `docs/153-UX-06-b-d-a.md` | 日历年/月跳转与焦点持久化 |
| 154 | `docs/154-NOTE-05c-b-b-b-b-b-b-a.md` | 数据库级附件限流（跨实例） |
| 155 | `docs/155-FOCUS-09b-e-b-a.md` | JSON 报表导出 |
| 156 | `docs/156-FOCUS-09b-e-b-b-a.md` | JSON 报表 Schema 与示例校验 |
| 157 | `docs/157-NOTE-05c-b-b-b-b-b-b-b-a.md` | 附件上传客户端退避提示 |
| 158 | `docs/158-REL-02-a-b.md` | 备份恢复内容校验和 |
| 159 | `docs/159-REL-02-a-c.md` | 恢复库 schema 对象计数校验 |
| 160 | `docs/160-REL-02-a-d.md` | schema 定义哈希校验 |
| 161 | `docs/161-SEC-02-b-a.md` | CI 依赖许可证清单 |
| 162 | `docs/162-NOTE-05c-b-b-b-b-b-b-b-b-a.md` | 图片附件预览 |
| 163 | `docs/163-NOTE-05c-b-b-b-b-b-b-b-b-a-b.md` | 预览 Blob URL 生命周期清理 |
| 164 | `docs/164-NOTE-05c-b-b-b-b-b-b-b-b-b-b-a.md` | 文本/Markdown 附件预览 |
| 165 | `docs/165-NOTE-05c-b-b-b-b-b-b-b-b-b-b-b-a.md` | PDF 附件预览 |
| 166 | `docs/166-NOTE-05c-429-countdown.md` | 上传 429 倒计时禁用 |
| 167 | `docs/167-NOTE-05c-preview-sniffing.md` | 预览内容签名校验 |
| 168 | `docs/168-NOTE-05c-server-content-check-a.md` | 服务端上传内容签名校验 |
| 169 | `docs/169-NOTE-05c-server-content-check-b-a.md` | 附件外部打开/PDF 降级 |
| 170 | `docs/170-NOTE-05c-preview-cache-cleanup.md` | 预览复用缓存与临时文件清理 |
| 171 | `docs/171-NOTE-05c-preview-lru.md` | 预览缓存 LRU 上限 |
| 172 | `docs/172-V1-CLOSURE-AUDIT.md` | V1.0 自动化切片收尾审计 |
| 173 | `docs/173-AUTH-07.md` | 邮箱密码注册、登录与滑动 30 天刷新会话 |
| 174 | `docs/174-AUTH-08.md` | 桌面端 Rust 内存会话、系统凭据库与 SQLite 账号绑定 |
| 175 | `docs/175-AUTH-09.md` | Vue 注册登录、离线账号态与设备会话管理 |
| 176 | `docs/176-AUTH-10.md` | 邮箱验证码重置密码与旧验证码账号设置密码 |
| 177 | `docs/177-AUTH-11.md` | 已登录状态修改密码与其他会话撤销 |
| 178 | `docs/178-AUTH-12.md` | 已登录状态修改邮箱与其他会话撤销 |
| - | `spec/openapi.yaml` | 可用于 SDK 生成的核心 API 契约初稿 |
| - | `spec/task.schema.json` | 任务记录 JSON Schema |
| - | `spec/ai-plan.schema.json` | AI 计划预览 JSON Schema |
| - | `spec/ai-breakdown.schema.json` | AI 任务拆解草案 JSON Schema |
| - | `spec/account-export.schema.json` | 版本化数据导出 JSON Schema |
| - | `spec/account-deletion.schema.json` | 账号删除接受响应 JSON Schema |
| - | `db/001_init.sql` | PostgreSQL 核心表可执行 DDL 起点 |
| - | `db/002_spec01.sql` | SPEC-01 增量 DDL 草案，待转换为 EF Core migration |
| - | `AGENTS.md` | 项目级 AI 编码规则（直接复制到仓库根目录） |
| - | `prompts/*.md` | 后端、同步、AI、桌面、Android、iOS 开发 Prompt |
| - | `examples/` | 请求与同步示例 |
| - | `tests/contract/` | SPEC-01 OpenAPI/Schema/合成样例静态契约检查 |
| - | `server/` | .NET 10 迁移工程、任务创建与分页读取 API、认证 API、邮件 Worker、生成 SQL 和数据库冒烟检查；其他业务服务仍待实现 |

## 02. 产品边界：必须遵守

- 个人优先：**不做企业聊天、复杂组织权限或重型团队项目管理**。共享清单在后期。
- AI 原生：智能输入、任务拆解、智能日程和动态建议是核心业务；**模型不得直接写数据库**。
- 用户主权：AI 默认生成计划预览，确认后才批量执行；所有批量更改可审计且尽量可撤销。
- 离线优先：客户端 SQLite 本地数据为 UI 读取来源；离线可 CRUD，恢复连接后自动同步。
- 通知可靠：基础本地提醒不依赖 AI；系统限制导致不可保证准点送达时明确说明。
- 后端 .NET 10 模块化单体，按业务模块划分边界；初期不微服务化。
- 简单 CRUD 使用 EF Core，复杂查询使用 Dapper；两者分属明确的写模型/查询实现，不混在一个 Repository 里。
- 三端按**共同 API 契约 + 共同业务用例测试**保持一致，不能因为三端独立代码而产生语义漂移。
- 用户隐私：只向用户授权的模型发送最小必要数据，支持关闭 AI、删除个人数据及导出。

## 03. 推荐技术基线（锁定大方向，具体小版本上线前核验）

| 区域 | 建议技术 |
|---|---|
| Server | C# / ASP.NET Core (.NET 10.0) + Dependency Injection + OpenTelemetry |
| Database | PostgreSQL 18；EF Core 负责简单 CRUD 与迁移，Dapper 负责复杂只读查询；Redis / S3 兼容存储按需使用 |
| Async Jobs | 独立 .NET Worker Service + PostgreSQL 任务表 + `FOR UPDATE SKIP LOCKED`；后期独立队列 |
| Desktop | Tauri 2 + Vue 3 + TypeScript + Vite + Pinia + SQLite + Rust commands |
| Android | Kotlin + Jetpack Compose + Room + Hilt + Coroutines/Flow + WorkManager |
| iOS | Swift + SwiftUI + SQLite (GRDB 作为 SQLite 访问层候选) + URLSession + Keychain + UserNotifications |
| Contract | OpenAPI 3.1、JSON Schema、UUIDv7/UUID、RFC3339 UTC、IANA 时区 |
| AI | .NET AI Orchestrator、模型 Provider 抽象、JSON Schema 约束、授权工具、规则排程 |
| DevOps | Docker Compose（早期）、Nginx/Caddy、GitHub Actions/GitLab CI、OpenTelemetry |

## 04. 定义“完成”

某功能交付需要同时满足：产品验收、API/Schema 契约、异常处理、离线同步、权限和安全、三端适配（若处于该平台版本范围）、自动化测试、日志与监控、文档更新。禁止“演示能点就算完成”。

## 05. 建议实施顺序

1. 冻结 `spec/` 和数据/同步语义；完成 ADR 审核。
2. 建立 ASP.NET Core API + EF Core migration + 测试数据库 + CI。
3. 实现 Task/List/Tag/Reminder 的一条完整端到端切片（先 Desktop + Android，iOS 以同契约跟进）。
4. 引入本地 SQLite 和 outbox，完成断网与双设备冲突测试。
5. 引入智能输入与“AI 计划预览 → 用户确认 → 业务执行”的安全闭环。
6. 丰富习惯、目标、专注、智能日程；开展性能、合规和商店发布测试。

## 06. 来源与版本注意事项

历史产品讨论：[个人轻量待办与 AI 规划构想](https://chatgpt.com/share/6ae9a4ae-a5f4-83ee-a1cb-ac764efc54a3)。其中“功能丰富但入口轻量”“AI 贯穿记录、规划、执行、复盘”的方向已纳入本基线；历史 Rust 服务端建议已由当前 .NET 10 决策替代。实际实施以本仓库 PRD、ADR 和机器契约为准。

官方参考：
- Tauri 2：https://v2.tauri.app/ 和 https://tauri.app/concept/architecture/
- .NET：https://learn.microsoft.com/dotnet/
- ASP.NET Core：https://learn.microsoft.com/aspnet/core/
- EF Core：https://learn.microsoft.com/ef/core/
- Dapper：https://github.com/DapperLib/Dapper
- Android 架构：https://developer.android.com/topic/architecture/recommendations
- Apple SwiftUI：https://developer.apple.com/documentation/swiftui
- RFC 5545：https://www.rfc-editor.org/rfc/rfc5545
- 中国大陆 APP 备案：https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2023/art_920db564162e4312916a01bed6540ad8.html
- Android 精准提醒：https://developer.android.com/develop/background-work/services/alarms
- Apple 本地提醒：https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app
- OpenAI 工具调用理念：https://developers.openai.com/api/docs/guides/function-calling

以上为架构参考，**具体 .NET SDK、NuGet 包、Tauri Rust 工具链、Gradle、Xcode、OS 最低支持版本等必须在真正创建工程时再次检查**。本套文档不承诺已经通过编译、真实机验证或商店审核。
