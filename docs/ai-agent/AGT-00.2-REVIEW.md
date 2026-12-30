# AGT-00.2 独立架构、代码与安全审核

**结论：CONDITIONAL PASS。** 允许进入受限的 AGT-01 设计、Mock、合成数据和 .NET Gateway 基础设施开发；在本报告 §6 的前提完成前，不允许让新 Gateway 处理真实私人业务上下文或将既有规则型 `/ai` 路由改接外部 LLM。AGT-01 仍须独立验收。本轮只审阅及运行基线验证，没有修改业务代码、迁移或 OpenAPI，也没有启动 AGT-01。

审查基线：当前工作树，分支 `main`，HEAD `4c542c34124039190232a66f8653a10faf456d82`。`git status --short` 显示大量已有未提交改动及未跟踪文件（审查开始时 `git status --porcelain` 计 178 行）；包含总规范、ADR、Rust、.NET、Vue、OpenAPI 与测试。以下结论针对这个工作树，不能外推到 HEAD 的已提交内容或发布包。未清理、覆盖或提交这些改动。参考 `AGENTS.md`、V2.1 总规范、AGT-00/00.1 报告、`docs/04/06/09/19/21`、OpenAPI 与实际源码独立核对；前两轮“通过”陈述未作为证据。

## 1. 源码与规范一致性

| 审核项 | 独立证据与结论 |
|---|---|
| 技术栈/目录 | `server/src/Planna.Api/Program.cs:84-85,114-124,236` 使用 .NET/Npgsql 与既有规则型 AI；`server/src/Planna.Worker/Program.cs` 为独立 .NET Worker；`apps/desktop/Cargo.toml` 仅含 core workspace，`src-tauri/Cargo.toml` 为 Tauri 2 crate，`apps/desktop/package.json` 是 Vue/Vite。V2.1 §0.2/4.3 目录标为现有/拟增，技术栈基本一致。`core/src/agent/`、`src-tauri/src/agent.rs`、`src/features/ai/` 当前不存在，不能称已实现。 |
| 数据权威 | `core/src/store.rs:515-657` 为本地任务、笔记、习惯、outbox 与 sync 表；`db/001_init.sql:52-78,167-179,208-236` 有服务端明文任务、时间块、AI 表。V2.1/ADR-028 正确区分桌面 UI 本地事实源与 PG 明文业务存储。服务端已有 `task_time_blocks`，桌面 SQLite 没有对应完整规划模型，ADR-029 的“本地缺失”判断成立。 |
| 单账户/登出 | `Store::bind_account`（`store.rs:845-876`）拒绝另一 user_id；`src-tauri/src/lib.rs:2974-2985` 登出清除会话但保留本地库；`session.rs:541-554` 清理凭据。ADR-030 与现状一致。Agent Run/提案按账户失效是拟增要求，当前无实现；不应把登出等同已清除本地私人数据。 |
| 写入、同步、提醒 | `Store::create_task/update_task`（`store.rs:1179-1255`）单项业务与 outbox 同事务；`sync.rs:103-239` 推/拉；`core/src/reminder/db.rs:39-83` 和 `src-tauri/src/reminder.rs:234-335` 有既有幂等投递与 wake；`src-tauri/src/lib.rs:978` 等单项命令提交后唤醒。ADR-028/030 的复用方向正确，但 Agent 级批量、回执、审计及恢复尚不存在。 |
| 双重写入 | `Planna.Api/Ai/AiEndpoints.cs:20-21,43-65` 暴露远端 plan apply；`PlanService.cs:67-176` 写 PG 时间块与同步记录。桌面 Agent 目前不存在，所以**当前没有可确认的同一 Agent 操作双写**。当新增本地 Executor 时确有双路径风险；ADR-028 的单次操作固定一个写入权威必须成为代码断言和测试，而不能只靠调用约定。 |
| 结构化输入/审批/幂等 | 既有远端 `PlanService`/`BreakdownService` 有持久草案、版本、token、owner 与 mutation 逻辑；本地现有任务单项版本/outbox 不是 Agent 级批量回执。V2.1 的工具 Schema/Policy/Approval/Undo/Run 恢复是目标，不是现有代码。尤其 `Store::create_task` (`store.rs:1189-1205`) 只在 outbox 中检查 mutation_id；outbox 发送后移除（`sync.rs:140-155`），不可充当长期 Action Receipt。 |
| `/ai/parse` consent | `AiEndpoints.cs:188-213` 对缺失/空 scopes、未知 scopes、不含 `task_drafts` 返回 403，并向 `AiConsentService.GetAsync` 取持久化授权；`AiContracts.cs:6-10` DTO 仍可反序列化 null，但 Handler 明确拒绝。`spec/openapi.yaml:2897-2908` 已将 `allowed_scopes` 标必填且 minItems=1，`tests/contract/test_spec01.py:479-492` 验 schema；`HttpAiConsentSmoke.cs:45-48,74-76,85-89` 有缺/空/撤销回归断言。静态路径正确，数据库 HTTP smoke 本次未运行，故不能写“端到端已验证”。 |
| 三类许可 | V2.1 §7.2/9 区分本地读、云传输、业务写审批；现有 `/ai/consent` 是服务端长期 scope 集合（`AiConsentService.cs:16-26`），尚无本地 Agent 数据域/目的地许可或审批库。现有远端 `/ai/parse` 只接收用户 input/context、不会自行查询本地 SQLite；Gateway 不得把该服务端 consent 当成本地读取授权。 |
| P0/P1 范围 | ADR-029 与 V2.1 §12 限定受限规划合理；但 §2、§14、§20 仍将完整时间块/日程能力列入 P0，见 P1-1。笔记/记忆/主动建议列 P1、自动化/连接器列 P2 与现状匹配。 |

