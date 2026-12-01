// fgsdk.ts — Wrapper TS gọi native FGSDK (Funtap Global SDK, logic = Unity 4.1.0) qua kênh string `jsb.bridge`.
//
// Không có JSB se:: binding tay. Toàn bộ giao tiếp là 1 chuỗi JSON theo protocol của
// FGBridgeCore (Android: native/android/.../bridge/FGBridgeCore.kt · iOS: FGBridgeCoreIOS.mm):
//   JS→native : sendToNative("fgsdk", JSON.stringify({ m, args, cb? }))
//   native→JS : onNative("fgsdk", jsonString) với:
//     { e:"ret", cb, v }                       → kết quả getter / callback 1 lần
//     { e:"ret", cb, v, keep:true }            → kết quả chưa cuối (purchase Pending), giữ cb cho lần gọi sau
//     { e:"failed", cb, v:reason }             → callback thất bại (showRewarded → onFailed)
//     { e:"ad.<format>.<name>", info }         → ad event (info = FGAdsInfo | null); *.request có { args:[adUnitId] }
//     { e:"iap.<name>", args:[...] }           → iap callback
//     { e:"iap.purchaseHandler", args:[id, productId, orderId] } → hỏi handler của game, trả purchaseHandlerResult {id, granted}
//     { e:"sdk.ready" } · { e:"remoteconfig.fetched" }
//     { e:"attribution.user_source_resolved", args:[0|1|2] }
//     { e:"native.pause", paused }             → native full màn đang hiện → dừng/chạy lại game
//
// ⚠️ jsb.bridge.onNative là SINGLE handler toàn cục. Nếu game dùng jsb.bridge cho namespace
//    khác, wrapper này CHAIN handler cũ (arg0 != "fgsdk" → gọi handler trước đó). Nhưng nếu
//    game set jsb.bridge.onNative SAU khi FGSDK khởi tạo thì sẽ ghi đè → hãy import fgsdk.ts
//    (hoặc gọi 1 API bất kỳ) SAU cùng, hoặc tự chain lại.

import { director } from "cc";

// Version của WRAPPER/extension Cocos (≠ getSdkVersion() = version native SDK, vd "4.1.0").
// Đồng bộ tay với package.json "version" của extension khi bump.
export const FGSDK_COCOS_VERSION = "4.1.5";

/**
 * Thông tin 1 quảng cáo đi kèm ad event (field verbatim `FGAdsInfo` Unity).
 * `AdFormat`: MAX = nhãn MAX (`INTER`, `REWARDED`, `APPOPEN`, `BANNER`/`LEADER`, `MREC`);
 * AdMob = `interstitial` | `reward` | `app_open` | `banner` | `mrec`.
 */
