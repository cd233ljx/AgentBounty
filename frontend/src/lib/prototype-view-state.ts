interface RunState {
  status: string; stage?: string; cancelled?: boolean; workerActive?: boolean;
}

// Chain terminality prevents a new run. An inactive Fault may still need to
// verify the original run's archived receipts, without funding a second job.
export function runControlState(jobStatus: string, run?: RunState) {
  const terminal = ["Completed", "Rejected", "Expired"].includes(jobStatus);
  const inactive = run?.workerActive === false;
  const fault = run?.stage === "Fault" || run?.stage === "Failed";
  const reverify = inactive && fault && ["Completed", "Rejected"].includes(jobStatus);
  const stopping = run?.workerActive === true && !!(run.cancelled || run.stage === "Cancelled" || run.status === "CANCELLING");
  const recoverable = !!run && inactive && (reverify || (!terminal && (
    run.cancelled || run.stage === "Cancelled" || fault ||
    ["PAUSED", "CANCELLED", "TX_STATUS_UNKNOWN", "RECOVERY_REQUIRED", "IN_PROGRESS"].includes(run.status)
  )));
  const running = !!run && !terminal && !recoverable && (run.workerActive === true ||
    ["IN_PROGRESS", "RUNNING", "CANCELLING"].includes(run.status));
  return { terminal, reverify, stopping, recoverable, running,
    canStart: jobStatus === "Funded" && !run && !running && !recoverable && !stopping };
}
