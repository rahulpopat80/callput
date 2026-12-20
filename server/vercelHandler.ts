import type { IncomingMessage, ServerResponse } from 'node:http';
import { app } from './app.ts';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  try {
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : 'Serverless handler error',
        })
      );
    }
  }
}
