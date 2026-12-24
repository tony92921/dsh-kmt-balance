# dsh-kmt-balance

DSH 快米兔余额插件：输入框下方余额条 + 插件详情页账户管理。

## 界面

- **输入框下方**：仅在当前会话选择 `kuaimitu` / `kuaimitu-qianwen` 时显示余额；点击可查看剩余、累计已用、今日已用、请求次数及更新时间。刷新只做静默查询，不自动弹登录窗口。
- **插件 → dsh-kmt-balance → 配置页**：账户状态卡片显示检查中、已登录、未登录、等待浏览器登录或暂时无法确认。提供「登录 / 重新检查」「打开快米兔工作台」「退出登录」。未登录时退出按钮禁用。
- 左侧栏不再注册部件，也不再更改侧栏布局。
- 设置页登录/退出后，会同步更新同一页面已挂载的余额条；退出前发起的旧查询不会恢复旧余额。
- 有效查询后每 60 秒静默刷新；登录恢复期间每 2.5 秒检查，最长 5 分钟。
- 令牌与 refresh cookie 只由 Host 持有，客户端只接收余额快照。

## 接入

设置页采用与 Workbuddy 相同的插件管理器配置槽位：

- `plugins.bundle.config`：key 为 `dsh-kmt-balance`。
- `plugins.row.config`：key 为 `dsh-kmt-balance#dsh-kmt-balance`。
- `conversation.composer.dock`：按 `modelSelection.next ?? modelSelection.lastUsed` 判断 provider。

## API Key 管理

设置页提供两个标签页：

- **Key 列表**：显示账号下每个 Key 的名称、打码预览、状态、剩余额度与可用模型数；左侧复选框决定 DSH 是否使用该 Key。
- **模型**：列出已启用 Key 能提供的模型（按快米兔的 `model_limits`），以及每个模型由哪个 Key 提供。

### Key 不会进入浏览器

快米兔对同一个 Key 返回两种形态：列表接口给的是**打码值**（4 位字面 + 10 个 `*` + 4 位字面，共 18 位），
而 `POST /api/token/{id}/key` 才返回**完整 48 位**。完整值只在 Host 侧取出并写入凭据库，
浏览器永远只拿到打码预览——页面上没有任何可泄漏的东西。

### 勾选如何变成可用模型

不修改你的 `cordis.patch.yml`。机制是利用 `llm-pi-ai` 的两条已核实行为：

1. 路由的凭据按 `apiKeyEnv` 从 `credentials` 服务解析；
2. 解析不到凭据时，`listModels` 返回**空列表**（不是报错，也不回退）。

因此：**勾选** → 把完整 Key 写入该路由 `apiKeyEnv` 指向的 ref → 模型出现；
**取消勾选** → 清除该 ref → 模型消失。provider 定义始终是你自己的，插件只负责凭据的有无。

对应关系固定成表（`src/host/key-routes.ts`）：先按 Key 名称匹配，名称不认识时再按模型集合判断，
所以改过名的 Key 依然能对上；没有任何路由认领的 Key 不会被写入，避免把密钥存进没人读取的地方。

启用状态保存在 token 文件同目录的 `kmt-keys.json`，不写进 profile 配置，升级不会丢。

## 登录恢复

在设置页点击「登录 / 重新检查」后，如果会话失效（refresh cookie 被吊销或 access token 过期），Host 会打开专用的 `kmt-browser` Edge profile 到快米兔控制台；静默查询不会自动弹窗：

1. 卡片显示「已打开浏览器登录页，登录成功后余额会自动出现」，并每 2.5 秒静默复查一次；
2. 你在浏览器里完成登录后，Host 从页面 localStorage + Cookie 取出新会话、校验有效后写回 token 文件；
3. 卡片在下一次复查（≤2.5 秒）自动显示余额，**不需要再点刷新**，并从此启用 60 秒自动刷新。

若 5 分钟（`KMT_LOGIN_TIMEOUT_MS`）内没有检测到登录，登录窗口**不会**被关掉（避免打断输验证码），卡片改为提示手动点刷新；下次刷新会直接接管该窗口里的会话。恢复期间不会重复弹窗，失败后有 60 秒冷却。

## 架构

```
┌─ Host（Node, lib/index.js）──────────────────────────┐
│  BalanceService（Typert Remote）                     │
│   • 读取 kmt-token.json（必要时自动 refresh）          │
│   • 调 /api/user/self → 计算 CNY 快照                 │
│   • refresh cookie 轮换时写回文件                       │
└───────────────┬────────────────────────────────────┘
                │ Remote RPC（src-json）
┌───────────────┴────────────────────────────────────┐
└─ Client（browser, lib/client.js）──────────────────┘
   • plugins.bundle.config / plugins.row.config → 账户设置
   • conversation.composer.dock → 余额与用量详情
   • plugins.bundle.config → 账户状态 + API Key 列表/勾选/模型
   • useBalanceCard → 余额查询、登录恢复与账户变化同步
   • KeyService / key-routes → 取 Key、写凭据、按勾选增删模型路由
```

## 构建与安装

```bash
npm install
npm run build          # 产出 lib/index.js + lib/client.js
npm run typecheck      # tsc --noEmit
npm run verify:client  # 客户端激活 + Remote 描述符（零参、src-json）
npm run verify:host    # 会话失效 → 重新登录的决策表
npm run verify:view    # 登录等待态的视图状态机
npm run verify:console # 打开工作台（桩 CDP 端点）
npm run verify:account # 设置与余额条同步、退出后的旧查询、登录恢复
npm run verify:keys    # Key 列表/勾选/打码（桩站点）
npm run verify:routes  # 路由匹配与凭据写入计划
npm run verify:codec   # 带参数 Remote 的 strict codec 可行性
npm run pack           # 产出 dist/dsh-kmt-balance-1.0.0.tgz
dsh plugin --profile desktop add dist/dsh-kmt-balance-1.0.0.tgz
```

排查用（不需要启动 DSH，直接读 token 文件验证三个接口）：

```bash
node scripts/smoke-session.mjs [token-file]
# POST /api/user/auth/refresh -> 200，access token 续期、refresh cookie 轮换并写回
# GET  /api/user/self        -> 剩余 / 已用 / 请求数
# GET  /api/log/self/stat    -> 今日已用
```

> Remote 面只允许**零参数**方法：手写描述符的参数 codec 只能是 `src-json`，而客户端挂载要求 `strict`，一旦违反整个客户端入口激活失败、DSH 直接起不来。因此「刷新」与「退出登录」是两个独立方法，而不是一个带参数的方法。

Token 文件位置（按优先级）：
1. 环境变量 `KMT_TOKEN_FILE`
2. `$DSH_HOME/kmt-token.json`
3. `~/.dsh/kmt-token.json`
4. 当前目录 `./kmt-token.json`

用 `kmt-extract-token.mjs` 从浏览器导出会话后，把生成的 JSON 放到上述任一位置（推荐 `$DSH_HOME/kmt-token.json`）。

## 余额公式

`显示 CNY = quota ÷ 500000 × 6.9`（`quota_per_unit=500000`，`usd_exchange_rate=6.9`，与快米兔控制台一致）。

## License

MIT
