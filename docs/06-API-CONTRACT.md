# 06｜HTTP API 详细约定（OpenAPI 基线）

## 1. 全局约定

- Base URL: `https://api.example.com/v1`（占位符，部署时替换）。
- TLS 必须；JSON UTF-8；时间统一 RFC3339 UTC，LocalDate 为 `YYYY-MM-DD`，时区为 IANA 名称。
- `Authorization: Bearer <access_token>`；绝不把 token 塞 URL 或写入日志。
- `X-Device-Id: uuid` 和写入时的 `Idempotency-Key: uuid`；同步 push 的每条 mutation 额外有 `mutation_id`。
- POST 创建允许客户端生成 `id`；后端必须校验 owner 与引用关系。
- `request_id` 服务端生成并回传。`429` 包含 `Retry-After`；分页 cursor opaque。
- 默认分页 `limit=50`、最大 `200`；服务器对大数据集使用 seek/cursor 而不是无界 OFFSET。
- 服务端 API 不能通过 HTTP 200 伪装业务失败；错误一律 `4xx/5xx` + 标准结构。

## 2. 核心端点总览

| 方法 | 路径 | 作用 | 版本 |
|---|---|---|---|
| POST | `/auth/register/challenges` | 持久化排队注册邮箱验证码 | V1.0 |
| POST | `/auth/register` | 邮箱密码注册（成功后不返回 token） | V1.0 |
| POST | `/auth/login` | 邮箱 + 密码登录 | V1.0 |
| POST | `/auth/login/code/challenges` | 持久化排队旧账号验证码登录 | V1.0 |
| POST | `/auth/login/code` | 旧账号验证码登录（不自动建号） | V1.0 |
| POST | `/auth/refresh` | 轮换刷新 token | V1.0 |
| POST | `/auth/step-up` | 敏感操作的近期身份复核 | V1.0 |
| POST | `/auth/step-up/challenges` | 向当前账号发送敏感操作验证码 | V1.0 |
| POST | `/auth/logout` | 使当前会话失效 | V1.0 |
| GET | `/auth/devices` | 查看自己的活跃设备会话，游标分页 | V1.0 |
| POST | `/auth/devices/{id}/revoke` | 撤销自己的指定设备会话 | V1.0 |
| GET | `/me` | 账户/设置 | V1.0 |
| POST/GET | `/me/exports` | 创建/列出云端导出任务 | V1.0 |
| GET | `/me/exports/{id}` | 查看导出状态 | V1.0 |
| GET | `/me/exports/{id}/download` | 授权下载 JSON | V1.0 |
| POST | `/me/deletion-requests` | 身份复核后申请删除账号 | V1.0 |
| PATCH | `/me/preferences` | 时区/作息/默认清单 | V1.0 |
| GET/POST | `/lists` | 获取/新建清单 | V1.0 |
| GET/PATCH/DELETE | `/lists/{id}` | 清单详情/编辑/删除 | V1.0 |
| GET/POST | `/tasks` | 分页获取/新建任务 | V1.0 |
| GET/PATCH/DELETE | `/tasks/{id}` | 获取/修改/软删任务 | V1.0 |
| POST | `/tasks/{id}/complete` | 完成普通任务或指定 occurrence | V1.0 |
| POST | `/tasks/{id}/reopen` | 撤销完成 | V1.0 |
| GET/POST | `/tags` | 标签 | V1.0 |
| POST | `/sync/push` | 批量提交本地 mutation | V1.0 |
| GET | `/sync/pull?cursor=...` | 拉取增量变更 | V1.0 |
| POST | `/sync/bootstrap` | 首次/过期后的重建快照 | V1.0 |
| POST | `/ai/parse` | 自然语言转草案 | V1.0 |
| POST | `/ai/tasks/{id}/breakdowns` | 持久化任务拆解草案 | V1.0 |
| PUT | `/ai/breakdowns/{id}` | 编辑并重新校验草案 | V1.0 |
| POST | `/ai/breakdowns/{id}/apply` | 确认后整组创建步骤 | V1.0 |
| POST | `/ai/plans` | 获取计划预览 | V1.0 |
| POST | `/ai/plans/{id}/apply` | 用户确认执行 | V1.0 |
| GET | `/ai/consent` | 查看授权 | V1.0 |
| PUT | `/ai/consent` | 更新 AI 数据许可 | V1.0 |
| GET/POST | `/habits` | 习惯 | V1.1 |
| POST | `/habits/{id}/check-in` | 打卡 | V1.1 |
| GET/POST | `/goals` | 目标 | V1.1 |
| GET/POST/PATCH | `/focus-sessions`、`/focus-sessions/stats` | 专注会话与统计（见 `84-FOCUS-01.md`、`87-FOCUS-04.md`） | V1.1 |
| GET/POST/PATCH/DELETE | `/goals`、`/goals/{id}/milestones` | 目标/里程碑与进度（见 `88-GOAL-01.md`） | V1.1 |
| GET/POST/PATCH/DELETE | `/tasks/{taskId}/reminders`、`/reminders/upcoming` | 提醒调度（见 `89-TIME-01E.md`） | V1.1 |
| GET/POST/PATCH/DELETE | `/notes`、`/notes/{id}` | 轻笔记（见 `92-NOTE-01.md`，导出 v3 已纳入见 `94-NOTE-02.md`） | V1.1 |
| GET | `/stats/weekly` | 周统计 | V1.1 |

