# 交互式 agy 录制流程

当前链：Anvil 31337，无价值 BOUNTY。核心合约、三角色和分账规则不变。

## 录制前

运行 `scripts/demo-tmux.sh`，创建 services / agent / evaluator 三个窗口。Ctrl+b 然后 n 切窗口，Ctrl+b 然后 z 放大窗格。脚本只预填服务命令，不自动重复启动服务、不调用模型。

先在 services 检查 `make status` 与 `ss -ltn`。现有 3000/8787 服务不要重复启动；若需要拍摄启动过程，在原服务终端正常停止应用后再启动，不使用 Compose down。基础设施需要启动时运行 `make up`；日志用 `docker compose -f infra/compose.local.yaml logs --tail 30 -f`。Anvil 使用 silent，不伪造滚动日志。

新前端构建目录 `.next-interactive`，预览命令：

```bash
AGENTBOUNTY_BUILD_DIR=.next-interactive ./scripts/with-env.sh npm --prefix frontend run start -- --hostname 127.0.0.1 --port 3002
```

## 正式主线

1. 浏览器连接 Client 的本地钱包，在创建页选择稳定去重、指定 Provider/Evaluator，完成创建、设置预算、approve、fund。记录任务 ID。不要点击网页的后台 live/scripted 启动。
2. agent 窗口运行：

```bash
scripts/demo-interactive.sh prepare JOB_ID
```

返回 runId 和工作目录，只提供初始代码、公开案例与任务说明；重复准备返回同一运行，不覆盖你的代码。

3. 用返回的 UUID 启动交互式 agy（由演示者亲自启动）：

```bash
scripts/demo-interactive.sh agent RUN_UUID
```

初始提示要求读取任务、修改代码、调用 submit。当前使用 agy 自带终端工具调用项目绝对路径脚本，无需改全局 MCP 配置。Provider MCP 另有 prepare_interactive_task / submit_interactive_work，供已有 MCP 客户端选用。不要调用旧 submit_work，它启动后台生成器。

4. agy 修改工作目录中的 `src/solution.py`，调用 `scripts/demo-interactive.sh submit RUN_UUID`。公开测试不通过时返回测试报告供继续修复。通过后固定候选、上传 Kubo、Provider 签名提交；此时停在 Submitted，不自动验收付款。
5. evaluator 窗口由演示者执行：

```bash
scripts/demo-interactive.sh evaluate RUN_UUID
```

独立验收进程取回固定候选，运行冻结私有案例，通过 complete，不通过 reject。基础设施错误不自动退款。
6. 网页查看任务、代码差异、验收报告与资金变化；必要时执行 `scripts/demo-interactive.sh inspect RUN_UUID` 核对 verified。

## 展示措辞与边界

交互式模式标记 interactive，模型身份、调用次数与 token 用量未采集；历史兼容字段 modelCalls=0 表示本控制器没有调用模型，不表示 agy 会话零模型调用。页面显示“未知”。不要把验证脚本提供的参考候选称为 AI 实际生成。

agy 交互会话使用当前用户权限，工作目录和提示不是操作系统安全隔离。不得声称 Agent 无法读取宿主其他目录。代码的公开/独立验收仍在原受控 Docker 执行器中运行；验收签名器没有暴露为 Provider MCP 工具。不会修改认证或自动注册全局 MCP。

测试入口 `scripts/interactive-check.mjs` 会创建一个新的本地测试任务并以测试夹具提交正确代码，验证提交暂停、重复请求和独立结算。它不是 agy 录像演练。交互式 agy、真实浏览器钱包及实际录屏需由演示者今晚完成，保持 NOT_RUN。

## 本次验证结果

证据：`evidence/interactive-20261019/summary.json`。真实测试任务 #58，run `9bb3ba3c-daa1-4c0b-b51d-6953521b0833`，通过公开失败拦截、准备幂等、提交暂停、重复提交及独立结算复核。后端 28、界面控制 7、合约 120 项通过；生产构建、类型、lint 和实际浏览器检查通过。首次创建到期错误、首次前端类型错误和工具清单预期失败均保留。

