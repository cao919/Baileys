# WhatsApp 网关控制台 — 生产部署文档

本文档面向 Windows Server 2012 R2 生产机，目标是把 Node 后端跑起来，并通过 IIS 反向代理对外提供控制台。文中路径以生产实例 `D:\iis\aiwhatsappmg` 为准；脚本本身使用 `%~dp0` / `$PSScriptRoot` 自定位，放在哪个目录就操作哪个目录。

本次文档与脚本变更的原因、前后差异、影响范围及待确认事项见 [`CHANGES.md`](CHANGES.md)。

## 1. 架构与端口

```
浏览器
  -> IIS 站点 aiwhatsappmg  :55001
  -> URL Rewrite + ARR 反向代理
  -> Node 服务器 dist/server.js  127.0.0.1:55002
  -> WhatsApp Web 多设备协议（直连 web.whatsapp.com，无需代理）
  -> 主系统回调（可选）POST {WA_INGEST_URL}.prod/api/whatsapp/ingest
```

- IIS 只负责反向代理，不承载 Node 进程。
- Node 后端由 `start-node.cmd` 直接启动（`Start-Process ... -WindowStyle Hidden`），**不是**由 IIS 应用池托管。
- 会话凭证目录：生产模式（`COZE_PROJECT_ENV=PROD`）下代码使用 `path.join('/tmp', 'baileys-sessions')`，在 Windows 上解析为当前盘符根目录，即 `D:\tmp\baileys-sessions`。

## 2. 环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows Server 2012 R2（生产实例），具备管理员权限 |
| Node.js | 20 LTS，生产实例解压在 `D:\nodejs\node-v20.19.0-win-x64`，PATH 中需包含该目录；`node.exe` 不在 PATH 时脚本回退检查 `D:\nodejs` |
| npm | 随 Node 安装；用于安装依赖 |
| pnpm | 全局 `pnpm@9`，由 `setup-prod.ps1` 自动安装（Next.js 自动补依赖时兜底） |
| IIS | 已安装且 `W3SVC` 运行中 |
| IIS 扩展 | URL Rewrite、Application Request Routing (ARR) 均已安装 |
| 磁盘 | 部署目录需可写（`node.log`、`.next\node_modules` junction）；`D:\tmp\baileys-sessions` 需可写 |
| 网络 | 生产机可直连 `web.whatsapp.com`（无 VPN/代理）；若需代理则配置 `WA_PROXY_URL` |
| PowerShell | 以管理员身份运行；执行策略需允许脚本（`Bypass`） |

> 编码注意：Server 2012 R2 自带记事本默认按 UTF-16LE 保存，cmd/PowerShell 无法读取。所有 `.cmd` / `.ps1` 必须保持纯 ASCII，并用「另存为 → 编码：ANSI」保存。

## 3. 文件清单

开发端 `Dashboard/deploy/` 下的脚本：

| 文件 | 用途 |
| --- | --- |
| `setup-prod.ps1` | 一键部署主脚本：配置环境变量、生成 `start-node.cmd`、安装依赖、重建 junction、重启并验证 |
| `start-node.prod.cmd` | 人工交互启动模板（带 `pause`）；直接双击运行用于临时调试 |
| `restart-node.prod.cmd` | 重启后端：杀掉 55002 监听进程后调用 `start-node.cmd` |
| `check-status.prod.cmd` | 诊断：Node 版本、端口、后端、IIS、应用池、日志尾部 |

部署目录 `D:\iis\aiwhatsappmg` 中需包含：

```
dist\server.js
.next\                       # Next.js 生产构建产物
node_modules\                # 由 setup-prod.ps1 在服务器上安装
public\
package.json
next.config.ts
web.config                   # IIS 反向代理规则
start-node.cmd               # 由 setup-prod.ps1 生成（后台运行，无 pause）
node.log                     # 运行日志（自动生成）
```

## 4. 配置说明

### 4.1 一键脚本顶部变量（`setup-prod.ps1`）

```powershell
$ingestUrlProd    = ''   # prod 回调地址，例如 https://quantaraint.com/
$ingestSecretProd = ''   # prod HMAC 密钥，必须与主系统侧一致
```

- 两者留空：回调禁用，仅验证扫码、收发消息（推荐先用此模式验证）。
- 两者都填：启用回调，消息写入 `{prod 地址}/api/whatsapp/ingest`。
- 只填一个：仍按「未配置」处理，回调禁用。
- 变量值中不要出现 `$`、反引号、双引号，避免 PowerShell 字符串插值问题。

### 4.2 启动脚本环境变量（`start-node.cmd` / `start-node.prod.cmd`）

| 变量 | 值 / 说明 |
| --- | --- |
| `COZE_PROJECT_ENV` | `PROD`：生产模式，凭证写入 `D:\tmp\baileys-sessions` |
| `PORT` | `55002` |
| `WA_ENV` | `prod` |
| `WA_INGEST_URLS` | 多环境回调地址 JSON；`prod` 由上述变量填入 |
| `WA_INGEST_SECRETS` | 多环境密钥 JSON；`prod` 由上述变量填入 |
| `WA_PROXY_URL` / `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` | 全部清空，强制直连；如必须走代理，设置 `WA_PROXY_URL` |
| `NODE_SKIP_PLATFORM_CHECK` | `1` |

