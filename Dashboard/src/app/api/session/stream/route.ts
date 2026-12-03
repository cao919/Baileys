import { sessionManager } from '@/lib/wa/session-manager';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * SSE 实时推流：状态 / 二维码 / 日志 / 消息
 * 前端通过 EventSource 订阅，获得秒级实时体验。
 */
export async function GET(req: Request): Promise<Response> {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (data: unknown): void => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        } catch {
          /* client 已断开 */
        }
      };

      // 建立连接后立即推送一次全量快照
      send({ type: 'snapshot', ...sessionManager.snapshot() });

      const unsubscribe = sessionManager.subscribe((snapshot) => {
        send({ type: 'snapshot', ...snapshot });
      });

      // 心跳，防止代理空闲断连
      const heartbeat = setInterval(() => {
        send({ type: 'ping', at: Date.now() });
      }, 20000);

      req.signal.addEventListener('abort', () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* noop */
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}