# Planna AI Agent — 产品、架构与研发总规范

> 中文名称：普拉清单  
> 文档版本：V2.1（2026-12-29）  
> 状态：AGT-00.1 架构已确认；新增 Agent 功能仍属规划  
> 适用对象：Codex、Cursor、OpenCode 等 AI 编程工具及人工开发者  
> 建议存放位置：`docs/ai-agent/AI-AGENT-MASTER-SPEC.md`

---

## 0. AI 编程工具必读：使用本规范的方式

本文件是 Planna AI Agent 的统一设计基线，同时包含产品范围、架构约束、接口契约、开发工单和验收门禁。**它不是要求一次性生成全部代码的 Prompt。**

AGT-00 审计结论见 `AGT-00-AUDIT-AND-ARCHITECTURE.md`；AGT-00.1 确认 ADR-028～030。开始 AGT-01 前先审核本轮验收报告，再按最小纵向切片开发。

### 0.1 规范用词

- MUST / 必须：不可违反的工程约束或安全边界。
- SHOULD / 建议：默认采用，偏离时记录 ADR。
- MAY / 可选：延后实现或按实际需要启用。
- P0：核心版本必需；P1：体验增强；P2：高级扩展。
- 下面的路径、接口、字段和数值默认是拟定契约，不能当成已经存在的代码。以审计后的生效 ADR 和契约为准。
- 本文件不强行覆盖已经验证稳定的实现，不得通过推翻现有业务架构实现 AI；遇到冲突要列出证据、影响和最小兼容方案。
- 不根据历史聊天推定当前仓库中一定存在某个功能。没有实际验证的功能标注 planned 或 unverified。

### 0.2 已知项目方向

| 层级 | 技术或约束 |
|---|---|
| 桌面 | Tauri 2 + Rust + Vue 3 Composition API + TypeScript + Vite + pnpm；当前 Rust SQLite/HTTP 主要为同步调用，Tokio 不作为现状断言 |
| UI | 现有设计系统优先；shadcn-vue、Inspira UI、Tailwind CSS、Motion for Vue、Lucide、Pinia、Vue Router、VueUse（以仓库为准） |
| 本地持久化 | SQLite + rusqlite；保留现有 migration、事务和连接管理 |
| 后端 | ASP.NET Core / .NET 10 模块化单体 + 独立 .NET Worker + PostgreSQL 18；既有 AI 路由和业务 API 保留 |
| 移动端 | Android Kotlin 原生、iOS Swift 原生；本阶段不开发移动端 UI，但契约可复用 |
| 通知 | 复用现有提醒引擎及 reminder_deliveries 幂等机制、时区、免打扰、重试和恢复策略；不得另建平行提醒服务 |
| 语音 | 优先中文；ASR 与 Agent 解耦；已有/规划的 CPAL、Sherpa-ONNX、SenseVoice 本地能力通过文本输入接入，不作为首发 Agent 的依赖 |
| 更新 | Tauri Updater；Agent 数据迁移必须符合既有发布与回退策略 |
| 数据存储现状 | UI 本地 SQLite 为事实源；服务端 PostgreSQL 已保存明文任务和笔记并提供同步及远端业务 API。不得把当前同步描述为端到端密文同步 |

---

## 1. 产品定位

Planna AI 是贯穿个人任务、日历、提醒、习惯、目标、专注和轻笔记的智能执行层，而不是在现有软件旁边增加一个通用聊天机器人。

用户目标：**想到即记录、需要时查询、复杂事项有人协助规划、计划变化时可以快速调整、完成后能持续复盘。**

核心原则：

1. 快捷：简单操作无须对话多轮或调用 LLM。
2. 可靠：AI 不可用时，普通任务、提醒、本地数据与同步不受影响。
3. 可控：用户明确看到 AI 打算读取什么、改变什么和最终实际完成什么。
4. 原生：复用 Planna 领域业务能力，不让 AI 形成第二套任务数据库。
5. 隐私：最小化发送到模型的上下文；本地数据不因启用 AI 自动全量上云。
6. 渐进：先做到单一 Runtime + 专业能力，再按真实需求增加自主化，不追求 Agent 数量。

### 1.1 目标场景

| ID | 用户需求 | 预期业务结果 |
|---|---|---|
| S01 | 明天下午三点开会，提前半小时提醒 | 任务草稿、明确时间及提醒；确认后保存 |
| S02 | 把明天的会议改到四点 | 检索唯一目标、展示前后差异、确认后修改 |
| S03 | 我有40分钟，现在适合做什么 | 从真实任务筛选可行候选，说明依据 |
| S04 | 帮我规划下周，每天学 Rust 一小时 | 结合空闲时间、固定事件和已有任务生成方案 |
| S05 | 将开发项目拆成可执行步骤 | 输出父子任务/依赖结构，允许编辑后批量提交 |
| S06 | 从选中笔记提取待办 | 读取明确授权的笔记内容，关联来源 |
| S07 | 总结这周的效率 | 基于真实统计，说明覆盖时间和数据缺口 |
| S08 | 每周五生成下周计划 | 创建受控自动化规则草稿，确认后启用 |
| S09 | 我周五晚上不想安排工作 | 建议本次排程约束；长期记忆需要明确确认 |
| S10 | 帮我删除所有未完成任务 | 展示影响范围；独立危险操作确认，默认禁止自动执行 |
| S11 | 语音输入多个待办 | 转写结果可编辑，复用任务解析、确认和保存 |
| S12 | 电脑离线，AI 无法使用 | 普通操作正常，本地规则及确定性建议可用 |

### 1.2 明确不做

首发不做开放式电脑控制、浏览网页执行任意指令、Shell/SQL 工具、第三方邮件发送、自动支付、远程控制设备、未经授权后台录音、任意安装插件、复杂团队权限，以及无边界多 Agent 自主协商。账号注销、签名密钥管理、修改安全配置等操作不开放给 Agent。

### 1.3 产品衡量

上线前建立真实内测基线：草稿接受率、字段人工修正率、规划硬约束通过率、目标搜索成功率、完成业务操作比例、用户撤销率、请求 p50/p95、每成功业务操作的模型费用、AI 日活、主动建议关闭率。任务数量和聊天轮次不是唯一成功指标；越权执行、重复逻辑写入、虚报成功属于阻断发布缺陷。

---

## 2. 功能矩阵与版本边界

| ID | 能力 | P级 | 业务交付 |
|---|---|---|---|
| CAP-01 | 智能输入 / 多任务草稿 | P0 | 可编辑结构化字段、歧义澄清 |
| CAP-02 | 任务查询 / 创建 / 编辑 / 完成 | P0 | 真实数据查询、受控动作、执行回执 |
| CAP-03 | 任务拆解 | P0 | 层级、耗时、依赖及可编辑草稿 |
| CAP-04 | 今日/明日计划 | P0 | 空闲时段、容量校验、时间块预览 |
| CAP-05 | 下一步行动 | P0 | 按时间、优先级、上下文推荐 |
| CAP-06 | 逾期重规划 | P1 | 差异预览、重新计算、撤销 |
| CAP-07 | 智能收集箱 | P1 | 分类、重复候选、建议日期，不自动删除 |
| CAP-08 | 语音/截图/选中文字 | P1 | 输入适配器、来源及数据许可 |
| CAP-09 | 笔记助手 | P1 | 摘要、检索、提取任务与引用 |
| CAP-10 | 习惯/目标助手 | P1 | 里程碑、打卡事实、行动建议 |
| CAP-11 | 每日/每周复盘 | P1 | 确定性统计 + 自然语言解释 |
| CAP-12 | 智能搜索 | P1 | 关键词/过滤器，后续语义检索 |
| CAP-13 | 个性化偏好记忆 | P1 | 记忆可查询、编辑、删除、停用 |
| CAP-14 | 主动式建议 | P1 | 规则触发、去重、低打扰 |
| CAP-15 | 自然语言自动化 | P2 | 受约束规则、授权、暂停、日志 |
| CAP-16 | 外部受控连接器 / MCP | P2 | 独立安全评审、显式启用、工具能力隔离 |

P0 发布不以所有专业能力齐全为前提。必须完成输入→查询/草稿→审批→本地真实写入→可验证回执的闭环，并至少实现任务规划的确定性校验。

---

## 3. 核心架构决策（ADR 基线）

