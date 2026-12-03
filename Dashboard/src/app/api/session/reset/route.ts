import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 清除凭证并重新扫码（更换账号 / 恢复会话） */
export async function POST(): Promise<Response> {
  try {
    await sessionManager.reset();
    return NextResponse.json({ ok: true, ...sessionManager.snapshot() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}