"use strict";
// panels/fetch.ts — Panel "FGSDK Config Fetcher" (mở qua menu FGSDK → Fetch Config).
// PORT UI Unity FGConfigFetcher (EditorWindow) sang Cocos Editor.Panel: ô API Key, toggle
// Test Local, nút Fetch (disable khi cooldown/đang fetch/thiếu key), status, cooldown 180s.
// Logic HTTP + ghi file nằm ở ../fetcher (Node thuần). Panel chỉ lo UI + gọi core.
//
// ⚠️ VERIFY(editor): định dạng Editor.Panel.define + $ selector là chuẩn Cocos 3.8 — chưa chạy
//    editor thật để kiểm render. Logic fetch/ghi file đã test riêng (fetcher).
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
const fetcher = __importStar(require("../fetcher"));
const global_1 = require("../global");
const DEFAULT_BASE = "https://fgtool.funtapglobal.com";
const LOCAL_BASE = "http://localhost:5173";
const panel = Editor.Panel.define({
    template: `
    <section class="fg-wrap">
      <h2>FGSDK Config Fetcher</h2>
      <ui-prop><ui-label slot="label">API Key</ui-label>
        <ui-input id="apiKey" password slot="content" placeholder="dán API key"></ui-input>
      </ui-prop>
      <ui-prop><ui-label slot="label">Test Local</ui-label>
        <ui-checkbox id="useLocal" slot="content"></ui-checkbox>
      </ui-prop>
      <div class="fg-actions">
        <ui-button id="fetchBtn" type="primary">Fetch</ui-button>
        <span id="cooldown" class="fg-cd"></span>
      </div>
      <ui-label id="status" class="fg-status"></ui-label>
    </section>
  `,
    style: `
    .fg-wrap { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .fg-actions { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
    .fg-cd { color: var(--color-warn-fill, #d90); font-size: 11px; }
    .fg-status { white-space: pre-wrap; margin-top: 8px; font-size: 12px; line-height: 1.5; }
  `,
    $: {
        apiKey: "#apiKey",
        useLocal: "#useLocal",
        fetchBtn: "#fetchBtn",
        cooldown: "#cooldown",
        status: "#status",
    },
    _timer: null,
    _fetching: false,
    ready() {
        // nạp API key đã lưu (Editor.Profile — global, per-user như EditorPrefs Unity).
        Editor.Profile.getConfig(global_1.PACKAGE_NAME, "apiKey").then((v) => {
            if (v && this.$.apiKey)
                this.$.apiKey.value = v;
        }).catch(() => { });
        this.$.apiKey.addEventListener("change", (e) => {
            Editor.Profile.setConfig(global_1.PACKAGE_NAME, "apiKey", e.target.value || "");
        });
        this.$.fetchBtn.addEventListener("confirm", () => this.doFetch());
        this.updateCooldown();
        this._timer = setInterval(() => this.updateCooldown(), 1000);
    },
    beforeClose() { },
    close() {
        if (this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
    },
    methods: {
        projectRoot() { return Editor.Project.path; },
        setStatus(msg) { if (this.$.status)
            this.$.status.value = msg; },
        updateCooldown() {
            var _a, _b;
            const useLocal = !!((_a = this.$.useLocal) === null || _a === void 0 ? void 0 : _a.value);
            const remain = fetcher.remainingCooldown(this.projectRoot(), Date.now());
            const inCd = remain > 0 && !useLocal; // Test Local bỏ qua cooldown (như Unity)
            if (this.$.cooldown) {
                this.$.cooldown.innerText = inCd
                    ? `Cooldown: ${String(Math.floor(remain / 60)).padStart(2, "0")}:${String(remain % 60).padStart(2, "0")}`
                    : "";
            }
            const noKey = !(((_b = this.$.apiKey) === null || _b === void 0 ? void 0 : _b.value) || "").trim();
            if (this.$.fetchBtn)
                this.$.fetchBtn.disabled = this._fetching || noKey || inCd;
        },
        async doFetch() {
            if (this._fetching)
                return;
            const apiKey = (this.$.apiKey.value || "").trim();
            if (!apiKey) {
                this.setStatus("Thiếu API Key.");
                return;
            }
            const useLocal = !!this.$.useLocal.value;
            const base = useLocal ? LOCAL_BASE : DEFAULT_BASE;
            this._fetching = true;
            this.updateCooldown();
            this.setStatus(useLocal ? "Fetching (local)..." : "Fetching...");
            // ghi cooldown ngay (bỏ qua khi test local — như Unity)
            if (!useLocal)
                fetcher.setLastFetch(this.projectRoot(), Date.now());
            try {
                const res = await fetcher.fetchBundle(apiKey, base);
                if (!res.ok || !res.bundle) {
                    this.setStatus("❌ " + (res.error || "Lỗi không rõ."));
                    return;
                }
                const log = fetcher.writeBundle(res.bundle, this.projectRoot());
                // refresh asset DB để editor thấy file mới trong assets/resources.
                try {
                    await Editor.Message.request("asset-db", "refresh-asset", "db://assets/resources");
                }
                catch { /* ignore */ }
                // Bundle v4: file có thể bị bỏ qua (sai schema / app còn v3) — đừng báo "Xong" xanh khi có ⚠.
                const head = log.length && log[0].startsWith("❌") ? "" : log.some((l) => l.includes("⚠")) ? "⚠ Xong — có cảnh báo\n" : "✅ Xong\n";
                this.setStatus(head + log.join("\n"));
            }
            catch (e) {
                this.setStatus("❌ " + e.message);
            }
            finally {
                this._fetching = false;
                this.updateCooldown();
            }
        },
    },
});
module.exports = panel;
//# sourceMappingURL=fetch.js.map