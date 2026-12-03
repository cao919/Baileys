# 文档与部署脚本变更说明

本文件记录 WhatsApp 网关控制台在本次交付中涉及的**全部文档与部署脚本变更**，用于说明变更原因、变更前后差异、影响范围、兼容性注意事项，并列出未完成或待确认事项。所有变更已提交至分支 `dashboard/deploy`（提交 `2fe85d448c`），基于上游 `WhiskeySockets/Baileys` 的 `master`（`8e2544459b`，v7.0.0）。

> 说明：相对上游仓库，`Dashboard/` 整体为新增目录，因此"变更前后"以**本次交付会话的初始状态**为基线，而非 git diff 中的 `/dev/null`。

---

## 1. 变更清单总览

| 序号 | 文件 | 类型 | 状态 | 变更摘要 |
| --- | --- | --- | --- | --- |
| A1 | `Dashboard/README.md` | 主文档 | 修改 | 修正生产路径、启动方式、会话目录、运维与排障命令，并链接完整部署文档 |
| B1 | `Dashboard/deploy/README.md` | 部署文档 | 新增 | 277 行中文生产部署文档，覆盖环境、配置、流程、验证、排障 |
| C1 | `Dashboard/deploy/setup-prod.ps1` | 部署脚本 | 新增/多次迭代 | 一键部署主脚本，自定位、生成启动脚本、装依赖、重建 junction、重启、验证 |
| C2 | `Dashboard/deploy/start-node.prod.cmd` | 部署脚本 | 新增/多次迭代 | 人工交互启动模板，自定位、无代理、ingest 留空、带 `pause` |
| C3 | `Dashboard/deploy/restart-node.prod.cmd` | 部署脚本 | 新增/改写 | 由计划任务方案改为直接进程方案：杀 55002 监听 → 启动 `start-node.cmd` |
| C4 | `Dashboard/deploy/check-status.prod.cmd` | 部署脚本 | 新增/改写 | 诊断改为 Node 版本、端口、后端、IIS、应用池、日志六项检查 |

未在本次变更中修改：`src/`、`next.config.ts`、`package.json`、`web.config`（仅作为文档描述对象）。

---

## 2. 按模块分类的详细变更

### 模块 A：主文档

#### A1. `Dashboard/README.md`

**变更原因**

生产实例与早期文档描述不一致：目录从本地 `E:\public\iis\aiwhatsappmg` 迁到生产 `D:\iis\aiwhatsappmg`；Node 后端由计划任务托管改为 `start-node.cmd` 直接启动；会话目录盘符随工作目录变化。原文档中的部署步骤已不可直接执行。

**变更前后差异**

| 位置 | 变更前 | 变更后 |
| --- | --- | --- |
| 目录结构 | 无 `deploy/` 条目；`start-node.cmd` 标注为"供计划任务调用" | 新增 `deploy/` 子树（README、4 个脚本）；`start-node.cmd` 标注为"由 setup-prod.ps1 生成（后台运行）" |
| 架构图 | `→ WhatsApp（经 WA_PROXY_URL 本地代理）` | `→ WhatsApp（生产机直连，无代理）` |
| 实例说明 | IIS 物理路径 `E:\public\iis\aiwhatsappmg`；Node 由计划任务 `aiwhatsappmg-node` 开机自启；凭证 `E:\tmp\baileys-sessions` | 区分本地打包目录 `E:\public\iis\aiwhatsappmg` 与生产目录 `D:\iis\aiwhatsappmg`；Node 由 `start-node.cmd` 直接启动、计划任务可选；凭证 `D:\tmp\baileys-sessions`；新增一键脚本条目 |
| 部署步骤 2 | `cp -r .next dist node_modules ...`（复制 `node_modules`） | 移除 `node_modules`（其 pnpm 软链接指向开发机），改为复制 `.next dist public package.json pnpm-lock.yaml .npmrc next.config.ts web.config` 及 `deploy/` |
| 部署步骤 5/6 | `New-Website ... -PhysicalPath 'E:\public\...'`；`New-Item ... 'E:\tmp\...'` | 均改为 `D:\iis\aiwhatsappmg` 与 `D:\tmp\baileys-sessions` |
| 部署步骤 7 | 手工编写 `start-node.cmd`，含 `WA_PROXY_URL=http://127.0.0.1:10793` | 改为以管理员身份运行 `setup-prod.ps1`，由脚本生成无代理的 `start-node.cmd`；说明顶部两个回调变量留空即禁用回调 |
| 部署步骤 8 | 注册计划任务，Execute 为 E: 路径 | Execute 改为 D: 路径并增加 `-WorkingDirectory` |
| 部署步骤 9 | 仅 `curl` 验证 | 增加指向 `deploy/README.md` 第 6 节完整验证清单的链接 |
| 日常运维 | `Get-ScheduledTask` / `Stop-ScheduledTask` / `Start-ScheduledTask`；日志 `E:\public\...\node.log` | `.\check-status.prod.cmd` / `.\restart-node.prod.cmd`；日志 `D:\iis\aiwhatsappmg\node.log`；更新代码时不要覆盖 `node_modules` |
| 排障表 | 6 行（502、411、SSE、二维码、超时、会话丢失），超时项建议检查代理 | 8 行，新增 `Cannot find module 'next'`、`spawn pnpm ENOENT`；502 明确为 502.3；超时项改为生产机直连优先 |

