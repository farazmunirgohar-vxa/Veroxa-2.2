import { env } from 'cloudflare:workers';
import demo from '../../../worker/index.js';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return demo.fetch(request, env);
}
export async function POST(request: Request) {
  return demo.fetch(request, env);
}
