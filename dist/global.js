"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.FLAG_DISABLE_SDK_DEBUGGER = exports.FLAG_TEST_ADS = exports.FLAG_META_PREFIX = exports.EXT_ROOT = exports.BRIDGE_NAMESPACE = exports.PACKAGE_NAME = void 0;
exports.fmtLog = fmtLog;
exports.pluginPath = pluginPath;
exports.platformFields = platformFields;
const path = __importStar(require("path"));
// PHẢI khớp package.json "name" — Cocos key panel options + panel id theo tên extension.
// ⚠️ Cocos KHÔNG cho dấu chấm "." trong tên extension → dùng kebab-case (KHÔNG reverse-DNS như Unity).
exports.PACKAGE_NAME = 'funtap-global-sdk-cocos';
// Namespace kênh jsb.bridge (khớp FGBridgeCore.kt / FGBridge.mm / fgsdk.ts): "fgsdk".
// ĐỘC LẬP với tên pack — KHÔNG đổi (native side hardcode "fgsdk").
exports.BRIDGE_NAMESPACE = 'fgsdk';
// Thư mục gốc của extension (chứa package.json/plugins/dist). Resolve theo __dirname thay vì
// hardcode "extensions/fgsdk" → pack đổi tên folder / cài từ registry vẫn chạy đúng.
// File này build ra dist/global.js → __dirname = <ext>/dist → lùi 1 cấp = <ext>.
exports.EXT_ROOT = path.resolve(__dirname, "..");
/** <ext>/plugins/<...> — dùng cho mọi chỗ trước đây ghép "extensions","fgsdk","plugins". */
/**
 * Gộp tham số log thành MỘT chuỗi: console.error/warn trong process build của Cocos chỉ ghi tham số đầu ("[tên gói]")
 * → phần lỗi thật biến mất khỏi log. Error in kèm stack.
 */
function fmtLog(a) {
    return a.map((x) => (x instanceof Error ? (x.stack || x.message) : typeof x === "string" ? x : JSON.stringify(x))).join(" ");
}
function pluginPath(...segments) {
    return path.join(exports.EXT_ROOT, "plugins", ...segments);
}
exports.FLAG_META_PREFIX = "com.funtap.global.sdk.";
exports.FLAG_TEST_ADS = "FG_TEST_ADS";
exports.FLAG_DISABLE_SDK_DEBUGGER = "DISABLE_SDK_DEBUGGER";
function platformFields(main, ads, plat) {
    const o = {
        schema: "none", appKey: "",
        afDevKey: "", afAppId: "", trackingUsageDescription: "", admobAppId: "",
    };
    const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
    if (main && main.configVersion === 2) {
        const app = main.app || {}, af = main.appsflyer || {}, pv = main.privacy || {};
        o.schema = "v2";
        o.appKey = app.appKey || "";
        o.afDevKey = af.devKey || "";
        o.afAppId = af.iosAppId || "";
        o.trackingUsageDescription = pv.trackingUsageDescription || "";
    }
    else if (main && (isObj(main.android) || isObj(main.ios))) {
        const p = main[plat] || {}, af = p.appsflyer_configs || {};
        o.schema = "v1";
        o.appKey = p.app_key || "";
        o.afDevKey = af.DevKey || "";
        o.afAppId = af.AppId || "";
        o.trackingUsageDescription = (p.privacy_configs || {}).users_tracking_usage_description || "";
    }
    const fromAds = ads && ads.admobAppId ? String(ads.admobAppId[plat] || "").trim() : "";
    const fromV1 = o.schema === "v1" ? ((main[plat] || {}).main_ads_config || {}).google_admob_app_id || "" : "";
    o.admobAppId = fromAds || fromV1;
    return o;
}
//# sourceMappingURL=global.js.map