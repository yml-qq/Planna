# AGT-00 项目审计与架构确认

状态：AGT-00 历史审计；其中 ADR-AGT-00-A/B/C 已在 AGT-00.1 被采纳并登记为 ADR-028/029/030，生效规范见 `AI-AGENT-MASTER-SPEC.md` V2.1。审计对象为当时工作树（含大量未提交修改），不是发布版本；审计只读取代码，不接触真实用户数据。日期：2026-12-29。

## 1. 本工单边界与结论

范围：核对 `AGENTS.md`、AI Agent 总规范、实际桌面/服务端/SQLite/同步/提醒/AI 代码；提出边界、工具、审批、持久化与 AGT-01～09 计划。非范围：新增 Agent、修改业务代码、数据库迁移、上线或验证真实模型。验收：每个已实现断言有代码证据；冲突有最小兼容决策；后续工单有依赖和测试。本文是设计审计，不等于功能验收。

**判定：总规范可作为产品与安全目标基线，但 V2.0 的现状描述和部分架构假设不正确，不能原样当实施契约。** `AGENTS.md`、`00-README.md` 和现有源码一致地指定 ASP.NET Core/.NET 10 + PostgreSQL 18。总规范 0.2、3、4.1、15.3 的“Rust 后端/网关”与此冲突。服务端已有明文任务和笔记表，不满足“不假定服务器保存用户任务、笔记”若被解释为“服务器不能读取明文”的推论。当前远端 AI 是规则解析、拆解和计划的既有业务流程，不能直接删除或在本地复制一套同义业务入口。更正建议见 §6。

## 2. 实际结构与可复用能力

| 能力 | 审计结论及证据 | 复用判断 |
|---|---|---|
| 桌面工程 | `apps/desktop/Cargo.toml` workspace 仅含 `core`；`src-tauri/Cargo.toml` 是独立 Tauri 2 crate；Vue 3/Vite/pnpm 见 `package.json`。`src/app/router.ts` 已有任务、日历、习惯、专注、笔记、设置路由；没有 Agent 路由。 | 在现有 core/Tauri/UI 模块内增加，先不拆 crate。 |
| 本地 SQLite | `core/src/store.rs:492-823` 的 `Store` 打开数据库、启用 WAL/外键、在代码中执行建表及条件列迁移；有 tasks、lists、steps、tags、habits、notes、outbox、sync_state/conflicts。未发现 AI Run/Proposal/Receipt 表。`local_account` 为单库单账户绑定（`:825-876`），不是每行 owner_id。 | 复用连接/表和既有 mutation 路径；AI 表须绑定当前账户，明确退出与旧库迁移。迁移机制需要版本化/可回滚验证，不能仅添加表名。 |
| 任务/清单 | `Store::create_task/update_task` (`store.rs:1179-1395`) 在同一事务写任务和 outbox，校验期望版本；Tauri 命令 `src-tauri/src/lib.rs:672-982` 提供 CRUD 与提醒唤醒。 | 单项写入口可复用；Agent 多项原子提交及同事务回执尚无入口，不能逐个调用现有 Tauri command 冒充原子批量。 |
| 本地笔记 | `Store::create_note/update_note/notes_matching` (`store.rs:1518-1865`) 和 `notes_local` 命令 (`src-tauri/src/lib.rs:288-417`) 已存在，搜索是关键词匹配；同步 note 已纳入 `core/src/sync.rs:190-225`。 | P1 授权检索可基于本地投影实现；全文/语义索引及内容上传许可未实现。 |
| 日历/规划 | Vue `src/features/calendar/CalendarPage.vue`、`src/calendar.ts` 与工作日远端接口存在；任务含 `start_at/due_at/due_local_date/time_zone` (`store.rs:539-555`)。`server/.../Ai/RuleBasedPlanScheduler.cs` 是远端规则计划器。未见本地独立固定事件/时间块仓储及本地确定性求解器。 | 当前“月历/任务视图”不能等同具有固定日程版本的排程数据源；AGT-06 前需定清任务与事件范围。 |
| 本地提醒 | `core/src/reminder/db.rs:39-83` 建 `reminder_deliveries`/snoozes；`candidate.rs`、`dispatcher.rs` 与 `src-tauri/src/reminder.rs:234-335` 负责候选、发送、恢复、设置；任务命令后调用 `reminders.wake()`。 | 直接复用；Agent 提交后只触发既有 wake/reconcile，回执要区别“数据已提交”和“系统通知已送达”。 |
| 同步 | `core/src/sync.rs:103-239` 推送 outbox、游标拉取、冲突台账；`Store::apply_pull` (`store.rs:2485`) 应用变更。服务端 `SyncPushService`/`SyncPullQuery`/`SyncBootstrapQuery` 与 `spec/openapi.yaml` 已有契约。 | Agent 只写本地业务事务/现有 outbox；AI 会话默认本机，不擅自加入同步。需针对 Agent 提交做断线/重试/冲突测试。 |
| 服务端 | `server/src/Planna.Api/Program.cs:84-85` 使用 Npgsql EF context；`Planna.Worker/Program.cs` 为独立 Worker；`server/.../Persistence/Migrations` 为 EF migration。服务端同时有任务、笔记、目标、专注、提醒等 API。`202611140003_Notes.cs:12-18` 存明文 title/content；任务明文见 `db/001_init.sql`。 | 保持 .NET 模块化单体；云推理入口如需要应在现有 AI 模块扩展，不能新建 Rust 服务。 |
| 既有 AI | `Planna.Api/Ai/AiEndpoints.cs:9-22` 有 `/ai/parse`、consent、breakdowns、plans；`Program.cs:113-124` 注册 `RuleBasedParseProvider`、`RuleBasedBreakdownProvider`、`RuleBasedPlanScheduler`；服务端 `PlanService`/`BreakdownService` 有草案、确认与审计，OpenAPI 已列路由。未见生产 LLM adapter、SSE、本地 Runtime/工具注册。 | 规则解析与测试夹具可复用；远端计划/拆解按现有客户端兼容保留，新增 Agent 不直接调用远端 apply 后再本地写同一操作。 |
| 账号与隐私 | 本地 `Store::bind_account` 拒绝另一 user_id；服务端 AI consent 是 `AiConsentService`，`AiEndpoints.Parse` 在传入 scopes 时检查许可。账号导出/删除已有服务端流程。 | 本地 Agent 需单独记录本地读取与云传输许可，并使登出失效；云 consent 不能代替本地授权。检查 parse 在省略 scopes 时的许可语义。 |

