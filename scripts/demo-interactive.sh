#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"
case "${1:-}" in
  watch) exec ./scripts/with-env.sh node plugin/dist/local/prototype/runtime.js watch-evaluator ;;
  prepare) exec ./scripts/with-env.sh node plugin/dist/local/prototype/runtime.js interactive-prepare "${2:?job ID required}" ;;
  submit) exec ./scripts/with-env.sh node plugin/dist/local/prototype/runtime.js interactive-submit "${2:?run ID required}" ;;
  evaluate) exec ./scripts/with-env.sh node plugin/dist/local/prototype/runtime.js evaluate "${2:?run ID required}" ;;
  inspect) exec ./scripts/with-env.sh node plugin/dist/local/prototype/runtime.js inspect "${2:?run ID required}" ;;
  agent)
    run_id="${2:?run ID required}"
    [[ "$run_id" =~ ^[0-9a-fA-F-]{36}$ ]] || exit 2
    cd ".runtime/interactive/$run_id"
    exec agy --prompt-interactive "读取 TASK.md 和公开案例，仅修改 src/solution.py 的 solve(payload) 完成任务。不要读取参考实现、隐藏测试或凭据。完成代码后停止，告诉操作者返回网页切换 Provider 钱包运行公开自测，再点击正式提交评测。不要执行 submit、evaluate、退款或其他链上操作。" ;;
  *) echo 'Usage: scripts/demo-interactive.sh prepare JOB | agent RUN | submit RUN | evaluate RUN | inspect RUN'; exit 2 ;;
esac
