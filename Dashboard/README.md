# WhatsApp 网关控制台

基于 WhatsApp 多设备协议实现的网页控制台：扫码配对、消息收发、聊天列表、联系人选择、实时状态与日志流。前端为 Next.js 16 / React 19 / TypeScript / Tailwind 4，运行时依赖 `baileys@7.0.0`。

## 功能

- **扫码配对**：手机 WhatsApp「关联设备」扫码登录，凭据持久化，刷新或重启可恢复会话。
- **消息收发**：向带国家区号的号码发送文本消息，实时接收 1v1 消息。
- **聊天列表**：同步已有会话，支持搜索、点选过滤消息并自动填入收件号码。
- **联系人选择**：按姓名或号码搜索已有联系人，选中后填入发送框。
- **历史同步**：可开关是否拉取完整历史；切换时重建连接并保留凭证。
- **会话管理**：开始 / 停止（保留凭证）/ 重置（清除凭证重新扫码）。
- **实时控制台**：SSE 推流连接状态、二维码、日志与消息流，并有 3 秒轮询兜底。

## 目录结构

```
Dashboard/
├── src/
│   ├── app/api/            # 会话与消息 API
│   ├── components/         # 控制台界面与 shadcn/ui 组件
│   └── lib/wa/             # 会话管理器（连接、重连、历史、消息）
├── scripts/                # build.sh / start.sh
├── dist/server.js          # tsup 打包后的 Node 服务器
├── .next/                  # Next.js 生产构建产物
├── web.config              # IIS URL Rewrite 反向代理规则
├── deploy/                 # 生产部署脚本与部署文档
│   ├── README.md           # 完整部署文档
│   ├── setup-prod.ps1      # 一键部署主脚本
│   ├── start-node.prod.cmd # 人工启动模板
│   ├── restart-node.prod.cmd
│   └── check-status.prod.cmd
└── start-node.cmd          # 由 setup-prod.ps1 生成（后台运行）
```

## 本地开发

要求 Node.js ≥ 20、pnpm 9。

```bash
pnpm install
pnpm run dev            # http://localhost:5000
```

如需通过本地代理连接 WhatsApp（例如 Clash 的混合端口 10793）：

```bash
WA_PROXY_URL=http://127.0.0.1:10793 pnpm run dev
```

## 生产构建

```bash
pnpm run build
```

该命令依次执行 `pnpm install`、`pnpm next build` 和 `pnpm tsup`，生成 `.next/` 与 `dist/server.js`。本地试运行：

```bash
COZE_PROJECT_ENV=PROD PORT=5000 pnpm run start
```

## IIS 部署（当前实例）

> **完整生产部署文档见 [`deploy/README.md`](deploy/README.md)**，包含环境要求、依赖安装、配置说明、部署流程、验证方法与常见问题处理。本次变更的原因、前后差异与待确认事项见 [`deploy/CHANGES.md`](deploy/CHANGES.md)。以下为快速概览。

### 架构

```
浏览器 → IIS 站点 aiwhatsappmg (:55001)
       → URL Rewrite + ARR 反向代理
       → Node 服务器 dist/server.js (:55002)
       → WhatsApp（生产机直连，无代理）
```

- IIS 站点：`aiwhatsappmg`，绑定 `*:55001`；本地打包目录 `E:\public\iis\aiwhatsappmg`，生产目录 `D:\iis\aiwhatsappmg`。
- Node 后端：监听 `127.0.0.1:55002`，由 `start-node.cmd` 直接启动；可选注册计划任务 `aiwhatsappmg-node` 实现开机自启。
- 会话凭证（PROD）：`D:\tmp\baileys-sessions`（`path.join('/tmp', ...)` 在 Windows 上落到当前盘符根目录）。
- 一键部署脚本：`deploy/setup-prod.ps1`（自定位，需在部署目录以管理员身份运行）。

### 前置条件

- IIS 已安装并运行（`W3SVC`）。
- 已安装 **URL Rewrite** 与 **Application Request Routing (ARR)**。
- 本机有 Node.js ≥ 20 与 pnpm 9，具备管理员权限。

### 部署步骤

1. 在开发目录构建：

   ```bash
   cd E:\work\dcl\whatapp\Dashboard
   pnpm run build
   ```

2. 复制运行所需文件到 IIS 目录（**不要复制 `node_modules`**，其中的 pnpm 软链接指向开发机路径，需在服务器上重新安装）：

   ```bash
   cp -r .next dist public package.json pnpm-lock.yaml .npmrc next.config.ts web.config "E:/public/iis/aiwhatsappmg/"
   cp -r deploy "E:/public/iis/aiwhatsappmg/"
   ```

