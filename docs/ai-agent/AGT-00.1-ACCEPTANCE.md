# AGT-00.1 架构确认与规范修订验收报告

状态：待审核；审核通过后才启动 AGT-01。日期：2026-12-29。范围仅文档、契约现状审查与实施准备；无业务代码、数据库迁移或新增 API。

后续修复记录：用户随后要求修复已发现的 `/ai/parse` consent 缺口；服务端、OpenAPI 和回归用例已修改。下文 P0 表格保留 AGT-00.1 审计时的发现记录，不再表示当前代码仍有该绕过。`dotnet build server/tests/Planna.MigrationSmoke/Planna.MigrationSmoke.csproj --no-restore -v quiet` 成功（0 警告/错误），`python -m unittest tests.contract.test_spec01 -v` 通过 38 项，`git diff --check` 通过。`PLANNADB_CONNECTION` 未配置，因此 PostgreSQL HTTP smoke（含新增缺/空 scope 用例）尚未实跑，不能宣称其已通过。新桌面 Agent 的许可和 Gateway 仍待后续工单。

## 1. 已确认决策与交付

ADR-028：新增桌面 Agent 本地 Rust Runtime/Executor + SQLite 执行，.NET 10 AI 模块扩 Gateway；既有远端 AI API 兼容保留，单操作单写入权威。ADR-029：首发只提供受限任务排序及可行建议，完整日程规划等待事件、时间块、可用时段、依赖和版本契约。ADR-030：沿用单 SQLite 数据库、单 `local_account` 绑定，不引入工作区多租户。已写入 `docs/21-ADR.md`；总规范升为 V2.1，关联 `docs/04-ARCHITECTURE.md`、`docs/09-AI-ORCHESTRATION.md`、`docs/06-API-CONTRACT.md` 和路线图已同步。AGT-01～09 的文件级建议与退出条件见 `AGT-00-AUDIT-AND-ARCHITECTURE.md` §7；V2.1 §23 为生效顺序。

## 2. 现有功能 → 新模块复用映射

| 现有证据 | 新 Agent 用途 | 新增/边界 |
|---|---|---|
| `apps/desktop/core/src/store.rs`：tasks/lists/steps/notes/habits、本地事务和 outbox | Tool Adapter 读投影；Action Executor 写业务 | 增窄事务内部 API、AI 表、事务回执；不能循环 Tauri command |
| `apps/desktop/core/src/sync.rs`、服务端 `SyncPushService`/`SyncPullQuery` | AI 写入沿现有 outbox 同步 | 修复 pull/cursor 分离提交；AI 会话默认本地不跨端 |
| `apps/desktop/core/src/reminder/`、`src-tauri/src/reminder.rs` | Agent 提交后 wake/reconcile | 不建第二调度器；通知状态与业务回执分开 |
| `src-tauri/src/session.rs`、`Store::bind_account` | 可信账户绑定和会话隔离 | 新 Agent 许可、Run、提案与单账户绑定；登出使旧审批不可用 |
| `src/features/tasks|calendar|notes`、`src/app/router.ts` | 草稿/差异卡/侧栏入口与页面投影 | Agent UI、手工字段保护、序列补拉；月历 UI 不等同固定事件数据源 |
| `server/src/Planna.Api/Ai/AiEndpoints.cs`、`Infrastructure/Ai/RuleBased*` | 保留规则解析、拆解、计划和远端兼容 API | .NET Gateway Provider/Mock、预算、流、供应商管理；不可双重写入 |
| `server/src/Planna.Infrastructure/Persistence/Migrations`、`db/001_init.sql` | 保留 PG 明文业务及旧 AI 草案/审计 | 不在 AGT-00.1 改表；Gateway 新契约须迁移/OpenAPI/测试同工单 |

## 3. P0/P1 风险与处理

| 级别 | 现状及证据 | 工单/验证 |
|---|---|---|
| P0 | `/ai/parse` 仅在 `AllowedScopes` 非空时核验 consent（`AiEndpoints.cs::Parse`），缺字段/空数组跳过；`docs/06-API-CONTRACT.md` 与现状不符。 | AGT-01 修复为默认拒绝，测试缺、空、未知、撤销 scopes；修复前不将其作为 Agent 私人上下文上传通道。 |
| P0 | 远端 `/ai/plans/{id}/apply` 已存在，本地 Agent 将有 Executor；双路径会重复/冲突。 | ADR-028；AGT-04 为 Run 固定执行权威，检查本地提交后不会调用远端 apply。 |
| P0 | 现有本地单任务命令无法保证批量业务、outbox、提案、回执同事务。 | AGT-04 事务级 Executor；故障注入、双确认、响应丢失、N 项失败整体回滚。 |
| P0 | 当前 SQLite 无独立固定日历事件及完整计划约束，桌面不可宣称完整排程。 | ADR-029；AGT-06 只交付受限建议，完整规划待领域契约/迁移/同步/DST 测试。 |
| P1 | `core/src/sync.rs` 先 `apply_pull` 再 `set_cursor_value`，二者不是同一事务；崩溃可重放一页。 | 同步修复切片在 AGT-04 前完成：同一事务应用 changes 和 cursor；注入“应用中、提交前、提交后响应前”崩溃，验证无漏项/重复副作用。 |
| P1 | 本地 `Store` 单连接 Mutex；网络或用户等待若持锁会阻塞任务/提醒。 | AGT-03/04 网络、审批均锁外；短事务锁等待、并发和取消测试。 |
| P1 | 本地和 PG 均有明文个人数据；旧规范部分措辞暗示服务端只有密文。 | V2.1 明确事实；AGT-01 严格最小上下文、独立云发送许可、无私人内容日志。 |
| P1 | 同库单账户绑定，登出后未决提案可能仍在库内。 | ADR-030；AGT-03/04 登出取消和提案失效、跨账号阻断测试。 |

