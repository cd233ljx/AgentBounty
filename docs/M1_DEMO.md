# M1 本地链上演示交接

日期：2026-10-10。用户要求以演示系统为目标，本轮完成真实链上资金闭环，完整平台工程和 P0 不作为本轮完成条件。范围依据见 [ADR-0001](adr/0001-course-local-demo.md)。

## 实际结果

| 场景 | Job | 链上终局 | 资金变化 |
|---|---|---|---|
| 成功 | 1 | Completed | Client 支出 100 BOUNTY，Provider / Evaluator / Treasury 收到 90 / 5 / 5 |
| 拒绝 | 2 | Rejected | 指定 evaluator 拒绝，100 BOUNTY 全额退 Client |
| 到期 | 3 | Expired | Treasury 作为非任务角色触发退款，100 BOUNTY 只退 Client |

这三个任务通过独立角色的 CLI 进程签名，没有使用 Web、Relay、WDK 或 bundler。任务、交付和报告为明确标注的合成内容；没有调用模型、执行候选代码或运行独立验收器。报告按保存的原始字节计算 CID，与成功交易 calldata 中的 reason 比较；没有上传 / pin 到 IPFS。

正式实例为本项目 Anvil 31337 中的新部署，BOUNTY 6 位无价值测试币；业务前检查运行代码、token、独立 treasury、500/500 BP 和空任务数，随后对这个新实例放弃 owner，成功回执确认 owner 为零。Client / Provider / Evaluator / Treasury / Deployer 使用五个不同的公开 Anvil 开发地址。真实地址和部署交易见 [部署清单](../deployments/course-local.json)，私钥未进入清单或证据。

## 已运行的验证

| 实际命令 | 结果 | 证据 |
|---|---|---|
| `./scripts/with-env.sh forge test --root contracts -vv` | 120 项 PASS，原 101 + 新 19；新增舍入 fuzz 256 次 | `contracts-full.log` / `.json` |
| `make local-build` | 合约与 plugin 编译 PASS；保留首次 TypeScript 失败 | `local-build-final.log` / `.json` |
| `make test-e2e` | 部署、初始化、5 组钱包负向测试（0 skip）、三种资金分支全部 PASS | `chain-e2e.log` / `.json` |
| `node plugin/dist/local/verify-evidence.js <实际证据路径>`，使用 wrapper | 20 笔真实交易、24 个历史余额快照、9 个工件 PASS | `verify-evidence-final.log` / `.json` |
| CLI 读取 job 0 / 超范围 ID，使用 wrapper | 两次 exit 1，不返回默认 Open | `invalid-job-reads.json` |
| `make stop` → `make up` → CLI status / 证据复核 → 复用部署 → `make stop` | 链 ID、原部署、3 个 job、历史回执 / 余额均保留；最终停止成功 | `restart-*.json`、`verify-after-restart.json`、`deploy-reuse.json`、`final-stop.json` |

以上短文件名均位于 `evidence/m1-20261010-chain/`。主运行原始证据为 [evidence.json](../evidence/m1-20261010-chain/demo-2026-10-10T13-00-15-151Z-UdL3mR/evidence.json)，保存每步回执、交易输入、余额、allowance、六态和合成内容。部署清单的 `projectCommit` 指向实施提交 `6989a2e6b61f12540eb4e8cd9feb82f3a36b9c75`；交付源文件和证据另由 `SOURCE_SHA256SUMS` / `EVIDENCE_SHA256SUMS` 绑定。

失败记录保留：初次类型检查中的 Address/Hex、事件类型及 schema 推断错误；首次独立复核发现 dev-time 记录遗漏 jobId。前者已修复构建，后者在生成器补齐字段；复核旧记录时严格要求前后同一 jobId / 同一任务，再读取历史链上状态，本轮旧证据未改写。修复后独立复核及停启复核均通过。`verify-evidence.log` / `.json` 是首失败，final 与 after-restart 为后续成功。

钱包负向测试检查主网清单、测试回环 RPC 返回 chain 1、非回环 URL、错误 environmentId、角色、运行代码、部署块、ABI、任意目标/value/admin/transfer/尾随 calldata；没有访问主网。越权、预算不符、无 provider、重复 complete 的 Anvil 失败证据为真实 RPC `eth_call` 模拟，不宣称已广播失败交易。Foundry 回归另外覆盖角色权限、各终局重复操作、Funded 未提交拒绝、Open 取消、精确截止、迟到 fund/submit 原行为、舍入和多任务负债。

完整 SPEC 跟踪表当前为 21 PASS / 19 NOT_RUN；PASS 仅覆盖对应的本地演示或合约验证层次，没有因此宣称完整产品可交付。证据中扫描五个实际开发私钥，无匹配；这只检查本轮清单 / ABI / 证据，AC-26 的完整前端与执行容器检查仍为 NOT_RUN。

## 改动与复用

- 保留核心 `AgenticJobEscrow.sol`、`SigilGateHook.sol` 和两份原测试逐字节一致，锁文件及固定工具链不变。
- 新增 `MockBounty.sol`、`CourseLocal.t.sol`、`plugin/src/local/` 中的 EOA / CLI / 部署 / 演示 / 只读复核；不改变默认上游 MCP。
- 生成 `deployments/course-local.json` 和 `packages/shared/abi/`，地址来自部署、ABI 来自编译，没有复制手写 ABI。
- Makefile 新增 `deploy-local`、`seed-demo`、`demo-success MODE=chain`、`demo-reject`、`demo-expiry`、`test-e2e`、`cli`。
- Compose 新增保留历史 state 参数；宿主发布端口仍为 127.0.0.1，停止仍用 Compose stop，数据卷、备份和凭据未删除或修改。

## 运行与下一步

```bash
cd /home/cd233/CODE/AgentBounty
make up
make test-e2e
make stop
```

重复运行复用核对通过的已有部署并创建新 job。已有清单不匹配时直接失败，不自动重置链、改清单或部署到别的网络。源码回滚使用本项目 Git 分支；新实例和历史证据保留，不做数据清理。

当前未接入浏览器钱包 / 中文工作台、真实模型、受控 Python 模板及独立验收器，也没有完整 pending 持久化与多进程 nonce 锁。清单中的 Relay 地址是后续配置，不能解释为服务已启动。下一步按演示需要接入简洁中文页面与最小受控任务，不展开完整平台基础设施或 P1 增强。
