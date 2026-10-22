# 课程设计论文写作与排版记录

本目录保存2026年10月21日重写稿的章节、图源、数据摘录和生成脚本。此说明不进入论文正文。历史硕士论文式稿件及其证据保持原样。

提交文件位于上级 `output/`：

- `AgentBounty_课程设计论文_规范重写版.docx`
- `AgentBounty_课程设计论文_规范重写版.pdf`

正文题目沿用“基于以太坊的智能体任务交易系统设计与实现”，文件属性与封面定位为课程设计论文。封面个人信息栏留空，不代填姓名、学号、课程或指导教师。七章分别为绪论、相关技术、需求分析、总体设计、详细实现、系统测试、总结展望。

## 排版参考与采用规则

公开规范查阅日期为2026年10月21日：

1. [平顶山学院信息工程学院：课程论文（设计）撰写基本规范](https://xgy.pdsu.edu.cn/info/1096/2600.htm)。主要参考课程设计的组成、封面信息、A4页面、正文小四号和图题表题位置。
2. [西北农林科技大学：本科毕业论文（设计）写作规范（试用）](https://ylxy.nwsuaf.edu.cn/docs/2025-04/9db1ee8a55b04a6283151498ecde573d.pdf)。补充参考宋体/黑体及西文字体的分工、22磅行距、分级标题和参考文献组织。该文件允许非Windows平台使用思源等相近字体。
3. 前期系统论文结构调研保存在 `../system-thesis-research.md`，包括已查阅的公开系统设计类学位论文。本次只借鉴章节功能，不复制其表述或虚构本课题的学位属性。

没有指定学校模板，因此采用统一的通用课程设计样式，不声称逐项符合某一所学校的完整提交要求：

| 项目 | 实际设置 |
| --- | --- |
| 页面 | A4纵向；上下2.5 cm；左侧有效边距2.5 cm；右侧2 cm |
| 正文 | 小四12 pt；中文宋体；西文Times New Roman；首行缩进24 pt；固定22 pt行距 |
| 标题 | 黑体；章标题16 pt居中；二级14 pt；三级12 pt；章首换页 |
| 图表 | 按章编号；图题在下、表题在上；题注10.5 pt；表格采用三线式 |
| 表格分页 | 表题和表格保持相邻；行不拆分；表头设为可重复；本稿表格均完整同页 |
| 图片 | 简约黑白设计图与统计图；240 dpi；界面截图直接复制原图 |
| 页眉页码 | 封面不编号；前置页罗马数字；正文从1连续编号；正文页眉为论文题目 |
| 目录 | 收录两级标题；保留原生TOC与PAGEREF域、标题样式和书签；填入最终页码缓存 |
| 引文 | 按首次出现顺序编号；文中上标；参考文献采用顺序编码著录格式 |

Word样式指定宋体、黑体和Times New Roman。Linux的PDF渲染使用字体配置中的思源宋体、思源黑体及Liberation Serif替代，PDF嵌入所用字体。Word在其他机器上若采用不同替代字体，仍可能发生少量换行差异，PDF用于固定版面预览。

## 内容与数据选择

当前实现以自定义题目、交互式工作区、浏览器服务方提交和常驻自动验收为主线。保留三角色、托管状态、内容承诺、容器限制、查询索引与恢复设计；移除了开发阶段清单、大量命令与路径、预写说明和验收管理措辞。系统继承Souq的来源在绪论与参考文献中保留。

数据来源与提交稿位置：

| 内容 | 来源 | 使用位置 |
| --- | --- | --- |
| 当前功能与边界 | `docs/INTERACTIVE_DEMO.md`、ADR-0005及实际源码 | 第3～5章 |
| 自定义题目集成检查 | `evidence/oi-20261020/summary.json`及其原始记录 | 第6章功能与权限测试 |
| 任务60、61、62 | 对应运行的原始 `evidence.json` | 表6-4、表6-5、图6-1 |
| 运行界面 | `evidence/design-demo-20261020/browser-final/` | 图5-5～图5-7 |
| UI验证 | 同批次summary与browser-final/report | 第6章界面检查 |
| 查询基线 | `evidence/m4-20261011-prototype/performance-final/summary.json` | 表6-8、图6-2 |
| 既有恢复、资源、生成记录 | `../prototype-experiment-data.json`及其来源索引 | 第6章历史基础模块结果 |

当前三项自定义集成用例使用确定性候选，钱包交易为自动化EIP-1193适配器签名的真实本地交易，未改写为真人钱包或真实交互智能体测试。历史20次真实生成记录仍按19次完成、1次停止报告。历史性能仅作为2026年10月11日API基线，不改称当前版本重新测得的数据。

`data.json`保存图表输入与选用证据的SHA-256；`source-snapshot.json`记录阅读时的代码版本和工作树文件哈希。编写阶段仅核对和使用已有证据，没有新发起模型调用、链上交易或修改业务代码。

## 生成与检查

在仓库根目录执行：

```bash
./scripts/with-env.sh python docs/thesis/course-design/tools/make_figures.py
./scripts/with-env.sh python docs/thesis/course-design/tools/build_word.py
libreoffice -env:UserInstallation=file:///home/cd233/CODE/AgentBounty/.cache/thesis/course-lo-profile --headless --convert-to pdf --outdir docs/thesis/output docs/thesis/output/AgentBounty_课程设计论文_规范重写版.docx
./scripts/with-env.sh python docs/thesis/course-design/tools/check_document.py
```

检查程序从PDF更新 `page-map.json`；正文修改影响分页时，再构建、转换并检查一次，直到目录页码稳定。`review/quality-report.json`保留最终检查结果，`review/pages-*.jpg`为逐页目视复核用的缩略图。目录、图表编号、题注同页、页码、页边界和证据来源均纳入检查。
