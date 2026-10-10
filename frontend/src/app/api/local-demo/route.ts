import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { isLocalDashboard } from "@/lib/local-demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const runFile = promisify(execFile);
const headers = { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  try {
    if (process.env.APP_PROFILE !== "course-local-scripted") throw new Error("Local profile required");
    const rpc = new URL(process.env.RPC_URL ?? "http://127.0.0.1:8545");
    if (rpc.protocol !== "http:" || rpc.hostname !== "127.0.0.1" ||
        rpc.username || rpc.password || rpc.pathname !== "/" || rpc.search || rpc.hash) {
      throw new Error("Local RPC required");
    }
    // `make web` starts Next from frontend/. No request data becomes a path or argument.
    const projectRoot = resolve(process.cwd(), "..");
    const node = resolve(projectRoot, ".tools/node/v22.23.2/bin/node");
    const script = resolve(projectRoot, "plugin/dist/local/dashboard.js");
    const { stdout } = await runFile(node, [script], {
      cwd: projectRoot,
      env: { NODE_ENV: process.env.NODE_ENV, APP_PROFILE: "course-local-scripted", RPC_URL: rpc.href },
      timeout: 15_000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: "utf8",
      windowsHide: true,
    });
    const data: unknown = JSON.parse(stdout);
    if (!isLocalDashboard(data)) throw new Error("Invalid local response");
    return Response.json(data, { headers });
  } catch {
    // Child errors may contain environment values or absolute filesystem paths.
    return Response.json({
      error: "本地数据暂时不可用。请确认 Anvil 已启动、本地部署有效，并已运行 make local-build；本页不会使用演示占位数据。",
    }, { status: 503, headers });
  }
}
