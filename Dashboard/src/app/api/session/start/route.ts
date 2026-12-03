import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 开启（或恢复）一个 WhatsApp 会话，幂等 */
export async function POST(request: Request): Promise<Response> {
  try {
    let body: { fullHistory?: unknown } = {};
    try {
      body = (await request.json()) as { fullHistory?: unknown };
    } catch {
      /* 允许空 body */
    }
    if (typeof body.fullHistory === 'boolean') {
      await sessionManager.setFullHistory(body.fullHistory);
    }
    await sessionManager.ensureStarted();
    return NextResponse.json({ ok: true, ...sessionManager.snapshot() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}