'use client';

// 견적서 만들기: 고객 대화 붙여넣기 → AI가 품목 추출 → 확인·수정 → 견적서 미리보기/다운로드
// 주문으로 저장하지 않는다 (DB 쓰기 없음).

import React, { useState } from 'react';
import OrderForm from '../components/order/OrderForm';
import OrderDetailView from '../components/order/OrderDetailView';
import { extractFromConversation, saveQuoteFinal, ConversationExtraction } from '../lib/quoteExtract';
import { Order } from '../models/orderTypes';

const kstToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });

export default function QuotePage() {
    const [conversation, setConversation] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [extraction, setExtraction] = useState<ConversationExtraction | null>(null);
    const [formKey, setFormKey] = useState(0);
    const [showForm, setShowForm] = useState(false);
    const [previewOrder, setPreviewOrder] = useState<Order | null>(null);

    const handleAnalyze = async () => {
        setError(null);
        setLoading(true);
        const result = await extractFromConversation(conversation);
        setLoading(false);
        if (result.error || !result.data) { setError(result.error ?? '분석에 실패했습니다.'); return; }
        setExtraction(result.data);
        setFormKey(k => k + 1); // 새 분석마다 폼을 새로 그림
        setShowForm(true);
    };

    const handleManual = () => {
        setExtraction(null);
        setFormKey(k => k + 1);
        setShowForm(true);
    };

    const handleReset = () => {
        setShowForm(false);
        setExtraction(null);
        setConversation('');
        setError(null);
    };

    const handleShowQuote = (data: Partial<Order>) => {
        if (extraction?.logId) {
            void saveQuoteFinal(extraction.logId, {
                customer: { name: data.customerName ?? '', phone: data.phone ?? '', address: data.address ?? '' },
                items: (data.items ?? []).map(i => ({
                    productId: i.productId ?? null, product: i.product, color: i.color, size: i.size,
                    quantity: i.quantity, price: i.price, remarks: i.remarks ?? '',
                    printingConfigs: i.printingConfigs ?? [],
                })),
                shippingFee: data.shippingFee ?? 0,
            });
        }
        setPreviewOrder({
            id: 'quote-preview',
            customerName: data.customerName ?? '',
            phone: data.phone ?? '',
            address: data.address ?? '',
            status: 'pending',
            orderDate: kstToday(),
            paymentMethod: data.paymentMethod ?? '계좌이체',
            items: data.items ?? [],
            totalPrice: data.totalPrice ?? 0,
            shippingFee: data.shippingFee ?? 0,
        });
    };

    return (
        <div className="max-w-6xl mx-auto space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">견적서 만들기</h1>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                    고객과 나눈 대화를 붙여넣으면 제품·컬러·사이즈·수량·프린팅을 뽑아 견적서를 만들어요. 주문으로 저장되지는 않아요.
                </p>
            </div>

            {/* 1. 대화 입력 */}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300">고객 대화</label>
                <textarea
                    value={conversation}
                    onChange={e => setConversation(e.target.value)}
                    rows={showForm ? 5 : 14}
                    disabled={loading}
                    placeholder={'카톡 대화를 그대로 붙여넣으세요.\n예)\n고객: 반팔티 블랙 M 10장 L 5장 해주세요\n고객: 앞에 작은 로고, 뒤에 크게 단체명 넣고 싶어요'}
                    className="w-full rounded-md border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 px-3 py-2 text-sm font-mono focus:ring-2 focus:ring-blue-500"
                />
                {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
                <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-400">{conversation.length.toLocaleString()}자</span>
                    <div className="flex gap-2">
                        {showForm && (
                            <button type="button" onClick={handleReset} disabled={loading}
                                className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">
                                처음부터
                            </button>
                        )}
                        {!showForm && (
                            <button type="button" onClick={handleManual} disabled={loading}
                                className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">
                                직접 입력
                            </button>
                        )}
                        <button type="button" onClick={handleAnalyze} disabled={loading || !conversation.trim()}
                            className="px-5 py-2 rounded-md bg-purple-600 text-white font-medium hover:bg-purple-700 disabled:opacity-50">
                            {loading ? '분석 중… (10~30초)' : showForm ? '다시 분석' : '분석하기'}
                        </button>
                    </div>
                </div>
            </div>

            {/* 2. 확인·수정 → 견적서 */}
            {showForm && (
                <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                    <OrderForm
                        key={formKey}
                        importedExtraction={extraction}
                        hideImportButton
                        quoteMode
                        submitLabel="견적서 보기"
                        onSubmit={handleShowQuote}
                        onCancel={handleReset}
                    />
                </div>
            )}

            {previewOrder && (
                <OrderDetailView
                    order={previewOrder}
                    title="견적서 미리보기"
                    onClose={() => setPreviewOrder(null)}
                />
            )}
        </div>
    );
}