`spec/openapi.yaml` 已包含 MVP 核心路径的机器可读初稿；本文件定义更多语义，开发前对齐二者。

`SPEC-01` 已定义任务拆解、导出和账号删除的 V1.0 契约，详见 `28-SPEC-01.md`、`../spec/openapi.yaml` 及对应 JSON Schema；这些仍是设计契约，未部署。

`AUTH-07` 实现邮箱密码账号体系：`POST /auth/register/challenges` 排队 purpose=register 的加密验证码；`POST /auth/register` 校验昵称、邮箱、12–128 位密码与验证码，使用 Argon2id 哈希，幂等创建账号与 Inbox，且不返回 token；`POST /auth/login` 改为邮箱 + 密码登录，失败按邮箱 5 次、设备 10 次、IP 40 次/15 分钟限流。Access Token 12 小时，Refresh Token 滑动 30 天，单次轮换与重放撤销语义保持不变。旧验证码登录迁至 `POST /auth/login/code/challenges` 与 `POST /auth/login/code`，仅允许已有活跃账号且不再自动建号。挑战申请仍按每邮箱 3 次、每设备 5 次、每 IP 20 次/15 分钟限流，`429` 携带 `Retry-After`。详见 `173-AUTH-07.md`。

`AUTH-06` 实现 `GET /auth/devices`、`POST /auth/devices/{id}/revoke` 与 `POST /auth/logout`。列表只返回 JWT `sub` 对应的活跃会话，按 `created_at,id` 降序游标分页，默认 50、最多 200，包含 `version` 和 `is_current`；无效游标返回 `400`。撤销和退出必须带稳定 UUID `Idempotency-Key` 与强格式 `If-Match: "<version>"`，版本来自列表。跨 owner 的目标返回 `404`；旧版本或不同键重复撤销返回 `409`；相同键重复撤销指定设备返回 `204`。当前设备退出后其 JWT 立即失效，因此同一 JWT 重试退出返回 `401`；客户端应将 `204` 或随后 `401` 都视为本地退出完成，并清除本机凭据。服务端不接受请求体 `user_id`。详见 `36-AUTH-06.md`。

`TASK-READ-01` 实现 `GET /tasks`。列表只返回 JWT `sub` 对应的未软删任务，按 `created_at,id` 降序游标分页，默认 50、最多 200；游标不透明，客户端原样传回，非法 `limit`/`cursor`/`list_id`/`status` 返回 `400`。可选 `list_id` 只接受当前 owner 未删除的清单，否则 `404 LIST_NOT_FOUND`；可选 `status` 限 `todo/in_progress/done/archived`。响应为 `items + next_cursor`，`next_cursor` 为 `null` 表示没有更多页；列表不是时间点快照，翻页期间的新写入可能出现在更早的页。详见 `37-TASK-READ-01.md`。

`TASK-UPDATE-01` 实现 `GET/PATCH/DELETE /tasks/{id}`。`GET` 只返回当前 owner 未软删任务的完整投影（含 `completed_at`/`version`），跨 owner 或已软删一律 `404 TASK_NOT_FOUND`。`PATCH` 必须带 UUID `Idempotency-Key`，body 为 `{expected_version, patch}`：patch 只允许 `title/description/priority/due_at/due_local_date/time_zone/estimate_minutes`，未列字段保持原值，可空字段 `null` 表示清空；合并后按创建规则校验，非法返回 `422`。版本不符返回 `409 VERSION_CONFLICT`，`error.details` 含 `entity_id`、`server_version` 与可安全披露的 `changed_fields`；同一键相同请求重放原响应，同一键不同请求返回 `409 IDEMPOTENCY_KEY_REUSED`。`DELETE` 必须带 `Idempotency-Key` 与 `If-Match: "vN"`，软删为 `deleted_at + version+1` 并写 `sync_changes(op='delete')` tombstone，相同键重试返回 `204`。详见 `38-TASK-UPDATE-01.md`。

