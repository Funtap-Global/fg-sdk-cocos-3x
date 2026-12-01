"use strict";
// hooks.ts — build hooks của FGSDK extension (contributions.builder → dist/builder.js gọi qua configs).
// Vòng đời BUILD (khác main.ts = lifecycle extension):
//   onBeforeBuild → (android) apply keystore đã fetch vào build profile.
//   onAfterBuild  → inject native (Android: gradle/manifest/activity/AAR; iOS: pod/plist/xcode).
//
// Config THẬT do menu Fetch Config kéo về assets/resources/ (xem panels/fetch.ts + fetcher.ts).
// Hooks CHỈ đọc từ assets/resources — KHÔNG còn bundle config trong pack (chỉ còn *.sample tham chiếu).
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
exports.onError = exports.unload = exports.onAfterBuild = exports.onBeforeBuild = exports.load = exports.throwError = void 0;
exports.buildInfoOptions = buildInfoOptions;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
const global_1 = require("./global");
const androidutils_1 = require("./android/androidutils");
const iosutils_1 = require("./ios/iosutils");
const localconfig_1 = require("./localconfig");
function log(...a) { console.log(`[${global_1.PACKAGE_NAME}]`, ...a); }
function logError(...a) { console.error(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`); }
exports.throwError = true;
// ── Firebase google-services plugin (note 12.1(c)) ────────────────────────────
// Resolve build.gradle ROOT của build-output Android (nơi để google-services classpath thật).
// Thử theo options.buildPath (prefix project:/), fallback <project>/build/android/proj/build.gradle.
function resolveAndroidRootGradle(options, projectRoot) {
    const candidates = [];
    let buildDir = (options.buildPath || "").trim();
    if (buildDir) {
        if (buildDir.startsWith("project:/"))
            buildDir = path.join(projectRoot, buildDir.replace(/^project:\/+/, ""));
        candidates.push(path.join(buildDir, "android", "proj", "build.gradle"));
        candidates.push(path.join(buildDir, "proj", "build.gradle"));
        candidates.push(path.join(buildDir, "build.gradle"));
    }
    candidates.push(path.join(projectRoot, "build", "android", "proj", "build.gradle")); // mặc định Cocos
    for (const c of candidates)
        if (fs.existsSync(c))
            return c;
    return candidates[0] || path.join(projectRoot, "build", "android", "proj", "build.gradle");
}
// projPath = native/engine/android (persistent :app). rootGradle = build-output root build.gradle
// (chỗ buildscript classpath THẬT — vì root `apply from: NATIVE_DIR/build.gradle`, buildscript trong
// script được apply KHÔNG thêm được plugin vào classpath → phải để ở root build-output).
function patchAndroidFirebase(projPath, rootGradle) {
    const appGoogleServices = path.join(projPath, "app", "google-services.json");
    if (!fs.existsSync(appGoogleServices)) {
        log("ℹ️ Không có app/google-services.json → bỏ qua google-services plugin (Firebase init thủ công).");
        return;
    }
    const projGradle = rootGradle;
    if (fs.existsSync(projGradle)) {
        let c = fs.readFileSync(projGradle, "utf-8");
        if (!c.includes("com.google.gms:google-services")) {
            const bs = (0, androidutils_1.findBlock)(c, "buildscript");
            const classpathLine = `        classpath 'com.google.gms:google-services:4.4.2'  // FGSDK Firebase`;
            if (bs) {
                const depBlk = (0, androidutils_1.findBlock)(c.slice(bs.start, bs.end), "dependencies");
                if (depBlk) {
                    const insertAt = bs.start + depBlk.end - 1;
                    c = c.slice(0, insertAt) + classpathLine + "\n    " + c.slice(insertAt);
                    fs.writeFileSync(projGradle, c, "utf-8");
                    log("✅ + classpath google-services vào project build.gradle.");
                }
                else
                    log("⚠️ buildscript không có dependencies block → thêm google-services classpath thủ công.");
            }
            else
                log("⚠️ project build.gradle không có buildscript → thêm google-services classpath thủ công.");
        }
    }
    else
        log("⚠️ Không tìm thấy project build.gradle:", projGradle);
    const appGradle = path.join(projPath, "app", "build.gradle");
    if (fs.existsSync(appGradle)) {
        let c = fs.readFileSync(appGradle, "utf-8");
        if (!c.includes("com.google.gms.google-services")) {
            c += `\n// FGSDK Firebase\napply plugin: 'com.google.gms.google-services'\n`;
            fs.writeFileSync(appGradle, c, "utf-8");
            log("✅ apply plugin google-services vào app build.gradle.");
        }
    }
}
// ── keystore auto-apply (mirror Unity FGKeystoreAutoApply) ────────────────────
// Menu Fetch Config đã kéo keystore + ghi <proj>/Config/keystore_info.json. Ở đây (onBeforeBuild
// android) đọc lại + set vào options.packages.android để build ký bằng keystore đó.
// ⚠️ VERIFY(editor): tên field option android chính xác của Cocos 3.8 (keystorePath/keystorePassword/
//    keystoreAlias/keystoreAliasPassword/useDebugKeystore) — chưa chạy editor thật để xác nhận.
function applyKeystore(options) {
    try {
        // @ts-ignore — Editor global.
        const projectRoot = Editor.Project.path;
        const infoPath = path.join(projectRoot, "Config", "keystore_info.json");
        if (!fs.existsSync(infoPath)) {
            log("ℹ️ Chưa có Config/keystore_info.json → build dùng keystore mặc định (chép <tên>.keystore + keystore_info.txt vào fgsdk-config/).");
            return;
        }
        const st = JSON.parse(fs.readFileSync(infoPath, "utf-8"));
        if (!st.keystorePath || !fs.existsSync(st.keystorePath)) {
            logError("⚠️ keystore_info.json trỏ file không tồn tại:", st.keystorePath);
            return;
        }
        const pkgs = (options.packages = options.packages || {});
        const android = (pkgs.android = pkgs.android || {});
        android.useDebugKeystore = false;
        android.keystorePath = st.keystorePath;
        android.keystorePassword = st.storePassword;
        android.keystoreAlias = st.alias;
        android.keystoreAliasPassword = st.keyPassword;
        log(`✅ Keystore auto-applied (alias: ${st.alias}).`);
    }
    catch (e) {
        logError("Lỗi applyKeystore:", e);
    }
}
// ── build hooks ────────────────────────────────────────────────────────────────
const load = async function () {
    log("FGSDK build hooks loaded.");
};
exports.load = load;
const onBeforeBuild = async function (options) {
    log("onBeforeBuild — platform:", options.platform);
    // fgsdk-config/ TRƯỚC applyKeystore: nó ghi Config/keystore_info.json (đường dẫn tuyệt đối của máy đang build) mà
    // applyKeystore đọc ngay sau — chép file + build trên máy khác vẫn ký được.
    try {
        // @ts-ignore — Editor global.
        for (const l of (0, localconfig_1.importLocalConfig)(Editor.Project.path).lines)
            log(l);
    }
    catch (e) {
        logError("Lỗi nạp fgsdk-config/:", e);
    }
    if (options.platform === "android")
        applyKeystore(options);
};
exports.onBeforeBuild = onBeforeBuild;
// ── BUILD INFO (mirror Unity FGBuildInfoCollector) ───────────────────────────
// Sinh <APP>_<ver>_<PLATFORM>_BUILD_INFO.txt NGAY trong thư mục build-output, để người soát
// build biết bản này mang id/khoá/version third-party nào — không phải mở lại project mới biết.
// Dùng chung script `plugins/tools/fg-build-info.js` với bản 2.x và Flutter (sync-sdk giữ đồng bộ).
function resolveBuildDir(options, projectRoot, platform) {
    let buildDir = (options.buildPath || "").trim();
    if (buildDir) {
        if (buildDir.startsWith("project:/"))
            buildDir = path.join(projectRoot, buildDir.replace(/^project:\/+/, ""));
        const withPlat = path.join(buildDir, platform);
        if (fs.existsSync(withPlat))
            return withPlat;
        if (fs.existsSync(buildDir))
            return buildDir;
    }
    return path.join(projectRoot, "build", platform);
}
// ── cờ build QD12 (thay define FG_TEST_ADS / DISABLE_SDK_DEBUGGER của Unity) ───
// Tắt log chỉ áp cho build KHÔNG tick Debug — bản debug cần log để dev đọc; bản release mặc định tắt.
function resolveFlags(options, pkgOptions) {
    const debug = !!options.debug;
    const flags = {
        testAds: pkgOptions.testAds === true,
        disableSdkDebugger: pkgOptions.disableSdkLogInRelease !== false && !debug,
    };
    if (flags.testAds) {
        logError("################################################################");
        logError("#  FG_TEST_ADS = ON — MỌI ad unit AdMob (kể cả native) chạy TEST ID của Google.");
        logError("#  App id + MAX giữ nguyên. TẮT checkbox này trước khi build bản phát hành.");
        logError("################################################################");
    }
    log(`Cờ build: FG_TEST_ADS=${flags.testAds ? "ON" : "off"}, DISABLE_SDK_DEBUGGER=${flags.disableSdkDebugger ? "ON" : "off"}` +
        ` (build ${debug ? "Debug" : "release"})`);
    return flags;
}
/** Tham số gọi fg-build-info.generate — tách riêng để test được (không cần Creator). */
function buildInfoOptions(options, projectRoot, platform, flags, pkgVersion) {
    const o = {
        project: projectRoot,
        engine: "cocos3x",
        platform,
        out: resolveBuildDir(options, projectRoot, platform),
        pkgVersion: pkgVersion ? `funtap-global-sdk-cocos ${pkgVersion}` : "",
        buildOutput: resolveBuildDir(options, projectRoot, platform),
        deps: (0, global_1.pluginPath)("android", "app-build.gradle"),
        // "Game Name" ở Build panel — dự phòng App Name (Info.plist Cocos chỉ có ${PRODUCT_NAME}; hết facebook.appName).
        appName: options.name || "",
        testAds: flags.testAds,
        disableSdkDebugger: flags.disableSdkDebugger,
    };
    // Podfile / Podfile.lock của ĐÚNG thư mục injectIos vừa vá (Build Path tuỳ chỉnh) — mặc định của fg-build-info là
    // <project>/build/ios/proj: Build Path khác thì "chưa rõ", còn build/ios cũ sót lại thì báo subspec của bản build cũ.
    if (platform === "ios") {
        const iosProj = (0, iosutils_1.iosProjDirOf)(options);
        if (fs.existsSync(iosProj))
            o.podlock = path.join(iosProj, "Podfile.lock");
    }
    return o;
}
function writeBuildInfo(options, projectRoot, platform, flags) {
    try {
        // require động: script là JS thuần dùng chung 3 engine, KHÔNG biên dịch qua tsc.
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const gen = require(path.join(__dirname, "..", "plugins", "tools", "fg-build-info.js"));
        let pkgVersion = "";
        try {
            pkgVersion = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf-8")).version || "";
        }
        catch (e) { /* không có version thì thôi, không chặn build */ }
        const r = gen.generate(buildInfoOptions(options, projectRoot, platform, flags, pkgVersion));
        log("✅ BUILD INFO →", r.path);
        if (!r.hasConfig)
            log("⚠️ BUILD INFO thiếu fg_main_config.json → chép bộ file config vào fgsdk-config/.");
        else if (!r.hasAdsConfig && r.schema === "v2")
            log("⚠️ BUILD INFO: thiếu fg_ads_config.json → bản build KHÔNG có ads.");
    }
    catch (e) {
        // Build info chỉ là báo cáo — hỏng thì cảnh báo, TUYỆT ĐỐI không làm fail build của game.
        logError("BUILD INFO lỗi (bỏ qua, không chặn build):", e);
    }
}
const onAfterBuild = async function (options, result) {
    var _a;
    const pkgOptions = ((_a = options.packages) === null || _a === void 0 ? void 0 : _a[global_1.PACKAGE_NAME]) || {};
    log("onAfterBuild — platform:", options.platform, "| options:", pkgOptions);
    try {
        if (options.platform === "android") {
            const flags = resolveFlags(options, pkgOptions);
            (0, androidutils_1.injectAndroid)(options, result, flags);
            // @ts-ignore — Editor global.
            const projectRoot = Editor.Project.path;
            const projPath = path.join(projectRoot, "native", "engine", "android");
            patchAndroidFirebase(projPath, resolveAndroidRootGradle(options, projectRoot));
            writeBuildInfo(options, projectRoot, "android", flags);
        }
        else if (options.platform === "ios") {
            const flags = resolveFlags(options, pkgOptions);
            await (0, iosutils_1.injectIos)(options, flags);
            // @ts-ignore — Editor global.
            writeBuildInfo(options, Editor.Project.path, "ios", flags);
        }
        else {
            log("Platform không phải android/ios → không inject native.");
        }
    }
    catch (e) {
        logError("onAfterBuild inject lỗi:", e);
        throw e;
    }
};
exports.onAfterBuild = onAfterBuild;
const unload = async function () {
    log("FGSDK build hooks unloaded.");
};
exports.unload = unload;
const onError = async function () {
    logError("Build onError.");
};
exports.onError = onError;
//# sourceMappingURL=hooks.js.map