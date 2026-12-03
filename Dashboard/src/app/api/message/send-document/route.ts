import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';
import { RateLimitError, authorizeGateway } from '@/lib/wa/integration';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface SendDocumentBody {
  number?: string;
  fileName?: string;
  mimetype?: string;
  url?: string;
  path?: string;
  base64?: string;
  caption?: string;
}

/** 发送文档消息：url/path/base64 三选一，缺省 mimetype 为 application/pdf */
export async function POST(req: Request): Promise<Response> {
  const auth = authorizeGateway(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error, code: 'UNAUTHORIZED' },
      { status: 401 },
    );
  }

  let body: SendDocumentBody;
  try {
    body = (await req.json()) as SendDocumentBody;
  } catch {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON' }, { status: 400 });
  }

  const number = (body.number ?? '').trim();
  const fileName = (body.fileName ?? '').trim();
  const mimetype = (body.mimetype ?? '').trim() || 'application/pdf';
  const caption = body.caption?.trim();
  const url = body.url?.trim();
  const filePath = body.path?.trim();
  const base64 = body.base64?.trim();

  if (!number) {
    return NextResponse.json({ ok: false, error: '缺少手机号（number）' }, { status: 400 });
  }
  if (!fileName) {
    return NextResponse.json({ ok: false, error: '缺少文件名（fileName）' }, { status: 400 });
  }
  const sources = [url, filePath, base64].filter(Boolean);
  if (sources.length === 0) {
    return NextResponse.json(
      { ok: false, error: '缺少文档来源：url、path、base64 至少提供一个' },
      { status: 400 },
    );
  }
  if (sources.length > 1) {
    return NextResponse.json(
      { ok: false, error: '文档来源只能提供其一：url、path、base64' },
      { status: 400 },
    );
  }

  try {
    const result = await sessionManager.sendDocument(number, {
      fileName,
      mimetype,
      caption: caption || undefined,
      url,
      path: filePath,
      base64,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: 'RATE_LIMITED', retryAfterMs: err.retryAfterMs },
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({
      ok: false,
      error: message,
      code: /未连接|未就绪/.test(message)
        ? 'SESSION_NOT_READY'
        : /超过服务端上限|文档大小/.test(message)
          ? 'DOCUMENT_TOO_LARGE'
          : 'SEND_FAILED',
    });
  }
}