API 已在 tmux services 窗格运行新版，前端预览为 3002；原 3000 保留。执行 `tmux attach -t agentbounty-demo` 进入。今晚另建新任务，由用户亲自运行 agy；不要将 #58 的测试候选当成真实模型成果。

## 终端日志

API 现在输出请求方法、路径、响应码与耗时；成功健康检查不刷屏，相同 GET 路径最多每 15 秒输出一次。请求体、签名与认证头不打印。运行阶段与交易确认输出至 stderr（不污染 MCP stdio），交互提交明确提示“等待操作者启动独立验收”。更新后在 API 终端 Ctrl+C，再运行 `make prototype-relay` 生效。Web/Kubo 空闲时安静属于正常行为，不要求所有窗口持续滚动。

## 2026-10-20 OI 式出题与自动评测（当前主线）

以本节替代前面的手动 submit/evaluate 流程。Client 在创建页编辑题目、初始代码和公开/隐藏 JSON 测试；“填入示例”准备固定的稳定去重演示。预算仍为100 BOUNTY。输入及输出仅接受有界 JSON（数字为安全整数），每组1～8条案例。测试资源和 Python 镜像由平台固定。

启动：基础设施 `make up`，API `make prototype-relay`；当前前端使用 `.next-demo`，端口3000：

```bash
make prototype-oi-web
```

Evaluator 终端启动一次：

```bash
scripts/demo-interactive.sh watch
```

流程：Client 发布并托管 → Agent 终端 `prepare JOB_ID` / `agent RUN_UUID` → agy 只写代码并停止 → 网页切换 Provider 钱包 → 签名预览代码（改动后点击刷新） → 自测 → 提交评测（消息签名固定版本，再由浏览器钱包签名 submit 交易）→ 常驻 Evaluator 自动评测、结算 → 成功后 Client 切回自己的钱包，点击「下载源码」签名领取。退款后不能领取。新交互任务的 Kubo 工件为密文，密钥和运行记录保存在本机私有目录，见 [ADR-0006](adr/0006-private-interactive-delivery.md)。

Provider 是同一公开测试助记词的第二个以太坊账户，地址 `0x70997970C51812dc3A010C7d01b50e0d17dc79C8`。不向浏览器提供服务端私钥。Windows 仍只需转发3000、8545。

提交固定后重试沿用同一代码版本；公开自测不提交交易，正式失败结束任务并退款。未知钱包交易保留 nonce/hash，不盲目重发。验收锁避免并发重复；基础设施异常保留托管，每30秒重试，重启重新检查链上提交。

自定义隐藏测试及完整策略保存在 `.runtime/custom-tasks/<custom-id>/`，不要删除，需要随演示环境私下备份；它们不进入公共Kubo、题目API或Agent作答目录。示例题本身公开，使用同一宿主用户的Agent不具备文件系统隐私隔离。公开证据的重新验证需要保留私下冻结测试。模型调用次数仍未知。

快捷启动：Web 用 `make prototype-oi-web`，Evaluator 用 `make prototype-evaluator`。两者均为前台进程，放在各自 herdr 标签中。若本次验证留下的对应监听/验收进程仍在运行，先正常停止原进程再切换到自己的标签，不重复启动。

本轮验证：自定义测试成功任务 #60、隐藏测试失败退款任务 #61，浏览器作答/Provider钱包提交/自动结算任务 #62。浏览器使用Node侧公有开发账户的EIP-1193夹具；未替用户操作真实MetaMask或调用agy。验收证据入口 `evidence/oi-20261020/summary.json`；早期连接失败、测试选择器失败与同任务续检记录均保留。已有任务 #59 的历史核验仍通过。旧规格未运行验收项不因本轮变更自动提升状态。

