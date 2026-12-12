#!/usr/bin/env bash
set -euo pipefail
project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
session=agentbounty-demo
if ! tmux has-session -t "$session" 2>/dev/null; then
  tmux new-session -d -s "$session" -n services -c "$project_root"
  tmux split-window -h -t "$session:services" -c "$project_root"
  tmux split-window -v -t "$session:services.1" -c "$project_root"
  tmux new-window -t "$session" -n agent -c "$project_root"
  tmux new-window -t "$session" -n evaluator -c "$project_root"
  tmux set-option -t "$session" mouse on
  tmux set-option -t "$session" remain-on-exit on
  # Stage commands only. Operator presses Enter after checking existing listeners.
  tmux send-keys -t "$session:services.0" -l 'make status'
  tmux send-keys -t "$session:services.1" -l 'make prototype-relay'
  tmux send-keys -t "$session:services.2" -l 'make prototype-oi-web'
  tmux select-window -t "$session:services"
fi
if [[ "${1:-}" != --no-attach ]]; then exec tmux attach-session -t "$session"; fi
