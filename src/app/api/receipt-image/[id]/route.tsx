import React from 'react';
import { NextRequest, NextResponse } from 'next/server';
import { ImageResponse } from 'next/og';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { fetchServerOrderById } from '@/lib/serverOrder';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cachedLogoDataUrl: string | null = null;

function getLogoDataUrl(): string | null {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const logoPath = path.join(process.cwd(), 'public', 'image', 'deskilz-logo.png');
    const buf = fs.readFileSync(logoPath);
    cachedLogoDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

/**
 * Converts any product image (WebP/JPEG/PNG data URL or remote https URL)
 * into a compact 96x96 PNG data URL so Satori / ImageResponse renders it reliably.
 */
async function normalizeImageToPngDataUrl(src?: string): Promise<string | null> {
  if (!src) return null;
  try {
    let inputBuffer: Buffer | null = null;
    if (src.startsWith('data:image/')) {
      const commaIdx = src.indexOf(',');
      if (commaIdx === -1) return null;
      inputBuffer = Buffer.from(src.slice(commaIdx + 1), 'base64');
    } else if (src.startsWith('http://') || src.startsWith('https://')) {
      const res = await fetch(src, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      inputBuffer = Buffer.from(await res.arrayBuffer());
    }
    if (!inputBuffer || inputBuffer.length === 0) return null;

    const pngBuf = await sharp(inputBuffer)
      .resize(96, 96, { fit: 'cover' })
      .png({ quality: 85 })
      .toBuffer();

    return `data:image/png;base64,${pngBuf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const order = await fetchServerOrderById(id);

  if (!order) {
    return NextResponse.json({ error: 'Receipt not found' }, { status: 404 });
  }

  const logoSrc = getLogoDataUrl();
  const items = order.items || [];
  const normalizedImages = await Promise.all(
    items.map((item) => normalizeImageToPngDataUrl(item.image_url))
  );

  const orderCode =
    order.order_code ||
    (order.order_number
      ? `DSK-${String(order.order_number).padStart(4, '0')}`
      : `DSK-${id.slice(-6).toUpperCase()}`);

  const formattedDate = order.created_at_iso
    ? new Date(order.created_at_iso).toLocaleString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : new Date().toLocaleString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

  const totalQty = items.reduce((s, i) => s + (i.quantity || 1), 0);
  const width = 820;
  const rowHeight = 96;
  const height = Math.max(540, 390 + items.length * rowHeight);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#faf6f0',
          padding: '20px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: '#ffffff',
            borderRadius: '24px',
            border: '2px solid #ede5da',
            overflow: 'hidden',
            flex: 1,
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: '#191514',
              padding: '24px 30px',
              borderBottom: '6px solid #e11d2a',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              {logoSrc && (
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '32px',
                    backgroundColor: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    padding: '4px',
                  }}
                >
                  <img
                    src={logoSrc}
                    width={56}
                    height={56}
                    style={{ objectFit: 'contain' }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ color: '#ffffff', fontSize: '26px', fontWeight: 900 }}>
                  DÉSKILZ RESTAURANT
                </span>
                <span style={{ color: '#fbbf24', fontSize: '13px', fontWeight: 700, letterSpacing: '1px' }}>
                  OFFICIAL SERVER-VERIFIED RECEIPT
                </span>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                backgroundColor: 'rgba(225,29,42,0.2)',
                border: '2px solid #e11d2a',
                borderRadius: '14px',
                padding: '10px 18px',
                color: '#fbbf24',
                fontSize: '20px',
                fontWeight: 900,
              }}
            >
              #{orderCode}
            </div>
          </div>

          {/* Customer Metadata */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              backgroundColor: '#faf6f0',
              padding: '16px 30px',
              borderBottom: '1px solid #ede5da',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '11px', color: '#78716c', fontWeight: 700 }}>CUSTOMER</span>
              <span style={{ fontSize: '17px', color: '#191514', fontWeight: 800 }}>
                {order.customer_name}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '11px', color: '#78716c', fontWeight: 700 }}>PHONE</span>
              <span style={{ fontSize: '17px', color: '#191514', fontWeight: 800 }}>
                {order.phone}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <span style={{ fontSize: '11px', color: '#78716c', fontWeight: 700 }}>DATE &amp; TIME</span>
              <span style={{ fontSize: '15px', color: '#191514', fontWeight: 700 }}>
                {formattedDate}
              </span>
            </div>
          </div>

          {/* Items List */}
          <div style={{ display: 'flex', flexDirection: 'column', padding: '18px 30px', flex: 1 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '12px',
                fontWeight: 800,
                color: '#78716c',
                paddingBottom: '10px',
                borderBottom: '1px solid #ede5da',
              }}
            >
              <span>ORDERED ITEMS ({totalQty})</span>
              <span>SUBTOTAL</span>
            </div>

            {items.map((item, idx) => {
              const imgSrc = normalizedImages[idx];
              return (
                <div
                  key={`${item.food_item_id}-${idx}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 0',
                    borderBottom: idx < items.length - 1 ? '1px solid #f3ede4' : 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1 }}>
                    <div
                      style={{
                        width: '68px',
                        height: '68px',
                        borderRadius: '14px',
                        backgroundColor: '#f5efe6',
                        border: '1px solid #ede5da',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}
                    >
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          width={68}
                          height={68}
                          style={{ objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontSize: '24px', fontWeight: 900, color: '#e11d2a' }}>
                          {(item.name || 'D').charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span style={{ fontSize: '18px', fontWeight: 800, color: '#191514' }}>
                        {item.name}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        {item.size && (
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              backgroundColor: '#fef3c7',
                              color: '#92400e',
                              padding: '2px 8px',
                              borderRadius: '6px',
                            }}
                          >
                            {item.size}
                          </span>
                        )}
                        <span style={{ fontSize: '14px', fontWeight: 700, color: '#57534e' }}>
                          Qty: {item.quantity} × ₦{item.price.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span style={{ fontSize: '19px', fontWeight: 900, color: '#191514' }}>
                    ₦{(item.price * item.quantity).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Total Banner */}
          <div style={{ display: 'flex', flexDirection: 'column', padding: '0 30px 22px 30px', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#191514',
                borderRadius: '18px',
                padding: '18px 24px',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#fbbf24' }}>
                  SERVER-VERIFIED TOTAL AMOUNT
                </span>
                <span style={{ fontSize: '13px', color: '#a8a29e' }}>
                  Inside Mobil Filling Station, Odo-Eran, Obantoko
                </span>
              </div>
              <span style={{ fontSize: '30px', fontWeight: 900, color: '#ffffff' }}>
                ₦{order.total_price.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width,
      height,
      headers: {
        'Cache-Control': 'public, max-age=300',
      },
    }
  );
}