当前工作树大量修改/未跟踪文件，以上“已实现”仅表示源码存在，运行正确性仍须测试。Android/iOS 目录未见实际工程；不将移动能力记作已实现。

## 3. 建议架构和执行权威（待确认 ADR）

```mermaid
flowchart LR
  Vue --> IPC[Tauri 受限命令]
  IPC --> RT[本地 Rust Runtime / Policy]
  RT --> DB[(本地 SQLite 业务库与 AI 状态)]
  RT --> EXEC[本地 Action Executor]
  EXEC --> STORE[现有 Store 业务规则与 outbox]
  STORE --> SYNC[现有同步]
  STORE --> REM[现有提醒引擎 wake]
  RT --> GATE[.NET AI 推理网关]
  GATE --> MODEL[受控 Provider]
  GATE --> PG[(PG: 账号/用量及既有业务数据)]
```

**ADR-AGT-00-A（建议）**：桌面 Agent 对离线业务数据的写入权威为本地 SQLite；Run、审批与回执也在本地持久化。.NET 服务端负责现有远端业务 API/同步、可选推理网关及配额。服务端确实拥有明文业务数据，故不能以“服务端无数据”作为本地 Runtime 的理由；理由是 UI 本地事实源、离线操作与原子 outbox。已存在的远端 AI apply 路由继续服务旧契约，但桌面 Agent 对同一动作只选本地提交路径。跨设备远端 AI Run/审批不在 P0。此决策与 `docs/04-ARCHITECTURE.md` §9 的“AI 经 API 直接 apply”示例不同，需在该架构文档加 ADR 交叉引用后才作为全项目正式约定。