**影响范围**：阅读本文档进行部署或运维的人员；不影响运行时代码。

**兼容性注意事项**：文档中的 D: 路径仅适用于当前生产实例；其他环境需按 `deploy/README.md` 的自定位原则调整。环境变量章节（`WA_INGEST_*` 优先级、`WA_ENV` 回退规则、HTTPS/TLS 说明）保持不变。

---

### 模块 B：部署文档

#### B1. `Dashboard/deploy/README.md`（新增）

**变更原因**

原主 README 的生产章节过于简略，缺少环境要求、依赖安装细节、配置说明、完整验证方法及系统排障，且混合了本地与生产两种路径，容易误操作。需要一份独立、可执行、面向生产机的中文文档。

**文档结构（10 节）**

| 节 | 内容 |
| --- | --- |
| 1 | 架构与端口：浏览器 → IIS :55001 → ARR → Node :55002 → WhatsApp / 主系统回调；明确 Node 非 IIS 托管；凭证目录推导 |
| 2 | 环境要求：OS、Node 20、npm、pnpm 9、IIS/ARR、磁盘可写、网络直连、管理员权限、PowerShell 执行策略、ASCII/ANSI 编码警告 |
| 3 | 文件清单：4 个脚本用途；部署目录应包含/不应包含的文件 |
| 4 | 配置说明：顶部两个变量、启动脚本环境变量表、回调地址解析优先级、`localhost` 陷阱、IIS `web.config` 全文 |
| 5 | 部署流程：5 步（构建 → 打包上传 → IIS 配置 → 运行一键脚本 → 可选开机自启） |
| 6 | 验证方法：内置验证、独立诊断脚本、端到端扫码发消息验证 |
| 7 | 日常运维：状态/重启/前台启动/日志；更新代码流程 |
| 8 | 常见问题处理：12 条，覆盖 Node 缺失、模块缺失、typescript、pnpm、连接失败、502.3、411、SSE、二维码、超时、会话丢失、回调不通、sharp、junction 失效 |
| 9 | API 速查：8 个端点及鉴权说明 |
| 10 | 免责声明 |

**变更前后差异**：从无到有；主 README 原生产章节的相关内容被提炼、扩展并指向本文档。

**影响范围**：生产部署与运维人员；作为 `setup-prod.ps1` 的配套说明。

**兼容性注意事项**：文中路径、端口、变量名与脚本实现一一对应；若修改脚本中的 `$ingestUrlProd` / `$ingestSecretProd` 或端口，须同步更新本文档第 4、5、6 节。

---

### 模块 C：部署脚本

#### C1. `Dashboard/deploy/setup-prod.ps1`

**变更原因**

解决生产环境实际暴露的三个阻断问题：路径写死导致换目录失效；`--omit=dev` 跳过 `typescript` 导致 Next.js 加载 `next.config.ts` 时调用 pnpm 自动安装并因缺少 pnpm 崩溃（`spawn pnpm ENOENT`）； junction 指向开发机 pnpm 路径导致 `Cannot find module 'next'`。同时把回调配置从脚本内部移出为顶部变量。

