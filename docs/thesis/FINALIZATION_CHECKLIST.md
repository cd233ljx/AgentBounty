# 论文交付核对清单

本清单核对已经实现的本地原型、实际归档材料与论文表述。历史阶段保留；新增实验以各自冻结批次记录为准，全部统计已按冻结批次复算；第1、7章及最终摘要、正文表格与图的范围一致。身份和学校模板仍由作者定稿。

## 身份与格式

- [ ] 由真实提交者填写学校、专业、作者、学号、导师和提交日期。
- [ ] 学校提供模板后核对页边距、字号、封面、声明和引用规范；当前采用通用硕士论文格式。
- [ ] 致谢由作者依据实际经历定稿。
- [x] 最终Word目录、图表目录与交叉引用统一更新。

## 历史材料

- [x] job7/8的M3归档请求、流式响应、候选与交付/验收材料保留。
- [x] 两项历史live任务各4项公开与6项独立案例通过，结算输入绑定报告承诺，分账90/5/5。
- [x] modelCalls按控制器发起CLI生成次数计数；真实返回模型未知时保留空值。
- [x] 历史CLI权限、工具步骤和首次复核参数失败如实保留，没有解释为宿主强隔离。
- [x] M3的24项适配检查与25项浏览器检查独立归档，不将历史存储9项与后续11项混合为新的独立样本。

## 完整原型与集成材料

| 功能 | 源码与实际材料 | 核对状态 |
|---|---|---|
| 本地HTTP、签名请求与幂等 | plugin/src/local/prototype/server.ts、auth.ts；http-controls-final/summary.json的14项最终检查 | 已归档PASS |
| RPC日志与回退重建 | indexer.ts；indexer/summary.json的4项检查 | 已归档PASS |
| 角色MCP与受限工具 | prototype/mcp.ts；mcp-integration及原任务修复记录 | 源码与记录已归档，保留首次失败 |
| 同任务取消/恢复 | runtime.ts；runtime-control-concurrent-final/control-summary.json的10项最终检查 | 已归档PASS |
| 广播中断与原交易恢复 | journal.ts；recovery-final/recovery-summary.json | 已归档，按原hash/nonce核对 |
| 浏览器四步交易 | prototype-wallet.ts；job19的真实create、setBudget、approve、fund回执 | 同一任务闭环完成 |
| 浏览器拒签、错链、pending | browser首轮5项PASS与脚本断言失败；原job19恢复轮10项PASS | 保留两轮，不把失败改为PASS |
| 公共证据导出 | evidence API；job19证据JSON与浏览器导出验证 | 已核对真实报告、回执、工件与余额 |
| 前端完整检查批次 | frontend/20261011T094426Z/{typecheck.log,lint-all.log,build.log,checks.json}；commands/frontend-build-final-controls-101946869624.{json,log} | 09:44完整批次PASS；10:14最终type/lint与10:19最终控制守卫生产build PASS |
| 终态复核与停止中的控制 | prototype-view-state.ts；commands/frontend-control-state-102224814493.{json,log} | 7项状态回归PASS；既有run且控制字段缺失时也不新启动 |
| 失败任务详情与原运行控制 | browser/2026-10-11T10-27-58-407Z/fault-browser-report.json | 4项最终生产只读检查PASS；job36仍Funded、原Fault、无settlement/attribution |

上述路径除源码外均位于evidence/m4-20261011-prototype。浏览器使用Node侧公有开发账户作为EIP-1193测试钱包，真实签名与交易发生在Anvil31337；前端不含角色私钥，截图保留测试注入标记。浏览器扩展本身没有被本轮自动化结果覆盖。

React组件已核对请求key依赖、AbortController、运行轮询timer、钱包监听器清理、localStorage版本与scope、签名操作的角色条件，以及表单和tabpanel标签。运行终局会重新读取链上任务，避免保留启动时Funded状态的执行按钮。

最后一轮小修将已经结算但原运行Fault的同run复核与新任务执行区分；Worker仍在退出时不能恢复。资金主表以本任务资助及结算回执的逐笔归因为准，账户窗口变化与其他活动单列，归因不可用时保留null语义。7项状态测试通过；10:14Z的最终typecheck与全量lint原始日志分别在commands/frontend-typecheck-final-101412421497和frontend-lint-final-101412426043，均PASS、保留4项既有warning。资金页10:16Z只读重拍PASS，前一批次截图保留其拍摄时状态。既有run缺少控制布尔时的保守gate已纳入10:19最终生产构建；API给详情列表增加真实Worker控制状态后，10:27Z的详情、原运行与证据页面4项只读检查PASS，未签名或启动模型。

## 第6章实验与统计

- [x] 分模板live批次20次（19完成、1超时）已按全部尝试冻结；与早期观察分开。
- [x] Token仅取CLI真实字段；超时样本和未知实际模型保持null，未估填内部请求数或费用。
- [x] 独立scripted重复批次10次完成已按summary核对，不用合约测试函数数量替代业务样本。
- [x] 最后800条响应注明任务量、负载、机器、40次预热与测量窗口，P95复算一致；7/8目标与超标1078.090ms保留。
- [x] 六个资金步骤中断恢复有原始广播前后、hash/nonce、余额和结果材料。
- [x] 平台退出实验实际停止Web、Relay并核对监听消失，保留Anvil/Kubo；独立CLI继续原任务结算。
- [x] RAM、pids及tmpfs压力存在实际原始结果，不只引用Docker配置。
- [x] 最终摘要、正文表格、图表与结论统一使用冻结数据，已删除†和待实测占位。

实验来源与失败原件均已归档。正式规格仍有AC-23、AC-26、AC-34三项NOT_RUN，它们与本轮已完成的原型功能和实验口径分别说明。

## 实拍图与Word交付

- [x] 历史产品图保留，M4图来自实际本地页面。
- [x] 新8图的稳定素材文件名为fig5-18至fig5-25，最终正文编号见figure-catalog.json：市场、创建、详情、目录、运行、证据、模式、移动布局。
- [x] 新8图复制到flat figures，并记录源路径、route、job/run、模式、时间、视口和摘要；另保留5张原生功能区局部图。
- [x] 按实际Word宽15.4cm、高17.8cm规则核对源图缩放，形成product-screenshot-readability-v3.md；五张原生局部图来源已记录。
- [x] 最终资金归因页面服务刷新后只读重拍，主表逐行与jobAttributedDelta一致；源图与旧批次均保留。
- [x] 完成源码/证据清单与文件摘要，统一正文来源编号和图表目录。
- [x] 全文自动检查分页、图题同页、交叉引用与目录；人工核对前置页、设计实现章节、统计页及附录，详见visual-qc记录。

## 提交前一致性

- [x] 第1章工作范围、第5章实现、第6章结果、第7章结论和摘要使用本轮完整本地原型截点。
- [ ] 草案标准在提交时核对，实际ABI仍对应固定Souq版本及编译输出。
- [x] 首次失败、恢复过程、模式标识和样本口径保留，原始日志未覆盖。

最终Word/PDF共178页，章节源文件64206汉字，59图、77表、35条文献。自动QC及三份人工视觉记录均PASS，全部图题与图同页，目录页码零不一致；五处小表及末段孤页已修正。交付文件与来源摘要绑定于DELIVERY_MANIFEST.json，旧版本及失败原件保留。
