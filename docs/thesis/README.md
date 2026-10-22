# AgentBounty 论文交付与历史稿

**当前课程设计提交稿（2026-10-21）**：[Word](output/AgentBounty_课程设计论文_规范重写版.docx)、[PDF](output/AgentBounty_课程设计论文_规范重写版.pdf)。该稿围绕当前自定义题目、交互式作答、浏览器提交和自动验收流程重写，共 45 页，15 图、20 表、16 条文献；章节、图源、排版和质量核对见 [course-design/README.md](course-design/README.md)。封面个人信息留空。

下文保留此前系统设计长稿的说明、实验口径和重建方法，作为历史材料。

## 历史系统设计与实现论文

题目：基于以太坊的智能体任务交易系统设计与实现。

[最终Word：原型实测完善版](output/AgentBounty_系统设计论文_原型实测完善版.docx)；[同版PDF排版预览](output/AgentBounty_系统设计论文_原型实测完善版.pdf)。采用通用中文软件工程硕士论文格式。七章正文按需求、设计、实现、测试展开，约64206个汉字（章节源文件口径），59幅图、77张表、35条文献；共178页，全文自动检查PASS；最终SHA以quality-report.json、DELIVERY_MANIFEST.json为准。

本轮已将原有待集成功能落实为完整轻量原型：本地HTTP Relay、文件持久RPC索引、角色MCP、浏览器四步创建资助、Provider执行、Evaluator独立验收、证据导出及原任务中断恢复。第4章重绘分层架构、部署与模块依赖；第5章用处理图、数据表、8张真实整页截图和5张原生局部图逐模块说明；第6章新增实际重复任务、容器资源、六交易点恢复、资金交错与HTTP响应统计。以前版本和失败原件保留。

## 实际测试与统计口径

| 实验或检查 | 本轮实际结果 |
| --- | --- |
| 确定性独立重复任务 | 10/10完成，两个模板各5次 |
| 实际CLI生成任务 | 19/20完成，两个模板各10次；job36调用超时 |
| 六交易点中断恢复 | 6个独立任务SIGKILL后按原hash/nonce恢复并结算 |
| HTTP正式响应 | 最后源码版本800/800正确返回；每路线预热10次不计入 |
| HTTP八组P95目标 | 7/8达1秒目标；运行详情并发5为1078.090ms |
| 合约 / Docker执行器 | 120/120、11/11检查通过 |
| 原型模块 / 生成存储钱包适配 | 34/34、29/29检查通过，套件不相加为独立业务样本 |
| HTTP功能 / 运行控制 / UI控制状态 | 14/14、10/10、7/7通过 |
| 正式规格验收表 | 37 PASS / 0 FAIL / 3 NOT_RUN，范围与原型结果单列 |

job36保持真实Funded状态且没有结算，Token未知。首轮MCP、浏览器及退款检查失败保留，续检继续原任务。失败样本、第一次HTTP超标和最终HTTP超标均写入结果分析，没有填造样本或模型内部请求数。全部测量与构建原始材料在[本轮实验归档](../../evidence/m4-20261011-prototype/SUMMARY.md)，原型操作见[运行指南](../PROTOTYPE.md)。

## 源码与图片

- chapters/：当前七章与附录源文件；source.md为构建时生成的汇总稿。
- figure-catalog.json：正文59图的最终编号、出现顺序、来源、分辨率及SHA；素材文件名保持稳定。
- product-screenshots-v3.json：真实页面及原生功能区截图，记录job/run、路由、时间、视口、拍摄源与哈希。
- product-screenshot-readability-v3.md：按Word实际宽高核对字号。整页图说明布局，关键结果另给局部图、正文及结构化表格。
- prototype-experiment-data.json：以冻结重复批次和最终800条HTTP原始记录复算；30次重复与恢复、MCP等功能任务分开统计。
- PROTOTYPE_SOURCES_20261011.json：最终实现、正文、59图、引用及M4公开归档的来源摘要；历史两份来源快照不覆盖。
- system-thesis-research.md、research-notes.md、references.json：公开硕士论文结构分析及35条核实书目。
- FINALIZATION_CHECKLIST.md、quality-report.json、visual-qc-*-v3.json：身份、来源一致性、自动分页与人工视觉核对。

学校、专业、作者、学号与导师字段留空，致谢为待作者定稿的预写文本。当前未获得学校专用模板。AC-23完整模型工具越界、AC-26通用秘密泄漏与AC-34实际跨部署重置仍NOT_RUN，不将局部覆盖扩大为完整正式规格验收。

## 重建当前版本

项目专用排版依赖位于.cache/thesis/python；使用固定工具链入口。现有图片与统计可直接构建：

```bash
./scripts/with-env.sh python docs/thesis/tools/finalize_catalog.py
./scripts/with-env.sh python docs/thesis/tools/build_word.py
libreoffice -env:UserInstallation=file:///home/cd233/CODE/AgentBounty/.cache/thesis/lo-profile --headless --convert-to pdf --outdir docs/thesis/output docs/thesis/output/AgentBounty_系统设计论文_原型实测完善版.docx
./scripts/with-env.sh python docs/thesis/tools/check_document.py
```

check_document依据渲染更新page-map。若编辑正文使目录变化，再构建、渲染、检查直至PASS。统计复算使用collect_prototype_statistics.py --require-final；新增设计图由make_prototype_figures.py生成，新增五张统计图由make_measurement_figures.py生成，之后重新执行finalize_catalog.py。旧make_figures.py属于早期版本，当前重建无需运行它。

文档核对完成后执行freeze_prototype_sources.py保存当前公开来源摘要。输出Word/PDF与QC文件由DELIVERY_MANIFEST.json单独绑定，避免来源清单循环引用自身。前两版Word/PDF及章节源快照保留在原文件名与output/archive-v1、archive-v2；本轮没有删除历史记录。
