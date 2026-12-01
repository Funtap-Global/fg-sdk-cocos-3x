"use strict";
// iosutils.ts — logic inject FGSDK vào project native iOS mà Cocos Creator sinh ra.
// PORT từ phần iOS của extension cũ (global-sdk/source/hooks.ts: copyIosFrameworksAndClasses,
// modifyInfoPlist, copyGoogleServiceInfoPlist). Giữ nguyên thuật toán:
//   - resolve build dir từ options.buildPath (prefix "project:/"), thao tác trên <build>/ios/proj
//   - tìm Info.plist đệ quy (bỏ CompilerIdC/CXX), dùng lib `plist` parse/build
//   - dùng lib `xcode` parse project.pbxproj, addFile/addSourceFile + build phase
// KHÁC bản cũ: bản mình iOS là **source pod** (podspec đã khai hết third-party), KHÔNG phải
// xcframework prebuilt → thay vì embed framework, ta: copy source FGSDK/ + Podfile `pod 'FGSDK'`,
// và add FGBridge.{h,mm} thẳng vào xcodeproj (bridge cần header engine JsbBridgeWrapper, để ngoài pod).
// Map field config sang payload mình (appsflyer_configs / main_ads_config...).
//
// ⚠️ Chưa build-test được trên Windows (iOS cần Mac + Xcode). Các điểm cần soát khi build thật
//    đánh dấu bằng "VERIFY(mac):". Sau khi copy + patch, dev chạy `pod install` rồi mở .xcworkspace.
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
exports.POD_ENV_PREFIX = void 0;
exports.iosProjDirOf = iosProjDirOf;
exports.resolveIosProjDir = resolveIosProjDir;
exports.readJson = readJson;
exports.copyFgsdkIos = copyFgsdkIos;
exports.copyConfigToIos = copyConfigToIos;
exports.patchInfoPlist = patchInfoPlist;
exports.podspecDeps = podspecDeps;
exports.lockedPods = lockedPods;
exports.versionSatisfies = versionSatisfies;
exports.podPinMismatches = podPinMismatches;
exports.podCommand = podCommand;
exports.fgsdkPodLine = fgsdkPodLine;
exports.stripRubyComment = stripRubyComment;
exports.fgsdkPodOptions = fgsdkPodOptions;
exports.fgsdkPodStatements = fgsdkPodStatements;
exports.applyFgsdkPodLine = applyFgsdkPodLine;
exports.patchPodfile = patchPodfile;
exports.patchXcodeProj = patchXcodeProj;
exports.patchAppDelegate = patchAppDelegate;
exports.injectIos = injectIos;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
const plist = __importStar(require("plist"));
const xcode = __importStar(require("xcode"));
const global_1 = require("../global");
const adnetworks_1 = require("../adnetworks");
// ── log helper (mirror androidutils / hooks bản cũ) ───────────────────────────
function log(...a) {
    console.log(`[${global_1.PACKAGE_NAME}]`, ...a);
}
function warn(...a) {
    console.warn(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`);
}
function err(...a) {
    console.error(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`);
}
// Marker idempotent cho patch text (AppDelegate / Podfile) — build lại không nhân đôi.
const MARK_BEGIN = "// FGSDK BEGIN";
const MARK_END = "// FGSDK END";
// Thiết lập build Unity 4.1.0 (FGIOSPostProcessBuild: key plist, 152 SKAdNetwork, linker flag, capability, iOS tối
// thiểu) — MỘT nguồn cho 3 engine: plugins/tools/fg-build-defaults.js (sync-sdk rải từ native/tools).
let buildDefaults = undefined;
function loadBuildDefaults() {
    if (buildDefaults !== undefined)
        return buildDefaults;
    try {
        buildDefaults = require((0, global_1.pluginPath)("tools", "fg-build-defaults.js"));
    }
    catch (e) {
        err("❌ Thiếu plugins/tools/fg-build-defaults.js (cài lại extension) → build iOS thiếu thiết lập Unity 4.1.0:", e);
        buildDefaults = null;
    }
    return buildDefaults;
}
function iosMin() {
    const D = loadBuildDefaults();
    return (D && D.IOS_MIN) || "15.0";
}
// ── resolve thư mục build iOS (PORT y hệt hooks bản cũ) ────────────────────────
/** <buildDir>/ios/proj theo options.buildPath (chưa kiểm có hay không). */
function iosProjDirOf(options) {
    let buildDir = (options === null || options === void 0 ? void 0 : options.buildPath) || "";
    if (buildDir.startsWith("project:/")) {
        // @ts-ignore — Editor là global của Cocos Creator editor.
        buildDir = path.join(Editor.Project.path, buildDir.replace("project:/", ""));
    }
    return path.join(buildDir, "ios", "proj");
}
/** Trả về <buildDir>/ios/proj (nơi Cocos sinh Xcode project) hoặc "" nếu không có. */
function resolveIosProjDir(options) {
    const iosProjDir = iosProjDirOf(options);
    if (!fs.existsSync(iosProjDir)) {
        err("❌ Thư mục ios/proj không tồn tại:", iosProjDir);
        return "";
    }
    return iosProjDir;
}
// ── đọc config JSON ───────────────────────────────────────────────────────────
function readJson(jsonPath) {
    if (!fs.existsSync(jsonPath)) {
        warn(`⚠️ Không tìm thấy JSON: ${jsonPath}`);
        return null;
    }
    try {
        // Bỏ BOM: cùng file mà adnetworks đọc được (providers) còn đây thì không → kèm GMA nhưng mất app id thật.
        return JSON.parse(fs.readFileSync(jsonPath, "utf-8").replace(/^\uFEFF/, ""));
    }
    catch (e) {
        err(`❌ Lỗi parse JSON ${jsonPath}:`, e);
        return null;
    }
}
// ── (1) copy source FGSDK + FGBridge vào ios/proj ─────────────────────────────
// Ref bản cũ: copyIosFrameworksAndClasses() (copy folder GlobalSDK + xóa .meta). Bản mình copy
// cả FGSDK/ (source pod) và FGBridge.{h,mm} (glue) vào <iosProjDir>/FGSDK để xcodeproj/Podfile trỏ tới.
// Cây đích (pod root = <ios/proj>/FGSDK, Podfile `:path => './FGSDK'`):
//   FGSDK.podspec · FGSDK/** (source — glob của podspec) · config/*.{json,plist} (resources của podspec)
//   · FGBridge.{h,mm} (glue của target app, KHÔNG nằm trong glob pod → không biên dịch 2 lần)
const POD_ROOT_KEEP = ["FGSDK.podspec", "FGSDK", "config", "FGBridge.h", "FGBridge.mm"];
function copyFgsdkIos(iosProjDir, pluginDir) {
    const srcFgsdk = path.join(pluginDir, "FGSDK"); // thư mục source pod
    const destRoot = path.join(iosProjDir, "FGSDK");
    if (!fs.existsSync(srcFgsdk)) {
        err("❌ Không tìm thấy plugins/ios/FGSDK:", srcFgsdk);
        return;
    }
    // Dọn layout cũ: extension ≤ 1.0.7 chép NỘI DUNG FGSDK/ thẳng vào <ios/proj>/FGSDK/ (FGSDKIOS.h, ads/, bridge/,
    // config/*.mm…). Để lại thì `#import "FGSDKIOS.h"` / "bridge/FGBridgeCoreIOS.h" của FGBridge.mm (cùng thư mục) tìm
    // thấy header CŨ trước header search path → trộn header cũ với pod mới. Thư mục này do extension quản lý hoàn toàn.
    if (fs.existsSync(destRoot)) {
        const stale = [];
        for (const e of fs.readdirSync(destRoot)) {
            if (!POD_ROOT_KEEP.includes(e)) {
                fs.removeSync(path.join(destRoot, e));
                stale.push(e);
            }
        }
        // config/ cũ còn lẫn source SDK (config/*.h|mm của layout cũ) — chỉ giữ file config (json/plist).
        const cfgDir = path.join(destRoot, "config");
        if (fs.existsSync(cfgDir)) {
            for (const e of fs.readdirSync(cfgDir)) {
                if (!/\.(json|plist)$/i.test(e)) {
                    fs.removeSync(path.join(cfgDir, e));
                    stale.push("config/" + e);
                }
            }
        }
        if (stale.length)
            log("🧹 Dọn layout FGSDK cũ trong ios/proj/FGSDK:", stale.join(", "));
    }
    // Source SDK → <ios/proj>/FGSDK/FGSDK/: podspec khai `source_files 'FGSDK/**'` và FGBridge.mm
    // tìm "FGSDKIOS.h" qua HEADER_SEARCH_PATHS trỏ <ios/proj>/FGSDK/FGSDK (patchXcodeProj). Trước đây chép thẳng vào
    // <ios/proj>/FGSDK/ → pod không khớp file nào. Xoá bản cũ trước để file SDK đã bỏ không sót lại.
    fs.removeSync(path.join(destRoot, "FGSDK"));
    fs.copySync(srcFgsdk, path.join(destRoot, "FGSDK"), {
        overwrite: true,
        filter: (p) => !p.endsWith(".meta"),
    });
    // podspec đi kèm (Podfile trỏ :path => './FGSDK').
    const podspec = path.join(pluginDir, "FGSDK.podspec");
    if (fs.existsSync(podspec)) {
        fs.copySync(podspec, path.join(destRoot, "FGSDK.podspec"), { overwrite: true });
    }
    // FGBridge.{h,mm} — glue, để NGOÀI pod (cần header engine) nhưng vẫn nằm cùng thư mục cho gọn.
    for (const f of ["FGBridge.h", "FGBridge.mm"]) {
        const s = path.join(pluginDir, f);
        if (fs.existsSync(s))
            fs.copySync(s, path.join(destRoot, f), { overwrite: true });
        else
            warn(`⚠️ Không tìm thấy ${f} tại ${pluginDir}`);
    }
    log("✅ Copied FGSDK source + FGBridge → ios/proj/FGSDK/");
}
// ── (2) copy config vào bundle iOS ────────────────────────────────────────────
// SDK native iOS đọc fg_main_config.json / fg_ads_config.json / iap_packs.json bằng [NSBundle mainBundle].
// Chép vào <iosProjDir>/FGSDK/config/ — podspec khai `resources 'config/*.{json,plist}'` (+ static_framework)
// nên CocoaPods đóng thẳng vào app bundle (cùng cơ chế pod 2.x). Nằm ngoài build phase Resources
// là SDK thấy MainConfig null và bỏ init, không báo lỗi. Nguồn đã xoá → gỡ bản cũ, không để lọt vào app.
function copyConfigToIos(iosProjDir, assetsSrc) {
    const destRoot = path.join(iosProjDir, "FGSDK", "config");
    fs.ensureDirSync(destRoot);
    for (const f of ["fg_main_config.json", "fg_ads_config.json", "iap_packs.json", "GoogleService-Info.plist"]) {
        const s = path.join(assetsSrc, f);
        const d = path.join(destRoot, f);
        if (fs.existsSync(s)) {
            fs.copySync(s, d, { overwrite: true });
            log(`✅ Copied ${f} → ios/proj/FGSDK/config/ (pod resources → app bundle)`);
            continue;
        }
        if (fs.existsSync(d))
            fs.removeSync(d);
        if (f === "fg_ads_config.json") {
            const main = readJson(path.join(assetsSrc, "fg_main_config.json"));
            if (main && main.configVersion === 2)
                warn("⚠️ Thiếu assets/resources/fg_ads_config.json → bản build KHÔNG có ads. Chép fg_ads_config.json vào fgsdk-config/ → Fetch Config.");
            else
                log("ℹ️ Không có fg_ads_config.json → SDK dựng ads từ fg_main_config v1 (QD2).");
        }
        else if (f === "GoogleService-Info.plist") {
            // = Unity FGIOSPostProcessBuild.ValidateFirebaseConfig (U:FGIOSPostProcessBuild.cs:82-94): chỉ cảnh báo.
            warn("⚠️ Không thấy assets/resources/GoogleService-Info.plist → Firebase KHÔNG init trên iOS. Chép GoogleService-Info.plist vào fgsdk-config/.");
        }
        else {
            warn(`⚠️ Không tìm thấy ${f} tại ${s} — bỏ qua.`);
        }
    }
}
// ── (3) chỉnh Info.plist (PORT modifyInfoPlist bản cũ, map field payload mình) ─
// Field theo ý đồ map của Unity FGIOSPostProcessBuild @4.1.0 (file đó còn tham chiếu schema v1 nên
// không compile được ở iOS → map theo ý đồ, delta 3 §7.3): privacy.trackingUsageDescription →
// NSUserTrackingUsageDescription; gl{app.appKey} → URL scheme + LSApplicationQueriesSchemes.
// Facebook đã gỡ khỏi SDK (2026-10-08): KHÔNG ghi FacebookAppID/ClientToken/DisplayName, scheme fb<appId>, query fbapi…
// (lệch Unity có chủ ý). Key Facebook build cũ đã ghi thì để nguyên — vô hại khi không có FB SDK, và game có thể tự
// dùng plugin Facebook riêng. Config v1 vẫn đọc (QD2). Cờ build QD12 áp kể cả khi chưa có config.
// `gmaBundled` (Phase 21) = Podfile xin subspec AdMob → GADApplicationIdentifier bắt buộc (adnetworks.admobAppIdPlan).
function patchInfoPlist(iosProjDir, cfg, ads, flags, gmaBundled = true) {
    const f = (0, global_1.platformFields)(cfg, ads, "ios");
    const hasCfg = f.schema !== "none";
    if (!hasCfg) {
        warn("⚠️ Chưa có fg_main_config.json (v2 hoặc v1) → Info.plist chỉ áp cờ build + AdMob app id, bỏ qua key khác theo config.");
    }
    // tìm Info.plist đệ quy, bỏ thư mục CompilerIdC/CXX (PORT findPlist bản cũ).
    const findPlist = (dir) => {
        try {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, e.name);
                if (e.isDirectory()) {
                    if (e.name.includes("CompilerIdC") || e.name.includes("CompilerIdCXX"))
                        continue;
                    const found = findPlist(full);
                    if (found)
                        return found;
                }
                else if (e.name === "Info.plist") {
                    return full;
                }
            }
        }
        catch (e) {
            err("Lỗi đọc dir tìm Info.plist:", dir, e);
        }
        return null;
    };
    const plistPath = findPlist(iosProjDir) || "";
    if (!plistPath || !fs.existsSync(plistPath)) {
        err("❌ Không tìm thấy Info.plist trong ios/proj.");
        return;
    }
    log("▶ Info.plist:", plistPath);
    try {
        const original = fs.readFileSync(plistPath, "utf-8");
        const data = plist.parse(original);
        if (hasCfg) {
            // URL scheme gl<appKey> (deeplink SDK). Thêm mới kèm CFBundleURLName như Unity AddUrlScheme ("FGSDKDeepLink");
            // entry đã có thì giữ nguyên.
            data.CFBundleURLTypes = data.CFBundleURLTypes || [];
            const hasScheme = (scheme) => data.CFBundleURLTypes.some((t) => t && Array.isArray(t.CFBundleURLSchemes) && t.CFBundleURLSchemes.includes(scheme));
            if (f.appKey && !hasScheme(`gl${f.appKey}`))
                data.CFBundleURLTypes.push({ CFBundleURLName: "FGSDKDeepLink", CFBundleURLSchemes: [`gl${f.appKey}`] });
            // LSApplicationQueriesSchemes: gl<appKey> (deeplink outbound — Unity 4.1.0).
            if (f.appKey) {
                data.LSApplicationQueriesSchemes = data.LSApplicationQueriesSchemes || [];
                if (!data.LSApplicationQueriesSchemes.includes(`gl${f.appKey}`))
                    data.LSApplicationQueriesSchemes.push(`gl${f.appKey}`);
            }
            // AppsFlyer (§9.4)
            if (f.afDevKey)
                data.AppsFlyerDevKey = f.afDevKey;
            if (f.afAppId)
                data.AppleAppID = f.afAppId;
            // ATT (§6.1/§6.2) — mô tả xin quyền tracking
            if (f.trackingUsageDescription)
                data.NSUserTrackingUsageDescription = f.trackingUsageDescription;
            // Key Unity FGIOSPostProcessBuild @4.1.0 tự đặt (ATS, GADIsAdManagerApp, Firebase, endpoint SKAN AppsFlyer,
            // ITSAppUsesNonExemptEncryption, 152 SKAdNetwork) — Unity GHI ĐÈ giá trị game đặt, port làm y vậy. Chỉ khi có
            // config: Unity return sớm khi fg_main_config null (U:FGIOSPostProcessBuild.cs:58-63).
            const D = loadBuildDefaults();
            if (D) {
                const ch = D.applyInfoPlist(data);
                if (ch.length)
                    log("✅ Info.plist thiết lập Unity 4.1.0:", ch.join(", "));
            }
        }
        // AdMob app id — 4.1.0: fg_ads_config.json admobAppId.ios (v1: main_ads_config.google_admob_app_id). Ngoài khối hasCfg:
        // chưa có config là kèm đủ (QD21.1) ⇒ có GMA ⇒ thiếu GADApplicationIdentifier là app dừng lúc mở (QD21.8 → id thử).
        const appId = (0, adnetworks_1.admobAppIdPlan)(f.admobAppId, gmaBundled, data.GADApplicationIdentifier, "ios");
        (0, adnetworks_1.emitAppIdDecision)(appId);
        if (appId.action === "set")
            data.GADApplicationIdentifier = appId.value;
        else if (appId.action === "remove")
            delete data.GADApplicationIdentifier;
        // Cờ build QD12: bật = Boolean true; tắt = GỠ key (runtime coi thiếu key = false).
        for (const [key, on] of [[global_1.FLAG_TEST_ADS, !!(flags && flags.testAds)], [global_1.FLAG_DISABLE_SDK_DEBUGGER, !!(flags && flags.disableSdkDebugger)]]) {
            if (on)
                data[key] = true;
            else
                delete data[key];
        }
        // Background modes (fetch + remote-notification) — PORT bản cũ.
        data.UIBackgroundModes = data.UIBackgroundModes || [];
        for (const m of ["fetch", "remote-notification"]) {
            if (!data.UIBackgroundModes.includes(m))
                data.UIBackgroundModes.push(m);
        }
        // Firebase + notification (PORT bản cũ, giữ nguyên giá trị proven).
        // ⚠️ FirebaseAppDelegateProxyEnabled=false: Firebase KHÔNG swizzle AppDelegate → app tự forward
        //    openURL/notification. Nhất quán với FGBridge (tự xử openURL ở patchAppDelegate).
        if (data.FirebaseCrashlyticsCollectionEnabled === undefined)
            data.FirebaseCrashlyticsCollectionEnabled = true;
        if (data.FirebaseAppDelegateProxyEnabled === undefined)
            data.FirebaseAppDelegateProxyEnabled = false;
        if (!data.UILocalNotificationSettings)
            data.UILocalNotificationSettings = ["alert", "badge", "sound"];
        if (!data.UIUserNotificationSettings)
            data.UIUserNotificationSettings = ["alert", "badge", "sound"];
        // SKAdNetworkItems: 2 ID seed cũ đã nằm trong 152 ID Unity — giờ do applyInfoPlist (khối có config) áp.
        const built = plist.build(data);
        if (built !== original)
            fs.writeFileSync(plistPath, built, "utf-8");
        log("✅ Info.plist patched (AppsFlyer/ATT/AdMob/URL schemes + cờ build).");
    }
    catch (e) {
        err("❌ Lỗi patch Info.plist:", e);
    }
}
// ── target app trong xcodeproj (đọc thô, không cần parse) ──────────────────────
// CMake của Cocos sinh nhiều target (ALL_BUILD/ZERO_CHECK aggregate, cocos_engine thư viện tĩnh…) — pod FGSDK và
// FGBridge.mm phải vào target APP: gắn vào thư viện tĩnh thì app không link pod (thiếu FGSDKIOS / FGBridgeCoreIOS),
// gắn vào cả 2 thì trùng symbol.
function findXcodeproj(iosProjDir) {
    try {
        return fs.readdirSync(iosProjDir).filter((f) => f.endsWith(".xcodeproj") && f !== "Pods.xcodeproj")[0] || "";
    }
    catch {
        return "";
    }
}
function pickAppTarget(items, nameOf) {
    // Template Cocos 2.4 có cặp <Tên>-mobile / <Tên>-desktop; 3.x thường chỉ 1 target app.
    return (items.find((t) => /-mobile$/.test(nameOf(t))) ||
        items.find((t) => !/-desktop$|mac/i.test(nameOf(t))) ||
        items[0]);
}
function appTargetName(iosProjDir) {
    const xp = findXcodeproj(iosProjDir);
    if (!xp)
        return "";
    let pbx = "";
    try {
        pbx = fs.readFileSync(path.join(iosProjDir, xp, "project.pbxproj"), "utf-8");
    }
    catch {
        return "";
    }
    const names = [];
    const re = /isa = PBXNativeTarget;/g;
    let m;
    while ((m = re.exec(pbx)) !== null) {
        const end = pbx.indexOf("\n\t\t};", m.index);
        const block = pbx.slice(m.index, end < 0 ? undefined : end);
        const name = /\n\s*name = "?([^";\n]+?)"?;/.exec(block);
        const type = /productType = "([^"]+)";/.exec(block);
        if (name && type && type[1] === "com.apple.product-type.application")
            names.push(name[1]);
    }
    return pickAppTarget(names, (n) => n) || "";
}
// ── Podfile.lock khoá lệch bản ghim trong FGSDK.podspec ────────────────────────
// `pod install` chỉ mở khoá dev pod vừa đổi (FGSDK); pod third-party mà Podfile.lock khoá ở bản KHÔNG thoả ràng buộc mới
// của podspec (nâng 1.0.x → 4.1.0: AppLovinSDK 12.6.0/13.x → 13.6.0, Firebase → 12.10.0, UMP 3.1.0, GMA ~> 13.0…) thì
// dừng "In snapshot (Podfile.lock)". Cách CocoaPods chỉ: `pod update <các pod đó>`. Thuật toán = wire-fgsdk-2x-ios.js.
exports.POD_ENV_PREFIX = "LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8";
/**
 * Pod third-party podspec ghim. `subspecs` (Phase 21) = subspec Podfile xin: dependency trong khối `s.subspec 'X' do … end`
 * chỉ tính khi X được chọn — bỏ MAX mà Podfile.lock cũ còn AppLovinSDK 12.x thì không được gợi ý `pod update AppLovinSDK`
 * (pod install tự gỡ). Không truyền = mọi subspec (default_subspecs = đủ). Khối kết thúc ở `end` cùng thụt lề dòng mở.
 */
