# X Insight Monitor

可安装在 Windows 和 macOS 的 X 博主监控桌面应用。每 10 分钟抓取新帖，只对博主原文做完整中文翻译，然后将译文和原帖链接推送到飞书群自定义机器人。不再搜索、事实审查或生成投资分析。

## 当前 MVP 能力

- 最多监控 20 个公开 X 账号，正常情况下统一每 10 分钟轮询；连续采集失败时会自动退避。升级后已有账号也自动调整为 10 分钟。
- X 官方 API 与 `twscrape` 双采集源。配置 App-only Bearer Token 后默认并仅使用官方渠道；未配置时使用 Cookie 非官方渠道。
- 原创和引用帖默认启用；回复、转发可按账号控制。
- 首次添加账号只建立最新帖子基线，不推送历史帖。
- 官方时间线在建立基线后使用 `since_id` 增量读取，避免重复返回旧帖子造成不必要的资源用量。
- 每轮最多读取每个账号最近 30 条帖子；极高频账号仍可能超过单轮上限。
- OpenAI Responses API 每帖仅调用一次翻译模型，保留段落、数字、股票代码与链接；中文原文保持原样。
- 飞书群自定义机器人通过 V2 Webhook 收到完整译文和 X 原帖链接；超长译文按请求字节限制分片发送。
- 同一个机器人可按指定时区和时间发送每日译文摘录汇总；成功日期会去重。
- 推送失败不会丢失译文，错误会显示在本机帖子详情和日志中。
- 本地原子化存储、帖子强去重、重试、日志和每日模型额度。
- OS 安全存储加密 API Key、Webhook、X Bearer Token 与 X Cookie。
- 后台运行、系统托盘、开机自启动。

## 用户安装与配置

安装后打开“系统设置”，填写：

1. OpenAI API Key、Base URL 和翻译模型。
2. 飞书群自定义机器人的 V2 Webhook；如果在飞书启用了签名校验，另填签名密钥。选择是否启用新帖译文推送和每日汇总。
3. X Developer App 的 App-only Bearer Token；若不使用官方 API，再填写专用采集账号的 Cookie Header（必须含 `auth_token` 与 `ct0`）。
4. 时区、调用上限及是否开机自动运行。

在目标飞书群的设置中添加“自定义机器人”，复制 `https://open.feishu.cn/open-apis/bot/v2/hook/...` 地址。如果配置了关键词验证，可使用 `X Insight Monitor` 作为关键词；如果配置了 IP 白名单，还需要允许运行本应用的电脑公网出口 IP。点击“测试飞书机器人”会发送一条文本消息验证链路。Webhook 和签名密钥不要提交到 GitHub。

分别执行采集、模型和飞书机器人测试，全部成功后添加监控账号并点击“启动监控”。首次抓取只建立基线，不推送历史帖；以后发现的新帖会翻译并推送。应用窗口关闭后仍保留在系统托盘运行；通过托盘菜单可退出。

> 官方 API 可能产生用量费用并受应用额度限制。Bearer Token 存在但请求失败时，应用会明确报错，不会静默降级到非官方源。非官方源受 X 页面和内部接口变化、登录验证与风控影响，不保证严格实时或完全不漏帖。请只采集公开内容，并遵守适用条款和法律。

## 本地开发

前置条件：Node.js 22+、Python 3.10+。

```bash
npm install
python -m pip install -r requirements.txt
npm run dev
```

开发模式会启动 Vite、TypeScript 编译监听和 Electron。首次测试采集时，Python 环境必须已安装 `twscrape`。

## 检查与测试

```bash
npm run typecheck
npm test
npm run build
```

## 生成安装包

安装 Python 依赖后，在目标操作系统执行：

```bash
npm run dist:win   # Windows NSIS 安装程序
npm run dist:mac   # macOS DMG 与 ZIP
```

PyInstaller sidecar 必须在目标操作系统及目标 CPU 架构上构建，不能从 Windows 交叉编译 macOS。仓库提供 GitHub Actions 矩阵，可分别生成 Windows x64、macOS Intel 和 Apple Silicon 安装包。

未配置 Apple Developer ID 时，macOS 构建产物不会签名或公证，用户首次打开需要在系统隐私与安全中确认。正式外部分发前应配置签名与 notarization。

## 数据与隐私

- 普通业务数据位于应用的用户数据目录，最多保留 2,000 条帖子和 500 条日志。
- 敏感配置通过 Electron `safeStorage` 使用 Windows DPAPI 或 macOS Keychain 支持的加密能力；API Key、Webhook、Bearer Token 与 Cookie 不写入日志或普通数据文件。
- `twscrape` 会话库只在系统临时目录中创建，应用正常退出时清理。
- 日志不会主动输出 API Key、完整 Webhook、Bearer Token 或 Cookie。
- OpenAI 请求设置 `store: false`。

## 已知边界

- 当前没有图片 OCR、视频字幕分析、人工复核工作台或官方 Filtered Stream；官方渠道当前采用用户帖子时间线轮询。
- macOS/Windows 正式安装包仍需要在对应平台完成签名配置和实机 smoke test。
- 飞书机器人的译文推送和每日汇总必须使用真实 Webhook 做端到端测试；无凭据环境只验证请求结构、签名、大小限制和错误处理。
- `twscrape` 上游变化可能导致采集暂时不可用；出现连续失败时应用会显示账号异常和日志。