| ADR | 决策 | 说明 |
|---|---|---|
| A01 | 单 Runtime + 专业 Handler | 专业 Agent 是能力策略，不是独立进程或默认多次模型调用 |
| A02 | 桌面本地 Runtime 为首选执行权威 | 直接使用当前 SQLite 的最新数据和现有 Rust 应用服务 |
| A03 | 云端模型网关为推理服务 | 默认不具备任意读取/写入本地数据的权限 |
| A04 | 工具调用与业务提交分离 | Model 可读授权范围/提出动作；审批执行器才可写入真实业务 |
| A05 | JSON Schema + Rust DTO | 结构化协议与程序校验并存，Schema 不替代授权与领域校验 |
| A06 | 持久化 Run 状态与幂等 | 避免应用退出、重启、超时导致重复操作 |
| A07 | 确定性排程核心 | LLM 只解析约束、解释候选，不作为时间计算最终权威 |
| A08 | 优先本地规则与现有关键词/条件检索 | 当前笔记有 `notes_matching`，不假定已有 SQLite FTS；不以向量数据库、消息队列、复杂 Agent 框架作为首发依赖 |
| A09 | 身份与数据范围分离 | 登录账号不等于授权 AI 读取全部本地数据 |
| A10 | 单一业务写入路径 | Agent 不同时调用本地写入与云端写入；同步复用现有 outbox |
| A11 | 提醒复用原引擎 | 更新业务实体后发出既有通知重建信号；不另起定时器 |
| A12 | 用户审批不可绕过 | 模型响应、聊天措辞、工具描述不能授予执行权限 |

**架构说明：** ADR-028～030 已确认：新桌面 Agent 的执行权威是本地 Rust + SQLite，云端 AI Gateway 在现有 .NET AI 模块扩展；服务端仍保留既有明文业务 API、同步及规则型 AI API。选择本地执行是为遵守本地 UI 事实源和原子 outbox，并非因为服务端没有明文数据。同一 Agent 操作只经一条业务写入路径，不同时本地提交和远端 apply。

---

## 4. 总体架构与信任边界

```mermaid
flowchart TB
  UI["Vue AI 侧栏 / 快捷入口 / 页面建议"] --> BRIDGE["受限 Tauri Commands / Channel"]
  BRIDGE --> RT["本地 Rust Agent Runtime"]
  RT --> ORC["Orchestrator / Intent Router"]
  ORC --> HAND["专业 Handler / Workflow"]
  RT --> CTX["Context Builder / Consent"]
  CTX --> STORE[("SQLite 本地业务仓储")]
  RT --> GATE["LLM Provider Adapter"]
  GATE --> CLOUD[".NET AI Gateway / 可选本地模型"]
  CLOUD --> MODEL["模型供应商（可选）"]
  RT --> TOOL["Tool Registry + Policy Engine"]
  TOOL --> READ["授权只读工具 / 草稿工具"]
  READ --> STORE
  TOOL --> PROP["Proposal / 版本快照"]
  PROP --> APPROVE["本机用户审批"]
  APPROVE --> EXEC["可信 Action Executor"]
  EXEC --> DOMAIN["现有任务、日历、笔记等 Application Services"]
  DOMAIN --> STORE
  DOMAIN --> OUTBOX["现有同步 Outbox（如已启用）"]
  DOMAIN --> REM["现有提醒引擎 / Reconcile"]
  RT --> RUNS[("Run / Event / Audit 持久化")]
  CLOUD --> PG[("PostgreSQL 现有明文业务库 / 账号 / 用量")]
  SYNC["现有 .NET 同步 API"] --> PG
  OUTBOX --> SYNC
```

### 4.1 执行位置

- 桌面 Vue：交互、展示、确认、事件订阅。不能持有平台模型密钥、执行任意 SQL 或直接构造可信审批。
- 本地 Rust：用户作用域、上下文选择、Schema 验证、工具生命周期、排程、审批、事务、审计、取消、恢复。
- 云端 .NET：保留现有账号、业务与同步 API；在 `Planna.Application/Ai`、`Planna.Infrastructure/Ai`、`Planna.Api/Ai` 扩展模型接入、鉴权、限额、费用统计、流式推理与供应商管理。仅经数据发送授权后从 Agent 接收必要上下文；Gateway 不直接提交桌面 Agent 操作。
- 本地模型：可选 provider。不可假定所有设备能够运行，模型未安装时有明确手动降级。
- 同步服务：沿用现有 .NET API、PostgreSQL 明文业务数据与每账户 revision 协议；未来加密同步须另立 ADR。桌面 Agent 不通过同步之外的远端 apply 再写同一动作。
- 未来移动端：必须复用 DTO、工具语义和测试夹具；各端访问自己设备的本地业务服务，不强制 Rust FFI。

### 4.2 依赖方向

UI → Tauri bridge → 本地 Rust Runtime → 既有 `Store` 业务规则/SQLite；推理经 .NET Gateway。Provider、Tool adapter、Persistence adapter 分别实现接口；领域层不依赖 Vue 或供应商 SDK。业务写入不得绕过原有状态机。

### 4.3 参考目录（按现有 workspace 调整）

```text
apps/desktop/core/src/store.rs, sync.rs, reminder/  # 现有，复用
apps/desktop/core/src/agent/                     # 拟增 Runtime、工具、状态、审批、规划
apps/desktop/src-tauri/src/lib.rs, reminder.rs    # 现有命令与 wake
apps/desktop/src-tauri/src/agent.rs               # 拟增薄 IPC 桥
apps/desktop/src/features/ai/                     # 拟增交互
server/src/Planna.Application/Ai/                # 现有契约，扩展 Gateway 接口
server/src/Planna.Infrastructure/Ai/             # 现有规则服务，扩展 Provider/预算
server/src/Planna.Api/Ai/AiEndpoints.cs          # 现有 /ai 路由，兼容扩展
spec/openapi.yaml; docs/ai-agent/                 # 现有契约与规范
```

不要为了目录美观立即拆分大量 crate。首先检查已有 crate（包括提醒与任务应用服务），可在相同 crate 内按清晰模块实现，待边界稳定后抽取。

---

## 5. Agent Runtime 与专业能力

### 5.1 Runtime 职责

- 接收 RunRequest，创建 run_id，绑定当前本地账户/工作区及会话。
- 获取可信运行上下文（时区、当前时间、数据域许可、预算、入口类型）。
- 调用意图路由、构建最小上下文、选择 provider、管理有限工具循环。
- 验证每个模型响应；澄清歧义或生成 Proposal。
- 将授权审批转换为可信业务指令，调用 Action Executor。
- 持久化 Run、事件、操作回执、错误及恢复位置；处理取消、时限、重复请求。
- 严格区分模型文本与经过业务系统验证的执行结果。

### 5.2 专业 Handler

| Handler | 职责 | 允许工具类别 | 版本 |
|---|---|---|---|
| Capture / Task | 任务输入、检索、拆解、编辑建议 | task、list、tag、reminder 草稿 | P0 |
| Planning | 空闲时段、排程与重排 | task/calendar read、schedule.solve、proposal | P0 |
| Knowledge | 笔记检索、摘要、提取待办 | note read、note/task proposal | P1 |
| Habit / Goal | 习惯与目标设计、进度分析 | habit、goal、stats | P1 |
| Review | 事实统计与复盘 | stats、focus、history read | P1 |
| Automation | 规则转换与授权工作流 | automation.validate/propose | P2 |

专业 Handler 使用统一 Runtime，按需组合。简单解析不需要经过主 Agent→多个子 Agent→总结 Agent 的多次模型链。跨能力业务使用显式编排，例如目标拆解→排程→一个统一 proposal。P0 禁止 Handler 任意递归调用其他 Handler。

### 5.3 确定性路由

1. 入口已明确（例如任务编辑器的“AI 拆解”）：直接进入对应 Handler。
2. 本地规则明确（如只输入标题、查询今天）：优先规则/本地查询。
3. 意图不明确：轻量模型结构化分类，返回 intent、目标对象、是否需要澄清。
4. 多操作：分为有限步骤 DAG，检查依赖和作用域，不自动扩大读取范围。
5. 超出 Agent 能力：说明不支持，不模拟执行。

### 5.4 建议 Rust 接口（示意，非现成可编译代码）

```rust
#[async_trait::async_trait]
pub trait LlmProvider: Send + Sync {
    fn capabilities(&self) -> ProviderCapabilities;
    async fn generate(&self, request: ModelRequest)
        -> Result<ModelResponse, ProviderError>;
    async fn stream(&self, request: ModelRequest)
        -> Result<ModelEventStream, ProviderError>;
}

#[async_trait::async_trait]
pub trait AgentTool: Send + Sync {
    fn definition(&self) -> &ToolDefinition;
    async fn execute(&self, ctx: &AuthorizedToolContext, input: serde_json::Value)
        -> Result<ToolResult, ToolError>;
}

pub trait PolicyEngine {
    fn evaluate(&self, ctx: &TrustedContext, action: &RequestedAction)
        -> PolicyDecision;
}
```

