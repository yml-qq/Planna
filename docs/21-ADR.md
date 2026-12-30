# 21｜Architecture Decision Records（架构决策记录）

每个 ADR 记录：状态 Accepted/Proposed、场景、选项、决策、理由、代价、复审触发条件。下面是初始建议，若用户/团队以后修改需显式提交新 ADR。

## ADR-001：服务端 C# / ASP.NET Core .NET 10.0（Accepted，替代原 Rust 决策）

背景：用户明确将服务端从 Rust 改为 C# / ASP.NET Core .NET 10.0，并要求高可维护性。采用按业务模块划分的模块化单体，API、Application、Domain、Infrastructure 分层，Worker 独立宿主。原 Rust/Axum 服务端方案废止；Tauri 桌面端的 Rust commands 保留。代价是 C# 服务端与 Tauri Rust 客户端不共享代码，以 OpenAPI/Schema 和共同测试夹具保持语义一致。

## ADR-002：桌面 Tauri 2 + Vue 3/TS（Accepted）

背景：用户指定 Tauri。选择 Vue 3 + Vite + Pinia，Tauri Rust command 访问受限系统能力，SQLite 服务层放 Rust；不在 render 层暴露任意 SQL。成本：系统 WebView 差异、桌面三平台签名与更新复杂。复审：出现平台兼容/无障碍不可接受问题。

## ADR-003：Android/iOS 独立原生（Accepted）

Android Kotlin+Jetpack Compose+Room；iOS Swift+SwiftUI+SQLite/GRDB。拒绝 Flutter/React Native/Tauri mobile。优势：原生通知、Widget、系统快捷方式和平台一致体验；代价：客户端重复实现。解决：OpenAPI+共同测试夹具+功能契约，不跨语言分享 UI。

## ADR-004：PostgreSQL（Accepted）

原因：强事务、约束、JSONB、全文检索/索引、行锁同步游标容易实现；MySQL 是可替代方案，但在锁语义、JSON 过滤和全文检索处需要单独设计，不要一套 SQL 同时假设两者兼容。

## ADR-005：离线优先 SQLite（Accepted）

UI 本地单一数据来源，本地 CRUD 与 outbox 在一个事务里完成；跨端使用幂等 mutation+增量 change log。优点是可靠离线和快速 UI；代价是同步、迁移、冲突测试复杂，不允许首发绕开这一点。

## ADR-006：每账户提交 revision 而非 `updated_at`/裸序列（Accepted）

同一 owner 的事务锁/推进 revision 以保证提交顺序一致性；`BIGSERIAL` 可能在事务提交顺序上出现空洞导致 pull 漏事件。代价：同账户写串行，但个人应用写入规模合理。复审：大型共享工作区/高并发写入。

## ADR-007：后端模块化单体 + 独立 worker（Accepted）

首发 ASP.NET Core API + 独立 .NET Worker Service，避免微服务网络和分布式事务成本；Worker 与 API 可分别扩容。复审：按业务模块测到不可接受资源争用。

## ADR-008：AI 不直接改数据库（Accepted）

模型只返回草稿/计划或调用白名单读工具；写入依赖用户确认的 plan + 业务应用服务，始终检查版本、权限、交易原子性和审计。复审：只可能增强有限自动化许可，不可取消最终后端权限验证。

## ADR-009：RRULE + after_completion 独立（Accepted）

按日历重复遵循 RFC 5545；“完成后 N 天”用专门规则，发生实例与完成历史独立表。复审：引入外部日历双向同步。

## ADR-010：AI Provider 可切换（Accepted）

适配不同模型服务商的结构化输出、工具接口和成本/超时，早期只部署 1 主 1 备/Mock；不在业务层硬编码型号。复审：服务商政策/性能/账单发生重大变化。

## ADR-011：数据迁移/备份优先（Accepted）

保持前向兼容 schema，保留 tombstone 与导出能力；强制用户升级必须保护离线数据。复审：用户加入端到端加密诉求。

## ADR-012：首发个人优先（Accepted）

不做复杂团队协作和社交，但保留后期共享清单的 ID/权限扩展余地，避免早期组织模型膨胀。

## ADR-013：EF Core 命令侧 + Dapper 复杂查询侧（Accepted）

简单 CRUD 和迁移由 EF Core 负责；复杂只读查询由 Dapper 的专用 Query Service 负责。两者在 Infrastructure 内按业务模块分开放置，不混入同一个 Repository，也不建立泛型万能 Repository。应用服务协调权限、事务、幂等、版本和同步日志；Dapper SQL 强制参数化与 owner 过滤。若以后需要 Dapper 写操作，先记录例外及事务语义。复审：真实查询性能和维护成本出现可测量问题。

