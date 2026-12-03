import { backendUrl } from "../../lib/backend";

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const reqUrl = new URL(request.url);
  if (origin === reqUrl.origin) return true;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (host && parsedOrigin.host === host) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    if (!forwardedProto || `${forwardedProto}:` === parsedOrigin.protocol) {
      return true;
    }
  }
  const loopback = new Set(["localhost", "127.0.0.1"]);
  if (
    loopback.has(parsedOrigin.hostname) &&
    loopback.has(reqUrl.hostname) &&
    parsedOrigin.port === reqUrl.port &&
    parsedOrigin.protocol === reqUrl.protocol
  ) {
    return true;
  }
  return false;
}

export async function POST(request: Request) {
  const backend = backendUrl();
  if (!backend)
    return Response.json(
      { message: "当前未连接 AI 后端，请使用快照匹配。" },
      { status: 503 },
    );
  if (!isAllowedOrigin(request))
    return Response.json({ message: "请求来源不匹配" }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 20000)
      return Response.json({ message: "请求过长" }, { status: 413 });
    const payload = JSON.parse(raw);
    if (
      typeof payload?.message !== "string" ||
      payload.message.trim().length < 4 ||
      payload.message.length > 1000
    )
      return Response.json(
        { message: "请用 4–1000 字描述研究需求" },
        { status: 400 },
      );
    const isStream = Boolean(payload.stream);
    const response = await fetch(`${backend}/api/research-assistant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: payload.message,
        followUps: payload.followUps,
        requirements: payload.requirements,
        stream: isStream,
      }),
      signal: AbortSignal.timeout(55000),
    });
    const contentType = response.headers.get("content-type") || "";
    if (isStream && response.ok && response.body && contentType.includes("application/x-ndjson")) {
      return new Response(response.body, {
        status: response.status,
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no",
        },
      });
    }
    return Response.json(await response.json(), {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { message: "AI 服务暂不可用，可继续使用快照匹配。" },
      { status: 503 },
    );
  }
}