## 4. 需求—模块—接口—测试追踪矩阵

接口列中的“拟增”均未实现；既有 `/ai` 路由为兼容接口。编号引用 V2.1 §20。实际完成状态由对应工单更新。

| 需求 | 模块/事实源 | 接口 | 测试/退出条件 | 状态 |
|---|---|---|---|---|
| 授权及最小云发送 | 本地 Policy/Context + .NET `AiConsentService` | 既有 `GET/PUT /ai/consent`、`POST /ai/parse`；拟增 `/ai/inference` | T18–T22、T37；缺/空 scope 默认拒绝、撤销即失效 | P0 缺口，AGT-01 |
| Provider/预算/流 | .NET `Application/Ai`、`Infrastructure/Ai`、`Api/Ai` | 拟增 `/ai/inference|capabilities|usage|config` | Mock 503/超时/非法 JSON、调用/费用上限、SSE 断线、密钥/日志扫描 | AGT-01 |
| 受控任务查询 | Rust `core/src/agent/tools` → `Store` | 拟增 `ai_run_start` 内 `task.search/get`、`list.list` | T06/07/18/19/22、分页、对象可见性、工具上限 | AGT-02 |
| Run 与事件恢复 | Rust Runtime、AI SQLite 表、Tauri 桥 | 拟增 `ai_run_start/get/events/cancel` | T15/21/23/29/30/33、旧库升级 | AGT-03 |
| 提案/审批/批量原子提交 | Rust Proposal/Policy/Executor → Store/outbox | 拟增 `ai_proposal_revise/apply/reject`、`ai_action_undo` | T08–T21、T27/28/33；业务/outbox/回执/提案同事务 | AGT-04 |
| 任务智能录入 | Task Handler + Vue 草稿 | 拟增 Agent Tauri 命令；既有 `create_task` 业务规则 | T01–T05、中文日期、手工编辑优先、真实回执 | AGT-05 |
| 受限规划 | Rust Planning + 任务/月历投影 | 拟增 `calendar.query`（标明仅任务覆盖）、proposal | T25；不声称固定事件完整覆盖；T12/26 保留待完整契约 | AGT-06 |
| AI 设置/历史/故障降级 | 本地 Run/Session/Consent、Vue | 拟增 `ai_sessions_*`、`ai_settings_*` | T24/29–32/36，关闭 AI 不影响任务/提醒 | AGT-07 |
| 笔记/记忆/主动建议 | 既有 notes/habits/goals/focus + 本地 Agent | 拟增分域工具与 `ai_memory_*` | 内容许可、来源/版本、注入、删除/关闭/免打扰 | AGT-08 |
| 自动化/高级检索 | 本地规则引擎、独立 ADR | 待设计 | 规则范围、暂停、循环、预算、恢复、连接器授权 | AGT-09 |
| 同步 pull 原子游标 | Rust Store/Sync | 现有 `Store::apply_pull`/`set_cursor_value`，拟合并内部 API | T38、崩溃注入、重复页/旧版本/墓碑 | P1 修复切片 |

## 5. 检查、结果和退出条件

本轮执行 `git status --short`、`rg` 与 `Get-Content` 核对规范、源码、OpenAPI 路由、AI consent、同步代码；文档修改后执行关键术语/路径扫描及 `git diff --check`。文档变更不宣称功能测试通过；本轮未运行构建、单测、PG 集成、迁移或真机检查。AGT-00 的 89 项 Rust core 测试、.NET 构建和 Vue 构建结果属于上一工单，不能代替本轮新功能验收。

退出条件：V2.1、ADR、路线图、复用/风险/追踪表已交付；本报告经负责人审核通过后才进入 AGT-01。剩余 P0 缺口必须在对应功能上线前关闭，尤其 consent 默认拒绝、单写入权威和事务级回执。回退本轮仅需恢复文档版本；无数据迁移回退。