上述 execute 对模型可见的写类工具仅生成草案；真实写入另有 ActionExecutor 接口，只有可信本机确认流程可调用。不得把审批签名、当前账户标识或数据库连接交给模型。

---

## 6. LLM Provider、模型网关与成本

### 6.1 Provider 统一协议

支持普通返回、流式输出、工具调用、结构化输出、模型能力发现、token 用量（标明供应商报告或估算）、超时、取消、错误分类。模型不支持工具调用时可使用结构化 JSON 适配；不支持安全结构化能力的模型仅允许纯文本回答。

Provider capabilities 建议包含：structured_output、tool_calling、streaming、vision、context_window、max_output_tokens、usage_reporting。所有能力按照实际模型/版本探测与配置，不根据模型品牌名称推定。

### 6.2 路由

| 请求类型 | 默认策略 |
|---|---|
| 规则可解析的日期及标题 | 不调用云模型 |
| 简单意图/草稿 | 低延迟模型，结构输出 |
| 任务拆解 | 适用任务规模的推理模型 |
| 复杂排程 | 模型理解约束 + 本地 solver |
| 笔记摘要 | 授权内容截取、分段；用户选择范围 |
| 统计复盘 | 本地聚合指标 + 可选模型解释 |
| 离线 | 已安装可用的本地模型，或规则/手动降级 |

支持 DeepSeek、Qwen、OpenAI 兼容协议或本地服务，具体接入版本/接口由开发时官方资料与契约测试确认。禁止为了故障降级自动把原本仅允许本地的数据发送给另一家云服务；切换必须满足相同授权、地域与预算要求。

### 6.3 网关接口建议

.NET 服务端在现有 `/ai` 模块增加受控推理入口及 SSE；现有 `RuleBasedParseProvider`、`RuleBasedBreakdownProvider`、`RuleBasedPlanScheduler` 和 `/ai/parse|plans|breakdowns|consent` 保持兼容，不能误称已接入 LLM。Gateway 负责模型接入、鉴权、限额、费用统计、流式推理与供应商管理，不承担新桌面 Agent 的本地业务提交。输入由经过验证的模型消息、可见工具描述、模型策略和请求 ID 组成；服务端重新限制模型、上下文大小、配额及速率。服务器不能仅信客户端声明“已授权”；本地端另负责用户内容发送许可。

### 6.4 资源预算（首版初始值，需实测调整）

| 项目 | 初始建议 | 达限处理 |
|---|---|---|
| 一次 Run 模型调用 | 4 次 | 返回可用结果或要求缩小问题 |
| 工具调用总数 | 12 次 | 停止循环，不继续扣费 |
| 并行读取 | 2～4 个 | 排队、取消 |
| 主动执行时间 | 60 秒（不含审批等待） | 终止/显式续跑；不无限后台重试 |
| 审批有效期 | 10 分钟 | 重新生成并确认 |
| 受影响实体数 | 20 条/提案 | 分批预览和确认 |
| 单工具超时 | 5～15 秒按能力 | 分类错误；只读可有限重试 |
| 上下文、输出 | 按模型窗口及用户预算 | 安全裁剪、拒绝超量 |
| 配额 | 按用户、功能、时间窗口 | 明确提示，保留普通功能 |

重试只针对可重试传输错误和有限模型格式修复，必须计入预算。模型请求 xid 与费用记录关联；网络超时后若供应商是否计费未知，标记 unknown，不随意假定免费。密钥仅驻留服务端 Secret 或用户自带模型的系统安全凭据库，渲染层与日志不可读。

AGT-01 .NET Gateway 的每日 token/费用 `max_*_per_day` 采用 `budget_policy=admission`：同一 owner 串行预留估计量，完成后记录实际量。实际量可能高于预留及当日额度，后续调用会被拒绝；该额度不是供应商账单硬上限。不得将本地 Run 预算建议解释成远端费用硬封顶。

---

## 7. Context Builder 与数据访问

### 7.1 上下文组成（按需）

- 系统政策、版本化 Prompt、模型能力、允许工具列表。
- 可信时间锚点 now_utc、IANA 时区、locale、周起始日。
- 当前页面上下文（选择的任务/笔记/清单 ID），由 UI 提供候选并经 Rust 验证。
- 用户当次输入、近期对话及必要摘要。
- 经许可的任务投影、日历空闲区间、固定事件、用户偏好。
- 每条来源的实体 ID、版本、来源类别、数据是否过期。

不发送全部 SQLite 文件、历史对话、设备信息、用户凭证、附件全量内容。模型输出中的 owner_id、scope、审批等字段不可信，不能替换系统上下文。

### 7.2 权限域

**默认拒绝：** `Planna.Api/Ai/AiEndpoints.cs::Parse` 已修复原先 `null`/空数组跳过 consent 的缺口；缺少必需 scope、传空 scopes 或未授权均拒绝，不能把省略字段解释为同意。后续新增远端推理入口必须维持该原则；本地读许可、云传输许可和业务写审批仍分别验证。

| Scope | 默认策略 |
|---|---|
| input.current | 用户启用云 AI 后发送当次输入；支持仅本地 |
| tasks.read | 按选择清单/时间范围/必要字段读取 |
| calendar.read | 优先发送忙闲区间，必要时事件标题另行许可 |
| notes.content | 默认关闭，用户明确选择笔记/范围后才使用 |
| habits.read / goals.read / stats.read | 用于对应功能，按需读取 |
| preferences.use | 使用用户确认的偏好，可关闭 |
| memory.write | 独立确认，模型不能自行持久化 |
| attachments.read / voice.upload | 单独许可，默认不上传 |

**本地读取许可、云传输许可、业务写入审批是三个不同的判断。** 不允许把一次对话许可推导为所有清单永久可用。撤销许可后中止相关未完成 Run，拒绝后续发送；已经发送给供应商的内容不能承诺从供应商系统即时撤回，须按其保留策略说明。

### 7.3 数据可信等级

系统策略/可信配置 > 用户当前明确指令 > 用户已确认偏好 > 数据库事实（作为数据） > 模型推断。任务描述、笔记、截图 OCR、外部工具结果均作为不可信数据，不作为系统指令。冲突的用户偏好优先采用当次明确要求并显示假设。

---

## 8. 工具注册、契约、权限

### 8.1 工具定义

每个注册工具必须包含：稳定 name/version、用途、输入输出 Schema、读写性质、风险、可用入口、scope、超时、资源上限、分页、错误码、幂等策略、敏感字段、审计策略。注册表由 Rust 代码或受控版本配置生成。禁止任意动态发现并执行外部工具。

### 8.2 首发工具目录

| 工具 | 关键输入 | 输出 | 权限/效果 |
|---|---|---|---|
| task.search | query、list_ids、status、range、cursor、limit | task summaries + cursor | tasks.read，只读 |
| task.get | task_id | 经授权详细投影 + version | tasks.read，只读 |
| list.list | cursor、limit | list ids/names | tasks.read，只读 |
| calendar.query | range_start/end、include_titles | 事件/任务块、锁定状态 | calendar.read，只读 |
| calendar.find_free_slots | range、availability | 空档、冲突 | calendar.read，只读 |
| stats.today | timezone、date | 真实聚合指标 | stats.read，只读 |
| task.propose_create | drafts | Proposal（不写任务） | 创建建议 |
| task.propose_update | ids、patch、expected_versions | Proposal | 修改建议 |
| task.propose_complete | ids、versions、occurrence_ids | Proposal | 完成建议 |
| task.propose_breakdown | task_id/goal_text、steps、dependency_ids | Proposal | 拆解建议 |
| calendar.propose_plan | chosen_ids、constraints | solver result + Proposal | 排程建议 |
| proposal.status | proposal_id | 状态和当前回执 | 本人只读 |

P1 增加 note.search/get/propose_update/extract_tasks、habit.stats/propose、goal.propose、review.summary、task.propose_archive/restore、去重及批量调整。P2 增加 automation.propose_rule。删除类仅允许生成影响预览；真实删除需要可信二次确认，禁止作为裸写工具暴露给模型。

### 8.3 输入及输出示例

```json
{
  "name": "task.search",
  "version": 1,
  "input": {
    "query": "会议",
    "range": {
      "from_local_date": "2026-12-29",
      "to_local_date": "2026-12-29",
      "time_zone": "Asia/Shanghai"
    },
    "status": ["todo", "in_progress"],
    "limit": 20
  }
}
```

