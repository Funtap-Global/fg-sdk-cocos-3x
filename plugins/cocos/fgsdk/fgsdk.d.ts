// fgsdk.d.ts — Type contract cho FGSDK bridge (Funtap Global SDK, logic = Unity 4.1.0) trên Cocos Creator 3.x.
//
// File AMBIENT (global, không import/export) — mô tả public API + type dùng làm tài liệu
// và cho project chỉ nhúng fgsdk.js đã build. Khi dùng trực tiếp fgsdk.ts thì import type
// từ đó (fgsdk.ts tự export type riêng, không phụ thuộc file này). JSDoc chi tiết ở fgsdk.ts.
//
// Cơ chế: kênh string `jsb.bridge` (JsbBridge) — KHÔNG có JSB se:: binding tay.

/** Thông tin 1 quảng cáo đi kèm ad event. Field verbatim `FGAdsInfo` Unity. */
interface FGAdsInfo {
  AdID: string;
  AdFormat: string;
  NetworkName: string;
  NetworkPlacement: string;
  Placement: string;
  CreativeIdentifier: string;
  Revenue: number;
  RevenuePrecision: string;
  LatencyMillis: number;
  DspName: string;
}

/**
 * FGEvent.ProviderType (tên verbatim). AppLovin không còn là provider (4.1.0).
 * `"Facebook"`: lõi 4.1.0 đã gỡ Facebook (2026-10-08; Cocos 3.x ≤ 1.0.7 / Flutter ≤ 1.0.5 đã phát hành vẫn còn) — giá trị giữ
 * để code game cũ biên dịch. Event chỉ định riêng `["Facebook"]` KHÔNG tới provider analytics nào (Firebase / AppsFlyer),
 * không lọt sang provider khác. NHƯNG mirror AppLovin của SDK chạy sau router cho MỌI event, không xét `providers` (chỉ khi
 * MAX đã init) ⇒ event cùng tên vẫn lên AppLovin: `level_start`, `level_end` (success "true" → level_complete),
 * `resource_source` / `resource_sink` (→ virtual_resource_transaction), `tut_action` (name "success" → tutorial_complete),
 * `ad_revenue_sdk` (→ ad_view), `ad_click`. Vd `logEvent("level_start", {level: 3}, ["Facebook"])` → AppLovin level_start.
 */
type ProviderType = "Firebase" | "AppsFlyer" | "Facebook";

/** Bag param — số nguyên → int_value, số có phần thập phân → double_value (JS: 5 và 5.0 đều là số nguyên). */
type FGParams = Record<string, string | number | boolean | null>;

/**
 * Vị trí MRec: `{x,y}` = TÂM MRec, pixel màn hình, gốc DƯỚI-TRÁI. Số = preset theo provider đang giữ MRec:
 * MAX 0 TopLeft·1 TopCenter·2 TopRight·3 Centered·4 CenterLeft·5 CenterRight·6 BottomLeft·7 BottomCenter·8 BottomRight;
 * AdMob 0 Top·1 Bottom·2 TopLeft·3 TopRight·4 BottomLeft·5 BottomRight·6 Center.
 */
type MRecPosition = number | { x: number; y: number };

/** Hàm hủy đăng ký listener. */
type FGUnsubscribe = () => void;

/** Nguồn người chơi (AppsFlyer). */
type FGUserSource = "Unknown" | "Organic" | "Campaign";

/** Lý do rewarded không trả thưởng. */
type FGRewardFailReason = "disabled" | "not_ready" | "sdk_not_ready" | "user_closed" | "display_failed" | string;

/** Handler pause riêng của game khi native full màn hiện/đóng. */
type FGNativePauseHandler = (paused: boolean) => void;

/**
 * Kết quả purchase (tên verbatim enum Unity). `Pending` chưa phải kết quả cuối: callback được gọi lại khi tiền về.
 * Native gửi tên lạ thì wrapper coi là `Failed`.
 */
type FGPurchaseStatus =
  | "Success" | "Pending" | "Cancelled" | "PaymentDeclined" | "AlreadyOwned"
  | "ProductNotFound" | "StoreUnavailable" | "NotInitialized" | "Failed";
/** Hằng tên = giá trị, vd `FGPurchaseStatus.Success === "Success"`. */
declare const FGPurchaseStatus: { readonly [K in FGPurchaseStatus]: K };

/** Callback của purchase. `message` chỉ để log. */
type FGPurchaseCallback = (status: FGPurchaseStatus, message: string) => void;

