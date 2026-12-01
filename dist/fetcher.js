"use strict";
// fetcher.ts — core kéo config bundle từ server Funtap về project (Node thuần, KHÔNG đụng
// Editor API → test được). PORT từ Unity FGConfigFetcher.cs @4.1.0 (OnFetchComplete / SkipReason /
// file helpers).
//
// Luồng: panel gọi fetchBundle(apiKey, baseUrl) → server trả FGBundleResponse → writeBundle()
// ghi file vào đúng thư mục:
//   mainConfig.json               → <proj>/assets/resources/fg_main_config.json
//   adsConfig.json                → <proj>/assets/resources/fg_ads_config.json  (bundle v4)
//   googleServices.android/ios    → <proj>/assets/resources/<filename> (base64 decode)
//   keystore                      → <proj>/Config/<filename> + keystore_info.json
//
// Endpoint (user chốt DÙNG CHUNG với Unity): GET <baseUrl>/api/sdk/bundle, header X-API-Key.
// `configVersion` TẦNG NGOÀI response = schema app khai trên web tool (3 = 1 file snake_case,
// 4 = 2 file camelCase) — KHÁC `configVersion` trong từng file (luôn 2 = schema JSON).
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
exports.EXPECTED_CONFIG_VERSION = exports.COOLDOWN_SECONDS = exports.BUNDLE_PATH = void 0;
exports.isV1MainConfig = isV1MainConfig;
exports.skipReason = skipReason;
exports.fetchBundle = fetchBundle;
exports.writeBundle = writeBundle;
exports.getLastFetch = getLastFetch;
exports.setLastFetch = setLastFetch;
exports.remainingCooldown = remainingCooldown;
exports.writeTextIfChanged = writeTextIfChanged;
exports.writeBytesIfChanged = writeBytesIfChanged;
exports.extractMessage = extractMessage;
const https = __importStar(require("https"));
const http = __importStar(require("http"));
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
exports.BUNDLE_PATH = "/api/sdk/bundle";
exports.COOLDOWN_SECONDS = 180;
/** FGConfigValidator.ExpectedVersion — `configVersion` bên trong fg_main_config / fg_ads_config. */
exports.EXPECTED_CONFIG_VERSION = 2;
/** Main config schema 3.2.6 (nhánh android/ios snake_case) — SDK port vẫn đọc được (QD2). */
function isV1MainConfig(json) {
    if (!json || typeof json !== "object")
        return false;
    const obj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
    return obj(json.android) || obj(json.ios);
}
/** PORT FGConfigFetcher.SkipReason — nói NGUYÊN NHÂN theo configVersion tầng ngoài, không theo triệu chứng. */
function skipReason(appConfigVersion) {
    switch (appConfigVersion || 0) {
        case 3:
            return "Nguyên nhân: app đang để config v3 trên web tool. " +
                "Vào Game Settings → Main Config → chọn v4.x.x → Save, rồi Fetch lại.";
        case 4:
            return "App đã ở v4 nhưng file trả về vẫn sai schema — đây là lỗi của web tool, báo backend.";
        case 0:
            return "Server đời cũ không trả 'configVersion' ở tầng ngoài nên không đoán được " +
                "nguyên nhân. Kiểm tra app đang để v3 hay v4 trên web tool.";
        default:
            return `Web tool báo app đang ở config v${appConfigVersion} — SDK này chỉ đọc được v4.`;
    }
}
// ── HTTP GET bundle ────────────────────────────────────────────────────────────
/** GET <baseUrl>/api/sdk/bundle với header X-API-Key. Hỗ trợ http (localhost test) + https. */
function fetchBundle(apiKey, baseUrl) {
    return new Promise((resolve) => {
        let u;
        try {
            u = new URL(baseUrl.replace(/\/+$/, "") + exports.BUNDLE_PATH);
        }
        catch (e) {
            resolve({ ok: false, status: 0, error: "URL không hợp lệ: " + baseUrl });
            return;
        }
        const isHttps = u.protocol === "https:";
        const lib = isHttps ? https : http;
        const req = lib.request({
            protocol: u.protocol,
            hostname: u.hostname,
            port: u.port || (isHttps ? 443 : 80),
            path: u.pathname + u.search,
            method: "GET",
            headers: { "X-API-Key": apiKey, Accept: "application/json" },
        }, (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => {
                const body = Buffer.concat(chunks).toString("utf-8");
                const status = res.statusCode || 0;
                if (status < 200 || status >= 300) {
                    const msg = extractMessage(body);
                    let error;
                    if (status === 401)
                        error = `401 Unauthorized — ${msg}. Lấy key mới ở tab SDK API.`;
                    else if (status === 429)
                        error = "429 Rate limit — Đợi vài phút rồi thử lại.";
                    else
                        error = `HTTP ${status}: ${msg || body.slice(0, 200)}`;
                    resolve({ ok: false, status, error });
                    return;
                }
                try {
                    const bundle = JSON.parse(body);
                    resolve({ ok: true, status, bundle });
                }
                catch (e) {
                    resolve({ ok: false, status, error: "Parse JSON lỗi: " + e.message });
                }
            });
        });
        req.on("error", (e) => resolve({ ok: false, status: 0, error: "Network error: " + e.message }));
        req.setTimeout(20000, () => { req.destroy(); resolve({ ok: false, status: 0, error: "Timeout (20s)." }); });
        req.end();
    });
}
// ── Ghi bundle ra file (PORT OnFetchComplete) ─────────────────────────────────
/** Ghi các file trong bundle vào project. Trả về mảng dòng log để panel hiện. */
function writeBundle(bundle, projectRoot) {
    var _a, _b;
    const log = [];
    const resourcesDir = path.join(projectRoot, "assets", "resources");
    const configDir = path.join(projectRoot, "Config");
    if (!bundle || !bundle.files)
        return ["❌ Server trả về dữ liệu không hợp lệ."];
    const files = bundle.files;
    log.push(`Game: ${bundle.gameCode || ""} — ${bundle.appName || ""}`);
    // 1. main config → assets/resources/fg_main_config.json
    const mainJson = files.mainConfig && files.mainConfig.json;
    let wroteV1 = false;
    if (mainJson != null && mainJson.configVersion === exports.EXPECTED_CONFIG_VERSION) {
        const wrote = writeTextIfChanged(path.join(resourcesDir, "fg_main_config.json"), JSON.stringify(mainJson, null, 2));
        log.push(wrote ? "✓ fg_main_config.json → assets/resources/" : "— fg_main_config.json (unchanged)");
    }
    else if (mainJson != null && isV1MainConfig(mainJson)) {
        // LỆCH CÓ CHỦ Ý (QD2): Unity bỏ qua file v1 (sợ ghi object rỗng đè config thật); port vẫn đọc
        // được v1 nên GHI để game đang chạy v1 không mất config — kèm cảnh báo bật v4.
        const wrote = writeTextIfChanged(path.join(resourcesDir, "fg_main_config.json"), JSON.stringify(mainJson, null, 2));
        wroteV1 = true;
        log.push((wrote ? "✓" : "—") + " fg_main_config.json → assets/resources/ — ⚠ config v1 (SDK 3.2.6, " +
            `configVersion = ${(_a = mainJson.configVersion) !== null && _a !== void 0 ? _a : 0}). SDK vẫn đọc được, nhưng nên bật v4 trên web tool.`);
        log.push("  " + skipReason(bundle.configVersion));
    }
    else if (mainJson != null) {
        // Không phải v2 cũng không ra v1: ghi đè sẽ xoá config thật (Unity cùng lý do).
        log.push(`⚠ fg_main_config.json bị bỏ qua — configVersion = ${(_b = mainJson.configVersion) !== null && _b !== void 0 ? _b : 0}, cần ${exports.EXPECTED_CONFIG_VERSION}.`);
        log.push("  " + skipReason(bundle.configVersion));
    }
    // 2. ads config → assets/resources/fg_ads_config.json. Server chưa trả / sai schema thì GIỮ file
    //    đang có — ghi object rỗng là xoá sạch ad unit đang chạy (Unity cùng lý do).
    const adsJson = files.adsConfig && files.adsConfig.json;
    const adsPath = path.join(resourcesDir, "fg_ads_config.json");
    if (adsJson != null && adsJson.configVersion === exports.EXPECTED_CONFIG_VERSION) {
        const wrote = writeTextIfChanged(adsPath, JSON.stringify(adsJson, null, 2));
        log.push(wrote ? "✓ fg_ads_config.json → assets/resources/" : "— fg_ads_config.json (unchanged)");
    }
    else if (files.adsConfig != null) {
        log.push(`⚠ fg_ads_config.json bị bỏ qua — configVersion = ${(adsJson && adsJson.configVersion) || 0}, cần ${exports.EXPECTED_CONFIG_VERSION}.`);
        log.push("  " + skipReason(bundle.configVersion));
    }
    else if (bundle.configVersion === 3) {
        // App v3 thì server CỐ TÌNH trả adsConfig = null (v3 gộp ad unit vào file main).
        log.push("— fg_ads_config.json: app đang ở config v3 nên server không sinh file này.");
        log.push("  " + skipReason(bundle.configVersion));
    }
    else {
        log.push("— fg_ads_config.json: server chưa trả về, giữ nguyên file đang có.");
    }
    // QD2: có fg_ads_config.json thì runtime dùng nó, KHÔNG dựng ads từ main v1 → file cũ còn sót là ads chạy id cũ.
    if (wroteV1 && fs.existsSync(adsPath) && !(adsJson != null && adsJson.configVersion === exports.EXPECTED_CONFIG_VERSION)) {
        log.push("⚠ Còn assets/resources/fg_ads_config.json từ lần fetch trước — SDK sẽ dùng file này thay vì " +
            "phần ads trong main v1. Xoá file nếu muốn chạy theo config v1.");
    }
    // 3. google-services.json (Android) → assets/resources/
    const android = files.googleServices && files.googleServices.android;
    if (android && android.contentBase64) {
        const wrote = writeBytesIfChanged(path.join(resourcesDir, android.filename), Buffer.from(android.contentBase64, "base64"));
        log.push(wrote ? `✓ ${android.filename} → assets/resources/` : `— ${android.filename} (unchanged)`);
    }
    // 4. GoogleService-Info.plist (iOS) → assets/resources/
    const ios = files.googleServices && files.googleServices.ios;
    if (ios && ios.contentBase64) {
        const wrote = writeBytesIfChanged(path.join(resourcesDir, ios.filename), Buffer.from(ios.contentBase64, "base64"));
        log.push(wrote ? `✓ ${ios.filename} → assets/resources/` : `— ${ios.filename} (unchanged)`);
    }
    // 5. keystore → <proj>/Config/<filename> + keystore_info.json (hook build đọc lại để apply signing)
    const ks = files.keystore;
    if (ks && ks.contentBase64 && ks.filename) {
        const ksPath = path.join(configDir, ks.filename);
        const wrote = writeBytesIfChanged(ksPath, Buffer.from(ks.contentBase64, "base64"));
        log.push(wrote ? `✓ ${ks.filename} → Config/` : `— ${ks.filename} (unchanged)`);
        if (ks.info) {
            const state = {
                keystorePath: ksPath,
                alias: ks.info.alias,
                storePassword: ks.info.storePassword,
                keyPassword: ks.info.keyPassword,
            };
            const iw = writeTextIfChanged(path.join(configDir, "keystore_info.json"), JSON.stringify(state, null, 2));
            log.push(iw ? `✓ keystore_info.json → Config/ (alias: ${ks.info.alias})` : "— keystore_info.json (unchanged)");
            log.push("✓ Keystore sẽ tự apply vào build Android (onBeforeBuild).");
        }
    }
    // 6. missing
    if (bundle.missing && bundle.missing.length)
        log.push("\n⚠ Chưa có trên server: " + bundle.missing.join(", "));
    return log;
}
// ── Cooldown state (lưu file trong project settings — thay EditorPrefs của Unity) ──
function cooldownFile(projectRoot) {
    return path.join(projectRoot, "settings", "fgsdk-fetch.json");
}
/** Trả về epoch ms lần fetch cuối (0 nếu chưa). */
function getLastFetch(projectRoot) {
    try {
        const p = cooldownFile(projectRoot);
        if (!fs.existsSync(p))
            return 0;
        const o = JSON.parse(fs.readFileSync(p, "utf-8"));
        return typeof o.lastFetch === "number" ? o.lastFetch : 0;
    }
    catch {
        return 0;
    }
}
function setLastFetch(projectRoot, epochMs) {
    try {
        const p = cooldownFile(projectRoot);
        fs.ensureDirSync(path.dirname(p));
        fs.writeFileSync(p, JSON.stringify({ lastFetch: epochMs }, null, 2), "utf-8");
    }
    catch { /* ignore */ }
}
/** Số giây cooldown còn lại (0 nếu hết). now truyền vào để test được. */
function remainingCooldown(projectRoot, now) {
    const last = getLastFetch(projectRoot);
    if (!last)
        return 0;
    const elapsed = Math.floor((now - last) / 1000);
    return Math.max(0, exports.COOLDOWN_SECONDS - elapsed);
}
// ── file helpers (PORT WriteTextIfChanged / WriteBytesIfChanged / ExtractMessage) ──
function writeTextIfChanged(filePath, content) {
    fs.ensureDirSync(path.dirname(filePath));
    if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf-8") === content)
        return false;
    fs.writeFileSync(filePath, content, "utf-8");
    return true;
}
function writeBytesIfChanged(filePath, data) {
    fs.ensureDirSync(path.dirname(filePath));
    if (fs.existsSync(filePath)) {
        const existing = fs.readFileSync(filePath);
        if (existing.length === data.length && existing.equals(data))
            return false;
    }
    fs.writeFileSync(filePath, data);
    return true;
}
/** JsonUtility/JSON không parse {"message":"..."} thành string dễ → scan tay như Unity. */
function extractMessage(json) {
    if (!json)
        return "";
    const key = '"message":"';
    const start = json.indexOf(key);
    if (start < 0)
        return json.slice(0, 200);
    const s = start + key.length;
    const end = json.indexOf('"', s);
    return end < 0 ? json.slice(s) : json.slice(s, end);
}
//# sourceMappingURL=fetcher.js.map