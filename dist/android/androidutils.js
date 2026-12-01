"use strict";
// androidutils.ts — logic inject FGSDK vào project native Android mà Cocos Creator sinh ra.
// PORT từ extension cũ (global-sdk/source/android/androidutils.ts): giữ nguyên thuật toán
// tìm project path (Editor.Project.path + native/engine/android), dùng @xmldom/xmldom để
// merge manifest, fs-extra để copy, và pattern idempotent (marker / getOrCreate) — chỉ đổi
// tên file / deps / package / activity-call cho payload FGSDK mới.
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
exports.findBlock = findBlock;
exports.readJson = readJson;
exports.readAdmobAppIdFromConfig = readAdmobAppIdFromConfig;
exports.patchAppBuildGradle = patchAppBuildGradle;
exports.patchAndroidManifest = patchAndroidManifest;
exports.patchAppActivity = patchAppActivity;
exports.copyFgsdkLibs = copyFgsdkLibs;
exports.copyConfigToAssets = copyConfigToAssets;
exports.injectAndroid = injectAndroid;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
const xmldom_1 = require("@xmldom/xmldom");
const global_1 = require("../global");
const adnetworks_1 = require("../adnetworks");
// ── log helper (ref bản cũ: console.log("[global-sdk] ...")) ──────────────────
function log(...a) {
    console.log(`[${global_1.PACKAGE_NAME}]`, ...a);
}
function warn(...a) {
    console.warn(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`);
}
function err(...a) {
    console.error(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`);
}
// Marker idempotent — chạy Build nhiều lần không nhân đôi (thay cho pattern "content.includes(dep)" bản cũ).
const MARK_BEGIN = "// FGSDK BEGIN";
const MARK_END = "// FGSDK END";
// Marker comment block deeplink — verbatim SdkComment của Unity FGSetupConfig.
const DEEPLINK_MARK = "FGSDK_DEEPLINK";
// Thiết lập build Unity 4.1.0 dùng chung 3 engine (plugins/tools/fg-build-defaults.js, sync-sdk rải từ native/tools).
function loadBuildDefaults() {
    try {
        return require((0, global_1.pluginPath)("tools", "fg-build-defaults.js"));
    }
    catch (e) {
        err("❌ Thiếu plugins/tools/fg-build-defaults.js (cài lại extension) → manifest thiếu thiết lập Unity 4.1.0:", e);
        return null;
    }
}
// ── helper tìm block { ... } theo keyword (PORT y hệt findBlock bản cũ) ────────
function findBlock(src, keyword) {
    const idx = src.indexOf(keyword);
    if (idx === -1)
        return null;
    const braceStart = src.indexOf("{", idx);
    if (braceStart === -1)
        return null;
    let depth = 0;
    for (let i = braceStart; i < src.length; i++) {
        const ch = src[i];
        if (ch === "{")
            depth++;
        else if (ch === "}") {
            depth--;
            if (depth === 0)
                return { start: idx, end: i + 1 };
        }
    }
    return null;
}
// ── (6) đọc JSON + lấy admob app id ───────────────────────────────────────────
// Ref bản cũ: readJsonFromAssets(). 4.1.0: app id nằm ở fg_ads_config.json `admobAppId.android`;
// config v1 (chưa có file ads) vẫn lấy android.main_ads_config.google_admob_app_id (QD2).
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
/** AdMob app id Android: ads `admobAppId.android` → fallback v1 main; "" = không có (ghi gì do admobAppIdPlan quyết). */
function readAdmobAppIdFromConfig(configPath, adsPath) {
    const cfg = fs.existsSync(configPath) ? readJson(configPath) : null;
    const ads = fs.existsSync(adsPath) ? readJson(adsPath) : null;
    return (0, global_1.platformFields)(cfg, ads, "android").admobAppId;
}
// ── (1) patch app/build.gradle: chèn deps AAR + local-aar + Kotlin ────────────
// Ref bản cũ: patchBuildGradle() (chèn dependencies theo brace-depth). Khác: đọc deps
// verbatim từ plugins/android/app-build.gradle (payload mình) thay vì hard-code, dùng
// flatDir + implementation(name:'fgsdk-release', ext:'aar') cho AAR local.
//
// ⚠️ Glue FGBridgeAndroid.kt là Kotlin → app module PHẢI biên dịch được Kotlin. Cách ít
//    ma sát nhất trong app/build.gradle: apply plugin 'kotlin-android' + kotlin-stdlib.
//    (Kotlin gradle plugin CLASSPATH phải có ở project-level build.gradle — xem note ở output,
//    androidutils chỉ đụng app module theo yêu cầu.)
// Phase 21: chỉ chép nhóm dep mạng ads cần (`plan`, xem adnetworks.ts) — không truyền = đủ như trước.
// Phase 25: `adapters` = adapter MAX vào app (đã lọc: chỉ khi kèm MAX) — dòng implementation + repo maven của nó vào cùng khối.
function patchAppBuildGradle(projPath, pluginDir, plan, adapters = []) {
    const gradlePath = path.join(projPath, "app", "build.gradle");
    const pluginGradle = path.join(pluginDir, "app-build.gradle");
    if (!fs.existsSync(gradlePath)) {
        err("❌ Không tìm thấy app/build.gradle:", gradlePath);
        return;
    }
    let content = fs.readFileSync(gradlePath, "utf-8");
    // Block FGSDK từ lần build trước → GỠ rồi chèn lại bản mới. Trước đây bỏ qua ("idempotent") ⇒ mọi lần bump
    // deps (billing 7→8, connector 2.3.0→2.2.0) không bao giờ tới được project đã build một lần.
    const oldBlock = new RegExp(`[ \\t]*${MARK_BEGIN}[^\\n]*\\n[\\s\\S]*?${MARK_END}[^\\n]*\\r?\\n?`);
    if (oldBlock.test(content)) {
        content = content.replace(oldBlock, "");
        log("♻️ app/build.gradle: gỡ block FGSDK cũ, chèn lại deps theo payload mới");
    }
    // Đọc các dòng dependency verbatim từ payload app-build.gradle (giữ đúng version spec §17).
    // KHÔNG dùng findBlock: payload có ví dụ `dependencies {` trong COMMENT → findBlock bắt nhầm
    // block comment (rỗng). Thay vào: quét mọi dòng bắt đầu bằng `implementation` (dòng comment
    // bắt đầu `//` nên tự loại), lọc theo tiêu đề nhóm `// [fgsdk-group: …]`.
    let depLines = [];
    if (fs.existsSync(pluginGradle)) {
        const pg = fs.readFileSync(pluginGradle, "utf-8");
        const sel = (0, adnetworks_1.selectGradleDeps)(pg, plan ? (0, adnetworks_1.androidGroups)(plan) : ["core", "max", "gma", "native"]);
        depLines = sel.lines;
        if (sel.skipped.length) {
            const name = (l) => {
                const m = /["']([^"':]+:[^"':]+):/.exec(l);
                return m ? m[1] : l;
            };
            log(`ℹ️ app/build.gradle: bỏ dep mạng ads không dùng: ${sel.skipped.map(name).join(", ")}`);
        }
    }
    else {
        warn("⚠️ Không tìm thấy payload app-build.gradle:", pluginGradle);
    }
    // AAR: KHÔNG khai `implementation(name:'fgsdk-release')` + KHÔNG flatDir. Cocos app/build.gradle
    //   đã có sẵn `implementation fileTree(dir:'libs', include:['*.aar'])` → tự nuốt fgsdk-release.aar
    //   trong app/libs (copyFgsdkLibs copy vào đó). Khai thêm → AAR vào 2 lần → Duplicate class.
    //   Glue FGBridgeAndroid nhúng sẵn trong AAR (qua :cocos-stub). kotlin-stdlib phải khai runtime
    //   (AAR là Kotlin). deps third-party verbatim từ payload (AAR local không mang transitive deps).
    const injectLines = [
        `    ${MARK_BEGIN} — deps third-party + kotlin-stdlib (AAR do Cocos fileTree(libs) tự include)`,
        ...(plan ? [`    // mạng quảng cáo đóng gói: ${(0, adnetworks_1.planSummary)(plan)}`] : []),
        `    implementation "org.jetbrains.kotlin:kotlin-stdlib"`,
        ...depLines.map((l) => `    ${l}`),
        // Adapter MAX: repo maven riêng (Mintegral / Pangle / BidMachine) khai ngay trong khối — project.repositories của module app,
        // Build sau gỡ cùng khối. Cocos không khoá repo ở settings (dependencyResolutionManagement) nên khai ở module được.
        ...(adapters.length ? [`    // adapter MAX (fgsdk-modules/${adnetworks_1.MAX_ADAPTERS_FILE}): ${adapters.map((a) => a.id).join(", ")}`] : []),
        ...(0, adnetworks_1.adapterMavenRepos)(adapters).map((u) => `    project.repositories.maven { url "${u}" }   // repo adapter MAX`),
        ...(0, adnetworks_1.adapterGradleLines)(adapters).map((l) => `    ${l}`),
        `    ${MARK_END}`,
    ].join("\n");
    const depsBlk = findBlock(content, "dependencies");
    if (depsBlk) {
        const insertAt = depsBlk.end - 1;
        content = content.slice(0, insertAt) + injectLines + "\n" + content.slice(insertAt);
    }
    else {
        content += `\ndependencies {\n${injectLines}\n}\n`;
        log("✅ Tạo mới dependencies block trong app/build.gradle");
    }
    // config packaging: Cocos app sourceSets chỉ lấy assets từ `${RES_PATH}/data` (build output, regenerate
    //   mỗi Build). Thêm `assets.srcDir "assets"` → app/assets (persistent, nơi copyConfigToAssets ghi
    //   fg_main_config.json) được đóng vào APK → SDK AssetManager.open đọc được lúc runtime.
    if (!content.includes(`assets.srcDir "assets"`)) {
        content = content.replace(/(sourceSets\.main\s*\{)/, `$1\n        assets.srcDir "assets"  // FGSDK: đóng app/assets (config) vào APK`);
        log("✅ + assets.srcDir \"assets\" (đóng config vào APK)");
    }
    // minSdk: SDK cần ≥24 (billing/appsflyer/firebase). Ép sàn 24 (giữ nếu property đã cao hơn).
    content = content.replace(/minSdkVersion\s+PROP_MIN_SDK_VERSION/, `minSdkVersion Math.max(24, (PROP_MIN_SDK_VERSION as String).toInteger())  // FGSDK cần ≥24`);
    // Template Cocos bật minify cho release: R8 FAIL "Missing class" (AdMob 25 gọi android.media.LoudnessCodecController
    // của API 35 trong khi compileSdk 34; firebase-installations-ktx gọi com.google.firebase.ktx.Firebase) và còn strip
    // class SDK tra bằng reflection. Cùng quyết định với bản 2.x (wire-fgsdk-2x.ps1). Game muốn minify: bật lại + keep rules.
    if (/minifyEnabled\s+true/.test(content)) {
        content = content
            .replace(/minifyEnabled\s+true/g, "minifyEnabled false  // FGSDK: R8 thiếu class API 35 + strip reflection")
            .replace(/shrinkResources\s+true/g, "shrinkResources false");
        log("✅ minifyEnabled false (R8 missing-class API 35 + strip reflection)");
    }
    fs.writeFileSync(gradlePath, content, "utf-8");
    log("🎉 Patched app/build.gradle (deps FGSDK + AAR + kotlin).");
}
// ── (2) merge AndroidManifest ──────────────────────────────────────────────────
// Ref bản cũ: patchAndroidManifest() (xmldom + getOrCreateElement). Payload mình: merge
// uses-permission (INTERNET/ACCESS_NETWORK_STATE/AD_ID) + meta-data AdMob, thay
// ${FGSDK_ADMOB_APP_ID} bằng admobAppId. Đọc node từ plugin manifest fragment để bám payload.
// `gmaBundled` (Phase 21): app có kèm play-services-ads không — quyết ghi id thử khi config thiếu id (adnetworks.admobAppIdPlan).
function patchAndroidManifest(projPath, admobAppId, flags, appKey, gmaBundled = true) {
    const manifestPath = path.join(projPath, "app", "AndroidManifest.xml");
    if (!fs.existsSync(manifestPath)) {
        err("❌ Không tìm thấy AndroidManifest.xml:", manifestPath);
        return;
    }
    const parser = new xmldom_1.DOMParser();
    const doc = parser.parseFromString(fs.readFileSync(manifestPath, "utf-8"), "text/xml");
    const manifestEl = doc.getElementsByTagName("manifest")[0];
    const application = doc.getElementsByTagName("application")[0];
    if (!manifestEl || !application) {
        err("❌ Manifest thiếu <manifest>/<application>.");
        return;
    }
    // getOrCreate theo (tag, matchAttr, matchValue) — PORT từ bản cũ, tránh trùng node.
    const getOrCreate = (parent, tag, matchAttr, matchValue) => {
        const existing = Array.from(parent.getElementsByTagName(tag)).find((n) => n.getAttribute(matchAttr) === matchValue);
        if (existing)
            return { el: existing, existed: true };
        const el = doc.createElement(tag);
        parent.appendChild(el);
        return { el, existed: false };
    };
    // uses-permission (child của <manifest>). Bám payload nếu có, fallback danh sách cố định.
    let permNames = [
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE",
        "com.google.android.gms.permission.AD_ID",
    ];
    const fragPath = (0, global_1.pluginPath)("android", "AndroidManifest.xml");
    // Ưu tiên đọc trực tiếp fragment payload nếu resolve được (đường dẫn có thể khác → dùng fallback).
    if (fs.existsSync(fragPath)) {
        const frag = parser.parseFromString(fs.readFileSync(fragPath, "utf-8"), "text/xml");
        const fragPerms = Array.from(frag.getElementsByTagName("uses-permission"))
            .map((n) => n.getAttribute("android:name"))
            .filter((x) => !!x);
        if (fragPerms.length)
            permNames = fragPerms;
    }
    for (const name of permNames) {
        const { el, existed } = getOrCreate(manifestEl, "uses-permission", "android:name", name);
        if (!existed) {
            el.setAttribute("android:name", name);
            log(`✅ + uses-permission ${name}`);
        }
    }
    // meta-data AdMob APPLICATION_ID (child của <application>). GMA 25 tự khởi động bằng MobileAdsInitProvider và dừng app
    // ngay lúc mở nếu thiếu id ⇒ kèm GMA thì luôn phải có (QD21.8); id thật của config ghi cả khi không kèm GMA (UMP đọc).
    const ADMOB_KEY = "com.google.android.gms.ads.APPLICATION_ID";
    const admobNodes = Array.from(application.getElementsByTagName("meta-data")).filter((n) => n.getAttribute("android:name") === ADMOB_KEY);
    const appId = (0, adnetworks_1.admobAppIdPlan)(admobAppId, gmaBundled, admobNodes[0] ? admobNodes[0].getAttribute("android:value") : undefined, "android");
    (0, adnetworks_1.emitAppIdDecision)(appId);
    if (appId.action === "set") {
        const { el } = getOrCreate(application, "meta-data", "android:name", ADMOB_KEY);
        el.setAttribute("android:name", ADMOB_KEY);
        if (el.getAttribute("android:value") !== appId.value)
            el.setAttribute("android:value", appId.value); // thay ${FGSDK_ADMOB_APP_ID}
    }
    else if (appId.action === "remove") {
        admobNodes.forEach((n) => n.parentNode && n.parentNode.removeChild(n));
    }
    // Cờ tối ưu GMA — y plugin AppLovin của Unity 4.1.0 (AddGoogleOptimizationFlagsIfNeeded): thêm khi CHƯA có,
    // giá trị game đã đặt thì giữ nguyên.
    const D = loadBuildDefaults();
    for (const [name, value] of (D ? D.ANDROID_META_IF_MISSING : [])) {
        const has = Array.from(application.getElementsByTagName("meta-data")).some((n) => n.getAttribute("android:name") === name);
        if (has)
            continue;
        const el = doc.createElement("meta-data");
        el.setAttribute("android:name", name);
        el.setAttribute("android:value", value);
        application.appendChild(el);
        log(`✅ + meta-data ${name} = ${value} (Unity 4.1.0)`);
    }
    // Cờ build QD12: bật = meta-data value "true"; tắt = GỠ hẳn (runtime coi thiếu key = false).
    // Giữ nguyên node đã có khi vẫn bật → Build lại không đổi byte.
    const setFlag = (name, on) => {
        const key = global_1.FLAG_META_PREFIX + name;
        const found = Array.from(application.getElementsByTagName("meta-data")).filter((n) => n.getAttribute("android:name") === key);
        if (on) {
            const el = found[0] || application.appendChild(doc.createElement("meta-data"));
            if (!found[0])
                el.setAttribute("android:name", key);
            if (el.getAttribute("android:value") !== "true")
                el.setAttribute("android:value", "true");
            found.slice(1).forEach((n) => n.parentNode && n.parentNode.removeChild(n));
        }
        else {
            found.forEach((n) => n.parentNode && n.parentNode.removeChild(n));
        }
        log(`${on ? "✅ +" : "ℹ️ −"} meta-data ${key}${on ? " = true" : " (tắt)"}`);
    };
    setFlag(global_1.FLAG_TEST_ADS, !!(flags && flags.testAds));
    setFlag(global_1.FLAG_DISABLE_SDK_DEBUGGER, !!(flags && flags.disableSdkDebugger));
    // Deeplink gl{appKey} — y Unity FGSetupConfig.ProcessAndroidManifest (U:Analytics/Editor/FGSetupConfig.cs:307-517):
    // đã có <data android:scheme> đó thì thôi; không thì gỡ block SDK cũ (comment FGSDK_DEEPLINK + intent-filter
    // ngay sau, khi đổi appKey) rồi thêm VIEW/DEFAULT/BROWSABLE vào activity chính.
    if (appKey) {
        const scheme = `gl${appKey}`;
        const has = Array.from(doc.getElementsByTagName("data")).some((d) => d.getAttribute("android:scheme") === scheme && d.parentNode && d.parentNode.nodeName === "intent-filter");
        if (has) {
            log(`ℹ️ Deeplink scheme '${scheme}' đã có trong manifest.`);
        }
        else {
            const activities = Array.from(application.getElementsByTagName("activity"));
            for (const act of activities) {
                let child = act.firstChild;
                while (child) {
                    const next = child.nextSibling;
                    if (child.nodeType === 8 && String(child.nodeValue || "").includes(DEEPLINK_MARK)) {
                        let n = next;
                        while (n && n.nodeType === 3 && !String(n.nodeValue || "").trim())
                            n = n.nextSibling;
                        act.removeChild(child);
                        if (n && n.nodeName === "intent-filter") {
                            child = n.nextSibling;
                            act.removeChild(n);
                            continue;
                        }
                    }
                    child = next;
                }
            }
            // Activity chính: có action MAIN (Unity ưu tiên UnityPlayerActivity — Cocos là AppActivity), fallback activity đầu.
            const main = activities.find((a) => Array.from(a.getElementsByTagName("action")).some((x) => x.getAttribute("android:name") === "android.intent.action.MAIN")) || activities[0];
            if (!main) {
                warn(`⚠️ Manifest không có <activity> → thêm deeplink '${scheme}' tay.`);
            }
            else {
                main.appendChild(doc.createComment(` ${DEEPLINK_MARK} - Tu dong tao boi FGSDK. Khong sua tay! Scheme: ${scheme} `));
                const filter = doc.createElement("intent-filter");
                const add = (tag, attr, value) => {
                    const el = doc.createElement(tag);
                    el.setAttribute(attr, value);
                    filter.appendChild(el);
                };
                add("action", "android:name", "android.intent.action.VIEW");
                add("category", "android:name", "android.intent.category.DEFAULT");
                add("category", "android:name", "android.intent.category.BROWSABLE");
                add("data", "android:scheme", scheme);
                main.appendChild(filter);
                log(`✅ + deeplink intent-filter scheme '${scheme}' (activity ${main.getAttribute("android:name")})`);
            }
        }
    }
    else {
        warn("⚠️ appKey trống → bỏ qua deeplink intent-filter gl{appKey}.");
    }
    const outXml = new xmldom_1.XMLSerializer().serializeToString(doc);
    if (fs.readFileSync(manifestPath, "utf-8") !== outXml)
        fs.writeFileSync(manifestPath, outXml, "utf-8");
    log("✅ AndroidManifest.xml merged.");
}
// ── (3) patch AppActivity ─────────────────────────────────────────────────────
// Ref bản cũ: patchActivity() (regex insert quanh SDKWrapper). Payload mình: chèn
// FGBridgeAndroid.install(this) trong onCreate + FGBridgeAndroid.onNewIntent(intent).
// Glue là Kotlin object @JvmStatic (kiểm FGBridgeAndroid.kt) → gọi TĨNH từ Java:
//   FGBridgeAndroid.install(this) / FGBridgeAndroid.onNewIntent(intent)  (KHÔNG cần .INSTANCE).
function patchAppActivity(projPath) {
    const activityPath = path.join(projPath, "app", "src", "com", "cocos", "game", "AppActivity.java");
    if (!fs.existsSync(activityPath)) {
        warn("⚠️ Không tìm thấy AppActivity.java:", activityPath);
        return;
    }
    let content = fs.readFileSync(activityPath, "utf-8");
    let updated = false;
    const IMPORT = "import com.funtap.global.sdk.bridge.cocos.FGBridgeAndroid;";
    const INSTALL = `FGBridgeAndroid.install(this); ${MARK_BEGIN}install`;
    const NEWINTENT = `FGBridgeAndroid.onNewIntent(intent); ${MARK_BEGIN}newintent`;
    // import (sau dòng package ...;)
    if (!content.includes(IMPORT)) {
        content = content.replace(/(package\s+[\w.]+\s*;)/, `$1\n${IMPORT}`);
        updated = true;
    }
    // install() sau super.onCreate(...)
    if (!content.includes("FGBridgeAndroid.install(")) {
        const before = content;
        content = content.replace(/(super\.onCreate\s*\([^)]*\)\s*;)/, `$1\n        ${INSTALL}`);
        if (content !== before)
            updated = true;
        else
            warn("⚠️ Không tìm thấy super.onCreate(...) trong AppActivity → chèn install() thất bại, kiểm tra thủ công.");
    }
    // onNewIntent(): có override → chèn sau super; chưa có → thêm nguyên method.
    if (!content.includes("FGBridgeAndroid.onNewIntent(")) {
        if (/void\s+onNewIntent\s*\(/.test(content)) {
            content = content.replace(/(super\.onNewIntent\s*\([^)]*\)\s*;)/, `$1\n        ${NEWINTENT}`);
        }
        else {
            // thêm override đầy đủ trước dấu } đóng class (Intent full-qualified → khỏi cần import).
            const method = `\n    @Override\n    public void onNewIntent(android.content.Intent intent) {\n        super.onNewIntent(intent);\n        ${NEWINTENT}\n    }\n`;
            const idx = content.lastIndexOf("}");
            content = content.slice(0, idx) + method + content.slice(idx);
        }
        updated = true;
    }
    if (updated) {
        fs.writeFileSync(activityPath, content, "utf-8");
        log("✅ AppActivity.java patched (install + onNewIntent).");
    }
    else {
        log("ℹ️ AppActivity.java đã patch trước đó — bỏ qua.");
    }
}
// ── (4) copy AAR ──────────────────────────────────────────────────────────────
// Ref bản cũ: copyGlobalSdkLibs(). Payload mình chỉ còn 1 AAR — glue FGBridgeAndroid ĐÃ nhúng
// trong AAR (qua :cocos-stub compileOnly), KHÔNG cần copy file .kt vào app nữa.
function copyFgsdkLibs(projPath, pluginDir, withNative = true, projectRoot) {
    const aarSrc = path.join(pluginDir, "libs", "fgsdk-release.aar");
    const aarDst = path.join(projPath, "app", "libs", "fgsdk-release.aar");
    if (fs.existsSync(aarSrc)) {
        fs.ensureDirSync(path.dirname(aarDst));
        fs.copySync(aarSrc, aarDst, { overwrite: true });
        log("✅ Copied fgsdk-release.aar → app/libs/ (glue FGBridgeAndroid nằm sẵn trong AAR)");
    }
    else {
        err("❌ Không tìm thấy fgsdk-release.aar:", aarSrc);
    }
    // AAR native ads fgnative KHÔNG đi kèm extension (Phase 24): game cài Native Advance bằng FGSDK Setup vào
    // <project>/fgsdk-modules/native-advance/. Vào app khi providers.android có native VÀ đã cài (QD21.3). :fgsdk chỉ
    // compileOnly với nó nên app phải tự mang vào — fileTree(libs, *.aar) của Cocos nuốt luôn, KHÔNG khai thêm (Duplicate class).
    const nativeDst = path.join(projPath, "app", "libs", adnetworks_1.NATIVE_ADVANCE_AAR);
    const na = (0, adnetworks_1.nativeAdvanceInfo)(projectRoot || path.resolve(projPath, "..", "..", ".."));
    if (withNative && na.installed) {
        fs.ensureDirSync(path.dirname(nativeDst));
        fs.copySync(na.aar, nativeDst, { overwrite: true });
        log(`✅ Copied Native Advance ${na.version || "(không rõ version)"} (fgsdk-modules/native-advance) → app/libs/${adnetworks_1.NATIVE_ADVANCE_AAR}`);
        return;
    }
    // Runtime SDK tự tắt native khi thiếu AAR → build tiếp, chỉ cảnh báo.
    if (withNative)
        (0, adnetworks_1.loud)([adnetworks_1.NATIVE_NOT_INSTALLED]);
    // Bản build trước để lại thì fileTree vẫn nuốt: layout fgnative cần constraintlayout (có thể đã bỏ) → AAPT2 lỗi. AAR gói SDK
    // đời trước chép vào mà project chưa cài cũng gỡ: chỉ bản đã cài mới được vào app.
    if (fs.existsSync(nativeDst)) {
        fs.removeSync(nativeDst);
        log(`🧹 Gỡ app/libs/${adnetworks_1.NATIVE_ADVANCE_AAR} (${withNative ? "chưa cài Native Advance" : "không dùng native ads"})`);
    }
}
// ── (5) copy config vào assets app native ─────────────────────────────────────
// Ref bản cũ: copyGoogleServicesJson(). Payload mình: fg_main_config.json + iap_packs.json
// (SDK native đọc từ Android assets, như host app app/src/main/assets/) + google-services.json nếu có.
function copyConfigToAssets(projPath, assetsSrc) {
    const assetsDst = path.join(projPath, "app", "assets");
    fs.ensureDirSync(assetsDst);
    for (const f of ["fg_main_config.json", "iap_packs.json"]) {
        const src = path.join(assetsSrc, f);
        if (fs.existsSync(src)) {
            fs.copySync(src, path.join(assetsDst, f), { overwrite: true });
            log(`✅ Copied ${f} → app/assets/`);
        }
        else {
            warn(`⚠️ Không tìm thấy ${f} tại ${src} — bỏ qua.`);
        }
    }
    // fg_ads_config.json (4.1.0) — runtime đọc cạnh fg_main_config.json. Nguồn đã xoá thì GỠ bản cũ
    // trong app/assets: còn sót thì runtime dùng nó thay vì dựng ads từ main v1 (QD2) → chạy id cũ.
    const adsSrc = path.join(assetsSrc, "fg_ads_config.json");
    const adsDst = path.join(assetsDst, "fg_ads_config.json");
    if (fs.existsSync(adsSrc)) {
        fs.copySync(adsSrc, adsDst, { overwrite: true });
        log("✅ Copied fg_ads_config.json → app/assets/");
    }
    else {
        if (fs.existsSync(adsDst))
            fs.removeSync(adsDst);
        const main = readJson(path.join(assetsSrc, "fg_main_config.json"));
        if (main && main.configVersion === 2) {
            warn("⚠️ Thiếu assets/resources/fg_ads_config.json → bản build KHÔNG có ads. Chép fg_ads_config.json vào fgsdk-config/ (app phải ở v4 trên web tool).");
        }
        else {
            warn("ℹ️ Không có fg_ads_config.json → SDK dựng ads từ fg_main_config v1 (QD2). Nên bật v4 trên web tool rồi Fetch lại.");
        }
    }
    // google-services.json (nếu có) → app module root (cho Firebase gradle plugin, nếu bật).
    const gsvc = path.join(assetsSrc, "google-services.json");
    if (fs.existsSync(gsvc)) {
        fs.copySync(gsvc, path.join(projPath, "app", "google-services.json"), {
            overwrite: true,
        });
        log("✅ Copied google-services.json → app/");
    }
}
// ── (7) orchestrator ──────────────────────────────────────────────────────────
// Ref bản cũ: handleAndroidBuild() trong hooks.ts. Gói thứ tự 4→(cần trước)→1,2,3,5.
// options/result giữ để parity + log; path base dùng Editor.Project.path (patch bản
// persistent native/engine/android như bản cũ). Nếu muốn patch build-output proj thì đổi base.
function injectAndroid(options, result, flags) {
    try {
        // @ts-ignore — Editor là global của Cocos Creator editor (như bản cũ).
        const projectRoot = Editor.Project.path;
        const projPath = path.join(projectRoot, "native", "engine", "android");
        const pluginDir = (0, global_1.pluginPath)("android");
        // Nguồn config = assets/resources (do menu Fetch Config kéo về). KHÔNG bundle trong pack nữa.
        const assetsSrc = path.join(projectRoot, "assets", "resources");
        const configPath = path.join(assetsSrc, "fg_main_config.json");
        if (!fs.existsSync(configPath)) {
            warn("⚠️ Chưa có assets/resources/fg_main_config.json → chép bộ file config vào fgsdk-config/ (hoặc menu FGSDK → Fetch Config) rồi Build lại. Vẫn copy AAR/patch, nhưng SDK thiếu config lúc chạy.");
        }
        log("▶ injectAndroid — projPath:", projPath);
        log("▶ configSrc:", assetsSrc);
        const adsPath = path.join(assetsSrc, "fg_ads_config.json");
        const admobAppId = readAdmobAppIdFromConfig(configPath, adsPath);
        const fields = (0, global_1.platformFields)(fs.existsSync(configPath) ? readJson(configPath) : null, fs.existsSync(adsPath) ? readJson(adsPath) : null, "android");
        // Mạng ads đóng gói theo providers.android (Phase 21) — 1 dòng log mỗi build; kèm đủ vì thiếu config thì cảnh báo to.
        const plan = (0, adnetworks_1.readAdNetworkPlan)(adsPath, "android");
        log((0, adnetworks_1.describePlan)(plan));
        const fb = (0, adnetworks_1.fallbackWarning)(plan);
        if (fb)
            (0, adnetworks_1.loud)(fb);
        // Adapter MAX (Phase 25): chỉ khi bản build kèm MAX; adapter google / googleadmanager kéo GMA ⇒ luật app id tính là kèm GMA.
        const sel = (0, adnetworks_1.readMaxAdapterSelection)(projectRoot);
        const ad = (0, adnetworks_1.describeAdapters)(sel, plan);
        if (ad)
            (ad.skipped ? warn : log)(ad.skipped ? `⚠️ ${ad.line}` : ad.line);
        const adapters = plan.max ? sel.list : [];
        // 4 trước (đưa AAR + glue vào cây source) rồi mới patch gradle/manifest/activity.
        copyFgsdkLibs(projPath, pluginDir, plan.native, projectRoot);
        copyConfigToAssets(projPath, assetsSrc);
        patchAppBuildGradle(projPath, pluginDir, plan, adapters);
        patchAndroidManifest(projPath, admobAppId, flags, fields.appKey, plan.gma || (0, adnetworks_1.adaptersPullGma)(adapters));
        patchAppActivity(projPath);
        log("🎉 injectAndroid DONE.");
    }
    catch (e) {
        err("❌ injectAndroid lỗi:", e);
    }
}
//# sourceMappingURL=androidutils.js.map