/** Handler đơn về ngoài lượt mua. Đồng bộ, `true` = đã cộng đồ (SDK confirm đơn). */
type FGPurchaseHandler = (productId: string, orderId: string) => boolean;

/** Pha giá subscription. recurrenceMode: 1 lặp vô hạn (giá thường) · 2 lặp N kỳ (giới thiệu) · 3 một lần (trial). */
interface FGPricePhase {
  price: string;
  priceMicros: number;
  billingPeriod: string;
  billingCycleCount: number;
  recurrenceMode: number;
}
/** Một cách mua. `offerId === null` = giá thường. */
interface FGOffer {
  offerId: string | null;
  basePlanId: string | null;
  price: string;
  priceMicros: number;
  discountPercent: number | null;
  tags: string[];
  phases: FGPricePhase[];
}
/** `price` = giá trả nếu bấm mua lúc này; không ưu đãi thì `originalPrice === price`. `priceMicros` = giá × 1e6. */
interface FGProductInfo {
  productId: string;
  type: "consumable" | "nonConsumable" | "subscription";
  title: string;
  currency: string;
  price: string;
  priceMicros: number;
  originalPrice: string;
  originalPriceMicros: number;
  hasDiscount: boolean;
  discountPercent: number | null;
  offerId: string | null;
  offers: FGOffer[];
}

declare namespace FGSDK {
  // ── Core ──
  function getSdkVersion(): Promise<string>;
  function isInit(): Promise<boolean>;
  /** Gọi 1 lần khi SDK ready (đăng ký muộn → gọi ngay). */
  function onSDKReady(h: () => void): FGUnsubscribe;
  function getUserId(): Promise<string>;
  function isFromUACampaign(): Promise<boolean>;
  function getUserSource(): Promise<FGUserSource>;
  function getMediaSource(): Promise<string>;
  function getCampaignName(): Promise<string>;
  /** USD/impression inter đầu tiên; chưa có → -1. */
  function getFirstInterEcpm(): Promise<number>;
  /** USD/impression rewarded đầu tiên; chưa có → -1. */
  function getFirstRewardEcpm(): Promise<number>;
  function showPrivacyOptionsForm(): Promise<boolean>;
  function isConsentFormAvailable(): Promise<boolean>;
  function canRequestAds(): Promise<boolean>;
  function hasConsentForAds(): Promise<boolean>;
  function resetConsentState(): void;
  function isRemoveAds(): Promise<boolean>;
  /** QA: Mediation Debugger của AppLovin MAX. */
  function showMediationDebugger(): void;
  /** QA: Ad Inspector của AdMob (Android, test device). */
  function openAdInspector(): void;

  // ── Tracking ──
  /**
   * @param providers BỎ TRỐNG = CHỈ Firebase (Android lẫn iOS — native gán [Firebase]), không phải tất cả; cần AppsFlyer
   *   thì truyền ["AppsFlyer"] / ["Firebase", "AppsFlyer"]. Tên phân biệt hoa thường; tên lạ / "AppLovin" bị native bỏ + log
   *   (không rơi về Firebase); mảng không còn tên hợp lệ (kể cả []) hoặc chỉ ["Facebook"] → không provider analytics nào nhận.
   *   Mirror AppLovin không phụ thuộc `providers` — xem ProviderType.
   */
  function logEvent(name: string, params?: FGParams, providers?: ProviderType[]): void;
  function setUserProperties(props: FGParams): void;
  function logLevelStart(level: number, playCount: number, loseCount: number, playMode: string, extra?: FGParams): void;
  /** playDuration số nguyên (long). */
  function logLevelEnd(level: number, playCount: number, loseCount: number, playMode: string, playDuration: number, success: boolean, reason: string, extra?: FGParams): void;
  /** amount/balance số nguyên. */
  function logEarnResource(playMode: string, level: number, itemType: string, name: string, amount: number, earnPlacement: string, item: string, booster: string, balance: number, extra?: FGParams): void;
  /** amount/balance số nguyên. */
  function logSpendResource(playMode: string, level: number, itemType: string, name: string, amount: number, spendPlacement: string, spendReason: string, item: string, booster: string, balance: number, extra?: FGParams): void;
  function logTutorial(actionName: string, actionValue: string, extra?: FGParams): void;
  /** `game_shop_enter` → AppLovin. */
  function logShopEnter(): void;
  function logLoadingStart(placement: string, extra?: FGParams): void;
  function logLoadingEnd(placement: string, isLoad: boolean, loadTime: number, extra?: FGParams): void;
  /** level số thực. */
  function logIAPShow(playMode: string, level: number, location: string, type: string, productId: string, extra?: FGParams): void;
  /** level số thực. */
  function logIAPClick(playMode: string, level: number, location: string, type: string, productId: string, extra?: FGParams): void;

