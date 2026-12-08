-- 023: 견적 자동입력 로그 (프롬프트 개선용)
-- 배경: /quote 에서 대화 → AI 추출 → 담당자 수정 → 견적서. AI 결과(ai_result)와 담당자 최종본(final_result)의
--       차이를 모아 추출 프롬프트(app/api/quote/extract/route.ts)를 개선하고, 수정 후 재실행해 회귀를 확인한다.
-- 저장 시점: ai_result 는 분석 API(서버)가 저장, final_result 는 "견적서 보기" 시 클라이언트가 갱신.
-- 개인정보: 대화 원문에 고객 이름·연락처·주소가 포함되므로 관리자만 접근(RLS).

create table if not exists quote_logs (
  id              uuid primary key default gen_random_uuid(),
  conversation    text not null,          -- 붙여넣은 대화 원문
  model           text not null,          -- 사용 모델 (예: claude-sonnet-5-5)
  prompt_version  text not null,          -- 프롬프트 버전 (route.ts 의 PROMPT_VERSION)
  ai_result       jsonb not null,         -- AI 추출 결과 (customer, groups, notes)
  final_result    jsonb,                  -- 담당자가 수정한 최종 견적 (customer, items, shippingFee). 견적서 안 본 경우 NULL
  created_at      timestamptz not null default now(),
  finalized_at    timestamptz
);

create index if not exists idx_quote_logs_created on quote_logs(created_at desc);

alter table quote_logs enable row level security;

drop policy if exists quote_logs_admin_all on quote_logs;
create policy quote_logs_admin_all on quote_logs
  for all using (is_admin()) with check (is_admin());
