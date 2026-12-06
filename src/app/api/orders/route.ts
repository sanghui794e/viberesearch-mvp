import { INITIAL_MOCK_ORDERS } from '@/app/demo/60gye/kitchen/mockData';
import { NextRequest, NextResponse } from 'next/server';
import { extractIdempotencyKey } from '@/lib/order-guard';
import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  getDevSupabaseClient,
  hashAdminSessionToken,
  generateAdminSessionToken,
} from '@/lib/supabaseDev';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// 🛡️ [보안 격리] 운영 GitHub Gist ID 및 인증 토큰
const GIST_ID = process.env.GITHUB_GIST_ID || '';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';

// 🛡️ [운영 전용 Supabase 클라이언트 헬퍼]
function getProdSupabaseClient(): SupabaseClient | null {
  const url = process.env.PROD_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const key = process.env.PROD_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const devUrl = process.env.DEV_SUPABASE_URL || '';

  if (!url || !key) {
    return null;
  }

  if ((devUrl && url === devUrl) || url.toLowerCase().includes('dev')) {
    console.error('보안 차단: 주문 API에서 운영 인증 시 개발용 데이터베이스를 재사용할 수 없습니다.');
    return null;
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

// 🛡️ [개발 환경 격리 절대 규칙]
// 개발 환경(NODE_ENV !== 'production')에서는 어떠한 설정이나 매개변수로도 운영 Gist에 절대 접근 불가
function isLiveGistEnabled(): boolean {
  if (process.env.NODE_ENV !== 'production') {
    return false; // 개발 환경에서는 100% 예외 없이 차단
  }
  return !!(GIST_ID && GITHUB_TOKEN);
}

// 🛡️ [수파베이스(Supabase) 정식 주문 저장소 활성화 판별]
// 운영 환경에서 PROD_SUPABASE_URL + PROD_SUPABASE_SERVICE_ROLE_KEY가 준비되었고
// ORDERS_STORAGE_BACKEND !== 'gist'인 경우, 행 단위 원자적 저장소(Supabase)를 우선 사용
function getOrdersSupabaseClient(): SupabaseClient | null {
  if (process.env.ORDERS_STORAGE_BACKEND === 'gist') {
    return null;
  }
  if (process.env.NODE_ENV === 'production') {
    return getProdSupabaseClient();
  }
  if (process.env.ORDERS_STORAGE_BACKEND === 'supabase') {
    try {
      return getDevSupabaseClient();
    } catch {
      return null;
    }
  }
  return null;
}

async function insertOrderAtomicallyToSupabase(
  supabase: SupabaseClient,
  mode: 'live' | 'demo',
  newOrder: any
): Promise<{ duplicate: boolean; order: any }> {
  const { error } = await supabase.from('youngwol_orders').insert({
    id: newOrder.id,
    mode,
    client_request_id: newOrder.clientRequestId || null,
    payload: newOrder,
    created_at_ms: extractOrderCreatedAtMs(newOrder) || Date.now(),
    removed: false,
  });

  if (!error) {
    return { duplicate: false, order: newOrder };
  }

  // 🛡️ [동시성 중복 원천 차단] Postgres 유니크 제약(23505) 충돌 시 기존 접수 주문 반환
  if (error.code === '23505' && newOrder.clientRequestId) {
    const { data: existing, error: fetchErr } = await supabase
      .from('youngwol_orders')
      .select('payload')
      .eq('mode', mode)
      .eq('client_request_id', newOrder.clientRequestId)
      .maybeSingle();
    if (!fetchErr && existing?.payload) {
      return { duplicate: true, order: existing.payload };
    }
  }

  throw new Error(`수파베이스 주문 저장 실패 (${error.code || 'DB_ERROR'}): ${error.message}`);
}

async function updateSingleOrderInSupabase(
  supabase: SupabaseClient,
  mode: 'live' | 'demo',
  orderId: string,
  updatedOrder: any
): Promise<void> {
  const { error } = await supabase
    .from('youngwol_orders')
    .update({ payload: updatedOrder, updated_at: new Date().toISOString() })
    .eq('mode', mode)
    .eq('id', orderId);
  if (error) {
    throw new Error(`수파베이스 주문 상태 갱신 실패: ${error.message}`);
  }
}

async function saveStoreSettingsToSupabase(
  supabase: SupabaseClient,
  mode: 'live' | 'demo',
  storeSettings: StoreSettings
): Promise<void> {
  const { error } = await supabase
    .from('youngwol_store_settings')
    .upsert(
      { mode, settings: storeSettings, updated_at: new Date().toISOString() },
      { onConflict: 'mode' }
    );
  if (error) {
    throw new Error(`수파베이스 매장 설정 저장 실패: ${error.message}`);
  }
}

export interface BusyConfig {
  takeoutMin: number;
  deliveryMin: number;
}

export interface StoreSettings {
  isPaused: boolean;
  pauseReason: string;
  busyLevel?: 'normal' | 'busy' | 'peak';
  customTimes?: {
    normal: BusyConfig;
    busy: BusyConfig;
    peak: BusyConfig;
  };
  customNotice?: string;
  soldOutMenuIds?: string[];
}

const DEFAULT_STORE_SETTINGS: StoreSettings = {
  isPaused: false,
  pauseReason: '',
  busyLevel: 'normal',
  customTimes: {
    normal: { takeoutMin: 20, deliveryMin: 40 },
    busy: { takeoutMin: 35, deliveryMin: 50 },
    peak: { takeoutMin: 50, deliveryMin: 65 },
  },
  customNotice: '',
  soldOutMenuIds: [],
};

declare global {
  // eslint-disable-next-line no-var
  var __youngwol_demo_orders__: any[] | undefined;
  // eslint-disable-next-line no-var
  var __youngwol_demo_settings__: StoreSettings | undefined;
  // eslint-disable-next-line no-var
  var __youngwol_demo_last_sync__: number | undefined;

  // eslint-disable-next-line no-var
  var __youngwol_live_orders__: any[] | undefined;
  // eslint-disable-next-line no-var
  var __youngwol_live_settings__: StoreSettings | undefined;
  // eslint-disable-next-line no-var
  var __youngwol_live_last_sync__: number | undefined;

  // eslint-disable-next-line no-var
  var __youngwol_inflight_orders__: Map<string, Promise<any>> | undefined;
  // eslint-disable-next-line no-var
  var __youngwol_recent_req_ids__: Map<string, { order: any; at: number }> | undefined;
}

if (!globalThis.__youngwol_inflight_orders__) {
  globalThis.__youngwol_inflight_orders__ = new Map<string, Promise<any>>();
}
if (!globalThis.__youngwol_recent_req_ids__) {
  globalThis.__youngwol_recent_req_ids__ = new Map<string, { order: any; at: number }>();
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function normalizePhoneDigits(phone?: string): string {
  return String(phone || '').replace(/\D/g, '');
}

function normalizeAddressForCombine(addr?: string): string {
  return String(addr || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function extractOrderCreatedAtMs(order: any): number {
  if (!order) return 0;
  if (typeof order.createdAt === 'number' && Number.isFinite(order.createdAt)) {
    return order.createdAt;
  }
  const idMatch = String(order.id || '').match(/(?:ord-|order_)(\d{13})/);
  if (idMatch) {
    const parsed = Number(idMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof order.timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(order.timestamp)) {
    const parsed = Date.parse(order.timestamp);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

// 🛡️ [안건 3번 조건 3 서버 인터록] 배달 주소 또는 수령 방식이 다르면 합포장 원천 금지
function canCombinePackagingWithParent(
  parentOrder: any,
  nextOrderType: string,
  nextAddress: string,
  nowMs: number
): boolean {
  if (!parentOrder || parentOrder.status === 'cancelled') return false;
  const parentCreatedAt = extractOrderCreatedAtMs(parentOrder);
  if (parentCreatedAt > 0 && nowMs - parentCreatedAt > FIFTEEN_MINUTES_MS) return false;
  const prevType = parentOrder.orderType === 'delivery' ? 'delivery' : 'takeout';
  const currType = nextOrderType === 'delivery' ? 'delivery' : 'takeout';
  if (prevType !== currType) return false;
  if (currType === 'delivery') {
    const prevAddr = normalizeAddressForCombine(parentOrder.address);
    const currAddr = normalizeAddressForCombine(nextAddress);
    if (!prevAddr || !currAddr || prevAddr !== currAddr) return false;
  }
  return true;
}

// 1. 데모(Demo) 메모리 캐시 초기화
if (!globalThis.__youngwol_demo_orders__) {
  globalThis.__youngwol_demo_orders__ = [...INITIAL_MOCK_ORDERS];
  globalThis.__youngwol_demo_settings__ = { ...DEFAULT_STORE_SETTINGS };
  globalThis.__youngwol_demo_last_sync__ = 0;
}

// 2. 실전 매장(Live) 메모리 캐시 초기화
if (!globalThis.__youngwol_live_orders__) {
  globalThis.__youngwol_live_orders__ = [];
  globalThis.__youngwol_live_settings__ = { ...DEFAULT_STORE_SETTINGS };
  globalThis.__youngwol_live_last_sync__ = 0;
}

function getModeConfig(mode: 'live' | 'demo') {
  if (mode === 'live') {
    return {
      fileName: 'live_orders.json',
      getOrders: () => globalThis.__youngwol_live_orders__ || [],
      setOrders: (o: any[]) => { globalThis.__youngwol_live_orders__ = o; },
      getSettings: () => globalThis.__youngwol_live_settings__ || { ...DEFAULT_STORE_SETTINGS },
      setSettings: (s: StoreSettings) => { globalThis.__youngwol_live_settings__ = s; },
      getLastSync: () => globalThis.__youngwol_live_last_sync__ || 0,
      setLastSync: (t: number) => { globalThis.__youngwol_live_last_sync__ = t; },
    };
  }
  return {
    fileName: 'sample_orders.json',
    getOrders: () => globalThis.__youngwol_demo_orders__ || [...INITIAL_MOCK_ORDERS],
    setOrders: (o: any[]) => { globalThis.__youngwol_demo_orders__ = o; },
    getSettings: () => globalThis.__youngwol_demo_settings__ || { ...DEFAULT_STORE_SETTINGS },
    setSettings: (s: StoreSettings) => { globalThis.__youngwol_demo_settings__ = s; },
    getLastSync: () => globalThis.__youngwol_demo_last_sync__ || 0,
    setLastSync: (t: number) => { globalThis.__youngwol_demo_last_sync__ = t; },
  };
}

async function fetchLegacyGistOrdersCached(mode: 'live' | 'demo', fileName: string, now: number): Promise<any[]> {
  if (!isLiveGistEnabled() || !GIST_ID || !GITHUB_TOKEN) return [];
  const cacheRoot: Record<string, { fetchedAt: number; orders: any[] }> =
    (globalThis as any).__youngwol_legacy_gist_cache__ ||
    ((globalThis as any).__youngwol_legacy_gist_cache__ = {});
  const cached = cacheRoot[mode];
  if (cached && now - cached.fetchedAt < 60_000) {
    return cached.orders;
  }
  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        'User-Agent': 'NextApp-60gye',
      },
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      const content = data.files?.[fileName]?.content || (mode === 'demo' ? data.files?.['orders.json']?.content : null);
      if (content) {
        const parsed = JSON.parse(content);
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.orders) ? parsed.orders : []);
        cacheRoot[mode] = { fetchedAt: now, orders: list };
        return list;
      }
    }
  } catch (e) {
    console.warn(`Legacy Gist ${mode} merge fetch error:`, e);
  }
  return cached?.orders || [];
}

async function getPersistentData(mode: 'live' | 'demo'): Promise<{ orders: any[], trashOrders?: any[], storeSettings: StoreSettings }> {
  const cfg = getModeConfig(mode);
  const now = Date.now();
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

  // 🛡️ 1순위: 수파베이스(Supabase) 정식 행 단위 DB 조회 + 전환 이전 Gist 과거 주문/고객 명부 안전 병합
  const supabase = getOrdersSupabaseClient();
  if (supabase) {
    const [ordersRes, settingsRes, legacyOrders] = await Promise.all([
      supabase
        .from('youngwol_orders')
        .select('id, payload, removed, updated_at')
        .eq('mode', mode)
        .order('created_at_ms', { ascending: false })
        .limit(1000),
      supabase
        .from('youngwol_store_settings')
        .select('settings')
        .eq('mode', mode)
        .maybeSingle(),
      fetchLegacyGistOrdersCached(mode, cfg.fileName, now),
    ]);

    if (ordersRes.error) {
      throw new Error(`수파베이스 주문 조회 실패: ${ordersRes.error.message}`);
    }

    const rows = ordersRes.data || [];
    const knownIds = new Set<string>();
    const dbOrders: any[] = [];
    const trashOrders: any[] = [];
    for (const row of rows as any[]) {
      const rowId = String(row.id || row.payload?.id || '');
      if (rowId) knownIds.add(rowId);
      if (row.removed) {
        if (row.payload) {
          const removedAt =
            Number(row.payload.removedAt) ||
            (row.updated_at ? Date.parse(row.updated_at) : 0);
          if (removedAt > 0 && now - removedAt <= THIRTY_DAYS_MS) {
            trashOrders.push({ ...row.payload, removedAt });
          }
        }
      } else if (row.payload) {
        dbOrders.push(row.payload);
      }
    }

    const mergedLegacy = legacyOrders.filter((lo: any) => {
      const lid = String(lo?.id || '');
      return lid && !knownIds.has(lid);
    });

    const combinedOrders = [...dbOrders, ...mergedLegacy].sort(
      (a, b) => extractOrderCreatedAtMs(b) - extractOrderCreatedAtMs(a)
    );

    const dbSettings: StoreSettings = settingsRes.data?.settings
      ? { ...DEFAULT_STORE_SETTINGS, ...settingsRes.data.settings }
      : { ...DEFAULT_STORE_SETTINGS };

    cfg.setOrders(combinedOrders);
    cfg.setSettings(dbSettings);
    cfg.setLastSync(now);
    return { orders: combinedOrders, trashOrders, storeSettings: dbSettings };
  }

  const lastSync = cfg.getLastSync();

  if (now - lastSync < 1000) {
    return {
      orders: cfg.getOrders(),
      storeSettings: cfg.getSettings(),
    };
  }

  // 🛡️ 개발 환경에서는 운영 Gist 접근 차단
  if (!isLiveGistEnabled()) {
    return {
      orders: cfg.getOrders(),
      storeSettings: cfg.getSettings(),
    };
  }

  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        'User-Agent': 'NextApp-60gye',
      },
      cache: 'no-store'
    });
    if (res.ok) {
      const data = await res.json();
      const content = data.files?.[cfg.fileName]?.content || (mode === 'demo' ? data.files?.['orders.json']?.content : null);
      if (content) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) {
          cfg.setOrders(parsed);
          cfg.setLastSync(now);
          return { orders: parsed, storeSettings: cfg.getSettings() };
        } else if (parsed && Array.isArray(parsed.orders)) {
          cfg.setOrders(parsed.orders);
          if (parsed.storeSettings) {
            cfg.setSettings({ ...DEFAULT_STORE_SETTINGS, ...parsed.storeSettings });
          }
          cfg.setLastSync(now);
          return { orders: parsed.orders, storeSettings: cfg.getSettings() };
        }
      }
    }
  } catch (e) {
    console.warn(`Persistent Gist ${mode} orders fetch error:`, e);
  }

  return {
    orders: cfg.getOrders(),
    storeSettings: cfg.getSettings(),
  };
}