## 2. 问题清单（按严重度）

### P0：AGT-01 上线/真实数据准入条件

**P0-1：新 Gateway 的许可和数据出口边界尚未形成可执行契约。** V2.1 §6.3、§7.2 要求客户端许可与服务端 consent 同时有效，但 §15.3 拟定 `/ai/inference` 尚无输入 Schema、服务端如何区分当前用户输入与本地任务/笔记投影、有效 scope/目的地/保留策略的定义。现有 `AiConsentScopes.Allowed`（`server/src/Planna.Application/Ai/AiConsentContracts.cs:5-11`）只有 `task_drafts/plan_preview/task_notes/calendar_free_slots`，不是本地读取许可；`AiEndpoints.cs:9-22` 的其他既有 AI 路由也没有统一的 consent 检查。当前它们调用规则实现（`Program.cs:114-124`），未见外部模型传输，故这不是已证实的数据外泄。**处理：** AGT-01 先定义 Gateway 允许的结构化最小 payload、认证/服务端 scope 校验、用途/目的地、大小/预算、日志和拒绝行为；既有 breakdown/plan/goal 路由不得仅更换 Provider 就外发任务/目标正文。合成数据 Mock 可先开发；真实数据调用必须有本地发送许可与服务端检查的实际链路和测试。

**P0-2：单写入权威是 ADR，尚无端到端防双写契约。** 远端 apply 见 `AiEndpoints.cs:20-21`/`PlanService.cs:67-176`，拟议本地 Action Executor 见 V2.1 §9.4、ADR-028。必须在本地 Run/Proposal 持久记录 execution_authority=`local`，新桌面 Agent 的工具/IPC 不提供远端 apply 转发，并以测试证明“本地提交→既有 outbox 同步”而非“本地提交+远端 apply”。这是 AGT-04/05 开放写入前的阻断条件，不阻塞 AGT-01 的只读 Gateway 基建。

### P1：须修订或纳入明确工单

**P1-1：P0 规划定义与延期验收冲突。** V2.1 `§2 CAP-04` 仍要求“空闲时段、容量校验、时间块预览”，`§14` 有计划差异卡，`§20` 标“P0 必测”而 T12/T26 已延期；`§12.1`/ADR-029 又明确首发只能做受限排序与可行建议。AGT-06 前需将 CAP-04/验收矩阵拆成受限 P0 与完整规划后续项，并让 `docs/08-AI-CAPABILITIES.md`/`docs/09-AI-ORCHESTRATION.md`/路线图一致，避免将未实现完整排程计为 P0 通过。

