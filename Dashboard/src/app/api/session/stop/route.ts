import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 断开连接（保留凭证） */
export async function POST(): Promise<Response> {
  try {
    await sessionManager.stop();
    return NextResponse.json({ ok: true, ...sessionManager.snapshot() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}