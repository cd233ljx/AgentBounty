#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"
runtime=('./scripts/with-env.sh' node plugin/dist/local/prototype/runtime.js)
case "${1:-}" in
  watch) exec "${runtime[@]}" watch-evaluator ;;
  prepare) exec "${runtime[@]}" interactive-prepare "${2:?job ID required}" ;;
  submit) exec "${runtime[@]}" interactive-submit "${2:?run ID required}" ;;
  evaluate) exec "${runtime[@]}" evaluate "${2:?run ID required}" ;;
  inspect) exec "${runtime[@]}" inspect "${2:?run ID required}" ;;
  agent)
    identifier="${2:?需要任务编号或 runId}"
    uuid_pattern='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    if ! command -v agy >/dev/null; then
      printf '%s\n' '找不到 agy，请在已配置 agy 的终端运行。' >&2
      exit 127
    fi
    if [[ "$identifier" =~ ^[1-9][0-9]*$ ]]; then
      prepared="$("${runtime[@]}" interactive-prepare "$identifier")"
      run_id="$(./scripts/with-env.sh node -e '
        const { runId } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        process.stdout.write(runId);
      ' <<< "$prepared")"
    else
      run_id="$identifier"
    fi
    if [[ ! "$run_id" =~ $uuid_pattern ]]; then
      printf '%s\n' '需要有效的任务编号或 runId。' >&2
      exit 2
    fi
    cd "$project_root/.runtime/interactive/$run_id"
    printf '工作目录 %s\nrunId %s\n' "$PWD" "$run_id"
    exec agy --prompt-interactive "读取 TASK.md 和公开案例，仅修改 src/solution.py 的 solve(payload) 完成任务。不要读取参考实现、隐藏测试或凭据。完成代码后停止，告诉操作者返回网页切换 Provider 钱包运行公开自测，再点击正式提交评测。不要执行 submit、evaluate、退款或其他链上操作。" ;;
  *) echo 'Usage: scripts/demo-interactive.sh watch | prepare JOB | agent JOB_OR_RUN | submit RUN | evaluate RUN | inspect RUN'; exit 2 ;;
esac