**变更前后差异（按迭代阶段）**

| 项目 | 会话初始版本 | 最终版本 |
| --- | --- | --- |
| 部署根目录 | 硬编码 `D:\iis\aiwhatsappmg`（早期）→ `$PSScriptRoot` | `$PSScriptRoot` 自定位，脚本所在目录即部署目录 |
| 包管理器 | `pnpm install --prod` | `npm install --omit=dev --ignore-scripts` + 单独 `npm install --no-save typescript` + 全局 `npm install -g pnpm@9` 兜底 |
| 回调配置 | 写死在生成脚本的 heredoc 中 | 顶部两变量 `$ingestUrlProd` / `$ingestSecretProd`，默认空（禁用回调），插值进 `start-node.cmd` |
| `start-node.cmd` | 硬编码 `D:\iis\aiwhatsappmg`、无 NODE_HOME | 生成自定位版本：`~dp0`、`NODE_HOME`、`PATH`、清空代理、`COZE_PROJECT_ENV=PROD`、`PORT=55002` |
| junction | 硬编码哈希名 `baileys-2e7e8e8eff65846f` | 优先用已知哈希，否则扫描 `.next\node_modules\baileys-*` 动态发现，自动拆旧链接/改名冲突目录并重建 |
| 启动方式 | 计划任务 `Start-ScheduledTask`（早期）→ `Start-Process` | 保留 `Start-Process ... -WindowStyle Hidden`，前置 `netstat` 查杀 55002 监听 |
| 验证 | 仅打印 HTTP 状态和日志 | 增加 `VERIFY OK` / `VERIFY FAILED` 明确结论 |
| 窗口保持 | 无 | `Pause-Here` 函数，正常结束与三处 `exit 1` 前均调用 |
| 阶段编号 | 原 6 步含计划任务/IIS 池 | 现 6 步：环境变量 → 生成脚本 → 装依赖 → junction → 重启 → 验证 |

**影响范围**：生产机一键部署；每次重新 build 后需重跑以重建 junction。

**兼容性注意事项**：
- 必须管理员运行；使用 `-ExecutionPolicy Bypass`。
- 文件必须纯 ASCII，记事本"另存为 → ANSI"。
- 顶部变量值不得含 `$`、反引号、双引号（PowerShell 插值）。
- 回调两变量留空属于**行为变更**：此前默认配置 prod 回调地址，现在默认禁用；需显式填写才启用。
- 与计划任务方案互斥：若启用计划任务，重启后端应改用 `Stop/Start-ScheduledTask`，避免 55002 端口冲突。

#### C2. `Dashboard/deploy/start-node.prod.cmd`

**变更原因**：提供人工交互启动模板，与 `setup-prod.ps1` 生成的后台版 `start-node.cmd` 保持同一套环境变量。

**变更前后差异**

| 项目 | 变更前 | 变更后 |
| --- | --- | --- |
| 工作目录 | `cd /d E:\public\iis\aiwhatsappmg`（本地）→ `D:\iis\aiwhatsappmg`（硬编码） | `cd /d "%~dp0"` 自定位 |
| Node 路径 | 直接 `node`（依赖全局 PATH） | 先探测 `D:\nodejs\node-v20.19.0-win-x64`，回退 `D:\nodejs`，拼入 `PATH` |
| 代理 | `REM set WA_PROXY_URL=http://127.0.0.1:10793`（注释） | 显式清空 `WA_PROXY_URL` / `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` |
| 回调 | prod 写死 `https://quantaraint.com/` 与 `change-me-prod` | prod 两值留空（禁用回调），顶部注释说明如何启用 |
| 日志 | `D:\iis\aiwhatsappmg\node.log` 硬编码 | `%~dp0node.log` 自定位 |
| 交互 | 无/单 `pause` | 打印退出码与日志路径，末尾 `pause`；Node 缺失时提示并 `pause` 后退出 |

**影响范围**：临时前台调试、无 `setup-prod.ps1` 时的人工启动。

**兼容性注意事项**：与 `setup-prod.ps1` 生成的 `start-node.cmd` **不能同时运行**（都占 55002）；本模板带 `pause`，不适合后台/计划任务场景。