async function savePersistentData(mode: 'live' | 'demo', orders: any[], storeSettings?: StoreSettings): Promise<void> {
  const cfg = getModeConfig(mode);

  // 🛡️ [운영 환경 주문 저장 실패 방지 원칙]
  // 운영 환경(NODE_ENV === 'production')인 경우:
  // 1. 운영 Gist 인증정보가 누락되었거나 저장에 실패하면 임시 메모리에 주문을 성공 처리하지 않는다.
  // 2. 주문 저장 성공이 확인된 경우에만 메모리 캐시를 갱신하고 정상 종료한다.
  if (process.env.NODE_ENV === 'production') {
    if (!GIST_ID || !GITHUB_TOKEN) {
      throw new Error('운영 주문 저장소(GitHub Gist) 인증정보(GITHUB_GIST_ID, GITHUB_TOKEN)가 누락되어 주문을 영속 저장할 수 없습니다.');
    }

    const payloadToSave = {
      orders,
      storeSettings: storeSettings || cfg.getSettings()
    };

    const filePayload: any = {
      [cfg.fileName]: {
        content: JSON.stringify(payloadToSave, null, 2)
      }
    };
    if (mode === 'demo') {
      filePayload['orders.json'] = {
        content: JSON.stringify(payloadToSave, null, 2)
      };
    }

    try {
      const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
        method: 'PATCH',
        headers: {
          Authorization: `token ${GITHUB_TOKEN}`,
          'User-Agent': 'NextApp-60gye',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          files: filePayload
        })
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`운영 주문 저장소(GitHub Gist) 저장에 실패했습니다. (HTTP ${res.status}: ${errText.slice(0, 100)})`);
      }
    } catch (e: any) {
      console.error(`Persistent Gist ${mode} orders save error:`, e);
      throw new Error(e.message || '운영 주문 저장소 동기화 중 오류가 발생했습니다.');
    }

    // 🛡️ 운영 Gist 저장이 확실히 성공(HTTP 200 OK)한 경우에만 메모리 캐시 갱신
    cfg.setOrders(orders);
    if (storeSettings) {
      cfg.setSettings(storeSettings);
    }
    cfg.setLastSync(Date.now());
    return;
  }

  // 🛡️ 개발 환경(NODE_ENV !== 'production')에서는 외부 운영 Gist 접근을 완전 차단하고 격리된 로컬 메모리 캐시에만 안전 저장
  cfg.setOrders(orders);
  if (storeSettings) {
    cfg.setSettings(storeSettings);
  }
  cfg.setLastSync(Date.now());
}

