"use strict";
// iapstore.ts — đọc/ghi iap_packs.json (Node thuần, test được). Panel IAP Config dùng.
// File nằm ở <proj>/assets/resources/iap_packs.json — chính là nơi SDK native load (FGIAPManager
// đọc asset iap_packs.json). Schema verbatim (spec §11): chỉ product ID string, KHÔNG reward/name.
//   { "consumablePack": [...], "nonConsumablePack": [...], "subscriptionPack": [...] }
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
exports.packsPath = packsPath;
exports.emptyPacks = emptyPacks;
exports.loadPacks = loadPacks;
exports.savePacks = savePacks;
const fs = __importStar(require("fs-extra"));
const path = __importStar(require("path"));
function packsPath(projectRoot) {
    return path.join(projectRoot, "assets", "resources", "iap_packs.json");
}
function emptyPacks() {
    return { consumablePack: [], nonConsumablePack: [], subscriptionPack: [] };
}
/** Đọc iap_packs.json; thiếu/lỗi → trả struct rỗng. Lọc entry rỗng + trim. */
function loadPacks(projectRoot) {
    const p = packsPath(projectRoot);
    if (!fs.existsSync(p))
        return emptyPacks();
    try {
        const o = JSON.parse(fs.readFileSync(p, "utf-8")) || {};
        const arr = (x) => Array.isArray(x) ? x.map((s) => String(s)) : [];
        return {
            consumablePack: arr(o.consumablePack),
            nonConsumablePack: arr(o.nonConsumablePack),
            subscriptionPack: arr(o.subscriptionPack),
        };
    }
    catch {
        return emptyPacks();
    }
}
/** Ghi iap_packs.json (giữ đúng 3 key verbatim). Trim + bỏ id rỗng + khử trùng lặp trong từng list. */
function savePacks(projectRoot, packs) {
    const clean = (a) => {
        const seen = new Set();
        const out = [];
        for (const raw of a || []) {
            const s = String(raw).trim();
            if (s && !seen.has(s)) {
                seen.add(s);
                out.push(s);
            }
        }
        return out;
    };
    const out = {
        consumablePack: clean(packs.consumablePack),
        nonConsumablePack: clean(packs.nonConsumablePack),
        subscriptionPack: clean(packs.subscriptionPack),
    };
    const p = packsPath(projectRoot);
    fs.ensureDirSync(path.dirname(p));
    fs.writeFileSync(p, JSON.stringify(out, null, 2), "utf-8");
}
//# sourceMappingURL=iapstore.js.map