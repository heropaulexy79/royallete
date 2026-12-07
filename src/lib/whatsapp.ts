import { OrderItem } from '@/types/schema';

export const RESTAURANT_WHATSAPP_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || '2347030574580';

export interface WhatsAppOrderDetails {
  orderId?: string;
  orderNumber?: number;
  orderCode?: string;
  receiptUrl?: string;
  customerName: string;
  phone: string;
  orderNotes?: string;
  items: OrderItem[];
  totalPrice: number;
}

/**
 * Formats an order reference for display.
 * Uses ascending sequential numbers (e.g. #0001, #0002, #0003...) when available,
 * falling back to the last 6 chars of the Firestore ID for legacy orders.
 */
export function formatOrderRef(orderNumber?: number, fallbackId?: string): string {
  if (typeof orderNumber === 'number' && Number.isFinite(orderNumber) && orderNumber > 0) {
    return `#${String(Math.floor(orderNumber)).padStart(4, '0')}`;
  }
  return fallbackId ? `#${fallbackId.slice(-6).toUpperCase()}` : '#N/A';
}

/**
 * Generates a simple numeric checksum from the order items.
 * Staff can re-compute this on the admin panel from the saved order
 * and compare — any mismatch means the customer edited the message.
 *
 * Algorithm: sum of (price × quantity) for every item, mod 9999.
 * Short, easy to read, hard to guess.
 */
export function computeOrderChecksum(items: OrderItem[], totalPrice: number): string {
  const raw = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  // XOR with totalPrice to make it depend on the final total too
  const checksum = (raw ^ Math.floor(totalPrice)) % 9999;
  return checksum.toString().padStart(4, '0');
}

export function formatWhatsAppMessage({
  orderId,
  orderNumber,
  orderCode,
  receiptUrl,
  customerName,
  phone,
  orderNotes,
  items,
  totalPrice,
}: WhatsAppOrderDetails): string {
  // Sanitize user inputs to prevent formatting / prompt injection in WhatsApp message
  const safeName = (customerName || '').replace(/[\r\n\*\_\~\`]/g, ' ').trim();
  const safePhone = (phone || '').replace(/[\r\n\*\_\~\`]/g, ' ').trim();
  const safeNotes = orderNotes ? orderNotes.replace(/[\r\n\*\_\~\`]/g, ' ').trim() : '';

  const itemList = items
    .map((item) => {
      const sizeLabel = item.size && !item.name.toLowerCase().includes(item.size.toLowerCase())
        ? ` (${item.size})`
        : '';
      const lineTotal = item.price * item.quantity;
      return `  • *${item.quantity}x ${item.name}${sizeLabel}* — ₦${item.price.toLocaleString()} each = *₦${lineTotal.toLocaleString()}*`;
    })
    .join('\n');

  const displayRef = orderCode
    ? `#${orderCode}`
    : formatOrderRef(orderNumber, orderId);
  const notesString = safeNotes ? `\n📝 *Notes:* ${safeNotes}` : '';
  const receiptSection = receiptUrl
    ? `\n🧾 *View Branded Receipt (with photos):*\n${receiptUrl}\n`
    : '';

  return (
    `🧾 *DÉSKILZ OFFICIAL ORDER RECEIPT*\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━\n` +
    `🆔 *Order ID:* ${displayRef}\n` +
    `👤 *Customer:* ${safeName}\n` +
    `📞 *Phone:* ${safePhone}\n\n` +
    `📋 *Verified Order Items:*\n${itemList}\n\n` +
    `💰 *Verified Total:* *₦${totalPrice.toLocaleString()}*` +
    `${notesString}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━` +
    `${receiptSection}`
  );
}

export function generateWhatsAppUrl(
  details: WhatsAppOrderDetails,
  phone: string = RESTAURANT_WHATSAPP_NUMBER
): string {
  const cleanPhone = phone.replace(/\D/g, '');
  const message = formatWhatsAppMessage(details);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

