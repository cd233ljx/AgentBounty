# ADR-0002：受控 Python 演练与中文证据工作台

日期：2026-10-10。状态：实施。延续 ADR-0001 的演示范围；用户确认真实模型暂缓，后续接本机 agy。本轮不接模型、不读取模型凭据。

在 M1 本地 EOA / CLI 和真实部署之上增加两个固定 Python 函数模板、明确标记的 scripted 修复、独立容器验收、Kubo 工件与中文只读页面。保留原核心合约、六态、单 evaluator、费用和 CID 字符串承诺。没有新协议、链上角色或资金语义。

数据采用 SPEC §9—10 的 TaskManifest / DeliveryManifest / VerificationReport / ArtifactRef；JSON 只序列化一次，保存原始字节。所有文件小于 256 KiB，Kubo 固定 CIDv1、sha2-256、raw leaves、256 KiB 分块和不包目录；上传后取回并核对原始字节、内容 keccak256 与 CID。链上仅存 CID 字符串的 keccak256；不从 bytes32 反推 CID。恢复票据在每次确认后保存到按环境、任务区分的本地路径。

Provider 只用公开模板和预设修复产生交付，明确记录 modelCalls=0；故障示例提交已知错误实现。Evaluator 从链上确认 Submitted、自己的地址与承诺，再从 Kubo 取回工件，使用另一工作目录、另一进程和新容器执行固定私有案例。候选容器不持有期望结果、钱包、模型凭据或 Docker socket；可信驱动器在容器外比较 JSON。基础设施错误保留 Submitted，不自动 reject。报告的 CID 承诺通过实际结算交易 calldata 核验。

中文工作台复用 frontend 的 Next.js 工程，以 /local 为演示入口；本地 profile 的根路径指向该入口，绕过上游云登录、Relay 和网络切换 hooks。只读 API 调用固定的本地证据读取程序，不接受命令、路径或自由交易参数；页面读取真实 RPC 状态、回执、余额及经核验的工件，代码/日志作为纯文本。链上事实与运行轨迹分开；浏览器本轮不持有演示角色私钥、不代签交易。

不建立完整 Relay/Indexer、MCP 适配、自动接单或 pending 恢复。演练写入串行运行，保留过程证据；交易回执未确定时停止，人工先按 hash 查询，不自动重试资金操作。Web 是查看入口，交易通过不同角色的 CLI 进程执行。完整 P0、live 记录和连续十次稳定性仍按实际结果保留 NOT_RUN。

验证范围：固定工具链编译、前端类型与 lint / build；两个正确模板实际容器验收与链上分账、已知错误验收与真实退款；stdout 伪造/超时/路径与网络限制；Kubo 取回和篡改拒绝；只读 API 与浏览器中文界面。真实命令、失败及成功日志单独保存。回滚使用项目 Git；不删除链、Kubo 卷、备份或历史证据。
