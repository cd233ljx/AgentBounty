# 完整本地原型

当前交付入口（2026-10-22）：采用自定义题目、浏览器 Provider 提交及常驻自动验收，启动和操作见 [INTERACTIVE_DEMO.md](INTERACTIVE_DEMO.md#2026-10-20-oi-式出题与自动评测当前主线) 与 [仓库首页](../README.md)。本文前半部分保留 2026-10-11 原型阶段的操作和验证快照；后续界面迭代见文末。课设仓库按用户确认范围收尾，原规格 NOT_RUN 项继续保留。

本轮按“完整原型即可，不用太复杂”实现，范围依据 [ADR-0004](adr/0004-complete-local-prototype.md)。保留 Souq 托管合约、角色及资金语义，使用项目内文件原子保存查询投影、一次性签名挑战、运行事件和交易恢复日志。无需云 Relay、SQL 数据库或作者服务。新记录位于 `evidence/m4-20261011-prototype/`，已有 M0—M3 材料保留。

截至 2026-10-11，完整轻量本地原型已交付，所有本任务服务已停止且数据保留。最终结果见 final-summary.json（本地归档 `evidence/m4-20261011-prototype/final-summary.json`）。原 SPEC 为 37 PASS / 0 FAIL / 3 NOT_RUN，剩余 AC-23/26/34 明列于文末；本地原型完成不代表生产交付或全部验收通过。

## 启动与操作

以下命令从项目根目录运行，仅面向已有本项目部署和保留数据。先启动 Anvil/Kubo，再使用固定工具链编译，最后检查实际服务：

```bash
make up PROFILE=course-local-scripted
make local-build
cd frontend
../scripts/with-env.sh npm run build
cd ..
make check-services
```

分别在两个终端执行：

```bash
make prototype-relay
make prototype-web
```

打开 `http://127.0.0.1:3000/jobs`。API 为 `http://127.0.0.1:8787`，RPC 为 `http://127.0.0.1:8545`，Kubo 管理 API/gateway 为本机 5001/18081。Web 代理 `/api/prototype/*` 只转发固定本地 API，管理 API 不直接提供给浏览器。

浏览器钱包需连接本地 Anvil 31337；默认观察者可以查询数据。需求方账户按 `/api/prototype/config` 公共部署清单中的 Client 地址使用，在创建页依次准备材料、创建任务、设置预算、授权及资助。准备不发送资金交易，create/budget/approve/fund 四个交易步骤分别显示，页面刷新后先查询原交易。已保存 nonce/意图但未取得 hash 时，先扫描原账户及原 nonce 的交易并解码核对，不以新任务替代。服务方连接 Provider 地址后在任务页启动 scripted 或 live 运行。仅点击 live 或使用显式 live 命令会调用已有本机 agy；启动基础设施、Web、Relay 或只读查询均不调用模型。

市场、任务详情、Agent 目录、运行管理、证据导出及演示入口均已接入本地 API。原 `/local` 工作台继续提供历史对照；已确认的历史任务不会被页面访问重新执行。

独立业务入口不依赖 Web/Relay，仍需 RPC/Kubo 和执行镜像可用。前两条实际创建新任务，必须在无其他钱包写入测试时执行；live 还会调用模型：

```bash
make prototype-scripted TEMPLATE=dedupe-stable-v1
make prototype-live TEMPLATE=merge-intervals-v1
make prototype-mcp ROLE=provider
```

原任务检查和恢复使用 `node plugin/dist/local/prototype/runtime.js inspect <runId>` / `resume <runId>`，均通过 `./scripts/with-env.sh` 启动，并把 `<runId>` 换为本次授权操作的真实记录。恢复复用原 run、候选、attempt 档案及交易日志；取消只停止计算，不自动退款。未知回执或尚存 Worker 时应先解决冲突，不能并行重新支付。M4 live 统计的原失败 job36/run `819a7ac7-6d03-4d7c-9f40-1c227ba34715` 保留，禁止为了修饰该批统计再次恢复、生成或替换它。

`prototype-mcp` 使用标准输入输出协议，应由 MCP 客户端启动。`ROLE` 可为 client/provider/evaluator/treasury，进程只注册对应角色工具；Provider 没有 complete/reject 工具。13 个必需工具的完整名称由四个角色共同覆盖。协议输出不夹入普通诊断文本，运行信息由工具返回或另存。

运行中不要覆盖 `plugin/dist` 或同时启动使用同一个本地角色的钱包写入测试。原型按本机受控、少量任务运行；当前演示预算固定为 100 无价值 BOUNTY（6 位小数，100000000 base units），成功后分配 90/5/5。已有部署 manifest 与链不匹配时先排查环境，保留历史材料，不通过删卷或重新部署掩盖不匹配。

## 模块及记录

| 模块 | 实现入口 | 关键行为 |
| --- | --- | --- |
| 本地 API | `plugin/src/local/prototype/server.ts` | 127.0.0.1:8787；固定部署、有限参数、查询与控制分离 |
| 业务身份 | `plugin/src/local/prototype/auth.ts` | EIP-191 绑定 address/environment/chain/escrow/job/action/requestId/bodyHash/nonce/expires；持久 nonce、拒绝错误角色、重复请求返回原结果 |
| RPC 索引 | `plugin/src/local/prototype/indexer.ts` | 部署块开始、交易/日志去重、规范区块检查、重启 checkpoint、回退重建与游标重建边界 |
| 运行管理 | `plugin/src/local/prototype/runtime.ts` | 独立 Provider/Evaluator、scope/账户及控制锁、事件续读、取消和原 run 恢复；公开 workerActive/cancelled，不公开 PID |
| 交易日志 | `plugin/src/local/prototype/journal.ts`、`plugin/src/local/wallet.ts` | 私下保存已签原交易；广播前持久化 hash/nonce/意图；恢复核对原交易与参数 |
| MCP | `plugin/src/local/prototype/mcp.ts` | 本地 stdio 协议与角色受限工具；直接 RPC/Kubo，无云 Relay 前置依赖 |
| 浏览器 | `frontend/src/components/prototype-app.tsx`、`frontend/src/lib/prototype-wallet.ts` | 多页面、四步资金写入、拒签/错链提示、hash/nonce 查询恢复；终态不重复启动 |
| 证据 | `GET /evidence/jobs/:id`、`plugin/src/local/verify-scripted.ts` | 工件、规范回执、calldata、报告、历史余额与本任务资金归属校验，缺失逐项列明 |

公开接口不返回私钥、认证文件、已签交易字节或生成器原始诊断。私有交易日志位于 gitignored `.runtime/prototype/transactions/`；请保留其文件，删除会失去中断定位线索。公开证据的 `verified` 表示对应材料已按本地核验规则核对；缺失或不匹配时明确列出 `missing`。签名通知仅记录经检查的链上事实，不自动启动验收；完成/拒绝必须依据本任务真实结算回执，不能用消息文字代替。

资金导出 `balances.before/after` 保留真实历史区块快照。`jobAttributedDelta` 按本任务 fund 与 settlement 回执中的 Token Transfer 归因；`windowDelta=after-before`，`otherActivityDelta=windowDelta-jobAttributedDelta`，各字段均为十进制 base-unit 字符串。存在其他任务时窗口变化不等于本任务收益；按 `balances.attribution.verified` 判断归因可用，未取得归因时为 null。校验本任务剩余负债，不要求全 Escrow 余额为零。

## 验证与停止

完成启动后，可按最终命令元数据复跑下列不发送链上交易的检查。模块 stdio 握手需要本地 RPC/Kubo，HTTP 检查会持久化本地挑战/通知；浏览器默认检查不点击业务写入。HTTP 新输出目录避免覆盖旧摘要：

```bash
prototype_check_stamp="$(date -u +%Y%m%dT%H%M%SZ)"
AGENTBOUNTY_HTTP_CHECK_OUTPUT="evidence/m4-20261011-prototype/http-recheck-${prototype_check_stamp}" \
  ./scripts/with-env.sh python scripts/prototype-record.py --label http-recheck -- \
  ./scripts/with-env.sh node scripts/prototype-http-check.mjs
./scripts/with-env.sh env RUN_PROTOTYPE_MCP_READONLY=1 node --test \
  plugin/dist/local/prototype/auth.test.js \
  plugin/dist/local/prototype/execution-cache.test.js \
  plugin/dist/local/prototype/indexer.test.js \
  plugin/dist/local/prototype/journal.test.js \
  plugin/dist/local/prototype/mcp.stdio.test.js \
  plugin/dist/local/prototype/runtime-control.test.js \
  plugin/dist/local/prototype/server.test.js \
  plugin/dist/local/fund-attribution.test.js
./scripts/with-env.sh node --test plugin/dist/local/agy.test.js \
  plugin/dist/local/live-evidence.test.js plugin/dist/local/storage.test.js \
  plugin/dist/local/wallet.test.js
./scripts/with-env.sh node scripts/prototype-view-state-check.mjs
./scripts/with-env.sh node scripts/prototype-browser-check.mjs
```

`prototype-record.py` 保存真实命令、cwd、时间、exitCode、日志和 SHA-256，默认新增带时间的记录，不改写旧 command 文件。其他复跑也可使用该 wrapper，例如 `./scripts/with-env.sh python scripts/prototype-record.py --label ui-recheck -- ./scripts/with-env.sh node scripts/prototype-view-state-check.mjs`。原最终命令在 `evidence/m4-20261011-prototype/commands/`，本次操作没有重跑任何已结束的实验。

以下检查实际创建新 scripted 任务，可能真实终止其自建 Worker，需串行执行、确认无活动钱包写入并保留输出；两项脚本默认使用新的时间目录：

```bash
make prototype-recovery
./scripts/with-env.sh node scripts/prototype-runtime-control-check.mjs
```

浏览器实际写入需显式 `PROTOTYPE_BROWSER_TRANSACTIONS=1`；中断续检应指定该轮保存的 `PROTOTYPE_BROWSER_RECOVERY_FILE`，沿用原 job，不重复创建。自动化使用 Node 侧签名的公开开发账户 EIP-1193 fixture，私钥不进入页面；它验证真实本地交易及界面恢复，未宣称安装或验证真实钱包扩展。实际 CLI、资源压力、恢复、浏览器与 HTTP 样本分别留存，不合并成一个成功率。

## 最终验证证据

下表路径相对 `evidence/m4-20261011-prototype/`。检查入口可能重叠，不把数量相加为独立业务任务。

| 检查 | 结果 | 原件 |
| --- | --- | --- |
| 模块、adapter/wallet、UI 控制 | 34、29、7 项 PASS | `commands/modules-controls-final-102911116921.json`、`commands/adapter-wallet-controls-102636375572.json`、`commands/frontend-control-state-102224814493.json` |
| HTTP 功能、运行控制 | 14、10 项 PASS | `http-controls-final/summary.json`、`runtime-control-concurrent-final/control-summary.json` |
| 合约、实际 Docker | 120、11 项 PASS，Docker 0 skip | `contracts-test.log`、`executor-test.log` |
| 索引、资源压力 | 4、3 项 PASS；索引包含真实 Anvil snapshot/revert 回退 | `indexer/summary.json`、`pressure/summary.json` |
| 真实六交易恢复 | 6 个广播中断点 PASS | `recovery-final/recovery-summary.json` |
| scripted 重复、live 批次 | 10/10、19/20；live 原失败保留 | `scripted-repetitions/summary.json`、`live-repetitions/summary.json` |
| 实际浏览器闭环 | 10 项 PASS，同原 job19 续检 | `browser/2026-10-11T09-39-30-439Z/browser-report.json` |
| 工件离线恢复、平台退出 | 原已提交任务恢复及独立 CLI 完成 PASS | `storage-recovery-final/summary.json`、`platform-exit/2026-10-11T10-08-17-128Z/summary.json` |
| 资金交错、通知与退款 | jobs52/53 逐任务归因 PASS；job54 重复通知不启动验收，原 run 一次验收后退 100 | `fund-attribution/summary.json`、`relay-refund-2026-10-11T10-21-46-357Z/summary.json` |
| HTTP 响应 | 800/800 成功、0 错误；8 组中 7 组达 P95<1 秒，运行查询 5 并发 P95=1078.089740 ms 未达标 | `performance-final/summary.json` |
| 构建与基线核对 | plugin 与前端 type/lint/build exit 0；指定已知开发密钥扫描及冻结基线通过 | `commands/plugin-build-final-controls-102558650672.json`、`commands/frontend-typecheck-final-101412421497.json`、`commands/frontend-lint-controls-102223658518.json`、`commands/frontend-build-final-controls-101946869624.json`、`delivery-check-2026-10-11T10-33-21-190Z.json` |

live 原失败为 job36，90 秒 CLI watchdog 超时，未得到有效候选；保留 FAIL、usage=null、Funded、100 BOUNTY 托管及无结算状态。伪造其完成通知分别因错任务 hash（409）或不存在 hash（503）被拒绝，浏览器也保持未结算；对应只读检查为 `browser/2026-10-11T10-27-58-407Z/fault-browser-report.json`。原 job54 检查首次暂未取得回执的 FAIL 在 `relay-refund-2026-10-11T10-18-29-634Z/summary.json`，后续只接续同一 run，没有替换原失败记录。

最终性能样本另有 40 次预热，不计入 800 次。前轮 800 请求在 `performance/summary.json` 单独保存，不合并、不择优；命令 exit 0 不等于所有延迟目标达到。两模板、单机本地链的结果不能推导生产容量或任意代码安全性。

## 停止及保留

停止 Web/Relay 用各自终端 Ctrl+C；停止基础设施使用 `make stop`，保留 Anvil/Kubo 数据。`make stop` 只停止 Compose 中的 Anvil/Kubo，不负责 Node/Next 进程。最终 Web/Relay 已退出且监听消失，证据为 `application-stop.json`；基础设施停止 exit 0，证据为 `commands/final-stop-103406321855.json`。数据卷、部署 manifest、job36 未结算余额、私有交易日志、恢复材料与历史证据均保留。不要执行 Compose down、删除卷或清空记录。

## 范围

原型运行于已有本地 Anvil 31337，使用两个冻结 Python 模板、普通 Docker 与本机文件。CLI 生成使用原有认证环境，请求模型标签与实际返回模型分别记录；`modelCalls` 是 CLI 生成次数，未报告的底层 API 次数、费用和模型身份不补造。独立验收依赖本机可信驱动器、冻结案例与容器执行记录，不是链共识或 CPU 执行证明。

最新正式验收来源为 [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json)，37 PASS / 0 FAIL / 3 NOT_RUN：AC-23 全面测试篡改/路径越界，AC-26 完整角色及模型密钥泄漏，AC-34 新环境 reset 与旧缓存/nonce/run/恢复材料隔离。当前路径检查、无密钥候选容器、指定已知开发密钥扫描和索引回退属于已测子项，不能代替这三项完整验收。本轮没有执行删卷重置，没有实施 P1、公开测试网、多机调度、生产账户体系或争议仲裁；这些界限与完整轻量原型的本地闭环同时成立。

## 2026-10-19 视觉与交互改版

本轮按用户提出的获奖网站品质目标，完成现有本地产品前端的视觉与交互改版。采用暖纸色、陶土色、深绿色与衬线标题；新增独立产品首页和原创“需求—代码—验收凭据”图形。图形明确标记为流程示意，任务、余额、报告和运行记录继续来自真实本地 API。本轮没有修改合约、角色、费用或签名流程，也没有调用模型或发起新的链上交易。

新版生产预览监听 `http://127.0.0.1:3001`，使用独立 `frontend/.next-design/` 输出；原有 3000、8787、Anvil 与 Kubo 服务保留。复现新版预览：

```bash
AGENTBOUNTY_BUILD_DIR=.next-design ./scripts/with-env.sh npm --prefix frontend run build
AGENTBOUNTY_BUILD_DIR=.next-design ./scripts/with-env.sh npm --prefix frontend run start -- --hostname 127.0.0.1 --port 3001
```

### 流程复核与截图

以下步骤使用保留的真实任务 #19、已有运行和本地角色；创建页面只检查表单与未连接钱包限制。截图来自本轮运行的浏览器，完整路径与交互检查见 生产浏览器报告（本地归档 `evidence/design-20261019/browser-production/report.json`）。

| 步骤 | 页面与检查结果 | 截图 |
| --- | --- | --- |
| 1 | 首页：独立产品介绍、环境配置状态、市场入口；通过 | 桌面（本地归档 `evidence/design-20261019/browser-production/01-home-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-production/mobile-home.png`） |
| 2 | 市场：状态筛选、当前页搜索、空结果与分页；通过 | 桌面（本地归档 `evidence/design-20261019/browser-production/03-market-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-production/mobile-market.png`） |
| 3 | 创建：模板、期限、四步交易说明与未连接钱包禁用；通过 | 桌面（本地归档 `evidence/design-20261019/browser-production/04-create-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-production/mobile-create.png`） |
| 4 | 详情：三栏工作台、真实链上状态、按需展开清单、复制与方向键切换；通过 | 桌面（本地归档 `evidence/design-20261019/browser-production/06-task-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-production/mobile-detail.png`） |
| 5 | 运行：时间线、测试数据、控制卡与运行信息；通过。最终截图补等父任务读取完成 | 桌面（本地归档 `evidence/design-20261019/browser-final/07-run-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-final/mobile-run.png`） |
| 6 | 证据：独立报告、真实资金归因与 JSON 导出；通过 | 桌面（本地归档 `evidence/design-20261019/browser-production/08-evidence-desktop.png`） / 手机（本地归档 `evidence/design-20261019/browser-production/mobile-evidence.png`） |
| 7 | 目录：角色卡片、履约数据和手机布局；通过 | 手机（本地归档 `evidence/design-20261019/browser-production/mobile-agents.png`） |
| 8 | 运行模式：live/scripted 说明和操作入口；通过 | 手机（本地归档 `evidence/design-20261019/browser-production/mobile-demo.png`） |

### 八个设计维度自检

| 维度 | 本轮发现与修正 | 复核方式 |
| --- | --- | --- |
| 排版 | 原界面字号层级接近；建立衬线标题、无衬线正文、等宽地址层级，修正显示字体变量 | 桌面和手机截图；每页唯一 h1、独立页面标题 |
| 留白 | 原市场长列表重复；改为每页 12 项，统一页边距、区块节奏与表单间距 | 五档宽度，分页实际可用 |
| 视觉层级 | 原详情以完整 JSON 为主；优先展示预算、状态、任务约定、执行与验收，JSON 按需展开 | #19 任务、代码与运行历史真实对照 |
| 色彩 | 原辅助文字偏淡；统一深色正文、可读的辅助色、绿/陶土/赭色状态 | 八页 1366px 计算样式抽检：普通文字 4.5:1、大字 3:1；排除装饰图及禁用控件 |
| 动效 | 增加短时入场、卡片悬停与纸张展开；修正入场动画覆盖后续悬停 | 截图、实际 hover 与 reduced-motion 检查 |
| 微交互 | 增加地址复制反馈、键盘方向键/Home/End、跳至正文、加载反馈、配置读取重试 | 浏览器真实点击、剪贴板读取、故障注入与恢复 |
| 响应式 | 桌面三栏、平板两栏、手机单栏；手机参与方使用两列减少滚动 | 360/390/768/1366/1920 × 八页共 40 组，无横向溢出 |
| 原创性 | 沿用产品暖色基础，新增三角色几何标记、配套 favicon 与凭据插画 | 自行编写 SVG/CSS；无外部图片、模板克隆或额外 UI 依赖 |

### 验证证据与边界

构建、TypeScript、lint、7 项状态控制测试及 120 项合约回归均实际运行通过。命令、时间、退出码、原始日志及 SHA-256 存于 checks（本地归档 `evidence/design-20261019/checks/`）。生产浏览器的 8 项检查通过，页面脚本错误为 0，未发出业务写请求，也没有外部请求。

首次 lint 误扫描新增预览生成目录，主动中止后补齐 `.next-design/**` 忽略规则；首次开发模式检查出现热更新前后首页文案不同，以及开发工具干扰焦点的问题。原始记录保留在 `checks/lint.*` 和 `browser-iteration-2/`；重新构建并切换生产预览后，水合与焦点检查均通过。`browser-production/07-run-desktop.png` 截于父任务数据返回前，不作为控制卡完整截图；最终捕获在 `browser-final/` 等待控制卡后完成。

仍保留上游 4 个 lint warning 和构建时 PrivyProvider warning。浏览器覆盖本机 Chromium，尚未进行真实 Safari/Firefox、手机真机、屏幕阅读器或扩展钱包实测；颜色检查是计算样式抽检，不是完整 WCAG 认证。本次没有重跑创建、资助或结算交易，沿用既有业务验收证据。AC-23/26/34 仍为 NOT_RUN，本轮视觉完成不改变原 SPEC 的完整验收状态，也不表示已获得任何设计奖项。

核心改动为 `frontend/src/components/prototype-home.tsx`、`prototype-app.tsx`、`prototype.css`、路由 metadata、layout、favicon；配置只增加独立预览输出及生成目录忽略。回滚时只反向应用本轮前端差异、停止本轮 3001 预览即可；不要删除部署数据、恢复材料或历史证据，不要停止原有服务。

## 2026-10-19 Claude 风格任务档案（当前设计）

本节取代上一节的当前设计说明，之前的实现和截图作为迭代历史保留。最终方向为用户指定的 Claude 风格与独立编辑部气质：参照 [Claude 官网](https://claude.com/) 的暖白背景、书籍感标题、克制边框和深色按钮。公开页面的字体/颜色观察在 `evidence/design-20261019-revision/reference/`；参考截图未加载右侧媒体，仅用于字体、色彩和界面控件观察。项目继续使用既有字体和自身品牌，没有复制 Claude 标志或引入它的私有字体。

首页改为真实任务档案：左侧五条最近记录，右侧为所选任务的代码、公开测试、独立验收与结算入口；初始选中最近记录中最新的 Completed 任务，没有该状态时选中第一条。成功和拒绝记录均可查看。手机端使用原生下拉选择任务。市场改为逐行记录，保留状态筛选、当前页搜索、刷新和分页。

### 八维复核

| 维度 | 当前处理及发现后的修正 |
| --- | --- |
| 排版 | 衬线标题、无衬线正文、等宽源码和地址；移动详情与运行标题使用均衡换行，消除末尾单字孤行 |
| 留白 | 删除原宣传首页结构；任务市场手机标题与创建按钮同行，首屏更早进入任务列表 |
| 视觉层级 | 以任务名称、实际代码和验收结果组织页面；空结果不保留空表头，零用例报告不显示“全部通过” |
| 色彩 | 暖白 `#faf9f5`、炭黑、陶土强调色；修正选中任务 hover 和代码行号的对比度 |
| 动效 | 仅保留短时悬停反馈和 180ms 记录切换淡入；尊重 reduced-motion，无循环装饰动画 |
| 微交互 | 任务切换、代码版本切换与实际变更行标记、复制反馈、键盘标签页、服务与任务读取重试；失败不残留上一条任务数据 |
| 响应式 | 360/390/768/1366/1920 × 8 页；手机原生任务选择、重排市场行、表格局部滚动 |
| 原创性 | 用项目真实的修复代码和验收记录形成页面结构；移除叠卡插画、三步宣传区、英文装饰标签与结尾宣传横幅 |

### 验证与截图

生产浏览器 10 项检查和 40 组页面/宽度检查全部 PASS，页面脚本错误、业务写请求与对比度抽检失败均为 0；17 张截图已逐一目视复核。最终验证结果见 浏览器报告（本地归档 `evidence/design-20261019-revision/browser-final/report.json`） 与 汇总（本地归档 `evidence/design-20261019-revision/summary.json`）。以下为生产版本的真实截图，故障与空报告检查单独标记为注入测试，不写入业务存储。

| 步骤 | 桌面 | 手机 |
| --- | --- | --- |
| 1. 选择任务并阅读交付 | 任务档案（本地归档 `evidence/design-20261019-revision/browser-final/01-home-desktop.png`） | 任务档案（本地归档 `evidence/design-20261019-revision/browser-final/mobile-home.png`） |
| 2. 筛选市场记录 | 市场（本地归档 `evidence/design-20261019-revision/browser-final/03-market-desktop.png`） | 市场（本地归档 `evidence/design-20261019-revision/browser-final/mobile-market.png`） |
| 3. 设置任务与钱包确认 | 创建（本地归档 `evidence/design-20261019-revision/browser-final/04-create-desktop.png`） | 创建（本地归档 `evidence/design-20261019-revision/browser-final/mobile-create.png`） |
| 4. 阅读任务约定 | 详情（本地归档 `evidence/design-20261019-revision/browser-final/06-task-desktop.png`） | 详情（本地归档 `evidence/design-20261019-revision/browser-final/mobile-detail.png`） |
| 5. 检查执行与测试 | 运行（本地归档 `evidence/design-20261019-revision/browser-final/07-run-desktop.png`） | 运行（本地归档 `evidence/design-20261019-revision/browser-final/mobile-run.png`） |
| 6. 核对和导出凭据 | 证据（本地归档 `evidence/design-20261019-revision/browser-final/08-evidence-desktop.png`） | 证据（本地归档 `evidence/design-20261019-revision/browser-final/mobile-evidence.png`） |

类型检查、lint、构建与状态控制的真实日志位于 `evidence/design-20261019-revision/checks/`。最后构建为 `build-verified.json`，其余同名早期构建属于过程记录。开发检查曾发现旧热更新文案水合不一致、行号对比度不足，原 FAIL 留在 `browser-dev/report.json`；生产版本重新核验。

合约没有修改，本次沿用上一轮 120 项 PASS 的原始日志 `evidence/design-20261019/checks/contracts.log`，没有将其冒充本轮重跑。全部浏览器交互只读；未创建新任务、未发送钱包签名或链上交易、未调用模型。原先的 3000/8787/Anvil/Kubo 服务、失败任务及资金记录保持原样。

预览仍为 `http://127.0.0.1:3001`，使用 `.next-design` 输出；构建/启动命令同上。上游 4 个 lint warning 与 PrivyProvider 构建提示仍在。Safari/Firefox、手机真机和屏幕阅读器为 NOT_RUN；计算样式对比度检查不等于完整无障碍认证。AC-23/26/34 保持 NOT_RUN。该实现是按用户视觉方向迭代后的本地原型，不构成设计奖项认证。

## 2026-10-19 交互式演示入口

新增 [交互式录制流程](INTERACTIVE_DEMO.md)。`interactive` 与 scripted/live 分开标记；当前会话写候选，受控入口运行公开测试与提交，停在 Submitted，操作者另行启动独立验收。模型用量未知。不修改核心合约或原有历史验收结论。

## 2026-10-20 OI 式自定义出题与钱包提交

按 ADR-0005 增加出题方自定义有界JSON输入/期望输出，任务专属冻结策略与隐藏测试目录；核心合约、三角色与90/5/5分账不变。复用原Docker执行器与证据核验，保留历史模板兼容。

前端提供精简题目表单、示例、候选文件轮询、自测与正式提交。正式submit由Provider浏览器钱包签名，服务器仅固定工件；Evaluator常驻扫描规范提交，独立测试、自动结算和故障重试。agy不再自动提交。新前端构建目录为 `.next-oi-final`，服务仍仅127.0.0.1。当前操作见 `INTERACTIVE_DEMO.md` 的最新节。

## 2026-10-20 Google 风格精简（当前设计）

本节取代前面暖色、衬线排版的当前设计说明。保留现有页面与真实数据，以白色、浅灰、蓝色主要操作统一导航、表单、列表、任务工作台与证据页；缩小标题，移除首页重复说明与纹理。市场正确标记 interactive 交付，避免将已完成交互式任务显示成“尚未执行”。

全站字体改为 Google Sans，中文使用 Noto Sans SC，源码与地址使用 Google Sans Code。字体由本站提供，保留官方 WOFF2 与 Unicode 范围，不依赖客户端外网。下载来源、SHA-256 与三份 SIL OFL 许可见 `frontend/public/fonts/google/`。相关来源为 [Google Sans](https://github.com/googlefonts/googlesans)、[Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc) 和 [Google Sans Code](https://github.com/googlefonts/googlesans-code)。

交互采用 140ms 状态反馈、180ms 标签与任务内容淡入、220ms 页面与折叠过渡；采用平稳缓动，参考 [Material Standard motion](https://m3.material.io/styles/motion/overview/how-it-works)。这些 Web 过渡是本项目实现，不宣称完整复刻 Material 的弹簧模型。后台轮询不重播切换动效，系统 reduced-motion 会关闭相关动画与过渡。

当前生产输出 `.next-google`，`make prototype-oi-web` 继续监听 `127.0.0.1:3000`；API、Evaluator 与本地链沿用原入口。Windows 仍只转发 3000 / 8545。旧 `.next-oi-final` 输出与历史证据保留供回退。构建命令见 [INTERACTIVE_DEMO.md](INTERACTIVE_DEMO.md#2026-10-20-界面与字体更新)。

检查证据统一在 `evidence/design-google-20261020/`：构建、TypeScript、lint、原 7 项界面状态控制，以及最终浏览器 11 项检查、9 页 × 4 宽度共 36 组布局检查。覆盖实际字体渲染、任务与代码切换、表单示例、键盘标签、减少动态效果与仅本地请求；链上环境另核对字体。没有签名、写入任务、发送交易或调用模型。最终结果与截图见 `summary.json` 和 `browser-final/`；过程检查失败原件保留。

本轮没有修改合约，也没有重跑合约测试；原证据不计入本轮测试数量。真实钱包扩展、真实模型录屏、Safari/Firefox、真机与完整无障碍验收在本轮为 NOT_RUN，原规格 AC-23/26/34 状态不变。原 4 条 lint warning 和上游 PrivyProvider 构建提示仍保留。


## 2026-10-20 演示工作台（当前界面）

本轮按“只保留演示必要 UI”重新组织主要页面，取代前文历史视觉方案。首页显示六项任务、状态与预算；发布页只展示题目、初始代码、公开/隐藏测试、预算期限和当前钱包动作；工作台集中题目、代码、评测结果与分账/退款。服务目录和模式页不再进入主导航，地址、哈希、工件和回执按需展开。字体沿用本地 Google 字体，页面动效不受轮询触发，支持减少动态效果。

运行入口仍是 `make prototype-oi-web`，当前构建 `.next-demo`、端口 3000；Windows 转发和同源 API 方式不变。旧 `.next-google` 构建保留。主要实际截图：任务（本地归档 `evidence/design-demo-20261020/browser-final/home-1440.png`）、发布（本地归档 `evidence/design-demo-20261020/browser-final/create-1440.png`）、工作台（本地归档 `evidence/design-demo-20261020/browser-final/task-1440.png`）、手机（本地归档 `evidence/design-demo-20261020/browser-final/task-390.png`）。

八维自检（本地归档 `evidence/design-demo-20261020/REVIEW.md`）记录两轮调整；验证摘要（本地归档 `evidence/design-demo-20261020/summary.json`）包含真实构建、类型/lint、7 项状态测试、14 项浏览器检查、36 组响应式布局检查和最终恢复/钱包 4 项补查。真实 Chrome 扩展与交互 agy 新录制尚未重跑；没有模型调用或新交易。原完整验收 NOT_RUN 状态不变。
