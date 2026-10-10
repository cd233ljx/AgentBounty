# 受控 Python 演示执行器

该入口只接受 `dedupe-stable-v1`、`merge-intervals-v1` 两个固定模板；不调用模型，也不执行链上交易。Provider 的 public 测试和 Evaluator 的 private 验收都通过同一冻结的运行规则，分别使用独立案例包。

```bash
./scripts/with-env.sh python services/executor/runner.py \
  --template dedupe-stable-v1 \
  --candidate /home/cd233/CODE/AgentBounty/fixtures/python-function-repair/dedupe-stable-v1/reference.py \
  --suite private
```

stdout 只输出一份 JSON 报告。`pass` / `fail` 表示执行完成，exit 0；模板、工件或 Docker 基础设施故障输出 `infrastructure_error`，exit 2，诊断也写 stderr。调用者不得把基础设施故障当作自动退款依据。候选文件及路径祖先不得是 symlink，必须是绝对路径的普通 `.py` 文件，不超过 256 KiB。驱动器只读取候选字节，再创建只读快照，不在宿主 import / exec / eval 候选代码。

每个案例启动全新 `docker run` 容器，镜像严格读取 `versions.json.images.pythonSandbox`，禁止隐式 pull。候选快照是唯一 bind mount，位于 `/candidate/solution.py`，只读。固定 wrapper 通过命令参数提供，输入通过 stdin 单条发送，期望输出和案例包始终留在宿主可信比较器。容器使用无网络、UID/GID 65534、只读根目录、删除全部 capabilities、no-new-privileges、默认 seccomp、1 CPU / 512 MiB / 64 pids、32 MiB tmpfs、1 MiB 文件限制、3 秒单案例外部 watchdog、64 KiB stdout 和 32 KiB stderr 上限。执行后仅清理本次随机命名的临时容器，不操作项目服务或卷。

合法 stdout 必须是单个 UTF-8 JSON 值；禁止额外文本、多份 JSON、重复 object key、NaN、Infinity、溢出的浮点数。排序 object keys 后规范化比较，数组保序，整数 `1` 与浮点数 `1.0` 不同。候选的“all tests passed”文本不会产生通过判定。容器未启动、镜像缺失或 Docker 管理失败归基础设施故障；成功启动后的非零退出、非法输出、结果错误、输出超限、超时或 OOM 归业务失败，即使候选退出码是 125。

报告含 `summary/cases/imageDigest/policyHash/candidateHash/startedAt/finishedAt`，案例含 `observedOutput`（合法 JSON 或 null）、`observedOutputHash`、`expectedOutputHash`、`durationMs/result/exitCode`。执行器的哈希显式使用 `sha256:<hex>`，基于原始 policy / candidate 字节和规范化输出字节；协议层需要的 keccak256 承诺由上层编排器独立计算。`sandbox` 来自实际 `docker inspect`，不是配置自报。镜像自带 `GPG_KEY` 是公开的 Python 构建签名公钥，不是宿主凭据；宿主环境变量不传入容器。

```bash
./scripts/with-env.sh python -m unittest discover -s services/executor/tests -v
RUN_EXECUTOR_DOCKER_TESTS=1 ./scripts/with-env.sh python -m unittest discover -s services/executor/tests -v
```

真实 Docker 检查生成 `evidence/m2-20261010-demo/executor-*.json`：两个模板的正确/错误提交、伪造成功文本、不完整/非有限 JSON、退出码 125、watchdog、输出上限、网络/挂载/权限/资源配置。测试只运行合成课程候选程序；普通 Docker 仍依赖宿主内核和可信管理员，不代表生产级任意不可信代码托管。
