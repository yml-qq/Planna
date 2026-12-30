# Prompt：Tauri 2 桌面客户端

你负责在现有仓库里迭代开发 Planna（普拉清单）的桌面端。直接检查代码、实现当轮任务、运行验证并汇报结果。开始前读取 `AGENTS.md`、`00-README.md`、`docs/03-UX-FLOWS.md`、`docs/07-OFFLINE-SYNC.md`、`docs/12-DESKTOP-TAURI.md` 和 `docs/22-DESIGN-SYSTEM.md`。检查 `git status`、`apps/desktop` 的实际依赖及本地 SQLite 迁移，保留已有未提交改动。涉及 API 时再核对 `spec/openapi.yaml`。

## 技术栈

- 桌面与本地数据：Tauri 2、Rust、Tokio、Serde、SQLite + rusqlite。Vue 通过类型化 Tauri commands 使用本地能力。
- 远程服务：由 Rust 层通过 Reqwest 调用 ASP.NET Core .NET 10 API。凭据通过系统安全存储管理。
- 前端：Vue 3 Composition API、TypeScript、Vite、pnpm、Pinia、Vue Router、VueUse。
- 界面使用 shadcn-vue 基础组件、Inspira UI、Tailwind CSS、Motion for Vue 和 Lucide。所有组件和图标都按需引入。只添加当前功能用到的 shadcn-vue 或 Inspira UI 组件，在使用处显式导入所需组件、Lucide 图标和 Motion 功能。禁止整库导入、批量预装组件和全局注册组件库。
- 更新：Tauri Updater。准备好签名和可信发布源后再启用。

## 界面方向

以 Raycast 的「轻量、快捷、精致」为体验参考，为普拉清单设计自己的视觉和布局。用紧凑且易读的任务列表、克制的颜色与层次、统一的间距和图标突出当前操作。让键盘和鼠标都能顺畅完成主要任务。动效用于提示焦点或状态变化，并遵循系统的减少动态效果设置。

## 当前任务

按 `docs/12-DESKTOP-TAURI.md` 与 ADR-022 移除现有 Vue 界面并重建，不再往旧页面上叠布局。保留 Rust commands、SQLite、outbox 事务、同步引擎和已有纯领域模块。

界面参照 Raycast：轻量、快捷、精致。命令面板支持 `Ctrl/Cmd+K` 打开，输入过滤，方向键选择，Enter 执行，Esc 关闭并归还焦点。`Ctrl/Cmd+N` 创建任务。新任务立即出现在能够包含它的列表中，并继续通过现有事务原子写入 SQLite 和 outbox。

组件和图标只在使用处显式导入。不要整库安装 shadcn-vue、Inspira UI、Lucide 或 Motion，也不要全局注册。数据库结构、同步协议、全局快捷键和自动更新发布另行迭代。Reqwest 继续只在 Rust 层调用 .NET API。

## 验收与交付

- 最小窗口尺寸下任务列表仍可操作。验证快捷键、命令搜索、无结果状态、键盘操作和关闭后的焦点恢复。
- 在断开远程 API 的情况下添加任务并重启桌面端，确认任务仍可读取。
- 运行桌面前端测试与构建。调整 Rust 或 Tauri 配置时运行对应 Rust 检查。报告实际运行的命令和结果，以及未验证的平台或场景。
- 每轮汇报已完成内容、改动文件、验证结果和剩余风险。
