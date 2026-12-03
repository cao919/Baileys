# 项目上下文

本项目是一个基于 **WhiskeySockets/Baileys**（GitHub 开源 WhatsApp 多设备协议库）部署的网页应用：**Baileys WhatsApp 网关控制台**。提供扫码配对、消息收发、实时状态与日志流。

## 版本技术栈

- **Framework**: Next.js 16 (App Router)
- **Core**: React 19
- **Language**: TypeScript 5
- **UI 组件**: shadcn/ui (基于 Radix UI)
- **Styling**: Tailwind CSS 4
- **WA 库**: `baileys` (npm 包即 WhiskeySockets/Baileys 仓库发行物，当前 7.x)

## 目录结构

```
├── public/                 # 静态资源
├── scripts/                # 构建与启动脚本（模板预置，勿改）
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── session/
│   │   │   │   ├── start/route.ts     # POST 开启/恢复会话
│   │   │   │   ├── status/route.ts    # GET  状态快照
│   │   │   │   ├── stop/route.ts      # POST 断开（保留凭证）
│   │   │   │   ├── reset/route.ts     # POST 清除凭证并重连
│   │   │   │   └── stream/route.ts    # GET  SSE 实时推流
│   │   │   └── message/send/route.ts  # POST 发送文本消息
│   │   ├── globals.css               # 暗色仪表主题 + 字体 + 动效
│   │   ├── layout.tsx                # 根布局与 metadata
│   │   └── page.tsx                  # 控制台页面入口
│   ├── components/
│   │   ├── wa-console.tsx            # 控制台前端主体
│   │   └── ui/                       # shadcn/ui 组件库
│   └── lib/wa/session-manager.ts     # Baileys 会话管理器（核心）
├── DESIGN.md               # 设计规范（午夜信号台）
├── README.md               # 部署与使用说明
├── next.config.ts          # Next.js 配置（baileys 在 serverExternalPackages）
└── tsconfig.json           # TypeScript 配置
```

## 关键设计说明

1. **会话生命周期**：`src/lib/wa/session-manager.ts` 通过 `globalThis` 持有单例，避免 dev HMR 造成重复连接。
2. **凭证持久化**：`useMultiFileAuthState` 写入目录 —— 生产环境 `/tmp/baileys-sessions`（唯一可写目录），开发环境 `${COZE_WORKSPACE_PATH}/.sessions`（已 gitignore）。凭证丢失需重新扫码。
3. **重连策略**：`connection.update` 关闭时按 `DisconnectReason` 分流 —— `logout` 停止、`restartRequired` 立即重连、网络类指数退避重连（最多 5 次）。
4. **实时刷新**：前端 `EventSource` 订阅 `/api/session/stream`（SSE），3 秒轮询 `/api/session/status` 兜底。
5. **日志转发**：`RelayLogger` 实现 Baileys `ILogger` 接口，内部日志定向到业务日志流（有限缓存 250 条）。

## 包管理规范

仅使用 pnpm。常用：`pnpm add <pkg>` / `pnpm add -D <pkg>` / `pnpm install` / `pnpm remove <pkg>`。

## 编码规范

- TypeScript `strict`；禁止隐式 `any`、`as any`；函数参数/返回值/事件对象显式类型。
- 前端时钟/随机等动态值必须放在 `useEffect + useState`，禁止在 JSX 渲染期直接使用 `Date.now()` 等（SSR/Hydration 安全）。
- 禁止使用 `<head>`；资源预加载优先 `globals.css` @import 或 `ReactDOM` 方法。
- API 路由统一 `export const dynamic = 'force-dynamic'` + `export const runtime = 'nodejs'`（SSE / Baileys 依赖 Node 运行时）。

## 一键验证

- `pnpm ts-check`：类型检查
- `pnpm validate`：类型 + lint + stylelint
- `pnpm build` / `pnpm start`：生产构建与启动
- `pnpm dev`：开发服务器（热更新）