**ADR-AGT-00-B（建议）**：首发按现有表能力限制 P0 规划：任务时间与已有提醒可用，完整固定事件/可用时段/范围版本未建模前，不能宣称完整日历硬约束排程。AGT-06 先补领域契约和时间边界；若范围超出工单，则只交付“任务候选排序/空档建议”，标记完整排程未验收。不要从 Vue 月历视图推定数据库已有独立事件。

**ADR-AGT-00-C（建议）**：本地存储当前是单账户库绑定，AI 状态沿用同库绑定且登出冻结/撤销待审批事项；不引入虚构 workspace_id 多租户概念。未来多账户本地库另立 ADR。

## 4. Runtime、工具、审批及恢复设计

建议位置：`apps/desktop/core/src/agent/` 放 DTO、策略、状态机、持久化和业务适配；`apps/desktop/src-tauri/src/agent.rs` 放薄命令及事件桥；`apps/desktop/src/features/ai/` 放 UI；.NET 扩展现有 `Application/Ai`、`Infrastructure/Ai`、`Api/Ai`。网络请求不得持有 `AppState.store: Mutex<Store>`；该锁仅包短时 DB 事务。本地模型/远端请求在锁外。Vue 不直接取得 DB、模型密钥或审批权限。

工具注册为静态白名单，每项有 `name/version`、JSON Schema、输入上限、输出投影、scope、账户/对象校验、风险、超时、预算、错误码。P0 最小集：`task.search`（分页/范围）、`task.get`、`list.list`、`calendar.query`（仅现有任务投影，清晰声明覆盖面）、`task.propose_create/update/complete`、`proposal.status`。所谓写工具只生成持久化提案；真实写入仅 `ActionExecutor` 经本机确认。P1 笔记工具只在逐项选择且许可后读正文。无 Shell、原始 SQL、任意 URL、账户安全工具。

执行链：可信账户绑定与许可 → 白名单/Schema → 本地读工具 → 模型或规则建议 → 程序校验与持久化 Proposal（引用 ID/version、规范化 hash、过期时间、许可版本、影响范围）→ Vue 展示差异并明确确认 → 短事务中重查账户/版本/许可/提案状态 → 写业务、outbox、回执、审计和已应用状态 → commit → `reminders.wake()` → UI 依据回执显示结果。提交命令接收稳定 `action_request_id`，相同键同内容返回原回执，异内容拒绝。现有 `Store::create_task` 的单项 mutation 幂等不等于跨多个任务的 Agent 级回执幂等；需要新的事务级应用接口，内部复用业务验证及写入逻辑，避免调用多次现有 Tauri command。Undo 也是检查 post_version 的新事务与 outbox，不绕过普通写入规则。

本地新增表设计：`ai_runs`、`ai_run_events`（仅关键事件）、`ai_proposals`、`ai_action_receipts`、`ai_action_audit`、`ai_consents`；会话/消息在 AGT-07 前可延后。用 `local_account.user_id`/当前会话绑定运行，`request_id` 与 `action_request_id` 有唯一约束和请求 hash；提案只许一次应用。新增版本化 SQLite migration，并用旧库夹具验证 WAL/备份/升级。模型 token delta 不必逐 token 落库。审计存最少字段，不把完整 prompt/私人笔记复制进日志。

Run 状态沿总规范 §10，P0 的同库批量只允许原子成功/失败。启动恢复先查持久回执：`waiting_approval` 重显并重校验，`executing/recovery_required` 查回执及业务版本，`running` 不自动重放收费请求；断线通过 run_id/seq 补关键事件。取消事务提交后展示真实结果，不能改称“未执行”。登出时取消网络流并使旧提案不可应用。AI 不可用时本地任务/提醒/同步继续运行。

## 5. 对总规范的差异与风险排序