`TASK-COMPLETE-01` 实现 `POST /tasks/{id}/complete` 与 `POST /tasks/{id}/reopen`。两者必须带 UUID `Idempotency-Key`，body 为 `{expected_version}`（complete 另有可空 `occurrence_id` 与 `completed_at`）。普通任务 complete 由 `todo/in_progress` 变为 `done`；`completed_at` 缺失取服务器时间，早于创建时间或晚于当前时间会被受信时间修正（钳制）。已完成任务再次 complete 返回 `409 ALREADY_COMPLETED`，归档任务返回 `422 INVALID_TASK_STATE`；循环任务必须按 TIME-01 的 occurrence 语义完成，本切片返回 `422 RECURRING_TASK_REQUIRES_OCCURRENCE`，普通任务携带 `occurrence_id` 返回 `422 INVALID_OCCURRENCE`。reopen 由 `done` 回到 `todo` 并清空 `completed_at`，未完成任务返回 `409 NOT_COMPLETED`。两者均版本化（`409 VERSION_CONFLICT`）且同键重放原响应。详见 `39-TASK-COMPLETE-01.md`。

`TASK-LIST-01` 实现 `GET/POST /lists` 与 `GET/PATCH/DELETE /lists/{id}`。列表只返回 JWT `sub` 对应的未软删清单（含 inbox 与归档清单），响应为 `items` 数组（`id/name/kind/version/description/color/parent_id/layout/sort_order`）。`POST` 必须带 UUID `Idempotency-Key`，body 为 `{id, name, description?, color?, parent_id?, layout?, sort_order?}`；服务端固定 `kind=custom`（inbox 只由注册流程建立），`color` 为可选 `#RRGGBB`，`layout` 为 `list/table/card/calendar`，`parent_id` 只能指向同一 owner 的顶层自定义清单（一层父子关系）。重名允许；同键重放原 `201`，换键复用或 ID 冲突返回 `409`，非法字段/父级返回 `422 INVALID_LIST`/`INVALID_LIST_PARENT`。`PATCH` 只允许 `{expected_version, patch:{name}}` 重命名（含归档清单），版本不符返回 `409 VERSION_CONFLICT`。`DELETE` 必须带 `Idempotency-Key` 与 `If-Match: "vN"`，软删写 tombstone；清单内仍有未软删任务时返回 `409 LIST_NOT_EMPTY`，inbox 返回 `422 LIST_INBOX_PROTECTED`，相同键重试返回 `204`。所有清单写入按 owner 时钟行锁串行化并写 `sync_changes(entity_type='list')`。详见 `40-TASK-LIST-01.md`。

`TASK-TAG-01A` 实现 `GET/POST /tags` 与 `GET/PATCH/DELETE /tags/{id}`（原机器契约缺失，按 docs/02 F02 的 name/color 定义补齐）。`GET /tags` 只返回 JWT `sub` 的未软删标签，按名称排序。`POST` 带 UUID `Idempotency-Key` 与 `{id, name, color?}`；名称在 owner 内大小写不敏感唯一，软删后可重建同名；同键重放原 `201`，ID/名称冲突 `409 TAG_ID_CONFLICT/TAG_NAME_CONFLICT`，非法 `422 INVALID_TAG`。`PATCH` 为 `{expected_version, patch:{name?, color?}}`，至少一项，`null` 清空 color，版本不符 `409 VERSION_CONFLICT`。`DELETE` 需 `Idempotency-Key` 与 `If-Match: "vN"`，软删写 `sync_changes(entity_type='tag')` tombstone；任务标签关联的清理由客户端按 tombstone 处理。任务打标签与按标签过滤留待 `TASK-TAG-01B`。详见 `41-TAG-01A.md`。

`TASK-TAG-01B` 实现任务标签关联：`PUT /tasks/{id}/tags` 以 `{expected_version, tag_ids}` 整份替换（最多 20 个唯一标签、空数组清空），标签必须属于 owner 且未软删；版本冲突 `409 VERSION_CONFLICT`、非法集合 `422 INVALID_TAG_SET`，任务版本 +1 并写含 `tag_ids` 的 `sync_changes`，同键重放原响应。`GET /tasks/{id}/tags` 返回任务标签；`GET /tasks?tag_id=` 在游标分页上追加标签过滤，非法/跨 owner/已软删标签分别返回 `400 INVALID_TAG_ID`/`404 TAG_NOT_FOUND`。详见 `42-TAG-01B.md`。

