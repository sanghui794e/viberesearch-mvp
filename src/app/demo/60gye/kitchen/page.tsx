'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  getBoostedAudioDestination,
  playBoostedAudioElement,
} from '@/lib/kitchen-audio';
import {
  filterKdsDisplayOrders,
  filterAnalyticsOrdersByPeriod,
  buildCrmCustomerList,
  normalizePhoneDigits,
  filterRecoverableTrashOrders,
  getTrashRemainingDays,
  type TrashOrderLike,
} from '@/lib/kitchen-automation';
// Live store mode: clean
import { 
  Sparkles,
  Printer, Check, X, ShieldCheck, HelpCircle, Volume2, 
  Clock, ShoppingBag, MapPin, Phone, AlertCircle, ArrowLeft, RefreshCw,
  PauseCircle, Play, AlertTriangle, BarChart3, Users, Settings, Search,
  Download, ChevronRight, Calendar, DollarSign, CheckCircle2, Wine,
  TrendingUp, CheckSquare, Square,
  Lock, LogOut, KeyRound, Loader2
} from 'lucide-react';

interface OrderItem {
  name: string;
  type: string;
  price: number;
  quantity: number;
  isCustom?: boolean;
  customDetails?: string;
}

interface Order {
  id: string;
  name: string;
  phone: string;
  orderType: 'takeout' | 'delivery';
  address?: string;
  pickupTime?: string;
  targetPickupTime?: string;
  minutesToAdd?: number;
  paymentMethod: string;
  requestText?: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  usedPoints?: number;
  total: number;
  timestamp: string;
  status: 'pending' | 'accepted' | 'cooking' | 'done' | 'cancelled';
  cancelReason?: string;
  rewardPoints?: number;
  createdAt?: number;
  isAdditionalOrder?: boolean;
  combinePackaging?: boolean;
  parentOrderId?: string;
  clientRequestId?: string;
}

const KDS_FIFTEEN_MIN_MS = 15 * 60 * 1000;
const normalizeKdsPhone = (p?: string) => String(p || '').replace(/\D/g, '');
const normalizeKdsAddr = (a?: string) => String(a || '').replace(/\s+/g, ' ').trim().toLowerCase();
const getKdsOrderCreatedMs = (o?: Order): number => {
  if (!o) return 0;
  if (typeof o.createdAt === 'number' && Number.isFinite(o.createdAt)) return o.createdAt;
  const m = String(o.id || '').match(/(?:ord-|order_)(\d{13})/);
  return m ? Number(m[1]) || 0 : 0;
};
const canKdsOrdersCombine = (parent: Order, child: Order): boolean => {
  if (!parent || !child || parent.id === child.id || parent.status === 'cancelled' || child.status === 'cancelled') return false;
  if (parent.orderType !== child.orderType) return false;
  if (child.orderType === 'delivery') {
    const a1 = normalizeKdsAddr(parent.address);
    const a2 = normalizeKdsAddr(child.address);
    if (!a1 || !a2 || a1 !== a2) return false;
  }
  const pMs = getKdsOrderCreatedMs(parent);
  const cMs = getKdsOrderCreatedMs(child);
  if (pMs > 0 && cMs > 0 && Math.abs(cMs - pMs) > KDS_FIFTEEN_MIN_MS) return false;
  return true;
};
const findKdsCombineParent = (order: Order, allOrders: Order[]): Order | null => {
  if (order.status === 'cancelled') return null;
  if (order.isAdditionalOrder && order.combinePackaging === false) return null;
  if (order.parentOrderId) {
    const explicit = allOrders.find(o => o.id === order.parentOrderId);
    if (explicit && canKdsOrdersCombine(explicit, order)) return explicit;
    if (order.combinePackaging) return explicit || null;
  }
  const phoneDigits = normalizeKdsPhone(order.phone);
  if (!phoneDigits) return null;
  const orderMs = getKdsOrderCreatedMs(order);
  return allOrders.find(o => {
    if (o.id === order.id || o.status === 'cancelled') return false;
    if (normalizeKdsPhone(o.phone) !== phoneDigits) return false;
    if (!canKdsOrdersCombine(o, order)) return false;
    const oMs = getKdsOrderCreatedMs(o);
    if (orderMs > 0 && oMs > 0 && oMs > orderMs) return false;
    return true;
  }) || null;
};

export interface BusyConfig {
  takeoutMin: number;
  deliveryMin: number;
}

export interface MenuItemRef {
  id: string;
  name: string;
  category: string;
  parts?: string[];
}