  // ── Ads ── `group` (AdMob) luôn là tham số CUỐI.
  function loadInterstitial(group?: string): void;
  function isInterstitialReady(group?: string): Promise<boolean>;
  /** Resolve đúng 1 lần: ad đóng hoặc không hiện được. */
  function showInterstitial(placement: string, playMode: string, level: number, params?: FGParams, group?: string): Promise<void>;
  function loadRewarded(): void;
  function isRewardedReady(): Promise<boolean>;
  /** Resolve CHỈ khi có thưởng; không thưởng → onFailed(reason). */
  function showRewarded(placement: string, playMode: string, level: number, params?: FGParams, onFailed?: (reason: FGRewardFailReason) => void): Promise<void>;
  function loadAppOpen(group?: string): void;
  function isAppOpenReady(group?: string): Promise<boolean>;
  function showAppOpen(placement: string, playMode: string, level: number, params?: FGParams, group?: string): void;
  function loadBanner(): void;
  /** Không tự nạp — hiện khi provider nạp xong. */
  function showBanner(placement: string, playMode: string, level: number, params?: FGParams): void;
  function hideBanner(): void;
  function loadMRec(): void;
  function showMRec(placement: string, playMode: string, level: number, params?: FGParams, position?: MRecPosition): void;
  function updateMRecPosition(position: MRecPosition): void;
  function hideMRec(): void;
  function destroyMRec(): void;
  function isMRecReady(): Promise<boolean>;
  /** px: x = rộng, y = cao. */
  function getMRecSize(): Promise<{ x: number; y: number }>;
  function removeAds(): void;

  // ── Native advance (Android) ──
  function isNativeAdsAvailable(): Promise<boolean>;
  function loadNativeAd(group: string): void;
  function isNativeAdReady(group: string): Promise<boolean>;
  /** Resolve đúng 1 lần khi đóng / không hiện được. */
  function showNativeInter(group: string, playMode?: string, level?: number, placement?: string): Promise<void>;
  function showNativeInline(group: string, playMode?: string, level?: number, placement?: string): void;
  function hideNativeAd(group: string): void;
  function setNativeExpanded(group: string, expanded: boolean): void;
  function isNativeExpanded(group: string): Promise<boolean>;
  /** null = mặc định director.pause()/resume(). */
  function setNativePauseHandler(fn: FGNativePauseHandler | null): void;

  // ── RemoteConfig ──
  function getRemoteConfigInt(key: string, def?: number): Promise<number>;
  function getRemoteConfigBool(key: string, def?: boolean): Promise<boolean>;
  function getRemoteConfigString(key: string, def?: string): Promise<string>;
  /** ⇔ GetRemoteConfigValue<T>: JSON → object; thiếu/lỗi → def. */
  function getRemoteConfigValue<T>(key: string, def: T): Promise<T>;
  function isRemoteConfigReady(): Promise<boolean>;

  // ── IAP ──
  function activateRemoveAds(): void;
  /**
   * Callback có thể chạy 2 lần: `Pending` rồi `Success` khi tiền về trong phiên. Không có native: `NotInitialized`.
   * Mỗi đơn chỉ vào một chỗ (callback này hoặc handler của setPurchaseHandler).
   */
  function purchase(productId: string, location: string, playMode: string, level: number, callback: FGPurchaseCallback, offerId?: string): void;
  /**
   * @returns [ok, transactionId]. Đơn chờ thanh toán: Promise tiếp tục chờ, tiền về trong phiên thì resolve true.
   * `offerId` bỏ trống = mua offer đang hiện; offer không tồn tại ⇒ lỗi "Offer not found".
   */
  function buyProduct(productId: string, location: string, playMode: string, level: number, offerId?: string): Promise<[boolean, string]>;
  /** Gọi một lần lúc khởi động, sau khi load save. Gọi lại là thay handler, null là bỏ. */
  function setPurchaseHandler(handler: FGPurchaseHandler | null): void;
  function restorePurchases(): Promise<boolean>;
  function productIsPurchased(productId: string): Promise<boolean>;
  function getProductPurchaseCount(productId: string): Promise<number>;
  function getProductTitle(productId: string): Promise<string>;
  function getProductPrice(productId: string): Promise<string>;
  /** Giá gốc + ưu đãi + offer. Chưa load store / không có product → null. iOS: `price` luôn là giá thường. */
  function getProductInfo(productId: string): Promise<FGProductInfo | null>;