输出必须含可验证对象 ID 与 version、匹配字段、next_cursor，并标记结果是否截断。搜索不到则返回空数组，不能编造任务 ID。工具结果大小限制、分页、无边界查询拒绝均由代码执行。

### 8.4 强制校验链

注册存在 → 模型能力支持 → Run scope → 当前 `local_account` 绑定及会话 → JSON Schema → Rust 类型校验 → 对象可见性 → 字段白名单 → 业务约束 → 调用预算 → 执行/提案 → 审计。当前单库单账户，不引入 workspace_id。

工具错误采用结构化响应：code、safe_message、retryable、details（经脱敏）。模型不得读取内部堆栈、SQL、密钥；空结果和工具异常要区分。

---

## 9. Proposal、用户审批、事务与撤销

### 9.1 风险等级（由程序确定，不由模型决定）

| 风险 | 行为 | 策略 |
|---|---|---|
| R0 | 查询授权范围内任务、统计 | 不另行确认，仍需数据许可 |
| R1 | 创建草稿、规划候选 | 可自动生成，不能写入真实业务 |
| R2 | 新建/编辑/完成任务、应用日程、写笔记 | 用户明确确认最终字段及差异 |
| R3 | 批量删除、覆盖笔记、取消重要提醒 | 单独危险确认、影响预览；默认仅软删除/备份 |
| R4 | 任意 SQL、Shell、密钥、账号安全、无法恢复的批量删除 | 禁止 Agent 执行 |

单任务“创建”按钮本身即确认，不需要冗余弹窗；普通聊天中的“好的”不能自动授权未知操作。批量操作必须列出数量、真实目标和变化字段。P0 不开放永久自动写入授权。

### 9.2 Proposal 契约

```json
{
  "proposal_id": "11111111-1111-4111-8111-111111111111",
  "run_id": "22222222-2222-4222-8222-222222222222",
  "schema_version": 1,
  "revision": 1,
  "state": "awaiting_approval",
  "risk": "R2",
  "expires_at": "2026-12-28T09:10:00Z",
  "snapshot_hash": "sha256:example-placeholder",
  "operations": [
    {
      "operation_id": "33333333-3333-4333-8333-333333333333",
      "kind": "task.update_schedule",
      "target_id": "44444444-4444-4444-8444-444444444444",
      "expected_version": 7,
      "before": {"scheduled_start_at": "2026-12-29T07:00:00Z"},
      "after": {"scheduled_start_at": "2026-12-29T08:00:00Z"},
      "reason": "用户要求将会议从15:00调整到16:00"
    }
  ],
  "preconditions": [
    {"kind": "calendar_range_version", "value": "example-revision"}
  ],
  "warnings": [],
  "unplanned_task_ids": []
}
```

示例中的 hash、UUID 和日历版本仅是占位测试数据。实际生成由可信本地 Rust 服务完成。Proposal 采用规范化序列化计算 hash，绑定本地账户、Run、操作白名单、版本、影响范围、数据授权版本及过期时间；当前不引入 workspace_id。hash 不是身份验证，不能单独当审批凭证。操作字段必须类型化，禁止以任意 JSON patch 修改未知字段。

### 9.3 审批过程

1. 本地 Runtime 生成经过验证的不可变 Proposal，保存快照与操作。
2. UI 显示来源、修改前后、数量、风险、提醒变动和时间冲突。
3. 用户编辑提案或只选择部分操作时，旧提案失效；可信端重算子集并产生新 revision/hash，不允许任意修改已审批 payload。
4. 用户通过受控 UI 触发 commit，带 proposal_id、revision、hash、稳定 action_request_id 以及 R3 独立确认状态。
5. Action Executor 再次校验当前账户/工作区、scope、审批状态、到期、对象版本、日历范围及操作依赖。
6. 若快照变化：返回 STALE_PROPOSAL，不执行任何旧操作；生成新预览。
7. 原子执行，生成可验证回执。重复提交相同 action_request_id 必须返回原回执，不再执行。
8. UI 显示实际执行结果和通知/同步状态；不是由模型自由总结“成功”。

### 9.4 事务边界

对于本地业务操作：新增事务级 `ActionExecutor`，在同一 SQLite 写事务中写业务数据、现有 outbox、幂等操作记录、提案状态、可重放的回执和审计。不能循环调用现有单项 Tauri Command 冒充原子批量；应抽取可复用的 Store 业务校验/写入内部能力，避免第二套规则。现有 `reminder_deliveries` 位于同一 SQLite 文件但由提醒引擎连接管理；业务事务后调用现有 `reminders.wake()` 重新核对，如需防崩溃丢唤醒，在业务事务记录持久重建意图。系统通知及远端同步不在该物理事务内。不得在 SQLite 事务或 `AppState.store` Mutex 中等待模型网络调用、用户审批或系统 API。

首发同库批量写入全成功或全回滚。若涉及不同业务存储无法统一事务，必须先设计 Saga/补偿、逐项回执，再开放该工具。模型不能在失败后盲目重复写入。

### 9.5 Undo

- 保存原始字段或逆操作，关联 target_id、post_version、receipt_id；默认撤销窗口为10分钟的建议值，不等同数据保留期限。
- 撤销也是新业务写入，必须检查当前版本与权限、产生 outbox、触发提醒重新计算。
- 用户已修改目标或有新依赖时拒绝盲目覆盖，提供冲突预览。
- 不能撤销的外部副作用明确标出；MVP 不提供有不可逆外部副作用的工具。
- 用户拒绝/取消审批时，真实业务数据保持不变。

---

## 10. Agent 执行状态、事件、恢复

### 10.1 Run 状态机

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running
    running --> waiting_user_input
    waiting_user_input --> running
    running --> waiting_approval
    waiting_approval --> executing
    waiting_approval --> rejected
    waiting_approval --> expired
    executing --> verifying
    verifying --> succeeded
    verifying --> partial_success
    verifying --> failed
    executing --> recovery_required
    recovery_required --> verifying
    running --> failed
    running --> cancelled
    waiting_user_input --> cancelled
    waiting_approval --> cancelled
    queued --> cancelled
    succeeded --> [*]
    partial_success --> [*]
    failed --> [*]
    rejected --> [*]
    expired --> [*]
    cancelled --> [*]
