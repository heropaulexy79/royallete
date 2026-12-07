import { OrderItem } from '@/types/schema';

export interface BrandedReceiptData {
  orderCode: string;
  customerName: string;
  phone: string;
  items: OrderItem[];
  totalPrice: number;
  createdAt?: string;
  receiptUrl?: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 3 && ctx.measureText(clipped + '...').width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return clipped + '...';
}

/**
 * Generates a crisp, high-resolution branded Déskilz order receipt PNG
 * containing actual product images, names, sizes, quantities, unit prices, and total.
 */
export async function generateReceiptPngBlob(data: BrandedReceiptData): Promise<Blob | null> {
  if (typeof window === 'undefined') return null;

  const width = 900;
  const padding = 44;
  const headerHeight = 200;
  const metaHeight = 128;
  const rowHeight = 112;
  const footerHeight = 205;
  const itemsBlockHeight = Math.max(1, data.items.length) * rowHeight + 48;
  const height = headerHeight + metaHeight + itemsBlockHeight + footerHeight + 60;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Load logo + all item images in parallel
  const [logoImg, ...itemImages] = await Promise.all([
    loadImage('/image/deskilz-logo.png'),
    ...data.items.map((item) => loadImage(item.image_url || '')),
  ]);

  // Background
  ctx.fillStyle = '#faf6f0';
  ctx.fillRect(0, 0, width, height);

  // Outer receipt card
  drawRoundedRect(ctx, 20, 20, width - 40, height - 40, 32);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#ede5da';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header Banner (Espresso Dark)
  ctx.save();
  drawRoundedRect(ctx, 20, 20, width - 40, headerHeight, 32);
  ctx.clip();
  ctx.fillStyle = '#191514';
  ctx.fillRect(20, 20, width - 40, headerHeight);
  // Subtle red accent bar at bottom of header
  ctx.fillStyle = '#e11d2a';
  ctx.fillRect(20, 20 + headerHeight - 8, width - 40, 8);
  ctx.restore();

  // Logo circle
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(padding + 52, 20 + headerHeight / 2 - 4, 44, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, padding + 10, 20 + headerHeight / 2 - 46, 84, 84);
    ctx.restore();
  }

  // Brand Title
  const titleX = logoImg ? padding + 114 : padding + 16;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 36px system-ui, -apple-system, sans-serif';
  ctx.fillText('DÉSKILZ RESTAURANT', titleX, 94);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('OFFICIAL VERIFIED ORDER RECEIPT', titleX, 126);

  ctx.fillStyle = '#a8a29e';
  ctx.font = '500 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Inside Mobil Filling Station, Odo-Eran, Obantoko, Abeokuta', titleX, 156);

  // Order ID Pill (top right)
  const badgeW = 210;
  const badgeH = 54;
  const badgeX = width - padding - badgeW;
  const badgeY = 58;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fillStyle = 'rgba(225, 29, 42, 0.2)';
  ctx.fill();
  ctx.strokeStyle = '#e11d2a';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 22px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`#${data.orderCode}`, badgeX + badgeW / 2, badgeY + 35);
  ctx.textAlign = 'left';

  // Customer & Date Meta Box
  let y = 20 + headerHeight + 24;
  drawRoundedRect(ctx, padding, y, width - padding * 2, 102, 20);
  ctx.fillStyle = '#faf6f0';
  ctx.fill();
  ctx.strokeStyle = '#ede5da';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const dateText = data.createdAt
    ? new Date(data.createdAt).toLocaleString('en-NG', {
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

  ctx.fillStyle = '#78716c';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('CUSTOMER', padding + 22, y + 32);
  ctx.fillText('PHONE', padding + 310, y + 32);
  ctx.fillText('DATE & TIME', padding + 540, y + 32);

  ctx.fillStyle = '#191514';
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, data.customerName || 'Customer', 265), padding + 22, y + 66);
  ctx.fillText(truncateText(ctx, data.phone || '—', 210), padding + 310, y + 66);
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(dateText, padding + 540, y + 66);

  // Section Heading
  y += 126;
  ctx.fillStyle = '#78716c';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(`ORDERED ITEMS (${data.items.reduce((s, i) => s + i.quantity, 0)})`, padding + 4, y);
  ctx.textAlign = 'right';
  ctx.fillText('SUBTOTAL', width - padding - 4, y);
  ctx.textAlign = 'left';

  y += 18;
  ctx.strokeStyle = '#ede5da';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padding, y);
  ctx.lineTo(width - padding, y);
  ctx.stroke();
  y += 14;

  // Item Rows with ACTUAL Product Images
  data.items.forEach((item, idx) => {
    const thumbSize = 84;
    const thumbX = padding + 4;
    const thumbY = y + 8;

    // Product image thumbnail
    ctx.save();
    drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 16);
    ctx.fillStyle = '#f5efe6';
    ctx.fill();
    ctx.clip();
    const img = itemImages[idx];
    if (img) {
      // Object-fit: cover
      const scale = Math.max(thumbSize / img.width, thumbSize / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, thumbX + (thumbSize - dw) / 2, thumbY + (thumbSize - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#e11d2a';
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((item.name || 'D').charAt(0).toUpperCase(), thumbX + thumbSize / 2, thumbY + 52);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // Product Name
    const infoX = thumbX + thumbSize + 20;
    ctx.fillStyle = '#191514';
    ctx.font = '800 21px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, item.name, 490), infoX, y + 36);

    // Selected Size badge + Qty × Unit Price
    let metaY = y + 66;
    if (item.size) {
      ctx.font = '700 14px system-ui, sans-serif';
      const sizeW = ctx.measureText(item.size).width + 20;
      drawRoundedRect(ctx, infoX, y + 48, sizeW, 24, 8);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.fillStyle = '#92400e';
      ctx.fillText(item.size, infoX + 10, y + 65);

      ctx.fillStyle = '#57534e';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(
        `Qty: ${item.quantity}  ×  ₦${item.price.toLocaleString()}`,
        infoX + sizeW + 14,
        y + 66
      );
    } else {
      ctx.fillStyle = '#57534e';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(
        `Qty: ${item.quantity}  ×  ₦${item.price.toLocaleString()} each`,
        infoX,
        metaY
      );
    }

    // Line Total (Right Aligned)
    ctx.fillStyle = '#191514';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`₦${(item.price * item.quantity).toLocaleString()}`, width - padding - 4, y + 54);
    ctx.textAlign = 'left';

    y += rowHeight;
    if (idx < data.items.length - 1) {
      ctx.strokeStyle = '#f1ebe2';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padding, y - 4);
      ctx.lineTo(width - padding, y - 4);
      ctx.stroke();
    }
  });

  // Grand Total Box
  y += 14;
  drawRoundedRect(ctx, padding, y, width - padding * 2, 92, 22);
  ctx.fillStyle = '#191514';
  ctx.fill();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText('SERVER-VERIFIED TOTAL AMOUNT', padding + 26, y + 36);

  ctx.fillStyle = '#a8a29e';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('Prices & quantities verified directly by Déskilz', padding + 26, y + 66);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 36px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`₦${data.totalPrice.toLocaleString()}`, width - padding - 26, y + 58);
  ctx.textAlign = 'left';

  // Footer
  y += 122;
  ctx.fillStyle = '#78716c';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Thank you for ordering from Déskilz Restaurant!', width / 2, y);
  ctx.fillStyle = '#a8a29e';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('deskilz.vercel.app  •  Freshly Cooked to Order', width / 2, y + 24);
  ctx.textAlign = 'left';

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 0.95);
  });
}

export async function downloadReceiptPng(data: BrandedReceiptData): Promise<boolean> {
  const blob = await generateReceiptPngBlob(data);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `deskilz-receipt-${data.orderCode}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

/**
 * Attempts to share the actual generated PNG receipt image directly via the mobile native share sheet
 * (so the customer can pick WhatsApp and send the receipt image file directly).
 * Returns true if native file sharing succeeded, false if unsupported/cancelled.
 */
export async function shareReceiptImageNative(data: BrandedReceiptData): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  const blob = await generateReceiptPngBlob(data);
  if (!blob) return false;

  const file = new File([blob], `deskilz-receipt-${data.orderCode}.png`, {
    type: 'image/png',
  });

  if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
    return false;
  }

  try {
    await navigator.share({
      title: `Déskilz Order Receipt #${data.orderCode}`,
      text: `Déskilz Order Receipt #${data.orderCode} — Total: ₦${data.totalPrice.toLocaleString()}`,
      files: [file],
    });
    return true;
  } catch {
    return false;
  }
}

