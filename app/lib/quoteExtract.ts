'use client';

// 고객 대화 → 견적 품목 추출 (서버 라우트 /api/quote/extract 호출)
import { supabase } from './supabase';
import { PrintingOption } from '../models/orderTypes';

export interface ExtractedGroup {
    productId: string | null;
    productName: string;
    requestedProduct: string;
    matchConfidence: 'high' | 'low' | 'none';
    price: number;
    variants: { color: string; size: string; quantity: number; remarks: string }[];
    printings: {
        printingOption: PrintingOption;
        smallPrintCount: number;
        mediumPrintCount: number;
        largePrintCount: number;
        extraLargePrintCount: number;
    }[];
}

export interface ConversationExtraction {
    customer: { name: string | null; phone: string | null; address: string | null };
    groups: ExtractedGroup[];
    notes: string[];
    logId?: string | null; // quote_logs 행 id (저장 실패 시 null)
}

export async function extractFromConversation(
    conversation: string,
): Promise<{ data?: ConversationExtraction; error?: string }> {
    try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return { error: '로그인이 필요합니다.' };

        const res = await fetch('/api/quote/extract/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ conversation }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) return { error: json.error ?? '분석에 실패했습니다.' };
        return { data: json as ConversationExtraction };
    } catch (e) {
        console.error('대화 분석 오류:', e);
        return { error: '네트워크 오류가 발생했습니다.' };
    }
}

// 담당자가 수정한 최종 견적을 로그에 기록 (프롬프트 개선용 정답 데이터). 실패해도 무시.
export async function saveQuoteFinal(logId: string, finalResult: unknown): Promise<void> {
    const { error } = await supabase
        .from('quote_logs')
        .update({ final_result: finalResult, finalized_at: new Date().toISOString() })
        .eq('id', logId);
    if (error) console.warn('quote_logs 최종본 저장 실패:', error.message);
}