## ADR-014：SPEC-01 首发数据主权与 AI 草案（Accepted）

任务拆解采用持久化可编辑草案，最多 20 步，整组确认并按任务版本应用；AI 计划 V1.0 只支持完整操作集合。数据导出分本地离线副本与云端已提交快照，统一版本化 JSON；云端文件就绪后保留 24 小时供授权下载。账号删除经近期身份复核，接受后立即禁用账号及会话，旧设备停同步并保留本地副本供用户选择导出或清除。代价是新增草案、导出任务和删除请求状态及跨设备边界测试；保留期限由发布前隐私政策审定。详见 `28-SPEC-01.md`。

## ADR-015：邮箱验证码首次登录即注册（Accepted）

补齐原 OpenAPI 缺少的登录验证码申请端点；验证通过时原子创建个人账号、Inbox、同步时钟和设备会话。独立 `/auth/register` 暂不实现，页面可复用同一入口。刷新令牌只存哈希和使用历史，重放撤销对应设备会话；访问令牌逐次查会话状态。代价是邮件供应商可用性、验证码与令牌历史清理及发信 outbox 仍需后续运维切片处理。详见 `31-AUTH-01.md`。

## ADR-016：PostgreSQL 18 单版本基线（Accepted）

当前开发库使用 PostgreSQL 18.6；项目以 PostgreSQL 18 为唯一支持的服务端主版本，CI 和本地 Docker 示例只运行 18。不承诺 PostgreSQL 16 兼容性，也不再维护双版本测试矩阵。历史在 16 上通过的测试记录仅作为当时的验证证据。部署到其他主版本前须另行评估并验证迁移、查询和备份恢复。

## ADR-017：登录邮件加密 outbox 与独立 Worker（Accepted）

验证码挑战和加密邮件负载在同一 PostgreSQL 事务提交，API 返回 `202` 代表排队成功。独立 .NET Worker 使用 `FOR UPDATE SKIP LOCKED`、限时租约和有限重试处理；多实例可并发领取。数据库只保存 HMAC 验证哈希与 AES-GCM 密文，发送成功、过期或终止失败后清除密文。SMTP 发送与数据库确认无法形成原子事务，崩溃重试可能重复投递同一验证码；客户端仍只能消费一次。加密密钥必须在 API 和 Worker 中一致，轮换需先处理未完成队列。详见 `32-AUTH-02.md`。

## ADR-018：认证临时记录的保留与告警信号（Accepted）

验证码挑战及其邮件队列记录保留 24 小时，之后按批删除；同邮箱同幂等键仅在该窗口内保证不重复排队。已撤销设备会话满 30 天后可删其刷新令牌历史，因为会话已拒绝所有令牌；活跃会话的历史不得清理，否则会削弱旧令牌重放检测。Worker 每分钟输出无个人信息的队列心跳，积压达到 100 条或最旧待处理记录超过 120 秒发错误事件；投递终止失败单独发错误事件。外部日志平台需要按这些事件建告警，并检测心跳缺失。详见 `33-AUTH-03.md`。

## ADR-019：验证码申请的数据库共享来源限流（Accepted）

沿用挑战记录作为 15 分钟滑动窗口计数源，新增 IP 与设备 ID 的 HMAC 摘要和索引；每邮箱 3、每设备 5、每 IP 20 次，并通过 PostgreSQL 事务级锁防止多实例并发越限。重复的同邮箱幂等键先返回原接受结果，`429` 给出 `Retry-After`。仅从 TCP 对端或显式可信单跳代理取得 IP；设备 ID 属于可伪造的客户端信号，不用于授权。选择该方案避免引入新的缓存依赖，同时保留 24 小时清理路径。共享 IP 误伤与数据库写入压力须以真实流量复核，边缘防护仍独立需要。详见 `34-AUTH-04.md`。

## ADR-020：验证码校验失败事件的来源限流（Accepted）

以独立 PostgreSQL 失败事件表记录无账号信息的 IP/设备 HMAC 摘要，在 15 分钟窗口内限制每设备 10 次、每 IP 40 次失败。未知邮箱与无效挑战也记录统一失败事件，成功验证不记录；被限流的正确码不消耗挑战。事务级 advisory lock 按邮箱、IP、设备顺序取得，错误码次数与事件一起提交；Worker 分批删除 24 小时前记录。该方案可跨 API 实例复核且不依赖新缓存服务，代价是失败请求产生数据库写入，并需监控共享出口 IP 误伤。详见 `35-AUTH-05.md`。

## ADR-021：设备会话的版本化撤销（Accepted）

