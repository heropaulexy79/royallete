import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const DEFAULT_VERIFY_TOKEN = 'deskilz_whatsapp_verify_2026';

/**
 * GET /api/whatsapp/webhook
 * Meta WhatsApp Cloud API webhook verification handshake.
 * Set Callback URL in Meta to: https://deskilz.vercel.app/api/whatsapp/webhook
 * Set Verify Token in Meta to: WHATSAPP_WEBHOOK_VERIFY_TOKEN (or default: deskilz_whatsapp_verify_2026)
 */
export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const expectedToken =
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || DEFAULT_VERIFY_TOKEN;

  if (mode === 'subscribe' && token === expectedToken && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
}

/**
 * POST /api/whatsapp/webhook
 * Receives incoming WhatsApp message & delivery status webhooks from Meta.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Log delivery statuses or incoming replies for debugging in Vercel Logs
    const entry = body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    if (change?.statuses?.length) {
      const s = change.statuses[0];
      console.log('WhatsApp delivery status:', {
        id: s.id,
        status: s.status,
        recipient: s.recipient_id,
      });
    } else if (change?.messages?.length) {
      const m = change.messages[0];
      console.log('WhatsApp incoming message:', {
        from: m.from,
        type: m.type,
        text: m.text?.body,
      });
    }

    // Meta requires an immediate HTTP 200 OK response
    return NextResponse.json({ status: 'ok' }, { status: 200 });
  } catch (err) {
    console.error('WhatsApp webhook POST error:', err);
    return NextResponse.json({ status: 'ok' }, { status: 200 });
  }
}

