// 고객 대화 → 주문(견적) 품목 자동 추출 (서버 전용)
// 대화 텍스트를 받아 우리 제품 카탈로그와 매칭해 고객정보·품목·변형·프린팅을 구조화해 돌려준다.
// ⚠️ ANTHROPIC_API_KEY 는 서버 환경변수로만 둔다 (NEXT_PUBLIC_ 접두사 금지).

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

const MODEL = 'claude-sonnet-5-5';
// 프롬프트·스키마를 바꾸면 올릴 것 (quote_logs 에 함께 저장돼 버전별 비교에 쓰임)
const PROMPT_VERSION = '2026-12-08.1';
const MAX_CONVERSATION_CHARS = 30000;

const ExtractionSchema = z.object({
    customer: z.object({
        name: z.string().nullable().describe('고객명/단체명. 없으면 null'),
        phone: z.string().nullable().describe('연락처. 없으면 null'),
        address: z.string().nullable().describe('배송지. 없으면 null'),
    }),
    groups: z.array(z.object({
        productId: z.string().nullable().describe('카탈로그에서 매칭된 제품 id. 확실하지 않으면 null'),
        requestedProduct: z.string().describe('고객이 대화에서 말한 제품 표현 그대로'),
        matchConfidence: z.enum(['high', 'low', 'none']),
        variants: z.array(z.object({
            color: z.string().describe('컬러. 언급 없으면 빈 문자열'),
            size: z.string().describe('사이즈 (CS, CM, CL, S, M, L, XL, 2XL, 3XL, 4XL, 5XL 중 하나 권장). 언급 없으면 빈 문자열'),
            quantity: z.number().int(),
            remarks: z.string().describe('견적서 비고란에 그대로 인쇄됨. 고객이 요청한 제작 사항(예: 등번호, 이름)만. 대화 경과("8장→10장 변경", "추가 요청분")는 쓰지 말 것. 없으면 빈 문자열'),
        })),
        printings: z.array(z.object({
            printingOption: z.enum(['dtf', 'reflective_dtf', 'remover', 'individual']),
            smallPrintCount: z.number().int(),
            mediumPrintCount: z.number().int(),
            largePrintCount: z.number().int(),
            extraLargePrintCount: z.number().int(),
        })),
    })),
    notes: z.array(z.string()).describe('확인이 필요한 점·애매한 부분 등 담당자에게 알릴 메모. 제품 매칭이 애매하다는 내용은 matchConfidence로 이미 표시되므로 쓰지 말 것'),
});

export type QuoteExtraction = z.infer<typeof ExtractionSchema>;

const SYSTEM_PROMPT = `당신은 의류 단체주문(티셔츠·후드 등 + 프린팅) 업체의 주문 접수 담당자입니다.
고객과 나눈 대화(카카오톡 등)를 읽고, 견적서 작성을 위해 주문 내용을 구조화합니다.

규칙:
- 제품은 반드시 아래 <catalog>의 제품과 매칭해 productId를 채웁니다. 이름이 정확히 같지 않아도 의미상 명확하면 매칭하고 matchConfidence를 "high"로, 후보가 여럿이거나 추정이면 "low"로 둡니다. 카탈로그에 없으면 productId는 null, matchConfidence는 "none"입니다.
- 같은 제품의 컬러·사이즈 조합은 하나의 group 안 variants로 묶습니다. 같은 제품이라도 프린팅 구성이 다르면 group을 나눕니다.
- 대화 중 수량·컬러·사이즈가 바뀌었다면 가장 마지막으로 합의된 내용을 씁니다. 변경 경과는 고객에게 나가는 견적서에 남기지 않습니다 (remarks에 쓰지 않음).
- "사이즈별 수량 미정"처럼 정보가 부족하면 아는 만큼만 채우고(예: 총수량만 한 variant로) notes에 무엇을 확인해야 하는지 적습니다. 추측으로 숫자를 지어내지 않습니다.
- 사이즈 표기는 CS, CM, CL(아동), S, M, L, XL, 2XL, 3XL, 4XL, 5XL로 정규화합니다 (예: "엑스라지"→XL, "2XL/XXL"→2XL, "아동 S"→CS).
- 컬러는 한글로 씁니다 (예: black→블랙, white→화이트, 곤색→네이비).
- 프린팅 옵션: dtf=일반 DTF(기본값), reflective_dtf=반사 DTF, remover=리무버, individual=개별작업(개인 이름·번호 등 장마다 다른 인쇄).
  프린팅 크기는 위치·크기로 판단합니다: small=가슴 로고 등 소형(약 10cm 이하), medium=A4 절반 정도, large=A4 등판, extraLarge=A3 이상 대형. 각 크기별 "인쇄 위치 개수"를 셉니다 (예: 앞 가슴 작은 로고 + 등판 큰 그림 → small 1, large 1).
  크기가 불분명하면 가장 가까운 값을 고르고 notes에 확인 요청을 남깁니다. 프린팅 언급이 없으면 printings는 빈 배열입니다.
- 가격은 다루지 않습니다 (시스템이 카탈로그 단가와 프린팅 단가표로 계산합니다).`;