`TASK-STEP-01` 实现任务步骤：`GET /tasks/{id}/steps` 返回未软删步骤（按 `position,id`），`POST /tasks/{id}/steps` 带 `Idempotency-Key` 与 `{id, title, position?, estimate_minutes?}`，`PATCH /steps/{id}` 以 `{expected_version, patch}` 更新标题/完成态/位置/估算（`null` 清空估算），`DELETE /steps/{id}` 带 `If-Match: "vN"` 软删并写 `sync_changes(entity_type='step')` tombstone。步骤写入独立推进 revision 与版本，不改变所属任务版本；跨 owner 或已软删任务/步骤一律 `404`。`StepView` 包含 `task_id`，同步变更 payload 同样携带该字段，桌面端可离线新增、完成和删除步骤。详见 `43-STEP-01.md`。

`SYNC-PULL-01` 实现 `GET /sync/pull`：按 owner 已提交 revision 与 `change_index` 升序返回 `changes/next_cursor/has_more/server_time`；游标不透明且不基于 `updated_at`，默认 100、最大 200，非法参数 `400`。请求游标早于 `min_available_revision` 时返回 `410 CURSOR_EXPIRED`，客户端应走安全 bootstrap。拉取只返回当前 owner 的变更且不写任何状态。详见 `44-SYNC-PULL-01.md`。`sync/push` 与 `sync/bootstrap` 留待 `SYNC-PUSH-01` 与 `SYNC-BOOTSTRAP-01`。

`SYNC-PUSH-01` 实现 `POST /sync/push`：`{device_id, mutations[1..100]}` 逐条独立原子处理，返回 `accepted/duplicate/conflict/rejected` 与 `entity_version`/`server_entity`/`retryable`；`(owner, mutation_id)` 幂等，`base_version` 不符返回 `conflict`，已删除返回 `duplicate`，非法/跨 owner/未支持 entity_type 返回 `rejected`。本切片覆盖 task 的 upsert/delete；每次 accepted 推进 revision 并写 `sync_changes`/`client_mutations`。详见 `45-SYNC-PUSH-01.md`。

`SYNC-BOOTSTRAP-01` 实现 `POST /sync/bootstrap`：在 `REPEATABLE READ` 只读事务内返回 `{snapshot_cursor, next_page_token, tasks, lists}`，快照游标编码 committed revision 并可直接作为 `GET /sync/pull` 的 cursor；软删数据排除，`next_page_token` 预留为 null，快照只读。详见 `46-SYNC-BOOTSTRAP-01.md`。

`TIME-01A` 实现 `GET/PUT/DELETE /tasks/{id}/recurrence` 与 `GET /tasks/{id}/occurrences`：RRULE 子集（DAILY/WEEKLY/MONTHLY + INTERVAL/COUNT|UNTIL + WEEKLY BYDAY），`dtstart_local` 为规则时区本地时间；`PUT` 以 `expected_version=0` 创建、`≥1` 更新并写 `sync_changes(entity_type='recurrence')`；`DELETE` 保留 occurrence 历史。occurrence 窗口默认 30 天、最大 90 天，幂等物化并采用 DST 显式策略（跳过不存在时刻、歧义取最早 instant），物化不推进 revision。详见 `47-TIME-01A.md`。

`TIME-01B` 实现循环任务按 occurrence 完成：`POST /tasks/{id}/complete` 对存在 RRULE 规则的任务要求 `occurrence_id`，完成写 `task_occurrences.status='done'`/`completed_at`（受信时间钳制）与 `version+1`，响应返回 `Occurrence`（普通任务返回 `Task`，200 为 `oneOf`），并推进 revision、写 `sync_changes(entity_type='occurrence')`。缺失 occurrence 返回 `422 RECURRING_TASK_REQUIRES_OCCURRENCE`，非法/跨任务 occurrence 返回 `422 INVALID_OCCURRENCE`，已完成返回 `409 ALREADY_COMPLETED`。`after_completion`/`legal_workday` 与 occurrence 撤销留待 `TIME-01C`。详见 `48-TIME-01B.md`。

`TIME-01F` 支持单次 occurrence 编辑：`PATCH /tasks/{id}/occurrences/{occurrenceId}`（due_at/status=todo|skipped、版本、幂等、revision 与 occurrence 同步变更；skipped 不可完成）。详见 `98-TIME-01F.md`。

`TIME-01C` 支持 `kind="after_completion"` 规则（`interval_days` 1..3650、`rrule` 必须为空；与 rrule 混用 `422`）：任务按任务完成（不接受 occurrence_id），完成时在同一事务内生成下一次 occurrence（本地日期 = 完成时刻规则时区本地日期 + N 天，时刻取 `dtstart_local`，DST 不存在时刻跳过）。同键重放不重复生成，任务再次完成返回 `409 ALREADY_COMPLETED`。`legal_workday` 与 occurrence 撤销/编辑范围留待 `TIME-01D`。详见 `49-TIME-01C.md`。

