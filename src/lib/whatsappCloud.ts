/**
 * Meta WhatsApp Cloud API integration for automatic server-to-WhatsApp
 * branded PNG receipt image delivery (zero extra taps from customer).
 *
 * Required Environment Variables (in Vercel & .env.local):
 * - WHATSAPP_CLOUD_ACCESS_TOKEN  : Permanent/System-User Meta Cloud API token
 * - WHATSAPP_PHONE_NUMBER_ID     : Phone Number ID from Meta WhatsApp Manager
 * - WHATSAPP_RECIPIENT_NUMBER    : Restaurant WhatsApp number to receive orders (defaults to NEXT_PUBLIC_WHATSAPP_NUMBER)
 */

export function isWhatsAppCloudConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID
  );
}

export async function sendReceiptImageViaWhatsAppCloud({
  to,
  imageUrl,
  orderCode,
  customerName,
  customerPhone,
  totalPrice,
  itemCount,
}: {
  to?: string;
  imageUrl: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  totalPrice: number;
  itemCount: number;
}): Promise<{ sent: boolean; messageId?: string; error?: string }> {
  const token = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const rawRecipient =
    to ||
    process.env.WHATSAPP_RECIPIENT_NUMBER ||
    process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ||
    '2347030574580';

  if (!token || !phoneNumberId) {
    return { sent: false, error: 'WhatsApp Cloud API credentials not configured' };
  }

  const recipient = rawRecipient.replace(/\D/g, '');
  const caption =
    `🧾 NEW VERIFIED ORDER #${orderCode}\n` +
    `👤 Customer: ${customerName}\n` +
    `📞 Phone: ${customerPhone}\n` +
    `📦 Items: ${itemCount}\n` +
    `💰 Verified Total: ₦${totalPrice.toLocaleString()}`;

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipient,
          type: 'image',
          image: {
            link: imageUrl,
            caption,
          },
        }),
      }
    );

    const data = await res.json();
    if (!res.ok) {
      console.error('WhatsApp Cloud API error:', JSON.stringify(data));
      return {
        sent: false,
        error: data?.error?.message || `HTTP ${res.status}`,
      };
    }

    const messageId = data?.messages?.[0]?.id;
    return { sent: true, messageId };
  } catch (err) {
    console.error('WhatsApp Cloud API request failed:', err);
    return { sent: false, error: 'Network error contacting Meta WhatsApp Cloud API' };
  }
}

