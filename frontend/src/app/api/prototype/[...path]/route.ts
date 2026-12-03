export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const responseHeaders = { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
const allowed = /^(config|auth\/challenge|tasks\/prepare|relay\/jobs(?:\/[0-9]+)?|relay\/agents(?:\/0x[0-9a-fA-F]{40})?|relay\/events|runs(?:\/[a-zA-Z0-9_-]+(?:\/(?:events|cancel|resume))?)?|evidence\/jobs\/[0-9]+(?:\/export)?|interactive\/[0-9a-f-]{36}\/(?:candidate|test|package|download)|pin)$/;

async function forward(request: Request, context: { params: Promise<{ path: string[] }> }) {
  if (!["course-local-scripted", "course-local-live"].includes(process.env.APP_PROFILE ?? "")) {
    return Response.json({ error: { code: "FORBIDDEN", message: "仅本地课程环境开放此接口。", retryable: false } },
      { status: 403, headers: responseHeaders });
  }
  const { path } = await context.params;
  const pathname = path.join("/");
  if (!allowed.test(pathname)) return Response.json({ error: { code: "INVALID_INPUT", message: "接口路径不可用。", retryable: false } },
    { status: 404, headers: responseHeaders });
  // Neither user input nor environment configuration can change the relay host.
  const target = new URL(`http://127.0.0.1:8787/${pathname}`);
  const source = new URL(request.url);
  for (const key of ["cursor", "limit", "status", "afterSeq", "afterCursor", "jobId"]) {
    const value = source.searchParams.get(key);
    if (value !== null) target.searchParams.set(key, value);
  }
  try {
    const body = request.method === "POST" ? await request.text() : undefined;
    if (body && new TextEncoder().encode(body).length > 128 * 1024) return Response.json({ error: {
      code: "INVALID_INPUT", message: "请求体过大。", retryable: false,
    } }, { status: 413, headers: responseHeaders });
    const response = await fetch(target, { method: request.method, body, cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(120_000) });
    return new Response(await response.text(), { status: response.status,
      headers: { ...responseHeaders, "Content-Type": response.headers.get("content-type") ?? "application/json" } });
  } catch {
    return Response.json({ error: { code: "STORAGE_UNAVAILABLE", message: "本地原型服务暂时不可用，请稍后重试。", retryable: true } },
      { status: 503, headers: responseHeaders });
  }
}
export const GET = forward;
export const POST = forward;
