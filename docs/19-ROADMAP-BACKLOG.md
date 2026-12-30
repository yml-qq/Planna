# 19｜版本路线图、史诗和 AI 编码任务拆解

## 1. 排期说明

这是按依赖排序的**相对里程碑**，非承诺工期；实际开发时间取决于团队数量、工程基础、商店审核和自动化测试水平。MVP 标准是任务可靠 + 本地离线 + 跨端同步 + AI 核心闭环，而不是页面数量。

## 2. Epic 拆解（依赖严格）

| Epic | 任务 ID | 交付说明 | 前置 | 验收 |
|---|---|---|---|---|
| E00 | SPEC-01 | 冻结 V1.0 任务拆解/导出/删除/AI 整份确认契约 | 无 | OpenAPI/Schema/合成样例一致性 |
| E01 | INFRA-01 | .NET solution/CI/Compose/health | E00 | clean build |
| E02 | AUTH-01 | 用户/设备/refresh token | E01 | session tests |
| E03 | DATA-01 | EF Core schema/migrations/索引 + Dapper 查询契约 | E01 | 空库迁移和查询集成测试 |
| E04 | TASK-01 | Task 创建写入 `POST /tasks` + owner 权限 + 幂等（已交付，见 `30-TASK-01.md`） | E02,E03 | owner tests |
| E04 | TASK-READ-01 | Task 分页读取 `GET /tasks`（owner 过滤 + 游标分页，已交付） | TASK-01 | pagination tests |
| E04 | TASK-UPDATE-01 | Task 详情/更新/软删（`GET/PATCH/DELETE /tasks/{id}`，版本化 + 幂等） | TASK-READ-01 | state tests |
| E04 | TASK-COMPLETE-01 | Task 完成/撤销完成（已交付，见 `39-TASK-COMPLETE-01.md`） | TASK-UPDATE-01 | state tests |
| E04 | TASK-LIST-01 | List CRUD（`GET/POST /lists` + `GET/PATCH/DELETE /lists/{id}`，owner 权限 + 幂等） | TASK-COMPLETE-01 | owner tests |
| E04 | TASK-TAG-01A | Tag CRUD（`GET/POST /tags` + `GET/PATCH/DELETE /tags/{id}`，已交付，见 `41-TAG-01A.md`） | TASK-LIST-01 | owner tests |
| E04 | TASK-TAG-01B | 任务标签关联（批量替换）与按标签过滤（已交付，见 `42-TAG-01B.md`） | TASK-TAG-01A | association tests |
| E04 | TASK-STEP-01 | 步骤 CRUD 与查询（已交付，见 `43-STEP-01.md`） | TASK-TAG-01B | step tests |
| E05 | SYNC-01 | per-owner revision + changelog | E03 | concurrency tests |
| E05 | SYNC-PUSH-01 | 批量 mutation 推送（task upsert/delete、幂等、冲突，已交付，见 `45-SYNC-PUSH-01.md`） | SYNC-01 | replay tests |
| E05 | SYNC-PULL-01 | 增量拉取 `GET /sync/pull`（revision 游标、has_more、410，已交付，见 `44-SYNC-PULL-01.md`） | SYNC-02 | pull tests |
| E05 | SYNC-BOOTSTRAP-01 | bootstrap 快照与游标衔接（已交付，见 `46-SYNC-BOOTSTRAP-01.md`） | SYNC-PULL-01 | data-loss tests |
| E06 | DESK-01A | 桌面离线核心：本地 SQLite + 原子 outbox + 拉取应用（已交付，见 `60-DESK-01A.md`） | SYNC-PUSH-01 | offline scenario |
| E06 | DESK-01B | 桌面 Web UI 与本地桥接层（Vue 3 + TS + Vite + Vitest，已交付，见 `61-DESK-01B.md`） | DESK-01A | offline scenario |
| E06 | DESK-01C | Tauri 2 外壳与 Rust 命令层（已交付，见 `62-DESK-01C.md`） | DESK-01B | shell check |
| E06 | DESK-01D | 离线同步引擎与 HTTP 传输命令（已交付，见 `63-DESK-01D.md`） | DESK-01C | sync replay tests |
| E06 | DESK-01E | 同步重试/游标恢复与桌面登录（token 存 OS 凭据库，已交付，见 `64-DESK-01E.md`） | DESK-01D | retry tests |
| E06 | DESK-01F | 桌面登录 UI 与会话生命周期（自动刷新/手动同步，已交付，见 `65-DESK-01F.md`） | DESK-01E | session tests |
| E06 | DESK-01G | 后台同步调度与服务端登出撤销（已交付，见 `66-DESK-01G.md`） | DESK-01F | session tests |
| E06 | DESK-01H | 网络恢复同步、release 构建验证与发布清单（已交付，见 `67-DESK-01H.md`） | DESK-01G | platform smoke |
| E06 | DESK-01I | 签名安装包/自动更新（需发布凭据，部署任务） | DESK-01H | release checklist |
| E06 | AND-01 | Compose shell/Room/task UI | SYNC-02 | offline scenario |
| E06 | IOS-01 | SwiftUI shell/SQLite/task UI | SYNC-02 | offline scenario |
| E07 | TIME-01A | 循环规则 CRUD 与 occurrence 窗口物化（已交付，见 `47-TIME-01A.md`） | TASK-COMPLETE-01 | DST fixtures |
| E07 | TIME-01B | occurrence 完成与受信时间（已交付，见 `48-TIME-01B.md`） | TIME-01A | DST fixtures |
| E07 | TIME-01C | after_completion 规则与下一次 occurrence 生成（已交付，见 `49-TIME-01C.md`） | TIME-01B | recurrence tests |
| E07 | TIME-01D | occurrence 撤销完成（已交付，见 `54-TIME-01D.md`） | TIME-01C | state tests |
| E07 | TIME-01E | 任务/occurrence 提醒调度 API（已交付，见 `89-TIME-01E.md`） | TIME-01D | policy tests |
| E07 | TIME-01F | 单次 occurrence 编辑：跳过/改期（已交付，见 `98-TIME-01F.md`） | TIME-01E | state tests |
| E07 | TIME-01G-a | 工作日覆盖 API（自定义节假日/调休，已交付，见 `119-TIME-01G-a.md`） | TIME-01F | policy tests |
| E07 | TIME-01G-b-a | 工作日判定 API（周末+覆盖，已交付，见 `120-TIME-01G-b-a.md`） | TIME-01G-a | policy tests |
| E07 | TIME-01G-b-b-a | 工作日覆盖批量导入 API（已交付，见 `128-TIME-01G-b-b-a.md`） | TIME-01G-b-a | import tests |
| E07 | TIME-01G-b-b-b-a | 工作日历客户端与月视图（已交付，见 `144-TIME-01G-b-b-b-a.md`） | TIME-01G-b-b-a | ui tests |
| E07 | TIME-01G-b-b-b-b-a | 工作日历批量导入 UI（已交付，见 `146-TIME-01G-b-b-b-b-a.md`） | TIME-01G-b-b-b-a | import tests |
| E07 | TIME-01G-b-b-b-b-b | 受信来源/文件导入、legal_workday 求值与 occurrence/提醒重排 | TIME-01G-b-b-b-b-a | policy tests |
| E07 | REM-01 | 本地提醒/权限/动作 | TIME-01 | device tests |
| E07 | REM-02 | worker/远程推送（V1.1） | TIME-01 | retry tests |
| E08 | AI-01 | Provider 抽象与结构化规则解析（已交付，见 `50-AI-01.md`） | E02,TASK-COMPLETE-01 | golden tests |
| E08 | AI-02 | 任务拆解草案/编辑确认（已交付，见 `51-AI-02.md`） | AI-01 | 结构化契约、no auto-write |
| E08 | AI-03 | Scheduler hard constraints（确定性排程与既有时间块冲突检测，已交付，见 `52-AI-03-04.md`） | TIME-01A | conflict=0 |
| E08 | AI-04 | Plan preview/apply/audit（已交付，见 `52-AI-03-04.md`） | AI-03,SYNC-PULL-01 | stale apply tests |
| E08 | AI-CONSENT-01 | AI 数据授权存储与 parse scope 校验（已交付，见 `57-AI-CONSENT-01.md`） | AI-01 | consent tests |
| E09 | UX-01 | 设计系统/无障碍/空状态 | E06 | accessibility tests |
| E09 | UX-02 | 卡片级功能入口可见性（已交付，见 `100-UX-02.md`） | UX-01 | 隐藏/恢复不丢数据 |
| E09 | UX-03 | 导航入口、主题/密度与无障碍基础（已交付，见 `121-UX-03.md`） | UX-02 | ui tests |
| E09 | UX-04 | 原生确认对话框、响应式导航与 reduced-motion（已交付，见 `125-UX-04.md`） | UX-03 | ui tests |
| E09 | UX-05-a | 确认对话框 axe 自动化测试（已交付，见 `143-UX-05-a.md`） | UX-04 | a11y tests |
| E09 | UX-05-b | 全应用 axe/对比度、键盘与屏幕阅读器验证、对话框复用 | UX-05-a | accessibility tests |
| E09 | UX-06-a | 日历模块可见性与覆盖清除（已交付，见 `145-UX-06-a.md`） | UX-05-a | ui tests |
| E09 | UX-06-b-a | 日历键盘导航与 ARIA 语义（已交付，见 `148-UX-06-b-a.md`） | UX-06-a | ui tests |
| E09 | UX-06-b-b | 日历 roving tabindex 与 Home/End（已交付，见 `150-UX-06-b-b.md`） | UX-06-b-a | a11y tests |
| E09 | UX-06-b-c | 日历跨月方向键与 PageUp/PageDown（已交付，见 `152-UX-06-b-c.md`） | UX-06-b-b | a11y tests |
| E09 | UX-06-b-d-a | 日历年/月跳转与焦点持久化（已交付，见 `153-UX-06-b-d-a.md`） | UX-06-b-c | ui tests |
| E09 | UX-06-b-d-b | 完整 ARIA grid、月份 select 可访问性与屏幕阅读器验证 | UX-06-b-d-a | accessibility tests |
| E10 | HAB-01A | 习惯 CRUD（服务端，已交付，见 `68-HAB-01A.md`） | E04 | repeat tests |
| E10 | HAB-01B | 打卡日志：同日唯一、补签与窗口查询（已交付，见 `69-HAB-01B.md`） | HAB-01A | repeat tests |
| E10 | HAB-01C | 连续天数规则与 streak 查询（已交付，见 `70-HAB-01C.md`） | HAB-01B | repeat tests |
| E10 | HAB-01D | 云端导出 v2：习惯与打卡日志（已交付，见 `71-HAB-01D.md`） | HAB-01C | export tests |
| E10 | HAB-01E | 习惯/日志的同步 push（已交付，见 `72-HAB-01E.md`） | HAB-01D | replay tests |
| E10 | HAB-01F | 桌面本地习惯/日志存储、outbox 与拉取（已交付，见 `73-HAB-01F.md`） | HAB-01E | offline tests |
| E10 | HAB-01G | Tauri 习惯命令与 Vue 打卡面板（已交付，见 `74-HAB-01G.md`） | HAB-01F | offline tests |
| E10 | HAB-01H | 习惯暂停的 push 与本地更新（已交付，见 `75-HAB-01H.md`） | HAB-01G | replay tests |
| E10 | HAB-01I | 暂停开关与连续天数 UI（已交付，见 `76-HAB-01I.md`） | HAB-01H | ui tests |
| E10 | HAB-01J | 习惯本地提醒与通知适配（已交付，见 `77-HAB-01J.md`） | HAB-01I | notification tests |
| E10 | HAB-01K | 习惯编辑、同步冲突可见性与免打扰（已交付，见 `78-HAB-01K.md`） | HAB-01J | ui tests |
| E10 | HAB-01L | 同步冲突可见处置：列出并放弃失败 mutation（已交付，见 `79-HAB-01L.md`） | HAB-01K | fault tests |
| E10 | HAB-01M | weekly 日程编辑与 server-wins 冲突收敛（已交付，见 `80-HAB-01M.md`） | HAB-01L | fault tests |
| E10 | HAB-01N | 冲突三态处置与冲突台账（已交付，见 `81-HAB-01N.md`） | HAB-01M | fault tests |
| E10 | HAB-01O | 跨时区打卡/提醒与冲突台账清理（已交付，见 `82-HAB-01O.md`） | HAB-01N | tz tests |
| E10 | HAB-01P | 冲突台账导出（已交付，见 `83-HAB-01P.md`）；通知真机投递未验证 | HAB-01O | export tests |
| E10 | HAB-01Q | 人工 QA：通知投递、签名安装包、streak 抽查与台账字段评审 | HAB-01P | manual QA |
| E10 | FOCUS-01 | 专注会话服务端 API（已交付，见 `84-FOCUS-01.md`） | E04 | interruption tests |
| E10 | FOCUS-02 | 专注计时 UI 与恢复（已交付，见 `85-FOCUS-02.md`） | FOCUS-01 | interruption tests |
| E10 | FOCUS-03 | 任务关联、完成时长修正与漂移提示（已交付，见 `86-FOCUS-03.md`） | FOCUS-02 | interruption tests |
| E10 | FOCUS-04 | 专注统计聚合 API（已交付，见 `87-FOCUS-04.md`） | FOCUS-03 | stats tests |
| E10 | FOCUS-05 | 专注统计 UI 与完成休息提示（已交付，见 `91-FOCUS-05.md`） | FOCUS-04 | stats tests |
| E10 | FOCUS-06 | 休息倒计时与结束通知（已交付，见 `97-FOCUS-06.md`） | FOCUS-05 | device tests |
| E10 | FOCUS-07 | 任务专注入口、休息时长配置与 7/30 天统计（已交付，见 `99-FOCUS-07.md`） | FOCUS-06 | ui tests |
| E10 | FOCUS-08 | 任务详情专注历史与统计柱状图（已交付，见 `102-FOCUS-08.md`） | FOCUS-07 | ui tests |
| E10 | FOCUS-09a | 按任务过滤的专注历史（已交付，见 `103-FOCUS-09a.md`） | FOCUS-08 | filter tests |
| E10 | FOCUS-09b-a | 专注历史游标分页 API（已交付，见 `109-FOCUS-09b-a.md`） | FOCUS-09a | paging tests |
| E10 | FOCUS-09b-b | 桌面专注历史分页消费（已交付，见 `110-FOCUS-09b-b.md`） | FOCUS-09b-a | paging tests |
| E10 | FOCUS-09b-c | 专注统计报表复制 CSV（已交付，见 `111-FOCUS-09b-c.md`） | FOCUS-09b-b | report tests |
| E10 | FOCUS-09b-d | 专注报表导出到下载目录（已交付，见 `116-FOCUS-09b-d.md`） | FOCUS-09b-c | file tests |
| E10 | FOCUS-09b-e-a | 报表“另存为”对话框（已交付，见 `131-FOCUS-09b-e-a.md`） | FOCUS-09b-d | dialog tests |
| E10 | FOCUS-09b-e-b-a | JSON 报表导出（已交付，见 `155-FOCUS-09b-e-b-a.md`） | FOCUS-09b-e-a | export tests |
| E10 | FOCUS-09b-e-b-b-a | JSON 报表 Schema 与示例校验（已交付，见 `156-FOCUS-09b-e-b-b-a.md`） | FOCUS-09b-e-b-a | schema tests |
| E10 | FOCUS-09b-e-b-b-b | Schema 运行时校验/迁移、PDF/Excel 与后台通知真机验证 | FOCUS-09b-e-b-b-a | device tests |
| E10 | GOAL-01 | 目标/里程碑服务端 API（已交付，见 `88-GOAL-01.md`） | E04 | progress tests |
| E10 | GOAL-02 | 目标/里程碑桌面 UI（已交付，见 `90-GOAL-02.md`） | GOAL-01 | progress tests |
| E10 | GOAL-03a | AI 目标拆解预览 API（只读，已交付，见 `105-GOAL-03a.md`） | GOAL-02 | no auto-write |
| E10 | GOAL-03b | 桌面 AI 拆解 UI 与逐条添加（已交付，见 `106-GOAL-03b.md`） | GOAL-03a | no auto-write |
| E10 | GOAL-03c | 目标编辑与里程碑删除（已交付，见 `107-GOAL-03c.md`） | GOAL-03b | progress tests |
| E10 | GOAL-03d | 里程碑上移/下移排序（已交付，见 `108-GOAL-03d.md`） | GOAL-03c | order tests |
| E10 | GOAL-03e | AI 建议去重与目标归档过滤（已交付，见 `112-GOAL-03e.md`） | GOAL-03d | ui tests |
| E10 | GOAL-03f | 目标删除（已交付，见 `113-GOAL-03f.md`） | GOAL-03e | delete tests |
| E10 | GOAL-03g-a | 里程碑批量排序 API（原子，已交付，见 `114-GOAL-03g-a.md`） | GOAL-03f | order tests |
| E10 | GOAL-03g-b | 桌面批量排序接入（已交付，见 `115-GOAL-03g-b.md`） | GOAL-03g-a | order tests |
| E10 | GOAL-03g-c | AI 拆解重试与限流退避（已交付，见 `117-GOAL-03g-c.md`） | GOAL-03g-b | backoff tests |
| E10 | GOAL-03g-d | 目标删除审计、冲突提示与退避抖动 | GOAL-03g-c | progress tests |
| E10 | NOTE-01 | 轻笔记服务端 API（已交付，见 `92-NOTE-01.md`） | E04 | search/privacy |
| E10 | NOTE-02 | 账号导出 v3 纳入笔记（已交付，见 `94-NOTE-02.md`） | NOTE-01 | export tests |
| E10 | NOTE-03 | 桌面笔记 UI（已交付，见 `96-NOTE-03.md`） | NOTE-02 | search/privacy |
| E10 | NOTE-04a | 笔记关联任务 UI（已交付，见 `101-NOTE-04a.md`） | NOTE-03 | search/privacy |
| E10 | NOTE-04b-1 | 笔记标题编辑（已交付，见 `104-NOTE-04b-1.md`） | NOTE-04a | edit tests |
| E10 | NOTE-04b-2a | 笔记纳入同步推送/拉取（服务端，已交付，见 `118-NOTE-04b-2a.md`） | NOTE-04b-1 | sync tests |
| E10 | NOTE-04b-2b-a | 桌面本地笔记存储与 outbox（已交付，见 `122-NOTE-04b-2b-a.md`） | NOTE-04b-2a | core tests |
| E10 | NOTE-04b-2b-b-a | 桌面拉取应用笔记变更（已交付，见 `123-NOTE-04b-2b-b-a.md`） | NOTE-04b-2b-a | sync tests |
| E10 | NOTE-04b-2b-b-b | 笔记 UI 切换本地 store/outbox、冲突提示与离线编辑 | NOTE-04b-2b-b-a | offline tests |
| E11 | PRIV-EXPORT-01 | 云端数据导出（快照/下载/24h，已交付，见 `53-PRIV-EXPORT-01.md`） | SYNC-PULL-01 | 导出测试 |
| E11 | PRIV-STEPUP-01 | 敏感操作邮件复核（挑战/验码/短期 token，已交付，见 `55-PRIV-STEPUP-01.md`） | AUTH-06 | 重放/限流测试 |
| E11 | PRIV-DELETE-01 | 账号删除请求、step-up 校验与离线设备（已交付，见 `56-PRIV-DELETE-01.md`） | PRIV-STEPUP-01 | 删除/回连测试 |
| E11 | PRIV-CLEANUP-01 | 删除后保留期清理作业（已交付，见 `58-PRIV-CLEANUP-01.md`） | PRIV-DELETE-01 | cleanup tests |
| E11 | SEC-01A | 服务端安全基线（安全头/异常兜底/请求上限/AI 限流，已交付，见 `59-SEC-01A.md`） | PRIV-CLEANUP-01 | security smoke |
| E11 | SEC-01 | 首发安全与隐私内部评审（已交付，见 `93-SEC-01.md`；鉴权矩阵/依赖扫描/配置审计） | SEC-01A | 权限/数据治理 |
| E11 | SEC-02-a | 依赖漏洞审计接入 CI（已交付，见 `138-SEC-02-a.md`） | SEC-01 | audit CI |
| E11 | SEC-02-b-a | CI 依赖许可证清单（已交付，见 `161-SEC-02-b-a.md`） | SEC-02-a | artifact CI |
| E11 | SEC-02-b-b | 外部渗透测试、密钥/部署配置审计、SPDX/CycloneDX SBOM 与许可证策略 | SEC-02-b-a | 渗透测试 |
| E11 | REL-01 | 发布门禁与运维就绪包（已交付，见 `95-REL-01.md`；迁移工具/Release dry-run/备份手册） | SEC-01 | release checklist |
| E11 | REL-02-a | 备份/恢复演练自动化（隔离库，已交付，见 `133-REL-02-a.md`） | REL-01 | drill tests |
| E11 | REL-02-a-b | 备份恢复内容校验和（已交付，见 `158-REL-02-a-b.md`） | REL-02-a | drill tests |
| E11 | REL-02-a-c | 恢复库 schema 对象计数校验（已交付，见 `159-REL-02-a-c.md`） | REL-02-a-b | drill tests |
| E11 | REL-02-a-d | schema 定义哈希校验（已交付，见 `160-REL-02-a-d.md`） | REL-02-a-c | drill tests |
| E11 | REL-02-b | 真实 staging/生产部署、签名公证、灰度与回滚演练（需凭据/环境） | REL-02-a | release checklist |