export interface FGAdsInfo {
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
 * `FGEvent.ProviderType` (tên verbatim). AppLovin KHÔNG còn là provider (4.1.0) — truyền vào sẽ bị native bỏ qua + log.
 * `"Facebook"`: lõi 4.1.0 đã gỡ Facebook (2026-10-08; Cocos 3.x ≤ 1.0.7 / Flutter ≤ 1.0.5 đã phát hành vẫn còn) — giá trị giữ
 * để code game cũ biên dịch. Event chỉ định riêng `["Facebook"]` KHÔNG tới provider analytics nào (Firebase / AppsFlyer),
 * không lọt sang provider khác. NHƯNG mirror AppLovin của SDK chạy sau router cho MỌI event, không xét `providers` (chỉ khi
 * MAX đã init) ⇒ event cùng tên vẫn lên AppLovin: `level_start`, `level_end` (success "true" → level_complete),
 * `resource_source` / `resource_sink` (→ virtual_resource_transaction), `tut_action` (name "success" → tutorial_complete),
 * `ad_revenue_sdk` (→ ad_view), `ad_click`. Vd `logEvent("level_start", {level: 3}, ["Facebook"])` → AppLovin level_start.
 */
export type ProviderType = "Firebase" | "AppsFlyer" | "Facebook";
/**
 * Bag param cho event / user property. Số nguyên → native gửi dạng số nguyên (Firebase `int_value`), số có phần thập phân
 * → số thực (`double_value`). ⚠️ JS không phân biệt `5` với `5.0` (đều gửi `5` ⇒ số nguyên).
 */
export type FGParams = Record<string, string | number | boolean | null>;
/** Vị trí MRec: số = preset (bảng ở `showMRec`); `{x,y}` = TÂM MRec theo pixel màn hình, gốc DƯỚI-TRÁI. */
export type MRecPosition = number | { x: number; y: number };
export type FGUnsubscribe = () => void;
/** Nguồn người chơi (AppsFlyer `af_status`): `Unknown` = chưa có kết luận. */
export type FGUserSource = "Unknown" | "Organic" | "Campaign";
/** Lý do rewarded KHÔNG trả thưởng (verbatim Unity 4.1.0). */
export type FGRewardFailReason = "disabled" | "not_ready" | "sdk_not_ready" | "user_closed" | "display_failed" | string;
/** Handler pause riêng của game: `paused=true` lúc native full màn hiện, `false` lúc đóng. */
export type FGNativePauseHandler = (paused: boolean) => void;
/**
 * Kết quả của `purchase` (tên verbatim enum `FGPurchaseStatus` Unity 4.1.1). Giá trị chính là tên, so sánh bằng
 * `status === FGPurchaseStatus.Success` hoặc `status === "Success"` đều được.
 * - `Success`: đã trả tiền, cộng đồ.
 * - `Pending`: chờ thanh toán (thẻ, tiền mặt xử lý chậm, Ask to Buy, hoặc đơn trước của gói này còn đang chờ). Chưa phải
 *   kết quả cuối, callback sẽ được gọi lại.
 * - `Cancelled`: người chơi huỷ. Đóng popup, không báo lỗi.
 * - `PaymentDeclined`: thanh toán bị từ chối.
 * - `AlreadyOwned`: gói non-consumable đã mua.
 * - `ProductNotFound`: product id không có trên store hoặc chưa khai trong `iap_packs.json`.
 * - `StoreUnavailable`: không kết nối được store.
 * - `NotInitialized`: IAP chưa init xong, hoặc không có module IAP. Thử lại sau.
 * - `Failed`: lỗi khác.
 */
export const FGPurchaseStatus = {
  Success: "Success",
  Pending: "Pending",
  Cancelled: "Cancelled",
  PaymentDeclined: "PaymentDeclined",
  AlreadyOwned: "AlreadyOwned",
  ProductNotFound: "ProductNotFound",
  StoreUnavailable: "StoreUnavailable",
  NotInitialized: "NotInitialized",
  Failed: "Failed",
} as const;
export type FGPurchaseStatus = typeof FGPurchaseStatus[keyof typeof FGPurchaseStatus];
/** Callback của `purchase`. `message` là chi tiết tiếng Anh để log, câu hiện cho người chơi thì game tự map từ `status`. */
export type FGPurchaseCallback = (status: FGPurchaseStatus, message: string) => void;
/**
 * Handler nhận đơn về ngoài lượt mua (`setPurchaseHandler`). Chạy đồng bộ: trả `true` khi đã cộng đồ xong.
 * Hàm `async` trả Promise nên bị coi là `false`.
 */
export type FGPurchaseHandler = (productId: string, orderId: string) => boolean;

/**
 * Một pha giá của subscription (trial → giá giới thiệu → giá thường). `recurrenceMode`: 1 lặp vô hạn (giá thường) ·
 * 2 lặp `billingCycleCount` kỳ (giá giới thiệu) · 3 một lần (trial / trả trước).
 */
export interface FGPricePhase {
  price: string;
  priceMicros: number;
  /** ISO 8601: `P1W`, `P1M`, `P1Y`… */
  billingPeriod: string;
  billingCycleCount: number;
  recurrenceMode: number;
}
/** Một cách mua của product. `offerId === null` là giá thường. */
export interface FGOffer {
  offerId: string | null;
  /** Chỉ subscription Android: base plan chứa offer. Truyền vào `offerId` của buy/purchase để mua base plan khác. */
  basePlanId: string | null;
  /** Giá trả ở lần thanh toán đầu (subscription có trial ⇒ 0). */
  price: string;
  priceMicros: number;
  discountPercent: number | null;
  tags: string[];
  /** Chỉ subscription. */
  phases: FGPricePhase[];
}
/**
 * Kết quả `getProductInfo`. Mọi giá đọc trực tiếp từ store, đã theo tiền tệ quốc gia của tài khoản store.
 * `price`/`priceMicros` là giá người chơi trả NẾU BẤM MUA LÚC NÀY (cũng là `getProductPrice`); không có ưu đãi thì
 * `originalPrice === price`. `priceMicros` = giá × 1.000.000 — dùng số này để tính, đừng parse chuỗi `price`.
 */
export interface FGProductInfo {
  productId: string;
  type: "consumable" | "nonConsumable" | "subscription";
  title: string;
  /** Mã ISO 4217: "USD", "VND"… */
  currency: string;
  price: string;
  priceMicros: number;
  originalPrice: string;
  originalPriceMicros: number;
  hasDiscount: boolean;
  discountPercent: number | null;
  /** Offer đang làm `price` (null = giá thường). `buyProduct`/`purchase` không truyền offerId thì mua offer này. */
  offerId: string | null;
  offers: FGOffer[];
}

// jsb là global do Cocos native inject; web/editor không có.
declare const jsb: { bridge: JsbBridge } | undefined;
interface JsbBridge {
  sendToNative(arg0: string, arg1?: string): void;
  onNative: ((arg0: string, arg1?: string) => void) | null;
}

const NS = "fgsdk";

let cbSeq = 0;
const cbMap = new Map<string, (v: any) => void>();
const failMap = new Map<string, (reason: string) => void>();
const listeners = new Map<string, Set<(...a: any[]) => void>>();

let warned = false;
function available(): boolean {
  const ok = typeof jsb !== "undefined" && !!jsb && !!jsb.bridge;
  if (!ok && !warned) {
    warned = true;
    console.warn("[FGSDK] native not available (web/editor) — no-op, getter trả default.");
  }
  return ok;
}

function safe(fn: () => void): void {
  try { fn(); } catch (err) { console.error("[FGSDK] listener error", err); }
}

function dispatchLocal(e: string, payload: any[]): void {
  const set = listeners.get(e);
  if (!set || set.size === 0) return;
  Array.from(set).forEach((h) => safe(() => h(...payload)));
}

// ── sdk.ready: native chỉ bắn 1 lần (thường TRƯỚC khi script kịp nghe) → wrapper nhớ cờ + hỏi isInit ──
let sdkReady = false;
let sdkReadyProbing = false;
function fireSdkReady(): void {
  if (sdkReady) return;
  sdkReady = true;
  dispatchLocal("sdk.ready", []);
}

// ── native.pause (QD10): mặc định dừng director; game thay bằng setNativePauseHandler ──
let pauseHandler: FGNativePauseHandler | null = null;
let pausedByDefault = false;
function handleNativePause(paused: boolean): void {
  if (paused) {
    if (pauseHandler) {
      const h = pauseHandler;
      safe(() => h(true));
    } else if (!director.isPaused()) {
      // Như Unity lưu timeScale cũ: game đã tự pause thì lúc đóng ad KHÔNG resume hộ.
      director.pause();
      pausedByDefault = true;
    }
  } else {
    if (pausedByDefault) {
      pausedByDefault = false;
      director.resume();
    }
    if (pauseHandler) {
      const h = pauseHandler;
      safe(() => h(false));
    }
  }
  dispatchLocal("native.pause", [paused]);
}

function toUserSource(n: any): FGUserSource {
  return n === 1 ? "Organic" : n === 2 ? "Campaign" : "Unknown";
}

/** Tên lạ từ native (bản native mới hơn wrapper) thì coi là `Failed`, game không kẹt ở nhánh nào. */
function toPurchaseStatus(s: any): FGPurchaseStatus {
  return typeof s === "string" && Object.prototype.hasOwnProperty.call(FGPurchaseStatus, s)
    ? (s as FGPurchaseStatus) : FGPurchaseStatus.Failed;
}

// ── setPurchaseHandler: native hỏi qua event iap.purchaseHandler, wrapper trả lời bằng purchaseHandlerResult ──
let purchaseHandler: FGPurchaseHandler | null = null;
// orderId handler đã trả true trong phiên. Gọi setPurchaseHandler lại khi câu trả lời còn trên đường về native thì native
// bỏ id cũ và hỏi lại cùng đơn với id mới: trả true luôn, không gọi handler lần 2 (cộng đồ 2 lần).
const grantedOrders = new Set<string>();
function handlePurchaseOrder(args: any): void {
  const a: any[] = Array.isArray(args) ? args : [];
  const id = a[0] == null ? "" : String(a[0]);
  const productId = typeof a[1] === "string" ? a[1] : "";
  const orderId = typeof a[2] === "string" ? a[2] : "";
  let granted = false;
  const h = purchaseHandler;
  if (orderId !== "" && grantedOrders.has(orderId)) {
    granted = true;
  } else if (h) {
    // Lỗi trong handler = chưa giao. SDK giữ đơn, chưa confirm, store trả lại ở lần mở app sau.
    try { granted = h(productId, orderId) === true; } catch (err) { console.error("[FGSDK] purchase handler error", err); }
    if (granted && orderId !== "") grantedOrders.add(orderId);
  }
  voidCall("purchaseHandlerResult", { id, granted });
}

let installed = false;
function ensureInstalled(): void {
  if (installed || !available()) return;
  installed = true;
  const bridge = (jsb as { bridge: JsbBridge }).bridge;
  const prev = bridge.onNative; // chain: giữ handler namespace khác nếu có
  bridge.onNative = (arg0?: string, arg1?: string) => {
    if (arg0 !== NS) { if (prev) prev(arg0 as string, arg1); return; }
    let msg: any;
    try { msg = JSON.parse(arg1 || "{}"); } catch { return; }
    const e: string = msg.e;
    if (e === "ret") {
      const r = cbMap.get(msg.cb);
      // keep:true = kết quả chưa cuối (purchase Pending). Giữ cb để lần sau cùng callback đó nhận Success.
      if (msg.keep !== true) { cbMap.delete(msg.cb); failMap.delete(msg.cb); }
      if (r) r(msg.v);
      return;
    }
    if (e === "failed") {
      const f = failMap.get(msg.cb);
      cbMap.delete(msg.cb); failMap.delete(msg.cb); // Promise không bao giờ resolve (QD11) — bỏ tham chiếu
      if (f) safe(() => f(String(msg.v)));
      return;
    }
    if (e === "sdk.ready") { fireSdkReady(); return; }
    if (e === "native.pause") { handleNativePause(!!msg.paused); return; }
    if (e === "iap.purchaseHandler") { handlePurchaseOrder(msg.args); return; }
    const payload: any[] = ("info" in msg) ? [msg.info] : (Array.isArray(msg.args) ? msg.args : []);
    dispatchLocal(e, payload);
  };
}

function send(m: string, args?: Record<string, any>, cb?: string): void {
  ensureInstalled();
  (jsb as { bridge: JsbBridge }).bridge.sendToNative(NS, JSON.stringify({ m, args: args || {}, cb }));
}

/** Method void (không callback). No-op nếu native không có. */
function voidCall(m: string, args?: Record<string, any>): void {
  if (!available()) return;
  send(m, args);
}

/** Method có kết quả 1 lần (getter / show* / buy). Fallback → resolve `def`. */
function call<T>(m: string, args: Record<string, any> | undefined, def: T, onFailed?: (reason: string) => void): Promise<T> {
  if (!available()) return Promise.resolve(def);
  return new Promise<T>((resolve) => {
    const id = String(++cbSeq);
    cbMap.set(id, (v) => resolve(v as T));
    if (onFailed) failMap.set(id, onFailed);
    send(m, args, id);
  });
}

/** Method mà native có thể trả nhiều lần cho cùng cb (`ret` có `keep:true`). Không có native thì gọi `onUnavailable`. */
function callEach(m: string, args: Record<string, any>, onValue: (v: any) => void, onUnavailable: () => void): void {
  if (!available()) { Promise.resolve().then(() => safe(onUnavailable)); return; }
  const id = String(++cbSeq);
  cbMap.set(id, (v) => safe(() => onValue(v)));
  send(m, args, id);
}

function subscribe(event: string, handler: (...a: any[]) => void): FGUnsubscribe {
  ensureInstalled();
  let set = listeners.get(event);
  if (!set) { set = new Set(); listeners.set(event, set); }
  set.add(handler);
  return () => { set!.delete(handler); };
}

function mrecArgs(base: Record<string, any>, position?: MRecPosition): Record<string, any> {
  if (position == null) return base;
  if (typeof position === "number") return { ...base, adPosition: position };
  return { ...base, x: position.x, y: position.y };
}

function withOpt(base: Record<string, any>, opt: Record<string, any>): Record<string, any> {
  const out = { ...base };
  Object.keys(opt).forEach((k) => { if (opt[k] !== undefined && opt[k] !== null) out[k] = opt[k]; });
  return out;
}

export const FGSDK = {
  // ── Core ──
  /** Version SDK native (= Unity, vd "4.1.0"). Web/editor → "". */
  getSdkVersion: () => call<string>("getSdkVersion", undefined, ""),
  /** SDK đã init xong chưa (đã qua `OnSDKReady`). Muốn chờ thì dùng `onSDKReady`. Web/editor → false. */
  isInit: () => call<boolean>("isInit", undefined, false),
  /**
   * Gọi `h` đúng 1 lần khi SDK sẵn sàng (⇔ `FGEvent.InitEvent.OnSDKReady` Unity). Đăng ký muộn (SDK đã ready) → gọi ngay
   * (bất đồng bộ). Ready muộn nhất khoảng 20s sau khi consent xong (hết giờ SDK tự coi như ready). Thời gian người chơi
   * đọc form consent và trả lời popup ATT không tính vào 20s này.
   * Web/editor (không có native) → gọi ngay để chạy thử luồng game.
   */
  onSDKReady(h: () => void): FGUnsubscribe {
    if (sdkReady || !available()) {
      let active = true;
      Promise.resolve().then(() => { if (active) safe(h); });
      return () => { active = false; };
    }
    const un = subscribe("sdk.ready", h);
    if (!sdkReadyProbing) {
      sdkReadyProbing = true;
      call<boolean>("isInit", undefined, false).then((v) => { sdkReadyProbing = false; if (v) fireSdkReady(); });
    }
    return un;
  },
  /**
   * `user_id` của SDK (UUID v4 chữ thường, sinh ở lần mở app đầu, mất khi gỡ app). Cũng là AppsFlyer Customer User ID,
   * Firebase user id, MAX user id — dùng để nối dữ liệu với backend game. Web/editor → "".
   */
  getUserId: () => call<string>("getUserId", undefined, ""),
  /** Người chơi đến từ campaign UA (`getUserSource() === "Campaign"`). */
  isFromUACampaign: () => call<boolean>("isFromUACampaign", undefined, false),
  /**
   * Nguồn người chơi theo AppsFlyer. Lần cài đầu AppsFlyer trả kết quả vài giây SAU khi SDK init → gọi sớm ra `"Unknown"`;
   * nghe `onUserSourceResolved` để biết lúc có kết quả. Phiên sau đọc lại giá trị đã lưu.
   */
  getUserSource: () => call<number>("getUserSource", undefined, 0).then(toUserSource),
  /** AppsFlyer `media_source` đã lưu ("" nếu chưa có / organic). */
  getMediaSource: () => call<string>("getMediaSource", undefined, ""),
  /** AppsFlyer `campaign` đã lưu ("" nếu chưa có). */
  getCampaignName: () => call<string>("getCampaignName", undefined, ""),
  /** Doanh thu (USD, KHÔNG nhân 1000) của impression interstitial ĐẦU TIÊN trên máy; chưa có → -1. */
  getFirstInterEcpm: () => call<number>("getFirstInterEcpm", undefined, -1),
  /** Doanh thu (USD) của impression rewarded ĐẦU TIÊN trên máy; chưa có → -1. */
  getFirstRewardEcpm: () => call<number>("getFirstRewardEcpm", undefined, -1),
  /**
   * Mở form "Privacy settings" của UMP (nút trong màn Settings — bắt buộc ở EEA). Chỉ mở khi UMP yêu cầu.
   * @returns true = form đã hiện và đóng không lỗi; false = không cần hiện / lỗi.
   */
  showPrivacyOptionsForm: () => call<boolean>("showPrivacyOptionsForm", undefined, false),
  /** true = nên hiện nút "Privacy settings" (form có sẵn hoặc người chơi đã đồng ý). */
  isConsentFormAvailable: () => call<boolean>("isConsentFormAvailable", undefined, false),
  /** UMP cho phép request quảng cáo chưa. */
  canRequestAds: () => call<boolean>("canRequestAds", undefined, false),
  /** Người chơi đồng ý quảng cáo cá nhân hoá. */
  hasConsentForAds: () => call<boolean>("hasConsentForAds", undefined, false),
  /** CHỈ để test: xoá trạng thái consent UMP (lần mở app sau hỏi lại). */
  resetConsentState: () => voidCall("resetConsentState"),
  /** Đã bật remove-ads (mua gói bỏ quảng cáo) chưa. */
  isRemoveAds: () => call<boolean>("isRemoveAds", undefined, false),
  /**
   * QA: mở **Mediation Debugger** của AppLovin MAX — soi adapter / ad unit / waterfall ngay
   * trên máy thật (mirror `MaxSdk.ShowMediationDebugger()` bên Unity).
   *
   * Chỉ dùng khi test. MAX chưa init thì native bỏ qua, không crash. Web/editor → no-op.
   */
  showMediationDebugger: () => voidCall("showMediationDebugger"),
  /** QA: mở **Ad Inspector** của AdMob (Android; chỉ chạy trên test device khai `testDevices`). iOS/web → no-op. */
  openAdInspector: () => voidCall("openAdInspector"),

  // ── Tracking ──
  /**
   * Log 1 event tracking.
   * @param name      Tên event verbatim.
   * @param params    Bag param — xem `FGParams` về số nguyên / số thực.
   * @param providers Provider analytics nhận event. **Bỏ trống = CHỈ Firebase** (Android lẫn iOS — native gán [Firebase]),
   *                  không phải tất cả; cần AppsFlyer thì truyền ["AppsFlyer"] / ["Firebase", "AppsFlyer"]. Tên phân biệt
   *                  hoa thường; tên lạ / "AppLovin" bị native bỏ + log (không rơi về Firebase); mảng không còn tên hợp lệ
   *                  (kể cả []) hoặc chỉ ["Facebook"] → không provider analytics nào nhận.
   *                  Event AppLovin do SDK tự mirror theo TÊN event (level/resource/tutorial/ad), KHÔNG xét `providers`
   *                  — không truyền "AppLovin"; xem ProviderType.
   */
  logEvent(name: string, params?: FGParams, providers?: ProviderType[]): void {
    const a: Record<string, any> = { name };
    if (params) a.params = params;
    if (providers) a.providers = providers;
    voidCall("logEvent", a);
  },
  /** Set user property (Firebase). */
  setUserProperties: (props: FGParams) => voidCall("setUserProperties", { props }),
  /** `level_start`. `level`/`playCount`/`loseCount` là số nguyên. */
  logLevelStart: (level: number, playCount: number, loseCount: number, playMode: string, extra?: FGParams) =>
    voidCall("logLevelStart", { level, playCount, loseCount, playMode, ...(extra ? { extra } : {}) }),
  /** `level_end`. `playDuration` = số nguyên (ms, kiểu long như Unity — phần lẻ bị cắt). */
  logLevelEnd: (level: number, playCount: number, loseCount: number, playMode: string, playDuration: number, success: boolean, reason: string, extra?: FGParams) =>
    voidCall("logLevelEnd", { level, playCount, loseCount, playMode, playDuration, success, reason, ...(extra ? { extra } : {}) }),
  /** `resource_source` (nhận tài nguyên). `level`, `amount`, `balance` là số nguyên. */
  logEarnResource: (playMode: string, level: number, itemType: string, name: string, amount: number, earnPlacement: string, item: string, booster: string, balance: number, extra?: FGParams) =>
    voidCall("logEarnResource", { playMode, level, itemType, name, amount, earnPlacement, item, booster, balance, ...(extra ? { extra } : {}) }),
  /** `resource_sink` (tiêu tài nguyên). `level`, `amount`, `balance` là số nguyên. */
  logSpendResource: (playMode: string, level: number, itemType: string, name: string, amount: number, spendPlacement: string, spendReason: string, item: string, booster: string, balance: number, extra?: FGParams) =>
    voidCall("logSpendResource", { playMode, level, itemType, name, amount, spendPlacement, spendReason, item, booster, balance, ...(extra ? { extra } : {}) }),
  /** `tut_action` (param `name`, `value`). */
  logTutorial: (actionName: string, actionValue: string, extra?: FGParams) =>
    voidCall("logTutorial", { actionName, actionValue, ...(extra ? { extra } : {}) }),
  /** Người chơi mở shop → `game_shop_enter` CHỈ gửi AppLovin (không có event Firebase). Trước khi MAX init → bỏ qua. */
  logShopEnter: () => voidCall("logShopEnter"),
  /** `loading_start`. */
  logLoadingStart: (placement: string, extra?: FGParams) =>
    voidCall("logLoadingStart", { placement, ...(extra ? { extra } : {}) }),
  /** `loading_finish` (param `is_load`, `value` = loadTime số thực). */
  logLoadingEnd: (placement: string, isLoad: boolean, loadTime: number, extra?: FGParams) =>
    voidCall("logLoadingEnd", { placement, isLoad, loadTime, ...(extra ? { extra } : {}) }),
  /** `iap_show`. `level` là số thực (double như Unity). */
  logIAPShow: (playMode: string, level: number, location: string, type: string, productId: string, extra?: FGParams) =>
    voidCall("logIAPShow", { playMode, level, location, type, productId, ...(extra ? { extra } : {}) }),
  /** `iap_click`. `level` là số thực. */
  logIAPClick: (playMode: string, level: number, location: string, type: string, productId: string, extra?: FGParams) =>
    voidCall("logIAPClick", { playMode, level, location, type, productId, ...(extra ? { extra } : {}) }),

  // ── Ads ── `placement` chỉ là nhãn tracking; `group` chọn ad unit AdMob ("" = group đầu, MAX bỏ qua).
  /** Nạp interstitial cho mọi provider (SDK cũng tự nạp theo `autoLoad` của config). */
  loadInterstitial: (group?: string) => voidCall("loadInterstitial", withOpt({}, { group })),
  /** Có provider nào show được interstitial (của `group`) không. */
  isInterstitialReady: (group?: string) => call<boolean>("isInterstitialReady", withOpt({}, { group }), false),
  /**
   * Hiện interstitial. Promise LUÔN resolve đúng 1 lần: khi ad đóng, hoặc ngay nếu không hiện được (chưa sẵn sàng,
   * remove-ads, ads chưa khởi tạo…) — dùng `await` rồi chạy tiếp game.
   * @param group Tham số CUỐI (giữ tương thích bản cũ) — group AdMob khớp thì AdMob được thử trước MAX.
   */
  showInterstitial: (placement: string, playMode: string, level: number, params?: FGParams, group?: string) =>
    call<void>("showInterstitial", withOpt({ placement, playMode, level }, { params, group }), undefined),
  /** Nạp rewarded (SDK cũng tự nạp lại sau mỗi lần show). */
  loadRewarded: () => voidCall("loadRewarded"),
  /** Rewarded sẵn sàng chưa. */
  isRewardedReady: () => call<boolean>("isRewardedReady", undefined, false),
  /**
   * Hiện rewarded. Promise CHỈ resolve khi người chơi được thưởng → phát thưởng sau `await`.
   * Không thưởng → Promise không resolve; truyền `onFailed(reason)` để biết: `disabled` (ads chưa sẵn sàng / format tắt),
   * `not_ready`, `sdk_not_ready`, `user_closed` (đóng sớm), `display_failed`. Đúng MỘT trong hai xảy ra.
   * Web/editor (không có native) → resolve ngay để chạy thử luồng game.
   */
  showRewarded: (placement: string, playMode: string, level: number, params?: FGParams, onFailed?: (reason: FGRewardFailReason) => void) =>
    call<void>("showRewarded", withOpt({ placement, playMode, level }, { params }), undefined, onFailed),
  /** Nạp App Open (của `group`). */
  loadAppOpen: (group?: string) => voidCall("loadAppOpen", withOpt({}, { group })),
  /** App Open (của `group`) sẵn sàng chưa. */
  isAppOpenReady: (group?: string) => call<boolean>("isAppOpenReady", withOpt({}, { group }), false),
  /** Hiện App Open (không callback). Bị bỏ qua khi đang/vừa hiện ad khác (4s sau khi đóng). `group` là tham số CUỐI. */
  showAppOpen: (placement: string, playMode: string, level: number, params?: FGParams, group?: string) =>
    voidCall("showAppOpen", withOpt({ placement, playMode, level }, { params, group })),
  /** Nạp banner (banner tự hiện khi nạp xong nếu đã `showBanner`). */
  loadBanner: () => voidCall("loadBanner"),
  /**
   * Hiện banner (vị trí/adaptive theo config). KHÔNG tự nạp: banner hiện khi provider nạp xong (autoLoad hoặc
   * `loadBanner()`). `hideBanner` thắng auto-show tới lần `showBanner` kế.
   */
  showBanner: (placement: string, playMode: string, level: number, params?: FGParams) =>
    voidCall("showBanner", withOpt({ placement, playMode, level }, { params })),
  /** Ẩn banner. */
  hideBanner: () => voidCall("hideBanner"),
  /** Nạp MRec (medium rectangle 300x250). */
  loadMRec: () => voidCall("loadMRec"),
  /**
   * Hiện MRec (chưa nạp xong → SDK nạp, gọi lại sau).
   * @param position Bỏ trống = giữa màn. `{x,y}` = TÂM MRec, pixel màn hình, gốc DƯỚI-TRÁI. Số = preset — **bảng khác
   *   nhau theo provider đang giữ MRec** (provider đầu tiên trong `providers` của config có MRec sẵn sàng):
   *   - MAX (enum Unity `AdViewPosition`): 0 TopLeft · 1 TopCenter · 2 TopRight · **3 Centered** · 4 CenterLeft ·
   *     5 CenterRight · 6 BottomLeft · 7 BottomCenter · 8 BottomRight · số khác → BottomRight.
   *     ⚠️ Bản cũ coi 4 = giữa — nay 4 = CenterLeft, giữa là **3**.
   *   - AdMob (`AdPosition` GMA): 0 Top · 1 Bottom · 2 TopLeft · 3 TopRight · 4 BottomLeft · 5 BottomRight · 6 Center ·
   *     số khác → log lỗi, giữ vị trí cũ.
   */
  showMRec: (placement: string, playMode: string, level: number, params?: FGParams, position?: MRecPosition) =>
    voidCall("showMRec", mrecArgs(withOpt({ placement, playMode, level }, { params }), position)),
  /** Đổi vị trí MRec đang hiện (cần MRec đã nạp). Định dạng `position` như `showMRec`. */
  updateMRecPosition: (position: MRecPosition) => voidCall("updateMRecPosition", mrecArgs({}, position)),
  /** Ẩn MRec (không huỷ — showMRec lại được). */
  hideMRec: () => voidCall("hideMRec"),
  /** Huỷ hẳn MRec (muốn hiện lại phải loadMRec). */
  destroyMRec: () => voidCall("destroyMRec"),
  /** MRec đã nạp xong chưa. */
  isMRecReady: () => call<boolean>("isMRecReady", undefined, false),
  /** Kích thước MRec theo pixel (`x` = rộng, `y` = cao = 300x250 dp × density). Web/editor → {0,0}. */
  getMRecSize: () => call<{ x: number; y: number }>("getMRecSize", undefined, { x: 0, y: 0 }),
  /** Alias của `activateRemoveAds` (giữ cho game cũ). */
  removeAds: () => voidCall("removeAds"),

  // ── Native advance (Android; iOS: không có — getter false, showNativeInter resolve ngay) ──
  /** Native ads dùng được không (AAR fgnative có mặt + config bật `native`). */
  isNativeAdsAvailable: () => call<boolean>("isNativeAdsAvailable", undefined, false),
  /** Nạp native của `group` (vị trí khai trong `admob.native.fullscreen[]` / `inline[]` của config). */
  loadNativeAd: (group: string) => voidCall("loadNativeAd", { group }),
  /** Native của `group` sẵn sàng chưa (không xét remove-ads). */
  isNativeAdReady: (group: string) => call<boolean>("isNativeAdReady", { group }, false),
  /**
   * Hiện native full màn. Promise LUÔN resolve đúng 1 lần: khi người chơi đóng, hoặc ngay nếu không hiện được.
   * Trong lúc hiện SDK phát pause (mặc định dừng `director` — xem `setNativePauseHandler`).
   * @param placement Nhãn tracking (trống = tên group).
   */
  showNativeInter: (group: string, playMode = "", level = 0, placement = "") =>
    call<void>("showNativeInter", { group, playMode, level, placement }, undefined),
  /** Hiện native inline (banner/khung native trong màn chơi). Không callback, không nút X. */
  showNativeInline: (group: string, playMode = "", level = 0, placement = "") =>
    voidCall("showNativeInline", { group, playMode, level, placement }),
  /** Ẩn native của `group`. */
  hideNativeAd: (group: string) => voidCall("hideNativeAd", { group }),
  /** Thu/mở native inline loại collapsible (đặt trạng thái, không toggle). */
  setNativeExpanded: (group: string, expanded: boolean) => voidCall("setNativeExpanded", { group, expanded }),
  /** Native collapsible đang mở không. */
  isNativeExpanded: (group: string) => call<boolean>("isNativeExpanded", { group }, false),
  /**
   * Thay hành vi dừng game khi native full màn hiện. Mặc định SDK gọi `director.pause()` / `director.resume()` (không đụng
   * audio — game có nhạc thì tự xử bằng handler). Truyền hàm → SDK KHÔNG chạm director, chỉ gọi `fn(true|false)`;
   * truyền `null` → về mặc định.
   */
  setNativePauseHandler: (fn: FGNativePauseHandler | null) => { pauseHandler = fn; ensureInstalled(); },

  // ── RemoteConfig ──
  /** Int remote config; chưa fetch xong / không có key → `def`. */
  getRemoteConfigInt: (key: string, def = 0) => call<number>("getRemoteConfigInt", { key, default: def }, def),
  /** Bool remote config; chưa fetch xong → `def`. */
  getRemoteConfigBool: (key: string, def = false) => call<boolean>("getRemoteConfigBool", { key, default: def }, def),
  /** String remote config; chưa fetch xong → `def`. */
  getRemoteConfigString: (key: string, def = "") => call<string>("getRemoteConfigString", { key, default: def }, def),
  /** Giá trị JSON (⇔ `GetRemoteConfigValue<T>` Unity): không có / rỗng / JSON lỗi → `def`. */
  getRemoteConfigValue: <T>(key: string, def: T): Promise<T> =>
    call<string | null>("getRemoteConfigJson", { key }, null).then((raw) => {
      if (raw == null || raw === "") return def;
      try { const v = JSON.parse(raw); return v == null ? def : (v as T); } catch { return def; }
    }),
  /** Remote config đã fetch + activate xong chưa (nghe `onRemoteConfigFetched` để biết thời điểm). */
  isRemoteConfigReady: () => call<boolean>("isRemoteConfigReady", undefined, false),

  // ── IAP ──
  /** Bật remove-ads (sau khi mua). Gọi được cả lúc ads chưa khởi tạo — trạng thái vẫn được lưu. */
  activateRemoveAds: () => voidCall("activateRemoveAds"),
  /**
   * Mua 1 product, kết quả dạng `FGPurchaseStatus`. Nên dùng cho code mới thay `buyProduct`. `level` là số nguyên.
   *
   * `Pending` không phải kết quả cuối. SDK giữ callback, tiền về trong cùng phiên thì chính callback này được gọi lại
   * với `Success` (có thể vài phút sau). Tiền về sau khi app đã tắt thì đơn đi qua `setPurchaseHandler`. Thanh toán bị
   * huỷ sau đó thì store không báo gì, nên màn chờ phải có nút đóng. Callback có thể đến khi màn chờ đã đóng, việc cộng
   * đồ đừng phụ thuộc UI còn sống.
   *
   * Mỗi đơn chỉ đi vào một chỗ: callback của lượt mua này hoặc handler của `setPurchaseHandler`, nên không cộng trùng.
   * SDK tự log `iap_sdk` và confirm đơn với store lúc báo `Success`, nên cộng đồ và lưu save ngay trong callback.
   * Web/editor (không có native) thì callback nhận `NotInitialized`, `"IAP module not available"`.
   * @example
   * FGSDK.purchase(id, "shop", mode, level, (status, message) => {
   *   if (status === FGPurchaseStatus.Success) { grantPack(id); saveGame(); closeWaiting(); }
   *   else if (status === FGPurchaseStatus.Pending) showWaiting();   // màn chờ có nút đóng
   *   else if (status !== FGPurchaseStatus.Cancelled) showError(status, message);
   * });
   */
  purchase(productId: string, location: string, playMode: string, level: number, callback: FGPurchaseCallback, offerId?: string): void {
    const deliver = (status: FGPurchaseStatus, message: string) => { if (callback) callback(status, message); };
    callEach("purchase", { productId, location, playMode, level, ...(offerId ? { offerId } : {}) },
      (v) => {
        const a: any[] = Array.isArray(v) ? v : [];
        deliver(toPurchaseStatus(a[0]), a[1] == null ? "" : String(a[1]));
      },
      () => deliver(FGPurchaseStatus.NotInitialized, "IAP module not available"));
  },
  /**
   * Mua 1 product. @returns [ok, transactionId]. `ok=false` khi huỷ hoặc lỗi. `level` là số nguyên.
   *
   * Đơn chờ thanh toán (thẻ, tiền mặt xử lý chậm, Ask to Buy): Promise chưa resolve mà tiếp tục chờ. Tiền về trong phiên
   * thì resolve `[true, tx]`, tiền về sau khi app tắt thì đơn đi qua `setPurchaseHandler`. Thanh toán bị huỷ thì Promise
   * không bao giờ resolve. Muốn hiện "Đang chờ thanh toán" thì dùng `purchase`.
   *
   * `offerId` (cả ở `purchase`): bỏ trống = mua đúng offer đang hiện ở `getProductPrice` / `getProductInfo().price`.
   * Truyền một `offerId` lấy từ `getProductInfo().offers` để mua offer khác; không có offer đó ⇒ `ProductNotFound`
   * ("Offer not found"), SDK không lặng lẽ mua giá khác.
   */
  buyProduct: (productId: string, location: string, playMode: string, level: number, offerId?: string) =>
    call<[boolean, string]>("buyProduct", { productId, location, playMode, level, ...(offerId ? { offerId } : {}) }, [false, ""]),
  /**
   * Nhận đơn đã trả tiền mà về lúc không có lượt `purchase` / `buyProduct` nào chờ: app bị tắt ngay sau khi thanh toán,
   * đơn chờ thanh toán vừa có tiền, đơn còn treo từ lần mở trước. Store trả lại các đơn này mỗi lần mở app cho tới khi
   * được confirm.
   *
   * Gọi một lần lúc khởi động, sau khi load save. Đừng gọi trong popup shop, vì đơn treo về ngay lúc app mở. Đơn về
   * trước khi gọi được SDK giữ lại và giao ngay lúc gọi. Gọi lại là thay handler cũ, `null` là bỏ handler.
   *
   * Handler chạy đồng bộ trên main thread, có thể chạy giữa ván. Trả `true` khi đã cộng đồ: SDK confirm đơn và log
   * `iap_sdk`. Trả `false` hoặc ném lỗi: SDK không confirm, store trả lại đơn ở lần mở app sau. Hàm `async` bị coi là `false`.
   * Một đơn chỉ đi vào một chỗ (callback lượt mua hoặc handler này), nên không cộng trùng. Không gọi hàm này thì đơn chỉ
   * được giao khi người chơi bấm mua lại đúng gói đó (giao luôn, không trừ tiền lần nữa). Web/editor: không làm gì.
   * @example
   * loadSave();
   * FGSDK.setPurchaseHandler((productId, orderId) => {
   *   grantPack(productId);   // cùng hàm cộng đồ với callback purchase
   *   saveGame();
   *   return true;
   * });
   */
  setPurchaseHandler: (handler: FGPurchaseHandler | null) => {
    purchaseHandler = typeof handler === "function" ? handler : null;
    voidCall("setPurchaseHandler", { enabled: purchaseHandler !== null });
  },
  /** Khôi phục giao dịch đã mua (iOS bắt buộc có nút này). */
  restorePurchases: () => call<boolean>("restorePurchases", undefined, false),
  /** Product đã mua (còn hiệu lực) chưa. */
  productIsPurchased: (productId: string) => call<boolean>("productIsPurchased", { productId }, false),
  /** Số lần đã mua 1 product. */
  getProductPurchaseCount: (productId: string) => call<number>("getProductPurchaseCount", { productId }, 0),
  /** Tên product từ store (đã localize). Chưa load store → "". */
  getProductTitle: (productId: string) => call<string>("getProductTitle", { productId }, ""),
  /** Giá đã format theo tiền tệ store (vd "39.000₫") — giá người chơi trả nếu bấm mua lúc này. Chưa load store → "". */
  getProductPrice: (productId: string) => call<string>("getProductPrice", { productId }, ""),
  /**
   * Giá gốc + giá ưu đãi + mọi offer của 1 product, đọc trực tiếp từ store — console đổi giá thì app tự đúng.
   * Chưa load store / product không có trong catalog / web-editor → `null`.
   *
   * Android: gói thường có offer giảm giá thì `price` là giá đã giảm; subscription có trial / giá giới thiệu thì `price` là
   * lần trả đầu (trial ⇒ 0). Google chỉ trả offer người chơi đủ điều kiện.
   * iOS: `price` luôn là giá thường. Gói consumable / non-consumable không có giảm giá từ store (muốn gạch giá thì dùng 2
   * product ID). Giá giới thiệu của subscription nằm trong `offers` (`offerId: "introductory"`) và KHÔNG làm `price`, vì
   * StoreKit không biết người chơi có đủ điều kiện không.
   * @example
   * const p = await FGSDK.getProductInfo(id);
   * if (p && p.hasDiscount) showPrice(p.price, p.originalPrice, p.discountPercent); // "29.000 ₫" gạch "49.000 ₫" -41%
   * else if (p) showPrice(p.price);
   */
  getProductInfo: (productId: string) => call<FGProductInfo | null>("getProductInfo", { productId }, null),

  // ── Deeplink ──
  /** Deeplink đang chờ (lấy 1 lần rồi xoá). @returns [action, value số nguyên] hoặc null. */
  getDeeplinkResult: () => call<[string, number] | null>("getDeeplinkResult", undefined, null),

  // ── Event subscribe ── mọi hàm on* trả FGUnsubscribe; gọi nó để huỷ đăng ký.
  /**
   * Raw ad event.
   * @param format interstitial | app_open | reward | banner | mrec
   * @param name   request | loaded | failed_to_load | shown | failed_to_show | clicked | closed | completed | hidden | revenue_paid
   *               (`request` nhận adUnitId string; `failed_to_load` và banner/mrec `shown`/`hidden` nhận null)
   */
  onAdEvent: (format: string, name: string, h: (info: FGAdsInfo | null) => void) => subscribe(`ad.${format}.${name}`, h),

  /** adUnitId lúc SDK bắt đầu nạp (MAX: mỗi tầng giá 1 lần). */
  onInterstitialRequest: (h: (adUnitId: string) => void) => subscribe("ad.interstitial.request", h),
  onInterstitialLoaded: (h: (i: FGAdsInfo) => void) => subscribe("ad.interstitial.loaded", h),
  /** Payload luôn null (như Unity). */
  onInterstitialFailedToLoad: (h: (i: null) => void) => subscribe("ad.interstitial.failed_to_load", h),
  onInterstitialShown: (h: (i: FGAdsInfo) => void) => subscribe("ad.interstitial.shown", h),
  onInterstitialFailedToShow: (h: (i: FGAdsInfo) => void) => subscribe("ad.interstitial.failed_to_show", h),
  onInterstitialClicked: (h: (i: FGAdsInfo) => void) => subscribe("ad.interstitial.clicked", h),
  onInterstitialClosed: (h: (i: FGAdsInfo) => void) => subscribe("ad.interstitial.closed", h),

  onAppOpenRequest: (h: (adUnitId: string) => void) => subscribe("ad.app_open.request", h),
  onAppOpenLoaded: (h: (i: FGAdsInfo) => void) => subscribe("ad.app_open.loaded", h),
  onAppOpenFailedToLoad: (h: (i: null) => void) => subscribe("ad.app_open.failed_to_load", h),
  onAppOpenShown: (h: (i: FGAdsInfo) => void) => subscribe("ad.app_open.shown", h),
  onAppOpenFailedToShow: (h: (i: FGAdsInfo) => void) => subscribe("ad.app_open.failed_to_show", h),
  onAppOpenClicked: (h: (i: FGAdsInfo) => void) => subscribe("ad.app_open.clicked", h),
  onAppOpenClosed: (h: (i: FGAdsInfo) => void) => subscribe("ad.app_open.closed", h),

  onRewardedRequest: (h: (adUnitId: string) => void) => subscribe("ad.reward.request", h),
  onRewardedLoaded: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.loaded", h),
  onRewardedFailedToLoad: (h: (i: null) => void) => subscribe("ad.reward.failed_to_load", h),
  onRewardedShown: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.shown", h),
  onRewardedFailedToShow: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.failed_to_show", h),
  onRewardedClicked: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.clicked", h),
  onRewardedClosed: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.closed", h),
  /** Người chơi đủ điều kiện nhận thưởng. */
  onRewardedCompleted: (h: (i: FGAdsInfo) => void) => subscribe("ad.reward.completed", h),

  onBannerRequest: (h: (adUnitId: string) => void) => subscribe("ad.banner.request", h),
  onBannerLoaded: (h: (i: FGAdsInfo) => void) => subscribe("ad.banner.loaded", h),
  onBannerFailedToLoad: (h: (i: null) => void) => subscribe("ad.banner.failed_to_load", h),
  /** Payload luôn null (như Unity). */
  onBannerShown: (h: (i: null) => void) => subscribe("ad.banner.shown", h),
  /** Payload luôn null (như Unity). */
  onBannerHidden: (h: (i: null) => void) => subscribe("ad.banner.hidden", h),
  onBannerClicked: (h: (i: FGAdsInfo) => void) => subscribe("ad.banner.clicked", h),
  onBannerRevenuePaid: (h: (i: FGAdsInfo) => void) => subscribe("ad.banner.revenue_paid", h),

  onMRecRequest: (h: (adUnitId: string) => void) => subscribe("ad.mrec.request", h),
  onMRecLoaded: (h: (i: FGAdsInfo) => void) => subscribe("ad.mrec.loaded", h),
  onMRecFailedToLoad: (h: (i: null) => void) => subscribe("ad.mrec.failed_to_load", h),
  /** Payload luôn null (như Unity). */
  onMRecShown: (h: (i: null) => void) => subscribe("ad.mrec.shown", h),
  /** Payload luôn null (như Unity). */
  onMRecHidden: (h: (i: null) => void) => subscribe("ad.mrec.hidden", h),
  onMRecClicked: (h: (i: FGAdsInfo) => void) => subscribe("ad.mrec.clicked", h),
  onMRecRevenuePaid: (h: (i: FGAdsInfo) => void) => subscribe("ad.mrec.revenue_paid", h),

  onIAPInitialized: (h: (ok: boolean) => void) => subscribe("iap.initialized", h),
  onPurchaseProcessing: (h: (productId: string) => void) => subscribe("iap.processing", h),
  onPurchaseCompleted: (h: (productId: string, txId: string) => void) => subscribe("iap.completed", h),
  onPurchaseFailed: (h: (productId: string, reason: string) => void) => subscribe("iap.failed", h),
  onRestorePurchasesCompleted: (h: (ok: boolean) => void) => subscribe("iap.restored", h),

  /**
   * Remote config fetch + activate xong (bắn sau khi SDK đã xử lý giá trị mới). SDK fetch ngay khi Firebase sẵn sàng, trước
   * consent, nên thường xong trước khi script kịp nghe: đăng ký muộn (đã fetch xong) thì `h` được gọi ngay (bất đồng bộ).
   */
  onRemoteConfigFetched(h: () => void): FGUnsubscribe {
    let delivered = false;
    let active = true;
    const un = subscribe("remoteconfig.fetched", () => { delivered = true; h(); });
    if (available()) {
      call<boolean>("isRemoteConfigReady", undefined, false).then((v) => {
        if (v && active && !delivered) { delivered = true; safe(h); }
      });
    }
    return () => { active = false; un(); };
  },
  /**
   * AppsFlyer vừa xác định nguồn người chơi (thường chỉ phiên cài đầu, vài giây sau init). Phiên sau thường KHÔNG bắn
   * (nguồn đã chốt) → đọc `getUserSource()`.
   */
  onUserSourceResolved: (h: (source: FGUserSource) => void) =>
    subscribe("attribution.user_source_resolved", (n: any) => h(toUserSource(n))),
  /**
   * Theo dõi pause do native full màn (true lúc hiện, false lúc đóng — luôn xen kẽ). Chỉ để quan sát; SDK vẫn tự
   * pause/resume theo `setNativePauseHandler`.
   */
  onNativePause: (h: (paused: boolean) => void) => subscribe("native.pause", h),
};

export default FGSDK;
