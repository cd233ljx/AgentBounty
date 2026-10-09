# AgentBounty 规格交接包

这是项目规格与执行清单，不含已经实现的应用，也不含已经跑通的测试报告。

## 文件

| 文件 | 作用 |
|---|---|
| [AgentBounty_SPEC_v1.0.md](AgentBounty_SPEC_v1.0.md) | 完整产品与工程规格，需求唯一权威；包含 40 项验收场景 |
| [TASKS.md](TASKS.md) | 26 个主线实施任务、5 个可选任务与里程碑闸门 |
| [UPSTREAM_BASELINE.json](UPSTREAM_BASELINE.json) | 本次核对的上游 commit、关键文件 blob 与证据边界 |
| [ACCEPTANCE_STATUS.json](ACCEPTANCE_STATUS.json) | 40 项验收状态模板，全部初始为 NOT_RUN |
| [SHA256SUMS](SHA256SUMS) | 包内文档和模板的内容校验 |

## 已冻结的方向

复用 Souq，而非重写全栈；本地 profile 优先；真实合约和真实最小 Agent；单一指定 Evaluator 独立验收；ERC-8004、加密与公开测试网属于可选增强。

本次只做了选定源码的静态读取与官方文档核对，未安装上游依赖、运行合约测试或部署链上实例。所有运行结论必须在实施阶段补上真实证据。

## 给编程助手的启动指令

> 先读 AgentBounty_SPEC_v1.0.md 与 TASKS.md，仅执行 M0。固定 Souq 提交，检查构建和依赖并运行能执行的上游测试，输出真实日志和差异表。不要先重写前端，不要新增协议，不要操作主网或原作者服务。完成 M0 的证据后再推进 M1 的本地真实链上闭环。

实现过程中将规格放到目标仓库的 `docs/SPEC.md`，任务索引放到 `docs/TASKS.md`，并同步修改文件链接。不要把目标仓库路径误认为交接包中已经存在的应用代码。