| 级别 | 差异 / 证据 | 最小修订或缓解 |
|---|---|---|
| P0 | 0.2/3/4.1/15.3 错写 Rust 服务端；实际是 .NET API/Worker（`AGENTS.md`、`Program.cs`）。 | 将所有“云端 Rust”改为“.NET 服务端”；网关沿现有 `/ai` 模块扩展，OpenAPI 路径以现有契约为准。 |
| P0 | 4.1 与 T35 的“服务器无明文业务数据”前提不成立；PG notes 有明文内容，`db/001_init.sql` 有 tasks。 | T35 改测“Agent 本地路径不依赖服务器明文查询”；隐私文案如实说明同步服务器保存的数据，不把未实现的端到端加密写成事实。 |
| P0 | 既有远端计划 apply 与拟议本地 Executor 是两个写入权威；`AiEndpoints`、`PlanService` 已实现前者。 | 明确每个 Run 的权威/执行位置，桌面 Agent 不混用两条提交路径；保留旧 API 兼容。 |
| P0 | 总规范认为本地可按当前账户/工作区授权，实际 SQLite 单库绑定，AI 表和权限尚无。 | 用 `local_account` 绑定及会话检查，旧账户提案在登出后失效；多账户设计延期。 |
| P0 | §12 完整排程假定固定事件、依赖、区间版本、计划开始/结束；本地 tasks 当前字段不足。 | 先补契约/迁移/测试或缩小 AGT-06 验收，禁止虚构时间块与硬约束保证。 |
| P1 | 总规范提 Tokio/异步与本地模型能力；当前 Tauri 核心主要同步 `rusqlite`、`reqwest::blocking`。 | 可在边界采用异步请求/专用线程，保持短 DB 锁；无需因规范重写既有 core。 |
| P1 | §16 的全量 `account_id/workspace_id` 逻辑表与实际单库结构不同，SQLite 迁移目前内嵌 `Store::migrate`。 | 数据模型按实际 account binding 定义，版本迁移和旧库测试先行。 |
| P1 | §14 假定 AI 侧栏等 UI；router 尚无 Agent 页面；现有 `/ai` 无通用 LLM/SSE。 | 标为 planned，分阶段交付，不能称已实现。 |
| P1 | `docs/07-OFFLINE-SYNC.md` 要求 pull 变更与 cursor 同事务；当前 `sync.rs:190-235` 先调用 `Store::apply_pull`（内部 commit），随后单独 `set_cursor_value`。崩溃窗口会重放该页。 | 现有版本检查减轻重复应用，但不能声称原子游标；在相关同步工单补同事务 API 与故障注入测试，Agent 不依赖这一未完成保证。 |
| P1 | `docs/04-ARCHITECTURE.md`/`09-AI-ORCHESTRATION.md` 仍以服务端编排/写入为例，与新本地 Agent 建议不同。 | 增补“现有远端 AI 与新桌面 Agent 两种入口”的 ADR 引用，避免两套文档同时被当成统一实现。 |

## 6. 对主规范的最小修订建议（本轮不代替负责人批准）

将 §0.2“后端 Rust”替换成“.NET 10 / ASP.NET Core + PostgreSQL 18”；§3 A02/A03 保留为**新桌面 Agent 的建议**，说明服务端现存规则 AI 与明文业务库；§4 图中网关及 §4.1“云端 Rust”改 .NET；§15.3 优先扩展现有 `/ai`（`spec/openapi.yaml`），拟新增 `/v1/ai/inference` 不应暗示已部署；§16 将逻辑模型与实际单库绑定区分；§20 T35 改写；§23 将 AGT-06 完整排程限定在日历数据契约完备之后。同时在 `docs/21-ADR.md` 登记三项 ADR，更新 `docs/04-ARCHITECTURE.md`、`docs/09-AI-ORCHESTRATION.md` 的入口/权威图。产品安全要求、审批、幂等、恢复、工具白名单、预算与隐私原则可保留。

## 7. AGT-01～AGT-09 可执行计划

各工单开始前复核工作树、有效 ADR、相关代码与测试；完成时更新 Schema/OpenAPI/夹具、风险和实跑记录。依赖按顺序，UI 随纵向切片加入，不一次性造空模块。

