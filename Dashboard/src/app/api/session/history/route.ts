import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 设置是否拉取完整历史；变更后会重建连接 */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as { fullHistory?: unknown };
    if (typeof body.fullHistory !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: 'fullHistory 必须是布尔值' },
        { status: 400 },
      );
    }
    await sessionManager.setFullHistory(body.fullHistory);
    return NextResponse.json({ ok: true, ...sessionManager.snapshot() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