// ------------------------------------------------------------------------------
// 🛡️ 암호학적 주문 비밀 토큰 헬퍼 (고객 본인 소유권 검증)
// ------------------------------------------------------------------------------
function generateCustomerOrderToken(): { token: string; hash: string } {
  const token = 'ord_' + crypto.randomBytes(28).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, hash };
}

function verifyCustomerOrderToken(clientToken: string, storedHash: string): boolean {
  try {
    if (!clientToken || !storedHash || typeof clientToken !== 'string' || typeof storedHash !== 'string') {
      return false;
    }
    const derivedHash = crypto.createHash('sha256').update(clientToken.trim()).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(derivedHash), Buffer.from(storedHash));
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------------------
// 🛡️ 주방 관리자 세션 검증 헬퍼
// ------------------------------------------------------------------------------
async function verifyAdminSession(req: NextRequest): Promise<{
  isAuthenticated: boolean;
  storeId?: string;
  role?: string;
}> {
  try {
    const sessionToken = req.cookies.get('kds_session')?.value ||
      req.cookies.get('orders_admin_session')?.value ||
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      req.headers.get('x-kds-session');

    if (!sessionToken) {
      return { isAuthenticated: false };
    }

    const tokenHash = hashAdminSessionToken(sessionToken);
    if (!tokenHash) {
      return { isAuthenticated: false };
    }

    // 🛡️ [운영 환경과 개발 환경 인증 저장소 분리 일관 체계]
    let supabase: SupabaseClient | null = null;
    if (process.env.NODE_ENV === 'production') {
      supabase = getProdSupabaseClient();
      if (!supabase) {
        // 운영 인증 저장소가 마련되지 않은 경우 즉시 거부 (임의 계정/우회 불가)
        return { isAuthenticated: false };
      }
    } else {
      supabase = getDevSupabaseClient();
    }

    const { data: session, error: sessErr } = await supabase
      .from('admin_sessions')
      .select('id, store_id, member_id, role, expires_at')
      .eq('session_token_hash', tokenHash)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (sessErr || !session) {
      return { isAuthenticated: false };
    }

    const { data: member, error: memErr } = await supabase
      .from('store_members')
      .select('id, is_active, role')
      .eq('id', session.member_id)
      .eq('store_id', session.store_id)
      .maybeSingle();

    if (memErr || !member || !member.is_active) {
      return { isAuthenticated: false };
    }

    return {
      isAuthenticated: true,
      storeId: session.store_id,
      role: member.role,
    };
  } catch {
    return { isAuthenticated: false };
  }
}

function safeVerifyPasswordHash(password: string, storedHash: string): boolean {
  try {
    if (!password || !storedHash || typeof storedHash !== 'string') return false;
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const salt = parts[0];
    const originalKey = parts[1];
    if (!salt || !originalKey || salt.length < 16 || originalKey.length < 32) return false;

    const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(derivedKey), Buffer.from(originalKey));
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------------------
// [GET] 주문 목록 및 상태 조회
// ------------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('mode') === 'live' ? 'live' : 'demo';
  const data = await getPersistentData(mode);

  // 1. 관리자 세션 검증
  const auth = await verifyAdminSession(req);
  if (auth.isAuthenticated) {
    return NextResponse.json({
      ok: true,
      mode,
      orders: data.orders,
      trashOrders: data.trashOrders || [],
      storeSettings: data.storeSettings,
    });
  }

  // 2. 🛡️ [안건 3번 조건 2 보안 차단] 비인증 요청에서 전화번호 단독 조회 시도는 무조건 403 거부
  if (req.nextUrl.searchParams.has('phone')) {
    return NextResponse.json({
      ok: false,
      error: 'ERR_PHONE_LOOKUP_FORBIDDEN',
      message: '전화번호만으로는 주문 정보를 조회할 수 없습니다. 주문 소유권 인증 토큰이 필요합니다.'
    }, { status: 403 });
  }

  // 3. 비인증(고객) 단건 주문 상태 조회 검증 (order_token 소유권 증명 필수)
  const specificOrderId = req.nextUrl.searchParams.get('id') || req.nextUrl.searchParams.get('order_id');
  if (specificOrderId) {
    const matched = data.orders.find(o => o.id === specificOrderId);
    if (!matched) {
      return NextResponse.json({ ok: false, error: 'ERR_ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 });
    }

    // 🛡️ [주문 소유권 엄격 검증]
    // 요청 헤더(x-order-token)에서 고객 비밀 토큰 추출
    const clientToken = req.headers.get('x-order-token') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');

    // 레거시 주문(token_hash 미보유) 또는 토큰 불일치 시 엄격 거부
    if (!matched.token_hash || !clientToken || !verifyCustomerOrderToken(clientToken, matched.token_hash)) {
      return NextResponse.json({
        ok: false,
        error: 'ERR_UNAUTHORIZED_ORDER',
        message: '주문 소유권 인증에 실패했습니다. 유효한 비밀 토큰이 필요합니다.'
      }, { status: 403 });
    }

    // 🛡️ [개인정보 완전 배제: 최소 상태 정보만 반환 (성명·전화번호·주소 미포함)]
    const minimalStatus = {
      id: matched.id,
      status: matched.status,
      orderType: matched.orderType || 'takeout',
      minutesToAdd: matched.minutesToAdd,
      targetPickupTime: matched.targetPickupTime,
      cancelReason: matched.cancelReason || null,
      timestamp: matched.timestamp,
      createdAt: extractOrderCreatedAtMs(matched),
      isAdditionalOrder: Boolean(matched.isAdditionalOrder),
      combinePackaging: Boolean(matched.combinePackaging),
      parentOrderId: matched.parentOrderId || null,
    };

    return NextResponse.json({
      ok: true,
      mode,
      order: minimalStatus,
      storeSettings: data.storeSettings,
      isGuestView: true,
    });
  }

  // 3. 단건 ID 없는 일반 게스트 조회: 주문 목록은 빈 배열(개인정보 보호) 및 매장 안내 정보만 반환
  return NextResponse.json({
    ok: true,
    mode,
    orders: [],
    storeSettings: data.storeSettings,
    isGuestView: true,
  });
}

// ------------------------------------------------------------------------------
// [POST] 신규 주문 접수 및 관리자 제어 액션
// ------------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  try {
    const mode = req.nextUrl.searchParams.get('mode') === 'live' ? 'live' : 'demo';
    const body = await req.json();

    // 0. 관리자 로그인 검증 및 전용 세션 동기화
    if (body.action === 'admin_login_verify') {
      const storeId = body.store_id || 'store_60gye_youngwol';
      const loginId = body.login_id;
      const password = body.password;

      if (!loginId || !password) {
        return NextResponse.json({ ok: false, error: 'ERR_CREDENTIALS_REQUIRED' }, { status: 400 });
      }

      try {
        let supabase: SupabaseClient | null = null;
        if (process.env.NODE_ENV === 'production') {
          supabase = getProdSupabaseClient();
          if (!supabase) {
            return NextResponse.json({
              ok: false,
              error: 'ERR_PROD_AUTH_STORAGE_NOT_CONFIGURED',
              message: '운영 관리자 인증 저장소가 아직 준비되지 않았습니다.'
            }, { status: 503 });
          }
        } else {
          supabase = getDevSupabaseClient();
        }

        const { data: member } = await supabase
          .from('store_members')
          .select('id, store_id, member_name, login_id, role, password_hash, is_active')
          .eq('store_id', storeId)
          .eq('login_id', String(loginId).trim())
          .maybeSingle();

        const isPasswordValid = member && member.is_active && safeVerifyPasswordHash(password, member.password_hash);
        if (!isPasswordValid || !member) {
          return NextResponse.json({ ok: false, error: 'ERR_INVALID_CREDENTIALS' }, { status: 401 });
        }

        const { sessionToken, sessionTokenHash } = generateAdminSessionToken();
        const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

        await supabase.from('admin_sessions').insert({
          store_id: storeId,
          member_id: member.id,
          session_token_hash: sessionTokenHash,
          role: member.role,
          ip_address: '127.0.0.1',
          expires_at: expiresAt,
        });

        const res = NextResponse.json({
          ok: true,
          message: '주방 관리자로 정상 인증되었습니다.',
          member: { id: member.id, name: member.member_name, role: member.role }
        });

        res.cookies.set('orders_admin_session', sessionToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'strict',
          path: '/',
          maxAge: 12 * 60 * 60,
        });

        return res;
      } catch {
        return NextResponse.json({ ok: false, error: 'ERR_INTERNAL_SERVER_ERROR' }, { status: 500 });
      }
    }

    if (body.action === 'admin_logout') {
      const res = NextResponse.json({ ok: true, message: '로그아웃되었습니다.' });
      res.cookies.set('orders_admin_session', '', { path: '/', maxAge: 0 });
      return res;
    }

    // 관리자 전용 제어 액션 세션 검증
    const adminActions = ['toggle_pause', 'update_settings', 'update_status', 'seed_mock', 'reset_all'];
    if (adminActions.includes(body.action)) {
      const auth = await verifyAdminSession(req);
      if (!auth.isAuthenticated) {
        return NextResponse.json({
          ok: false,
          error: 'ERR_UNAUTHORIZED',
          message: '해당 기능을 실행할 주방 관리자 세션 권한이 없습니다.'
        }, { status: 401 });
      }
    }

    const data = await getPersistentData(mode);
    let currentOrders = [...data.orders];
    let currentSettings = { ...data.storeSettings };

    if (body.action === 'toggle_pause') {
      currentSettings.isPaused = !!body.isPaused;
      if (body.pauseReason !== undefined) currentSettings.pauseReason = body.pauseReason;
      await savePersistentData(mode, currentOrders, currentSettings);
      return NextResponse.json({
        ok: true,
        mode,
        message: currentSettings.isPaused ? '주문이 일시 정지되었습니다.' : '주문 접수가 재개되었습니다.',
        storeSettings: currentSettings
      });
    }

    if (body.action === 'update_settings') {
      if (body.busyLevel) currentSettings.busyLevel = body.busyLevel;
      if (body.customTimes) currentSettings.customTimes = body.customTimes;
      if (body.customNotice !== undefined) currentSettings.customNotice = body.customNotice;
      if (Array.isArray(body.soldOutMenuIds)) currentSettings.soldOutMenuIds = body.soldOutMenuIds;
      await savePersistentData(mode, currentOrders, currentSettings);
      return NextResponse.json({
        ok: true,
        mode,
        message: '매장 설정이 저장되었습니다.',
        storeSettings: currentSettings
      });
    }

    if (body.action === 'update_status') {
      const { id, status, minutesToAdd, rejectReason } = body;
      currentOrders = currentOrders.map(o => {
        if (o.id === id) {
          const updated = { ...o, status };
          if (minutesToAdd) updated.minutesToAdd = minutesToAdd;
          if (rejectReason) updated.rejectReason = rejectReason;
          return updated;
        }
        return o;
      });

      if (body.alsoPauseStore && body.pauseReason) {
        currentSettings.isPaused = true;
        currentSettings.pauseReason = body.pauseReason;
      }

      await savePersistentData(mode, currentOrders, currentSettings);
      return NextResponse.json({ ok: true, mode, orders: currentOrders, storeSettings: currentSettings });
    }

    if (body.action === 'seed_mock') {
      if (mode === 'live') {
        return NextResponse.json({ ok: false, message: '실전 운영 모드에는 시연 데이터를 넣을 수 없습니다.' }, { status: 400 });
      }
      currentOrders = [...INITIAL_MOCK_ORDERS];
      await savePersistentData(mode, currentOrders, currentSettings);
      return NextResponse.json({ ok: true, mode, message: '시연 데이터 105건 충전 완료', orders: currentOrders });
    }

    if (body.action === 'reset_all') {
      if (mode === 'live') {
        // 🛡️ [운영 헌법] 60계치킨 실제 매장 운영 모드에서는 고객 주문 DB 영구 보존 (실제 주문 증발 원천 차단)
        return NextResponse.json({ ok: true, mode, message: '주방 화면 정리가 완료되었습니다. (고객 주문 및 매출 DB 안전 보존)', orders: currentOrders });
      }
      currentOrders = [];
      await savePersistentData(mode, currentOrders, currentSettings);
      return NextResponse.json({ ok: true, mode, message: '주문 목록이 초기화되었습니다.', orders: currentOrders });
    }

    // --------------------------------------------------------------------------
    // [고객 신규 주문 접수 - 동시 요청 멱등성 & 합포장 서버 인터록 적용]
    // --------------------------------------------------------------------------
    if (currentSettings.isPaused) {
      return NextResponse.json({
        ok: false,
        error: currentSettings.pauseReason || '매장 사정으로 인해 현재 주문 접수가 일시 중단되었습니다.'
      }, { status: 403 });
    }

    const clientRequestId = extractIdempotencyKey(body.clientRequestId, req.headers.get('idempotency-key'));
    const lockKey = clientRequestId ? `${mode}:${clientRequestId}` : '';
    const inFlightMap = globalThis.__youngwol_inflight_orders__!;
    const recentReqMap = globalThis.__youngwol_recent_req_ids__!;

    // 오래된 메모리 중복 캐시(30분 초과) 정리
    const nowCleanup = Date.now();
    for (const [k, v] of recentReqMap.entries()) {
      if (nowCleanup - v.at > 30 * 60 * 1000) recentReqMap.delete(k);
    }

    // 🛡️ [안건 3번 조건 1 - 방어 A] 동일 clientRequestId의 동시 진행(In-Flight) 요청 직렬화 차단
    if (lockKey && inFlightMap.has(lockKey)) {
      try {
        const existingOrder = await inFlightMap.get(lockKey);
        return NextResponse.json({
          ok: true,
          duplicate: true,
          mode,
          message: '동일 요청이 이미 처리되었습니다. 중복 주문을 차단했습니다.',
          order: existingOrder ? {
            id: existingOrder.id,
            status: existingOrder.status,
            minutesToAdd: existingOrder.minutesToAdd,
            targetPickupTime: existingOrder.targetPickupTime,
            total: existingOrder.total,
            createdAt: existingOrder.createdAt,
            isAdditionalOrder: Boolean(existingOrder.isAdditionalOrder),
            combinePackaging: Boolean(existingOrder.combinePackaging),
            parentOrderId: existingOrder.parentOrderId || null,
          } : null
        });
      } catch {
        // 선행 요청이 실패한 경우 아래 로직으로 안전하게 재시도 허용
      }
    }

    // 🛡️ [안건 3번 조건 1 - 방어 B] 이미 완료·저장된 동일 clientRequestId 재시도 차단
    if (clientRequestId) {
      const cached = lockKey ? recentReqMap.get(lockKey)?.order : null;
      const persistedDup = cached || currentOrders.find(o => o.clientRequestId && o.clientRequestId === clientRequestId);
      if (persistedDup) {
        return NextResponse.json({
          ok: true,
          duplicate: true,
          mode,
          message: '이미 접수 완료된 주문 요청입니다. 중복 처리를 차단했습니다.',
          order: {
            id: persistedDup.id,
            status: persistedDup.status,
            minutesToAdd: persistedDup.minutesToAdd,
            targetPickupTime: persistedDup.targetPickupTime,
            total: persistedDup.total,
            createdAt: extractOrderCreatedAtMs(persistedDup),
            isAdditionalOrder: Boolean(persistedDup.isAdditionalOrder),
            combinePackaging: Boolean(persistedDup.combinePackaging),
            parentOrderId: persistedDup.parentOrderId || null,
          }
        });
      }
    }

    const createAndPersistOrder = async () => {
      // 동시 저장 경쟁 방지: 직전 메모리/저장소 상태 재확인
      const latestData = await getPersistentData(mode);
      const latestOrders = [...latestData.orders];

      if (clientRequestId) {
        const dupAgain = latestOrders.find(o => o.clientRequestId && o.clientRequestId === clientRequestId);
        if (dupAgain) {
          return { duplicate: true as const, order: dupAgain, orderToken: '' };
        }
      }

      const nowMs = Date.now();
      const createdAt = typeof body.createdAt === 'number' && Number.isFinite(body.createdAt)
        ? body.createdAt
        : nowMs;
      const nextOrderType = body.orderType === 'delivery' ? 'delivery' : 'takeout';
      const nextAddress = nextOrderType === 'delivery' ? String(body.address || '') : '';
      const nextPhoneDigits = normalizePhoneDigits(body.phone);

      const requestedAdditional = Boolean(body.isAdditionalOrder);
      const requestedCombine = Boolean(body.combinePackaging);
      const requestedParentId = typeof body.parentOrderId === 'string'
        ? body.parentOrderId.trim().slice(0, 120)
        : '';

      // 🛡️ [안건 3번 조건 2 & 3] 원주문 소유권 검증 및 수령방식/배달주소 일치 검증
      const parentToken = req.headers.get('x-parent-order-token') || '';
      let matchedParentOrder: any = null;

      if (requestedParentId) {
        const byId = latestOrders.find(o => o.id === requestedParentId && o.status !== 'cancelled');
        if (byId) {
          const tokenOk = Boolean(byId.token_hash && parentToken && verifyCustomerOrderToken(parentToken, byId.token_hash));
          const samePhone = Boolean(nextPhoneDigits && normalizePhoneDigits(byId.phone) === nextPhoneDigits);
          if (tokenOk || samePhone) {
            matchedParentOrder = byId;
          }
        }
      }

      if (!matchedParentOrder && requestedAdditional && nextPhoneDigits) {
        matchedParentOrder = latestOrders.find(o => {
          if (o.status === 'cancelled') return false;
          if (normalizePhoneDigits(o.phone) !== nextPhoneDigits) return false;
          const prevAt = extractOrderCreatedAtMs(o);
          return prevAt > 0 && nowMs - prevAt <= FIFTEEN_MINUTES_MS;
        }) || null;
      }

      // 배달 주소 또는 수령 방식이 다르면 클라이언트가 true를 보내도 강제로 합포장 금지(false)
      const verifiedCombine = Boolean(
        requestedAdditional &&
        requestedCombine &&
        matchedParentOrder &&
        canCombinePackagingWithParent(matchedParentOrder, nextOrderType, nextAddress, createdAt)
      );

      // 🛡️ [암호학적 비밀 토큰 발급 및 해시 영속 보존]
      const { token: orderToken, hash: tokenHash } = generateCustomerOrderToken();

      const newOrder = {
        id: body.id || `order_${nowMs}`,
        name: body.name || '손님',
        phone: body.phone || '',
        orderType: nextOrderType,
        address: nextAddress,
        pickupTime: body.pickupTime || '20분 후',
        targetPickupTime: body.targetPickupTime || '',
        minutesToAdd: body.minutesToAdd || 20,
        paymentMethod: body.paymentMethod || '현장결제',
        requestText: body.requestText || '',
        items: body.items || [],
        subtotal: body.subtotal || 0,
        discount: body.discount || 0,
        deliveryFee: body.deliveryFee || 0,
        usedPoints: body.usedPoints || 0,
        total: body.total || 0,
        timestamp: body.timestamp || new Date().toISOString(),
        createdAt,
        status: 'pending',
        rewardPoints: body.rewardPoints || 0,
        isAdditionalOrder: requestedAdditional,
        combinePackaging: verifiedCombine,
        parentOrderId: requestedAdditional && matchedParentOrder ? matchedParentOrder.id : '',
        clientRequestId: clientRequestId || undefined,
        token_hash: tokenHash // 영속 저장소에 함께 보관되어 서버 재시작 후에도 검증 유지
      };

      const supabase = getOrdersSupabaseClient();
      if (supabase) {
        const dbResult = await insertOrderAtomicallyToSupabase(supabase, mode, newOrder);
        if (lockKey) {
          recentReqMap.set(lockKey, { order: dbResult.order, at: Date.now() });
        }
        return {
          duplicate: dbResult.duplicate,
          order: dbResult.order,
          orderToken: dbResult.duplicate ? '' : orderToken,
        };
      }

      latestOrders.unshift(newOrder);
      await savePersistentData(mode, latestOrders, latestData.storeSettings);
      if (lockKey) {
        recentReqMap.set(lockKey, { order: newOrder, at: Date.now() });
      }
      return { duplicate: false as const, order: newOrder, orderToken };
    };

    let result: { duplicate: boolean; order: any; orderToken: string };
    if (lockKey) {
      const taskPromise = createAndPersistOrder();
      inFlightMap.set(lockKey, taskPromise.then(r => r.order));
      try {
        result = await taskPromise;
      } finally {
        inFlightMap.delete(lockKey);
      }
    } else {
      result = await createAndPersistOrder();
    }

    if (result.duplicate) {
      return NextResponse.json({
        ok: true,
        duplicate: true,
        mode,
        message: '이미 접수된 주문 요청입니다. 중복 처리를 차단했습니다.',
        order: {
          id: result.order.id,
          status: result.order.status,
          minutesToAdd: result.order.minutesToAdd,
          targetPickupTime: result.order.targetPickupTime,
          total: result.order.total,
          createdAt: extractOrderCreatedAtMs(result.order),
          isAdditionalOrder: Boolean(result.order.isAdditionalOrder),
          combinePackaging: Boolean(result.order.combinePackaging),
          parentOrderId: result.order.parentOrderId || null,
        }
      });
    }

    const newOrder = result.order;
    return NextResponse.json({
      ok: true,
      duplicate: false,
      mode,
      message: '주문이 성공적으로 접수되었습니다.',
      order: {
        id: newOrder.id,
        status: newOrder.status,
        minutesToAdd: newOrder.minutesToAdd,
        targetPickupTime: newOrder.targetPickupTime,
        total: newOrder.total,
        createdAt: newOrder.createdAt,
        isAdditionalOrder: Boolean(newOrder.isAdditionalOrder),
        combinePackaging: Boolean(newOrder.combinePackaging),
        parentOrderId: newOrder.parentOrderId || null,
        order_token: result.orderToken // 고객 브라우저에만 1회성 비밀 토큰 전달
      }
    });

  } catch (error: any) {
    console.error('Orders POST error:', error);
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}

// ------------------------------------------------------------------------------
// [PATCH] 주문 상태 변경 및 고객 직접 주문 취소
// ------------------------------------------------------------------------------
export async function PATCH(req: NextRequest) {
  try {
    const mode = req.nextUrl.searchParams.get('mode') === 'live' ? 'live' : 'demo';
    const body = await req.json();
    const data = await getPersistentData(mode);
    let currentOrders = [...data.orders];
    let currentSettings = { ...data.storeSettings };

    const isCustomerCancel = body.status === 'cancelled' &&
      typeof body.cancelReason === 'string' &&
      body.cancelReason.includes('고객');

    // 🛡️ [고객 직접 취소 소유권 검증]
    if (isCustomerCancel) {
      const targetOrder = currentOrders.find(o => o.id === body.id);
      if (!targetOrder) {
        return NextResponse.json({ ok: false, error: 'ERR_ORDER_NOT_FOUND', message: '취소할 주문을 찾을 수 없습니다.' }, { status: 404 });
      }

      // 요청 헤더(x-order-token)에서 고객 비밀 토큰 추출
      const clientToken = req.headers.get('x-order-token') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');

      // 레거시 주문 또는 토큰 불일치 시 엄격 거부
      if (!targetOrder.token_hash || !clientToken || !verifyCustomerOrderToken(clientToken, targetOrder.token_hash)) {
        return NextResponse.json({
          ok: false,
          error: 'ERR_UNAUTHORIZED_CANCEL',
          message: '본인 주문만 취소할 수 있습니다. 유효한 비밀 토큰이 필요합니다.'
        }, { status: 403 });
      }

      if (targetOrder.status === 'cooking' || targetOrder.status === 'done') {
        return NextResponse.json({ ok: false, error: 'ERR_CANNOT_CANCEL', message: '이미 조리 중이거나 완료된 주문은 취소할 수 없습니다.' }, { status: 400 });
      }

      const cancelledOrder = { ...targetOrder, status: 'cancelled', cancelReason: body.cancelReason };
      const supabase = getOrdersSupabaseClient();
      if (supabase) {
        await updateSingleOrderInSupabase(supabase, mode, body.id, cancelledOrder);
      } else {
        currentOrders = currentOrders.map(o => (o.id === body.id ? cancelledOrder : o));
        await savePersistentData(mode, currentOrders, currentSettings);
      }
      return NextResponse.json({ ok: true, mode, message: '고객 주문이 정상적으로 취소되었습니다.' });
    }

    // 🛡️ 주방 관리자 상태 변경은 관리자 세션 검증
    const auth = await verifyAdminSession(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({
        ok: false,
        error: 'ERR_UNAUTHORIZED',
        message: '관리자 권한이 필요한 요청입니다.'
      }, { status: 401 });
    }

    // 🛡️ 30일 안전 복구함(임시 휴지통)에서 주문 즉시 복구
    if (body.action === 'restore' && body.id) {
      const supabaseRestore = getOrdersSupabaseClient();
      if (supabaseRestore) {
        const { data: existingRow, error: fetchErr } = await supabaseRestore
          .from('youngwol_orders')
          .select('id, payload')
          .eq('mode', mode)
          .eq('id', body.id)
          .maybeSingle();
        if (fetchErr) {
          throw new Error(`복구 대상 조회 실패: ${fetchErr.message}`);
        }
        if (!existingRow) {
          return NextResponse.json({ ok: false, error: '복구할 주문을 찾을 수 없습니다.' }, { status: 404 });
        }
        const { removedAt: _ignored, ...cleanPayload } = (existingRow as any).payload || {};
        const { error: restoreErr } = await supabaseRestore
          .from('youngwol_orders')
          .update({
            removed: false,
            payload: cleanPayload,
            updated_at: new Date().toISOString(),
          })
          .eq('mode', mode)
          .eq('id', body.id);
        if (restoreErr) {
          throw new Error(`주문 복구 실패: ${restoreErr.message}`);
        }
        const latest = await getPersistentData(mode);
        return NextResponse.json({
          ok: true,
          mode,
          message: '주문이 30일 안전 복구함에서 정상 복원되었습니다.',
          orders: latest.orders,
          trashOrders: latest.trashOrders || [],
          storeSettings: latest.storeSettings,
        });
      }
    }

    let settingsChanged = false;
    if (body.isStorePaused !== undefined) {
      currentSettings.isPaused = !!body.isStorePaused;
      if (body.pauseReason !== undefined) currentSettings.pauseReason = body.pauseReason;
      settingsChanged = true;
    }

    if (body.busyLevel) { currentSettings.busyLevel = body.busyLevel; settingsChanged = true; }
    if (body.customTimes) { currentSettings.customTimes = body.customTimes; settingsChanged = true; }
    if (body.customNotice !== undefined) { currentSettings.customNotice = body.customNotice; settingsChanged = true; }
    if (Array.isArray(body.soldOutMenuIds)) { currentSettings.soldOutMenuIds = body.soldOutMenuIds; settingsChanged = true; }

    let updatedTargetOrder: any = null;
    if (body.id && body.status) {
      currentOrders = currentOrders.map(o => {
        if (o.id === body.id) {
          const updated = { ...o, status: body.status };
          if (body.cancelReason) updated.cancelReason = body.cancelReason;
          if (body.minutesToAdd) updated.minutesToAdd = body.minutesToAdd;
          updatedTargetOrder = updated;
          return updated;
        }
        return o;
      });
    }

    const supabase = getOrdersSupabaseClient();
    if (supabase) {
      if (updatedTargetOrder) {
        await updateSingleOrderInSupabase(supabase, mode, body.id, updatedTargetOrder);
      }
      if (settingsChanged) {
        await saveStoreSettingsToSupabase(supabase, mode, currentSettings);
      }
    } else {
      await savePersistentData(mode, currentOrders, currentSettings);
    }
    return NextResponse.json({
      ok: true,
      mode,
      orders: currentOrders,
      storeSettings: currentSettings
    });

  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}

// ------------------------------------------------------------------------------
// [DELETE] 주문 영구 삭제 (관리자 전용 기능)
// ------------------------------------------------------------------------------
export async function DELETE(req: NextRequest) {
  try {
    const auth = await verifyAdminSession(req);
    if (!auth.isAuthenticated) {
      return NextResponse.json({
        ok: false,
        error: 'ERR_UNAUTHORIZED',
        message: '주문 삭제는 주방 관리자 세션이 필요합니다.'
      }, { status: 401 });
    }

    const mode = req.nextUrl.searchParams.get('mode') === 'live' ? 'live' : 'demo';
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Order ID is required' }, { status: 400 });
    }

    let bodyOrder: any = null;
    try {
      const text = await req.text();
      if (text) {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && parsed.order) {
          bodyOrder = parsed.order;
        }
      }
    } catch {}

    const supabase = getOrdersSupabaseClient();
    if (supabase) {
      const nowMs = Date.now();
      const { data: existingRow } = await supabase
        .from('youngwol_orders')
        .select('id, payload')
        .eq('mode', mode)
        .eq('id', id)
        .maybeSingle();

      if (existingRow) {
        const nextPayload = { ...((existingRow as any).payload || bodyOrder || { id }), removedAt: nowMs };
        const { error } = await supabase
          .from('youngwol_orders')
          .update({ removed: true, payload: nextPayload, updated_at: new Date().toISOString() })
          .eq('mode', mode)
          .eq('id', id);
        if (error) {
          throw new Error(`수파베이스 주문 삭제 실패: ${error.message}`);
        }
      } else {
        // 전환 이전 Gist 과거 주문 또는 브라우저 모의 주문도 removed: true로 기록해 유령 재등장을 원천 차단하고 30일 복구함에 보관
        const cfg = getModeConfig(mode);
        const legacyOrders = await fetchLegacyGistOrdersCached(mode, cfg.fileName, nowMs);
        const legacyTarget = legacyOrders.find((lo: any) => String(lo?.id || '') === id) || bodyOrder || { id };
        const nextPayload = { ...legacyTarget, id, removedAt: nowMs };
        const { error } = await supabase
          .from('youngwol_orders')
          .upsert({
            id,
            mode,
            client_request_id: legacyTarget.clientRequestId || null,
            created_at_ms: extractOrderCreatedAtMs(legacyTarget) || nowMs,
            removed: true,
            payload: nextPayload,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' });
        if (error) {
          throw new Error(`과거 주문 삭제 기록 실패: ${error.message}`);
        }
      }

      const latest = await getPersistentData(mode);
      return NextResponse.json({
        ok: true,
        mode,
        message: '30일 안전 복구함(임시 휴지통)으로 이동되었습니다.',
        orders: latest.orders,
        trashOrders: latest.trashOrders || [],
      });
    }

    const data = await getPersistentData(mode);
    const updated = data.orders.filter(o => o.id !== id);
    await savePersistentData(mode, updated, data.storeSettings);

    return NextResponse.json({
      ok: true,
      mode,
      message: '주문이 영구 삭제되었습니다.',
      orders: updated
    });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