E04 切片命名以实际交付为准：早期 `TASK-01` 交付的是任务创建写入 `POST /tasks`（`30-TASK-01.md`），不是原计划的 List CRUD；List CRUD 并入 `TASK-03` 后拆分为 `TASK-LIST-01`（清单 CRUD）与 `TASK-TAG-01A/B`、`TASK-STEP-01`（标签、任务标签关联、步骤与查询）。任务读取单独列为 `TASK-READ-01`（`37-TASK-READ-01.md`）；原 `TASK-02`（更新/完成/软删）拆分为 `TASK-UPDATE-01`（详情/更新/软删，`38-TASK-UPDATE-01.md`）与 `TASK-COMPLETE-01`（完成/撤销完成，`39-TASK-COMPLETE-01.md`）。E05 的 `SYNC-02`（push/outbox/幂等）交付为 `SYNC-PUSH-01`（`45-SYNC-PUSH-01.md`）；`SYNC-03`（pull/bootstrap/conflict）拆分为 `SYNC-PULL-01`（增量拉取，`44-SYNC-PULL-01.md`）与 `SYNC-BOOTSTRAP-01`（快照与游标，`46-SYNC-BOOTSTRAP-01.md`）。E07 的 `TIME-01` 拆分为 `TIME-01A`（循环规则与 occurrence 窗口，`47-TIME-01A.md`）、`TIME-01B`（occurrence 完成，`48-TIME-01B.md`）与 `TIME-01C`（after_completion/法定工作日与撤销）。

