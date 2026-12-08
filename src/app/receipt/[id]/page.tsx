import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import ReceiptView from '@/components/ReceiptView';
import { fetchServerOrderById } from '@/lib/serverOrder';
import { ArrowLeft, UtensilsCrossed } from 'lucide-react';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const order = await fetchServerOrderById(id);

  if (!order) {
    return {
      title: 'Order Receipt | Déskilz Restaurant',
    };
  }

  const orderCode = order.order_code || `DSK-${id.slice(-6).toUpperCase()}`;
  const itemsSummary = (order.items || [])
    .slice(0, 3)
    .map((i) => `${i.quantity}x ${i.name}`)
    .join(', ');
  const moreCount = Math.max(0, (order.items || []).length - 3);
  const desc = `${itemsSummary}${moreCount > 0 ? ` +${moreCount} more` : ''} • Verified Total: ₦${order.total_price.toLocaleString()} • Customer: ${order.customer_name}`;

  return {
    title: `Déskilz Order Receipt #${orderCode} — ₦${order.total_price.toLocaleString()}`,
    description: desc,
    openGraph: {
      title: `🧾 Déskilz Receipt #${orderCode} — ₦${order.total_price.toLocaleString()}`,
      description: desc,
      images: [`/api/receipt-image/${id}`],
      type: 'website',
    },
  };
}

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const order = await fetchServerOrderById(id);

  return (
    <main className="min-h-screen bg-[#faf6f0] pb-28 sm:pb-16 flex flex-col">
      <div className="print:hidden">
        <Navbar />
      </div>

      <div className="max-w-xl mx-auto px-4 py-6 sm:py-10 w-full flex-1">
        <div className="mb-4 print:hidden">
          <Link
            href="/menu"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-stone-500 hover:text-brand-primary transition-colors"
          >
            <ArrowLeft size={16} /> Back to Menu
          </Link>
        </div>

        {order ? (
          <ReceiptView order={order} />
        ) : (
          <div className="bg-white rounded-3xl border border-[#ede5da] p-10 text-center shadow-sm">
            <div className="w-16 h-16 rounded-full bg-red-50 text-brand-primary flex items-center justify-center mx-auto mb-4">
              <UtensilsCrossed size={28} />
            </div>
            <h1 className="text-xl font-black text-brand-dark mb-2">Receipt Not Found</h1>
            <p className="text-sm text-stone-500 mb-6">
              We couldn&apos;t locate this order receipt. Please check your order link or contact Déskilz Restaurant.
            </p>
            <Link href="/menu" className="btn-primary inline-flex px-6 py-2.5 text-sm font-bold">
              Browse Full Menu
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}