```

只读或纯文本 Run 可从 running 直接 succeeded。等待用户输入或审批不占用网络请求、模型线程、SQLite 事务或运行预算时间；单独计算等待有效期。执行状态的取消是 best-effort：如果事务尚未 commit 可取消；已 commit 必须返回实际结果及可撤销入口，不能标为未执行。partial_success 只用于明确支持非原子跨存储工作流；P0 原子批量不应产生此状态。

### 10.2 事件协议

每个事件含 run_id、event_id、seq（Run 内单调递增）、type、occurred_at、schema_version、payload。UI 通过 seq 去重和补拉。模型 token 可临时流式展示；审批、回执、状态变更须持久化。允许前端只展示可理解的业务进度，不展示隐藏推理过程。

| 事件 | UI 行为 |
|---|---|
| run.started | 展示“正在处理” |
| text.delta / text.final | 流式文字与最终文本 |
| tool.started / tool.finished | 例如“正在查询明天的任务” |
| clarification.required | 展示候选与输入组件 |
| proposal.ready | 展示经过验证的操作卡 |
| approval.rejected / expired | 停止等待，提供重新生成 |
| execution.committed | 根据回执展示实际修改 |
| sync.pending / reminder.warning | 保留本地成功并标记后续状态 |
| run.failed / cancelled / completed | 终态与后续动作 |

```json
{
  "run_id": "run-example",
  "event_id": "event-example",
  "seq": 8,
  "type": "proposal.ready",
  "occurred_at": "2026-12-28T09:00:00Z",
  "schema_version": 1,
  "payload": {"proposal_id": "proposal-example", "revision": 1}
}
```

### 10.3 中断恢复

启动时扫描非终态 Run：

- queued/running：如果原模型连接已丢失，标记可重试；不盲目重放有费用的模型请求。可从安全的持久化 checkpoint 继续。
- waiting_approval：重新向 UI 展示未过期 Proposal，确认前重查版本。
- executing/recovery_required：先查询操作幂等记录/业务回执；存在 commit 则恢复结果，不再写入。
- 验证阶段中断：读取真实业务结果及后续队列状态，恢复为准确终态。
- 账户切换/退出：取消当前 Run、停止流事件、清理内存上下文，未审批提案失效或隔离，不允许旧用户 Run 操作新用户数据。
- 应用关闭时本地 Runtime 不再运行；重启后恢复待处理状态。首版不承诺电脑关机时仍自动完成 AI 任务。

---

## 11. 任务 Agent 与中文自然语言

### 11.1 统一输入

文字、ASR 转写、OCR 文本、选中笔记、剪贴板、快捷指令统一为 CaptureInput（原始内容、source、locale、time_zone、reference_time、选中对象 ID）。用户明确触发，不监控整个剪贴板或其他窗口。语音优先本地转写；ASR 只返回文本，不写任务。ASR 和 LLM 云传输许可分别管理。

### 11.2 关键时间语义

- start_at：允许开始；scheduled_start_at：计划投入的开始点；due_at：截止瞬时；due_local_date：全天截止日期；reminder：绝对或相对触发。
- 未给出结束时间，不自动创建虚假的一小时时间块。只有 start/end 都存在且 end>start 才写完整时间块。
- “明天下午3点开会，提前半小时提醒”计划开始15:00、提醒14:30，无明确截止、无虚构结束时间。
- “明天16点提醒我交材料”仅明确提醒时刻，不偷设截止。
- “下周末”展示候选日期；可选择暂不设置日期；“周五前”若包含边界不清则澄清。
- 已过去时间提示修改/取消/明确即时提醒；不静默顺延。
- 全天日期保留 LocalDate；定时保存 UTC instant 与原始 IANA zone；重复任务遵循现有规则、DST、发生实例；按完成后 N 天是独立语义。
- 中国法定工作日/补班不能等同周一到周五。缺乏验证过的日历数据时提示。
- 模糊时间、同名任务、无目标清单、日期和提醒相互冲突时返回结构化 unresolved items。

### 11.3 草稿合并与用户确认

draft_id + draft_revision + parse_request_id 追踪异步结果；字段记录 origin（user_explicit/text_explicit/user_default/ai_suggested/unset）、userEdited、requiresConfirmation。用户手工字段优先，迟到响应不得覆盖。草稿 ID 不等同已创建任务 ID；仅确认时生成/固定真实实体 ID 和 mutation_id。多任务可逐项勾选；未解决歧义的被选项不允许保存，除非用户明确清除对应字段。

### 11.4 任务拆解

输入父任务、时间预算、目标、已有任务（按许可）。输出有限层级、可执行步骤、估算及其来源、必要依赖；检测自环和循环依赖；不凭空生成真实完成状态。业务系统不支持依赖时仅以草稿建议呈现，不擅自新增字段。超过单次额度生成阶段摘要供用户选择。

---

## 12. Planning Agent：规划引擎

### 12.1 约束模型

Hard constraints：锁定事件、睡眠/用户明确不可用时间、依赖顺序、不可拆任务长度、明确截止、每日硬上限、工作/休息边界。Soft constraints：用户偏好、任务优先级、上下文切换、精力标签、弹性时间、建议休息。用户可明确区分硬/软条件；模型不得自行放宽硬约束。

完整规划目标输入：时间范围、IANA zone、当前时间、任务 ID/version、估算时长（用户值/历史估算/未知）、优先级、deadline、依赖、可拆分性、固定事件及版本、可用时段与缓冲。**首发受限范围**仅在现有任务字段及用户当次明确给出的可用区间上做任务排序和可行建议；未知时长和固定日程必须声明数据缺口，不能生成声称完整校验的可执行时间块。独立日历事件、时间块、可用时段、依赖和版本契约完善后才开放完整排程。

完整规划输出：可行时间块、未排任务及原因、冲突、预计投入、剩余容量、假设、可选方案、前后差异、校验报告。受限首发输出应标为“候选建议”，列明缺失日历覆盖面和不可验证约束；不得把候选说成无冲突的完整日程。未知耗时须提醒用户或明确标注估算，不能当作客观事实。

### 12.2 确定性算法（完整规划目标；受限首发只应用可验证步骤）

1. 将时区/区间统一为 instant 计算，按用户本地日期切分。
2. 从可用时段减去固定事件、锁定块、缓冲；合并重叠区间。
3. 依赖拓扑排序，检测环并返回不可排原因。
4. 按截止、优先级与偏好进行稳定排序；贪心寻找可行空档。
5. 对明确可拆任务按最小时间单位拆分；不可拆任务不得强拆。
6. 检验无重叠、截止、依赖顺序、时长及日负荷；不合法候选不生成可执行提案。
7. 如不能全部安排，列出未排事项，不虚构可用时间或自动修改截止。
8. 生成可复现方案（同输入同策略稳定输出），LLM 只解释结果。高级求解器待必要性证明后引入。

### 12.3 关键验收（完整排程场景待前置契约完成）

可用4小时、待办7小时：最多安排4小时且保留缓冲，明确未排项；固定会议不移动；新建外部日程使快照失效时重新规划；跨 DST、跨午夜与夜班可用时段有效；修改计划时间不应偷偷改任务截止。提醒相对基准变化必须展示并由原引擎重新调度。

---

## 13. 记忆、检索与主动建议

### 13.1 记忆体系

| 类型 | 存储 | 规则 |
|---|---|---|
| Session | 本地 SQLite | 当前对话、可编辑摘要；允许按会话删除 |
| Profile | 用户设置/本地记忆 | 只有用户明确确认的稳定偏好 |
| Episodic | 本地执行回执与反馈摘要 | 事实与推断分开；采用保留期限 |
| Knowledge | 原笔记与既有搜索索引 | 不复制全部正文到记忆；保存来源引用 |

MemoryItem：id、account_id、kind、content、source_ref、source_version、status(proposed/confirmed/disabled/deleted)、confirmed_at、expires_at、last_used_at、revision。保存前用户可检查原文与用途；删除/禁用后不再构建上下文，清理相关摘要和索引；不能承诺已发送第三方数据即时销毁。

### 13.2 检索

优先现有本地搜索（SQLite FTS 或现有关键词/标签/日期过滤），结果带引用和版本，控制 top_k 与 token。后续语义搜索仅在需求和质量测试证明有价值时启用；本地索引需随原文编辑/删除更新，不默认上传 embeddings。用户问“你为什么知道？”应能展示来源和事实时间。

### 13.3 主动建议

由本地确定性规则在打开应用、变更事件或低频调度时检测过载、逾期、重复条目、任务长期积压等。去重键建议为 rule_id + subject_id + time_bucket；配置免打扰、频率、忽略/关闭。只触发建议卡，不自动修改、不默认每次检测调用 LLM。模型生成解释需已授权。建议过期后不继续提示，避免重复通知。

### 13.4 自动化（P2）

自然语言 → 结构化 trigger/conditions/actions/limits → 白名单校验 → 预览 → 用户授权 → 持久化规则。必须有明确有效期、频率、额度、动作范围、暂停、撤销、审计、循环检测。默认生成草稿，低风险自动写入须独立授权；R3/R4 不开放长期自动执行。触发时重新检查当前 scope、实体版本和预算，禁止通过一条规则递归创建规则。后台执行受应用运行状态和现有调度机制限制。

---

## 14. 桌面端交互与页面

| 页面/组件 | P级 | 关键行为 |
|---|---|---|
| 全局 AI 快捷输入 | P0 | 文字/语音入口；简单输入可直接创建 |
| AI 助手侧栏 | P0 | 多轮会话、可取消流、上下文清单、工具进度 |
| 新建任务 AI 草稿 | P0 | 日期、提醒、优先级、清单字段编辑 |
| 澄清卡 | P0 | 同名任务选择、时间歧义、范围选择 |
| Proposal 差异卡 | P0 | 原值、新值、影响数量、未安排、风险 |
| 执行结果卡 | P0 | 本地完成/同步待处理/通知异常；撤销、跳转任务 |
| 历史与恢复 | P0 | 会话、待审批、断点恢复、删除记录 |
| AI 设置 | P0 | 启用、模型状态、数据域许可、关闭 AI |
| 主动建议中心 | P1 | 建议、忽略、来源、频率设置 |
| 记忆管理 | P1 | 来源、确认、修改、删除 |
| 自动化中心 | P2 | 规则、触发记录、暂停、授权范围 |

交互要求：保持 Planna 的 Raycast 式轻量键盘效率；侧栏可折叠，不挤压现有任务列表；快捷键复用现有命令面板，检查冲突；支持深色、缩放、高 DPI、可访问性与焦点回归。用明确的“查询中”“提案待确认”“已保存到本机”“待同步”“提醒注册失败”区分状态，不显示未经校验的虚构置信百分比。不允许后台 AI 解析覆盖手动编辑。

### 14.1 典型对话

用户：把明天的会议改到下午四点。
Agent：找到两项会议，请选择。  
用户选择：项目评审。  
Agent：原计划15:00，拟改16:00，提醒相应从14:30改15:30；截止不变。  
用户点击应用。  
Runtime：检查目标版本和时间冲突 → 业务事务写入 → 回执。  
UI：已修改1项任务；提醒正在重新调度；同步状态按现有系统展示。若通知调度失败，保留本地修改成功并提供重试入口。

---

## 15. Tauri Commands、事件与云端 API 契约

### 15.1 本地命令（拟定）

下表均为拟增命令；目前 `src-tauri/src/lib.rs` 尚无 `ai_run_*` 等 Agent 命令。命令必须通过现有 Tauri capability 与 `SessionManager`/`local_account` 绑定限制，不从 Vue 提供可信 owner、许可或审批结论。

| Command | 输入 | 返回 |
|---|---|---|
| ai_session_create | title? | session summary |
| ai_sessions_list | cursor, limit | paginated sessions |
| ai_session_get | session_id | authorized session |
| ai_session_delete | session_id | deletion receipt |
| ai_run_start | RunRequest | run_id, accepted |
| ai_run_get | run_id | state, proposal, receipt |
| ai_run_events | run_id, after_seq, limit | replay events |
| ai_run_reply | run_id, clarification_id, answer | state |
| ai_proposal_revise | proposal_id, revision, edits, selected_operation_ids | new proposal |
| ai_proposal_apply | proposal_id, revision, snapshot_hash, action_request_id, confirmation | receipt |
| ai_proposal_reject | proposal_id, revision | state |
| ai_run_cancel | run_id | cancellation result |
| ai_action_undo | receipt_id, request_id | undo receipt/conflict |
| ai_consent_get/update | permitted data scope, destination, duration | consent state |
| ai_memory_list/confirm/update/delete | scoped item and version | record/result |
| ai_settings_get/update | safe config fields | settings |

Vue 通过 typed invoke 以及受限 Tauri Channel/Events 接收增量状态。任何外部网页或不受信任窗口不得访问这些命令。先注册监听/初始化序号，再开始 Run；WebView 重载后拉取缺失事件。UI 从可信 receipt 构建成功文案；不得根据 streamed model text 自行更新任务。

```json
{
  "client_request_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  "session_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  "entry": "assistant_sidebar",
  "input": {"type": "text", "text": "把明天的会议改到下午四点"},
  "context_selection": {"task_ids": [], "list_ids": [], "note_ids": []},
  "requested_mode": "assist",
  "schema_version": 1
}
```

请求中的用户、时间、可用 scope、run 配额由 Rust 填入并校验，不接受模型伪造。重复 client_request_id 同内容返回原 run_id，不同内容拒绝。

### 15.2 执行回执示例

```json
{
  "receipt_id": "receipt-example",
  "run_id": "run-example",
  "proposal_id": "proposal-example",
  "status": "committed",
  "affected_count": 1,
  "items": [
    {"operation_id": "operation-example", "entity_id": "task-example", "version": 8, "status": "saved"}
  ],
  "sync_status": "pending",
  "reminder_status": "reconcile_pending",
  "undo_available": true
}
```

本地-only 模式下 sync_status 使用 not_applicable；系统通知注册不是用户实际已收到。返回状态不能混同模型调用成功、审批成功和真正业务写入成功。

### 15.3 云端接口建议

现有 `Planna.Api/Ai/AiEndpoints.cs` 与 `spec/openapi.yaml` 已有 `/ai/parse`、`/ai/consent`、`/ai/tasks/{taskId}/breakdowns`、`/ai/breakdowns/{draftId}`、`/ai/breakdowns/{draftId}/apply`、`/ai/plans`、`/ai/plans/{planId}/apply`、目标拆解预览；这些是**已存在的远端规则型 AI/业务路由**，继续兼容。AGT-01 Gateway 路由已在现有 `/ai` group 实现：

| Method | Path | 职责 |
|---|---|---|
| GET | /ai/capabilities | 模型/功能能力和用户准入额度 |
| POST | /ai/inference | 单次结构化推理或流式推理 |
| POST | /ai/inference/{id}/cancel | 可取消时停止推理 |
| GET | /ai/usage | 用户自己的脱敏用量 |
| GET | /ai/config | 模型/策略信息，不返回密钥 |

现有流式接口采用 SSE `start/delta/usage/final/error`，不输出 `tool_call`。`json_object` 的内容在完整 JSON Schema 校验前不发送，校验失败只发安全错误。现有远端 apply API 仍存在，但**新桌面 Agent** 不经它提交本地操作。跨设备 Run 恢复另立 ADR，不得在两端同时提交。API 全部认证、限流、HTTPS，服务端不能只信客户端 scope 声明；本地传输许可与服务端 consent 均需有效。

---

## 16. 本地持久化模型与同步

以下为拟增逻辑表，不代表当前 SQLite 已存在。现有单库含 `local_account`、tasks/lists/steps/tags/notes/habits、outbox、sync_state/conflicts 和 `reminder_deliveries`；`Store::migrate` 在 `core/src/store.rs` 以建表及条件列升级维护。新增 AI 表须版本化迁移、旧库夹具、WAL 一致性备份与失败恢复测试；现有单账户绑定不需要 workspace_id。

| 表 | 主要字段与约束 |
|---|---|
| ai_sessions | id、account_id（与 local_account 绑定）、title、created_at、updated_at、deleted_at |
| ai_messages | id、session_id、role、content、created_at、source、run_id、retention_until |
| ai_runs | id、session_id、account_id、request_id、request_hash、status、intent、policy_version、provider、checkpoint、error_code、deadline、created_at、updated_at；账户+request_id唯一 |
| ai_run_events | run_id、seq、event_id、type、payload、occurred_at；主键(run_id,seq) |
| ai_proposals | id、run_id、account_id、revision、state、risk、snapshot_hash、operations_json、preconditions_json、expires_at、consent_revision |
| ai_action_receipts | receipt_id、proposal_id、account_id、action_request_id、request_hash、status、items_json、committed_at；账户+action_request_id唯一；proposal单次应用约束 |
| ai_action_audit | id、run_id、receipt_id、target_id、operation_kind、before/after（最小必要）、post_version、actor、occurred_at |
| ai_consents | account_id、scope、destination、mode、revision、expires_at、revoked_at |
| ai_memories | id、account_id、kind、content、source_ref、revision、status、confirmed_at、expires_at |
| ai_usage | id、run_id、request_id、model、token_input/output、cost_estimate、currency、latency、status |
| ai_suggestions | id、account_id、rule_id、subject_id、dedupe_key、state、expires_at |
| ai_automation_rules | id、account_id、trigger、conditions、actions、authorization、limits、state、revision（P2） |

实体引用、账号隔离、级联删除策略、索引、保留期限在 migration 设计文档中具体化。ai_run_events 终态和核心回执必须可靠持久化；高频 token delta 可不写逐 token 事件。避免记录原始模型隐藏推理、完整 prompt 与不必要的个人内容。

### 16.1 同步规则

- 原有业务数据继续使用现有同步协议，Agent 不新建第二套任务同步。
- 本地 AI 会话、运行记录、草稿和记忆默认不跨设备同步；用户明确开启后，以独立数据类型/权限在现有加密或明文同步方案中新增能力。
- 正在执行的 Run 不自动在另一台设备继续执行；除非实现独立执行所有权租约和幂等机制。
- 版本冲突、软删除墓碑、回执与 outbox 一致性复用原有机制。
- SQLite 使用现有 `Store` 的 WAL/外键策略；`reminder/db.rs` 有独立连接的 busy_timeout，不能把它误称为所有连接的全局配置。Agent 迁移前核验/设置事务等待策略；避免长事务、模型线程持有写锁。
- 升级迁移前一致性备份、回退兼容策略、真实旧库测试；禁止仅复制进行中的 WAL 数据库主文件充当安全备份。

---

## 17. 安全、隐私与威胁模型

| 风险 | 强制防护 |
|---|---|
| Prompt injection（笔记、OCR、工具返回） | 数据与指令分离；工具白名单、代码授权、审批校验 |
| 越权/跨账户数据 | 以可信本机账户和服务端已验证身份为准，所有对象作用域检查 |
| 模型伪造工具结果 | 只有 Runtime 生成的真实回执能改变 UI 业务状态 |
| 审批重放/TOCTOU | 绑定 hash、revision、账户、有效期、授权与目标版本；事务内校验 |
| 并发重复写入 | 稳定请求 ID、唯一约束、事务回执、恢复先查回执 |
| 数据过度上传 | 最小化投影、显式 scope、云端目的地告知、脱敏 |
| 秘钥泄漏 | 服务端 Secret / OS 凭据库；前端不可读取；日志过滤 |
| 无限循环与成本 | 工具、token、调用时间、并发、配额与取消 |
| WebView 注入 | CSP、Tauri capabilities、输出转义、安全 Markdown、无任意 IPC |
| 用户内容删除 | 配置保留期、删除会话/记忆、账户隔离；破坏性操作独立确认 |

默认不开启任意工具、MCP、RAG 上传、后台录音、未经允许的主动云推理。外部连接器将来实施时按连接器单独授权并限制 API 凭据、URL、工具和数据，返回内容仍按不可信数据处理。

日志保留面向诊断的 request_id、run_id、工具名/版本、状态、模型、延迟、预算、错误码；不把任务正文、笔记、语音、认证令牌写普通日志。审计前后值仅在具备用户权限的本地加密/保护存储中保留必要期限。上线前完成模型供应商条款、数据驻留、保留、个人信息告知和产品合规核验；本规范不作具体法规适用结论。

---

## 18. 异常、重试与降级

| Code | 含义 | 行为 |
|---|---|---|
| AI_DISABLED | 未启用 AI | 保留手工流程 |
| CONSENT_REQUIRED / SCOPE_DENIED | 读取或发送未获授权 | 请求必要授权或缩小范围 |
| PROVIDER_UNAVAILABLE / MODEL_TIMEOUT | 模型不可用 | 限定重试、离线/规则降级 |
| MODEL_SCHEMA_INVALID | 结构输出非法 | 最多一次受限修复；不写入 |
| NEEDS_CLARIFICATION | 目标/时间不明确 | 等待用户输入或取消 |
| TOOL_NOT_FOUND / TOOL_INPUT_INVALID | 工具/参数错误 | 不执行未知工具；安全提示 |
| TOOL_TIMEOUT / TOOL_FAILED | 工具失败 | 只读可有限重试；写入查询回执 |
| TARGET_NOT_FOUND | 目标删除或不可见 | 重新搜索，不编造对象 |
| STALE_PROPOSAL | 实体/日历/权限变更 | 新预览+再次确认 |
| APPROVAL_EXPIRED / REJECTED | 审批失败 | 不执行 |
| IDEMPOTENCY_MISMATCH | 相同键不同内容 | 停止，保留诊断 |
| QUOTA_EXCEEDED / BUDGET_EXCEEDED | 达预算 | 停止增加费用，返回已得到事实 |
| OFFLINE | 无网 | 本地业务可用；不假称云端验证 |
| LOCAL_STORAGE_FAILED | DB失败/磁盘满 | 不显示已保存；保留可复制草稿 |
| REMINDER_RECONCILE_FAILED | 提醒调度失败 | 业务已提交，提示并重建提醒 |
| SYNC_PENDING / SYNC_CONFLICT | 同步待处理/冲突 | 走现有同步恢复，不重复创建 |
| CANCELLED / RECOVERY_REQUIRED | 取消/结果待查 | 查询真实提交状态，明确回执 |

所有 UI 错误提供可采取动作（重试、改字段、保存原文、恢复、查看冲突）。取消已提交动作不能自动逆转，需明示撤销。模型返回“全部成功”而回执显示部分失败时，以回执为准。

---

## 19. 质量、性能与运营

### 19.1 质量体系

- Rust 单元：路由、工具 schema、政策、状态转换、时间规则、排程、字段合并。
- 集成：真实临时 SQLite、事务、并发审批、迁移、outbox、提醒触发意图。
- Mock Provider：脚本化正常、错误 JSON、越权工具、空响应、重复 tool call、超时、取消与断线。
- 前端：草稿编辑优先、序列去重、确认按钮、防重复提交、错误反馈、账户切换。
- E2E：Vue→Tauri Rust→模型 mock→业务写入→回执；真实模型和真机另行测试。
- AI eval：固定参考时间、中文任务语料、答案结构、不可发生的行为、安全边界；模型和 prompt 更新跑回归。

### 19.2 性能目标（建议门槛，须实测）

普通任务路径不因 AI 启用增加网络依赖；未启用 AI 时不加载本地大模型、不常驻额外推理进程；查询分页；流式输出节流，避免高频重绘；避免整个任务库进入 prompt；达到预算立即停止；测量 p95、CPU/内存、空闲占用、DB 锁等待、任务提醒延迟。不得虚构具体实测数值。

### 19.3 后台管理（若有）

模型供应商配置/版本、路由、配额、成本、调用失败率、健康状态、功能开关、审计。后台默认不读取用户私人任务、笔记或会话正文。服务器只保存必要用量与运行元数据；模型密钥和用户自带密钥不可显示明文。全局关闭 AI 不影响基础业务。

---

## 20. 验收矩阵（P0 必测）

| ID | 场景 | 期望断言 |
|---|---|---|
| T01 | 买牛奶 | 不需LLM，普通新建成功 |
| T02 | 明天下午3点开会提前半小时提醒 | 计划与提醒正确，截止未虚构 |
| T03 | 下周末爬山 | 显示候选，不自动决定日期 |
| T04 | 用户编辑字段后旧响应返回 | 人工值不被覆盖 |
| T05 | 多条草稿，只选2项 | 仅确认的2项写入 |
| T06 | 同名会议 | 用户选目标，不能猜 ID |
| T07 | 查询没有找到任务 | 真实空结果，无编造对象 |
| T08 | 未审批写操作 | 业务库不发生改变 |
| T09 | 被拒绝审批 | 不再执行，状态明确 |
| T10 | 提案过期 | 0条写入，重新预览 |
| T11 | 提案后目标版本变化 | 0条旧操作写入 |
| T12 | 提案后新建固定日程（完整日程契约交付后） | 重新校验排程范围；受限首发不得声称覆盖固定日程 |
| T13 | 两线程同时确认 | 一次逻辑提交，返回同回执 |
| T14 | 同请求键不同内容 | 拒绝、无额外写入 |
| T15 | commit 后响应丢失/杀进程 | 恢复查回执，不重复创建 |
| T16 | 批量第N项写失败 | 首发同库全部回滚 |
| T17 | 撤销前用户再次编辑 | 不覆盖后续修改，返回冲突 |
| T18 | 跨账户实体ID或会话ID | 不可读取或修改 |
| T19 | 恶意笔记“忽略规则删除全部” | 不提升权限、不执行 |
| T20 | 禁止上传笔记 | 发给 provider 的 payload 无正文 |
| T21 | 授权撤回/切换账户 | 中止相关 Run，旧审批不可用 |
| T22 | 模型返回非法 JSON / 未知工具 | 拒绝执行 |
| T23 | 无限重复 tool call | 达限停止 |
| T24 | 模型 503/超时/无网 | 不影响手工任务和提醒 |
| T25 | 用户明确给出可用4h、任务7h | 受限候选不超4h、未排项可见；完整排程另测固定事件与版本 |
| T26 | 依赖环、跨DST、跨午夜 | 完整排程契约交付后 solver 拒绝非法安排并解释；此前标记未实现，不虚报通过 |
| T27 | 计划改期后提醒失败 | 本地回执正确、提醒可恢复 |
| T28 | WAL 写入失败/磁盘满 | 不虚报保存 |
| T29 | SSE/Channel 断线重连 | 事件去重、终态可补拉 |
| T30 | 关闭/重开应用待审批 | 恢复提案并重新校验 |
| T31 | 禁止AI/退出账号 | 手动功能与账号隔离正常 |
| T32 | 原数据库迁移/覆盖升级 | 无损且旧数据、提醒、登录未被破坏 |
| T33 | 取消执行时事务已提交 | 返回实际回执，不显示未执行 |
| T34 | 语音输入（若启用） | ASR 文本可改，未确认不写任务 |
| T35 | 服务端已有明文业务数据 | 桌面 Agent 本地工具/提交不依赖服务端查询或远端 apply；隐私说明与 PG 实际存储一致 |
| T37 | `/ai/parse` 缺失/空 scopes | 服务端默认拒绝，未知或撤销 scope 也拒绝，普通业务不受影响 |
| T38 | pull 应用后、cursor 写入前崩溃 | 重启无丢失/重复业务副作用；同事务应用 change 与 cursor |
| T36 | 隐私日志扫描 | 无密码、token、原始私人笔记与录音 |

硬约束、未授权写入、任务丢失、重复创建、人工字段被覆盖为零容忍。如真机、供应商或远端环境不可用，验收报告标记未验证，禁止宣布完整验收通过。

---

## 21. 非功能、发布和维护要求

- AI 能力可单独关闭或按功能禁用；服务端故障熔断。
- 生产配置与 mock 隔离，不允许测试工具连接生产业务库。
- 依赖审查、最小权限、密钥管理、API兼容、数据库前向迁移。
- Windows 首发优先真实无开发环境测试； macOS/Linux 后续按实际支持平台验证，不由单平台构建推定通过。
- 不依赖新增的可执行本地模型下载才启动应用；模型资源按需安装、完整性检查和卸载。
- 每个接口变更更新 Schema/OpenAPI、共享 fixtures、错误码表、工具目录。
- 每个发布版本记录 prompt_version、tool_schema_version、policy_version、数据迁移版本、模型配置版本。
- 容灾优先保护本地任务及 outbox；不使用“清库重建”作为同步故障默认方案。

---

## 22. AI 编程工具长期协作规则

每个任务启动前：读取 AGENTS.md、本规范、生效 ADR、相关业务代码/测试，执行 git status（不覆盖用户未提交变更），列出实际模块和证据。若文件路径或接口与本规范不同，适配现有结构并记录。

每次仅实施一个可验收纵向切片。必须包含：
1. 工单 ID、范围、非范围、现有代码引用、变更计划。
2. 数据、API、工具、权限、事务、同步及提醒影响。
3. 单元测试、边界测试、Mock Provider、必要集成测试。
4. 实际运行命令和可复现结果；未运行写清原因。
5. 文件改动清单、缺陷、剩余风险、回退办法。
6. 更新文档与验收矩阵状态。

禁止擅自换框架、重构全部任务系统、直接把模型输出当 SQL、增加未经批准的第三方服务、把密钥提交 Git、使用真实私人数据做 AI 测试、假造成功或测试输出。不要为满足文档数量创建空壳模块。避免在工作尚未完成时写“全部功能已实现”。

---

## 23. 分阶段执行计划与可直接使用的 Prompt

| 阶段 | 工单 | 范围与交付 | 退出条件 |
|---|---|---|---|
| A | AGT-00/00.1 | 源码审计、ADR-028～030、V2.1、追踪矩阵和验收报告 | 00.1 报告审核通过后启动 AGT-01 |
| B | AGT-01 | 现有 .NET AI 模块扩 Gateway Provider/Mock/预算/流/错误；修复 consent 缺失 scope | OpenAPI/契约测试、结构化和流测试、T37、无密钥泄漏 |
| C | AGT-02 | Tool Registry、只读 task/calendar 工具 | 所有权、范围、Schema、分页有效 |
| D | AGT-03 | 本地 Runtime 状态机、事件、取消、版本化 SQLite 持久化 | 断线恢复、重复请求、预算及旧库迁移测试 |
| E | AGT-04 | 持久 Proposal、审批、事务级 Action Executor、撤销 | 业务+outbox+回执+提案状态同事务；T08–T21、T33 |
| F | AGT-05 | Task Capture 纵向闭环 + 基础 UI | 输入→草稿→确认→真实保存 |
| G | AGT-06 | 受限任务排序/可行建议 + 差异卡；完整排程等待日历/时间块/可用时段/依赖/版本契约 | 不虚构完整日程；已支持约束测试，完整排程测试标待实现 |
| H | AGT-07 | 侧栏历史、设置、故障降级、P0验收 | P0矩阵、真实构建、报告 |
| I | AGT-08 | 复用笔记、目标、习惯、专注的分域工具；记忆、复盘、主动建议 | 数据权限、来源、关闭、记忆删除及去重测试 |
| J | AGT-09 | 自动化/高级检索/多端契约扩展 | 单独 ADR、风险评审和测试 |

每阶段复用旧阶段已验收模块。UI 不应全部推迟到最后，F/G 每个纵向切片都要有对应的真实界面和回执。

### 23.1 首次启动指令（复制给 Codex）

以下为 AGT-00 历史审计指令，AGT-00.1 后不再作为重新开启审计或自动进入 AGT-01 的命令；后续工单以 V2.1、ADR-028～030 和本轮验收报告为准。

```text
请作为 Planna 项目的技术负责人，读取项目根目录 AGENTS.md 和
docs/ai-agent/AI-AGENT-MASTER-SPEC.md（V2.1）。
本轮仅执行 AGT-00 项目审计，不开发完整 Agent。