## 3. V1.0 交付范围

V1.0 必须完成 E00-E09 的首发任务，其中 `REM-02`（远程推送）和 `UX-02`（可选模块入口）明确延期到 V1.1；还必须完成 `PRIV-01` 数据导出与账号删除、`SEC-01` 首发安全审核和 `REL-01` 上架门禁。`SPEC-01` 已在 `28-SPEC-01.md` 固定首发契约；进入实现前仍须把 SQL 草案转换为 EF Core migration 并通过真实数据库测试。客户端可按 `桌面→Android→iOS` 的研发实际效率构建样板，但**产品首发承诺覆盖哪些平台，应在对外宣传前经过真机测试**。不因同步难度而退化成纯在线 App。

## 4. V1.1 功能扩展

`REM-02`、`UX-02`、HAB-01/FOCUS-01/GOAL-01/NOTE-01、四象限视图、用户数据统计、习惯提醒、组件快捷操作、语音快捷录入和 AI 周复盘。V1.2 补充 AI 动态重排、OCR、语义搜索、多模型优化和第三方日历集成候选。

## 5. 每个 Epic 的完成标准

- 需求与数据契约版本固定。
- 有至少一个可运行 happy path + 一个错误/边界 + 一个权限测试。
- 涉及本地数据的功能有离线与同步场景。
- 涉及提醒/时区的功能有 DST 与权限场景。
- 涉及 AI 的功能有拒绝执行、模型超时、过期计划、恶意输入与成本统计场景。
- 文档、错误码、监控、回滚说明齐备。

