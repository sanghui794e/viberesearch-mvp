-- ============================================================================
-- 60계치킨 영월점 & 리웨이브온 자사몰 수파베이스(Supabase) 정식 주문 저장소 스키마
-- 목적: GitHub Gist 덮어쓰기/중복 한계 해결 (행 단위 원자적 저장 + 유니크 중복 차단)
-- 실행 방법: Supabase 대시보드 -> SQL Editor에 전체 붙여넣기 후 Run 실행
-- ============================================================================

BEGIN;

-- 1. 매장 운영 설정 테이블 (live: 60계치킨 실매장 / demo: 시연 매장 완전 격리)
CREATE TABLE IF NOT EXISTS public.youngwol_store_settings (
  mode TEXT PRIMARY KEY CHECK (mode IN ('live', 'demo')),
  revision BIGINT NOT NULL DEFAULT 0,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.youngwol_store_settings (mode, settings)
VALUES
  ('live', '{}'::jsonb),
  ('demo', '{}'::jsonb)
ON CONFLICT (mode) DO NOTHING;

-- 2. 주문 테이블 (행 단위 독립 저장 -> 동시 주문 덮어쓰기 원천 불가능)
CREATE TABLE IF NOT EXISTS public.youngwol_orders (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'demo')),
  client_request_id TEXT,
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at_ms BIGINT NOT NULL,
  removed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. 동시 요청 및 재시도 중복 주문 원천 차단 유니크 인덱스 (다중 서버 환경 100% 보장)
CREATE UNIQUE INDEX IF NOT EXISTS idx_youngwol_orders_mode_client_req
  ON public.youngwol_orders (mode, client_request_id)
  WHERE client_request_id IS NOT NULL AND client_request_id <> '';

-- 4. 빠른 최신 주문 조회 인덱스
CREATE INDEX IF NOT EXISTS idx_youngwol_orders_mode_created
  ON public.youngwol_orders (mode, removed, created_at_ms DESC);

-- 5. 보안 잠금 (Row Level Security): 오직 서버 Service Role Key로만 접근 허용
--    외부 비인증 브라우저(anon key)의 직접 조회·변조 원천 차단
ALTER TABLE public.youngwol_store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.youngwol_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.youngwol_store_settings FROM anon, authenticated;
REVOKE ALL ON public.youngwol_orders FROM anon, authenticated;

COMMIT;