回调地址解析优先级：`WA_INGEST_URL`（单地址） > `WA_INGEST_URLS`（JSON） > `WA_INGEST_URL_PROD`（单环境变量）。环境判定：`WA_ENV` 优先，未设置时按 `COZE_PROJECT_ENV=PROD` 推断为 `prod`。

> 注意：`localhost` 在生产机上指向服务器自身。只有在主系统确实与该服务同机部署并监听对应端口时，`prod` 才能填 `http://localhost:5300`；否则应填主系统的内网或公网可达地址。

### 4.3 IIS 反向代理（`web.config`）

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

## 5. 部署流程

### 步骤 1：开发端构建

```bash
cd E:\work\dcl\whatapp\Dashboard
pnpm run build
```

生成 `.next\`、`dist\server.js`。

### 步骤 2：打包并上传到生产机

把以下文件复制到 `D:\iis\aiwhatsappmg`（保持目录结构）：

```
.next\   dist\   public\   package.json   next.config.ts   web.config   pnpm-lock.yaml   .npmrc
deploy\ 下的四个脚本
```

不要复制开发机的 `node_modules` —— 其中的 pnpm 软链接指向开发机路径，必须在服务器上重新安装。

### 步骤 3：IIS 配置（管理员 PowerShell，首次部署执行）

```powershell
Import-Module WebAdministration
# 启用 ARR 代理
Set-WebConfigurationProperty -pspath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True'
# 站点（如已存在可跳过）
New-Website -Name 'aiwhatsappmg' -Port 55001 -PhysicalPath 'D:\iis\aiwhatsappmg' -ApplicationPool 'aiwhatsappmg'
# 应用池
if ((Get-WebAppPoolState -Name 'aiwhatsappmg').Value -ne 'Started') { Start-WebAppPool -Name 'aiwhatsappmg' }
# 会话凭证目录
New-Item -ItemType Directory -Force -Path 'D:\tmp\baileys-sessions'
```

### 步骤 4：配置并运行一键脚本

1. 用记事本打开 `setup-prod.ps1`，按第 4.1 节设置顶部两个变量（初次验证保持留空）。
2. 另存为，编码选「ANSI」。
3. 在 `D:\iis\aiwhatsappmg` 目录以管理员身份打开 PowerShell：

```powershell
cd /d D:\iis\aiwhatsappmg
powershell -ExecutionPolicy Bypass -File setup-prod.ps1
```

脚本六个阶段：

| 阶段 | 作用 |
| --- | --- |
| `[1/6]` | 把 Node 目录与 `NODE_SKIP_PLATFORM_CHECK` 写入机器级环境变量（去重追加），并应用到当前会话 |
| `[2/6]` | 按顶部变量生成 `start-node.cmd`（自定位、无代理、后台运行） |
| `[3/6]` | `npm install --omit=dev` 装运行时依赖；单独装 `typescript`；全局装 `pnpm@9` 兜底 |
| `[4/6]` | 重建 `.next\node_modules\baileys-*` junction，指向服务器本地 `node_modules\baileys` |
| `[5/6]` | 杀掉 55002 监听进程，后台启动 `start-node.cmd` |
| `[6/6]` | 请求 `/api/session/status`，打印 `node.log` 尾部 |

窗口执行完会停在 `Press Enter to exit`。

### 步骤 5：（可选）配置开机自启

一键脚本采用直接进程方式，机器重启后需重新启动。若需开机自启，可注册计划任务指向生成好的 `start-node.cmd`：

```powershell
$action = New-ScheduledTaskAction -Execute 'D:\iis\aiwhatsappmg\start-node.cmd' -WorkingDirectory 'D:\iis\aiwhatsappmg'
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
Register-ScheduledTask -TaskName 'aiwhatsappmg-node' -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force
Start-ScheduledTask -TaskName 'aiwhatsappmg-node'
```

注意：若使用计划任务，重启后端请用 `Stop-ScheduledTask` / `Start-ScheduledTask`，避免与直接启动的进程重复占用 55002。

## 6. 验证方法

### 6.1 一键脚本内置验证

`[6/6]` 应显示：

```
STATUS 200
{"ok":true,...}
VERIFY OK
```

`node.log` 尾部应出现：

```
> Server listening at http://localhost:55002 as PROD
```

不应再出现 `TypeScript as it was not found`、`spawn pnpm ENOENT`、`Cannot find module 'next'`。

### 6.2 独立诊断脚本

在部署目录运行 `check-status.prod.cmd`（管理员），逐项检查：

- `[1/6] Node version` → `v20.x`
- `[2/6] Port 55002 listener` → 有 `LISTENING` 行
- `[3/6] Backend 127.0.0.1:55002` → `HTTP 200`
- `[4/6] IIS 55001` → `HTTP 200`
- `[5/6] IIS app pool` → `POOL=Started`
- `[6/6] node.log tail` → 无报错

### 6.3 端到端功能验证

1. 浏览器打开 `http://<服务器IP>:55001`。
2. 页面自动开启会话并显示二维码；手机 WhatsApp → 设置 → 已链接的设备 → 关联设备 → 扫码。
3. 状态变为「已连接」。
4. 在聊天列表选一个会话或从联系人选号码，发送一条文本消息。
5. 手机端确认收到；手机回复后控制台消息流出现该消息。
6. 若启用回调，检查主系统是否收到 `POST /api/whatsapp/ingest`。