## 6. 产品迭代优先级原则

首发不能舍弃正确性、安全、导出、提醒和本地可靠性去抢做“AI 自动化炫技”；功能扩展需用留存、用户反馈和真实 AI 成本证明价值。V2.0 的共享清单/多端日历生态必须经过单独的隐私与协作模型评审。

## 7. AI Agent 研发轨道（AGT-00.1 已确认）

此轨道按 `docs/ai-agent/AI-AGENT-MASTER-SPEC.md` V2.1 和 ADR-028～030 执行，不改写本文件既有 E 级业务交付事实。AGT-00 审计及 00.1 文档验收完成并审核后，依次实施：AGT-01 .NET Gateway/Mock/预算与 consent 默认拒绝；AGT-02 本地只读工具；AGT-03 Runtime/事件/持久化；AGT-04 事务级提案、审批、Executor、回执及撤销；AGT-05 Task Capture UI 闭环；AGT-06 受限任务排序与可行建议；AGT-07 设置/历史/故障恢复/P0 验收；AGT-08 笔记、目标、习惯、复盘、记忆及主动建议；AGT-09 独立 ADR 下的自动化、高级检索和多端契约。完整日程规划须先交付事件、时间块、可用时段、依赖及版本契约。每工单的文件、测试和退出条件见 `docs/ai-agent/AGT-00-AUDIT-AND-ARCHITECTURE.md` §7；本轮仅更新路线，不宣布这些能力已实现。