3. 确认 `web.config` 包含反向代理规则：

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <configuration>
     <system.webServer>
       <rewrite>
         <rules>
           <rule name="ReverseProxyToNode" stopProcessing="true">
             <match url="(.*)" />
             <action type="Rewrite" url="http://127.0.0.1:55002/{R:1}" />
           </rule>
         </rules>
       </rewrite>
     </system.webServer>
   </configuration>
   ```

4. 启用 ARR 代理（管理员 PowerShell）：

   ```powershell
   Import-Module WebAdministration
   Set-WebConfigurationProperty -pspath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True'
   ```

5. 确认 IIS 站点绑定（如已存在可跳过；生产目录为 `D:\iis\aiwhatsappmg`）：

   ```powershell
   New-Website -Name 'aiwhatsappmg' -Port 55001 -PhysicalPath 'D:\iis\aiwhatsappmg' -ApplicationPool 'aiwhatsappmg'
   ```

6. 准备生产会话目录：

   ```powershell
   New-Item -ItemType Directory -Force -Path 'D:\tmp\baileys-sessions'
   ```

7. 在部署目录以管理员身份运行一键脚本（生成 `start-node.cmd`、装依赖、重建 junction、启动并验证）：

   ```powershell
   cd D:\iis\aiwhatsappmg
   powershell -ExecutionPolicy Bypass -File setup-prod.ps1
   ```

   `setup-prod.ps1` 顶部两个变量用于配置主系统回调；留空则只验证扫码/发消息。详见 [`deploy/README.md`](deploy/README.md)。

8. （可选）注册开机自启计划任务，指向同目录的 `start-node.cmd`：

   ```powershell
   $action = New-ScheduledTaskAction -Execute 'D:\iis\aiwhatsappmg\start-node.cmd' -WorkingDirectory 'D:\iis\aiwhatsappmg'
   $trigger = New-ScheduledTaskTrigger -AtStartup
   $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
   Register-ScheduledTask -TaskName 'aiwhatsappmg-node' -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force
   Start-ScheduledTask -TaskName 'aiwhatsappmg-node'
   ```

9. 验证：

   ```bash
   curl http://localhost:55001/api/session/status
   ```

   打开 `http://localhost:55001`，页面出现二维码后用手机扫码。完整验证清单见 [`deploy/README.md`](deploy/README.md) 第 6 节。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | Node 服务器监听端口，生产部署为 `55002` |
| `COZE_PROJECT_ENV` | `PROD` 使用生产模式并把凭证写到 `E:\tmp\baileys-sessions`；未设置时为开发模式并使用 `Dashboard/.sessions` |
| `WA_PROXY_URL` | WhatsApp 连接的 HTTP 代理地址，如 `http://127.0.0.1:10793`；不设置则直连 |
| `HOSTNAME` | Next.js 应用主机名，默认 `localhost` |
| `DEPLOY_RUN_PORT` | `scripts/start.sh` 使用的端口，默认 5000；IIS 部署由 `PORT` 控制 |
| `WA_ENV` | 环境标识 `dev` / `staging` / `prod`，决定主系统回调地址选择（推荐设置） |
| `WA_INGEST_URLS` | 主系统回调地址 JSON 映射，一次配齐多环境：`{"dev":"…","staging":"…","prod":"…"}` |
| `WA_INGEST_SECRETS` | 回调签名密钥 JSON 映射，键同上 |
| `WA_INGEST_URL` | 显式单地址（最高优先级，兼容旧配置） |
| `WA_INGEST_URL_DEV` / `_STAGING` / `_PROD` | 单环境地址变量（优先级低于 JSON 映射） |
| `WA_INGEST_SECRET` / `_DEV` / `_STAGING` / `_PROD` | 单环境签名密钥变量 |
| `WA_ACCOUNT_ID` | 回调里的 `accountId`；缺省回落到已登录账号 JID |
| `WA_GATEWAY_KEY` | 网关鉴权密钥；设置后 `send` / `send-document` 需带 `X-Gateway-Key` |
| `WA_RATE_LIMIT_ENABLED` / `_PER_MINUTE` / `_PER_HOUR` | 出站限速开关与阈值（默认开、每分钟 ≤6、每小时 ≤60） |
| `WA_MEDIA_MAX_BYTES` | 出站文档大小上限字节（默认 100MB） |

### 主系统回调多环境配置

推荐用**一个** `WA_INGEST_URLS` 变量一次配齐所有环境地址：

```bat
set WA_INGEST_URLS={"dev":"http://localhost:5300","staging":"https://markingtest.quantaraint.com","prod":"https://quantaraint.com/"}
```

密钥同理：

```bat
set WA_INGEST_SECRETS={"dev":"dev-secret","staging":"staging-secret","prod":"prod-secret"}
```

启动时按当前环境自动取对应地址与密钥，无需改代码。

地址解析优先级（从高到低）：