**P1-2：同步规范与实现及全局架构文字冲突。** `docs/07-OFFLINE-SYNC.md` §4 要求 pull 变更和 cursor 同事务；实际 `core/src/sync.rs:225-230` 先调用 `Store::apply_pull`（`store.rs:2485-2583` 内 commit）再 `set_cursor_value`（`store.rs:3435-3442` 独立写）。崩溃会重放已应用页，现有版本单调判断可降低重复副作用，但不能称原子游标。`docs/04-ARCHITECTURE.md:40` 又说服务端产生“全局递增 cursor”，与 `AGENTS.md` 和 `docs/21-ADR.md` ADR-006 的每 owner committed revision 冲突。AGT-00.1 报告要求同步修复在 AGT-04 前完成，但 V2.1 §23 和 `docs/19-ROADMAP-BACKLOG.md` 没有独立前置工单；应明确负责人、顺序和注入“应用前/事务中/commit 后响应丢失”故障测试。

**P1-3：单账户术语与服务端数据保留仍有残留矛盾。** V2.1 `§5.1` 仍写“当前本地账户/工作区”，与 ADR-030 不符；`§19.3` 写“服务器只保存必要用量与运行元数据”，与 PG 明文任务/笔记及 V2.1 §0.2 冲突。应改为“Agent 新增运行元数据仅最小保存；既有业务库另按数据保留政策管理”。

**P1-4：AGT-01 计划与已修 consent 状态不同步。** V2.1 §23、`docs/19-ROADMAP-BACKLOG.md:163` 仍把“修复 consent 缺失 scope”列为 AGT-01 待开发；`docs/ai-agent/AGT-00.1-ACCEPTANCE.md` §3/追踪矩阵仍标 P0 缺口，尽管其前言与当前 `AiEndpoints.cs:202-208` 已注明后续修复。应将 AGT-01 改为“在隔离 PG 库运行并维持 T37 回归、验证所有新推理入口默认拒绝”，避免重复改动既有代码。

**P1-5：`/ai/parse` 端到端授权回归未在本环境证实。** `HttpAiParseSmoke.cs:43-49`、`HttpAiConsentSmoke.cs:45-48,74-76,85-89` 有相应断言；本次 `PLANNADB_CONNECTION` 不存在，`server/tests/Planna.MigrationSmoke/Program.cs:7-13` 限定 localhost `planna_test*`，故未运行其 HTTP/PG 路径。AGT-01 的第一个验证门禁应在隔离 PG18 数据库运行该 smoke，不用生产数据。

**P1-6：追踪矩阵尚不足以直接驱动数据/API/IPC 变更。** `AGT-00.1-ACCEPTANCE.md` §4 只按功能域概括，未逐项映射 T01～T38、Tauri 命令 Schema/错误码、SQLite AI 表迁移版本/索引与本地 consent 生命周期，也没有将新 Gateway 端点与具体服务端 scope/供应商失败夹具逐一对应。V2.1 §15/16 为“拟定”，`spec/openapi.yaml` 仅有既有远端路由。AGT-01 需先补 Gateway 契约/JSON Schema、Mock fixtures、测试 ID 与数据分类追踪；AGT-03/04 再补本地 IPC/迁移/Action Receipt 追踪。

### P2：说明质量与非阻塞差异

**P2-1：历史审计文档状态未完全回写。** `AGT-00-AUDIT-AND-ARCHITECTURE.md` 顶部虽说明 ADR 已采纳，§3/§7 仍写“建议/待确认”和“最小下一步确认 ADR”，读者须以 ADR-028～030 为准。

**P2-2：`docs/04-ARCHITECTURE.md:18-28` 的高层图只画桌面→API→远端 AI，新增本地 Agent 只在 §5 文字解释；旧图本身容易被误解为新 Agent 也走服务端执行。** 建议在下一次文档清理时画出本地 Runtime/SQLite/outbox 分支。不会阻断 AGT-01 的 .NET Gateway 实现。

## 3. 基线命令与观察结果