#### C3. `Dashboard/deploy/restart-node.prod.cmd`

**变更原因**：原脚本依赖计划任务 `aiwhatsappmg-node`，而生产实际采用直接进程方案，导致重启命令无效。

**变更前后差异**

| 项目 | 变更前 | 变更后 |
| --- | --- | --- |
| 重启方式 | `Stop-ScheduledTask` → `Start-ScheduledTask` | `netstat` 查杀 55002 监听 PID → `Start-Process` 启动同目录 `start-node.cmd` |
| 应用池 | 检查并 `Start-WebAppPool` | 移除（Node 不由 IIS 托管） |
| 依赖 | 必须存在计划任务 | 必须存在 `start-node.cmd`（由 `setup-prod.ps1` 生成） |
| 定位 | 无 | `%~dp0` 自定位 |
| 验证 | 打印 TASK/POOL 状态 | 4 步：杀进程 → 启动 → HTTP 探测 → 日志尾部 |

**影响范围**：日常重启操作。

**兼容性注意事项**：需管理员权限；若改用计划任务方案，应改回 `Stop/Start-ScheduledTask`，否则两套机制并存会冲突。

#### C4. `Dashboard/deploy/check-status.prod.cmd`

**变更原因**：原诊断脚本首项检查计划任务，与直接进程方案不符，无法反映真实运行状态。

**变更前后差异**

| 项目 | 变更前 | 变更后 |
| --- | --- | --- |
| 检查项 | 计划任务 / 应用池 / 端口 / 后端 / IIS / 日志 | Node 版本 / 端口 / 后端 / IIS / 应用池（可选）/ 日志 |
| Node 探测 | 无 | 显式设置 `NODE_HOME` 与 `PATH` 后 `node -v` |
| 定位 | 日志路径 `%~dp0node.log`（早期） | 全程 `cd /d "%~dp0"` |

**影响范围**：状态诊断，不改变系统状态。

**兼容性注意事项**：应用池项标为"optional"，IIS 未配置时显示 `POOL not found` 属正常，不影响 Node 后端判断。

---

## 3. 按阶段（版本）梳理的演进过程

| 阶段 | 触发原因 | 关键变更 | 涉及文件 |
| --- | --- | --- | --- |
| V1 | 需要可在任意目录运行的部署脚本 | 移除硬编码路径，改用 `%~dp0` / `$PSScriptRoot` | C1、C2、C4 |
| V2 | 确认生产目录为 `D:\iis\aiwhatsappmg` 而非 `D:\wa-prob` | 脚本路径按该目录生成；会话目录 `D:\tmp\baileys-sessions` | A1、C1 |
| V3 | 用户要求整合为单文件总脚本、纯 ASCII 英文注释 | 六阶段合并：永久环境变量 → 写启动脚本 → 装依赖 → 重建 junction → 重启 → 验证 | C1 |
| V4 | 要求回调地址不作为硬编码 | 顶部两变量，生成脚本时插值 | C1、C2 |
| V5 | 要求执行完不关闭窗口 | `Pause-Here` 覆盖正常与异常退出路径 | C1 |
| V6 | 截图报错 `TypeScript as it was not found` + `spawn pnpm ENOENT` | 单独装 typescript、全局装 pnpm；主依赖与 dev 依赖分步安装 | C1 |
| V7 | 首次验证只需扫码与发消息，不管回传 | 两变量默认留空，回调禁用 | C1、C2、B1 |
| V8 | 要求整合最终脚本与完善中文部署文档 | 统一为直接进程方案；junction 动态发现；新建 277 行部署文档；主 README 对齐 | A1、B1、C1–C4 |
| V9 | 主分支保持原样、提交到自有仓库分支 | 官方源改名 `upstream`，添加 `origin`，新建 `dashboard/deploy` 分支并提交 104 个文件 | 仓库配置（无文件变更） |

追溯信息：提交 `2fe85d448c`；分支 `dashboard/deploy` → `origin/dashboard/deploy`；`origin` = `https://github.com/cao919/Baileys.git`，`upstream` = `https://github.com/WhiskeySockets/Baileys`；本地与远端 `master` 均停在 `8e2544459b`。

---

## 4. 影响范围与兼容性汇总

