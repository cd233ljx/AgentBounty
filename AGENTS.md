<!-- Modified by AgentBounty contributors from Souq (6bf174a). -->
# AgentBounty 开发入口

- 使用简体中文回复。先读 `docs/SPEC.md`、`docs/TASKS.md` 和 `docs/UPSTREAM_DIFF.md`。
- 本项目由 Souq 固定提交派生，上游原说明保存在 `docs/upstream/`，原始规格交接包保存在 `docs/spec-bundle/`。以用户当前请求确定实施范围。
- 本地开发默认只使用 127.0.0.1、Anvil 31337 与无价值测试资产；不得隐式访问原作者 API、钱包或部署脚本。
- 使用 `scripts/with-env.sh` 或 Makefile 的固定工具链，不修改宿主默认 Node/Python、代理、认证或其他项目。
- 构建、类型检查和合约测试必须保留真实证据；尚未运行的验收项保持 NOT_RUN。
- 核心合约、协议、角色和资金语义变更先写 ADR；环境准备不代表 M1 及后续产品完成。
- `frontend/AGENTS.md` 的 Next.js 本地文档规则继续适用。
- 上级目录的 `AGENTS.md` 如存在则继续适用。使用 `make stop` 停止本地服务并保留数据卷、备份和凭据。