活跃设备列表由独立 Dapper 查询按创建时间和 ID 游标分页，撤销由 EF Core 事务写入；JWT 的 owner 是唯一授权依据。每个会话维护版本与撤销幂等键，同键重试指定设备撤销可识别，旧版本或不同键冲突。刷新令牌轮换与撤销锁定同一会话行，访问令牌逐次查会话状态。当前设备退出后 JWT 立即失效，重试会被鉴权拒绝；客户端据此清除本地凭据。详见 `36-AUTH-06.md`。

## ADR-022：桌面 Vue 界面移除后按 Raycast 风格重建（Accepted）

背景：桌面 Vue 界面已经叠了多轮布局，继续在旧页面上改导航无法达到轻量、快捷、精致的目标。用户要求移除桌面前端并重新构建。可选方案是保留旧页面逐块换皮，或只替换视觉层、沿用原来的页面组装。

决策：移除现有 Vue 页面、壳层和视觉实现，按 `docs/12-DESKTOP-TAURI.md` 重建。技术栈锁定为 Tauri 2、Rust、Tokio、SQLite、rusqlite、Serde、Reqwest、Tauri Updater，以及 Vue 3 Composition API、TypeScript、Vite、pnpm、shadcn-vue、Inspira UI、Tailwind CSS、Motion for Vue、Lucide、Pinia、Vue Router 和 VueUse。Reqwest 只负责 Rust 层调用 .NET HTTP API。shadcn-vue、Inspira UI、Lucide 和 Motion 只在使用处显式导入实际用到的组件、图标和动效，禁止整库导入、批量预装和全局注册。视觉参照 Raycast 的密度和表面，不使用其品牌资产。

保留 Rust commands、rusqlite、SQLite schema、本地写入与 outbox 的同一事务、同步引擎，以及对应的类型化桥接和已有纯领域模块。当前 Reqwest blocking 客户端保持不变，迁到 Tokio 时另开切片。Updater 仍等签名和受信发布源。

代价是桌面可见功能会按切片重新接回，重建期间不能把旧页面的交互当成仍可用。复审条件：键盘路径或对比度无法满足 `docs/22-DESIGN-SYSTEM.md`，或重建要求改动同步协议才能完成主任务流程。

## ADR-023：邮箱密码账号与滑动 30 天刷新会话（Accepted，替代 ADR-015 的登录入口决策）

背景：产品需要明确的“注册后切换登录页、邮箱 + 密码登录”，同时保留已有验证码账号和既有设备会话能力。

决策：开放独立注册流程：注册验证码和登录验证码分属不同 purpose，注册成功后只创建账号、个人 Inbox 和同步时钟，不返回 token；用户再通过 `POST /auth/login` 使用邮箱和密码登录。密码只保存 Argon2id 哈希；昵称、密码哈希和邮箱验证时间写入 `users`。`POST /auth/login` 直接替换为密码登录，旧验证码登录迁移到 `/auth/login/code/*` 且只允许已有活跃账号登录，不再自动建号。Refresh Token 使用滑动 30 天有效期，每次成功轮换重新计算；Access Token 有效期为 12 小时。注册提交以 UUID 幂等键和请求摘要防止重试重复建号；密码登录与注册失败分别计入邮箱、设备、IP 的 15 分钟限流桶，且登录响应不暴露账号是否存在。详见 `173-AUTH-07.md`。

代价：旧客户端必须迁移登录路径和请求体；尚无密码的旧验证码账号暂时只能继续使用旧验证码登录，找回/设置密码流程需后续切片；密码登录人为增加 Argon2id 计算成本，必须配合限流和最大长度。

## ADR-024：桌面端 Rust 内存会话与单账号本地绑定（Accepted，补充 AUTH-07 / DESK-01E）

背景：桌面客户端曾把 Access Token 返回给 Vue 并在每次同步、专注、目标、笔记、附件和工作日请求中由前端传回 Rust，Refresh Token 使用单个系统凭据键。该方式不满足“Access Token 仅 Rust 内存”和账号隔离要求。

决策：Access Token 仅由 `SessionManager` 在 Rust 进程内存保存；Refresh Token 继续使用系统凭据库但按 `refresh-token:{user_id}` 隔离，旧单键 Token 在成功刷新后迁移。所有认证请求由 Rust 会话层统一附加 Bearer，采用单一刷新闸门、临近过期主动续期和 401 后最多刷新重试一次；网络不可用时保留凭据进入离线账号态，服务端 401 时清除凭据。SQLite 新增单行 `local_account` 绑定远程用户 ID 与昵称/邮箱资料，首个登录账号绑定后拒绝其他账号直接接管本地数据；退出登录不清除绑定。Vue 只接收无 Token 的安全快照。

