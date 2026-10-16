# M4 完整本地原型交付

本轮依据“实现完整原型，不用太复杂”交付文件持久的本地系统。HTTP Relay、RPC事件索引、角色MCP、浏览器创建资助、Provider执行、Evaluator独立验收、资金证据与原任务取消/恢复已实现。合约、角色与分账语义沿用固定上游；没有增加云服务或新数据库。

## 实际结果

| 入口 | 实际结果 | 证据 |
| --- | --- | --- |
| 合约、真实Docker执行器 | 120/120、11/11通过 | contracts-test.log、executor-test.log |
| 原型模块、生成/存储/钱包适配 | 34/34、29/29通过 | commands/modules-controls-final-102911116921、adapter-wallet-controls-102636375572 |
| HTTP功能、运行控制、UI状态 | 14/14、10/10、7/7通过 | http-controls-final、runtime-control-concurrent-final、commands/frontend-control-state-102224814493 |
| 确定性重复任务 | 10/10完成 | scripted-repetitions/summary.json |
| 实际CLI生成任务 | 19/20完成，1次超时 | live-repetitions/summary.json |
| 原交易广播中断恢复 | 六任务均恢复，原hash/nonce及唯一结算核对通过 | recovery-final/recovery-summary.json |
| 索引、容器资源边界 | 4/4、3/3通过 | indexer/summary.json、pressure/summary.json |
| 浏览器签名与创建资助 | 原job19恢复后的10项检查通过 | browser/2026-10-11T09-39-30-439Z/browser-report.json |
| 存储离线、平台退出 | 原任务继续验收和结算 | storage-recovery-final、platform-exit/2026-10-11T10-08-17-128Z |
| 交错资金、重复通知与退款 | 本任务归因核对通过；原job54一次验收全额退款 | fund-attribution、relay-refund-2026-10-11T10-21-46-357Z |
| 最后HTTP负载测量 | 800/800正确返回；7/8组P95达1秒目标 | performance-final/summary.json及requests.ndjson |
| 构建、类型与全量lint | 通过，保留4项既有lint warning | final-summary.json逐入口来源 |

真实超时任务job36/run819a7ac7-6d03-4d7c-9f40-1c227ba34715保持Funded，无验收结算，实际失败计入20次分母；其Token未知。运行详情并发5的最后P95为1078.089740ms，超过目标；前轮1119.853225ms也保留。首轮MCP、浏览器和退款测试脚本失败分别保留，后续检查继续原任务，不创建替代成功样本。

原40项正式验收为37 PASS、0 FAIL、3 NOT_RUN。未运行的是完整模型工具越界、通用秘密泄漏和实际跨部署重置；此表与实际生成失败、性能目标分别采用各自口径。检查套件含重复覆盖，不累加为业务样本。

## 文件与运行

- [运行指南](../../docs/PROTOTYPE.md)：固定入口、页面、工具、恢复和停止命令。
- [论文源与Word](../../docs/thesis/README.md)：系统设计、模块图、产品实拍和统计。
- final-summary.json保存实际各项来源SHA；SOURCE_SHA256SUMS保存最终实现源码SHA。
- application-stop.json与commands/final-stop-103406321855记录安全停止。只停止本项目组件，数据及历史证据均保留。

浏览器使用Node端公开开发账户的EIP-1193夹具；交易和签名真实，但不据此声称验证钱包扩展。Anvil自动出块恢复不等同公开网络长期pending测试。资源探测各执行一次，不声称生产容量或通用容器安全审计。