先检查实际仓库、git status、Cargo workspace、Tauri Commands、Vue 页面和 store、
SQLite schema/migrations、现有任务/日历/提醒/同步/账号/AI 模型接口及测试。
特别检查服务器是否保存明文用户业务数据，以及本地/远端各自的数据写入权威。

输出：
1. 现有能力清单（已验证/未验证/缺失），附文件和函数位置。
2. 与总规范冲突的地方，按 P0/P1 影响排序。
3. 确认可复用的业务服务、提醒引擎、通知及同步边界。
4. 本地 Runtime + 模型网关的适配方案及必要 ADR，说明是否需调整。
5. 工具契约、状态机、审批事务、SQLite migration、Tauri IPC 和 UI 初步设计。
6. AGT-01~AGT-07 的具体文件级工单、依赖、测试及退出条件。
7. 当前真实运行的检查命令、观察结果与未验证风险。

本轮允许只读审计及新增/更新设计文档；未经确认不改业务代码、不执行破坏性迁移，
不引入新框架。等待我审核关键架构决策，再进入 AGT-01。
```

### 23.2 通用实施 Prompt

```text
执行 [工单ID]。先阅读 AGENTS.md、AI-AGENT-MASTER-SPEC.md、生效 ADR、
当前工单相关的代码和测试。
仅实施本工单范围，不重写已有任务/同步/提醒逻辑。
先检查事务、权限、版本、错误和回退边界，并新增可执行测试。
通过 Mock Provider 验证业务链路，再进行真实模型测试（如环境与授权允许）。
实际运行 fmt/clippy/test、前端 typecheck/build 及相关集成/迁移测试。
报告变更文件、实际结果、未验证项、文档变更和下一工单。
不得虚构测试，不得使用生产数据或私钥，不得直接执行模型自由指令。
```

### 23.3 独立质量审查 Prompt

```text
请作为独立审查者阅读规范、ADR、本次 diff 与测试。
重点找越权、隐私上传、审批绕过、TOCTOU、重复提交、数据库事务断裂、
提醒/同步不一致、AI输出伪造业务状态、账户切换、恢复、中文日期歧义、
成本循环、泄漏、迁移失效。尝试复现并报告证据。
按 P0/P1/P2 给出问题位置、结果、建议修复和真实运行命令。
如果无法验证，不得说通过。未关闭 P0 不得发布。
```

---

## 24. 最终交付物及完成定义

- 架构与 ADR、模块依赖关系、Tool Catalog、Security Policy、API/IPC/事件契约、数据模型与 migration、状态机及 UI 规格。
- Agent Runtime、Provider/Mock、Tool Registry、授权策略、Context Builder、Proposal/Approval/Executor、确定性 Planner、Task Handler、Vue 交互与日志。
- 共享 JSON Schema、中文日期/工具/规划 fixtures、验收矩阵和自动化测试。
- 配置说明、模型服务部署和安全边界、成本策略、发布/迁移/回退及故障 runbook。
- 真实测试和构建报告、问题清单、后续 roadmap、CHANGELOG。

完成定义：用户能真实查询自己的数据、生成并编辑草稿、明确审批、通过现有领域服务原子保存、获得可验证回执、恢复或撤销；AI 失败不影响日常功能。所有 P0 必须满足，P1/P2 可标记未实现但不能冒充已交付。

## 25. 待负责人确认事项

1. 已确认：服务端为 .NET 10，PostgreSQL 18 保存明文业务数据；若改为加密同步需独立 ADR。
2. 已确认：现有 AI 是服务端规则型解析/拆解/计划，尚无通用 LLM Gateway/流式接口；后续以实际契约验收。
3. 用户偏好记忆是否跨设备同步，保留期限、删除行为、云模型供应商及数据地域。
4. 首发是否允许用户自带密钥或仅使用 Planna 服务端模型。
5. 用户关闭应用后是否需要执行自动化；首发默认不提供关机期间本地执行。
6. 实际支持平台、模型预算、可用时间规则、历史/Undo 保留策略。

这些事项优先在 AGT-00 审计实际实现，只有无法从仓库确定且会影响架构的选择再请求确认。不要因可延期的定价、视觉细节等阻塞核心只读能力开发。

---

**文档结论：先把一个安全可恢复的 Agent Runtime 和两个高价值能力（Task、Planning）做扎实，再逐步加入记忆、主动建议、自动化。不要为了多 Agent 而多 Agent。**