export async function POST(request: Request) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
        return NextResponse.json({ error: 'Supabase 환경변수가 설정되지 않았습니다.' }, { status: 500 });
    }
    if (!process.env.ANTHROPIC_API_KEY) {
        return NextResponse.json({ error: '서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다.' }, { status: 500 });
    }

    // 1) 관리자 세션 검증
    const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return NextResponse.json({ error: '인증이 필요합니다.' }, { status: 401 });

    const authClient = createClient(url, anonKey);
    const { data: userData, error: userErr } = await authClient.auth.getUser(token);
    if (userErr || !userData.user) {
        return NextResponse.json({ error: '유효하지 않은 세션입니다.' }, { status: 401 });
    }
    const role = (userData.user.app_metadata as { role?: string } | null)?.role;
    if (role !== 'admin') {
        return NextResponse.json({ error: '관리자만 사용할 수 있습니다.' }, { status: 403 });
    }

    // 2) 입력 검증
    let body: { conversation?: string };
    try { body = await request.json(); }
    catch { return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 }); }

    const conversation = (body.conversation ?? '').trim();
    if (!conversation) {
        return NextResponse.json({ error: '대화 내용을 입력하세요.' }, { status: 400 });
    }
    if (conversation.length > MAX_CONVERSATION_CHARS) {
        return NextResponse.json(
            { error: `대화가 너무 깁니다 (${conversation.length.toLocaleString()}자). 주문 관련 부분만 ${MAX_CONVERSATION_CHARS.toLocaleString()}자 이내로 붙여넣어 주세요.` },
            { status: 400 },
        );
    }

    // 3) 제품 카탈로그 조회 (호출자 세션으로 → RLS 그대로 적용)
    const db = createClient(url, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: products, error: prodErr } = await db
        .from('products')
        .select('id, code, name, default_price, companies ( name )')
        .order('name');
    if (prodErr) {
        return NextResponse.json({ error: `제품 목록 조회 실패: ${prodErr.message}` }, { status: 500 });
    }

    type ProductRow = { id: string; code: string | null; name: string; default_price: number | null; companies: { name: string } | { name: string }[] | null };
    const rows = (products ?? []) as ProductRow[];
    const companyName = (p: ProductRow) =>
        Array.isArray(p.companies) ? p.companies[0]?.name ?? '' : p.companies?.name ?? '';

    // 정렬된 고정 문자열 → 프롬프트 캐시 재사용
    const catalogText = rows
        .map(p => `${p.id}\t${companyName(p)}\t${p.code ?? ''}\t${p.name}`)
        .join('\n');

    // 4) Claude 호출
    const client = new Anthropic();
    let parsed: QuoteExtraction | null;
    try {
        const response = await client.beta.messages.parse({
            model: MODEL,
            max_tokens: 16000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            output_config: {
                effort: 'medium',
                format: betaZodOutputFormat(ExtractionSchema),
            },
            system: [
                { type: 'text', text: SYSTEM_PROMPT },
                {
                    type: 'text',
                    text: `<catalog>\n(id\t회사\t제품코드\t제품명)\n${catalogText}\n</catalog>`,
                    cache_control: { type: 'ephemeral' },
                },
            ],
            messages: [{
                role: 'user',
                content: `다음 고객 대화에서 주문 내용을 추출하세요.\n\n<conversation>\n${conversation}\n</conversation>`,
            }],
        });

        if (response.stop_reason === 'refusal') {
            return NextResponse.json({ error: '이 대화는 분석할 수 없습니다. 내용을 확인해 주세요.' }, { status: 422 });
        }
        if (response.stop_reason === 'max_tokens') {
            return NextResponse.json({ error: '결과가 너무 길어 잘렸습니다. 대화를 나눠서 시도해 주세요.' }, { status: 422 });
        }
        parsed = response.parsed_output;
    } catch (error) {
        if (error instanceof Anthropic.AuthenticationError) {
            return NextResponse.json({ error: 'ANTHROPIC_API_KEY가 올바르지 않습니다.' }, { status: 500 });
        }
        if (error instanceof Anthropic.RateLimitError) {
            return NextResponse.json({ error: '요청이 많습니다. 잠시 후 다시 시도해 주세요.' }, { status: 429 });
        }
        if (error instanceof Anthropic.APIError) {
            console.error('Claude API 오류:', error.status, error.message);
            return NextResponse.json({ error: `AI 분석 실패 (${error.status ?? '네트워크'})` }, { status: 502 });
        }
        throw error;
    }

    if (!parsed) {
        return NextResponse.json({ error: 'AI 응답을 해석하지 못했습니다. 다시 시도해 주세요.' }, { status: 502 });
    }

    // 5) productId 검증 + 제품명·기본단가 부착 (모델이 지어낸 id 방지)
    const byId = new Map(rows.map(p => [p.id, p]));
    const groups = parsed.groups.map(g => {
        const p = g.productId ? byId.get(g.productId) : undefined;
        return {
            ...g,
            productId: p ? p.id : null,
            matchConfidence: p ? g.matchConfidence : 'none' as const,
            productName: p ? p.name : g.requestedProduct,
            price: p ? Number(p.default_price) || 0 : 0,
        };
    });

    const result = { customer: parsed.customer, groups, notes: parsed.notes };

    // 6) 프롬프트 개선용 로그 저장 (테이블이 없거나 실패해도 견적 기능은 계속)
    let logId: string | null = null;
    const { data: logRow, error: logErr } = await db
        .from('quote_logs')
        .insert({ conversation, model: MODEL, prompt_version: PROMPT_VERSION, ai_result: result })
        .select('id')
        .single();
    if (logErr) console.warn('quote_logs 저장 건너뜀:', logErr.message);
    else logId = logRow.id;

    return NextResponse.json({ ...result, logId });
}
