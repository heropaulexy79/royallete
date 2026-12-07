'use client';

import React, { useState } from 'react';
import { Order } from '@/types/schema';
import {
  downloadReceiptPng,
  shareReceiptImageNative,
  BrandedReceiptData,
} from '@/lib/receiptCanvas';
import {
  Download,
  Share2,
  Printer,
  ShieldCheck,
  MapPin,
  Loader2,
  MessageSquare,
} from 'lucide-react';

interface ReceiptViewProps {
  order: Order & { created_at_iso?: string };
  whatsappUrl?: string;
  compact?: boolean;
}

export default function ReceiptView({ order, whatsappUrl, compact = false }: ReceiptViewProps) {
  const [generatingImg, setGeneratingImg] = useState(false);
  const [sharingImg, setSharingImg] = useState(false);

  const orderCode =
    order.order_code ||
    (order.order_number
      ? `DSK-${String(order.order_number).padStart(4, '0')}`
      : order.id
      ? `DSK-${order.id.slice(-6).toUpperCase()}`
      : 'DSK-ORDER');

  const receiptData: BrandedReceiptData = {
    orderCode,
    customerName: order.customer_name,
    phone: order.phone,
    items: order.items || [],
    totalPrice: order.total_price,
    createdAt: order.created_at_iso,
  };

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

  const handleDownload = async () => {
    setGeneratingImg(true);
    try {
      await downloadReceiptPng(receiptData);
    } finally {
      setGeneratingImg(false);
    }
  };

  const handleShareImage = async () => {
    setSharingImg(true);
    try {
      const shared = await shareReceiptImageNative(receiptData);
      if (!shared) {
        // Desktop / unsupported browser fallback: download PNG so they can drop it in WhatsApp
        await downloadReceiptPng(receiptData);
        if (whatsappUrl) {
          window.open(whatsappUrl, '_blank');
        }
      }
    } finally {
      setSharingImg(false);
    }
  };

  const totalQty = (order.items || []).reduce((sum, i) => sum + (i.quantity || 1), 0);

  return (
    <div className="w-full space-y-4">
      {/* Branded Visual Receipt Card */}
      <div className="bg-white rounded-3xl border border-[#ede5da] shadow-md overflow-hidden text-left print:shadow-none print:border-stone-300">
        {/* Espresso Dark Header */}
        <div className="bg-[#191514] text-white p-5 sm:p-6 border-b-4 border-brand-primary">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white p-0.5 flex-shrink-0 overflow-hidden shadow-md">
                <img
                  src="/image/deskilz-logo.png"
                  alt="Déskilz Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <h3 className="font-black text-base sm:text-lg tracking-tight leading-tight text-white">
                  DÉSKILZ RESTAURANT
                </h3>
                <p className="text-[10px] sm:text-[11px] font-bold text-[#fbbf24] uppercase tracking-wider">
                  Official Order Receipt
                </p>
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <span className="inline-block bg-brand-primary/20 border border-brand-primary text-[#fbbf24] font-mono font-black text-xs sm:text-sm px-2.5 py-1 rounded-xl">
                #{orderCode}
              </span>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-300">
            <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
              <ShieldCheck size={13} /> Server-Verified Prices &amp; Total
            </span>
            <span>{formattedDate}</span>
          </div>
        </div>

        {/* Customer Info */}
        <div className="px-5 sm:px-6 py-3.5 bg-[#faf6f0] border-b border-[#ede5da] grid grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
              Customer
            </span>
            <span className="font-extrabold text-brand-dark">{order.customer_name}</span>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
              Phone
            </span>
            <span className="font-bold text-stone-700">{order.phone}</span>
          </div>
        </div>

        {/* Ordered Items with Actual Website Product Images */}
        <div className="p-5 sm:p-6">
          <div className="flex justify-between items-center text-[10px] font-black text-stone-400 uppercase tracking-wider mb-3 pb-2 border-b border-[#ede5da]">
            <span>Ordered Items ({totalQty})</span>
            <span>Subtotal</span>
          </div>

          <div className="divide-y divide-[#f3ede4]">
            {(order.items || []).map((item, idx) => (
              <div key={`${item.food_item_id}-${idx}`} className="py-3 flex items-center gap-3">
                <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-[#f5efe6] border border-[#ede5da] flex-shrink-0 flex items-center justify-center">
                  {item.image_url ? (
                    <img
                      src={item.image_url}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-black text-brand-primary text-base">
                      {(item.name || 'D').charAt(0)}
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="font-extrabold text-brand-dark text-xs sm:text-sm leading-snug">
                    {item.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {item.size && (
                      <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md">
                        {item.size}
                      </span>
                    )}
                    <span className="text-[11px] font-semibold text-stone-500">
                      Qty: <strong className="text-brand-dark">{item.quantity}</strong> × ₦
                      {item.price.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <p className="font-black text-brand-dark text-xs sm:text-sm">
                    ₦{(item.price * item.quantity).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Grand Total */}
          <div className="mt-4 bg-[#191514] text-white rounded-2xl p-4 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold text-[#fbbf24] uppercase tracking-wider block">
                Verified Total Amount
              </span>
              <span className="text-[11px] text-stone-400">
                {totalQty} {totalQty === 1 ? 'item' : 'items'}
              </span>
            </div>
            <span className="text-xl sm:text-2xl font-black text-white">
              ₦{order.total_price.toLocaleString()}
            </span>
          </div>

          {/* Address Footer */}
          <div className="mt-4 pt-3 border-t border-[#ede5da] flex items-center justify-center gap-1.5 text-[11px] text-stone-500 text-center">
            <MapPin size={12} className="text-brand-primary flex-shrink-0" />
            <span>Inside Mobil Filling Station, Odo-Eran, Obantoko, Abeokuta</span>
          </div>
        </div>
      </div>

      {/* Receipt Action Buttons */}
      <div className={`grid ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'} gap-2.5 print:hidden`}>
        <button
          type="button"
          onClick={handleShareImage}
          disabled={sharingImg}
          className="h-11 px-4 bg-[#25D366] hover:bg-[#20bd5a] text-white font-black rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm shadow-md shadow-emerald-600/20 transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
        >
          {sharingImg ? (
            <>
              <Loader2 size={15} className="animate-spin" /> Preparing Image...
            </>
          ) : (
            <>
              <Share2 size={15} /> Send Receipt Image
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleDownload}
          disabled={generatingImg}
          className="h-11 px-4 bg-white hover:bg-[#faf6f0] text-brand-dark border border-[#ede5da] font-bold rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm shadow-xs transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
        >
          {generatingImg ? (
            <>
              <Loader2 size={15} className="animate-spin" /> Saving PNG...
            </>
          ) : (
            <>
              <Download size={15} /> Download PNG
            </>
          )}
        </button>

        {!compact && (
          <button
            type="button"
            onClick={() => window.print()}
            className="h-11 px-4 bg-white hover:bg-[#faf6f0] text-stone-700 border border-[#ede5da] font-bold rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm shadow-xs transition-all active:scale-95 cursor-pointer"
          >
            <Printer size={15} /> Print / PDF
          </button>
        )}
      </div>

      {whatsappUrl && !compact && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-12 bg-[#25D366] hover:bg-[#20bd5a] text-white font-black rounded-xl flex items-center justify-center gap-2 text-sm shadow-lg print:hidden"
        >
          <MessageSquare size={17} /> Send Receipt on WhatsApp
        </a>
      )}
    </div>
  );
}