  // ── Deeplink ── @returns [action, value] hoặc null.
  function getDeeplinkResult(): Promise<[string, number] | null>;

  // ── Event subscribe ── mọi hàm on* trả về FGUnsubscribe.
  /** Raw ad event. format: interstitial|app_open|reward|banner|mrec. */
  function onAdEvent(format: string, name: string, handler: (info: FGAdsInfo | null) => void): FGUnsubscribe;

  // Interstitial — request = adUnitId lúc nạp; failed_to_load = null.
  function onInterstitialRequest(h: (adUnitId: string) => void): FGUnsubscribe;
  function onInterstitialLoaded(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onInterstitialFailedToLoad(h: (info: null) => void): FGUnsubscribe;
  function onInterstitialShown(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onInterstitialFailedToShow(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onInterstitialClicked(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onInterstitialClosed(h: (info: FGAdsInfo) => void): FGUnsubscribe;

  // AppOpen
  function onAppOpenRequest(h: (adUnitId: string) => void): FGUnsubscribe;
  function onAppOpenLoaded(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onAppOpenFailedToLoad(h: (info: null) => void): FGUnsubscribe;
  function onAppOpenShown(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onAppOpenFailedToShow(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onAppOpenClicked(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onAppOpenClosed(h: (info: FGAdsInfo) => void): FGUnsubscribe;

  // Rewarded
  function onRewardedRequest(h: (adUnitId: string) => void): FGUnsubscribe;
  function onRewardedLoaded(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onRewardedFailedToLoad(h: (info: null) => void): FGUnsubscribe;
  function onRewardedShown(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onRewardedFailedToShow(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onRewardedClicked(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onRewardedClosed(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onRewardedCompleted(h: (info: FGAdsInfo) => void): FGUnsubscribe;

  // Banner — shown/hidden = null.
  function onBannerRequest(h: (adUnitId: string) => void): FGUnsubscribe;
  function onBannerLoaded(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onBannerFailedToLoad(h: (info: null) => void): FGUnsubscribe;
  function onBannerShown(h: (info: null) => void): FGUnsubscribe;
  function onBannerHidden(h: (info: null) => void): FGUnsubscribe;
  function onBannerClicked(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onBannerRevenuePaid(h: (info: FGAdsInfo) => void): FGUnsubscribe;

  // MRec — shown/hidden = null.
  function onMRecRequest(h: (adUnitId: string) => void): FGUnsubscribe;
  function onMRecLoaded(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onMRecFailedToLoad(h: (info: null) => void): FGUnsubscribe;
  function onMRecShown(h: (info: null) => void): FGUnsubscribe;
  function onMRecHidden(h: (info: null) => void): FGUnsubscribe;
  function onMRecClicked(h: (info: FGAdsInfo) => void): FGUnsubscribe;
  function onMRecRevenuePaid(h: (info: FGAdsInfo) => void): FGUnsubscribe;

  // IAP callbacks
  function onIAPInitialized(h: (ok: boolean) => void): FGUnsubscribe;
  function onPurchaseProcessing(h: (productId: string) => void): FGUnsubscribe;
  function onPurchaseCompleted(h: (productId: string, txId: string) => void): FGUnsubscribe;
  function onPurchaseFailed(h: (productId: string, reason: string) => void): FGUnsubscribe;
  function onRestorePurchasesCompleted(h: (ok: boolean) => void): FGUnsubscribe;

  // RemoteConfig / attribution / native pause
  function onRemoteConfigFetched(h: () => void): FGUnsubscribe;
  function onUserSourceResolved(h: (source: FGUserSource) => void): FGUnsubscribe;
  function onNativePause(h: (paused: boolean) => void): FGUnsubscribe;
}

/** Kênh string Cocos native (com.cocos.lib.JsbBridge / iOS JsbBridgeWrapper). */
interface JsbBridge {
  sendToNative(arg0: string, arg1?: string): void;
  onNative: ((arg0: string, arg1?: string) => void) | null;
}
declare const jsb: { bridge: JsbBridge } | undefined;