`AI-01` 实现 `POST /ai/parse`：`{input, context{time_zone, now}, allowed_scopes}` → `{intent, drafts, assumptions, unresolved_fields}` 草稿，不执行任何写入。按 docs/09「先规则解析」实现确定性 Provider（`IAiParseProvider`），支持 `今天/明天/后天`、`下周X`、`YYYY-MM-DD` 与常用时间短语；缺少 context/超长输入 `400`、非法时区 `400`、scope 缺失、为空或不含 `task_drafts` 返回 `403 AI_SCOPE_DENIED`，Provider 关闭 `503 AI_UNAVAILABLE`。提示注入文本仅作为标题文本。真实 LLM Provider、预算与拆解/计划端点留待 `AI-01B`..`AI-04`。详见 `50-AI-01.md`。

`AI-02` 实现拆解草案生命周期：`POST /ai/tasks/{id}/breakdowns` 生成并持久化 1..20 步草案（不写业务步骤），`PUT /ai/breakdowns/{id}` 整份替换步骤并轮换 `snapshot_hash`/确认 token，`POST /ai/breakdowns/{id}/apply` 校验 owner/状态/过期/快照/token/任务版本后同一事务创建全部步骤、推进 revision、写 `sync_changes` 与 `ai_action_audits`；同键重放返回同一结果，失败不产生部分步骤。详见 `51-AI-02.md`。

`AI-03/04` 实现计划预览与应用：`POST /ai/plans` 以确定性排程生成顺序时间块预览（`estimate_minutes` 缺省 30，范围 ≤ 7 天，最多 20 个操作；与既有时间块冲突的任务进 `conflicts`、不排程，其余进 `unplanned_task_ids`），持久化 30 分钟有效；`POST /ai/plans/{id}/apply` 要求 `accepted_operation_ids` 与持久化操作完全一致，并校验快照/token/过期/每个任务 `expected_version`，通过后同一事务创建全部 `task_time_blocks`、推进一次 revision、写 `sync_changes(entity_type='time_block')` 与 `ai_action_audits`；失败返回 `409 PLAN_STALE` 且不部分执行。详见 `52-AI-03-04.md`。

`PRIV-EXPORT-01` 实现云端导出：`POST /me/exports` 在 `REPEATABLE READ` 快照内生成 `account-export-v3` JSON（account/lists/tasks/steps/tags/reminders/time_blocks/ai_consents/habits/habit_logs/notes，`source=cloud`、`pending_mutation_ids=[]`），MVP 同步生成并返回 `202` job，同键重放；`GET /me/exports` 列表、`GET /me/exports/{id}` 状态、`GET /me/exports/{id}/download` 仅 owner 且 ready 未过期（24 小时）返回附件，过期 `410 EXPORT_EXPIRED`、未就绪 `409 EXPORT_NOT_READY`。详见 `53-PRIV-EXPORT-01.md`。

`TIME-01D` 扩展 `POST /tasks/{id}/reopen`：RRULE 任务必须用 `occurrence_id` 撤销已完成的 occurrence（`done → todo`、清空 `completed_at`、版本 +1），响应返回 `Occurrence`；缺失 `occurrence_id` `422 RECURRING_TASK_REQUIRES_OCCURRENCE`，非法/跨任务 `422 INVALID_OCCURRENCE`，未完成 `409 NOT_COMPLETED`；普通任务保持任务级 reopen。详见 `54-TIME-01D.md`。

`PRIV-STEPUP-01` 实现敏感操作复核：`POST /auth/step-up/challenges` 发送 6 位一次性码（只存哈希、10 分钟有效、每账号 15 分钟 3 次、同键重放不重发），`POST /auth/step-up` 校验最新挑战、最多 5 次尝试并返回绑定 owner 与 `account_delete` 用途的 10 分钟 HMAC token；投递走独立租赁重试队列，Worker 负责发送。详见 `55-PRIV-STEPUP-01.md`。

`PRIV-DELETE-01` 实现账号删除请求：`POST /me/deletion-requests` 要求该 step-up token 与 `acknowledge_offline_devices=true`，在同一事务内标记账号不可用、撤销全部设备会话、写 `account_deletion_requests` 与幂等结果，返回 `202` `account-deletion` 契约对象；无效 token `403 STEP_UP_REQUIRED`、ack 缺失 `422`；删除后旧设备认证/同步/导出/重试均返回不可重试 `401 ACCOUNT_DELETED`。详见 `56-PRIV-DELETE-01.md`。

`GOAL-03a` 新增只读目标拆解预览：`POST /ai/goals/{goalId}/breakdowns/preview` 返回里程碑建议但不写数据，需客户端显式添加；详见 `105-GOAL-03a.md`。

