"use strict";
// adnetworks.ts — chọn mạng quảng cáo đóng gói theo `providers` (Phase 21, QD21). Hàm thuần, dùng chung Android + iOS;
// androidutils/iosutils chỉ áp kết quả vào gradle/manifest/Podfile/Info.plist.
// Luật CHUNG 3 engine (2.x wire, Flutter làm y vậy — đổi ở đây thì đổi cả bên đó):
//   - tên provider trim + lowercase: MAX ⇔ max|applovin|applovin_max · AdMob ⇔ admob|google_admob · Native ⇔ native|nativeadvance
//     (= FGAdsRuntimeConfig.ParseProvider); Android đọc `providers.android`, iOS đọc `providers.ios` (QD21.2).
//   - không có fg_ads_config.json / JSON hỏng / không có khối `providers` → kèm ĐỦ + cảnh báo to (QD21.1: thà app nặng hơn
//     còn hơn mất ads im lặng). Có `providers` mà list nền này thiếu / rỗng → không mạng nào (chỉ lõi).
//   - app id AdMob: config có → luôn ghi (UMP luôn kèm cũng đọc nó); kèm GMA mà config thiếu → giữ giá trị game tự đặt
//     (id thật, biến build `$(…)`/`${…}`, chuỗi khác — chỉ cảnh báo), trống / id thử / placeholder cũ → id THỬ của Google (QD21.8).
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
exports.ADMOB_OLD_PLACEHOLDER_ID = exports.ADMOB_TEST_APP_ID = exports.GROUP_TAG = exports.MAX_ADAPTER_POD_MARK = exports.MAX_ADAPTERS_FILE = exports.NATIVE_NOT_INSTALLED = exports.NATIVE_ADVANCE_JSON = exports.NATIVE_ADVANCE_AAR = exports.NATIVE_ADVANCE_DIR = exports.ADS_CONFIG_FILE = void 0;
exports.parseProviderName = parseProviderName;
exports.planFromAdsJson = planFromAdsJson;
exports.nativeAdvanceInfo = nativeAdvanceInfo;
exports.loadMaxAdapterCatalog = loadMaxAdapterCatalog;
exports.maxAdapterSelectionFrom = maxAdapterSelectionFrom;
exports.readMaxAdapterSelection = readMaxAdapterSelection;
exports.adaptersPullGma = adaptersPullGma;
exports.adapterGradleLines = adapterGradleLines;
exports.adapterMavenRepos = adapterMavenRepos;
exports.describeAdapters = describeAdapters;
exports.applyAdapterPods = applyAdapterPods;
exports.readAdNetworkPlan = readAdNetworkPlan;
exports.androidGroups = androidGroups;
exports.selectGradleDeps = selectGradleDeps;
exports.iosSubspecs = iosSubspecs;
exports.networkLabel = networkLabel;
exports.planSummary = planSummary;
exports.describePlan = describePlan;
exports.fallbackWarning = fallbackWarning;
exports.loud = loud;
exports.appIdKind = appIdKind;
exports.admobAppIdPlan = admobAppIdPlan;
exports.emitAppIdDecision = emitAppIdDecision;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
const global_1 = require("./global");
exports.ADS_CONFIG_FILE = "fg_ads_config.json";
function parseProviderName(name) {
    switch (String(name == null ? "" : name).trim().toLowerCase()) {
        case "max":
        case "applovin":
        case "applovin_max":
            return "max";
        case "admob":
        case "google_admob":
            return "admob";
        case "native":
        case "nativeadvance":
            return "native";
        default:
            return null;
    }
}
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function fullPlan(platform, source, reason, error) {
    return { platform, source, names: [], unknown: [], max: true, admob: true, native: true, gma: true, reason, error };
}
/** `text` = nội dung fg_ads_config.json, null = không có file. BOM được bỏ (file sửa bằng Notepad cũ vẫn đọc được). */
function planFromAdsJson(text, platform) {
    if (text == null) {
        return fullPlan(platform, "missing", `chưa có ${exports.ADS_CONFIG_FILE}`);
    }
    let raw;
    try {
        raw = JSON.parse(String(text).replace(/^\uFEFF/, ""));
    }
    catch (e) {
        return fullPlan(platform, "broken", `${exports.ADS_CONFIG_FILE} hỏng (JSON không hợp lệ)`, e.message);
    }
    if (!isObj(raw))
        return fullPlan(platform, "broken", `${exports.ADS_CONFIG_FILE} không phải object JSON`);
    if (!isObj(raw.providers))
        return fullPlan(platform, "no-providers", `${exports.ADS_CONFIG_FILE} không có khối providers`);
    const list = raw.providers[platform];
    const names = (Array.isArray(list) ? list : [])
        .map((n) => String(n == null ? "" : n).trim().toLowerCase())
        .filter((n) => n !== "");
    const plan = {
        platform, source: "providers", names, unknown: [],
        max: false, admob: false, native: false, gma: false,
        reason: names.length ? `providers.${platform} = [${names.join(", ")}]` : `providers.${platform} ${Array.isArray(list) ? "rỗng" : "không có"}`,
    };
    for (const n of names) {
        const p = parseProviderName(n);
        if (p)
            plan[p] = true;
        else if (!plan.unknown.includes(n))
            plan.unknown.push(n);
    }
    plan.gma = plan.admob || plan.native;
    return plan;
}
// ── Native Advance (AAR fgnative) — cài riêng vào project game, không đi kèm gói SDK (Phase 24) ─────────────────
// Như Unity: gói `com.funtap.global.sdk.unity.nativeadvance` riêng. FGSDK Setup tải gói, ghi vào
// <project>/fgsdk-modules/native-advance/ (AAR + native-advance.json). Chung 3 engine (2.x wire, Flutter Gradle, fg-build-info).
exports.NATIVE_ADVANCE_DIR = ["fgsdk-modules", "native-advance"];
exports.NATIVE_ADVANCE_AAR = "fgnative-lib-release.aar";
exports.NATIVE_ADVANCE_JSON = "native-advance.json";
/** Câu cảnh báo chung 3 engine khi providers.android có native mà project chưa cài. */
exports.NATIVE_NOT_INSTALLED = "Config dùng native nhưng project chưa cài Native Advance. Mở FGSDK Setup, mục Native Advance, bấm Cài.";
function nativeAdvanceInfo(projectRoot) {
    const dir = path.join(projectRoot, ...exports.NATIVE_ADVANCE_DIR);
    const aar = path.join(dir, exports.NATIVE_ADVANCE_AAR);
    const o = { dir, aar, installed: fs.existsSync(aar), version: "", aarVersion: "" };
    try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, exports.NATIVE_ADVANCE_JSON), "utf-8").replace(/^\uFEFF/, ""));
        if (j && typeof j === "object") {
            o.version = typeof j.version === "string" ? j.version : "";
            o.aarVersion = typeof j.aarVersion === "string" ? j.aarVersion : "";
        }
    }
    catch (e) {
        /* thiếu / hỏng json: AAR vẫn dùng được, chỉ không biết version */
    }
    return o;
}
// ── Adapter MAX (Phase 25) ─────────────────────────────────────────────────────────────────────────────────────────
// Danh mục = plugins/tools/fg-max-adapters.json (sync-sdk rải từ master native/tools, = bản ghim Unity). Game chọn ở
// <project>/fgsdk-modules/max-adapters.json {"adapters": [id…]} (FGSDK Setup, mục Adapter MAX), chung Android + iOS như
// Integration Manager. Không có file = không adapter nào. Adapter chỉ vào app khi nền đó kèm MAX; có adapter mà không MAX ⇒ cảnh
// báo 1 dòng, bỏ qua. Adapter `gma` (google / googleadmanager) kéo Google Mobile Ads theo ⇒ luật app id coi như kèm GMA.
// Luật chung 3 engine: 2.x (fgsdk-deps.gradle + wire-fgsdk-2x.ps1 + wire-fgsdk-2x-ios.js), Flutter (fgsdk-deps.gradle + podspec).
exports.MAX_ADAPTERS_FILE = "max-adapters.json";
function loadMaxAdapterCatalog(file = (0, global_1.pluginPath)("tools", "fg-max-adapters.json")) {
    try {
        const j = JSON.parse(fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, ""));
        return Array.isArray(j.adapters) ? j.adapters : [];
    }
    catch (e) {
        return [];
    }
}
/** `text` = nội dung max-adapters.json (null = không có file). */
function maxAdapterSelectionFrom(text, catalog, file = "") {
    const o = { file, exists: text != null, list: [], unknown: [], problem: "" };
    if (text == null)
        return o;
    let j;
    try {
        j = JSON.parse(String(text).replace(/^\uFEFF/, ""));
    }
    catch (e) {
        o.problem = "JSON lỗi";
        return o;
    }
    if (!j || typeof j !== "object" || !Array.isArray(j.adapters)) {
        o.problem = 'không có mảng "adapters"';
        return o;
    }
    const want = j.adapters.map((x) => String(x == null ? "" : x).trim().toLowerCase()).filter((x) => x);
    o.list = catalog.filter((a) => want.includes(a.id));
    for (const x of want)
        if (!catalog.some((a) => a.id === x) && !o.unknown.includes(x))
            o.unknown.push(x);
    return o;
}
function readMaxAdapterSelection(projectRoot, catalog = loadMaxAdapterCatalog()) {
    const file = path.join(projectRoot, exports.NATIVE_ADVANCE_DIR[0], exports.MAX_ADAPTERS_FILE);
    let text = null;
    if (fs.existsSync(file)) {
        try {
            text = fs.readFileSync(file, "utf-8");
        }
        catch (e) {
            return { file, exists: true, list: [], unknown: [], problem: e.message };
        }
    }
    return maxAdapterSelectionFrom(text, catalog, file);
}
function adaptersPullGma(list) {
    return list.some((a) => !!a.gma);
}
/** Dòng `implementation("…")` (adapter + dep thêm, bỏ trùng) — chưa thụt lề. */
function adapterGradleLines(list) {
    const out = [];
    for (const a of list) {
        for (const d of [a.android, ...(a.androidExtra || [])]) {
            const l = `implementation("${d}")`;
            if (!out.includes(l))
                out.push(l);
        }
    }
    return out;
}
function adapterMavenRepos(list) {
    const out = [];
    for (const a of list)
        for (const u of a.mavenRepos || [])
            if (!out.includes(u))
                out.push(u);
    return out;
}
/** 1 dòng log mỗi nền; null = không chọn adapter nào. `skipped` = có adapter mà nền không kèm MAX (cảnh báo). */
function describeAdapters(sel, plan) {
    const plat = plan.platform === "ios" ? "iOS" : "Android";
    const bad = sel.problem ? ` (${exports.MAX_ADAPTERS_FILE}: ${sel.problem}, coi như không chọn)` : "";
    const unk = sel.unknown.length ? ` (bỏ id lạ: ${sel.unknown.join(", ")})` : "";
    if (!sel.list.length)
        return bad || unk ? { line: `🔌 Adapter MAX ${plat}: không adapter nào${bad}${unk}`, skipped: false } : null;
    const ids = sel.list.map((a) => a.id).join(", ");
    if (!plan.max) {
        return { line: `Có adapter MAX (${ids}) nhưng bản build ${plat} không kèm MAX (providers.${plan.platform}), bỏ qua adapter.`, skipped: true };
    }
    const ver = (a) => (plan.platform === "ios" ? a.iosVersion : (a.android.split(":")[2] || "").replace(/[[\]]/g, ""));
    return { line: `🔌 Adapter MAX ${plat}: ${sel.list.map((a) => `${a.id} ${ver(a)}`).join(", ")}${unk}`, skipped: false };
}
// iOS Podfile: dòng pod adapter đứng ngay sau câu pod 'FGSDK' của target app, đánh dấu cuối dòng để Build sau gỡ / ghi lại.
// Pod game tự khai (không dấu) thì giữ, không khai trùng. Bản sao thuật toán ở cocos/fgsdk-cocos2x/native/tools/wire-fgsdk-2x-ios.js.
exports.MAX_ADAPTER_POD_MARK = "# FGSDK adapter MAX";
const RE_ADAPTER_MARKED = /^[ \t]*pod[ \t]+['"][^'"]+['"].*#[ \t]*FGSDK adapter MAX\b.*$/;
const RE_POD_NAME = /^[ \t]*pod[ \t]+(['"])([^'"]+)\1/;
const RE_FGSDK_POD_LINE = /^([ \t]*)pod[ \t]+(['"])FGSDK(?:\/[^'"]*)?\2/;
function applyAdapterPods(content, list) {
    const parts = content.split(/(\r?\n)/);
    const lines = parts.filter((_, k) => k % 2 === 0);
    const eols = parts.filter((_, k) => k % 2 === 1);
    const eol = eols[0] || "\n";
    const keepLines = [];
    const keepEols = [];
    lines.forEach((l, i) => {
        if (RE_ADAPTER_MARKED.test(l))
            return;
        keepLines.push(l);
        if (i < eols.length)
            keepEols.push(eols[i]);
    });
    const active = new Set();
    for (const l of keepLines) {
        const code = l.replace(/^\s*#.*$/, "");
        const m = RE_POD_NAME.exec(code);
        if (m)
            active.add(m[2]);
    }
    const at = keepLines.findIndex((l) => RE_FGSDK_POD_LINE.test(l));
    const added = [];
    const kept = [];
    const ins = [];
    if (at !== -1) {
        const indent = RE_FGSDK_POD_LINE.exec(keepLines[at])[1];
        for (const a of list) {
            if (active.has(a.iosPod)) {
                kept.push(a.iosPod);
                continue;
            }
            ins.push(`${indent}pod '${a.iosPod}', '${a.iosVersion}'  ${exports.MAX_ADAPTER_POD_MARK}`);
            added.push(a.iosPod);
        }
    }
    const outLines = at === -1 ? keepLines : [...keepLines.slice(0, at + 1), ...ins, ...keepLines.slice(at + 1)];
    const outEols = at === -1 ? keepEols : [...keepEols.slice(0, at), ...ins.map(() => eol), ...keepEols.slice(at)];
    let out = "";
    outLines.forEach((l, i) => {
        out += l;
        if (i < outEols.length)
            out += outEols[i];
    });
    return { content: out, added, kept, anchor: at !== -1 };
}
function readAdNetworkPlan(adsPath, platform) {
    let text = null;
    if (fs.existsSync(adsPath)) {
        try {
            text = fs.readFileSync(adsPath, "utf-8");
        }
        catch (e) {
            return fullPlan(platform, "broken", `không đọc được ${exports.ADS_CONFIG_FILE}`, e.message);
        }
    }
    return planFromAdsJson(text, platform);
}
// ── Android: nhóm dependency trong plugins/android/app-build.gradle ─────────────────────────────────────────────
// Mỗi dòng `implementation` thuộc nhóm của tiêu đề `// [fgsdk-group: <nhóm>]` gần nhất phía trên (chưa có tiêu đề = core).
exports.GROUP_TAG = /^\s*\/\/\s*\[fgsdk-group:\s*([A-Za-z0-9_-]+)\s*\]/;
function androidGroups(plan) {
    const g = ["core"];
    if (plan.max)
        g.push("max");
    if (plan.gma)
        g.push("gma");
    if (plan.native)
        g.push("native");
    return g;
}
/** Dòng `implementation` (đã trim) của payload, lọc theo nhóm. Nhóm lạ = luôn kèm (thà thừa dep còn hơn thiếu class lúc chạy). */
function selectGradleDeps(payload, groups) {
    const known = ["core", "max", "gma", "native"];
    const lines = [];
    const skipped = [];
    let group = "core";
    for (const rawLine of String(payload || "").split("\n")) {
        const l = rawLine.trim();
        const tag = exports.GROUP_TAG.exec(l);
        if (tag) {
            group = tag[1].toLowerCase();
            continue;
        }
        if (!l.startsWith("implementation"))
            continue;
        if (groups.includes(group) || !known.includes(group))
            lines.push(l);
        else
            skipped.push(l);
    }
    return { lines, skipped };
}
// ── iOS: subspec của pod FGSDK ───────────────────────────────────────────────────────────────────────────────────
function iosSubspecs(plan) {
    const s = ["Core"];
    if (plan.max)
        s.push("MAX");
    if (plan.gma)
        s.push("AdMob");
    return s;
}
// ── Log 1 dòng / build (rule 6) + cảnh báo to khi kèm đủ vì thiếu config ─────────────────────────────────────────
function networkLabel(plan) {
    const parts = [];
    if (plan.platform === "ios") {
        if (plan.max)
            parts.push("MAX");
        if (plan.gma)
            parts.push(plan.admob ? "AdMob" : "AdMob (do native)");
    }
    else {
        if (plan.max)
            parts.push("MAX");
        if (plan.admob)
            parts.push("AdMob");
        if (plan.native)
            parts.push("native");
    }
    return parts.length ? parts.join(" + ") : "KHÔNG (chỉ lõi)";
}
/** "MAX + AdMob — providers.android = [max, admob]" / "ĐỦ … — chưa có fg_ads_config.json" (1 dòng, dùng cả trong comment gradle). */
function planSummary(plan) {
    const what = plan.source === "providers" ? networkLabel(plan) : `ĐỦ ${networkLabel(plan)}`;
    const unk = plan.unknown.length ? ` (bỏ qua tên lạ: ${plan.unknown.join(", ")})` : "";
    return `${what} — ${plan.reason}${unk}`.replace(/\s+/g, " ");
}
function describePlan(plan, detail) {
    const plat = plan.platform === "ios" ? "iOS" : "Android";
    return `📦 Mạng quảng cáo ${plat}: ${planSummary(plan)}${detail ? ` → ${detail}` : ""}`;
}
function fallbackWarning(plan) {
    if (plan.source === "providers")
        return null;
    const plat = plan.platform === "ios" ? "iOS" : "Android";
    return [
        ...(plan.error ? [`Lỗi: ${plan.error}`.replace(/\s+/g, " ")] : []),
        `${plan.reason} → bản build ${plat} kèm ĐỦ AppLovin MAX + Google Mobile Ads${plan.platform === "android" ? " + native" : ""}.`,
        `App nặng hơn và phải khai SDK quảng cáo trên store. Chép fg_ads_config.json vào fgsdk-config/ rồi Build lại để chỉ kèm mạng có trong providers.${plan.platform}.`,
    ];
}
function loud(lines) {
    const bar = "################################################################";
    console.error(`[${global_1.PACKAGE_NAME}] ${bar}`);
    for (const l of lines)
        console.error(`[${global_1.PACKAGE_NAME}] #  ${l}`);
    console.error(`[${global_1.PACKAGE_NAME}] ${bar}`);
}
// ── App id AdMob (Android meta-data APPLICATION_ID / iOS GADApplicationIdentifier) ───────────────────────────────
// Id thử công khai của Google: GMA tự khởi động lúc mở app (Android MobileAdsInitProvider, iOS đọc Info.plist) và dừng app
// nếu thiếu id — trước cả FGSDK.init.
exports.ADMOB_TEST_APP_ID = {
    android: "ca-app-pub-3940256099942544~3347511713",
    ios: "ca-app-pub-3940256099942544~1458002511",
};
const APP_ID_RE = /^ca-app-pub-\d+~\d+$/;
/** Placeholder wire 2.x đời trước ghi khi config thiếu id — giá trị DO FGSDK GHI, không phải id của game. */
exports.ADMOB_OLD_PLACEHOLDER_ID = "ca-app-pub-0000000000000000~0000000000";
/** Biến build Xcode `$(…)` / Gradle `${…}` — chỉ ra giá trị lúc build, tool không kiểm được. */
const BUILD_VAR_RE = /\$[({]/;
/** Loại giá trị đang có mà FGSDK GIỮ khi config thiếu id: id thật / biến build / giá trị khác game tự đặt. */
function appIdKind(cur) {
    return APP_ID_RE.test(cur) ? "real" : BUILD_VAR_RE.test(cur) ? "var" : "other";
}
/** `existing` = giá trị đang có trong manifest/plist (để quyết giữ id thật game tự đặt, hoặc gỡ id thử do build trước ghi). */
function admobAppIdPlan(configId, gmaBundled, existing, platform) {
    const key = platform === "ios" ? "GADApplicationIdentifier" : "meta-data APPLICATION_ID";
    const test = exports.ADMOB_TEST_APP_ID[platform];
    const id = String(configId || "").trim();
    const cur = typeof existing === "string" ? existing.trim() : "";
    if (id) {
        return { action: "set", value: id, level: "log", message: [`✅ ${key} = ${id} (config)`] };
    }
    if (gmaBundled) {
        // Chỉ thay giá trị FGSDK tự ghi (trống / id thử / placeholder cũ). Còn lại là game tự đặt — id thật, biến build xcconfig /
        // manifestPlaceholders theo flavor, hay chuỗi lạ — đè bằng id thử là mất doanh thu AdMob im lặng ⇒ giữ + cảnh báo.
        if (cur && cur !== test && cur !== exports.ADMOB_OLD_PLACEHOLDER_ID) {
            const kind = appIdKind(cur);
            if (kind === "real") {
                return {
                    action: "keep", value: cur, level: "warn",
                    message: [`⚠️ Config thiếu admobAppId.${platform} — giữ ${key} đang có ${cur} (kèm Google Mobile Ads nên bắt buộc có id).`],
                };
            }
            if (kind === "var") {
                return {
                    action: "keep", value: cur, level: "warn",
                    message: [`⚠️ Config thiếu admobAppId.${platform} — giữ ${key} = ${cur} (biến build, Gradle/Xcode thay lúc build nên FGSDK không đè). Biến đó phải ra AdMob app id thật, không là app dừng lúc mở.`],
                };
            }
            return {
                action: "keep", value: cur, level: "loud",
                message: [
                    `Config thiếu admobAppId.${platform} và ${key} đang là "${cur}" — không phải AdMob app id (ca-app-pub-…~…).`,
                    `FGSDK không đè giá trị game tự đặt, nhưng kèm Google Mobile Ads mà id sai là app dừng ngay lúc mở.`,
                    `Sửa ${key} cho đúng, hoặc điền AdMob app id trên web tool → tải lại config vào fgsdk-config/ → Build lại.`,
                ],
            };
        }
        return {
            action: "set", value: test, level: "loud",
            message: [
                `Kèm Google Mobile Ads nhưng config thiếu admobAppId.${platform} → ghi app id THỬ của Google ${test}`,
                `vào ${key} (không có id là app dừng ngay lúc mở). Ads AdMob thật sẽ không chạy.`,
                `Điền AdMob app id trên web tool → tải lại config vào fgsdk-config/ → Build lại trước khi phát hành.`,
            ],
        };
    }
    if (cur === test) {
        return { action: "remove", value: "", level: "log", message: [`ℹ️ Không kèm Google Mobile Ads, config không có app id → gỡ ${key} id thử do build trước ghi.`] };
    }
    return { action: "none", value: cur, level: "log", message: [`ℹ️ Không kèm Google Mobile Ads, config không có app id → không ghi ${key}.`] };
}
function emitAppIdDecision(d) {
    if (d.level === "loud")
        loud(d.message);
    else if (d.level === "warn")
        d.message.forEach((m) => console.warn(`[${global_1.PACKAGE_NAME}] ${m}`));
    else
        d.message.forEach((m) => console.log(`[${global_1.PACKAGE_NAME}]`, m));
}
//# sourceMappingURL=adnetworks.js.map