| 维度 | 结论 |
| --- | --- |
| 运行时代码 | 未修改 `src/`、`next.config.ts`、`package.json`、`web.config`；行为变更全部来自部署脚本与文档 |
| 生产部署 | 必须按 `deploy/README.md` 第 5 节执行；`master` 分支不受影响，可继续 `git pull upstream master` |
| 回调行为 | **有行为变更**：默认由"配置 prod 回调"改为"回调禁用"，需显式填两变量才启用 |
| 启动机制 | 直接进程为主；计划任务为可选，二者不可同时管理同一端口 |
| 路径依赖 | 脚本自定位，但 `setup-prod.ps1` 顶部变量仍引用固定 Node 路径 `D:\nodejs\...`，换机器需调整 |
| 编码 | 所有 `.cmd`/`.ps1` 为纯 ASCII；记事本必须另存为 ANSI，UTF-16 会导致脚本无法解析 |
| 凭据安全 | 提交前已检查：无 `.env`、无 auth state、无 token；`.npmrc` 仅含 registry 与网络参数 |

---

## 5. 未完成 / 待确认事项清单

| # | 事项 | 当前状态 | 需谁确认 / 下一步 |
| --- | --- | --- | --- |
| 1 | 生产机实际运行 `setup-prod.ps1` 并确认 `STATUS 200` + `VERIFY OK` | 未完成；本地仅做语法与插值验证 | 用户在 `D:\iis\aiwhatsappmg` 管理员 PowerShell 执行，输出贴回 |
| 2 | 端到端扫码、发消息验证（第 6.3 节） | 未完成 | 用户在生产机打开 `:55001`，扫码并收发一条消息 |
| 3 | prod 回调地址与 HMAC 密钥的真实值 | 待提供；当前留空（回调禁用） | 用户向主系统方获取，填入 `setup-prod.ps1` 顶部两变量并重跑 |
| 4 | 主系统回调地址是否应为 `http://localhost:5300` | 待确认；用户曾提及本地地址，但若主系统不在同机则该值错误 | 确认主系统部署位置；同机可用 localhost，否则填内网/公网可达地址 |
| 5 | 是否启用开机自启计划任务 | 未决；当前直接进程方式在机器重启后不会自动恢复 | 用户决定；如需自启按文档第 5 节步骤 5 注册 |
| 6 | 生产机 Node 机器级 PATH 是否持久生效 | 待确认；新开 cmd 中 `node -v` 曾返回"不是内部或外部命令"，但脚本内部可运行 Node v20.19.0 | 用户在新开的 cmd 执行 `node -v` 确认；必要时重新登录或检查机器 PATH |
| 7 | 重新 build 后 junction 动态发现是否在生产机上正常工作 | 代码已实现，未在真实变更后的 `.next` 上验证 | 下次 build 后重跑 `setup-prod.ps1`，确认输出 `JUNCTION_OK` |
| 8 | `sharp` 二进制缺失（`--ignore-scripts` 影响） | 已知限制；不影响二维码、扫码、文本收发 | 仅当日志出现 sharp 报错时执行 `npm install sharp --registry=https://registry.npmmirror.com` |
| 9 | `git-credential-manager.exe` 缺失警告 | 推送成功且追踪关系正常，但凭据管理组件路径异常 | 若后续 push 报认证错误，重新配置 Git 凭据管理器 |
| 10 | `WA_GATEWAY_KEY` / `WA_ACCOUNT_ID` 是否启用 | 未配置；当前对外接口开放 | 按安全需求决定；配置后需在请求头带 `X-Gateway-Key` |

---

## 6. 追溯与回滚

- 本次全部变更位于单个提交：`2fe85d448c feat(dashboard): add WhatsApp gateway console and production deploy scripts`。
- 回退到变更前的仓库状态：`git checkout master`（`master` 仍为上游 `8e2544459b`，不含 Dashboard）。
- 回退单个文档/脚本：`git checkout 8e2544459b -- Dashboard/deploy/setup-prod.ps1`（该文件在上游不存在，需用 `git restore --staged` + 删除，或直接 `git checkout HEAD~1 -- <file>` 视所在分支而定）。
- 查看完整变更：`git show 2fe85d448c --stat` 与 `git diff upstream/master..dashboard/deploy`。