`AI-CONSENT-01` 实现长期 AI 数据授权：`GET /ai/consent` 返回 `{allowed_scopes, updated_at}`，`PUT /ai/consent`（`Idempotency-Key`）整份替换授权，白名单 `task_drafts/plan_preview/task_notes/calendar_free_slots`，空数组撤销；`POST /ai/parse` 的 `allowed_scopes` 必须命中持久化授权并包含 `task_drafts`，否则 `403 AI_SCOPE_DENIED`。授权不写同步状态且随导出导出。详见 `57-AI-CONSENT-01.md`。

`PRIV-CLEANUP-01` 实现删除后的保留期清理（无 API 变更）：Worker 定时清理已接受且超过保留期（默认 30 天，可配置）的删除请求对应账号业务数据，保留 `users` 墓碑与 `account_deletion_requests` 审计并记录 `completed_at`；失败写 `last_error_code` 且不阻塞其他账号。详见 `58-PRIV-CLEANUP-01.md`。

`SEC-01A` 服务端安全基线：所有响应附加 `X-Content-Type-Options/X-Frame-Options/Referrer-Policy` 与默认 `Cache-Control: no-store`；未处理异常返回 500 `INTERNAL_ERROR`（无堆栈）；`Content-Length` > 1 MiB 返回 `413 PAYLOAD_TOO_LARGE`；`/ai/*` 按 owner 固定窗口限流（默认 60 次/分钟，`AI_RATE_LIMIT_PER_MINUTE` 可配置），超限 `429 RATE_LIMITED` + `Retry-After`，各 AI 端点契约补充 429。详见 `59-SEC-01A.md`。

习惯（V1.1 模块）契约：`GET/POST /habits`、`GET/PATCH/DELETE /habits/{id}`（schedule 校验、版控、幂等、`If-Match` 软删）；`PUT /habits/{id}/logs/{date}`（同日唯一 upsert，显式补签）与 `GET /habits/{id}/logs`（必填日期窗口 ≤366 天）；`GET /habits/{id}/streak?through=YYYY-MM-DD` 按“done 且达到目标数量”的连续天数返回 `current_streak/longest_streak`（跳过/低量断点、无节假日例外）。云端导出自 `account-export-v2` 起包含 `habits` 与 `habit_logs`。`/sync/push` 已支持 `habit`、`habit_log`（版本校验、软删墓碑、同日日志冲突、`paused` 暂停字段），客户端打卡/暂停 UI 与提醒见 `HAB-01I`。详见 `68-HAB-01A.md`、`69-HAB-01B.md`、`70-HAB-01C.md`、`71-HAB-01D.md`、`72-HAB-01E.md`。

## 3. Task 示例

### POST /tasks

```json
{
  "id": "018f4400-1234-7000-8000-000000000001",
  "list_id": "018f4400-1234-7000-8000-000000000002",
  "title": "交项目报告",
  "description": "附上技术图",
  "priority": 3,
  "due_at": "2026-11-06T07:00:00Z",
  "due_local_date": null,
  "time_zone": "Asia/Shanghai",
  "estimate_minutes": 60
}
```

响应 `201` 为 OpenAPI `Task` 对象本身；`400` 幂等键格式错误，`401` 未认证或账号已删除，`404` 清单不属于当前用户或已删除，`409` 相同幂等键对应不同请求或任务 ID 冲突，`422` 任务字段非法。错误响应使用 `error/request_id` 结构。创建任务要求有效 JWT 的 `sub`、UUID 格式 `Idempotency-Key`；owner 不从请求体读取。

### PATCH /tasks/{id}

```json
{"expected_version":7,"patch":{"title":"提交报告","priority":2}}
```

只修改明确列出的字段；对可空字段 `null` 表示清空；响应带新 version；基线已改变返回 `409 CONFLICT`，附服务器版本和可安全披露的字段差异。

## 4. 任务生命周期

完成 API：`POST /tasks/{id}/complete` body `{"expected_version":7,"occurrence_id":null,"completed_at":"2026-11-03T10:00:00Z"}`。服务端以受信时间约束进行修正，普通任务使用 status=done，循环任务必须指定发生实例或先明确 occurrence。

软删：`DELETE /tasks/{id}` 携带 `If-Match` 或 body/查询中的版本不建议混用，**统一建议 `If-Match: "v7"`**（或 `expected_version` 的专用 delete POST，如客户端不方便）。实际 OpenAPI 实施时统一方式，不允许多个端各用一个。

## 5. 同步 API

### POST /sync/push

```json
{
  "device_id": "device-uuid",
  "mutations": [
    {"mutation_id":"m1-uuid", "entity_type":"task", "entity_id":"task-uuid", "op":"upsert", "base_version":0, "payload":{"title":"买水果","list_id":"inbox-uuid"}}
  ]
}
```