| 工单 | 文件级变更建议与边界 | 验收/测试 |
|---|---|---|
| AGT-01 Provider | `server/src/Planna.Application/Ai` 定结构化推理/预算/错误契约，`Infrastructure/Ai` 加 Mock 与受控 provider adapter，`Api/Ai/AiEndpoints.cs` 扩展现有 `/ai` 路由；同步改 `spec/openapi.yaml`。不移除规则 provider。 | Mock 正常/无效 JSON/503/超时/取消/预算/密钥不入日志；API 鉴权、限流、许可。 |
| AGT-02 只读工具 | `core/src/agent/tools.rs`、`policy.rs`、Schema/夹具；基于 `Store` 增有边界的 task/list 查询投影。日历工具明确仅覆盖任务。 | 范围、分页、跨账户/无会话、被删对象、注入文本、未知工具/字段测试。 |
| AGT-03 Runtime | `core/src/agent/{run,state,persistence}.rs`、SQLite migration，`src-tauri/src/agent.rs` 与事件桥。 | 重复 request_id、事件 seq 补拉、断线/重启、取消、预算、账户退出；临时旧库迁移测试。 |
| AGT-04 Proposal/Executor | `core/src/agent/{proposal,executor}.rs` 和 `store.rs` 窄事务扩展；本地表/Schema/审计。只先支持少量任务字段。 | 未批/过期/版本变更/并发双确认/同键异文/commit 后响应丢失/批量回滚/Undo 冲突/提醒 wake/outbox 原子性。 |
| AGT-05 Task Capture | `src/features/ai/` 和任务页入口，`src-tauri` 命令；复用任务草稿/任务列表 UI 约定。 | 中文日期歧义、人工字段优先、多草稿选取、确认后本地真实回执、离线手动任务正常；Vue + Rust 端到端 Mock。 |
| AGT-06 Planning | 先确认日历实体/可用时段/版本契约；`core/src/agent/planning.rs` 确定性 solver；日历/任务 UI 差异卡。若新增字段，迁移、OpenAPI 和同步契约同工单处理。 | 4h/7h、冲突、依赖环、DST/跨午夜、日历变更 stale、提醒不误改截止、未排项可见。无独立事件契约则只验收受限建议。 |
| AGT-07 P0 整合 | 会话历史/恢复/设置、许可撤回、运行记录删除；真实桌面验收报告和运行手册。 | P0 矩阵逐项列 pass/fail/unverified；Windows 无开发环境 smoke；普通任务/同步/提醒回归。 |
| AGT-08 P1 能力 | 逐子切片加笔记、习惯/目标、复盘、记忆、主动建议；复用 `notes_matching`、既有 habit/goal/focus 服务。 | 逐数据域许可、来源/版本、prompt injection、撤销许可、记忆删除、去重/免打扰、禁 AI 时基础业务。 |
| AGT-09 P2 扩展 | 自动化规则及连接器/高级检索按独立 ADR；移动端仅共享契约与夹具，不引入移动 Rust UI。 | 规则有效期/权限/预算/循环/暂停/恢复、连接器凭据隔离、跨端契约；安全评审后才开放。 |

最小下一步是确认上述三个 ADR 和主规范的事实修订，然后启动 AGT-01；AGT-06 的完整规划范围需先定日历领域契约。

## 8. 已执行检查与未验证项

已执行 `git status --short`、`rg --files`/`rg -n`、`Get-Content` 读取规范/相关源码与迁移、`dotnet --version`（10.0.401）、`rustc --version`（1.95.0）、`pnpm --version`（11.15.1）；`cargo test --manifest-path apps/desktop/core/Cargo.toml --quiet` 通过（8+19+14+13+23+12，共 89 项）；`dotnet build server/src/Planna.Api/Planna.Api.csproj --no-restore -v quiet` 成功，0 警告/0 错误；`pnpm --dir apps/desktop build` 成功（`vue-tsc -b` 与 Vite 完成，Vite 报大 chunk 和依赖注释提示）。尚未执行 PostgreSQL migration/integration、Tauri 打包、真机提醒、真实 Provider 测试；因此“实现存在”不表示完整验收通过。`docs/ai-agent/AI-AGENT-MASTER-SPEC.md` 原本未跟踪，本审计保留原文件不改。

风险：本地明文 SQLite 与服务端明文 PG 的隐私说明需准确；AI 上下文和日志不可收集真实用户数据做开发测试；跨本地/远端双重写入会制造重复与冲突；现有 `Store` 单连接 mutex 对长事务敏感；通知送达与业务提交并非同一事务；时间/DST 和未建模的固定事件使完整规划不成立。以上作为 AGT-01～07 的阻断或验收条件处理。