function podspecDeps(podspec, subspecs) {
    const out = [];
    const reDep = /^[ \t]*s\.dependency\s+(['"])([^'"]+)\1([^\n#]*)/;
    const reSub = /^([ \t]*)[A-Za-z_]\w*\.subspec\s+(['"])([^'"]+)\2/;
    let sub = null;
    for (const line of String(podspec || "").split(/\r?\n/)) {
        if (sub && sub.end.test(line)) {
            sub = null;
            continue;
        }
        const s = reSub.exec(line);
        if (s) {
            sub = { name: s[3], end: new RegExp(`^${s[1]}end\\b`) };
            continue;
        }
        const m = reDep.exec(line);
        if (!m || (sub && subspecs && !subspecs.includes(sub.name)))
            continue;
        const reqs = [];
        const rq = /(['"])([^'"]*)\1/g;
        let r;
        while ((r = rq.exec(m[3])) !== null)
            if (r[2].trim())
                reqs.push(r[2].trim());
        out.push({ name: m[2], reqs });
    }
    return out;
}
/** Bản khoá của các pod cấp 1 trong mục PODS (`  - Name (1.2.3)` / `  - "Name/Sub (1.2.3)":`) — bỏ dòng phụ thuộc thụt sâu. */
function lockedPods(lock) {
    const out = {};
    let inPods = false;
    for (const line of String(lock || "").split(/\r?\n/)) {
        if (/^\S/.test(line))
            inPods = /^PODS:\s*$/.test(line);
        if (!inPods)
            continue;
        const m = /^ {2}- "?([^\s"(]+) \(([^)\s]+)\)"?:?\s*$/.exec(line);
        if (m && out[m[1]] === undefined)
            out[m[1]] = m[2];
    }
    return out;
}
function cmpVer(a, b) {
    const pa = String(a).split("."), pb = String(b).split(".");
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = pa[i] === undefined ? "0" : pa[i], y = pb[i] === undefined ? "0" : pb[i];
        if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
            const d = parseInt(x, 10) - parseInt(y, 10);
            if (d)
                return d < 0 ? -1 : 1;
        }
        else if (x !== y)
            return x < y ? -1 : 1;
    }
    return 0;
}
/** Ràng buộc kiểu CocoaPods/RubyGems: `x` / `= x` (đúng bản), `~> x.y` (>= x.y, < x+1), `~> x.y.z` (>= x.y.z, < x.y+1), >=, >, <=, <, !=. */
function versionSatisfies(ver, req) {
    const m = /^(~>|>=|<=|!=|>|<|=)?\s*(\S+)$/.exec(String(req).trim());
    if (!m)
        return true;
    const op = m[1] || "=", base = m[2], c = cmpVer(ver, base);
    switch (op) {
        case "=": return c === 0;
        case "!=": return c !== 0;
        case ">": return c > 0;
        case ">=": return c >= 0;
        case "<": return c < 0;
        case "<=": return c <= 0;
        default: {
            const segs = base.split(".");
            if (segs.length > 1)
                segs.pop();
            segs[segs.length - 1] = String(parseInt(segs[segs.length - 1], 10) + 1);
            return c >= 0 && cmpVer(ver, segs.join(".")) < 0;
        }
    }
}
/** Pod Podfile.lock đang khoá ở bản không thoả podspec (pod chưa có trong lock thì `pod install` tự thêm — không tính). */
function podPinMismatches(lock, podspec, subspecs) {
    const locked = lockedPods(lock);
    return podspecDeps(podspec, subspecs)
        .filter((d) => d.reqs.length && locked[d.name] !== undefined && !d.reqs.every((r) => versionSatisfies(locked[d.name], r)))
        .map((d) => ({ name: d.name, locked: locked[d.name], req: d.reqs.join(", ") }));
}
/** Lệnh dev phải chạy sau Build (Cocos 3.x không tự chạy CocoaPods): `pod install`, hoặc `pod update …` khi lock lệch. */
function podCommand(iosProjDir, subspecs) {
    const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : "");
    const bad = podPinMismatches(read(path.join(iosProjDir, "Podfile.lock")), read(path.join(iosProjDir, "FGSDK", "FGSDK.podspec")), subspecs);
    if (!bad.length)
        return `${exports.POD_ENV_PREFIX} pod install`;
    warn(`⚠️ Podfile.lock đang khoá ${bad.map((b) => `${b.name} ${b.locked} (podspec: ${b.req})`).join(", ")} → ` +
        `\`pod install\` sẽ dừng "In snapshot (Podfile.lock)". Chạy: cd "${iosProjDir}" && ` +
        `${exports.POD_ENV_PREFIX} pod update ${bad.map((b) => b.name).join(" ")}`);
    return `${exports.POD_ENV_PREFIX} pod update ${bad.map((b) => b.name).join(" ")}`;
}
// ── (4) Podfile: thêm pod 'FGSDK' (source pod, kéo hết third-party qua podspec) ─
const PODFILE_HEADER = "# Podfile — sinh bởi FGSDK extension.";
/** Dòng pod FGSDK (không thụt lề). Luôn ghi 'Core' cho rõ — ['Core'] là cách duy nhất để "không mạng ads nào". */
function fgsdkPodLine(subspecs) {
    const list = subspecs.map((s) => `'${s}'`).join(", ");
    return `pod 'FGSDK', :path => './FGSDK', :subspecs => [${list}]  # FGSDK source pod — subspec theo providers.ios, Build lại là ghi lại`;
}
// Dòng MỞ câu lệnh pod FGSDK đang hoạt động (dòng comment không khớp vì phải bắt đầu bằng `pod`), kể cả dạng tay
// `pod 'FGSDK/MAX', …`. Bản sao thuật toán ở cocos/fgsdk-cocos2x/native/tools/wire-fgsdk-2x-ios.js — sửa thì sửa cả hai.
const RE_FGSDK_POD = /^([ \t]*)pod[ \t]+(['"])FGSDK(?:\/[^'"]*)?\2/;
/** Bỏ comment `# …` cuối dòng Ruby (dấu # trong chuỗi giữ nguyên). */
function stripRubyComment(line) {
    let q = "";
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (q) {
            if (c === "\\")
                i++;
            else if (c === q)
                q = "";
        }
        else if (c === "'" || c === '"')
            q = c;
        else if (c === "#")
            return line.slice(0, i);
    }
    return line;
}
/** Tách đối số theo dấu phẩy cấp ngoài cùng (phẩy trong [ ], { }, ( ) hay chuỗi không tách). */
function splitTopLevel(s) {
    const out = [];
    let depth = 0, q = "", cur = "";
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (q) {
            cur += c;
            if (c === "\\" && i + 1 < s.length)
                cur += s[++i];
            else if (c === q)
                q = "";
            continue;
        }
        if (c === "'" || c === '"')
            q = c;
        else if ("([{".includes(c))
            depth++;
        else if (")]}".includes(c))
            depth--;
        if (c === "," && depth === 0) {
            out.push(cur.trim());
            cur = "";
            continue;
        }
        cur += c;
    }
    if (cur.trim())
        out.push(cur.trim());
    return out.filter((p) => p !== "");
}
/** Khoá của 1 đối số hash Ruby (`:k => v` / `k: v`), null khi không phải cặp khoá. */
function podOptKey(p) {
    const m = /^:?["']?(\w+)["']?\s*(?:=>|:(?!:))/.exec(p);
    return m ? m[1] : null;
}
/**
 * Tuỳ chọn game tự thêm vào câu `pod 'FGSDK…'` (`:inhibit_warnings => true`, `:modular_headers => true`, `:configurations => […]`…)
 * — giữ khi ghi lại dòng chuẩn. Bỏ `:path` / `:subspecs` (FGSDK quyết) và chuỗi version (pod :path không dùng).
 */
function fgsdkPodOptions(statement) {
    const rest = statement.replace(/^\s*pod[ \t]+(['"])FGSDK(?:\/[^'"]*)?\1[ \t]*,?/, "");
    return splitTopLevel(rest).filter((p) => {
        if (/^(['"])[^'"]*\1$/.test(p))
            return false;
        const k = podOptKey(p);
        return k !== "path" && k !== "subspecs";
    });
}
/**
 * Các câu lệnh pod FGSDK đang hoạt động. Ruby nối đối số xuống dòng dưới khi dòng kết thúc bằng `,` hoặc `\` (dòng trống /
 * chỉ comment ở giữa vẫn thuộc câu) ⇒ câu = dòng mở + các dòng nối tiếp. Khối: `target`/`abstract_target … do` mở khối target;
 * `do`, `def`, `if`… mở khối thường (thuộc target bao ngoài); `end` đóng.
 */
function fgsdkPodStatements(lines) {
    const out = [];
    const stack = [];
    const top = { id: 0, target: "" };
    let nextId = 1;
    for (let i = 0; i < lines.length; i++) {
        const code = stripRubyComment(lines[i]).trim();
        const m = RE_FGSDK_POD.exec(lines[i]);
        const owner = stack.length ? stack[stack.length - 1] : top;
        if (m) {
            let j = i, all = code, tail = code;
            while (/[,\\]$/.test(tail) && j + 1 < lines.length) {
                j++;
                const c = stripRubyComment(lines[j]).trim();
                if (!c)
                    continue;
                all = all.replace(/\\$/, "") + " " + c;
                tail = c;
            }
            out.push({ first: i, last: j, indent: m[1], options: fgsdkPodOptions(all), block: owner.id, target: owner.target });
            i = j;
            continue;
        }
        if (/^end\b/.test(code)) {
            stack.pop();
            continue;
        }
        const t = /^(?:abstract_)?target\b[\s(]*(['"])([^'"]+)\1/.exec(code);
        if (/\bdo(\s*\|[^|]*\|)?$/.test(code) || /^(?:def|if|unless|case|while|until|begin|class|module)\b/.test(code)) {
            stack.push(t ? { id: nextId++, target: t[2] } : owner);
        }
    }
    return out;
}
/** Chèn tuỳ chọn giữ lại vào dòng chuẩn — trước comment cuối dòng (nếu có). */
function podLineWith(podLine, options) {
    if (!options.length)
        return podLine;
    const cut = podLine.search(/\s+#/);
    const head = cut < 0 ? podLine : podLine.slice(0, cut);
    return head + options.map((o) => ", " + o).join("") + (cut < 0 ? "" : podLine.slice(cut));
}
/**
 * Ghi dòng pod FGSDK vào Podfile. Đã có: mỗi khối target giữ ĐÚNG 1 câu (câu đầu thay bằng dòng chuẩn, giữ thụt lề + tuỳ chọn
 * game thêm của mọi câu FGSDK trong khối; câu FGSDK khác CÙNG khối bị gỡ — kể cả dòng nối tiếp). Khối target khác (vd
 * target test) cũng được ghi lại cùng subspec chứ không bị xoá. Chưa có → chèn đầu khối target app (không thấy thì khối target
 * đầu tiên, không nữa thì cuối file). Giữ kiểu xuống dòng của từng dòng. Hàm thuần — test được không cần Mac.
 */
function applyFgsdkPodLine(content, podLine, appTarget) {
    const eol = content.includes("\r\n") ? "\r\n" : "\n";
    const parts = content.split(/(\r?\n)/); // [dòng, xuống dòng, dòng, …]
    const lines = parts.filter((_, k) => k % 2 === 0);
    const stmts = fgsdkPodStatements(lines);
    if (stmts.length) {
        const byBlock = new Map();
        for (const s of stmts)
            byBlock.set(s.block, [...(byBlock.get(s.block) || []), s]);
        const replace = new Map(); // dòng đầu câu giữ lại → nội dung mới
        const drop = new Set(); // mọi dòng của câu bị gỡ + dòng nối tiếp của câu giữ lại
        for (const group of byBlock.values()) {
            const opts = [];
            const keys = new Set();
            for (const s of group) {
                for (const o of s.options) {
                    const k = podOptKey(o) || o;
                    if (!keys.has(k)) {
                        keys.add(k);
                        opts.push(o);
                    }
                }
            }
            group.forEach((s, gi) => {
                for (let l = s.first; l <= s.last; l++)
                    if (gi > 0 || l > s.first)
                        drop.add(l);
            });
            replace.set(group[0].first, group[0].indent + podLineWith(podLine, opts));
        }
        // Dòng bị gỡ đi cùng dấu xuống dòng ĐỨNG TRƯỚC nó (đầu file thì dấu đứng sau) — giữ nguyên EOL của dòng còn lại.
        const out = [];
        for (let l = 0; l < lines.length; l++) {
            if (drop.has(l))
                continue;
            if (out.length)
                out.push(parts[2 * l - 1]);
            out.push(replace.has(l) ? replace.get(l) : lines[l]);
        }
        const res = out.join("");
        return { content: res, action: res === content ? "same" : "replaced" };
    }
    const reApp = appTarget
        ? new RegExp(`target\\s+['"]${appTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}['"]\\s+do[ \\t]*\\r?\\n`)
        : null;
    const m = (reApp && content.match(reApp)) || content.match(/target\s+['"][^'"]+['"]\s+do[ \t]*\r?\n/);
    if (m && m.index !== undefined) {
        const at = m.index + m[0].length;
        return { content: content.slice(0, at) + "  " + podLine + eol + content.slice(at), action: "inserted" };
    }
    return { content: content + `${eol}  ${podLine}${eol}`, action: "appended" };
}
// Phase 25: `adapters` = pod adapter MAX (đã lọc: chỉ khi subspec MAX) — ghi ngay sau câu pod FGSDK, có dấu `# FGSDK adapter MAX`.
function patchPodfile(iosProjDir, subspecs = ["Core", "MAX", "AdMob"], adapters = []) {
    const podfilePath = path.join(iosProjDir, "Podfile");
    const podLine = `  ${fgsdkPodLine(subspecs)}`;
    const appTarget = appTargetName(iosProjDir);
    if (fs.existsSync(podfilePath)) {
        const original = fs.readFileSync(podfilePath, "utf-8");
        let content = original;
        // Podfile do bản cũ sinh có target giữ chỗ 'cocos_engine' (thư viện tĩnh của engine) → pod không link vào app.
        if (content.startsWith(PODFILE_HEADER) && appTarget && appTarget !== "cocos_engine" && /^target 'cocos_engine' do$/m.test(content)) {
            content = content.replace(/^target 'cocos_engine' do$/m, `target '${appTarget}' do`);
            log(`✅ Podfile (do FGSDK sinh): target 'cocos_engine' → '${appTarget}' (target app).`);
        }
        // platform :ios >= iOS tối thiểu (Firebase 12.10.0 cần 15.0 — thấp hơn là `pod install` dừng).
        const reActive = /^([ \t]*)platform :ios, *['"]([0-9.]+)['"].*$/m;
        const mA = reActive.exec(content);
        const D = loadBuildDefaults();
        if (mA && D && D.iosVersionBelowMin(mA[2])) {
            content = content.replace(reActive, `${mA[1]}platform :ios, '${iosMin()}'`);
            log(`✅ Podfile platform :ios ${mA[2]} → ${iosMin()}`);
        }
        else if (!mA) {
            content = `platform :ios, '${iosMin()}'\n` + content;
            log(`✅ Podfile += platform :ios, '${iosMin()}'`);
        }
        // Firebase 12 có pod Swift phụ thuộc pod ObjC không khai module → build thư viện TĨNH (không use_frameworks!)
        // thì `pod install` dừng "does not define modules". Bật module header — cách CocoaPods khuyên (gặp thật ở 2.x 1.0.23).
        if (!/^[ \t]*use_frameworks!/m.test(content) && !/^[ \t]*use_modular_headers!/m.test(content)) {
            const mPlat = reActive.exec(content);
            const modLine = "use_modular_headers!  # FGSDK: Firebase 12 (pod Swift) build tĩnh cần module";
            content = mPlat
                ? content.slice(0, mPlat.index + mPlat[0].length) + "\n" + modLine + content.slice(mPlat.index + mPlat[0].length)
                : modLine + "\n" + content;
            log("✅ Podfile += use_modular_headers! (Podfile không có use_frameworks!)");
        }
        // Dòng pod ghi lại MỖI lần Build (subspec đổi theo providers.ios) — trước đây có rồi là bỏ qua.
        const pod = applyFgsdkPodLine(content, podLine.trim(), appTarget);
        content = pod.content;
        if (pod.action === "same")
            log(`ℹ️ Podfile đã có pod 'FGSDK' đúng subspec [${subspecs.join(", ")}].`);
        else if (pod.action === "replaced")
            log(`✅ Podfile: pod 'FGSDK' → subspec [${subspecs.join(", ")}] (đổi subspec thì phải pod install lại).`);
        else {
            if (pod.action === "appended")
                warn("⚠️ Không tìm thấy 'target ... do' trong Podfile → append pod ở cuối (kiểm tra thủ công).");
            log(`✅ Podfile patched (pod 'FGSDK', subspec [${subspecs.join(", ")}]).`);
        }
        content = podfileAdapters(content, adapters);
        if (content !== original)
            fs.writeFileSync(podfilePath, content, "utf-8");
    }
    else {
        // Cocos không sinh Podfile → tạo mới tối thiểu, target = target APP đọc từ xcodeproj (pod phải link vào app).
        // Không đọc được thì giữ chỗ 'cocos_engine' + cảnh báo (dev đổi cho khớp).
        const xp = findXcodeproj(iosProjDir);
        const content = [
            PODFILE_HEADER,
            `platform :ios, '${iosMin()}'`,
            ...(xp ? [`project '${xp}'`] : []),
            `# ⚠️ Đổi tên target cho khớp Xcode target thật của bạn nếu khác.`,
            `target '${appTarget || "cocos_engine"}' do`,
            `  use_frameworks!`,
            podLine,
            `end`,
            ``,
        ].join("\n");
        fs.writeFileSync(podfilePath, podfileAdapters(content, adapters), "utf-8");
        if (appTarget)
            log(`✅ Podfile tạo mới (target app '${appTarget}', pod FGSDK).`);
        else
            warn("⚠️ Podfile chưa có → đã tạo mới tối thiểu nhưng KHÔNG đọc được target app trong xcodeproj. VERIFY(mac): sửa tên target cho đúng.");
    }
}
/** Ghi lại dòng pod adapter MAX (gỡ dòng có dấu của Build trước, thêm danh sách hiện tại). Pod game tự khai thì giữ, không trùng. */
function podfileAdapters(content, adapters) {
    const r = (0, adnetworks_1.applyAdapterPods)(content, adapters);
    if (adapters.length && !r.anchor)
        warn("⚠️ Podfile không có câu pod 'FGSDK' → không ghi được pod adapter MAX.");
    if (r.kept.length)
        warn(`⚠️ Podfile đã tự khai ${r.kept.join(", ")} → giữ nguyên dòng của game (bản ghim FGSDK có thể khác).`);
    if (r.content !== content)
        log(`✅ Podfile: pod adapter MAX ${r.added.length ? r.added.join(", ") : "(gỡ hết)"} (pod install lại để có hiệu lực).`);
    return r.content;
}
// ── (5) add FGBridge.{h,mm} vào Xcode project (source, KHÔNG qua pod) ──────────
// FGBridge cần header engine (JsbBridgeWrapper) → không đóng pod. Add thẳng vào target APP.
// Ref bản cũ: dùng lib `xcode` addFile + build phase (bản cũ thao tác framework; đây là source).
// ĐƯỜNG DẪN: xcodeproj do CMake sinh đặt `projectDirPath` = thư mục nguồn CMake (vd native/engine/ios), KHÔNG phải
// ios/proj chứa .xcodeproj ⇒ $(SRCROOT) và đường dẫn "<group>" đều tính từ đó. Bản trước ghi cứng "$(SRCROOT)/FGSDK/FGSDK"
// + file "FGSDK/FGBridge.mm" trong group có path "FGSDK" (⇒ …/FGSDK/FGSDK/FGBridge.mm) → Xcode không thấy file. Nay tính
// đường dẫn tương đối từ PROJECT_DIR thật tới ios/proj/FGSDK và dùng sourceTree SOURCE_ROOT (= $(SRCROOT)).
const unqPbx = (v) => String(v == null ? "" : v).replace(/^"|"$/g, "");
const quotePbx = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
async function patchXcodeProj(iosProjDir) {
    const xp = findXcodeproj(iosProjDir);
    if (!xp) {
        err("❌ Không tìm thấy .xcodeproj trong ios/proj.");
        return;
    }
    const pbxPath = path.join(iosProjDir, xp, "project.pbxproj");
    if (!fs.existsSync(pbxPath)) {
        err("❌ Không tìm thấy project.pbxproj:", pbxPath);
        return;
    }
    const project = xcode.project(pbxPath);
    await new Promise((resolve, reject) => {
        project.parse((e) => (e ? reject(e) : resolve()));
    });
    // Target APP (productType application) — KHÔNG lấy getFirstTarget(): CMake xếp ALL_BUILD/ZERO_CHECK (aggregate,
    // không có Sources) hoặc cocos_engine (thư viện tĩnh) lên trước.
    const targets = project.pbxNativeTargetSection();
    const apps = Object.keys(targets).filter((k) => !k.endsWith("_comment") && unqPbx(targets[k].productType) === "com.apple.product-type.application");
    const appUuid = pickAppTarget(apps, (k) => unqPbx(targets[k].name));
    if (!appUuid) {
        err("❌ Không tìm thấy target app (productType application) trong xcodeproj → không gắn được FGBridge.mm.");
        return;
    }
    log("▶ Target app:", unqPbx(targets[appUuid].name));
    const first = project.getFirstProject().firstProject;
    const projectDir = path.resolve(iosProjDir, unqPbx(first.projectDirPath));
    const fromSrcRoot = (abs) => {
        const r = path.relative(projectDir, abs).split(path.sep).join("/");
        return r === "" ? "." : r;
    };
    // Group FGSDK (chỉ để gom trong navigator — không mang path, file tự định vị bằng SOURCE_ROOT).
    let groupKey = project.findPBXGroupKey({ name: "FGSDK" });
    if (!groupKey) {
        const g = project.addPbxGroup([], "FGSDK");
        delete g.pbxGroup.path;
        groupKey = g.uuid;
        project.addToPbxGroup(groupKey, first.mainGroup);
        log("✅ Tạo group FGSDK trong xcodeproj.");
    }
    // FGBridge.mm → Sources của target app (và CHỈ target app); FGBridge.h → chỉ file reference.
    const refs = project.pbxFileReferenceSection();
    const buildFiles = project.pbxBuildFileSection();
    const phases = project.hash.project.objects["PBXSourcesBuildPhase"] || {};
    const appPhaseUuids = (targets[appUuid].buildPhases || []).map((p) => p.value);
    const ensureRef = (file, compile) => {
        const rel = fromSrcRoot(path.join(iosProjDir, "FGSDK", file));
        const keys = Object.keys(refs).filter((k) => !k.endsWith("_comment") && path.posix.basename(unqPbx(refs[k].path)) === file);
        if (!keys.length) {
            const f = compile
                ? project.addSourceFile(rel, { target: appUuid, sourceTree: "SOURCE_ROOT" }, groupKey)
                : project.addHeaderFile(rel, { sourceTree: "SOURCE_ROOT" }, groupKey);
            if (f)
                log(`✅ + ${file} vào xcodeproj${compile ? " (compile sources của target app)" : ""}.`);
            return;
        }
        // Đã có (build trước mà Cocos không sinh lại xcodeproj): sửa đường dẫn tại chỗ nếu lệch — giữ UUID cho idempotent.
        for (const k of keys) {
            if (unqPbx(refs[k].path) !== rel || unqPbx(refs[k].sourceTree) !== "SOURCE_ROOT") {
                refs[k].path = quotePbx(rel);
                refs[k].sourceTree = "SOURCE_ROOT";
                log(`✅ Sửa đường dẫn ${file} trong xcodeproj → $(SRCROOT)/${rel}`);
            }
        }
        if (!compile)
            return;
        const refOf = (bf) => buildFiles[bf] && buildFiles[bf].fileRef;
        // Gỡ khỏi Sources của target KHÁC (bản cũ gắn vào getFirstTarget — biên dịch 2 nơi là trùng symbol khi link).
        for (const pk of Object.keys(phases)) {
            if (pk.endsWith("_comment") || appPhaseUuids.includes(pk))
                continue;
            const list = phases[pk].files || [];
            const drop = list.filter((e) => keys.includes(refOf(e.value)));
            if (!drop.length)
                continue;
            phases[pk].files = list.filter((e) => !keys.includes(refOf(e.value)));
            for (const e of drop) {
                delete buildFiles[e.value];
                delete buildFiles[e.value + "_comment"];
            }
            log(`✅ Gỡ ${file} khỏi Sources của target không phải app.`);
        }
        const appPhase = appPhaseUuids.find((u) => !!phases[u]);
        if (!appPhase) {
            warn(`⚠️ Target app không có Sources build phase → tự thêm ${file} vào target trong Xcode.`);
            return;
        }
        if (!(phases[appPhase].files || []).some((e) => keys.includes(refOf(e.value)))) {
            const bf = { uuid: project.generateUuid(), fileRef: keys[0], basename: file, group: "Sources" };
            project.addToPbxBuildFileSection(bf);
            (phases[appPhase].files = phases[appPhase].files || []).push({ value: bf.uuid, comment: `${file} in Sources` });
            log(`✅ + ${file} vào compile sources của target app.`);
        }
    };
    ensureRef("FGBridge.mm", true);
    ensureRef("FGBridge.h", false);
    // Header search path của target app: FGBridge.mm `#import "FGSDKIOS.h"` / "bridge/FGBridgeCoreIOS.h" phải thấy source
    // pod ở ios/proj/FGSDK/FGSDK (FGBridge.mm biên dịch trong target app, không trong pod).
    const relHdr = fromSrcRoot(path.join(iosProjDir, "FGSDK", "FGSDK"));
    const hspRaw = relHdr === "." ? "$(SRCROOT)" : `$(SRCROOT)/${relHdr}`;
    const HSP = quotePbx(/\s/.test(hspRaw) ? `"${hspRaw}"` : hspRaw); // có khoảng trắng → bọc "…" để Xcode không tách
    const OLD_HSP = '"$(SRCROOT)/FGSDK/FGSDK"'; // bản cũ ghi cứng vào MỌI config — sai khi PROJECT_DIR ≠ ios/proj
    const configs = project.pbxXCBuildConfigurationSection();
    const lists = project.pbxXCConfigurationList();
    const appList = lists[targets[appUuid].buildConfigurationList];
    const appConfigs = ((appList && appList.buildConfigurations) || []).map((c) => c.value);
    for (const k of Object.keys(configs)) {
        const bs = configs[k] && configs[k].buildSettings;
        if (!bs)
            continue;
        let cur = bs.HEADER_SEARCH_PATHS;
        if (HSP !== OLD_HSP && cur !== undefined) {
            if (Array.isArray(cur))
                bs.HEADER_SEARCH_PATHS = cur = cur.filter((x) => x !== OLD_HSP);
            else if (cur === OLD_HSP) {
                delete bs.HEADER_SEARCH_PATHS;
                cur = undefined;
            }
        }
        if (!appConfigs.includes(k))
            continue;
        if (cur === undefined)
            bs.HEADER_SEARCH_PATHS = ['"$(inherited)"', HSP];
        else if (Array.isArray(cur)) {
            if (!cur.includes(HSP))
                cur.push(HSP);
        }
        else if (cur !== HSP) {
            bs.HEADER_SEARCH_PATHS = [cur, HSP];
        }
    }
    applyUnityXcodeSettings(project);
    fs.writeFileSync(pbxPath, project.writeSync(), "utf-8");
    log(`✅ xcodeproj patched (FGBridge + header search path ${hspRaw} + thiết lập Unity 4.1.0).`);
    // VERIFY(mac): sau `pod install` phải mở .xcworkspace (không mở .xcodeproj) để pod FGSDK có hiệu lực.
}
// Phần Xcode project của Unity FGIOSPostProcessBuild.ModifyXcodeProject @4.1.0 (U:FGIOSPostProcessBuild.cs:423-477),
// áp lên target app (productType application). Framework (:447-454) đi qua podspec. Phần chỉ có nghĩa với Unity
// (target UnityFramework/test, ALWAYS_EMBED=NO cấp project) bỏ — xem notes AG7b §5.
function applyUnityXcodeSettings(project) {
    const D = loadBuildDefaults();
    if (!D)
        return;
    const unq = (v) => String(v == null ? "" : v).replace(/^"|"$/g, "");
    const targets = project.pbxNativeTargetSection();
    const lists = project.pbxXCConfigurationList();
    const configs = project.pbxXCBuildConfigurationSection();
    const settingsOf = (listUuid) => {
        const l = lists[listUuid];
        return ((l && l.buildConfigurations) || [])
            .map((c) => configs[c.value] && configs[c.value].buildSettings)
            .filter((bs) => !!bs);
    };
    const done = [];
    const appUuids = Object.keys(targets).filter((k) => !k.endsWith("_comment") && unq(targets[k].productType) === "com.apple.product-type.application");
    if (!appUuids.length)
        warn("⚠️ xcodeproj không có target app → bỏ qua thiết lập Xcode Unity (linker flag, capability).");
    for (const uuid of appUuids) {
        const all = settingsOf(targets[uuid].buildConfigurationList);
        for (const bs of all) {
            // Unity ép YES ở target app (:443). Chỉ sửa khi target tự đặt khác YES: ghi YES cấp target khi chưa có
            // làm CocoaPods cảnh báo "overrides" mỗi lần pod install, còn xcconfig của Pods đã cấp YES khi có pod Swift.
            if (bs.ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES !== undefined && unq(bs.ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES) !== "YES") {
                bs.ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES = "YES";
                done.push("ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES=YES");
            }
            if (D.iosVersionBelowMin(bs.IPHONEOS_DEPLOYMENT_TARGET)) {
                bs.IPHONEOS_DEPLOYMENT_TARGET = iosMin();
                done.push("IPHONEOS_DEPLOYMENT_TARGET=" + iosMin());
            }
        }
        // AddLdFlagIfMissing (:457-460, :479-487): cờ đã có ở BẤT KỲ config nào thì thôi; chưa có thì thêm vào mọi
        // config. Tạo mới thì kèm $(inherited) để không che OTHER_LDFLAGS của Pods.
        for (const flag of D.IOS_LDFLAGS) {
            if (all.some((bs) => JSON.stringify(bs.OTHER_LDFLAGS || "").includes(flag)))
                continue;
            for (const bs of all) {
                const cur = bs.OTHER_LDFLAGS;
                if (cur === undefined)
                    bs.OTHER_LDFLAGS = ['"$(inherited)"', `"${flag}"`];
                else if (Array.isArray(cur))
                    cur.push(`"${flag}"`);
                else
                    bs.OTHER_LDFLAGS = [cur, `"${flag}"`];
            }
            done.push("OTHER_LDFLAGS+=" + flag);
        }
        // Capability In-App Purchase (:471-473, #if UNITY_IAP_ENABLE) = TargetAttributes.SystemCapabilities.
        const first = project.getFirstProject().firstProject;
        first.attributes = first.attributes || {};
        const ta = (first.attributes.TargetAttributes = first.attributes.TargetAttributes || {});
        const attr = (ta[uuid] = ta[uuid] || {});
        const caps = (attr.SystemCapabilities = attr.SystemCapabilities || {});
        for (const cap of D.IOS_CAPABILITIES) {
            if (!caps[cap]) {
                caps[cap] = { enabled: 1 };
                done.push("capability " + cap);
            }
        }
    }
    // Deployment target cấp project (target không tự đặt thì kế thừa giá trị này).
    for (const bs of settingsOf(project.getFirstProject().firstProject.buildConfigurationList)) {
        if (D.iosVersionBelowMin(bs.IPHONEOS_DEPLOYMENT_TARGET)) {
            bs.IPHONEOS_DEPLOYMENT_TARGET = iosMin();
            done.push("project IPHONEOS_DEPLOYMENT_TARGET=" + iosMin());
        }
    }
    if (done.length)
        log("✅ xcodeproj thiết lập Unity 4.1.0:", Array.from(new Set(done)).join(", "));
}
// ── (6) patch AppDelegate: gọi [FGBridge install] + handleOpenURL ─────────────
function patchAppDelegate(iosProjDir) {
    // AppDelegate.mm của Cocos iOS thường ở ios/proj (hoặc thư mục con). Tìm đệ quy.
    const findAppDelegate = (dir) => {
        try {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, e.name);
                if (e.isDirectory()) {
                    if (e.name.includes("CompilerId") || e.name === "FGSDK" || e.name === "Pods")
                        continue;
                    const found = findAppDelegate(full);
                    if (found)
                        return found;
                }
                else if (e.name === "AppDelegate.mm" || e.name === "AppDelegate.m") {
                    return full;
                }
            }
        }
        catch { /* ignore */ }
        return null;
    };
    const adPath = findAppDelegate(iosProjDir);
    if (!adPath) {
        warn("⚠️ Không tìm thấy AppDelegate.mm → bỏ qua patch (gọi [FGBridge install] thủ công).");
        return;
    }
    log("▶ AppDelegate:", adPath);
    let content = fs.readFileSync(adPath, "utf-8");
    let updated = false;
    // import
    if (!content.includes('#import "FGBridge.h"')) {
        // chèn sau #import cuối cùng (hoặc đầu file nếu không có).
        const lastImport = content.lastIndexOf("#import");
        if (lastImport !== -1) {
            const eol = content.indexOf("\n", lastImport);
            content = content.slice(0, eol + 1) + `#import "FGBridge.h"  ${MARK_BEGIN}import${MARK_END}\n` + content.slice(eol + 1);
        }
        else {
            content = `#import "FGBridge.h"\n` + content;
        }
        updated = true;
    }
    // [FGBridge install] trong application:didFinishLaunchingWithOptions: (trước return YES).
    if (!content.includes("[FGBridge install]")) {
        // chèn ngay sau dòng có "didFinishLaunchingWithOptions" + mở "{" — an toàn: chèn trước "return YES;" đầu tiên
        // NẰM TRONG method đó. Đơn giản hóa: chèn trước "return YES;" đầu tiên của file.
        const m = content.match(/return\s+YES\s*;/);
        if (m && m.index !== undefined) {
            content =
                content.slice(0, m.index) +
                    `[FGBridge install];  ${MARK_BEGIN}install${MARK_END}\n    ` +
                    content.slice(m.index);
            updated = true;
        }
        else {
            warn("⚠️ Không tìm thấy 'return YES;' trong AppDelegate → chèn [FGBridge install] thất bại, làm thủ công.");
        }
    }
    // handleOpenURL — thêm openURL handler nếu chưa có (custom scheme gl<app_key> / OneLink).
    if (!content.includes("[FGBridge handleOpenURL:")) {
        // Chèn method mới trước @end cuối. VERIFY(mac): nếu AppDelegate đã có openURL riêng, gộp thủ công.
        const method = [
            ``,
            `${MARK_BEGIN}openurl`,
            `- (BOOL)application:(UIApplication *)app openURL:(NSURL *)url options:(NSDictionary<UIApplicationOpenURLOptionsKey,id> *)options {`,
            `    [FGBridge handleOpenURL:url];`,
            `    return YES;`,
            `}`,
            `${MARK_END}openurl`,
            ``,
        ].join("\n    ");
        const endIdx = content.lastIndexOf("@end");
        if (endIdx !== -1) {
            content = content.slice(0, endIdx) + method + "\n" + content.slice(endIdx);
            updated = true;
        }
    }
    if (updated) {
        fs.writeFileSync(adPath, content, "utf-8");
        log("✅ AppDelegate patched ([FGBridge install] + openURL).");
    }
    else {
        log("ℹ️ AppDelegate đã patch trước đó — bỏ qua.");
    }
}
// ── (7) orchestrator ──────────────────────────────────────────────────────────
// Gọi trong hooks onAfterBuild khi platform === 'ios' (build đã sinh ios/proj).
async function injectIos(options, flags) {
    var _a, _b, _c;
    try {
        // @ts-ignore — Editor global Cocos.
        const projectRoot = Editor.Project.path;
        const pluginDir = (0, global_1.pluginPath)("ios");
        const iosProjDir = resolveIosProjDir(options);
        if (!iosProjDir)
            return;
        // config = assets/resources (do menu Fetch Config kéo về). KHÔNG bundle trong pack nữa.
        const assetsSrc = path.join(projectRoot, "assets", "resources");
        const cfgPath = path.join(assetsSrc, "fg_main_config.json");
        if (!fs.existsSync(cfgPath)) {
            warn("⚠️ Chưa có assets/resources/fg_main_config.json → chép bộ file config vào fgsdk-config/ trước khi Build.");
        }
        const cfg = fs.existsSync(cfgPath) ? readJson(cfgPath) : null;
        const adsPath = path.join(assetsSrc, "fg_ads_config.json");
        const ads = fs.existsSync(adsPath) ? readJson(adsPath) : null;
        log("▶ injectIos — iosProjDir:", iosProjDir);
        log("▶ configSrc:", assetsSrc);
        // Cocos sinh lại xcodeproj (CMake) theo "Target iOS Version" của panel Build → thấp hơn iOS tối thiểu thì lần
        // CMake chạy lại sẽ hạ deployment target về như cũ (pod Firebase 12 cần 15.0).
        const osTarget = (_c = (_b = (_a = options === null || options === void 0 ? void 0 : options.packages) === null || _a === void 0 ? void 0 : _a.ios) === null || _b === void 0 ? void 0 : _b.osTarget) === null || _c === void 0 ? void 0 : _c.iphoneos;
        const D = loadBuildDefaults();
        if (osTarget && D && D.iosVersionBelowMin(osTarget)) {
            warn(`⚠️ Build panel iOS: Target iOS Version = ${osTarget} < ${iosMin()} (Firebase 12.10.0 / Unity 4.1.0) → đặt ${iosMin()} rồi Build lại.`);
        }
        // Mạng ads theo providers.ios (Phase 21) → subspec pod FGSDK; native iOS kéo AdMob (như Unity UsesAdmob, B-ios notes).
        const plan = (0, adnetworks_1.readAdNetworkPlan)(adsPath, "ios");
        const subspecs = (0, adnetworks_1.iosSubspecs)(plan);
        log((0, adnetworks_1.describePlan)(plan, `pod FGSDK subspec [${subspecs.join(", ")}]`));
        const fb = (0, adnetworks_1.fallbackWarning)(plan);
        if (fb)
            (0, adnetworks_1.loud)(fb);
        // Adapter MAX (Phase 25): pod adapter chỉ khi subspec MAX; adapter google / googleadmanager kéo GMA ⇒ Info.plist phải có app id.
        const sel = (0, adnetworks_1.readMaxAdapterSelection)(projectRoot);
        const ad = (0, adnetworks_1.describeAdapters)(sel, plan);
        if (ad)
            (ad.skipped ? warn : log)(ad.skipped ? `⚠️ ${ad.line}` : ad.line);
        const adapters = subspecs.includes("MAX") ? sel.list : [];
        copyFgsdkIos(iosProjDir, pluginDir);
        copyConfigToIos(iosProjDir, assetsSrc);
        patchInfoPlist(iosProjDir, cfg, ads, flags, subspecs.includes("AdMob") || (0, adnetworks_1.adaptersPullGma)(adapters));
        patchPodfile(iosProjDir, subspecs, adapters);
        // Cocos 3.x không tự chạy CocoaPods → chỉ báo lệnh; Podfile.lock khoá lệch bản ghim thì là `pod update …` (cảnh báo).
        const podCmd = podCommand(iosProjDir, subspecs);
        await patchXcodeProj(iosProjDir);
        patchAppDelegate(iosProjDir);
        // LANG + LC_ALL: CocoaPods crash "Unicode Normalization not appropriate for ASCII-8BIT" khi locale hiệu lực không UTF-8.
        log(`🎉 injectIos DONE. VERIFY(mac): cd "${iosProjDir}" && ${podCmd} rồi mở .xcworkspace.`);
    }
    catch (e) {
        err("❌ injectIos lỗi:", e);
    }
}
//# sourceMappingURL=iosutils.js.map