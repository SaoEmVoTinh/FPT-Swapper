import { connection, NextRequest, NextResponse } from "next/server";

const HOP_BY_HOP_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-length",
  "te",
  "trailer",
  "upgrade",
  "proxy-authenticate",
  "proxy-authorization",
  "expect",
]);

function resolveBackendBaseUrl(): { url?: string; configError?: string } {
  const isVercel = Boolean(process.env.VERCEL);
  const boundUrl = process.env.BACKEND_URL?.trim();

  if (isVercel) {
    if (!boundUrl) {
      return {
        configError:
          "Chưa có BACKEND_URL trên Vercel. Vào Vercel → Settings → General, để trống Root Directory (đừng điền frontend), chọn Framework Preset là Services rồi Redeploy.",
      };
    }
    if (
      boundUrl.includes("localhost") ||
      boundUrl.includes("127.0.0.1")
    ) {
      return {
        configError:
          "BACKEND_URL trên Vercel đang bị đặt tay thành localhost. Vào Vercel → Settings → Environment Variables, XÓA biến BACKEND_URL rồi Redeploy để Vercel tự gắn URL Backend.",
      };
    }
    return { url: boundUrl };
  }

  if (boundUrl) {
    return { url: boundUrl };
  }

  if (process.env.NEXT_PUBLIC_API_URL?.startsWith("http")) {
    return {
      url: process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/v1\/?$/, ""),
    };
  }

  return { url: "http://localhost:8001" };
}

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getRequestHost(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return (forwarded || req.headers.get("host") || req.nextUrl.host || "").toLowerCase();
}

async function proxyToBackend(req: NextRequest) {
  await connection();

  const origin = req.headers.get("origin");
  if (STATE_CHANGING_METHODS.has(req.method) && origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return NextResponse.json(
        { detail: "CSRF origin validation failed." },
        { status: 403 }
      );
    }
    const reqHost = getRequestHost(req);
    if (!reqHost || originHost !== reqHost) {
      return NextResponse.json(
        { detail: "CSRF origin validation failed." },
        { status: 403 }
      );
    }
  }

  const { url: backendBase, configError } = resolveBackendBaseUrl();
  if (!backendBase) {
    return NextResponse.json({ detail: configError }, { status: 502 });
  }

  const targetUrl = new URL(
    `${req.nextUrl.pathname}${req.nextUrl.search}`,
    backendBase
  );

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  if (STATE_CHANGING_METHODS.has(req.method) && origin) {
    // Same-origin was verified against the frontend host above; align Origin
    // with the internal backend target so backend CSRF checks succeed across
    // Vercel Services / reverse proxies.
    headers.set("origin", targetUrl.origin);
  }
  const frontendHost = getRequestHost(req);
  if (frontendHost && !headers.has("x-forwarded-host")) {
    headers.set("x-forwarded-host", frontendHost);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? await req.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown error";
    const detail = process.env.VERCEL
      ? `Không kết nối được tới Backend trên Vercel (${reason}).`
      : "Không kết nối được tới Backend local (kiểm tra uvicorn port 8001).";
    return NextResponse.json({ detail }, { status: 502 });
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower !== "content-encoding" &&
      lower !== "content-length" &&
      lower !== "transfer-encoding" &&
      lower !== "set-cookie"
    ) {
      responseHeaders.set(key, value);
    }
  });

  const setCookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", cookie);
  }

  return new NextResponse(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export async function GET(req: NextRequest) {
  return proxyToBackend(req);
}

export async function POST(req: NextRequest) {
  return proxyToBackend(req);
}

export async function PUT(req: NextRequest) {
  return proxyToBackend(req);
}

export async function PATCH(req: NextRequest) {
  return proxyToBackend(req);
}

export async function DELETE(req: NextRequest) {
  return proxyToBackend(req);
}
