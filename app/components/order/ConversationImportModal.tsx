'use client';

import React, { useState } from 'react';
import { extractFromConversation, ConversationExtraction } from '../../lib/quoteExtract';

export type { ConversationExtraction };

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onApply: (result: ConversationExtraction) => void;
}

export default function ConversationImportModal({ isOpen, onClose, onApply }: Props) {
    const [conversation, setConversation] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleExtract = async () => {
        setError(null);
        setLoading(true);
        const result = await extractFromConversation(conversation);
        setLoading(false);
        if (result.error || !result.data) { setError(result.error ?? '분석에 실패했습니다.'); return; }
        onApply(result.data);
        setConversation('');
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-2xl rounded-lg bg-white dark:bg-gray-800 shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-200 dark:border-gray-700 px-5 py-4">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">대화로 자동 입력</h3>
                    <button type="button" onClick={onClose} disabled={loading}
                        className="text-gray-400 hover:text-gray-600 text-2xl leading-none">×</button>
                </div>
                <div className="p-5 space-y-3">
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                        고객과 나눈 대화(카톡 등)를 붙여넣으면 제품·컬러·사이즈·수량·프린팅을 뽑아 주문 폼에 채워요.
                        채운 내용은 저장하기 전에 꼭 확인해 주세요.
                    </p>
                    <textarea
                        value={conversation}
                        onChange={e => setConversation(e.target.value)}
                        rows={14}
                        disabled={loading}
                        placeholder={'예)\n고객: 반팔티 블랙 M 10장 L 5장 해주세요\n고객: 앞에 작은 로고, 뒤에 크게 단체명 넣고 싶어요'}
                        className="w-full rounded-md border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 px-3 py-2 text-sm font-mono focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="text-right text-xs text-gray-400">{conversation.length.toLocaleString()}자</div>
                    {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
                </div>
                <div className="flex justify-end gap-2 border-t border-gray-200 dark:border-gray-700 px-5 py-4">
                    <button type="button" onClick={onClose} disabled={loading}
                        className="px-4 py-2 rounded-md border border-gray-300 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">
                        취소
                    </button>
                    <button type="button" onClick={handleExtract} disabled={loading || !conversation.trim()}
                        className="px-4 py-2 rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50">
                        {loading ? '분석 중… (10~30초)' : '분석해서 채우기'}
                    </button>
                </div>
            </div>
        </div>
    );
}
