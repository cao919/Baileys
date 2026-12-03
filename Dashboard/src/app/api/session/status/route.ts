import { NextResponse } from 'next/server';
import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 会话状态快照（含二维码、日志、消息），供轮询与页面初始化 */
export async function GET(): Promise<Response> {
  return NextResponse.json({ ok: true, ...sessionManager.snapshot() });
}