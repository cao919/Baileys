import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';
import { RateLimitError, authorizeGateway } from '@/lib/wa/integration';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface SendBody {
  number?: string;
  text?: string;
}

/** 发送文本消息 */
export async function POST(req: Request): Promise<Response> {
  const auth = authorizeGateway(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error, code: 'UNAUTHORIZED' },
      { status: 401 },
    );
  }

  let body: SendBody;
  try {
    body = (await req.json()) as SendBody;
  } catch {
    return NextResponse.json({ ok: false, error: '请求体必须是 JSON' }, { status: 400 });
  }

  const number = (body.number ?? '').trim();
  const text = (body.text ?? '').trim();

  if (!number) {
    return NextResponse.json({ ok: false, error: '缺少手机号（number）' }, { status: 400 });
  }
  if (!text) {
    return NextResponse.json({ ok: false, error: '消息内容不能为空（text）' }, { status: 400 });
  }
  if (text.length > 4000) {
    return NextResponse.json({ ok: false, error: '消息内容过长（≤ 4000 字符）' }, { status: 400 });
  }

  try {
    const result = await sessionManager.sendText(number, text);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: 'RATE_LIMITED', retryAfterMs: err.retryAfterMs },
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    // 业务失败统一返回 ok:false（HTTP 200 携带业务码），前端以 data.ok 判断；
    // 未连接/会话未就绪等保护性错误不占用异常状态码。
    return NextResponse.json({
      ok: false,
      error: message,
      code: /未连接|未就绪/.test(message) ? 'SESSION_NOT_READY' : 'SEND_FAILED',
    });
  }
}