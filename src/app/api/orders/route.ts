import { NextRequest, NextResponse } from 'next/server';
import { APPROVED_CATALOGUE } from '@/data/approvedCatalogue';
import { extractItemSize, formatOrderCode } from '@/lib/serverOrder';
import { sendReceiptImageViaWhatsAppCloud } from '@/lib/whatsappCloud';
import { OrderItem } from '@/types/schema';

interface IncomingItem {
  food_item_id?: string;
  name?: string;
  quantity?: number;
}

interface IncomingOrderPayload {
  customerName?: string;
  phone?: string;
  orderNotes?: string;
  items?: IncomingItem[];
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
}

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

function getNum(v?: FirestoreValue): number | undefined {
  if (!v) return undefined;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  return undefined;
}

async function fetchFoodItemById(projectId: string, id: string): Promise<FirestoreDoc | null> {
  if (!id || id.startsWith('seed-') || id.startsWith('cat-')) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/foodItems/${encodeURIComponent(id)}`;
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    return (await res.json()) as FirestoreDoc;
  } catch {
    return null;
  }
}

async function fetchFoodItemByName(projectId: string, name: string): Promise<FirestoreDoc | null> {
  if (!name) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'foodItems' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'name' },
              op: 'EQUAL',
              value: { stringValue: name },
            },
          },
          limit: 1,
        },
      }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { document?: FirestoreDoc }[];
    return rows[0]?.document || null;
  } catch {
    return null;
  }
}

/**
 * Atomically increments `counters/orders` via Firestore REST commit transform
 * so every order receives a strictly ascending, unique numeric ID (#0001, #0002...).
 */
async function incrementOrderCounter(projectId: string): Promise<number | undefined> {
  const docPath = `projects/${projectId}/databases/(default)/documents/counters/orders`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;

  try {
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: docPath,
              fieldTransforms: [
                {
                  fieldPath: 'current',
                  increment: { integerValue: '1' },
                },
                {
                  fieldPath: 'updated_at',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          },
        ],
      }),
    });

    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      writeResults?: { transformResults?: FirestoreValue[] }[];
    };
    const nextVal = getNum(data.writeResults?.[0]?.transformResults?.[0]);
    return nextVal && nextVal > 0 ? nextVal : undefined;
  } catch (err) {
    console.warn('Server order counter increment fallback:', err);
    return undefined;
  }
}

/**
 * POST /api/orders
 * 1. Validates customer info, quantities (1-99), and live product prices against Firestore.
 * 2. Generates a unique ascending Order ID (e.g. DSK-0001).
 * 3. Saves the server-verified order with actual product images & sizes for the branded receipt.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as IncomingOrderPayload;
    const customerName = (body.customerName || '').trim().slice(0, 80);
    const phone = (body.phone || '').trim().slice(0, 25);
    const orderNotes = (body.orderNotes || '').trim().slice(0, 300);
    const incomingItems = Array.isArray(body.items) ? body.items : [];

    if (!customerName || customerName.length < 1) {
      return NextResponse.json({ error: 'Customer name is required.' }, { status: 400 });
    }
    if (!phone || phone.length < 6) {
      return NextResponse.json({ error: 'Valid phone number is required.' }, { status: 400 });
    }
    if (incomingItems.length === 0) {
      return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 });
    }

    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    if (!projectId || projectId === 'placeholder') {
      return NextResponse.json({ error: 'Firebase project is not configured.' }, { status: 500 });
    }

    // 1. Validate every item against live Firestore documents in parallel
    const resolvedItems = await Promise.all(
      incomingItems.map(async (reqItem) => {
        const rawQty = Number(reqItem.quantity);
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          return { error: `Invalid quantity for "${reqItem.name || 'item'}".` };
        }
        const quantity = Math.max(1, Math.min(99, Math.floor(rawQty)));

        let doc = await fetchFoodItemById(projectId, reqItem.food_item_id || '');
        if (!doc && reqItem.name) {
          doc = await fetchFoodItemByName(projectId, reqItem.name);
        }

        if (doc && doc.fields) {
          const f = doc.fields;
          if (f.is_available?.booleanValue === false) {
            return { error: `"${f.name?.stringValue || reqItem.name}" is currently sold out.` };
          }
          const verifiedName = (f.name?.stringValue || reqItem.name || 'Item').slice(0, 100);
          const verifiedPrice = getNum(f.price);
          if (verifiedPrice === undefined || verifiedPrice < 0) {
            return { error: `Could not verify price for "${verifiedName}".` };
          }
          const size = extractItemSize(verifiedName, {
            pizza_size: f.pizza_size?.stringValue,
            shawarma_type: f.shawarma_type?.stringValue,
          });
          const item: OrderItem = {
            food_item_id: doc.name.split('/').pop() || reqItem.food_item_id || '',
            name: verifiedName,
            ...(size ? { size } : {}),
            quantity,
            price: verifiedPrice,
            image_url: f.image_url?.stringValue || '',
            category: f.category?.stringValue || '',
          };
          return { item };
        }

        // Fallback to approved static catalogue if document was not yet migrated
        const catMatch = APPROVED_CATALOGUE.find(
          (c) => c.name.toLowerCase() === (reqItem.name || '').toLowerCase()
        );
        if (catMatch) {
          const size = extractItemSize(catMatch.name);
          const item: OrderItem = {
            food_item_id: reqItem.food_item_id || catMatch.name,
            name: catMatch.name,
            ...(size ? { size } : {}),
            quantity,
            price: catMatch.price,
            image_url: catMatch.image_url || '',
            category: catMatch.category,
          };
          return { item };
        }

        return { error: `Product "${reqItem.name || reqItem.food_item_id}" was not found in our menu.` };
      })
    );

    const firstError = resolvedItems.find((r) => 'error' in r && r.error);
    if (firstError && 'error' in firstError) {
      return NextResponse.json({ error: firstError.error }, { status: 400 });
    }

    const verifiedItems: OrderItem[] = resolvedItems
      .map((r) => ('item' in r ? r.item : null))
      .filter((i): i is OrderItem => i !== null);

    // 2. Compute server-verified total
    const verifiedTotalPrice = verifiedItems.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );

    // 3. Atomically generate unique ascending Order Number & Code
    const orderNumber = await incrementOrderCounter(projectId);
    const nowIso = new Date().toISOString();

    // Build Firestore REST document payload
    const itemArrayValues = verifiedItems.map((item) => ({
      mapValue: {
        fields: {
          food_item_id: { stringValue: item.food_item_id },
          name: { stringValue: item.name },
          ...(item.size ? { size: { stringValue: item.size } } : {}),
          quantity: { integerValue: String(item.quantity) },
          price: { integerValue: String(item.price) },
          image_url: { stringValue: item.image_url || '' },
          category: { stringValue: item.category || '' },
        },
      },
    }));

    const orderCodePreview = orderNumber ? formatOrderCode(orderNumber) : undefined;

    const firestoreFields: Record<string, unknown> = {
      ...(orderNumber !== undefined ? { order_number: { integerValue: String(orderNumber) } } : {}),
      ...(orderCodePreview ? { order_code: { stringValue: orderCodePreview } } : {}),
      verified: { booleanValue: true },
      customer_name: { stringValue: customerName },
      phone: { stringValue: phone },
      ...(orderNotes ? { order_notes: { stringValue: orderNotes } } : {}),
      items: { arrayValue: { values: itemArrayValues } },
      total_price: { integerValue: String(verifiedTotalPrice) },
      status: { stringValue: 'pending' },
      payment_method: { stringValue: 'whatsapp' },
      created_at: { timestampValue: nowIso },
    };

    const createUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/orders`;
    const createRes = await fetch(createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ fields: firestoreFields }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      console.error('Firestore order creation failed:', errText);
      return NextResponse.json({ error: 'Could not save verified order. Please try again.' }, { status: 502 });
    }

    const createdDoc = (await createRes.json()) as FirestoreDoc;
    const orderId = createdDoc.name.split('/').pop() || '';
    const orderCode = orderCodePreview || formatOrderCode(orderNumber, orderId);

    const origin =
      process.env.NEXT_PUBLIC_SITE_URL ||
      req.nextUrl.origin ||
      'https://deskilz.vercel.app';
    const baseOrigin = origin.replace(/\/$/, '');
    const receiptUrl = `${baseOrigin}/receipt/${orderId}`;
    const receiptImageUrl = `${baseOrigin}/api/receipt-image/${orderId}`;

    // 4. Automatically push the branded PNG receipt image directly to Déskilz WhatsApp via Meta Cloud API (when configured)
    const totalItemCount = verifiedItems.reduce((sum, i) => sum + i.quantity, 0);
    const cloudResult = await sendReceiptImageViaWhatsAppCloud({
      imageUrl: receiptImageUrl,
      orderCode,
      customerName,
      customerPhone: phone,
      totalPrice: verifiedTotalPrice,
      itemCount: totalItemCount,
    });

    return NextResponse.json({
      orderId,
      orderNumber,
      orderCode,
      receiptUrl,
      receiptImageUrl,
      whatsappCloudSent: cloudResult.sent,
      verifiedTotalPrice,
      items: verifiedItems,
      createdAt: nowIso,
    });
  } catch (err) {
    console.error('POST /api/orders error:', err);
    return NextResponse.json({ error: 'Unexpected error creating order.' }, { status: 500 });
  }
}
