"use strict";
// main.ts — entry lifecycle của extension (package.json "main"). Khác với contributions.builder
// (dist/builder.js — build plugin): main lo vòng đời extension + message handlers (menu/enable/disable).
//
// - load()/unload(): editor bật/tắt extension.
// - methods.enable/disable: nút Enable/Disable trong Extension Manager.
// - methods.openPanel: menu "FGSDK → Fetch Config" mở panel kéo config.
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
exports.methods = void 0;
exports.load = load;
exports.unload = unload;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
const global_1 = require("./global");
const localconfig_1 = require("./localconfig");
function log(...a) { console.log(`[${global_1.PACKAGE_NAME}]`, ...a); }
function logError(...a) { console.error(`[${global_1.PACKAGE_NAME}] ${(0, global_1.fmtLog)(a)}`); }
// Copy payload TS wrapper (fgsdk.ts/.d.ts + config MẪU) → assets/fgsdk/ để dev import FGSDK.
// LƯU Ý: config THẬT KHÔNG nằm ở đây nữa — dev chạy menu Fetch Config để kéo về assets/resources.
function copyPayloadToAssets() {
    try {
        // @ts-ignore — Editor global.
        const projectRoot = Editor.Project.path;
        const src = (0, global_1.pluginPath)("cocos", "fgsdk");
        const dest = path.join(projectRoot, "assets", "fgsdk");
        if (!fs.existsSync(src)) {
            logError("Không tìm thấy payload cocos:", src);
            return;
        }
        fs.copySync(src, dest, { overwrite: true, filter: (p) => !p.endsWith(".meta") });
        log("✅ Copied fgsdk.ts + sample → assets/fgsdk/.");
    }
    catch (e) {
        logError("Lỗi copyPayloadToAssets:", e);
    }
}
// Nạp <project>/fgsdk-config/ (tạo thư mục nếu chưa có) — config vào assets/resources/ ngay lúc mở project, không đợi Build.
function syncLocalConfig() {
    try {
        // @ts-ignore — Editor global.
        const projectRoot = Editor.Project.path;
        for (const l of (0, localconfig_1.importLocalConfig)(projectRoot).lines)
            log(l);
    }
    catch (e) {
        logError("Lỗi nạp fgsdk-config/:", e);
    }
}
function load() {
    copyPayloadToAssets();
    syncLocalConfig();
    log("FGSDK extension loaded.");
}
function unload() {
    log("FGSDK extension unloaded.");
}
exports.methods = {
    enable() { copyPayloadToAssets(); syncLocalConfig(); return "enabled"; },
    disable() { return "disabled"; },
    // mở panel Fetch Config (id panel = "<pkg>.fetch", khai ở package.json "panels").
    openPanel() {
        // @ts-ignore — Editor.Panel global.
        Editor.Panel.open(`${global_1.PACKAGE_NAME}.fetch`);
    },
    // mở panel IAP Config (sửa assets/resources/iap_packs.json).
    openIapPanel() {
        // @ts-ignore — Editor.Panel global.
        Editor.Panel.open(`${global_1.PACKAGE_NAME}.iap`);
    },
};
//# sourceMappingURL=main.js.map