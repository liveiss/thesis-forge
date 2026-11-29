import { NextResponse } from 'next/server';
import { isPayConfigured } from '../../../../lib/payment';

export async function GET() {
  return NextResponse.json({ enabled: isPayConfigured() });
}
