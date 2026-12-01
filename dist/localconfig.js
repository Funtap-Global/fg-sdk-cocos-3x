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
exports.importLocalConfig = importLocalConfig;
// localconfig.ts — nạp config từ <project>/fgsdk-config/ (thay Fetch Config bằng API key).
// Đọc thư mục bằng plugins/tools/fg-local-config.js (dùng chung 3 engine, master native/tools/) rồi đưa object
// đúng hình server trả vào writeBundle của fetcher ⇒ ghi file + keystore_info.json y như Fetch Config.
// Gọi lúc mở editor (load / enable) và đầu mỗi lần Build (onBeforeBuild) — đối tác chỉ việc chép file rồi build.
const path = __importStar(require("path"));
const global_1 = require("./global");
const fetcher_1 = require("./fetcher");
function importLocalConfig(projectRoot) {
    const lines = [];
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const L = require((0, global_1.pluginPath)("tools", "fg-local-config.js"));
    const ensured = L.ensureConfigDir(projectRoot);
    if (ensured.created)
        lines.push(`ℹ️ Đã tạo ${L.CONFIG_DIR}/ — chép bộ file config tải từ web tool vào đây rồi build.`);
    if (ensured.gitignore)
        lines.push(`ℹ️ Đã thêm /${L.CONFIG_DIR}/ vào .gitignore (thư mục chứa keystore + mật khẩu).`);
    const r = L.readLocalBundle(projectRoot);
    if (!r) {
        lines.push(`ℹ️ ${L.CONFIG_DIR}/ chưa có file config → dùng config đang có trong assets/resources/.`);
        return { imported: false, lines };
    }
    lines.push(`Nạp config từ ${L.CONFIG_DIR}/:`);
    for (const l of r.log)
        lines.push(l);
    if (r.missing && r.missing.length) {
        lines.push(`⚠ ${L.CONFIG_DIR}/ thiếu: ${r.missing.join(", ")}` +
            (r.missing.indexOf("fg_ads_config.json") >= 0 ? " — không có fg_ads_config.json thì game KHÔNG có quảng cáo (web tool: Main Config v4.x.x → Save rồi tải lại)." : ""));
    }
    for (const l of (0, fetcher_1.writeBundle)(r.bundle, projectRoot)) {
        if (l.indexOf("Game:") === 0)
            continue; // dòng tiêu đề của bản server (appName rỗng ở bản local)
        lines.push(l);
    }
    if (r.iapPacks !== undefined) {
        const wrote = (0, fetcher_1.writeTextIfChanged)(path.join(projectRoot, "assets", "resources", "iap_packs.json"), JSON.stringify(r.iapPacks, null, 2));
        lines.push(wrote ? "✓ iap_packs.json → assets/resources/" : "— iap_packs.json (unchanged)");
    }
    return { imported: true, lines };
}
//# sourceMappingURL=localconfig.js.map