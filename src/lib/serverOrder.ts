import { Order, OrderItem, OrderStatus } from '@/types/schema';

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
}

function getNum(v?: FirestoreValue): number | undefined {
  if (!v) return undefined;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  return undefined;
}

/**
 * Extracts a clean size/variant label from a product name or metadata fields
 * (e.g. "Medium Size", "Small Size", "Mini", "1000ml", "Double Chicken Special").
 */
export function extractItemSize(
  name: string,
  extra?: { pizza_size?: string; shawarma_type?: string }
): string | undefined {
  if (extra?.pizza_size) {
    const map: Record<string, string> = {
      mini: 'Mini Size',
      small: 'Small Size',
      medium: 'Medium Size',
    };
    if (map[extra.pizza_size]) return map[extra.pizza_size];
  }

  const dashMatch = name.match(/[—\-]\s*([^()]+)$/);
  if (dashMatch && dashMatch[1]) {
    return dashMatch[1].trim();
  }

  const sizeRegex = /\b(Mini|Small|Medium|Large|Regular|Special|1000ml|500ml|318ml|315ml|1 piece|2 Chicken|1 Chicken)\b/i;
  const match = name.match(sizeRegex);
  if (match) return match[0];

  return undefined;
}

export function formatOrderCode(orderNumber?: number, fallbackId?: string): string {
  if (typeof orderNumber === 'number' && Number.isFinite(orderNumber) && orderNumber > 0) {
    return `DSK-${String(Math.floor(orderNumber)).padStart(4, '0')}`;
  }
  return fallbackId ? `DSK-${fallbackId.slice(-6).toUpperCase()}` : 'DSK-ORDER';
}

/**
 * Fetches a single order by Firestore document ID on the server (used by /receipt/[id]).
 */
export async function fetchServerOrderById(orderId: string): Promise<(Order & { created_at_iso?: string }) | null> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId || projectId === 'placeholder' || !orderId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/orders/${encodeURIComponent(orderId)}`;

  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as FirestoreDoc;
    if (!doc || !doc.fields) return null;
    const f = doc.fields;

    const rawItems = f.items?.arrayValue?.values || [];
    const items: OrderItem[] = rawItems.map((val) => {
      const m = val.mapValue?.fields || {};
      const name = m.name?.stringValue || '';
      return {
        food_item_id: m.food_item_id?.stringValue || '',
        name,
        size: m.size?.stringValue || extractItemSize(name),
        quantity: getNum(m.quantity) ?? 1,
        price: getNum(m.price) ?? 0,
        image_url: m.image_url?.stringValue || '',
        category: m.category?.stringValue || '',
      };
    });

    const orderNumber = getNum(f.order_number);
    const id = doc.name.split('/').pop() || orderId;

    return {
      id,
      order_number: orderNumber,
      order_code: f.order_code?.stringValue || formatOrderCode(orderNumber, id),
      verified: f.verified?.booleanValue === true,
      customer_name: f.customer_name?.stringValue || 'Customer',
      phone: f.phone?.stringValue || '',
      order_notes: f.order_notes?.stringValue || undefined,
      items,
      status: (f.status?.stringValue || 'pending') as OrderStatus,
      total_price: getNum(f.total_price) ?? items.reduce((s, i) => s + i.price * i.quantity, 0),
      payment_method: 'whatsapp',
      created_at_iso: f.created_at?.timestampValue || f.created_at?.stringValue || doc.createTime,
    };
  } catch (err) {
    console.warn('Server order fetch error:', err);
    return null;
  }
}