| 命令 | 实际结果 |
|---|---|
| `git branch --show-current`; `git rev-parse HEAD`; `git status --short` | `main`，上述 HEAD，大量脏工作树；未执行清理或提交。 |
| `dotnet --version`; `rustc --version`; `pnpm --version` | 10.0.401；1.95.0；11.15.1。 |
| `cargo test --manifest-path apps/desktop/core/Cargo.toml --quiet` | exit 0；6 组 8+19+14+13+23+12=89 项通过。 |
| `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --quiet` | exit 0；16 项通过。 |
| `dotnet build server/src/Planna.Api/Planna.Api.csproj --no-restore -v quiet` | exit 0；0 警告、0 错误。 |
| `dotnet build server/tests/Planna.MigrationSmoke/Planna.MigrationSmoke.csproj --no-restore -v quiet` | exit 0；0 警告、0 错误。该项目是 console smoke，构建不执行 HTTP/PG 测试。 |
| `python -m unittest tests.contract.test_spec01` | exit 0；38 项通过，覆盖 OpenAPI/JSON Schema 契约，不能代替服务器运行测试。 |
| `pnpm --dir apps/desktop test` | exit 0；27 个文件、225 项通过。 |
| `pnpm --dir apps/desktop build` | exit 0；`vue-tsc -b` 与 Vite 完成（26.73 秒）；Vite 报第三方 Mermaid 注释及 >500 kB chunk 提示。 |
| `Test-Path Env:PLANNADB_CONNECTION` | `False`；未运行 `dotnet run --project server/tests/Planna.MigrationSmoke`，因此 PG18 migration、HTTP consent、Dapper/EF 集成仍未验证。 |

未执行 Tauri 安装包/平台 smoke、真实模型/SSE、通知真机送达、Android/iOS 构建。上述通过结果只证明当前工作树对应测试集通过，不能证明 Agent 功能已存在或完整 P0 验收。

## 4. AGT-01 实施前提与开发边界

1. 保持 ADR-028～030、.NET 10/PG18、既有远端 `/ai` API 和本地 Store/outbox/提醒路径；AGT-01 不引入 Rust 服务端、本地 Runtime/Executor、数据库双写或新 Agent 框架。
2. 首先在隔离 PG18 `planna_test*` 库运行现有 migration smoke，确认 `/ai/parse` 缺/空/未知/撤销 scope 拒绝及有效 scope 成功；若失败先修复。不得把本报告的静态代码判断当作 HTTP 验收。
3. 明确 Gateway 请求/响应 JSON Schema、认证、服务端 scope 与本地发送许可边界、目的地/保留、模型能力、超时/取消、流式事件、预算与费用上限、错误映射及日志脱敏。OpenAPI 与契约/Mock 测试同工单变更。真实私人业务数据不得用于开发测试。
4. 仅在 .NET AI 模块实现 Gateway Provider 抽象、Mock/合成 fixtures 和受控路由。现有规则型解析/拆解/计划服务不自动改接外部 LLM；不接入本地任务读取工具，不开放模型可调用的业务写工具。
5. AGT-01 可用合成输入验证服务端契约；对真实本地任务/笔记的云传输，必须等本地许可与 Context Builder 的可信链路实现，并在发送前及服务端重新校验。未到此门禁，Gateway 保持对私人业务投影的关闭状态。
6. AGT-04 写入前另须解决 P0-2 与 P1-2：固定单写入权威、事务级 Action Executor，以及 pull/cursor 原子修复和故障注入测试。AGT-06 完整排程仍受 ADR-029 约束。

## 5. 判定

**CONDITIONAL PASS：可以开始 AGT-01 的受限基础设施工作。** 非阻塞项为 P1 文档残留、追踪矩阵细化和同步修复（后者必须在 AGT-04 写入前完成）。阻断真实数据模型调用的 P0-1 必须在 Gateway 开放前关闭；阻断本地 Agent 写入的 P0-2 必须在 AGT-04/05 开放前关闭。`/ai/parse` 的源码修复逻辑成立，但 PostgreSQL HTTP 回归仍待隔离库实跑。当前不允许宣称 AGT-01 已通过或 Agent P0 已完成。