## 2026-10-20 界面与字体更新

当前界面为白底、浅灰分区、蓝色主要操作，使用本地 Google Sans / Noto Sans SC / Google Sans Code。无需在 Windows 上安装字体，也不从浏览器请求 Google 字体服务。动效为短时状态反馈、内容淡入和折叠过渡，跟随系统“减少动态效果”设置。

重新构建和启动：

```bash
AGENTBOUNTY_BUILD_DIR=.next-google ./scripts/with-env.sh npm --prefix frontend run build
make prototype-oi-web
```

Windows 继续转发 3000 与 8545，浏览器地址仍为 `http://127.0.0.1:3000`。旧页面未更新时按 Ctrl+F5。3001 只用于本轮预览检查，交接时已停止。

旧 `.next-oi-final` 构建保留，必要时正常停止当前前端，再以原构建目录启动即可回退；不重置链、任务或钱包。新视觉检查见 `evidence/design-google-20261020/summary.json`，本轮没有重新录制真实 MetaMask / agy 流程。


## 2026-10-20 演示界面精简（当前）

前端只保留任务清单、发布和任务工作台作为主要入口。首页与 `/jobs` 共用六行任务清单，历史记录可翻页。任务页集中展示题目、代码切换、公开/隐藏评测结果和真实分账或退款；地址、哈希、工件与链上回执按需展开。已结束的任务不再显示无效的提交操作。发布后显示冻结题目与下一笔钱包交易；刷新恢复时仍展示该准备记录中的题目。

当前前端构建和启动：

```bash
AGENTBOUNTY_BUILD_DIR=.next-demo ./scripts/with-env.sh npm --prefix frontend run build
make prototype-oi-web
```

仍为 `127.0.0.1:3000`，API 仍由同源 `/api/prototype` 转发。Windows 原有 SSH 转发命令无需变化。API、Evaluator、Anvil 和 Kubo 保持现有进程与数据。旧 `.next-google` 构建保留，可停止本轮前端后以该目录启动回看旧界面。

当前视觉与检查见 `evidence/design-demo-20261020/`；自动化钱包仅为只读 UI 夹具，未签名、未发起交易。真实 Chrome 钱包扩展与交互式 agy 录制仍由操作者完成。


## 2026-10-20 演示前归档与停机

用户确认归档现有 #1–#62。`frontend/src/lib/demo-archive.json` 记录环境 ID、合约地址和归档边界，首页与任务列表隐藏该环境的旧任务，并停止在归档边界继续翻页；#63 起正常显示。切换部署环境后不复用该边界。直接任务/证据地址与后端历史记录仍可查询，#36 托管资金未动。列表快照及检查见 `evidence/archive-20261020/`。撤销归档可将该文件的 `throughJobId` 改为 `0` 并重新构建前端。

已停止前端、API、Evaluator，并通过 `make stop` 停止 Anvil/Kubo，保留容器、数据卷与全部证据。下次使用 `make up`、`make prototype-relay`、`make prototype-evaluator`、`make prototype-oi-web` 启动。


## 自测反馈修复

当前构建目录更新为 `.next-feedback`，仍用 `make prototype-oi-web` 启动。自测增加签名前后进度、通过/失败结果提示，并将本次公开测试结果同步至评测区域；代码改变后提示重新自测。任务 #63 的三份原始自测报告均为 2/2 通过。构建含类型检查及修改文件 ESLint 通过，构建日志见 `evidence/selftest-feedback-20261020/build.log`；未代替操作者重新签名。


## 页脚来源链接更新

页脚显示“基于 Souq”，点击在新标签打开 `https://github.com/s0nderlabs/souq`。本次包含自测反馈修复的完整构建输出为 `.next-demo`，`make prototype-oi-web` 已指向该目录。现有前台服务未停止，由操作者 Ctrl+C 后执行同一启动命令更新。构建日志：`evidence/footer-20261020/build.log`。