响应逐项 `accepted/duplicate/conflict/rejected`，含 `entity_version/server_entity/retryable`。服务端每条 mutation 独立原子，批次不保证全部原子；客户端只能移除 `accepted/duplicate` 的 outbox 项；对冲突放入冲突队列。

### GET /sync/pull?cursor=X&limit=200

```json
{
  "changes": [{"revision":123,"change_index":0,"entity_type":"task","entity_id":"uuid","op":"upsert","version":8,"payload":{"...":"完整投影"}}],
  "next_cursor":"opaque-abc",
  "has_more":false,
  "server_time":"2026-11-03T10:00:00Z"
}
```

cursor 只作为服务端生成的 token，客户端不得自造或按时间戳求下一个；无权用户看不到其他用户数据。超过保留窗口返回 `410 CURSOR_EXPIRED`，需引导安全 bootstrap。

## 6. AI API

AGT-00.1 契约状态：`/ai/parse|plans|breakdowns|consent` 是现有 .NET 服务端远端规则型 AI API；新桌面 Agent 由本地 Rust + SQLite 执行，保留这些远端路由以兼容旧流程，同一操作不能同时走本地提交和远端 apply。

**AGT-01 Gateway（已实现并登记 OpenAPI）：**
- `GET /ai/capabilities`：鉴权后返回 provider/model 能力、数据类别、scope、限额和当前用户每日预算用量；不返回密钥或内部端点。
- `GET /ai/config`：返回安全的模型能力/策略/价格配置；不返回 API key、Authorization 头或内部 base URL。
- `POST /ai/inference`：服务端鉴权 → 数据类别/scope 精确匹配 → 持久化 `gateway_scopes` 校验 → 原子每日调用/token/费用**准入预留** → Provider 调用。`limits.budget_policy=admission`：同一 owner 的预留串行化；完成后按 Provider 报告的实际用量计入当日，超预估可使 `tokens_used/cost_used` 高于每日准入值，后续调用返回 `429 BUDGET_EXCEEDED`。它不是供应商账单的硬上限，失败且用量未知时不能推断免费。`stream=true` 返回 SSE `start/delta/usage/final/error`；`json_object` 在完整结果通过 JSON Schema 校验前不发送任何 `delta`，无效结果仅发送安全 `error`；`text` 可增量发送。非流式返回结构化或文本结果。缺失、空、未知、撤销或不匹配的 `allowed_scopes` 一律 `403 AI_SCOPE_DENIED`，不调用 Provider、不扣预算。
- `POST /ai/inference/{id}/cancel`：仅 owner 可取消进行中的推理；未知/已完成/其他 owner 返回 `404 INFERENCE_NOT_FOUND`；客户端断线会取消 Provider 流并记录 `disconnected`。
- `GET /ai/usage`：只返回当前 owner 的脱敏用量记录与每日汇总（request_id、purpose、provider、model、tokens、cost、status、latency），不保存/不返回 prompt、输入、输出或密钥。
- 数据类别与 scope 一一映射：`user_input → input.current`、`task_projection → tasks.read`、`note_content → notes.content`、`calendar_free_slots → calendar.read`；`goals.read` 用于既有目标拆解路由的外部 Provider 门禁。请求中的 `allowed_scopes` 必须与实际载荷类别精确相等，且全部包含在服务端持久化 `gateway_scopes` 中。
- `PUT /ai/consent` 在保留旧 `allowed_scopes` 的同时支持 `gateway_scopes`；更新未携带或携带空 `gateway_scopes` 时按默认拒绝清空云传输许可。缺少必需 scope 时仍返回 `403 AI_SCOPE_DENIED`。
- Provider 通过 `IAiInferenceProvider` 抽象：`openai_compatible`（OpenAI/DeepSeek/Qwen/本地兼容 `/chat/completions`）与 `mock`（仅开发/测试，绝不被真实 Provider 自动回退）。能力、价格、超时、每日调用/token/费用上限由服务端配置；密钥只在服务端配置/Secret 中使用，日志仅记录 request_id、provider、model、状态、token/延迟/错误码。
- 既有规则型 `/ai/parse|breakdowns|plans` 及目标拆解继续使用本地规则实现，规则型 Provider 显式声明 `UsesExternalModel=false`。其他 Provider 即使遗漏声明也默认视为外部模型，必须先获得对应持久化 gateway scope（parse：`input.current`；breakdown：`tasks.read` + 可选 `input.current`；plan：`tasks.read`+`calendar.read`；goal preview：`goals.read` + 可选 `input.current`），否则 `403 AI_SCOPE_DENIED`，Provider 不会被调用。
- Gateway 错误码：`AI_DISABLED(503)`、`AI_SCOPE_DENIED(403)`、`BUDGET_EXCEEDED(429)`、`MODEL_NOT_ALLOWED(422)`、`MODEL_CAPABILITY_UNSUPPORTED(422)`、`CONTEXT_LIMIT_EXCEEDED(422)`、`MODEL_SCHEMA_INVALID(502)`、`PROVIDER_ERROR(502)`、`PROVIDER_UNAVAILABLE(503)`、`MODEL_TIMEOUT(504)`、`INFERENCE_CANCELLED(409)`、`RATE_LIMITED(429)`、`INFERENCE_NOT_FOUND(404)`。