代价：所有带网络的 Tauri 命令必须经会话层发起，前端不再能自行管理刷新定时器；不同账号在同一安装上的切换/合并需要后续显式设计；刷新响应与 keyring 写入之间仍存在无法消除的崩溃窗口。复审条件：引入多账号隔离存储、后台 OS 级同步或需要跨平台 keyring 行为变更。

## ADR-025：邮箱验证码重置密码与全设备会话撤销（Accepted，补充 AUTH-07）

决策：忘记密码与旧验证码账号首次设置密码共用 `POST /auth/password/reset/challenges` 与 `POST /auth/password/reset`。重置验证码使用独立 purpose，未知邮箱返回统一 202 但不投递邮件；验证成功以 Argon2id 更新密码并撤销该用户全部活跃设备会话，要求重新登录。提交以幂等键和请求摘要防止网络重试重复执行。代价是重置依赖 Worker/SMTP 可用性，且用户重置后所有设备均需重新认证。详见 `176-AUTH-10.md`。

## ADR-026：已登录修改密码保留当前会话并撤销其他会话（Accepted，补充 AUTH-07 / AUTH-10）

决策：`POST /auth/password/change` 要求有效 Bearer 会话、当前密码验证、`Idempotency-Key` 与 `X-Device-Id`。新密码使用 Argon2id 哈希；成功后仅撤销除当前 `sid` 外的所有活跃设备会话并保留当前设备登录，幂等重放返回原用户资料。失败按邮箱/设备/IP 独立限流。代价是当前会话的旧 Access/Refresh Token 仍可继续使用至轮换或撤销，因此敏感操作仍需短时 step-up。详见 `177-AUTH-11.md`。

## ADR-027：已登录修改邮箱保留当前会话并撤销其他会话（Accepted，补充 AUTH-07 / AUTH-11）

决策：修改邮箱需要有效 Bearer 会话、当前密码验证以及向新邮箱发送的独立 purpose 验证码（绑定 owner、使用加密 Outbox/Worker 投递）。成功更新邮箱并撤销除当前 `sid` 外的所有活跃设备会话；新邮箱不能与其他活跃账号冲突；提交使用幂等键与请求摘要防止重试重复执行，失败按当前邮箱/设备/IP 独立限流。代价是修改后未额外向旧邮箱发送通知，真实 SMTP 投递仍需部署验证。详见 `178-AUTH-12.md`。

## ADR-028：桌面 Agent 本地执行权威与 .NET Gateway（Accepted，AGT-00.1）

背景：AGT-00 证实服务端为 ASP.NET Core/.NET 10 + PostgreSQL 18，保存明文任务和笔记；桌面 SQLite 是 UI 事实源，现有远端 `/ai` 规则型 API 已有计划 apply。决策：新增桌面 Agent 的 Runtime、Tool Registry、Policy、Approval、Action Executor、Context、Memory 与 Planning 优先在本地 Rust；本地 SQLite 为该 Agent 的业务执行数据源。.NET AI 模块扩 Gateway，负责模型接入、鉴权、限额、费用统计、流式推理和供应商管理，并保留现有远端 AI API。一次操作只能在本地或远端选择一个写入权威，桌面 Agent 不调用远端 apply 后又写本地。代价：双语言契约和旧远端入口兼容成本；通过 OpenAPI、共享 fixtures 和回执/同步测试控制。复审：跨设备远端 Run 或端到端加密方案正式立项。

## ADR-029：受限规划先行，完整日程规划等待领域契约（Accepted，AGT-00.1）

背景：现有本地任务有开始、截止、提醒字段和月历 UI，但缺独立日历事件、时间块、可用时段、依赖与范围版本。决策：AGT-06 首发允许受限任务排序和可行建议，必须显示未知时长及固定日程覆盖缺口；完整硬约束排程及可执行时间块待上述契约、迁移、同步与 DST 测试完成后启用。代价：早期“规划”不能承诺无冲突完整日程。复审：完整日历模型验收通过。

## ADR-030：单 SQLite 数据库与单账户绑定（Accepted，AGT-00.1）

背景：`Store::bind_account` 使用单行 `local_account`，拒绝第二个 user_id 接管本地库；现阶段没有 workspace 多租户模型。决策：Agent Run、许可、Proposal、Receipt 与当前本地账户绑定，登出冻结/撤销未审批事项，旧账户状态不得操作新会话；不提前引入 workspace_id。业务、outbox、提案状态、回执/审计经事务级 Action Executor 同一 SQLite 事务提交；提交后复用提醒 wake。代价：同安装多账户需要未来单独隔离存储设计。复审：多账户本地存储正式立项。