const ALL_MENU_ITEMS: MenuItemRef[] = [
  { id: 'ccc_gold', name: '크크크골드', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'chamji_mara', name: '참지마라치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'ccc', name: '크크크치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'crang', name: '크랑이치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'horang', name: '호랑이치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'gochu', name: '고추치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'ganji', name: '간지치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'fry', name: '후라이드치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'yangnyeom', name: '옛날양념치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'more_gochu', name: '더매운고추치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'hahahat', name: '하하핫치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'puhahat', name: '푸하핫치킨', category: '치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'zuran', name: '쯔란콤보 / 순살', category: '치킨', parts: ['순살', '윙봉', '콤보'] },
  { id: 'half_custom', name: '내 맘대로 반반치킨', category: '반반치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'half_fry_yang', name: '후라이드 반 + 양념 반', category: '반반치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'ccc_crang_half', name: '크크크 반 + 크랑이 반', category: '반반치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'ccc_gold_half', name: '크크크 반 + 크크크 골드 반', category: '반반치킨', parts: ['뼈', '순살', '윙봉', '콤보'] },
  { id: 'set_cheeseball', name: '치즈볼엔 순살', category: '순살세트' },
  { id: 'set_menbosha', name: '멘보샤엔 순살', category: '순살세트' },
  { id: 'set_tteokbokki', name: '떡볶이엔 순살', category: '순살세트' },
  { id: 'part_ccc_gold_wing', name: '크크크 골드 (윙)', category: '부분육' },
  { id: 'part_ccc_gold_bong', name: '크크크 골드 (봉)', category: '부분육' },
  { id: 'part_ccc_gold_leg', name: '크크크 골드 (다리)', category: '부분육' },
  { id: 'part_wing15', name: '윙만 15조각', category: '부분육' },
  { id: 'part_bong15', name: '봉만 15조각', category: '부분육' },
  { id: 'part_leg12', name: '다리 12조각', category: '부분육' },
  { id: 'side_mini_cheeseball', name: '미니 쫀득볼', category: '사이드' },
  { id: 'side_wedge', name: '웨지감자', category: '사이드' },
  { id: 'side_horang_wedge', name: '호랑이 웨지감자', category: '사이드' },
  { id: 'side_cheese_stick', name: '치즈스틱', category: '사이드' },
  { id: 'side_dumpling', name: '튀김만두', category: '사이드' },
  { id: 'side_cheeseball', name: '쫀득 치즈볼', category: '사이드' },
  { id: 'side_tteokbokki', name: '떡볶이', category: '사이드' },
  { id: 'side_jjondog', name: '쫀도그', category: '사이드' },
  { id: 'side_horang_jjondog', name: '호랑이 쫀도그', category: '사이드' },
  { id: 'side_horang_cheeseball', name: '호랑이 치즈볼', category: '사이드' },
  { id: 'side_potato_cheesestick', name: '포테이토 치즈스틱', category: '사이드' },
  { id: 'side_menbosha', name: '멘보샤', category: '사이드' },
  { id: 'side_gizzard', name: '근위튀김 (똥집튀김)', category: '사이드' },
  { id: 'side_spicy_gizzard', name: '아매워 근위튀김', category: '사이드' },
  { id: 'side_yang_gizzard', name: '양념 근위튀김', category: '사이드' },
  { id: 'drink_coke_500', name: '코카콜라 500ml', category: '음료' },
  { id: 'drink_coke_125', name: '코카콜라 1.25L', category: '음료' },
  { id: 'drink_sprite_500', name: '스프라이트 500ml', category: '음료' },
  { id: 'drink_sprite_15', name: '스프라이트 1.5L', category: '음료' },
  { id: 'alcohol_draft_1000', name: '생맥주 1000cc', category: '주류' },
  { id: 'alcohol_chamisul', name: '참이슬', category: '주류' },
  { id: 'alcohol_chumchurum', name: '처음처럼', category: '주류' },
  { id: 'alcohol_jinro', name: '진로이즈백', category: '주류' },
  { id: 'alcohol_saero', name: '새로', category: '주류' },
  { id: 'alcohol_cass', name: '카스 (병맥주)', category: '주류' },
  { id: 'alcohol_terra', name: '테라 (병맥주)', category: '주류' },
];

const isAlcoholItem = (name: string): boolean => {
  const n = (name || '').toLowerCase();
  return ['생맥주', '소주', '참이슬', '처음처럼', '진로', '새로', '카스', '테라', '맥주', '주류'].some(k => n.includes(k));
};

export default function KitchenDashboardPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'pending' | 'cooking' | 'done' | 'cancelled'>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [soundType, setSoundType] = useState<'baemin' | 'bell' | 'siren' | 'fanfare' | 'voice'>('voice');
  const [volume, setVolume] = useState<number>(0.8);
  const [repeatPendingAlert, setRepeatPendingAlert] = useState<boolean>(true);
  const [isAudioUnlocked, setIsAudioUnlocked] = useState<boolean>(false);
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<Order | null>(null);
  const [activeGuideTab, setActiveGuideTab] = useState<'kds' | 'bluetooth' | 'silent'>('kds');
  // 전광판 화면에서 지운(삭제한) 주문 ID 목록 (부활 방지 블랙리스트)
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  // 새로고침 수동 실행 상태 (idle: 대기, loading: 조회 중, success: 동기화 완료, error: 오류)
  const [refreshState, setRefreshState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [refreshErrorMsg, setRefreshErrorMsg] = useState<string>('');

  // 🍗 매장 운영 실시간 제어 상태 (고객 자사몰 실시간 연동)
  const [isSoldOut, setIsSoldOut] = useState<boolean>(false);
  const [isTempHoliday, setIsTempHoliday] = useState<boolean>(false);
  const [forceOpenTuesday, setForceOpenTuesday] = useState<boolean>(false);
  const [waitTime, setWaitTime] = useState<string>('약 25분');

  const syncControlStates = () => {
    if (typeof window !== 'undefined') {
      try {
        setIsSoldOut(localStorage.getItem('60gye_sold_out') === 'true');
        setIsTempHoliday(localStorage.getItem('60gye_temp_holiday') === 'true');
        setForceOpenTuesday(localStorage.getItem('60gye_force_open_tuesday') === 'true');
        setWaitTime(localStorage.getItem('60gye_wait_time') || '약 25분');
      } catch (e) {}
    }
  };

  const toggleSoldOut = () => {
    const next = !isSoldOut;
    setIsSoldOut(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('60gye_sold_out', next.toString());
      window.dispatchEvent(new Event('storage'));
    }
  };

  const toggleTempHoliday = () => {
    const next = !isTempHoliday;
    setIsTempHoliday(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('60gye_temp_holiday', next.toString());
      window.dispatchEvent(new Event('storage'));
    }
  };

  const toggleForceTuesday = () => {
    const next = !forceOpenTuesday;
    setForceOpenTuesday(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('60gye_force_open_tuesday', next.toString());
      window.dispatchEvent(new Event('storage'));
    }
  };

  const updateWaitTime = (val: string) => {
    setWaitTime(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('60gye_wait_time', val);
      window.dispatchEvent(new Event('storage'));
    }
  };

  // 🛡️ [주방 관리자 보안 인증 상태]
  // 개발용과 운영용 인증 경로 분리 원칙:
  // 개발 환경(NODE_ENV !== 'production')에서는 격리된 /api/dev/kitchen/auth를 호출하며,
  // 운영 환경(NODE_ENV === 'production')에서는 운영 전용 /api/kitchen/auth 경로를 호출하도록 분리합니다.
  const kitchenAuthUrl = process.env.NODE_ENV === 'production'
    ? '/api/kitchen/auth'
    : '/api/dev/kitchen/auth';

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [loginId, setLoginId] = useState<string>(process.env.NODE_ENV === 'production' ? '' : 'dev_kitchen_admin');
  const [password, setPassword] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [isSubmittingLogin, setIsSubmittingLogin] = useState<boolean>(false);
  const [adminMember, setAdminMember] = useState<{ id?: string; name?: string; role?: string } | null>(null);

  // 세션 유효성 검증 함수 (서버 측 관리자 세션 확인)
  const checkAuth = async () => {
    try {
      const res = await fetch(kitchenAuthUrl, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.isAuthenticated) {
          setIsAuthenticated(true);
          setIsAuthChecking(false);
          return true;
        }
      }
    } catch {}
    setIsAuthenticated(false);
    setIsAuthChecking(false);
    return false;
  };

  // 주방 관리자 로그인 실행
  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!password.trim()) {
      setAuthError('관리자 비밀번호를 입력해 주세요.');
      return;
    }
    setIsSubmittingLogin(true);
    setAuthError('');

    try {
      // 1. 환경별 분리된 주방 인증 API(kitchenAuthUrl)로 검증
      const res = await fetch(kitchenAuthUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          store_id: 'store_60gye_youngwol',
          login_id: loginId.trim(),
          password: password.trim()
        })
      });

      const data = await res.json();
      if (res.ok && data.ok) {
        // 2. /api/orders 전역 세션 동기화 (쿠키 설정)
        try {
          await fetch('/api/orders?mode=live', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'admin_login_verify',
              store_id: 'store_60gye_youngwol',
              login_id: loginId.trim(),
              password: password.trim()
            })
          });
        } catch {}

        setIsAuthenticated(true);
        setAdminMember(data.member || { name: '주방 매니저', role: 'manager' });
        setPassword('');
        setAuthError('');
        loadOrders();
      } else {
        if (data.error === 'ERR_ACCOUNT_LOCKED') {
          setAuthError(data.message || '로그인 실패 횟수 초과로 계정이 일시 잠금되었습니다.');
        } else if (data.error === 'ERR_PROD_AUTH_STORAGE_NOT_CONFIGURED') {
          setAuthError(data.message || '운영 관리자 인증 저장소가 아직 준비되지 않았습니다.');
        } else {
          setAuthError(data.message || '아이디 또는 비밀번호가 일치하지 않습니다.');
        }
      }
    } catch {
      setAuthError('서버 연결 중 오류가 발생했습니다. 네트워크 상태를 확인하세요.');
    } finally {
      setIsSubmittingLogin(false);
    }
  };

  // 주방 관리자 로그아웃
  const handleLogout = async () => {
    try {
      await fetch(kitchenAuthUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout', store_id: 'store_60gye_youngwol' })
      });
      await fetch('/api/orders?mode=live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'admin_logout' })
      });
    } catch {}
    setIsAuthenticated(false);
    setAdminMember(null);
    setOrders([]);
  };

  // 거절 사유 모달 상태
  const [rejectModalOrder, setRejectModalOrder] = useState<Order | null>(null);
  const [selectedRejectReason, setSelectedRejectReason] = useState<string>('🍗 재료 소진 / 품절');
  const [customRejectReason, setCustomRejectReason] = useState<string>('');
  const [alsoPauseStoreOnReject, setAlsoPauseStoreOnReject] = useState<boolean>(false);

  // 매장 주문 일시정지 (품절 접수 중단) 상태
  const [isStorePaused, setIsStorePaused] = useState<boolean>(false);
  const [pauseModalOpen, setPauseModalOpen] = useState<boolean>(false);
  const [pauseReasonInput, setPauseReasonInput] = useState<string>('매장 주문 폭주로 인해 잠시 주문 접수를 일시 정지합니다.');

  // 피크타임 및 매장 맞춤 설정 상태
  const [busyLevel, setBusyLevel] = useState<'normal' | 'busy' | 'peak'>('normal');
  const [customTimes, setCustomTimes] = useState<{
    normal: BusyConfig;
    busy: BusyConfig;
    peak: BusyConfig;
  }>({
    normal: { takeoutMin: 20, deliveryMin: 40 },
    busy: { takeoutMin: 35, deliveryMin: 50 },
    peak: { takeoutMin: 50, deliveryMin: 65 },
  });
  const [customNotice, setCustomNotice] = useState<string>('');
  const [soldOutMenuIds, setSoldOutMenuIds] = useState<string[]>([]);

  // 매장 설정 모달 및 편집용 임시 상태
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [settingsModalTab, setSettingsModalTab] = useState<'time' | 'notice' | 'soldout' | 'sound'>('time');
  const [tempCustomTimes, setTempCustomTimes] = useState<{
    normal: BusyConfig;
    busy: BusyConfig;
    peak: BusyConfig;
  }>({
    normal: { takeoutMin: 20, deliveryMin: 40 },
    busy: { takeoutMin: 35, deliveryMin: 50 },
    peak: { takeoutMin: 50, deliveryMin: 65 },
  });
  const [tempCustomNotice, setTempCustomNotice] = useState<string>('');
  const [tempSoldOutMenuIds, setTempSoldOutMenuIds] = useState<string[]>([]);
  const [soldOutCategoryFilter, setSoldOutCategoryFilter] = useState<string>('all');
  const [settingsSaveSuccess, setSettingsSaveSuccess] = useState<boolean>(false);

  // 상단 메인 탭 (전광판 / 매출 통계 / 고객 장부)
  const [activeMainTab, setActiveMainTab] = useState<'orders' | 'analytics' | 'crm'>('orders');
  const [analyticsPeriod, setAnalyticsPeriod] = useState<'today' | 'month' | 'year' | 'all'>('today');
  const [crmSearchQuery, setCrmSearchQuery] = useState<string>('');
  const [selectedCrmCustomer, setSelectedCrmCustomer] = useState<{ name: string; phone: string } | null>(null);
  const [trashOrders, setTrashOrders] = useState<(Order & TrashOrderLike)[]>([]);
  const [showTrashModal, setShowTrashModal] = useState<boolean>(false);
  const [isTrashBusy, setIsTrashBusy] = useState<boolean>(false);

  // 서버에 매장 설정 실시간 업데이트
  const updateStoreSettingsOnServer = async (partialSettings: any) => {
    try {
      const res = await fetch('/api/orders?mode=live', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partialSettings),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.storeSettings) {
          if (data.storeSettings.busyLevel) setBusyLevel(data.storeSettings.busyLevel);
          if (data.storeSettings.customTimes) {
            setCustomTimes(data.storeSettings.customTimes);
            setTempCustomTimes(data.storeSettings.customTimes);
          }
          if (data.storeSettings.customNotice !== undefined) {
            setCustomNotice(data.storeSettings.customNotice);
            setTempCustomNotice(data.storeSettings.customNotice);
          }
          if (Array.isArray(data.storeSettings.soldOutMenuIds)) {
            setSoldOutMenuIds(data.storeSettings.soldOutMenuIds);
            setTempSoldOutMenuIds(data.storeSettings.soldOutMenuIds);
          }
        }
        return true;
      }
    } catch (err) {
      console.error('Update store settings error:', err);
    }
    return false;
  };

  const prevOrderCountRef = useRef<number>(0);
  const prevOrdersRef = useRef<Order[]>([]);
  const isInitialLoadRef = useRef<boolean>(true);

  // 고객 주문 취소 감지 시 음성 낭독 (경보음 없이 차분하게 "주문이 취소되었습니다."만 방송)
  const playOrderCancelledVoice = () => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance('주문이 취소되었습니다.');
        utter.lang = 'ko-KR';
        utter.volume = Math.min(1, volume * 1.3);
        utter.rate = 1.0;
        utter.pitch = 1.0;
        window.speechSynthesis.speak(utter);
      }
    } catch (e) {
      console.warn('Voice cancel announce error:', e);
    }
  };

  // 로컬 저장소에서 지운 주문 ID 목록 불러오기
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedDismissed = localStorage.getItem('youngwol_live_dismissed_orders');
        if (savedDismissed) {
          const parsed = JSON.parse(savedDismissed);
          if (Array.isArray(parsed)) setDismissedIds(parsed);
        }
      } catch (e) {}
    }
  }, []);

  // 취소된 주문 카드를 주방 전광판 및 서버에서 즉시 영구 제거 (부활 원천 차단)
  const dismissOrder = async (orderId: string) => {
    // 1. 화면 상태에서 즉시 제거
    const updated = orders.filter(o => o.id !== orderId);
    setOrders(updated);

    // 2. 브라우저 블랙리스트에 등록하여 1.5초 서버 폴링 시에도 절대 재등장하지 못하도록 차단
    const nextDismissed = Array.from(new Set([...dismissedIds, orderId]));
    setDismissedIds(nextDismissed);
    if (typeof window !== 'undefined') {
      localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(nextDismissed));
      localStorage.setItem('youngwol_live_orders', JSON.stringify(updated));
      try {
        const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
        const filteredM = storedM.filter((m: Order) => m.id !== orderId);
        localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(filteredM));
      } catch (e) {}
      window.dispatchEvent(new Event('storage'));
    }

    // 3. 중앙 클라우드 영구 저장소(Gist)에서도 DELETE API 호출로 영구 삭제
    try {
      await fetch(`/api/orders?mode=live&id=${orderId}`, { method: 'DELETE' });
    } catch (e) {
      console.log('Dismiss order server DELETE error:', e);
    }
  };

  // 🛡️ 고객 장부(CRM) 개별 시험/가상 주문 삭제 (30일 안전 복구함 이동)
  const handleDeleteSingleOrder = async (orderId: string, customerName?: string) => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (typeof window !== 'undefined') {
      const ok = window.confirm(
        `${customerName ? `[${customerName}] ` : ''}주문(#${orderId.slice(-6)})을 삭제하시겠습니까?\n삭제된 주문은 30일 안전 복구함(임시 휴지통)에 30일간 보관되며 언제든 복구할 수 있습니다.`
      );
      if (!ok) return;
    }
    setIsTrashBusy(true);
    try {
      const res = await fetch(`/api/orders?mode=live&id=${encodeURIComponent(orderId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: targetOrder || { id: orderId } }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (typeof window !== 'undefined') {
          window.alert(`주문 삭제 중 오류가 발생했습니다: ${json.message || json.error || res.status}`);
        }
        return;
      }

      const nextDismissed = Array.from(new Set([...dismissedIds, orderId]));
      setDismissedIds(nextDismissed);
      if (typeof window !== 'undefined') {
        localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(nextDismissed));
        try {
          const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
          const filteredM = storedM.filter((m: Order) => m.id !== orderId);
          localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(filteredM));
        } catch {}
      }

      if (Array.isArray(json.orders)) {
        const nextOrders = json.orders.filter((o: Order) => !nextDismissed.includes(o.id));
        setOrders(nextOrders);
        if (typeof window !== 'undefined') {
          localStorage.setItem('youngwol_live_orders', JSON.stringify(nextOrders));
        }
      } else {
        setOrders(prev => prev.filter(o => o.id !== orderId));
      }
      if (Array.isArray(json.trashOrders)) {
        setTrashOrders(filterRecoverableTrashOrders(json.trashOrders));
      }
    } catch (e) {
      console.error('Delete single order error:', e);
    } finally {
      setIsTrashBusy(false);
    }
  };

  // 🛡️ 고객 장부(CRM) 내 특정 고객('시험중' 등)의 주문 일괄 삭제 (30일 안전 복구함 이동)
  const handleDeleteCustomerOrders = async (customerName: string, customerOrders: Order[]) => {
    if (!customerOrders.length) return;
    if (typeof window !== 'undefined') {
      const ok = window.confirm(
        `[${customerName}] 고객의 주문 ${customerOrders.length}건을 모두 삭제하시겠습니까?\n실수로 지우더라도 30일 안전 복구함에서 30일 이내 언제든 복구할 수 있습니다.`
      );
      if (!ok) return;
    }
    setIsTrashBusy(true);
    try {
      let latestOrders: Order[] | null = null;
      let latestTrash: any[] | null = null;
      const deletedIds: string[] = [];
      for (const ord of customerOrders) {
        const res = await fetch(`/api/orders?mode=live&id=${encodeURIComponent(ord.id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order: ord }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          if (typeof window !== 'undefined') {
            window.alert(`주문(#${ord.id.slice(-6)}) 삭제 실패: ${json.message || json.error || res.status}`);
          }
          continue;
        }
        deletedIds.push(ord.id);
        if (Array.isArray(json.orders)) latestOrders = json.orders;
        if (Array.isArray(json.trashOrders)) latestTrash = json.trashOrders;
      }

      if (deletedIds.length > 0) {
        const deletedSet = new Set(deletedIds);
        const nextDismissed = Array.from(new Set([...dismissedIds, ...deletedIds]));
        setDismissedIds(nextDismissed);
        if (typeof window !== 'undefined') {
          localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(nextDismissed));
          try {
            const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
            const filteredM = storedM.filter((m: Order) => !deletedSet.has(m.id));
            localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(filteredM));
          } catch {}
        }
        if (latestOrders) {
          const nextOrders = latestOrders.filter(o => !nextDismissed.includes(o.id));
          setOrders(nextOrders);
          if (typeof window !== 'undefined') {
            localStorage.setItem('youngwol_live_orders', JSON.stringify(nextOrders));
          }
        } else {
          setOrders(prev => prev.filter(o => !deletedSet.has(o.id)));
        }
      }
      if (latestTrash) {
        setTrashOrders(filterRecoverableTrashOrders(latestTrash));
      }
    } catch (e) {
      console.error('Delete customer orders error:', e);
    } finally {
      setIsTrashBusy(false);
    }
  };

  // ♻️ 30일 안전 복구함에서 실수 삭제 주문 즉시 복원
  const handleRestoreOrder = async (orderId: string) => {
    setIsTrashBusy(true);
    try {
      const res = await fetch('/api/orders?mode=live', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: orderId, action: 'restore' }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        const nextDismissed = dismissedIds.filter(id => id !== orderId);
        setDismissedIds(nextDismissed);
        if (typeof window !== 'undefined') {
          localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(nextDismissed));
        }
        if (Array.isArray(json.orders)) {
          setOrders(json.orders.filter((o: Order) => !nextDismissed.includes(o.id)));
        }
        if (Array.isArray(json.trashOrders)) {
          setTrashOrders(filterRecoverableTrashOrders(json.trashOrders));
        } else {
          setTrashOrders(prev => prev.filter(t => t.id !== orderId));
        }
      }
    } catch (e) {
      console.error('Restore order error:', e);
    } finally {
      setIsTrashBusy(false);
    }
  };

  // 중앙 서버 실시간 주문 Polling 및 동기화 (관리자 인증 시에만 수행)
  const loadOrders = async (): Promise<boolean> => {
    try {
      const res = await fetch(`/api/orders?mode=live&t=${Date.now()}`, { cache: 'no-store' });
      
      // 세션 만료 감지 시 화면 재잠금 (지침 3 준수)
      if (res.status === 401) {
        setIsAuthenticated(false);
        setOrders([]);
        return false;
      }

      if (res.ok) {
        const json = await res.json();

        // 비인증 게스트 뷰로 내려왔을 경우 세션 확인
        if (json.isGuestView) {
          setIsAuthenticated(false);
          setOrders([]);
          return false;
        }

        if (json.ok) {
          if (Array.isArray(json.trashOrders)) {
            setTrashOrders(filterRecoverableTrashOrders(json.trashOrders));
          }
          if (Array.isArray(json.orders)) {
            const serverOrders: Order[] = json.orders;
            
            // 신규 주문 또는 취소 감지 시 알림음 재생
            if (!isInitialLoadRef.current) {
              const newlyCancelled = prevOrdersRef.current.length > 0 && serverOrders.find(so => 
                so.status === 'cancelled' && 
                prevOrdersRef.current.some(po => po.id === so.id && po.status !== 'cancelled')
              );
              if (newlyCancelled) {
                playOrderCancelledVoice();
              } else {
                const prevIds = new Set(prevOrdersRef.current.map(po => po.id));
                const newlyAdded = serverOrders.filter(so => !prevIds.has(so.id) && so.status !== 'cancelled');
                if (newlyAdded.length > 0 && soundEnabled) {
                  const hasCombineAdditional = newlyAdded.some(no =>
                    no.combinePackaging === true || Boolean(findKdsCombineParent(no, serverOrders))
                  );
                  if (hasCombineAdditional) {
                    playAdditionalOrderVoice(volume);
                  } else {
                    playAlertSound();
                  }
                }
              }
            } else {
              // 🛡️ 새로고침 직후에도 미승인 대기 주문이 있으면 놓치지 않도록 소리 울림
              const hasPendingOnLoad = serverOrders.some(o => o.status === 'pending');
              if (hasPendingOnLoad && soundEnabled && prevOrderCountRef.current === 0) {
                setTimeout(() => {
                  if (soundEnabled) playAlertSound();
                }, 500);
              }
            }
            prevOrdersRef.current = serverOrders;
            prevOrderCountRef.current = serverOrders.length;
            isInitialLoadRef.current = false;

            // 지운 주문(dismissed)은 서버에서 내려오더라도 화면 표시 및 저장에서 제외
            let currentDismissed: string[] = dismissedIds;
            if (typeof window !== 'undefined') {
              try {
                const storedD = localStorage.getItem('youngwol_live_dismissed_orders');
                if (storedD) currentDismissed = JSON.parse(storedD);
              } catch (e) {}
            }
            const activeOrders = serverOrders.filter(o => !currentDismissed.includes(o.id));

            // 🧪 [모의 주문 증발 방지] 1.5초 폴링 시에도 모의 시험 주문 카드가 사라지지 않도록 합산 보존
            let mockOrders: Order[] = [];
            if (typeof window !== 'undefined') {
              try {
                const storedM = localStorage.getItem('youngwol_mock_test_orders');
                if (storedM) mockOrders = JSON.parse(storedM);
              } catch (e) {}
            }
            const activeMocks = mockOrders.filter(m => !currentDismissed.includes(m.id));

            const finalOrders = [
              ...activeMocks,
              ...activeOrders.filter(ao => !activeMocks.some(mo => mo.id === ao.id))
            ];
            setOrders(finalOrders);
            if (typeof window !== 'undefined') {
              localStorage.setItem('youngwol_live_orders', JSON.stringify(finalOrders));
            }
          }
          if (json.storeSettings) {
            setIsStorePaused(!!json.storeSettings.isPaused);
            if (json.storeSettings.pauseReason) setPauseReasonInput(json.storeSettings.pauseReason);
            if (json.storeSettings.busyLevel) setBusyLevel(json.storeSettings.busyLevel);
            if (json.storeSettings.customTimes) {
              setCustomTimes(json.storeSettings.customTimes);
            }
            if (json.storeSettings.customNotice !== undefined) {
              setCustomNotice(json.storeSettings.customNotice);
            }
            if (Array.isArray(json.storeSettings.soldOutMenuIds)) {
              setSoldOutMenuIds(json.storeSettings.soldOutMenuIds);
            }
          }
          return true;
        }
      }
      return false;
    } catch (e) {
      console.warn('Central orders fetch error:', e);
      return false;
    }
  };

  // 수동 새로고침 버튼 핸들러 (실제 서버 응답 성공/실패와 상태 동기화)
  const handleManualRefresh = async () => {
    if (refreshState === 'loading') return;
    setRefreshState('loading');
    setRefreshErrorMsg('');
    try {
      const isSuccess = await loadOrders();
      if (isSuccess) {
        setRefreshState('success');
        setTimeout(() => setRefreshState('idle'), 1500);
      } else {
        setRefreshState('error');
        setRefreshErrorMsg('조회 실패');
        setTimeout(() => setRefreshState('idle'), 3000);
      }
    } catch (err: any) {
      setRefreshState('error');
      setRefreshErrorMsg(err?.message || '통신 오류');
      setTimeout(() => setRefreshState('idle'), 3000);
    }
  };

  // 마운트 시 인증 검사 및 폴링 설정
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    const initAuthAndOrders = async () => {
      syncControlStates();
      const isAuthed = await checkAuth();
      if (isAuthed) {
        loadOrders();
      }
    };

    initAuthAndOrders();

    const handleStorageChange = () => {
      syncControlStates();
      if (isAuthenticated) {
        loadOrders();
      }
    };

    window.addEventListener('storage', handleStorageChange);

    // 인증된 상태에서만 1.5초마다 중앙 서버에서 최신 주문 내역 실시간 동기화
    if (isAuthenticated) {
      interval = setInterval(loadOrders, 1500);
    }

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      if (interval) clearInterval(interval);
    };
  }, [soundEnabled, isAuthenticated]);

  // 브라우저 한국어 음성 엔진 사전 준비 (Chrome voiceschanged 이벤트 연동)
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const onVoicesChanged = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
      return () => {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
      };
    }
  }, []);

  // 로컬 저장소에서 사운드 설정 불러오기 (한국어 음성 안내 기본 보장)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedType = localStorage.getItem('youngwol_kitchen_sound_type');
        if (savedType && ['baemin', 'bell', 'siren', 'fanfare', 'voice'].includes(savedType)) {
          // 🛡️ 과거 캐시로 'baemin'이 남아있으면 대표님 헌법에 따라 'voice'(한국어 음성)로 강제 승격
          if (savedType === 'baemin') {
            setSoundType('voice');
            localStorage.setItem('youngwol_kitchen_sound_type', 'voice');
          } else {
            setSoundType(savedType as any);
          }
        } else {
          setSoundType('voice');
          localStorage.setItem('youngwol_kitchen_sound_type', 'voice');
        }
        const savedVol = localStorage.getItem('youngwol_kitchen_sound_volume');
        if (savedVol) {
          const v = parseFloat(savedVol);
          if (!isNaN(v) && v >= 0 && v <= 1) setVolume(v);
        }
        const savedRepeat = localStorage.getItem('youngwol_kitchen_repeat_alert');
        if (savedRepeat !== null) {
          setRepeatPendingAlert(savedRepeat === 'true');
        }
      } catch (e) {}
    }
  }, []);

  // 🛡️ [영구 오디오 엔진] 브라우저 백그라운드 소리 차단 방지용 싱글톤 AudioContext 참조
  const audioCtxRef = useRef<AudioContext | null>(null);

  const getOrCreateAudioContext = (): AudioContext | null => {
    try {
      if (typeof window === 'undefined') return null;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  // 브라우저 오디오 잠금 해제 헬퍼 (첫 클릭 시 자동 활성화)
  const unlockAudioContext = () => {
    try {
      const ctx = getOrCreateAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          ctx.resume().then(() => {
            setIsAudioUnlocked(true);
          }).catch(() => {});
        } else {
          setIsAudioUnlocked(true);
        }
      }
      // 🛡️ 실물 한국어 음성 오디오 플레이어 사전 버퍼 해제
      if (typeof document !== 'undefined') {
        const audioElem = document.getElementById('kds-voice-player') as HTMLAudioElement;
        if (audioElem) {
          audioElem.load();
        }
      }
    } catch (e) {}
  };

  useEffect(() => {
    const handleFirstUserInteraction = () => {
      unlockAudioContext();
      window.removeEventListener('click', handleFirstUserInteraction);
      window.removeEventListener('touchstart', handleFirstUserInteraction);
    };
    window.addEventListener('click', handleFirstUserInteraction);
    window.addEventListener('touchstart', handleFirstUserInteraction);
    return () => {
      window.removeEventListener('click', handleFirstUserInteraction);
      window.removeEventListener('touchstart', handleFirstUserInteraction);
    };
  }, []);

  // 음원 생성 및 알림음 재생 엔진
  const playAlertSound = (customType?: 'baemin' | 'bell' | 'siren' | 'fanfare' | 'voice', customVol?: number) => {
    if (!soundEnabled) return;
    const typeToPlay = customType || soundType;
    const vol = typeof customVol === 'number' ? customVol : volume;

    try {
      const audioCtx = getOrCreateAudioContext();
      if (!audioCtx) return;

      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      setIsAudioUnlocked(true);

      const now = audioCtx.currentTime;
      const boostedDest = getBoostedAudioDestination(audioCtx);

      // 1. 배민 스타일 띵동 (2단 카랑카랑한 차임벨 - 200%/+6dB 소음 돌파 증폭)
      if (typeToPlay === 'baemin') {
        // 첫 번째 톤 (도 C5: 523Hz)
        const osc1 = audioCtx.createOscillator();
        const gain1 = audioCtx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, now);
        gain1.gain.setValueAtTime(Math.max(0.65, vol * 0.8), now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc1.connect(gain1);
        gain1.connect(boostedDest);
        osc1.start(now);
        osc1.stop(now + 0.45);

        // 두 번째 톤 (솔 G5: 783.99Hz)
        setTimeout(() => {
          try {
            const now2 = audioCtx.currentTime;
            const osc2 = audioCtx.createOscillator();
            const gain2 = audioCtx.createGain();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(783.99, now2);
            gain2.gain.setValueAtTime(Math.max(0.75, vol * 0.9), now2);
            gain2.gain.exponentialRampToValueAtTime(0.001, now2 + 0.7);
            osc2.connect(gain2);
            gain2.connect(boostedDest);
            osc2.start(now2);
            osc2.stop(now2 + 0.7);
          } catch (e) {}
        }, 160);
      } 
      // 2. 매장 카운터 벨 (땡~~ 맑고 높은 종소리 - 200%/+6dB 소음 돌파 증폭)
      else if (typeToPlay === 'bell') {
        const osc1 = audioCtx.createOscillator();
        const osc2 = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(1046.5, now); // C6
        osc2.frequency.setValueAtTime(2093.0, now); // C7 (배음)
        gain.gain.setValueAtTime(Math.max(0.75, vol * 0.85), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(boostedDest);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 1.2);
        osc2.stop(now + 1.2);
      }
      // 3. 주방 비상 경보 (삐-삐-삐 3연타 - 200%/+6dB 소음 돌파 증폭)
      else if (typeToPlay === 'siren') {
        [0, 180, 360].forEach((delay) => {
          setTimeout(() => {
            try {
              const nowS = audioCtx.currentTime;
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.type = 'square';
              osc.frequency.setValueAtTime(880, nowS); // A5
              gain.gain.setValueAtTime(Math.max(0.55, vol * 0.65), nowS);
              gain.gain.exponentialRampToValueAtTime(0.001, nowS + 0.14);
              osc.connect(gain);
              gain.connect(boostedDest);
              osc.start(nowS);
              osc.stop(nowS + 0.14);
            } catch (e) {}
          }, delay);
        });
      }
      // 4. 경쾌한 팡파레 멜로디 (도-미-솔-도 - 200%/+6dB 소음 돌파 증폭)
      else if (typeToPlay === 'fanfare') {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          setTimeout(() => {
            try {
              const nowF = audioCtx.currentTime;
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.type = 'sine';
              osc.frequency.setValueAtTime(freq, nowF);
              gain.gain.setValueAtTime(Math.max(0.65, vol * 0.8), nowF);
              gain.gain.exponentialRampToValueAtTime(0.001, nowF + (idx === 3 ? 0.6 : 0.2));
              osc.connect(gain);
              gain.connect(boostedDest);
              osc.start(nowF);
              osc.stop(nowF + (idx === 3 ? 0.6 : 0.2));
            } catch (e) {}
          }, idx * 130);
        });
      }
      // 5. 한국어 음성 안내 (TTS + 200%/+6dB 강제 증폭)
      else if (typeToPlay === 'voice') {
        // 먼저 카랑카랑한 2단 차임벨 효과음으로 주방 이목 집중
        const osc1 = audioCtx.createOscillator();
        const gain1 = audioCtx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, now);
        gain1.gain.setValueAtTime(Math.max(0.65, vol * 0.8), now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc1.connect(gain1);
        gain1.connect(boostedDest);
        osc1.start(now);
        osc1.stop(now + 0.35);

        setTimeout(() => {
          try {
            const now2 = audioCtx.currentTime;
            const osc2 = audioCtx.createOscillator();
            const gain2 = audioCtx.createGain();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(783.99, now2);
            gain2.gain.setValueAtTime(Math.max(0.75, vol * 0.9), now2);
            gain2.gain.exponentialRampToValueAtTime(0.001, now2 + 0.5);
            osc2.connect(gain2);
            gain2.connect(boostedDest);
            osc2.start(now2);
            osc2.stop(now2 + 0.5);
          } catch (e) {}
        }, 120);

        // 2. 0.35초 뒤 실물 고음질 한국어 음성 파일 200%(+6dB) 강제 증폭 재생
        setTimeout(() => {
          try {
            const audioElem = document.getElementById('kds-voice-player') as HTMLAudioElement;
            if (audioElem) {
              playBoostedAudioElement(audioCtx, audioElem, () => playFallbackSpeech(vol));
            } else {
              const audioObj = new Audio('/audio/60gye_order_alert.wav');
              playBoostedAudioElement(audioCtx, audioObj, () => playFallbackSpeech(vol));
            }
          } catch {
            playFallbackSpeech(vol);
          }
        }, 350);
      }
    } catch (e) {
      console.warn('Audio Context error or blocked:', e);
    }
  };

  // 🛡️ [안건 3번] 추가주문 / 합포장 요망 전용 음성 알림 (3단 차임벨 + 전용 WAV 우선 + TTS 폴백 이중화)
  const playAdditionalOrderVoice = (customVol?: number) => {
    const vol = customVol !== undefined ? customVol : volume;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
        const audioCtx = audioCtxRef.current;
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const boostedDest = getBoostedAudioDestination(audioCtx);
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          setTimeout(() => {
            try {
              const nowN = audioCtx.currentTime;
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.type = 'triangle';
              osc.frequency.setValueAtTime(freq, nowN);
              gain.gain.setValueAtTime(Math.max(0.75, vol * 0.85), nowN);
              gain.gain.exponentialRampToValueAtTime(0.001, nowN + 0.28);
              osc.connect(gain);
              gain.connect(boostedDest);
              osc.start(nowN);
              osc.stop(nowN + 0.28);
            } catch {}
          }, idx * 110);
        });
      }
    } catch {}

    const speakFallback = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          const utter = new SpeechSynthesisUtterance('주의! 추가 주문이 접수되었습니다. 기존 주문과 합포장을 확인해 주세요!');
          utter.lang = 'ko-KR';
          utter.volume = 1.0;
          utter.rate = 1.0;
          window.speechSynthesis.speak(utter);
        } catch {}
      }
    };

    setTimeout(() => {
      try {
        const audioCtx = audioCtxRef.current;
        const audioElem = document.getElementById('kds-additional-voice-player') as HTMLAudioElement;
        if (audioElem) {
          playBoostedAudioElement(audioCtx, audioElem, speakFallback);
        } else {
          const obj = new Audio('/audio/60gye_additional_order_alert.wav');
          playBoostedAudioElement(audioCtx, obj, speakFallback);
        }
      } catch {
        speakFallback();
      }
    }, 450);
  };

  // 🛡️ Web Speech API 비상 음성 폴백 함수
  const playFallbackSpeech = (vol: number) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        const utter = new SpeechSynthesisUtterance('60계치킨, 새로운 주문이 접수되었습니다! 주방 화면을 확인해 주세요.');
        utter.lang = 'ko-KR';

        // 한국어 음성 엔진(Microsoft Heami 등) 바인딩
        try {
          const voices = window.speechSynthesis.getVoices();
          if (voices && voices.length > 0) {
            const koVoice = voices.find(v => v.lang === 'ko-KR' || v.lang.startsWith('ko') || v.name.includes('Korean') || v.name.includes('Heami'));
            if (koVoice) utter.voice = koVoice;
          }
        } catch (ve) {}

        utter.volume = Math.min(1, Math.max(0.8, vol * 1.5));
        utter.rate = 1.0;
        utter.pitch = 1.0;

        (window as any)._kdsActiveUtterance = utter;
        utter.onend = () => { (window as any)._kdsActiveUtterance = null; };
        utter.onerror = () => { (window as any)._kdsActiveUtterance = null; };

        window.speechSynthesis.speak(utter);
      } catch (e) {
        console.warn('Fallback TTS error:', e);
      }
    }
  };

  // 미승인(대기 중) 주문이 있을 때 15초마다 재알림 반복 타이머
  useEffect(() => {
    if (!soundEnabled || !repeatPendingAlert) return;

    const interval = setInterval(() => {
      const hasPending = orders.some(o => o.status === 'pending');
      if (hasPending) {
        playAlertSound();
      }
    }, 15000);

    return () => clearInterval(interval);
  }, [orders, soundEnabled, repeatPendingAlert, soundType, volume]);

  const updateOrderStatus = async (orderId: string, newStatus: Order['status'], cancelReason?: string) => {
    const updated = orders.map(ord => {
      if (ord.id === orderId) {
        return { 
          ...ord, 
          status: newStatus,
          ...(cancelReason ? { cancelReason } : {})
        };
      }
      return ord;
    });
    setOrders(updated);
    localStorage.setItem('youngwol_live_orders', JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      try {
        const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
        const updatedM = storedM.map((m: Order) => m.id === orderId ? { ...m, status: newStatus, ...(cancelReason ? { cancelReason } : {}) } : m);
        localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(updatedM));
      } catch (e) {}
    }
    window.dispatchEvent(new Event('storage'));

    // Sync to Central Server
    try {
      await fetch('/api/orders?mode=live', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          id: orderId, 
          status: newStatus,
          cancelReason 
        })
      });
    } catch (e) {
      console.log('Central Server PATCH error:', e);
    }
  };

  // 매장 주문 일시정지 모드 토글
  const toggleStorePause = async (pause: boolean, reason?: string) => {
    setIsStorePaused(pause);
    try {
      await fetch('/api/orders?mode=live', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isStorePaused: pause,
          pauseReason: reason || (pause ? '현재 매장 주문 폭주로 인해 잠시 주문 접수를 일시 정지합니다.' : '')
        })
      });
    } catch (e) {
      console.log('Store pause toggle error:', e);
    }
  };

  // 거절 버튼 클릭 시 모달 열기
  const handleRejectClick = (order: Order) => {
    setRejectModalOrder(order);
    setSelectedRejectReason('🍗 재료 소진 / 품절');
    setCustomRejectReason('');
    setAlsoPauseStoreOnReject(false);
  };

  // 거절 모달에서 사유 선택 후 최종 전송
  const confirmRejectOrder = async () => {
    if (!rejectModalOrder) return;
    const finalReason = selectedRejectReason === 'custom'
      ? (customRejectReason.trim() || '매장 사정으로 인한 주문 취소')
      : selectedRejectReason;

    await updateOrderStatus(rejectModalOrder.id, 'cancelled', finalReason);

    if (alsoPauseStoreOnReject) {
      await toggleStorePause(true, finalReason);
    }

    setRejectModalOrder(null);
  };

  const handlePrintClick = (order: Order) => {
    setSelectedOrderForPrint(order);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // ⏱️ 피크타임 주문 밀림 시 조리 예상시간 원터치 연장 (+10분 / +20분)
  const handleAddTime = async (orderId: string, minutes: number) => {
    const updated = orders.map(ord => {
      if (ord.id === orderId) {
        const currentMin = ord.minutesToAdd || 25;
        const newMin = currentMin + minutes;
        const newTargetTime = new Date(Date.now() + newMin * 60000);
        const targetFormatted = newTargetTime.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
        return {
          ...ord,
          minutesToAdd: newMin,
          pickupTime: `약 ${newMin}분 후`,
          targetPickupTime: targetFormatted
        };
      }
      return ord;
    });
    setOrders(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('youngwol_live_orders', JSON.stringify(updated));
      try {
        const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
        const updatedM = storedM.map((m: any) => {
          if (m.id === orderId) {
            const currentMin = m.minutesToAdd || 25;
            const newMin = currentMin + minutes;
            const newTargetTime = new Date(Date.now() + newMin * 60000);
            return {
              ...m,
              minutesToAdd: newMin,
              pickupTime: `약 ${newMin}분 후`,
              targetPickupTime: newTargetTime.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
            };
          }
          return m;
        });
        localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(updatedM));
      } catch (e) {}
    }
  };

  // 🔔 원터치 주문 확인 & 즉시 영수증 인쇄 핸들러
  const handleAcceptAndPrint = (order: Order) => {
    // 1. 주문 상태를 '접수 완료(accepted)'로 변경하여 주문서 꽂이 대기열로 이동
    updateOrderStatus(order.id, 'accepted');
    // 2. 인쇄할 주문 지정 및 즉시 인쇄 발동
    setSelectedOrderForPrint(order);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  // 🧪 24시간 언제든 영수증 출력과 음성 알림을 테스트하는 모의 주문 생성기
  const handleCreateMockOrder = () => {
    const pickupMinutes = 25;
    const targetTime = new Date(Date.now() + pickupMinutes * 60000);
    const targetFormatted = targetTime.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    
    const mockOrder: Order = {
      id: `TEST-${Date.now().toString().slice(-4)}`,
      name: "김상희 대표님 (모의시험)",
      phone: "010-6721-1156",
      orderType: "takeout",
      pickupTime: "약 25분 후",
      targetPickupTime: targetFormatted,
      minutesToAdd: pickupMinutes,
      paymentMethod: "counter_card",
      requestText: "★ 모의 시험 주문입니다! 크크크골드 바삭하게 튀겨주시고 치킨무 넉넉히 챙겨주세요.",
      items: [
        {
          name: "크크크골드",
          type: "콤보",
          price: 26500,
          quantity: 1,
          customDetails: "황금치즈가루 듬뿍"
        },
        {
          name: "크크크 반 + 크랑이 반",
          type: "반반치킨",
          price: 23900,
          quantity: 1,
          customDetails: "크크크소스 2종 + 콘마요소스 기본 제공"
        }
      ],
      subtotal: 48500,
      discount: 2000,
      deliveryFee: 0,
      total: 46500,
      rewardPoints: 1500,
      timestamp: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      status: "pending"
    };

    // 로컬 스토리지에 모의 주문 영구 저장 (1.5초 서버 폴링에 의한 증발 완전 차단)
    if (typeof window !== 'undefined') {
      try {
        const storedM = JSON.parse(localStorage.getItem('youngwol_mock_test_orders') || '[]');
        const updatedM = [mockOrder, ...storedM.filter((m: Order) => m.id !== mockOrder.id)];
        localStorage.setItem('youngwol_mock_test_orders', JSON.stringify(updatedM));
      } catch (e) {}
    }
    setOrders(prev => [mockOrder, ...prev.filter(o => o.id !== mockOrder.id)]);
    
    unlockAudioContext();
    playAlertSound(soundType, volume);
    
    alert("🎉 [모의 시험 주문 1건이 주방 전광판에 등록되었습니다!]\n\n황금색 [🔔 주문 확인 & 영수증 인쇄] 버튼을 눌러 영수증 출력을 테스트해 보세요!");
  };

  const clearAllOrders = async () => {
    if (confirm("주방 화면의 주문 카드를 정리하시겠습니까?\n(서버의 실제 고객 주문과 매출 장부는 안전하게 보존됩니다)")) {
      const allIds = orders.map(o => o.id);
      setOrders([]);

      // 브라우저 화면에서만 임시 숨김 처리 (서버 원본 주문 및 고객 화면은 보존)
      const nextDismissed = Array.from(new Set([...dismissedIds, ...allIds]));
      setDismissedIds(nextDismissed);
      if (typeof window !== 'undefined') {
        localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(nextDismissed));
        localStorage.removeItem('youngwol_mock_test_orders');
      }
    }
  };

  // 🛡️ [정밀 주문 복구] 대표님 3대 헌법: 오늘 날짜의 미완료 활성 주문(대기/조리중)만 안전하게 선별 복구
  const restoreAllOrders = async () => {
    try {
      // 1. 서버에서 최신 원본 주문 가져오기
      const res = await fetch(`/api/orders?mode=live&t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && Array.isArray(data.orders)) {
          const now = new Date();
          const todayPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

          // 🛡️ 필터 1 & 2: 당일(오늘) 주문이면서 아직 완료/취소되지 않은 실제 조리 대상 주문(대기/조리중)
          const activeTodayOrders = data.orders.filter((o: Order) => {
            const isToday = !o.timestamp || o.timestamp.includes('오전') || o.timestamp.includes('오후') || o.timestamp.startsWith(todayPrefix);
            const isActive = o.status === 'pending' || o.status === 'cooking' || o.status === 'accepted';
            return isToday && isActive;
          });

          if (activeTodayOrders.length === 0) {
            alert('현재 복구할 오늘 미완료(대기/조리중) 주문이 없습니다.\n(과거 완료된 주문은 매출 통계 및 고객 장부에서 확인하실 수 있습니다)');
            return;
          }

          // 🛡️ 필터 3: 오늘 활성 주문들만 블랙리스트에서 선별 해제
          const activeIds = activeTodayOrders.map((o: Order) => o.id);
          const updatedDismissed = dismissedIds.filter(id => !activeIds.includes(id));
          setDismissedIds(updatedDismissed);
          if (typeof window !== 'undefined') {
            localStorage.setItem('youngwol_live_dismissed_orders', JSON.stringify(updatedDismissed));
          }

          // 주방 화면에 즉각 재동기화
          await loadOrders();
          alert(`오늘 미완료 주문 ${activeTodayOrders.length}건이 주방 전광판에 안전하게 복구되었습니다!`);
        }
      }
    } catch (e) {
      console.error('Restore orders error:', e);
      alert('주문 복구 중 통신 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    }
  };

  const getPaymentLabel = (method: string) => {
    switch (method) {
      case 'store_payment': return '카드/매장결제';
      case 'pay_on_delivery': return '만나서 현금결제';
      case 'bank_transfer': return '신한은행 계좌이체 (예금주: 박종숙)';
      default: return '기타문의';
    }
  };

  // 매출 분석 데이터 필터링 및 집계
  const getAnalyticsFilteredOrders = () => {
    return filterAnalyticsOrdersByPeriod(orders, analyticsPeriod);
  };

  const calculateSalesSummary = () => {
    const filtered = getAnalyticsFilteredOrders();
    const totalRevenue = filtered.reduce((sum, o) => sum + (o.total || 0), 0);
    const totalOrders = filtered.length;
    const takeoutOrders = filtered.filter(o => o.orderType === 'takeout');
    const deliveryOrders = filtered.filter(o => o.orderType === 'delivery');
    const takeoutRevenue = takeoutOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const deliveryRevenue = deliveryOrders.reduce((sum, o) => sum + (o.total || 0), 0);
    const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    // 메뉴별 집계
    const menuMap: { [key: string]: { name: string; category: string; quantity: number; revenue: number } } = {};
    filtered.forEach(o => {
      (o.items || []).forEach(item => {
        if (item.price === 0 || item.name?.includes('덤') || item.name?.includes('선물')) return;
        const key = item.name;
        if (!menuMap[key]) {
          const ref = ALL_MENU_ITEMS.find(m => m.name === item.name);
          menuMap[key] = {
            name: item.name,
            category: ref ? ref.category : (item.type || '치킨/사이드'),
            quantity: 0,
            revenue: 0,
          };
        }
        menuMap[key].quantity += item.quantity || 1;
        menuMap[key].revenue += (item.price || 0) * (item.quantity || 1);
      });
    });

    const menuList = Object.values(menuMap).sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);

    return {
      totalRevenue,
      totalOrders,
      takeoutCount: takeoutOrders.length,
      deliveryCount: deliveryOrders.length,
      takeoutRevenue,
      deliveryRevenue,
      avgOrderValue,
      menuList,
    };
  };

  // CSV 다운로드 헬퍼 (UTF-8 BOM 포함하여 엑셀에서 한글 깨짐 원천 방지)
  const downloadSalesCsv = () => {
    const summary = calculateSalesSummary();
    const periodLabel = analyticsPeriod === 'today' ? '일간(오늘)' : analyticsPeriod === 'month' ? '월간(이번달)' : analyticsPeriod === 'year' ? '연간(올해)' : '전체기간';
    
    let csvContent = '\uFEFF'; // UTF-8 BOM
    csvContent += `[60계치킨 영월점] 매출 통계 보고서 (${periodLabel})\n`;
    csvContent += `총 매출액,${summary.totalRevenue.toLocaleString()}원,총 주문건수,${summary.totalOrders}건\n`;
    csvContent += `방문포장 매출,${summary.takeoutRevenue.toLocaleString()}원 (${summary.takeoutCount}건),배달 매출,${summary.deliveryRevenue.toLocaleString()}원 (${summary.deliveryCount}건)\n\n`;
    csvContent += `순위,메뉴명,카테고리,판매수량(개),총매출액(원),매출비중(%)\n`;

    summary.menuList.forEach((m, idx) => {
      const share = summary.totalRevenue > 0 ? ((m.revenue / summary.totalRevenue) * 100).toFixed(1) : '0';
      csvContent += `${idx + 1},"${m.name.replace(/"/g, '""')}","${m.category}",${m.quantity},${m.revenue},${share}%\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `60계치킨_영월점_매출통계_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 고객 장부 (CRM) 집계
  const calculateCrmCustomers = () => {
    return buildCrmCustomerList(orders, crmSearchQuery);
  };

  const downloadCrmCsv = () => {
    const customers = calculateCrmCustomers();
    let csvContent = '\uFEFF';
    csvContent += `[60계치킨 영월점] 단골 고객 포인트 및 주문 관리 장부\n`;
    csvContent += `순번,고객명,전화번호,총주문횟수,총누적결제액(원),누적보유포인트(P),최근주문일시\n`;

    customers.forEach((c, idx) => {
      csvContent += `${idx + 1},"${c.name.replace(/"/g, '""')}","${c.phone}",${c.orderCount},${c.totalSpent},${c.totalPoints},"${c.lastOrderDate}"\n`;
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `60계치킨_영월점_고객포인트장부_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 🛡️ [주방 관리자 보안 인터록 1] 초기 세션 검증 중 로딩 화면
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-[#0e0a09] text-slate-100 flex flex-col items-center justify-center p-6 font-sans">
        <div className="flex flex-col items-center gap-4 bg-[#140e0c] border border-[#2d1d19] p-8 rounded-2xl shadow-2xl max-w-sm w-full text-center">
          <Loader2 className="w-10 h-10 text-[#f39c12] animate-spin" />
          <p className="text-sm font-bold text-slate-300">주방 관리자 보안 세션을 확인하고 있습니다...</p>
        </div>
      </div>
    );
  }

  // 🛡️ [주방 관리자 보안 인터록 2] 미인증 상태: 관리자 정보와 전광판 일체 미표시 및 로그인 잠금창 렌더링
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#0e0a09] text-slate-100 flex flex-col items-center justify-center p-6 font-sans relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 w-full max-w-md bg-[#140e0c]/95 border border-[#3d2c27] rounded-3xl p-8 shadow-2xl shadow-black/80 backdrop-blur-md">
          <div className="flex flex-col items-center text-center mb-8">
            <div className="w-16 h-16 bg-gradient-to-br from-amber-500/20 to-orange-600/10 border border-amber-500/30 rounded-2xl flex items-center justify-center mb-4 shadow-lg shadow-amber-950/40">
              <Lock className="w-8 h-8 text-[#f39c12]" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-[#f39c12] text-xs font-black mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>주방 관제구역 보안 인터록</span>
            </div>
            <h1 className="text-xl font-black text-white tracking-tight">60계치킨 주방 관리자 로그인</h1>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              실시간 주문 수신 및 조리 전광판 제어를 위해<br/>
              등록된 관리자 계정으로 인증해 주세요.
            </p>
          </div>

          {authError && (
            <div className="mb-6 p-3.5 bg-rose-950/40 border border-rose-800/60 rounded-xl flex items-start gap-2.5 text-rose-300 text-xs font-medium">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">관리자 아이디</label>
              <input
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="아이디를 입력하세요"
                required
                className="w-full h-11 bg-[#1f1715] border border-[#3d2c27] focus:border-[#f39c12] rounded-xl px-4 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-[#f39c12] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">관리자 비밀번호</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호를 입력하세요"
                required
                autoFocus
                className="w-full h-11 bg-[#1f1715] border border-[#3d2c27] focus:border-[#f39c12] rounded-xl px-4 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-[#f39c12] transition-colors font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingLogin}
              className="w-full h-12 bg-gradient-to-r from-[#f39c12] to-[#e67e22] hover:from-[#e67e22] hover:to-[#d35400] text-[#140e0c] font-black text-sm rounded-xl shadow-lg shadow-amber-950/50 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 mt-6"
            >
              {isSubmittingLogin ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>인증 확인 중...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>주방 전광판 접속하기</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-[#251814] flex flex-col items-center gap-3 text-center">
            <Link
              href="/demo/60gye"
              className="text-xs text-slate-500 hover:text-amber-400 flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>고객 주문 화면으로 돌아가기</span>
            </Link>
            <p className="text-[10px] text-slate-600 leading-normal">
              ※ 본 시스템은 보안 통제 구역입니다. 5회 연속 실패 시 15분간 잠금됩니다.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0e0a09] text-slate-100 flex flex-col font-sans">
      
      {/* 80mm 감열식 영수증 전용 초선명 대형 글씨 인쇄 스타일 */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: 80mm auto;
            margin: 0mm !important;
          }
          *, *::before, *::after {
            background-color: transparent !important;
            box-shadow: none !important;
            text-shadow: none !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            font-family: -apple-system, BlinkMacSystemFont, "Malgun Gothic", "맑은 고딕", sans-serif !important;
            width: 80mm !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
          }
          /* 🛡️ 최상위 래퍼 min-h-screen 및 다크모드 검은 배경을 순백색으로 강제 초기화 (하단 그을림 원천 차단) */
          div {
            background: transparent !important;
            background-color: transparent !important;
            min-height: 0 !important;
            height: auto !important;
          }
          .kds-receipt-print-area {
            display: block !important;
            width: 80mm !important;
            max-width: 80mm !important;
            margin: 0 !important;
            padding: 4mm 3mm 15mm 3mm !important;
            box-sizing: border-box !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            line-height: 1.25 !important;
          }
          .kds-receipt-print-area * {
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #000000 !important;
          }
          header, main, nav, audio, #kds-voice-player, .no-print, [role="dialog"], button, [class*="animate-"] {
            display: none !important;
          }
        }
      ` }} />

      {/* Printable Receipt Emulation Area (Hidden on Screen, Visible on Print) */}
      {selectedOrderForPrint && (
        <div className="hidden print:block kds-receipt-print-area text-black bg-white font-sans">
          {/* 🛡️ [안건 3번] 추가주문 / 합포장 요망 최상단 강조 출력 (수령방식·주소 일치 합포장 대상에만 출력) */}
          {(selectedOrderForPrint.combinePackaging || Boolean(findKdsCombineParent(selectedOrderForPrint, orders))) && (
            <div className="border-4 border-black p-2 mb-2 text-center bg-white">
              <div className="text-[16px] font-black tracking-tight">
                ★★★ [추가주문 / 합포장 요망] ★★★
              </div>
              {selectedOrderForPrint.parentOrderId && (
                <div className="text-[13px] font-extrabold mt-0.5">
                  원주문 번호: #{selectedOrderForPrint.parentOrderId.slice(-6)} 함께 포장 확인!
                </div>
              )}
            </div>
          )}

          {/* 매장 상호명 및 제목 */}
          <div className="text-center pb-2 mb-2 border-b-2 border-black">
            <div className="text-[17px] font-black tracking-tight">[ 60계치킨 강원영월점 ]</div>
            <div className="text-[22px] font-black tracking-wider my-0.5">주방 조리 주문서</div>
            <div className="text-[12px] font-bold text-black">☎ 033-374-6660 | 010-6721-1156</div>
          </div>

          {/* 대형 주문 유형 (포장 / 배달) 강조 박스 */}
          <div className="border-4 border-black p-2 my-2 text-center rounded-lg bg-white">
            <div className="text-[24px] font-black tracking-tight">
              {selectedOrderForPrint.orderType === 'takeout' ? '🛍️ [ 포 장 주 문 ]' : '🛵 [ 배 달 주 문 ]'}
            </div>
            <div className="text-[15px] font-extrabold mt-0.5">
              조리/픽업 목표: <span className="underline text-[17px]">{selectedOrderForPrint.targetPickupTime || '즉시 조리'}</span>
              <span className="block text-[12px] font-normal text-black mt-0.5">({selectedOrderForPrint.pickupTime || '약 25분 후'})</span>
            </div>
          </div>

          {/* 주문 기본 정보 (큰 폰트 13~15px) */}
          <div className="space-y-1 text-[13px] font-bold mb-2 border-b-2 border-dashed border-black pb-2">
            <div className="text-[15px] font-black">주문번호: #{selectedOrderForPrint.id}</div>
            <div>접수일시: {selectedOrderForPrint.timestamp}</div>
            <div className="text-[14px]">주문고객: <span className="font-black text-[15px]">{selectedOrderForPrint.name}</span> 님 ({selectedOrderForPrint.phone})</div>
            {selectedOrderForPrint.orderType === 'delivery' && (
              <div className="border-2 border-black p-1.5 my-1 bg-white text-[15px] font-black leading-snug">
                📍 배달주소: {selectedOrderForPrint.address}
              </div>
            )}
            {selectedOrderForPrint.requestText && (
              <div className="border-2 border-black p-2 my-1 bg-white text-[15px] font-black leading-snug">
                ★ [요청사항]: {selectedOrderForPrint.requestText}
              </div>
            )}
          </div>

          {/* 메뉴 상세 리스트 (가장 중요한 조리 내역: 16~18px 대형 폰트) */}
          <div className="border-b-2 border-black pb-2 mb-2">
            <div className="font-black text-[14px] border-b-2 border-black pb-1 mb-1.5 flex justify-between">
              <span>[ 메뉴명 및 조리옵션 ]</span>
              <span>수량</span>
            </div>
            {selectedOrderForPrint.items.map((item, idx) => (
              <div key={idx} className="py-1 border-b border-dotted border-slate-400 last:border-none">
                <div className="flex justify-between items-start">
                  <div className="text-[17px] font-black leading-tight flex-1 pr-2">
                    {item.name} <span className="text-[14px] font-bold">[{item.type}]</span>
                  </div>
                  <div className="text-[19px] font-black border-2 border-black px-2 py-0.5 rounded shrink-0">
                    {item.quantity} 개
                  </div>
                </div>
                {/* 🍗 세부 맛 변경 / 반반 조합 / 추가 옵션 100% 출력 */}
                {item.customDetails && (
                  <div className="text-[14px] font-extrabold text-black pl-3 border-l-4 border-black my-1 py-0.5 bg-slate-50 leading-snug">
                    ↳ [선택옵션] {item.customDetails}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* 결제 및 금액 요약 */}
          <div className="text-right space-y-0.5 text-[12px] font-bold border-b border-dashed border-black pb-2 mb-2">
            <div>주문 금액: {selectedOrderForPrint.subtotal.toLocaleString()}원</div>
            {selectedOrderForPrint.discount > 0 && (
              <div>자사몰 포장할인: -{selectedOrderForPrint.discount.toLocaleString()}원</div>
            )}
            {selectedOrderForPrint.usedPoints && selectedOrderForPrint.usedPoints > 0 && (
              <div>포인트 사용: -{selectedOrderForPrint.usedPoints.toLocaleString()}원</div>
            )}
            {selectedOrderForPrint.deliveryFee > 0 && (
              <div>배달 요금: +{selectedOrderForPrint.deliveryFee.toLocaleString()}원</div>
            )}
            <div className="text-[16px] font-black border-t border-black pt-1 mt-1 flex justify-between">
              <span>최종 결제액</span>
              <span>{selectedOrderForPrint.total.toLocaleString()}원</span>
            </div>
            {selectedOrderForPrint.rewardPoints && selectedOrderForPrint.rewardPoints > 0 && (
              <div className="text-[12px] font-bold">적립 예정 포인트: +{selectedOrderForPrint.rewardPoints.toLocaleString()}P</div>
            )}
            <div className="text-[12px] font-bold text-slate-800">결제방식: {getPaymentLabel(selectedOrderForPrint.paymentMethod)}</div>
          </div>

          {/* 주류 포함 시 청소년보호법 안내 */}
          {selectedOrderForPrint.items.some(i => isAlcoholItem(i.name)) && (
            <div className="border-2 border-black p-1.5 my-2 text-center text-[11px] font-black bg-white leading-tight">
              🚨 [청소년보호법 준수: 주류 포함 주문]<br/>
              수령 시 성인 실물 신분증 대면 확인 필수!
            </div>
          )}

          {/* 법적 매장 정보 및 원산지 표기 */}
          <div className="text-[11px] leading-tight text-center border-t border-black pt-2 space-y-0.5">
            <div className="font-bold">대표자: 박종숙 | 강원도 영월군 영월읍 관풍헌길 35</div>
            <div className="font-bold">[원산지] 닭고기(국내산), 닭근위(국내산), 쌀/배추(국내산)</div>
            <div className="text-[12px] font-black mt-1">
              "매일 새 기름(기름 한 통으로 60마리만!) 정직하게 튀겼습니다."
            </div>
          </div>

          {/* ✂️ 절삭 안전 순백 여백 (오토 커터 절단 시 하단 그을림 및 씹힘 방지) */}
          <div className="text-[10px] text-center text-slate-400 pt-2 border-t border-dashed border-slate-300">
            - - - - - - - - [ 절 삭 선 ] - - - - - - - -
          </div>
          <div style={{ height: '20mm', backgroundColor: '#ffffff' }} />
        </div>
      )}

      {/* 🛡️ 실물 고음질 한국어 음성 알림 HTML5 오디오 요소 */}
      <audio id="kds-voice-player" preload="auto" src="/audio/60gye_order_alert.wav" />
      <audio id="kds-additional-voice-player" preload="auto" src="/audio/60gye_additional_order_alert.wav" />

      {/* 🛡️ 브라우저 오디오 보안 잠금 해제 알림 배너 (첫 접속 시 1회 터치 안내) */}
      {!isAudioUnlocked && (
        <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 text-white px-4 py-2.5 flex items-center justify-between gap-3 shadow-lg print:hidden animate-pulse">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-black">
            <span className="text-lg">🔊</span>
            <span>[주방 음성 알림 대기] 브라우저 보안 규정상 화면을 한 번 클릭하셔야 한국어 음성이 시원하게 울립니다!</span>
          </div>
          <button
            type="button"
            onClick={() => {
              unlockAudioContext();
              playAlertSound('voice', volume);
            }}
            className="px-3 py-1 bg-black/40 hover:bg-black/60 text-amber-200 border border-amber-300/40 rounded-lg text-xs font-black shrink-0 transition-all shadow active:scale-95 flex items-center gap-1.5"
          >
            <span>👉 여기를 눌러 즉시 켜기</span>
          </button>
        </div>
      )}

      {/* Screen Header Bar */}
      <header className="bg-[#140e0c] border-b border-[#2d1d19] px-6 py-4 flex flex-col md:flex-row items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <Link 
            href="/demo/60gye"
            className="p-2 bg-[#1f1715] hover:bg-[#2b1f1c] rounded-xl text-slate-400 hover:text-white transition-colors"
            title="고객 주문앱으로 돌아가기"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-base font-black text-[#f39c12] flex items-center gap-1.5">
              <span>60계치킨 주방 주문 전광판</span>
              <span className="bg-[#f39c12] text-[#1a1210] text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider">Kitchen Display System</span>
            </h1>
            <p className="text-xs text-slate-500">실시간 주문 데이터 자동 수신 및 영수증 자동 인쇄 시뮬레이터</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* 피크타임 3단계 원터치 제어 버튼 */}
          <div className="flex items-center gap-1 bg-[#1c1310] border border-[#3d2c27] rounded-xl p-1 shadow-inner">
            <button
              type="button"
              onClick={() => updateStoreSettingsOnServer({ busyLevel: 'normal' })}
              className={`px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1 transition-all ${
                busyLevel === 'normal'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-emerald-400 hover:bg-[#251814]'
              }`}
              title={`여유 모드: 포장 ${customTimes.normal.takeoutMin}분 / 배달 ${customTimes.normal.deliveryMin}분`}
            >
              <span>🟢 여유</span>
              <span className="text-[10px] font-normal opacity-75 hidden xl:inline">({customTimes.normal.takeoutMin}분/{customTimes.normal.deliveryMin}분)</span>
            </button>
            <button
              type="button"
              onClick={() => updateStoreSettingsOnServer({ busyLevel: 'busy' })}
              className={`px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1 transition-all ${
                busyLevel === 'busy'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-amber-400 hover:bg-[#251814]'
              }`}
              title={`혼잡 모드: 포장 ${customTimes.busy.takeoutMin}분 / 배달 ${customTimes.busy.deliveryMin}분`}
            >
              <span>🟡 혼잡</span>
              <span className="text-[10px] font-normal opacity-75 hidden xl:inline">({customTimes.busy.takeoutMin}분/{customTimes.busy.deliveryMin}분)</span>
            </button>
            <button
              type="button"
              onClick={() => updateStoreSettingsOnServer({ busyLevel: 'peak' })}
              className={`px-2.5 py-1 rounded-lg text-xs font-black flex items-center gap-1 transition-all ${
                busyLevel === 'peak'
                  ? 'bg-rose-600 text-white shadow animate-pulse'
                  : 'text-rose-400 hover:bg-[#251814]'
              }`}
              title={`피크 모드: 포장 ${customTimes.peak.takeoutMin}분 / 배달 ${customTimes.peak.deliveryMin}분`}
            >
              <span>🔴 피크</span>
              <span className="text-[10px] font-normal opacity-75 hidden xl:inline">({customTimes.peak.takeoutMin}분/{customTimes.peak.deliveryMin}분)</span>
            </button>
          </div>

          {/* ⚙️ 매장 설정 모달 열기 버튼 */}
          <button
            type="button"
            onClick={() => {
              setTempCustomTimes({ ...customTimes });
              setTempCustomNotice(customNotice);
              setTempSoldOutMenuIds([...soldOutMenuIds]);
              setSettingsModalOpen(true);
            }}
            className="h-9 px-3 bg-[#241712] hover:bg-[#32201a] border border-[#f39c12]/40 text-[#f39c12] text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-sm"
            title="피크타임 조리시간 직접입력, 공지문구, 품절메뉴 설정"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>⚙️ 매장 설정</span>
          </button>

          {/* 매장 주문 일시정지 (품절 접수 중단) 스위치 */}
          <button
            type="button"
            onClick={() => {
              if (isStorePaused) {
                toggleStorePause(false);
              } else {
                setPauseModalOpen(true);
              }
            }}
            className={`h-9 px-3.5 rounded-xl border text-xs font-black flex items-center gap-1.5 transition-all shadow-md ${
              isStorePaused
                ? 'bg-red-600 hover:bg-red-500 border-red-400 text-white animate-pulse'
                : 'bg-amber-950/30 hover:bg-amber-900/50 border-amber-600/40 text-amber-300'
            }`}
            title="주문 폭주 또는 재료 준비 시 모바일 주문 일시정지"
          >
            <PauseCircle className="w-4 h-4" />
            <span>{isStorePaused ? '⚠️ [영업 일시정지 중] 해제' : '⏸️ 주문 일시정지 (품절)'}</span>
          </button>

          {/* 사운드 & 볼륨 종합 컨트롤 패널 */}
          <div className="flex items-center gap-2 bg-[#1c1310] border border-[#3d2c27] rounded-xl px-2.5 py-1">
            
            {/* 사운드 ON/OFF 버튼 */}
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) unlockAudioContext();
              }}
              className={`h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all ${
                soundEnabled 
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50' 
                  : 'bg-slate-900 text-slate-500 border border-slate-700'
              }`}
              title="주방 알림음 켜기/끄기"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{soundEnabled ? '소리 ON' : '소리 OFF'}</span>
            </button>

            {/* 알림음 종류 선택 드롭다운 */}
            <select
              value={soundType}
              disabled={!soundEnabled}
              onChange={(e) => {
                const newType = e.target.value as any;
                setSoundType(newType);
                if (typeof window !== 'undefined') {
                  localStorage.setItem('youngwol_kitchen_sound_type', newType);
                }
                playAlertSound(newType, volume);
              }}
              className="h-8 bg-[#0d0908] border border-[#3d2c27] text-slate-200 text-xs font-bold rounded-lg px-2 focus:outline-none focus:border-[#f39c12] disabled:opacity-40"
              title="알림음 종류 선택"
            >
              <option value="voice">🗣️ 한국어 음성 안내 (기본 권장)</option>
              <option value="baemin">🔔 배민 스타일 띵동</option>
              <option value="bell">🛎️ 매장 카운터 벨 (땡~~)</option>
              <option value="siren">🚨 주방 비상 경보 (삐-삐-삐)</option>
              <option value="fanfare">🎺 신나는 팡파레 멜로디</option>
            </select>

            {/* 볼륨 슬라이더 (0~100%) */}
            <div className="flex items-center gap-1.5 px-1" title={`소음 돌파 음량 조절: ${Math.round(volume * 200)}% (+6dB)`}>
              <span className="text-[10px] text-amber-300 font-mono font-bold">{Math.round(volume * 200)}%</span>
              <input
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                disabled={!soundEnabled}
                value={volume}
                onChange={(e) => {
                  const newVol = parseFloat(e.target.value);
                  setVolume(newVol);
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('youngwol_kitchen_sound_volume', String(newVol));
                  }
                }}
                className="w-16 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-[#f39c12] disabled:opacity-40"
              />
            </div>

            {/* 소리 테스트 및 브라우저 잠금 해제 버튼 */}
            <button
              type="button"
              onClick={() => {
                unlockAudioContext();
                playAlertSound(soundType, volume);
              }}
              className="h-8 px-2.5 bg-[#f39c12] hover:bg-[#e67e22] text-[#1a1210] font-black text-xs rounded-lg transition-all shadow active:scale-95 flex items-center gap-1 shrink-0"
              title="선택한 알림음과 볼륨으로 소리 테스트하기"
            >
              <span>🎵 테스트</span>
            </button>

            {/* 15초 미승인 반복 알림 스위치 */}
            <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer pl-1 shrink-0" title="주문을 승인할 때까지 15초마다 알림음을 반복합니다.">
              <input
                type="checkbox"
                checked={repeatPendingAlert}
                onChange={(e) => {
                  setRepeatPendingAlert(e.target.checked);
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('youngwol_kitchen_repeat_alert', String(e.target.checked));
                  }
                }}
                className="rounded border-[#3d2c27] text-[#f39c12] focus:ring-0 accent-[#f39c12]"
              />
              <span className="hidden xl:inline text-[10px] font-semibold">15초 재알림</span>
            </label>

          </div>

          
          {/* 🧪 24시간 언제든 영수증 출력 테스트 모의 주문 버튼 */}
          <button
            type="button"
            onClick={handleCreateMockOrder}
            className="h-9 px-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-black rounded-xl transition-all flex items-center gap-1.5 shadow-lg active:scale-95 ring-2 ring-amber-400/50"
            title="24시간 언제든 영수증 프린터 출력 및 알림음을 테스트할 수 있는 모의 주문을 생성합니다"
          >
            <Sparkles className="w-4 h-4 text-slate-950" />
            <span>🧪 모의 시험 주문</span>
          </button>

          <button
            onClick={clearAllOrders}
            className="h-9 px-3 bg-red-950/20 border border-red-900/50 hover:bg-red-900 hover:text-white text-red-400 text-xs font-bold rounded-xl transition-all"
            title="현재 주문 카드를 화면에서 초기화합니다"
          >
            주문 리셋
          </button>

          {/* 🛡️ 실수 방지 주문 복구 원터치 버튼 */}
          <button
            type="button"
            onClick={restoreAllOrders}
            className="h-9 px-3 bg-emerald-950/30 hover:bg-emerald-900/60 border border-emerald-600/50 hover:border-emerald-500 text-emerald-300 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-sm active:scale-95"
            title="실수로 리셋하거나 숨긴 모든 주문 내역을 즉시 원상 복구합니다"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>주문 복구</span>
            {dismissedIds.length > 0 && (
              <span className="bg-emerald-500/20 text-emerald-200 text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {dismissedIds.length}
              </span>
            )}
          </button>

          {/* 🛡️ 주방 관리자 인증 뱃지 및 로그아웃 버튼 */}
          <div className="flex items-center gap-1.5 pl-2 border-l border-[#3d2c27]">
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-400 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{adminMember?.name || '관리자'}</span>
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3 bg-[#1f1715] hover:bg-rose-950/40 border border-[#3d2c27] hover:border-rose-800 text-slate-300 hover:text-rose-300 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all"
              title="주방 관리자 세션 종료 및 화면 잠금"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      </header>

      {/* ⚠️ 재료 소진 / 임시 휴무 활성화 시 주방 상단 대형 경고 띠 */}
      {(isSoldOut || isTempHoliday) && (
        <div className={`px-6 py-3 text-center text-xs font-black flex items-center justify-center gap-2 print:hidden ${
          isSoldOut 
            ? 'bg-rose-950 border-b-2 border-rose-500 text-rose-200 animate-pulse' 
            : 'bg-amber-950 border-b-2 border-amber-500 text-amber-200'
        }`}>
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
          <span>
            {isSoldOut 
              ? '🔴 [현재 재료 소진 조기 마감 모드 ON] 고객 자사몰의 주문 접수가 전면 차단되어 있습니다.' 
              : '🔵 [현재 임시 휴무 모드 ON] 고객 자사몰의 주문 접수가 차단되어 있습니다.'}
          </span>
          <button
            type="button"
            onClick={() => {
              if (isSoldOut) toggleSoldOut();
              if (isTempHoliday) toggleTempHoliday();
            }}
            className="ml-3 px-3 py-1 bg-white/10 hover:bg-white/20 border border-white/30 rounded-lg text-white text-[11px]"
          >
            정상 영업으로 즉시 해제 ➔
          </button>
        </div>
      )}

      {/* 점주 매장 운영 원터치 제어 센터 (자사몰 실시간 연동) */}
      <div className="bg-[#18110f] border-b border-[#35231e] px-6 py-3 print:hidden shadow-md">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-base">⚙️</span>
            <div>
              <span className="text-xs font-black text-[#f39c12]">자사몰 실시간 매장 제어</span>
              <span className="text-[10px] text-slate-400 ml-2 hidden sm:inline">* 원터치로 고객 주문 화면에 즉시 적용됩니다</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-xs">
            {/* 1. 재료 소진 마감 */}
            <button
              type="button"
              onClick={toggleSoldOut}
              className={`h-9 px-3 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-sm ${
                isSoldOut
                  ? 'bg-red-500 text-white shadow-lg shadow-red-500/30 animate-pulse'
                  : 'bg-[#221714] border border-[#3d2c27] text-slate-400 hover:text-white'
              }`}
              title="닭/기름 완판 시 즉시 자사몰 주문 차단"
            >
              <span>🔴 재료소진 마감: {isSoldOut ? 'ON' : 'OFF'}</span>
            </button>

            {/* 2. 임시 휴무 */}
            <button
              type="button"
              onClick={toggleTempHoliday}
              className={`h-9 px-3 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-sm ${
                isTempHoliday
                  ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/30'
                  : 'bg-[#221714] border border-[#3d2c27] text-slate-400 hover:text-white'
              }`}
              title="매장 정비/개인사정 시 클릭 즉시 임시휴무"
            >
              <span>🔵 임시 휴무: {isTempHoliday ? 'ON' : 'OFF'}</span>
            </button>

            {/* 3. 화요일 정상 영업 */}
            <button
              type="button"
              onClick={toggleForceTuesday}
              className={`h-9 px-3 rounded-xl font-black text-xs transition-all flex items-center gap-1.5 shadow-sm ${
                forceOpenTuesday
                  ? 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/30'
                  : 'bg-[#221714] border border-[#3d2c27] text-slate-400 hover:text-white'
              }`}
              title="화요일 공휴일 정상 오픈 시 자동휴무 해제"
            >
              <span>🟢 화요일 오픈: {forceOpenTuesday ? 'ON' : 'OFF (기본휴무)'}</span>
            </button>

            {/* 4. 조리 대기 시간 설정 */}
            <div className="flex items-center bg-[#221714] border border-[#3d2c27] rounded-xl p-1 gap-1">
              <span className="text-[10px] text-amber-400 font-bold px-1.5">조리시간:</span>
              {['약 15분', '약 25분', '약 40분', '약 60분'].map((timeStr) => (
                <button
                  key={timeStr}
                  type="button"
                  onClick={() => updateWaitTime(timeStr)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-black transition-all ${
                    waitTime === timeStr
                      ? 'bg-[#f39c12] text-[#1a1210] shadow'
                      : 'text-slate-400 hover:text-white hover:bg-[#2b1f1b]'
                  }`}
                >
                  {timeStr.replace('약 ', '')}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 3대 통합 모드 탭 바 (주문 전광판 / 매출 통계 & 분석 / 고객 장부 & CRM) */}
      <div className="bg-[#140e0c]/90 border-b border-[#2d1d19] px-6 py-2.5 flex items-center justify-between gap-3 flex-wrap print:hidden">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveMainTab('orders')}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all shrink-0 ${
              activeMainTab === 'orders'
                ? 'bg-[#f39c12] text-[#1a1210] shadow-md shadow-[#f39c12]/20'
                : 'bg-[#1c1310] text-slate-400 hover:text-white border border-[#3d2c27]'
            }`}
          >
            <span>📋 실시간 주문 전광판</span>
            <span className="bg-black/30 text-current text-[11px] px-2 py-0.5 rounded-full font-bold">
              {orders.filter(o => o.status === 'pending' || o.status === 'cooking').length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMainTab('analytics')}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all shrink-0 ${
              activeMainTab === 'analytics'
                ? 'bg-[#f39c12] text-[#1a1210] shadow-md shadow-[#f39c12]/20'
                : 'bg-[#1c1310] text-slate-400 hover:text-white border border-[#3d2c27]'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>📊 매출 통계 & 분석</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMainTab('crm')}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 transition-all shrink-0 ${
              activeMainTab === 'crm'
                ? 'bg-[#f39c12] text-[#1a1210] shadow-md shadow-[#f39c12]/20'
                : 'bg-[#1c1310] text-slate-400 hover:text-white border border-[#3d2c27]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>👥 고객 장부 & CRM</span>
          </button>
        </div>

        {/* 현재 피크타임 모드 및 공지 요약 뱃지 */}
        <div className="flex items-center gap-2 text-xs">
          <div className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 border ${
            busyLevel === 'normal' 
              ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/50'
              : busyLevel === 'busy'
                ? 'bg-amber-950/40 text-amber-300 border-amber-700/50'
                : 'bg-rose-950/40 text-rose-300 border-rose-700/50 animate-pulse'
          }`}>
            <Clock className="w-3.5 h-3.5" />
            <span>
              {busyLevel === 'normal' ? '🟢 여유 모드' : busyLevel === 'busy' ? '🟡 혼잡 모드' : '🔴 피크타임'}
            </span>
            <span className="text-[10px] opacity-75 font-mono">
              (포장 {busyLevel === 'normal' ? customTimes.normal.takeoutMin : busyLevel === 'busy' ? customTimes.busy.takeoutMin : customTimes.peak.takeoutMin}분 / 
               배달 {busyLevel === 'normal' ? customTimes.normal.deliveryMin : busyLevel === 'busy' ? customTimes.busy.deliveryMin : customTimes.peak.deliveryMin}분)
            </span>
          </div>

          {soldOutMenuIds.length > 0 && (
            <span className="bg-rose-950/60 border border-rose-700/50 text-rose-300 px-2.5 py-1 rounded-lg text-xs font-bold">
              🚫 품절 {soldOutMenuIds.length}개
            </span>
          )}
        </div>
      </div>

      {/* Main Layout Content */}
      {activeMainTab === 'orders' && (
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 grid grid-cols-1 lg:grid-cols-3 gap-6 print:hidden">
        
        {/* Left 2 Cols: Orders Board */}
        <div className="lg:col-span-2 space-y-4">
          
          {/* Header & Filter Tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#2d1d19] pb-3 gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
              <button
                type="button"
                onClick={() => setFilterTab('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                  filterTab === 'all'
                    ? 'bg-[#f39c12] text-[#1a1210] shadow'
                    : 'bg-[#1c1310] text-slate-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                전체 ({filterKdsDisplayOrders(orders, 'all').length})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('pending')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 ${
                  filterTab === 'pending'
                    ? 'bg-amber-500 text-[#1a1210] shadow'
                    : 'bg-[#1c1310] text-amber-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                <span>대기 🔔</span>
                <span>({orders.filter(o => o.status === 'pending').length})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('cooking')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 ${
                  filterTab === 'cooking'
                    ? 'bg-orange-500 text-white shadow'
                    : 'bg-[#1c1310] text-orange-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                <span>조리 대기/진행 🔥</span>
                <span>({orders.filter(o => o.status === 'cooking' || o.status === 'accepted').length})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('done')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 ${
                  filterTab === 'done'
                    ? 'bg-emerald-500 text-white shadow'
                    : 'bg-[#1c1310] text-emerald-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                <span>완료 🛍️</span>
                <span>({orders.filter(o => o.status === 'done').length})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('cancelled')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 ${
                  filterTab === 'cancelled'
                    ? 'bg-red-600 text-white shadow'
                    : 'bg-[#1c1310] text-red-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                <span>거절/취소 🚫</span>
                <span>({orders.filter(o => o.status === 'cancelled').length})</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
              <button 
                type="button"
                onClick={handleManualRefresh}
                disabled={refreshState === 'loading'}
                className={`text-xs font-semibold flex items-center gap-1 px-2 py-1 rounded-lg transition-all ${
                  refreshState === 'loading'
                    ? 'text-amber-400 bg-amber-500/10 border border-amber-500/20 cursor-wait'
                    : refreshState === 'success'
                      ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                      : refreshState === 'error'
                        ? 'text-rose-400 bg-rose-500/10 border border-rose-500/20'
                        : 'text-[#f39c12] hover:text-[#e67e22] hover:bg-[#f39c12]/10 border border-transparent'
                }`}
                title="서버의 최신 주문 내역을 즉시 다시 조회합니다."
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshState === 'loading' ? 'animate-spin' : ''}`} />
                <span>
                  {refreshState === 'loading' && '조회 중...'}
                  {refreshState === 'success' && '동기화 완료'}
                  {refreshState === 'error' && '조회 실패'}
                  {refreshState === 'idle' && '새로고침'}
                </span>
              </button>
              {refreshState === 'error' && refreshErrorMsg && (
                <span className="text-[10px] text-rose-400 font-medium">({refreshErrorMsg})</span>
              )}
            </div>
          </div>

          {/* Filtered Orders List */}
          {(() => {
            const filteredOrders = filterKdsDisplayOrders(orders, filterTab);

            if (filteredOrders.length === 0) {
              return (
                <div className="bg-[#1c1310] border border-[#3d2c27] rounded-3xl p-12 text-center space-y-3">
                  <ShoppingBag className="w-12 h-12 text-slate-600 mx-auto animate-pulse" />
                  <h3 className="text-sm font-bold text-white">
                    {filterTab === 'all' 
                      ? '접수된 주문이 없습니다.' 
                      : filterTab === 'pending' 
                        ? '대기 중인 신규 주문이 없습니다.'
                        : filterTab === 'cooking'
                          ? '현재 조리 중인 치킨이 없습니다.'
                          : filterTab === 'done'
                            ? '완료된 주문이 없습니다.'
                            : '취소/거절된 주문이 없습니다.'}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                    손님이 스마트폰 주문앱에서 주문을 완료하면 실시간으로 띵동 소리와 함께 이곳에 주문 카드가 똬악 뜹니다!
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleCreateMockOrder}
                      className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black rounded-xl text-xs inline-flex items-center gap-2 shadow-lg active:scale-95 ring-2 ring-amber-400/50"
                    >
                      <Sparkles className="w-4 h-4 text-slate-950" />
                      <span>🧪 모의 시험 주문 1건 생성하기 (영수증 인쇄 테스트)</span>
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredOrders.map((order) => (
                  <div 
                    key={order.id}
                    className={`bg-[#1c1310] border rounded-2xl p-4 flex flex-col justify-between transition-all ${
                      order.status === 'pending' 
                        ? 'border-[#f39c12] shadow-lg shadow-[#f39c12]/15 ring-2 ring-[#f39c12]/40' 
                        : order.status === 'accepted'
                          ? 'border-yellow-500/70 shadow-lg shadow-yellow-500/10'
                          : order.status === 'cooking'
                            ? 'border-orange-500/70 shadow-lg shadow-orange-500/10'
                            : order.status === 'done'
                              ? 'border-emerald-500/40 bg-[#161412]'
                              : 'border-red-600/50 bg-[#190d0b]'
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Header line */}
                      <div className="flex justify-between items-start border-b border-[#2d1d19] pb-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-slate-500 font-mono">#{order.id.slice(-6)}</span>
                            <span className="text-[10px] text-slate-400">• {order.timestamp}</span>
                          </div>
                          <h4 className="text-sm font-extrabold text-white mt-0.5">{order.name} 님</h4>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                            order.status === 'pending'
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 animate-pulse'
                              : order.status === 'cooking'
                                ? 'bg-orange-500/20 text-orange-400 border border-orange-500/40'
                                : order.status === 'done'
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                                  : 'bg-red-500/20 text-red-400 border border-red-500/40'
                          }`}>
                            {order.status === 'pending' 
                              ? '⏳ 신규 대기' 
                              : order.status === 'accepted'
                                ? '📋 접수 완료 (조리 대기)'
                                : order.status === 'cooking' 
                                  ? '🔥 튀기는 중 (조리 중)' 
                                  : order.status === 'done'
                                    ? '🛍️ 조리 완료'
                                    : '🚫 주문 거절됨'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                            order.orderType === 'takeout' 
                              ? 'bg-[#f39c12]/15 text-[#f39c12] border border-[#f39c12]/20' 
                              : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          }`}>
                            {order.orderType === 'takeout' ? '방문 포장' : '배달'}
                          </span>
                          {/* 🛡️ [안건 3번] 15분 내 합포장 추가주문 / 별도주문 구분 뱃지 */}
                          {(() => {
                            const combineParent = findKdsCombineParent(order, orders);
                            if (order.combinePackaging || combineParent) {
                              const parentShort = (order.parentOrderId || combineParent?.id || '').slice(-6);
                              return (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-600/30 text-rose-200 border border-rose-400 animate-pulse">
                                  🚨 추가주문 / 합포장 요망{parentShort ? ` (#${parentShort})` : ''}
                                </span>
                              );
                            }
                            if (order.isAdditionalOrder && order.combinePackaging === false) {
                              return (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-sky-500/20 text-sky-300 border border-sky-400/50">
                                  📌 동일고객 별도주문 (합포장 금지)
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </div>

                      {/* 거절된 주문인 경우 사유 표시 */}
                      {order.status === 'cancelled' && (
                        <div className="bg-red-950/40 border border-red-800/50 rounded-xl p-2.5 text-xs text-red-350 space-y-1">
                          <div className="font-bold text-red-400 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>고객에게 전송된 거절 사유</span>
                          </div>
                          <p className="text-[11px] text-slate-200 pl-4 border-l border-red-500/40">
                            {order.cancelReason || '🍗 재료 소진 / 품절'}
                          </p>
                        </div>
                      )}

                      {/* 대형 조리/방문 완료 목표 시간 뱃지 */}
                      {order.status !== 'cancelled' && (
                        <div className="bg-[#241712] border border-[#f39c12]/40 rounded-xl p-2.5 flex items-center justify-between text-xs">
                          <span className="text-[10px] font-bold text-slate-400">조리/방문 목표</span>
                          <span className="text-sm font-black text-[#f39c12] flex items-center gap-1">
                            <Clock className="w-4 h-4 text-[#f39c12]" />
                            <span>{order.targetPickupTime || '18:10'} 완료</span>
                            <span className="text-[9px] text-slate-400 font-normal">({order.pickupTime || '45분 뒤'})</span>
                          </span>
                        </div>
                      )}

                      {/* 주류 포함 주문 미성년자 신분증 대면 검사 경고 뱃지 */}
                      {order.items.some(i => isAlcoholItem(i.name)) && (
                        <div className="bg-rose-950/60 border border-rose-500/80 rounded-xl p-2.5 flex items-center gap-2 text-rose-200 text-xs font-bold shadow-sm animate-pulse">
                          <Wine className="w-4 h-4 text-rose-400 shrink-0" />
                          <div className="leading-tight">
                            <span className="text-rose-300 font-black">🚨 [주류 포함]</span> 수령 시 성인 신분증 대면 검사 필수!
                            <span className="block text-[10px] text-rose-400 font-normal mt-0.5">청소년보호법 제28조 신분증 대면 확인 의무</span>
                          </div>
                        </div>
                      )}

                      {/* Order Details */}
                      <div className="space-y-1 text-xs text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-slate-500" />
                          <span className="font-mono">{order.phone}</span>
                        </div>
                        {order.orderType === 'delivery' && (
                          <div className="flex items-start gap-1.5 text-slate-400">
                            <MapPin className="w-3 h-3 text-slate-500 mt-0.5 shrink-0" />
                            <span className="leading-tight">{order.address || '주소 정보 없음'}</span>
                          </div>
                        )}
                      </div>

                      {/* Items List */}
                      <div className="bg-[#0e0908] border border-[#2b1d19] rounded-xl p-3 space-y-2">
                        <h5 className="text-[10px] font-black text-slate-450 uppercase tracking-widest">주문 제품</h5>
                        <div className="space-y-1.5">
                          {order.items.map((item, idx) => {
                            const isFreeGift = item.price === 0 || item.name?.includes('선물') || item.name?.includes('서비스');
                            return (
                              <div 
                                key={idx} 
                                className={`flex justify-between items-center text-xs p-1.5 rounded-lg transition-all ${
                                  isFreeGift 
                                    ? 'bg-amber-500/15 border border-amber-500/40 text-amber-200 shadow-sm' 
                                    : ''
                                }`}
                              >
                                <div className="min-w-0 pr-2">
                                  <span className={`font-bold ${isFreeGift ? 'text-amber-200 font-black' : 'text-white'}`}>
                                    {item.name} 
                                    <span className={`text-[9px] px-1.5 py-0.5 rounded ml-1.5 font-bold ${
                                      isFreeGift 
                                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' 
                                        : 'bg-[#f39c12]/10 text-[#f39c12]'
                                    }`}>
                                      {item.type}
                                    </span>
                                    {item.customDetails && (
                                      <span className="block text-[11px] text-amber-300 font-black mt-1 pl-2.5 py-0.5 border-l-2 border-amber-500 bg-amber-950/40 rounded-r leading-tight">
                                        ↳ {item.customDetails}
                                      </span>
                                    )}
                                    {isFreeGift && (
                                      <span className="block text-[9px] text-amber-300 font-black mt-0.5 animate-pulse">
                                        ⚡ [자사몰 덤 서비스] 튀김 포장백 동봉 필수!
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <span className={`font-black shrink-0 ${isFreeGift ? 'text-amber-300 text-sm' : 'text-slate-400'}`}>
                                  {item.quantity}개
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Request text */}
                      {order.requestText && (
                        <div className="text-[11px] bg-amber-500/5 border border-amber-500/10 p-2.5 rounded-xl text-amber-300 italic leading-snug">
                          <strong>요청:</strong> "{order.requestText}"
                        </div>
                      )}
                    </div>

                    {/* Actions & Price */}
                    <div className="border-t border-[#2d1d19] pt-3 mt-4 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[9px] text-slate-500 block">결제: {getPaymentLabel(order.paymentMethod)}</span>
                        <span className="text-sm font-black text-white">{order.total.toLocaleString()}원</span>
                      </div>

                      {/* Action Buttons by Status */}
                      <div className="flex gap-1.5 items-center">
                        <button
                          type="button"
                          onClick={() => handlePrintClick(order)}
                          title="영수증 인쇄"
                          className="h-8 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-[#3d2c27] hover:border-[#f39c12] text-slate-300 flex items-center gap-1 transition-all text-xs"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-400" />
                          <span className="hidden sm:inline text-[10px]">재인쇄</span>
                        </button>

                        {order.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRejectClick(order)}
                              title="주문 거절 및 사유 선택"
                              className="h-10 px-3 rounded-xl bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-400 hover:text-white flex items-center gap-1 transition-colors text-xs font-bold active:scale-95"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>거절</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAcceptAndPrint(order)}
                              className="h-10 px-4 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-black rounded-xl text-sm flex items-center gap-2 transition-all shadow-lg active:scale-95 ring-2 ring-amber-400/50"
                              title="단 한 번의 터치로 주문 확인(접수)과 주방 영수증 즉시 자동 인쇄"
                            >
                              <Printer className="w-4 h-4 text-black" />
                              <span>🔔 주문 확인 & 영수증 인쇄</span>
                            </button>
                          </>
                        )}

                        {order.status === 'accepted' && (
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* 주문 밀림 대비 조리 예상시간 원터치 연장 */}
                            <div className="flex items-center gap-1 bg-[#140b09] border border-[#3d2c27] rounded-xl px-1.5 py-1">
                              <span className="text-[10px] text-slate-400 font-bold hidden sm:inline">대기:</span>
                              <button
                                type="button"
                                onClick={() => handleAddTime(order.id, 10)}
                                className="px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/40 text-amber-300 text-[10px] font-bold rounded-lg border border-amber-500/40 active:scale-95 transition-all"
                                title="조리 대기시간 10분 연장 (고객 안내 실시간 연동)"
                              >
                                +10분
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddTime(order.id, 20)}
                                className="px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/40 text-amber-300 text-[10px] font-bold rounded-lg border border-amber-500/40 active:scale-95 transition-all"
                                title="조리 대기시간 20분 연장 (고객 안내 실시간 연동)"
                              >
                                +20분
                              </button>
                            </div>

                            {/* 부득이한 매장 사정 시 주문 취소 */}
                            <button
                              type="button"
                              onClick={() => handleRejectClick(order)}
                              title="부득이한 매장 사정으로 주문 취소 및 사유 전송"
                              className="h-10 px-3 rounded-xl bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-400 hover:text-white flex items-center gap-1 transition-colors text-xs font-bold active:scale-95"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>취소</span>
                            </button>

                            {/* 🔥 조리 시작 버튼 (닭을 튀기기 시작할 때 클릭!) */}
                            <button
                              type="button"
                              onClick={() => updateOrderStatus(order.id, 'cooking')}
                              className="h-10 px-4 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-black font-black rounded-xl text-xs flex items-center gap-1.5 transition-all shadow-lg active:scale-95 ring-2 ring-orange-400/50"
                              title="치킨을 튀기기 시작할 때 클릭! (조리 중 상태로 전환)"
                            >
                              <span className="text-sm">🔥</span>
                              <span>🔥 조리 시작</span>
                            </button>
                          </div>
                        )}

                        {order.status === 'cooking' && (
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* 조리 중에도 부득이한 매장 사정 시 주문 취소 */}
                            <button
                              type="button"
                              onClick={() => handleRejectClick(order)}
                              title="부득이한 매장 사정으로 주문 취소 및 사유 전송"
                              className="h-10 px-3 rounded-xl bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-400 hover:text-white flex items-center gap-1 transition-colors text-xs font-bold active:scale-95"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>취소</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => updateOrderStatus(order.id, 'done')}
                              className="h-10 px-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black font-black rounded-xl text-xs flex items-center gap-1.5 transition-all shadow-lg active:scale-95 ring-2 ring-emerald-400/50 animate-pulse"
                              title="치킨 조리 및 박스 포장이 완료되었을 때 클릭! (고객에게 픽업 알림)"
                            >
                              <Check className="w-4 h-4 text-black stroke-[3]" />
                              <span>✅ 조리 완료 (포장 완료)</span>
                            </button>
                          </div>
                        )}

                        {order.status === 'done' && (
                          <span className="text-[10px] font-extrabold text-emerald-400 bg-emerald-950/40 border border-emerald-800 px-2.5 py-1.5 rounded-xl">
                            완료 처리됨 ✅
                          </span>
                        )}

                        {order.status === 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => dismissOrder(order.id)}
                            className="h-9 px-4 bg-red-600 hover:bg-red-500 active:scale-95 text-white text-xs font-black rounded-xl transition-all shadow-lg flex items-center gap-1.5 animate-pulse"
                            title="이 취소 주문을 확인하고 주방 화면에서 즉시 지웁니다."
                          >
                            <span>🗑️ 거절/취소 확인 (화면에서 지우기 ✕)</span>
                          </button>
                        )}
                      </div>
                    </div>

                  </div>
                ))}
              </div>
            );
          })()}
        </div>

        {/* Right 1 Col: Printer Hardware Connection Guide */}
        <div className="space-y-6">
          <div className="bg-[#1c1310] border border-[#3d2c27] rounded-3xl p-5 space-y-4">
            <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#f39c12]" />
              <span>실제 영수증 프린터 연동 기술</span>
            </h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              본 MVP 데모는 `window.print()` 규격을 에뮬레이션하여 임의의 영수증 프린터(80mm) 드라이버를 통해 실제 인쇄할 수 있습니다. 상용 서비스 배포 시 주방에 주문서를 자동으로 출력시키는 실제 하드웨어 인쇄 연동 방식은 다음과 같습니다.
            </p>

            {/* Guide Tabs */}
            <div className="grid grid-cols-3 gap-1.5 bg-[#0e0908] p-1 rounded-xl border border-[#2b1d19]">
              {[
                { id: 'kds', label: 'Cloud Print' },
                { id: 'bluetooth', label: '무선 브릿지' },
                { id: 'silent', label: '크롬 무음설정' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveGuideTab(tab.id as any)}
                  className={`py-1.5 rounded-lg text-[10px] font-black transition-all ${
                    activeGuideTab === tab.id 
                      ? 'bg-[#f39c12] text-[#1a1210] shadow' 
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Guide Contents */}
            <div className="bg-[#0e0908] border border-[#2b1d19] p-3.5 rounded-2xl text-[11px] text-slate-350 space-y-3">
              {activeGuideTab === 'kds' && (
                <div className="space-y-2">
                  <h4 className="font-bold text-[#f39c12]">1. Cloud Web API 중계 방식 (가장 권장)</h4>
                  <p className="leading-relaxed">
                    주문이 서버로 들어오면, 클라우드 프린트 서버에서 주방 IP 프린터의 API로 주문 양식(ESC/POS 바이트 데이터)을 즉시 쏩니다.
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-500">
                    <li>PC나 포스기가 켜져있지 않아도 즉각 출력.</li>
                    <li>프린터가 인터넷(LAN선)에만 꼽혀있으면 작동.</li>
                  </ul>
                </div>
              )}
              {activeGuideTab === 'bluetooth' && (
                <div className="space-y-2">
                  <h4 className="font-bold text-[#f39c12]">2. 태블릿 및 전용 앱 연동 (블루투스)</h4>
                  <p className="leading-relaxed">
                    매장 주방에 태블릿이나 POS 기기를 거치해 두고, 웹소켓(WebSocket)으로 실시간 주문 알림을 받으면 기기와 페어링된 블루투스/LAN 영수증 프린터로 인쇄 명령을 내려 출력합니다.
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-500">
                    <li>비교적 세팅 비용이 저렴하고 무선 연동 편리.</li>
                    <li>접수 전용 안드로이드/iOS 앱 연동에 적합.</li>
                  </ul>
                </div>
              )}
              {activeGuideTab === 'silent' && (
                <div className="space-y-2">
                  <h4 className="font-bold text-[#f39c12]">3. 크롬 브라우저 자동 무음 인쇄 (Silent Print)</h4>
                  <p className="leading-relaxed">
                    주방에 항시 켜져 있는 주방 전광판 PC 브라우저(Chrome)에 옵션을 추가(예: `--kiosk-printing` 파라미터 실행)하면, 팝업 확인창 없이 버튼 한 번에 주방 프린터로 다이렉트 자동 인쇄됩니다.
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-500">
                    <li>별도 API 개발 없이 브라우저 단독으로 구현 가능.</li>
                    <li>중소 규모 매장에서 가장 빠르게 도입하는 방식.</li>
                  </ul>
                </div>
              )}
            </div>

            <div className="bg-[#2a1d19]/40 border border-[#f39c12]/20 rounded-xl p-3 text-[10px] text-amber-300/80 leading-relaxed">
              💡 <strong>직접 확인해 보세요!</strong><br/>
              1. PC에서 브라우저 창을 2개 띄워 나란히 배치합니다.<br/>
              2. 한 창은 주문 페이지(`/demo/60gye`), 한 창은 주방 페이지(`/demo/60gye/kitchen`)를 엽니다.<br/>
              3. 주문 페이지에서 주문을 완료하면, 주방 창에 띵동 🔔 소리와 함께 실시간으로 주문서가 들어옵니다!
            </div>
          </div>
        </div>

      </main>
      )}

      {/* 2. 매출 분석 탭 뷰 */}
      {activeMainTab === 'analytics' && (
        <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6 print:hidden">
          {/* 상단 필터 및 다운로드 바 */}
          <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#f39c12]" />
                <span>60계치킨 영월점 매출 통계 및 판매 분석</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                실제 접수 및 완료된 주문 데이터 기반 실시간 집계 (취소/거절 주문 자동 제외)
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* 기간 선택 탭 */}
              <div className="flex items-center bg-[#140b09] border border-[#3d2c27] rounded-xl p-1">
                {(['today', 'month', 'year', 'all'] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setAnalyticsPeriod(period)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      analyticsPeriod === period
                        ? 'bg-[#f39c12] text-[#1a1210] shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {period === 'today' ? '오늘 (일간)' : period === 'month' ? '이번달 (월간)' : period === 'year' ? '올해 (연간)' : '전체'}
                  </button>
                ))}
              </div>

              {/* 30일 안전 복구함(임시 휴지통) 버튼 */}
              <button
                type="button"
                onClick={() => setShowTrashModal(true)}
                className="h-9 px-3.5 bg-[#241712] hover:bg-[#32201a] border border-amber-700/60 text-amber-300 text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95"
                title="실수로 삭제한 주문을 30일 이내에 즉시 복구할 수 있는 안전 휴지통"
              >
                <span>🗑️ 30일 안전 복구함</span>
                <span className="bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded-full text-[10px] font-mono">
                  {trashOrders.length}건
                </span>
              </button>

              {/* 엑셀 다운로드 버튼 */}
              <button
                type="button"
                onClick={downloadSalesCsv}
                className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95"
                title="엑셀(CSV) 파일로 저장하여 세무/회계 장부로 활용"
              >
                <Download className="w-4 h-4" />
                <span>엑셀(CSV) 다운로드</span>
              </button>
            </div>
          </div>

          {/* 매출 요약 카드 4종 */}
          {(() => {
            const summary = calculateSalesSummary();
            return (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-[#f39c12]" /> 총 매출액 ({analyticsPeriod === 'today' ? '오늘' : analyticsPeriod === 'month' ? '이번달' : analyticsPeriod === 'year' ? '올해' : '전체'})
                    </span>
                    <div className="text-2xl font-black text-[#f39c12]">
                      {summary.totalRevenue.toLocaleString()} <span className="text-sm font-normal text-slate-300">원</span>
                    </div>
                    <div className="text-[10px] text-slate-500">실 결제 금액 합산 (포장할인 반영)</div>
                  </div>

                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <ShoppingBag className="w-3.5 h-3.5 text-emerald-400" /> 총 주문 건수
                    </span>
                    <div className="text-2xl font-black text-white">
                      {summary.totalOrders} <span className="text-sm font-normal text-slate-300">건</span>
                    </div>
                    <div className="text-[10px] text-emerald-400 font-bold">
                      포장 {summary.takeoutCount}건 / 배달 {summary.deliveryCount}건
                    </div>
                  </div>

                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-blue-400" /> 평균 객단가
                    </span>
                    <div className="text-2xl font-black text-white">
                      {summary.avgOrderValue.toLocaleString()} <span className="text-sm font-normal text-slate-300">원</span>
                    </div>
                    <div className="text-[10px] text-slate-500">주문 1건당 평균 결제금액</div>
                  </div>

                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-purple-400" /> 포장 vs 배달 비율
                    </span>
                    <div className="text-sm font-black text-slate-200 pt-1 space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-amber-400">🛍️ 포장: {summary.totalRevenue > 0 ? ((summary.takeoutRevenue / summary.totalRevenue) * 100).toFixed(0) : 0}%</span>
                        <span className="text-emerald-400">🛵 배달: {summary.totalRevenue > 0 ? ((summary.deliveryRevenue / summary.totalRevenue) * 100).toFixed(0) : 0}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden flex">
                        <div 
                          className="bg-[#f39c12] h-full" 
                          style={{ width: `${summary.totalRevenue > 0 ? (summary.takeoutRevenue / summary.totalRevenue) * 100 : 50}%` }}
                        />
                        <div 
                          className="bg-emerald-500 h-full" 
                          style={{ width: `${summary.totalRevenue > 0 ? (summary.deliveryRevenue / summary.totalRevenue) * 100 : 50}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 5번째 신규 카드: 아낀 배달앱 수수료 (13.5% 기준) */}
                  <div className="bg-gradient-to-br from-[#0c2417] via-[#142d1f] to-[#1c1310] border-2 border-emerald-500/50 rounded-2xl p-5 space-y-1 shadow-lg shadow-emerald-950/40">
                    <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse" /> 아낀 배달앱 수수료
                    </span>
                    <div className="text-2xl font-black text-emerald-300">
                      +{Math.round(summary.totalRevenue * 0.135).toLocaleString()} <span className="text-sm font-normal text-emerald-400/80">원</span>
                    </div>
                    <div className="text-[10px] text-emerald-400/80 font-medium">배민1 13.5% 기준 순이익 방어</div>
                  </div>
                </div>

                {/* 메뉴별 판매 수량 및 매출 순위 랭킹 표 */}
                <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl overflow-hidden shadow-lg">
                  <div className="p-4 border-b border-[#2d1d19] flex justify-between items-center bg-[#140b09]">
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <span>🍗 메뉴별 판매 순위 및 매출 기여도 랭킹</span>
                      <span className="text-xs text-slate-500 font-normal">({summary.menuList.length}개 메뉴 판매됨)</span>
                    </h3>
                  </div>

                  {summary.menuList.length === 0 ? (
                    <div className="p-12 text-center text-slate-500 text-xs">
                      선택한 기간 동안 판매된 메뉴 데이터가 없습니다.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#190d0b] text-slate-400 border-b border-[#2d1d19]">
                          <tr>
                            <th className="py-3 px-4 font-bold text-center w-16">순위</th>
                            <th className="py-3 px-4 font-bold">메뉴명</th>
                            <th className="py-3 px-4 font-bold">카테고리</th>
                            <th className="py-3 px-4 font-bold text-right">판매 수량</th>
                            <th className="py-3 px-4 font-bold text-right">총 판매 금액</th>
                            <th className="py-3 px-4 font-bold text-right">매출 비중</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2d1d19]">
                          {summary.menuList.map((m, idx) => {
                            const share = summary.totalRevenue > 0 ? ((m.revenue / summary.totalRevenue) * 100).toFixed(1) : '0';
                            return (
                              <tr key={idx} className="hover:bg-[#251814] transition-colors">
                                <td className="py-3 px-4 text-center font-bold">
                                  {idx === 0 ? '🥇 1' : idx === 1 ? '🥈 2' : idx === 2 ? '🥉 3' : `${idx + 1}`}
                                </td>
                                <td className="py-3 px-4 font-extrabold text-white">
                                  {m.name}
                                </td>
                                <td className="py-3 px-4 text-slate-400">
                                  <span className="bg-[#140b09] px-2 py-0.5 rounded border border-[#3d2c27] text-[10px]">
                                    {m.category}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-right font-bold text-amber-300">
                                  {m.quantity.toLocaleString()} 개
                                </td>
                                <td className="py-3 px-4 text-right font-black text-white">
                                  {m.revenue.toLocaleString()} 원
                                </td>
                                <td className="py-3 px-4 text-right font-mono font-bold text-slate-400">
                                  {share}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </main>
      )}

      {/* 3. 고객 장부 & CRM 탭 뷰 */}
      {activeMainTab === 'crm' && (
        <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6 print:hidden">
          {/* 상단 헤더 & 검색 & 다운로드 */}
          <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-[#f39c12]" />
                <span>단골 고객 포인트 장부 & 주문 이력 관리 (CRM)</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                전화번호별 누적 포인트, 주문 횟수, 총 결제액 및 과거 주문 내역 상세 조회
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* 고객 검색창 */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={crmSearchQuery}
                  onChange={(e) => setCrmSearchQuery(e.target.value)}
                  placeholder="고객명 또는 전화번호 검색..."
                  className="h-9 bg-[#140b09] border border-[#3d2c27] focus:border-[#f39c12] rounded-xl pl-9 pr-3 text-xs text-white placeholder-slate-600 focus:outline-none w-52"
                />
              </div>

              {/* 30일 안전 복구함(임시 휴지통) 버튼 */}
              <button
                type="button"
                onClick={() => setShowTrashModal(true)}
                className="h-9 px-3.5 bg-[#241712] hover:bg-[#32201a] border border-amber-700/60 text-amber-300 text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95"
                title="실수로 삭제한 주문을 30일 이내에 즉시 복구할 수 있는 안전 휴지통"
              >
                <span>🗑️ 30일 안전 복구함</span>
                <span className="bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded-full text-[10px] font-mono">
                  {trashOrders.length}건
                </span>
              </button>

              {/* 엑셀 다운로드 버튼 */}
              <button
                type="button"
                onClick={downloadCrmCsv}
                className="h-9 px-3.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-all shadow-md active:scale-95"
                title="고객 명부 및 포인트 장부 엑셀(CSV) 다운로드"
              >
                <Download className="w-4 h-4" />
                <span>고객장부 엑셀 다운로드</span>
              </button>
            </div>
          </div>

          {/* CRM 통계 카드 */}
          {(() => {
            const customers = calculateCrmCustomers();
            const totalCustomers = customers.length;
            const totalPointsSum = customers.reduce((s, c) => s + c.totalPoints, 0);
            const repeatCustomers = customers.filter(c => c.orderCount >= 2).length;

            return (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#f39c12]" /> 등록 단골 고객 수
                    </span>
                    <div className="text-2xl font-black text-white">
                      {totalCustomers} <span className="text-sm font-normal text-slate-300">명</span>
                    </div>
                    <div className="text-[10px] text-slate-500">자사몰 주문 기록 보유 고객</div>
                  </div>

                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-amber-400" /> 총 누적 포인트 잔액
                    </span>
                    <div className="text-2xl font-black text-[#f39c12]">
                      {totalPointsSum.toLocaleString()} <span className="text-sm font-normal text-slate-300">P</span>
                    </div>
                    <div className="text-[10px] text-slate-500">고객들에게 적립된 총 포인트 (2%)</div>
                  </div>

                  <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl p-5 space-y-1">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> 재주문 단골 고객 (2회 이상)
                    </span>
                    <div className="text-2xl font-black text-emerald-400">
                      {repeatCustomers} <span className="text-sm font-normal text-slate-300">명</span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      재주문율: {totalCustomers > 0 ? ((repeatCustomers / totalCustomers) * 100).toFixed(1) : 0}%
                    </div>
                  </div>
                </div>

                {/* 고객 목록 테이블 */}
                <div className="bg-[#1c1310] border border-[#3d2c27] rounded-2xl overflow-hidden shadow-lg">
                  <div className="p-4 border-b border-[#2d1d19] flex justify-between items-center bg-[#140b09]">
                    <h3 className="text-sm font-black text-white">
                      고객별 누적 포인트 및 주문 집계 명부
                    </h3>
                  </div>

                  {customers.length === 0 ? (
                    <div className="p-12 text-center text-slate-500 text-xs">
                      검색 조건에 맞는 고객 정보가 없습니다.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#190d0b] text-slate-400 border-b border-[#2d1d19]">
                          <tr>
                            <th className="py-3 px-4 font-bold">고객명</th>
                            <th className="py-3 px-4 font-bold">전화번호</th>
                            <th className="py-3 px-4 font-bold text-center">주문 횟수</th>
                            <th className="py-3 px-4 font-bold text-right">총 누적 결제액</th>
                            <th className="py-3 px-4 font-bold text-right">누적 포인트 (2%)</th>
                            <th className="py-3 px-4 font-bold">최근 주문 일시</th>
                            <th className="py-3 px-4 font-bold text-center">이력 / 삭제</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2d1d19]">
                          {customers.map((c, idx) => (
                            <tr key={idx} className="hover:bg-[#251814] transition-colors">
                              <td className="py-3 px-4 font-extrabold text-white">
                                {c.name} 님
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-300">
                                {c.phone}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  c.orderCount >= 3 
                                    ? 'bg-purple-950/60 text-purple-300 border border-purple-700/60' 
                                    : c.orderCount >= 2
                                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                                      : 'bg-slate-900 text-slate-400 border border-slate-700'
                                }`}>
                                  {c.orderCount} 회 {c.orderCount >= 3 && '👑 VIP'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-extrabold text-white">
                                {c.totalSpent.toLocaleString()} 원
                              </td>
                              <td className="py-3 px-4 text-right font-black text-[#f39c12]">
                                +{c.totalPoints.toLocaleString()} P
                              </td>
                              <td className="py-3 px-4 text-slate-400 font-mono text-[11px]">
                                {c.lastOrderDate || '-'}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCrmCustomer({ name: c.name, phone: c.phone })}
                                    className="px-2.5 py-1 bg-[#241712] hover:bg-[#32201a] border border-[#f39c12]/40 text-[#f39c12] text-[11px] font-bold rounded-lg transition-all"
                                  >
                                    🔍 주문 이력 ({c.orders.length})
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isTrashBusy}
                                    onClick={() => handleDeleteCustomerOrders(c.name, c.orders)}
                                    className="px-2 py-1 bg-rose-950/50 hover:bg-rose-900 border border-rose-700/60 text-rose-300 hover:text-white text-[11px] font-bold rounded-lg transition-all disabled:opacity-50"
                                    title="이 고객의 시험/가상 주문을 30일 안전 복구함으로 이동해 장부에서 정리합니다."
                                  >
                                    🗑️ 삭제
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </main>
      )}

      {/* REJECTION REASON MODAL DIALOG */}
      {rejectModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#1c1310] border-2 border-red-500/60 rounded-3xl p-6 w-full max-w-md space-y-5 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => setRejectModalOrder(null)}
              className="absolute top-4 right-4 text-slate-500 hover:text-white text-lg font-bold"
            >
              ×
            </button>

            <div className="space-y-1">
              <span className="text-[10px] font-black text-red-400 bg-red-950/60 px-2.5 py-0.5 rounded-full border border-red-800 inline-block">
                주문 취소 및 거절 사유 선택
              </span>
              <h3 className="text-base font-black text-white">
                {rejectModalOrder.name} 님의 주문을 거절하시겠습니까?
              </h3>
              <p className="text-xs text-slate-400">
                선택하신 사유는 고객님의 스마트폰 화면에 즉시 정중한 안내문으로 표시됩니다.
              </p>
            </div>

            {/* Quick Reason Buttons */}
            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-350 block">거절 사유 선택</label>
              {[
                { id: '🍗 재료 소진 / 품절', text: '🍗 [재료 소진/품절] 주문하신 치킨 재료가 모두 소진되었습니다.' },
                { id: '🔥 매장 주문 폭주 / 조리 지연', text: '🔥 [매장 주문 폭주] 현재 주문 폭주로 추가 조리가 어렵습니다.' },
                { id: '🌙 영업 마감 (주문 조기 마감)', text: '🌙 [영업 마감] 금일 매장 영업 및 주문 접수가 마감되었습니다.' },
                { id: '🛵 배달 불가 지역 / 기상 악화', text: '🛵 [배달 불가] 기상 악화 또는 배달 불가 지역입니다.' },
                { id: '📞 고객 요청에 의한 취소', text: '📞 [고객 요청] 고객님의 유선 요청으로 주문을 취소합니다.' },
                { id: 'custom', text: '✍️ 직접 사유 입력하기' }
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedRejectReason(item.id)}
                  className={`w-full text-left p-3 rounded-xl text-xs font-bold transition-all border ${
                    selectedRejectReason === item.id
                      ? 'bg-red-950/60 border-red-500 text-white shadow-md'
                      : 'bg-[#140b09] border-[#3d2c27] text-slate-300 hover:border-red-900'
                  }`}
                >
                  {item.text}
                </button>
              ))}

              {selectedRejectReason === 'custom' && (
                <textarea
                  value={customRejectReason}
                  onChange={(e) => setCustomRejectReason(e.target.value)}
                  placeholder="고객님께 전달할 정중한 취소 사유를 입력해 주세요."
                  className="w-full h-20 bg-[#140b09] border border-[#3d2c27] focus:border-red-500 rounded-xl p-3 text-xs text-white placeholder-slate-600 focus:outline-none"
                />
              )}
            </div>

            {/* Also Pause Store Checkbox */}
            <label className="flex items-center gap-2 p-3 bg-[#140b09] border border-[#3d2c27] rounded-xl cursor-pointer hover:border-amber-700/50">
              <input
                type="checkbox"
                checked={alsoPauseStoreOnReject}
                onChange={(e) => setAlsoPauseStoreOnReject(e.target.checked)}
                className="w-4 h-4 rounded text-red-600 focus:ring-red-500"
              />
              <span className="text-xs font-bold text-amber-300">
                ⚠️ 거절과 함께 [매장 주문 일시정지 (품절)]를 즉시 켜기
              </span>
            </label>

            {/* Modal Actions */}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRejectModalOrder(null)}
                className="flex-1 h-11 bg-slate-900 border border-[#3d2c27] hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-xs transition-colors"
              >
                닫기 (취소)
              </button>
              <button
                type="button"
                onClick={confirmRejectOrder}
                className="flex-1 h-11 bg-red-600 hover:bg-red-500 text-white font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg transition-transform active:scale-95"
              >
                <X className="w-4 h-4" />
                <span>🚨 고객에게 거절 및 사유 전송</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STORE PAUSE / RESUME MODAL DIALOG */}
      {pauseModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#1c1310] border-2 border-amber-500/60 rounded-3xl p-6 w-full max-w-md space-y-5 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => setPauseModalOpen(false)}
              className="absolute top-4 right-4 text-slate-500 hover:text-white text-lg font-bold"
            >
              ×
            </button>

            <div className="space-y-1">
              <span className="text-[10px] font-black text-amber-400 bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-800 inline-block">
                매장 모바일 주문 일시정지
              </span>
              <h3 className="text-base font-black text-white">
                신규 모바일 주문 접수를 일시정지하시겠습니까?
              </h3>
              <p className="text-xs text-slate-400">
                일시정지를 켜면 고객 주문앱 화면 상단에 경고 배너가 표시되며 신규 주문 접수가 안전하게 차단됩니다.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-350 block">고객 안내 사유 문구</label>
              <input
                type="text"
                value={pauseReasonInput}
                onChange={(e) => setPauseReasonInput(e.target.value)}
                placeholder="예: 매장 주문 폭주로 인해 잠시 주문 접수를 일시 정지합니다."
                className="w-full h-10 bg-[#140b09] border border-[#3d2c27] focus:border-amber-500 rounded-xl px-3 text-xs text-white placeholder-slate-600 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPauseModalOpen(false)}
                className="flex-1 h-11 bg-slate-900 border border-[#3d2c27] hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-xs transition-colors"
              >
                닫기 (취소)
              </button>
              <button
                type="button"
                onClick={async () => {
                  await toggleStorePause(true, pauseReasonInput);
                  setPauseModalOpen(false);
                }}
                className="flex-1 h-11 bg-red-600 hover:bg-red-500 text-white font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg"
              >
                <PauseCircle className="w-4 h-4" />
                <span>일시정지 가동하기</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ⚙️ 주방 KDS 담당자 맞춤 설정 모달 (Manager Settings) */}
      {settingsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#1c1310] border-2 border-[#f39c12]/70 rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col space-y-4 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => setSettingsModalOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white text-xl font-bold"
            >
              ×
            </button>

            {/* 헤더 */}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black text-[#1a1210] bg-[#f39c12] px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                  Manager Settings
                </span>
                <span className="text-xs text-slate-400">60계치킨 강원영월점</span>
              </div>
              <h3 className="text-base font-extrabold text-white mt-1 flex items-center gap-2">
                <Settings className="w-5 h-5 text-[#f39c12]" />
                <span>주방 KDS 담당자 맞춤 운영 설정</span>
              </h3>
            </div>

            {/* 탭 네비게이션 */}
            <div className="flex items-center gap-1 border-b border-[#2d1d19] pb-2 overflow-x-auto scrollbar-none">
              <button
                type="button"
                onClick={() => setSettingsModalTab('time')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  settingsModalTab === 'time'
                    ? 'bg-[#f39c12] text-[#1a1210]'
                    : 'bg-[#140b09] text-slate-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                ⏱️ 조리/배달 시간 직접 설정
              </button>
              <button
                type="button"
                onClick={() => setSettingsModalTab('notice')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  settingsModalTab === 'notice'
                    ? 'bg-[#f39c12] text-[#1a1210]'
                    : 'bg-[#140b09] text-slate-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                📢 실시간 고객 공지 문구
              </button>
              <button
                type="button"
                onClick={() => setSettingsModalTab('soldout')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  settingsModalTab === 'soldout'
                    ? 'bg-[#f39c12] text-[#1a1210]'
                    : 'bg-[#140b09] text-slate-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                🍗 메뉴 품절 제어 ({tempSoldOutMenuIds.length})
              </button>
              <button
                type="button"
                onClick={() => setSettingsModalTab('sound')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                  settingsModalTab === 'sound'
                    ? 'bg-[#f39c12] text-[#1a1210]'
                    : 'bg-[#140b09] text-slate-400 hover:text-white border border-[#3d2c27]'
                }`}
              >
                🔊 주방 알림음 설정
              </button>
            </div>

            {/* 탭 본문 내용 (스크롤 가능) */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
              {/* 1. 시간 설정 */}
              {settingsModalTab === 'time' && (
                <div className="space-y-4">
                  <p className="text-slate-400 leading-relaxed text-[11px]">
                    여유 / 혼잡 / 피크 각 단계별로 고객 자사몰에 표시될 예상 포장 및 배달 소요 시간(분)을 담당자가 직접 숫자로 입력하여 조정할 수 있습니다.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* 여유 모드 */}
                    <div className="bg-[#140b09] border border-emerald-500/40 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-emerald-400 font-black">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                        <span>🟢 여유 모드</span>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">포장 대기 (분)</label>
                          <input
                            type="number"
                            min="5"
                            max="120"
                            value={tempCustomTimes.normal.takeoutMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              normal: { ...tempCustomTimes.normal, takeoutMin: parseInt(e.target.value) || 20 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-emerald-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">배달 대기 (분)</label>
                          <input
                            type="number"
                            min="10"
                            max="150"
                            value={tempCustomTimes.normal.deliveryMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              normal: { ...tempCustomTimes.normal, deliveryMin: parseInt(e.target.value) || 40 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-emerald-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 혼잡 모드 */}
                    <div className="bg-[#140b09] border border-amber-500/40 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-amber-400 font-black">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                        <span>🟡 혼잡 모드</span>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">포장 대기 (분)</label>
                          <input
                            type="number"
                            min="5"
                            max="120"
                            value={tempCustomTimes.busy.takeoutMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              busy: { ...tempCustomTimes.busy, takeoutMin: parseInt(e.target.value) || 35 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-amber-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">배달 대기 (분)</label>
                          <input
                            type="number"
                            min="10"
                            max="150"
                            value={tempCustomTimes.busy.deliveryMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              busy: { ...tempCustomTimes.busy, deliveryMin: parseInt(e.target.value) || 50 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-amber-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 피크 모드 */}
                    <div className="bg-[#140b09] border border-rose-500/40 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-rose-400 font-black">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                        <span>🔴 피크 모드</span>
                      </div>
                      <div className="space-y-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">포장 대기 (분)</label>
                          <input
                            type="number"
                            min="5"
                            max="120"
                            value={tempCustomTimes.peak.takeoutMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              peak: { ...tempCustomTimes.peak, takeoutMin: parseInt(e.target.value) || 50 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-rose-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">배달 대기 (분)</label>
                          <input
                            type="number"
                            min="10"
                            max="150"
                            value={tempCustomTimes.peak.deliveryMin}
                            onChange={(e) => setTempCustomTimes({
                              ...tempCustomTimes,
                              peak: { ...tempCustomTimes.peak, deliveryMin: parseInt(e.target.value) || 65 }
                            })}
                            className="w-full h-8 bg-[#1c1310] border border-[#3d2c27] focus:border-rose-500 rounded-lg px-2 font-mono text-center text-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 2. 공지 문구 설정 */}
              {settingsModalTab === 'notice' && (
                <div className="space-y-3">
                  <p className="text-slate-400 leading-relaxed text-[11px]">
                    고객 주문앱 상단에 굵게 노출될 실시간 긴급 공지 문구입니다. (비/눈, 폭설, 경기 당일 단체 주문, 조기 마감 등)
                  </p>
                  <div>
                    <input
                      type="text"
                      value={tempCustomNotice}
                      onChange={(e) => setTempCustomNotice(e.target.value)}
                      placeholder="예: 폭설로 인해 배달 대행 기사님 배차가 평소보다 지연되고 있습니다."
                      className="w-full h-11 bg-[#140b09] border border-[#3d2c27] focus:border-[#f39c12] rounded-xl px-3 text-xs text-white placeholder-slate-600 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <span className="text-[10px] font-bold text-slate-400">💡 자주 쓰는 빠른 템플릿 클릭</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        '🌧️ 비가 내려 안전 배달을 위해 평소보다 15~20분 지연될 수 있습니다.',
                        '❄️ 영월 지역 대설로 인해 배달이 지연되고 있으니 양해 부탁드립니다.',
                        '🍗 금일 단체 주문 폭주로 포장 조리에 40분 이상 소요됩니다.',
                        '⚽ 축구 경기 당일로 주문량이 많아 순차적으로 정성껏 조리 중입니다.',
                        '🔴 금일 준비된 신선육(60마리) 소진으로 조기 마감 예정입니다.',
                      ].map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setTempCustomNotice(preset)}
                          className="text-[10px] bg-[#140b09] hover:bg-[#251814] text-slate-300 border border-[#3d2c27] rounded-lg px-2 py-1 transition-colors text-left"
                        >
                          {preset}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setTempCustomNotice('')}
                        className="text-[10px] bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/50 rounded-lg px-2 py-1 transition-colors"
                      >
                        🧹 공지 지우기 (초기화)
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. 메뉴 품절 제어 */}
              {settingsModalTab === 'soldout' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-slate-400 text-[11px]">
                      스위치를 누르면 고객 자사몰에 즉시 [품절] 뱃지가 붙고 담기가 차단됩니다.
                    </p>
                    <div className="flex items-center gap-1 overflow-x-auto text-[10px]">
                      {['all', '치킨', '반반치킨', '순살세트', '부분육', '사이드', '주류', '음료'].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setSoldOutCategoryFilter(cat)}
                          className={`px-2 py-1 rounded-md font-bold transition-all ${
                            soldOutCategoryFilter === cat
                              ? 'bg-[#f39c12] text-[#1a1210]'
                              : 'bg-[#140b09] text-slate-400 border border-[#3d2c27]'
                          }`}
                        >
                          {cat === 'all' ? '전체' : cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 부위별 일괄 품절 스위치 (뼈 / 순살 / 윙봉 / 콤보) */}
                  <div className="p-2.5 rounded-xl bg-[#140b09] border border-[#3d2c27] flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-black text-amber-400">
                      🦴 부위별 일괄 품절 (치킨·반반 공통):
                    </span>
                    <div className="flex items-center gap-1.5">
                      {['뼈', '순살', '윙봉', '콤보'].map((part) => {
                        const partKey = `__part__:${part}`;
                        const isPartOut = tempSoldOutMenuIds.includes(partKey);
                        return (
                          <button
                            key={part}
                            type="button"
                            onClick={() => {
                              if (isPartOut) {
                                setTempSoldOutMenuIds(tempSoldOutMenuIds.filter(id => id !== partKey));
                              } else {
                                setTempSoldOutMenuIds([...tempSoldOutMenuIds, partKey]);
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all border ${
                              isPartOut
                                ? 'bg-rose-600 border-rose-400 text-white shadow'
                                : 'bg-[#1c1310] border-[#3d2c27] text-slate-300 hover:border-amber-500/50'
                            }`}
                          >
                            {part} {isPartOut ? '🔴 품절' : '🟢 판매'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="max-h-60 overflow-y-auto divide-y divide-[#2d1d19] border border-[#3d2c27] rounded-xl bg-[#140b09]">
                    {ALL_MENU_ITEMS
                      .filter(m => soldOutCategoryFilter === 'all' || m.category === soldOutCategoryFilter)
                      .map((menu) => {
                        const isSoldOut = tempSoldOutMenuIds.includes(menu.id);
                        return (
                          <div key={menu.id} className="p-2.5 flex flex-col gap-2 hover:bg-[#1f1715] transition-colors">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] bg-[#1c1310] px-1.5 py-0.5 rounded border border-[#3d2c27] text-slate-400">
                                  {menu.category}
                                </span>
                                <span className={`font-bold ${isSoldOut ? 'line-through text-slate-500' : 'text-white'}`}>
                                  {menu.name}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isSoldOut) {
                                    setTempSoldOutMenuIds(tempSoldOutMenuIds.filter(id => id !== menu.id));
                                  } else {
                                    setTempSoldOutMenuIds([...tempSoldOutMenuIds, menu.id]);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                                  isSoldOut
                                    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow'
                                    : 'bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-600/40 text-emerald-300'
                                }`}
                              >
                                {isSoldOut ? '🔴 전체 품절' : '🟢 판매 중'}
                              </button>
                            </div>
                            {menu.parts && menu.parts.length > 0 && !isSoldOut && (
                              <div className="flex items-center gap-1.5 flex-wrap pl-1">
                                <span className="text-[10px] text-slate-500 mr-1">부위별:</span>
                                {menu.parts.map((part) => {
                                  const menuPartKey = `${menu.id}:${part}`;
                                  const isGlobalPartOut = tempSoldOutMenuIds.includes(`__part__:${part}`);
                                  const isMenuPartOut = tempSoldOutMenuIds.includes(menuPartKey);
                                  const activeOut = isGlobalPartOut || isMenuPartOut;
                                  return (
                                    <button
                                      key={part}
                                      type="button"
                                      disabled={isGlobalPartOut}
                                      onClick={() => {
                                        if (isMenuPartOut) {
                                          setTempSoldOutMenuIds(tempSoldOutMenuIds.filter(id => id !== menuPartKey));
                                        } else {
                                          setTempSoldOutMenuIds([...tempSoldOutMenuIds, menuPartKey]);
                                        }
                                      }}
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all border ${
                                        isGlobalPartOut
                                          ? 'bg-rose-950/60 border-rose-800 text-rose-300 opacity-75 cursor-not-allowed'
                                          : activeOut
                                          ? 'bg-rose-600/90 border-rose-400 text-white'
                                          : 'bg-[#1c1310] border-[#3d2c27] text-slate-300 hover:border-slate-500'
                                      }`}
                                    >
                                      {part} {isGlobalPartOut ? '(일괄품절)' : activeOut ? '🔴' : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* 4. 사운드 설정 */}
              {settingsModalTab === 'sound' && (
                <div className="space-y-3 bg-[#140b09] border border-[#3d2c27] rounded-2xl p-4">
                  <p className="text-slate-400 text-[11px]">
                    주방 환경 소음에 맞춰 알림음 종류와 볼륨을 조정할 수 있습니다.
                  </p>
                  <div className="space-y-3">
                    <div>
                      <label className="text-[10px] font-bold text-slate-350 block mb-1">알림음 종류</label>
                      <select
                        value={soundType}
                        onChange={(e) => {
                          const val = e.target.value as any;
                          setSoundType(val);
                          if (typeof window !== 'undefined') localStorage.setItem('youngwol_kitchen_sound_type', val);
                          playAlertSound(val, volume);
                        }}
                        className="w-full h-9 bg-[#1c1310] border border-[#3d2c27] text-slate-200 text-xs font-bold rounded-xl px-3"
                      >
                        <option value="baemin">🔔 배민 스타일 띵동</option>
                        <option value="bell">🛎️ 매장 카운터 벨 (땡~~)</option>
                        <option value="siren">🚨 주방 비상 경보 (삐-삐-삐)</option>
                        <option value="fanfare">🎺 신나는 팡파레 멜로디</option>
                        <option value="voice">🗣️ 한국어 음성 안내 (TTS)</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                        <span>음량 조절</span>
                        <span className="font-mono font-bold text-[#f39c12]">{Math.round(volume * 200)}% (+6dB)</span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="1.0"
                        step="0.05"
                        value={volume}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          setVolume(val);
                          if (typeof window !== 'undefined') localStorage.setItem('youngwol_kitchen_sound_volume', String(val));
                        }}
                        className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-[#f39c12]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 하단 모달 액션 버튼 */}
            <div className="border-t border-[#2d1d19] pt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-400 font-bold">
                {settingsSaveSuccess ? '✅ 설정이 저장되고 자사몰에 전파되었습니다!' : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="px-4 h-10 bg-slate-900 border border-[#3d2c27] hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-xs"
                >
                  닫기
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await updateStoreSettingsOnServer({
                      customTimes: tempCustomTimes,
                      customNotice: tempCustomNotice,
                      soldOutMenuIds: tempSoldOutMenuIds,
                    });
                    if (ok) {
                      setSettingsSaveSuccess(true);
                      setTimeout(() => setSettingsSaveSuccess(false), 2500);
                    }
                  }}
                  className="px-5 h-10 bg-[#f39c12] hover:bg-[#e67e22] text-[#1a1210] font-black rounded-xl text-xs shadow-lg active:scale-95 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>💾 설정 저장 및 자사몰 실시간 적용</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 🔍 단골 고객 과거 주문 이력 상세 모달 (CRM Customer Modal) */}
      {selectedCrmCustomer && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#1c1310] border-2 border-[#f39c12]/60 rounded-3xl p-6 w-full max-w-lg max-h-[85vh] flex flex-col space-y-4 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => setSelectedCrmCustomer(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white text-xl font-bold"
            >
              ×
            </button>

            <div>
              <span className="text-[10px] font-black text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-800">
                Customer Order History
              </span>
              <h3 className="text-base font-extrabold text-white mt-1">
                {selectedCrmCustomer.name} 님의 과거 주문 전체 내역
              </h3>
              <p className="text-xs font-mono text-slate-400">
                전화번호: {selectedCrmCustomer.phone}
              </p>
            </div>

            {/* 주문 이력 목록 */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
              {orders
                .filter(o => normalizePhoneDigits(o.phone) === normalizePhoneDigits(selectedCrmCustomer.phone))
                .map((o, idx) => (
                  <div key={idx} className="bg-[#140b09] border border-[#3d2c27] rounded-xl p-3.5 space-y-2">
                    <div className="flex justify-between items-center border-b border-[#2d1d19] pb-2 text-[11px]">
                      <span className="font-mono text-slate-400">#{o.id.slice(-6)} • {o.timestamp}</span>
                      <div className="flex items-center gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          o.orderType === 'takeout' ? 'bg-[#f39c12]/20 text-[#f39c12]' : 'bg-emerald-500/20 text-emerald-400'
                        }`}>
                          {o.orderType === 'takeout' ? '포장' : '배달'}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          o.status === 'done' ? 'bg-emerald-500/20 text-emerald-400' : o.status === 'cancelled' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'
                        }`}>
                          {o.status === 'done' ? '완료' : o.status === 'cancelled' ? '거절' : '조리/대기'}
                        </span>
                        <button
                          type="button"
                          disabled={isTrashBusy}
                          onClick={() => handleDeleteSingleOrder(o.id, o.name)}
                          className="ml-1 px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-800 border border-rose-700/60 text-rose-300 hover:text-white text-[10px] font-bold transition-colors disabled:opacity-50"
                          title="이 주문만 30일 안전 복구함으로 이동"
                        >
                          🗑️ 삭제
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {o.items.map((it, iIdx) => (
                        <div key={iIdx} className="flex justify-between text-slate-200 text-xs">
                          <span>{it.name} [{it.type}]</span>
                          <span className="font-mono">{it.quantity}개 ({(it.price * it.quantity).toLocaleString()}원)</span>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-[#2d1d19] pt-1.5 flex justify-between items-center text-xs font-bold">
                      <span className="text-slate-400">결제 금액 (적립)</span>
                      <span className="text-white">
                        {o.total.toLocaleString()}원 <span className="text-[#f39c12] text-[10px] font-black">(+{o.rewardPoints || Math.round(o.total * 0.02)}P)</span>
                      </span>
                    </div>
                  </div>
                ))}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setSelectedCrmCustomer(null)}
                className="w-full h-10 bg-slate-900 border border-[#3d2c27] hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-xs"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 30일 안전 복구함(임시 휴지통) 모달 */}
      {showTrashModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#1c1310] border-2 border-amber-500/60 rounded-3xl p-6 w-full max-w-lg max-h-[85vh] flex flex-col space-y-4 shadow-2xl relative text-left">
            <button
              type="button"
              onClick={() => setShowTrashModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white text-xl font-bold"
            >
              ×
            </button>

            <div>
              <span className="text-[10px] font-black text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-800">
                30-Day Safe Recovery Bin
              </span>
              <h3 className="text-base font-extrabold text-white mt-1">
                🗑️ 30일 안전 복구함 (임시 휴지통)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                실수로 삭제한 진짜 손님 주문도 30일 이내에는 언제든 클릭 한 번으로 즉시 복구됩니다.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-xs">
              {trashOrders.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  현재 30일 안전 복구함에 보관 중인 삭제 주문이 없습니다.
                </div>
              ) : (
                trashOrders.map((t) => {
                  const remainDays = getTrashRemainingDays(t.removedAt);
                  return (
                    <div key={t.id} className="bg-[#140b09] border border-[#3d2c27] rounded-xl p-3.5 flex items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-white">{t.name || '고객'}</span>
                          <span className="font-mono text-[11px] text-slate-400">{t.phone}</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                            D-{remainDays}일 남음
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-300 truncate">
                          {(t.items || []).map(it => `${it.name}×${it.quantity}`).join(', ') || `#${t.id.slice(-6)}`}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {(t.total || 0).toLocaleString()}원 • {t.timestamp}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isTrashBusy}
                        onClick={() => handleRestoreOrder(t.id)}
                        className="shrink-0 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black rounded-lg transition-all disabled:opacity-50"
                      >
                        ♻️ 즉시 복구
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowTrashModal(false)}
                className="w-full h-10 bg-slate-900 border border-[#3d2c27] hover:bg-slate-800 text-slate-300 font-bold rounded-xl text-xs"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
