# AgentBounty 系统设计与实现论文逐章修订稿

题目：基于以太坊的智能体任务交易系统设计与实现。

Word交付：`output/AgentBounty_系统设计论文_逐章修订版.docx`。按通用中文硕士论文格式，七章依次为绪论、相关技术、需求分析、总体设计、详细设计与实现、系统测试、总结展望。正文采用需求—设计—实现—测试主线，封面身份留空，†最终集成与新增测试回填集中说明。

本轮约4.8万汉字、34幅图、57张表、35条文献，通用格式排版共127页。所有图为依据本项目重新绘制或既有真实截图，统计使用归档数据；图号按首次出现顺序编排。PDF为排版验证文件，正文目录保留可更新Word字段与实算页码。最终自动检查PASS，目录页码全部一致；已人工查看核心设计、数据字典、工作台与测试图表，修正签名调用和环境故障分支，并避免Gas合计行单独跨页。

## 逐章改动

| 章节 | 本轮主要改动 |
|---|---|
| 第1章 | 用应用场景、建设目标和系统工作替换方法问题主线 |
| 第2章 | 补前后端、接口、工具链及选型与业务职责的关系 |
| 第3章 | 六模块功能分解、业务泳道、四类用例规约和图后解读 |
| 第4章 | 五层架构、模块、部署、真实数据字典、接口认证、页面、锁与恢复 |
| 第5章 | 按发布、存储、生成、验收、工作台和管理展开具体处理，配11幅图 |
| 第6章 | 19张环境、操作、权限、故障、资金与统计表，7幅业务和数据图 |
| 第7章 | 系统工作、功能结果、适用范围及后续建设 |
| 前后置材料 | 重写中英文摘要，更新目录、图表目录、真实live入口与核对清单 |

## 材料与数据

- `system-thesis-research.md`：新增中文官方全文阅读页码、图表顺序及写法分析。
- `research-notes.md`：原五篇硕士论文与技术文献核验记录。
- `system-inventory.md`：当前模块、字段、页面、接口、数据与截图来源。
- `chapters/`、`source.md`：章节和汇总源码，便于后续逐章编辑。
- `references.json`：35条书目；仅已核实的Frauenthaler论文标注官方获奖记录。
- `experiment-data.json`：M2三次确定性场景与M3两次真实生成；后来job9另列于项目归档。
- `figure-catalog.json`：图题、显示顺序、稳定素材文件名和来源。
- `REVISION_SOURCES_20261011.json`：本轮引用的来源哈希；原`EVIDENCE_SNAPSHOT.json`保留。
- `FINALIZATION_CHECKLIST.md`：目标集成与测试回填位置。
- `build-stats.json`、`quality-report.json`：Word数量、分页、目录、图表和包结构检查。

## 重建

排版库只位于项目`.cache/thesis/python/`。使用固定入口：

```bash
./scripts/with-env.sh python docs/thesis/tools/make_figures.py
./scripts/with-env.sh python docs/thesis/tools/build_word.py
libreoffice -env:UserInstallation=file:///home/cd233/CODE/AgentBounty/.cache/thesis/lo-profile --headless --convert-to pdf --outdir docs/thesis/output docs/thesis/output/AgentBounty_系统设计论文_逐章修订版.docx
./scripts/with-env.sh python docs/thesis/tools/check_document.py
```

首次渲染会更新page-map；再构建和渲染以同步目录缓存，直到检查通过。编辑Word后可更新目录字段。

上一版Word与PDF保留于原文件名及`output/archive-v1/`。本轮只修改论文目录，没有启动项目服务、调用模型、广播交易或改写历史证据。