1. `WA_INGEST_URL` —— 显式单地址，最高优先级，兼容旧配置；
2. `WA_INGEST_URLS` —— JSON 多环境映射；
3. `WA_INGEST_URL_DEV/_STAGING/_PROD` —— 单环境变量；
4. 都未配置 → 回调禁用，入站/出站回传不发送。

环境判定（`WA_ENV` 未设置时的回退）：

- 显式 `WA_ENV=dev|staging|prod` 优先；
- 未设置 `WA_ENV` 时回退复用 `COZE_PROJECT_ENV`：等于 `PROD` → `prod`，否则 → `dev`。

适用场景：同一套 `start-node.cmd` 用 `WA_ENV` 区分——`dev` 打到 `http://localhost:5300`，`staging` 打到 `markingtest.quantaraint.com`，`prod` 打到 `quantaraint.com`。生产 `start-node.cmd` 已含 `COZE_PROJECT_ENV=PROD`，因此不显式设 `WA_ENV` 也会自动选择 `prod`。

HTTPS：回调与文档 `url` 下载使用 Node 原生 `fetch`，默认开启 TLS 证书校验，可正确处理 `https://` 地址（含 `quantaraint.com`、`markingtest.quantaraint.com`）。自签名证书需自行配置受信 CA 或临时 `NODE_TLS_REJECT_UNAUTHORIZED=0`（不推荐）。注意回调与文档下载走直连，不使用 `WA_PROXY_URL`（该代理仅供 WhatsApp 长连接）；若主系统必须经代理访问，需另行增加代理配置。

## 日常运维

在部署目录（生产为 `D:\iis\aiwhatsappmg`）：

```powershell
# 查看状态
.\check-status.prod.cmd

# 重启后端
.\restart-node.prod.cmd

# 查看日志
Get-Content 'D:\iis\aiwhatsappmg\node.log' -Tail 50
```

更新代码后：在 `Dashboard` 执行 `pnpm run build`，重新复制 `.next`、`dist`、`package.json` 到部署目录（**不要覆盖 `node_modules`**），再运行 `setup-prod.ps1` 重建 junction 并重启。完整运维说明见 [`deploy/README.md`](deploy/README.md) 第 7 节。

## 排障

常见问题与处理详见 [`deploy/README.md`](deploy/README.md) 第 8 节。摘要：

| 现象 | 原因与处理 |
| --- | --- |
| IIS 返回 502.3 | ARR 未启用或 Node 未监听 55002 |
| `Cannot find module 'next'` | `node_modules` 缺失，运行 `setup-prod.ps1` 安装 |
| `spawn pnpm ENOENT` | pnpm 未安装，运行 `setup-prod.ps1` 全局安装 |
| POST 请求返回 411 | IIS 要求带 `Content-Length`；调用 API 时带 JSON body，例如 `-d '{}'` |
| 页面状态刷新慢 | IIS 会缓冲 SSE，前端有 3 秒轮询兜底，属正常现象 |
| 二维码过期 | 点击页面「重置」重新生成 |
| 连接一直超时 | 生产机通常直连，确认 `WA_PROXY_URL` 留空；如需代理则检查端口与代理软件 |
| 会话丢失 | PROD 凭证在 `D:\tmp\baileys-sessions`；目录被清理需重新扫码 |

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/session/start` | 开启/恢复会话（幂等），可带 `{ fullHistory }` |
| GET | `/api/session/status` | 状态快照（含 QR、聊天、联系人、日志、消息） |
| POST | `/api/session/stop` | 断开连接，保留凭证 |
| POST | `/api/session/reset` | 清除凭证并重新扫码 |
| POST | `/api/session/history` | 设置是否拉取完整历史 `{ fullHistory }` |
| GET | `/api/session/stream` | SSE 实时推流 |
| POST | `/api/message/send` | 发送文本消息 `{ number, text }`（配置 `WA_GATEWAY_KEY` 后需 `X-Gateway-Key`） |
| POST | `/api/message/send-document` | 发送文档 `{ number, fileName, mimetype?, url|path|base64, caption? }`（同样需鉴权） |

## 使用流程

1. 打开 `http://localhost:55001`，页面自动开启或恢复会话。
2. 手机 WhatsApp → 设置 → 已链接的设备 → 关联设备 → 扫码。
3. 状态变为「已连接」后，可在聊天列表点选会话，或从联系人中选择/手动输入号码发送消息。
4. 需要完整历史时，打开左侧「拉取完整历史」开关，连接会重建但保留登录凭证。

## 免责声明

本项目仅用于技术学习与合法合规场景。WhatsApp 官方 API（WhatsApp Business Cloud API）始终是生产环境首选；使用非官方多设备协议可能违反 WhatsApp 服务条款，请自行评估风险并遵守当地法律法规。