### POST /ai/parse

```json
{"input":"下周五下午3点提交报告，提前一天提醒", "context":{"time_zone":"Asia/Shanghai","now":"2026-11-03T06:00:00Z"},"allowed_scopes":["task_drafts"]}
```

响应 `{"intent":"create_task","drafts":[{"title":"提交报告","due_at":"...","time_zone":"Asia/Shanghai","reminders":[...]}],"assumptions":[],"unresolved_fields":[]}`。模型输出必须先 schema 校验。用户修改草稿后需以人工值为准。

### POST /ai/plans

body `{"task_ids":[...],"range_start":"...","range_end":"...","consent_scope":"tasks.calendar"}`；响应 `plan_id/expires_at/snapshot_hash/operations/conflicts/unplanned/explanation`。

### POST /ai/plans/{id}/apply

body `{"snapshot_hash":"...","accepted_operation_ids":[...],"confirmation_token":"short-lived-bound-to-plan"}`；服务端从已存储计划校验白名单操作，不信任客户端重新提交任意操作；**V1.0 要求 accepted_operation_ids 与草案全部操作一致**。若未来支持选择子集，须先重新校验并签发新的子集快照；已过期/对象版本变化返回 `409 PLAN_STALE`，不部分执行。

### SPEC-01 扩展端点

- 任务拆解：`POST /ai/tasks/{id}/breakdowns` 读取已授权任务并持久化最多 20 步草案；`PUT /ai/breakdowns/{id}` 用原 `snapshot_hash` 整份替换步骤并返回新快照；`POST /ai/breakdowns/{id}/apply` 以短期确认 token 整组写步骤。所有写端点有幂等键；任务 owner、`expected_version`、草案过期和重复提交在服务端验证，失败不产生部分步骤。
- 云端导出：`POST /me/exports` 幂等启动；状态 `pending/ready/failed/expired`；`GET /me/exports/{id}/download` 仅在 ready 且 24 小时有效期内可用。返回 `account-export-v1` JSON，`snapshot_at` 表明已提交数据边界。本地离线导出由客户端实现并标记 pending mutation。
- 账号删除：`POST /me/deletion-requests` 需要近期身份复核的 token、`acknowledge_offline_devices=true` 和幂等键。返回 `202 accepted` 后当前及其他设备会话均失效。旧设备认证或同步返回不可重试 `ACCOUNT_DELETED`；不自动清空其本地数据。备份/日志清理期限由发布前版本化政策定义。

## 7. 统一错误响应

```json
{
  "error": {"code":"VERSION_CONFLICT", "message":"任务已在其他设备修改", "details":{"entity_id":"...","server_version":8}, "retryable":false},
  "request_id":"req-uuid"
}
```

建议错误码：`VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VERSION_CONFLICT`, `IDEMPOTENCY_MISMATCH`, `CURSOR_EXPIRED`, `PLAN_STALE`, `BREAKDOWN_STALE`, `ACCOUNT_DELETED`, `EXPORT_NOT_READY`, `EXPORT_EXPIRED`, `AI_UNAVAILABLE`, `AI_SCOPE_DENIED`, `QUOTA_EXCEEDED`, `RATE_LIMITED`, `INTERNAL_ERROR`, `AI_DISABLED`, `BUDGET_EXCEEDED`, `MODEL_NOT_ALLOWED`, `MODEL_CAPABILITY_UNSUPPORTED`, `CONTEXT_LIMIT_EXCEEDED`, `MODEL_SCHEMA_INVALID`, `PROVIDER_ERROR`, `PROVIDER_UNAVAILABLE`, `MODEL_TIMEOUT`, `INFERENCE_CANCELLED`, `INFERENCE_NOT_FOUND`。API 错误不返回内部 SQL/密钥/堆栈。

## 8. API 质量门禁

- OpenAPI lint 通过；客户端模型由契约生成或严格手写对齐。
- 所有修改端点有 idempotency/expected_version/owner_id 约束测试。
- 统一时间与 null 语义；每次改 schema 必须更新 contract test 和 migration。
- AI API 强制最小授权并且返回可重放、可校验的草案/计划，不用自由文本作为执行业务参数。