## 7. 日常运维

```powershell
# 查看状态
.\check-status.prod.cmd

# 重启后端
.\restart-node.prod.cmd

# 临时前台启动（调试用，窗口显示日志）
.\start-node.prod.cmd

# 查看日志
Get-Content 'D:\iis\aiwhatsappmg\node.log' -Tail 50
```

**更新代码**：开发端 `pnpm run build` → 复制 `.next\`、`dist\`、`package.json` 到服务器（不要覆盖 `node_modules`）→ 若重新 build 过，junction 哈希名可能变化，重跑 `setup-prod.ps1` 会自动发现并重建 → 用 `restart-node.prod.cmd` 重启。

## 8. 常见问题处理

| 现象 | 原因与处理 |
| --- | --- |
| `node` / `npm` 不被识别 | Node 未安装或不在 PATH。安装 Node 20 LTS 并勾选 Add to PATH；脚本会检查 `D:\nodejs\node-v20.19.0-win-x64` 与 `D:\nodejs` |
| `Cannot find module 'next'` | `node_modules` 缺失或来自开发机。在服务器上运行 `setup-prod.ps1` 第 `[3/6]` 重新安装 |
| `TypeScript as it was not found while loading "next.config.ts"` | `typescript` 是 devDependency，被 `--omit=dev` 跳过。脚本已单独安装；若仍报错，手动执行 `npm install --no-save typescript` |
| `spawn pnpm ENOENT` | Next.js 自动安装缺失依赖时调用 pnpm，但服务器未安装。脚本已全局安装 `pnpm@9` 兜底 |
| `[6/6]` 显示 `ERR 无法连接到远程服务器` | Node 进程未起来。查看 `node.log` 尾部，按上述几条排查 |
| IIS 返回 502.3 | ARR 未启用或 Node 未监听 55002。执行步骤 3 的 ARR 命令，并确认 `[2/6]` 有监听 |
| POST 请求返回 411 | IIS 要求 `Content-Length`。调用 API 时带 JSON body，例如 `-d '{}'` |
| 页面刷新慢 | IIS 缓冲 SSE，前端有 3 秒轮询兜底，属正常 |
| 二维码过期 | 点击页面「重置」重新生成 |
| 连接一直超时 | 检查 `WA_PROXY_URL` 与代理软件；新加坡生产机通常直连，代理须留空 |
| 会话丢失 | 凭证在 `D:\tmp\baileys-sessions`，目录被清理需重新扫码 |
| 消息发出但主系统收不到 | `prod` 回调地址或密钥为空（回调禁用），或填成了 `localhost` 而主系统不在本机。检查启动日志中的「主系统回调目标」和 `node.log` 的「主系统回调失败」 |
| `sharp` 相关报错 | `--ignore-scripts` 下 sharp 无二进制；二维码、扫码、文本收发不受影响。需要图片优化时执行 `npm install sharp --registry=https://registry.npmmirror.com` |
| junction 指向开发机路径 | 每次 build 后哈希名可能变化。重跑 `setup-prod.ps1`，第 `[4/6]` 会自动发现 `baileys-*` 并重建 |

## 9. API 速查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/session/start` | 开启/恢复会话（幂等），可带 `{ fullHistory }` |
| GET | `/api/session/status` | 状态快照（QR、聊天、联系人、日志、消息） |
| POST | `/api/session/stop` | 断开连接，保留凭证 |
| POST | `/api/session/reset` | 清除凭证并重新扫码 |
| POST | `/api/session/history` | 设置是否拉取完整历史 `{ fullHistory }` |
| GET | `/api/session/stream` | SSE 实时推流 |
| POST | `/api/message/send` | 发送文本 `{ number, text }` |
| POST | `/api/message/send-document` | 发送文档 `{ number, fileName, mimetype?, url\|path\|base64, caption? }` |

配置 `WA_GATEWAY_KEY` 后，`send` / `send-document` 需在请求头带 `X-Gateway-Key`。

## 10. 免责声明

本项目仅用于技术学习与合法合规场景。WhatsApp 官方 Business Cloud API 始终是生产环境首选；使用非官方多设备协议可能违反 WhatsApp 服务条款，请自行评估风险并遵守当地法律法规。
