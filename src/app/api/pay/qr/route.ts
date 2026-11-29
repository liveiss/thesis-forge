import { NextResponse } from 'next/server';

/** 只允许代理支付渠道自己的二维码图片，避免混合内容拦截和开放代理 */
const ALLOWED_HOSTS = new Set([
  'api.xunhupay.com',
  'api.dpweixin.com',
  'api.diypc.com.cn',
  'admin.xunhupay.com',
  'www.xunhupay.com',
]);

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('u');
  if (!raw) return new NextResponse('missing u', { status: 400 });

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new NextResponse('bad url', { status: 400 });
  }

  if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
    return new NextResponse('forbidden', { status: 403 });
  }

  try {
    const res = await fetch(target.toString(), { signal: AbortSignal.timeout(12000) });
    if (!res.ok) return new NextResponse('upstream error', { status: 502 });
    const buffer = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || 'image/png';
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[二维码代理失败]', error);
    return new NextResponse('upstream error', { status: 502 });
  }
}
