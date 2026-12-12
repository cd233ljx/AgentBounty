# 系统实现

从 [README](../README.md) 启动环境，按[交互演示](INTERACTIVE_DEMO.md)完成任务。以下入口可用于追踪任务状态、交易和证据。

## 服务

| 进程 | 本地地址 | 用途 |
| --- | --- | --- |
| Web | 127.0.0.1:3000 | 任务、发布、评测和结算。通过同源 `/api/prototype` 访问本机 API |
| API | 127.0.0.1:8787 | 任务准备、签名挑战、索引查询与运行控制 |
| Evaluator | 后台轮询 | 在独立终端前台运行，监测提交、执行冻结测试并结算 |
| Anvil | 127.0.0.1:8545 | 链 ID 31337，提供交易回执和合约状态 |
| Kubo | 127.0.0.1:5001、18081 | 离线 API 与只读网关 |

Compose 只向宿主机回环地址发布端口。新建 Kubo 卷时关闭远程自动配置，已有卷保留原始配置。可通过 `make check-services` 检查链 ID 和 Kubo 上传、取回。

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

## 复现与核查

- `make check` 运行无需部署的构建、静态检查和测试。在线测试有独立的前置条件。
- `make up` 后运行 `make test-scripted` 会部署或复用合约，在本地链创建任务、执行 Python 并核对结算与退款。不要与其他写入同一开发账户的进程并行。
- `make verify-scripted RUN=<runId>` 复核指定脚本运行。报告依赖原链、Kubo 和本机记录。
- `make prototype-mcp ROLE=provider` 启动本地 stdio 服务，可将角色换成 client、evaluator 或 treasury。
- 退出应用进程后执行 `make stop`。备份和权限边界见 [SECURITY.md](../SECURITY.md)。

[验收表](ACCEPTANCE_STATUS.json)是历史快照，证据路径指向本机归档。历史阶段记录见 [环境验证](M0_CLOSEOUT.md)、[链上演示](M1_DEMO.md)、[脚本演练](SCRIPTED_DEMO.md)和[后台模型](LIVE_DEMO.md)。当前运行步骤以首页为准。
