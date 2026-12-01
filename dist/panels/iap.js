"use strict";
// panels/iap.ts — Panel "IAP Config" (menu FGSDK → IAP Config). Sửa assets/resources/iap_packs.json.
// 3 nhóm: Consumable / Non-Consumable / Subscription — mỗi nhóm là list product ID (thêm/xóa/sửa).
// Reload (đọc lại đĩa) · New Pack File (tạo file rỗng) · Save (ghi). Load/save ở ../iapstore (Node thuần).
//
// ⚠️ VERIFY(editor): render DOM + ui-* component là chuẩn Cocos 3.8 — chưa chạy editor thật kiểm.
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
const store = __importStar(require("../iapstore"));
// key trong IapPacks ↔ nhãn hiển thị
const SECTIONS = [
    { key: "consumablePack", label: "Consumable Packs" },
    { key: "nonConsumablePack", label: "Non-Consumable Packs" },
    { key: "subscriptionPack", label: "Subscription Packs" },
];
const panel = Editor.Panel.define({
    template: `
    <section class="fg-iap">
      <header class="fg-bar">
        <span class="fg-title">IAP Config <em id="fname">(iap_packs.json)</em></span>
        <span class="fg-btns">
          <ui-button id="reload">Reload</ui-button>
          <ui-button id="newfile">New Pack File</ui-button>
          <ui-button id="save" type="primary">Save</ui-button>
        </span>
      </header>
      <div id="body"></div>
      <div id="msg" class="fg-msg"></div>
    </section>
  `,
    style: `
    .fg-iap { padding: 8px; display: flex; flex-direction: column; gap: 8px; }
    .fg-bar { display: flex; justify-content: space-between; align-items: center; }
    .fg-title { font-weight: 600; } .fg-title em { color: var(--color-info-fill,#69f); font-style: normal; font-size: 11px; }
    .fg-sec { border: 1px solid var(--color-normal-border,#3334); border-radius: 4px; padding: 6px 8px; margin-bottom: 8px; }
    .fg-sec h3 { margin: 0 0 6px; font-size: 12px; color: var(--color-info-fill,#69f); }
    .fg-row { display: flex; gap: 6px; align-items: center; margin-bottom: 4px; }
    .fg-row ui-input { flex: 1; }
    .fg-empty { color: var(--color-disabled-fill,#888); font-size: 11px; padding: 2px 0; }
    .fg-add { text-align: right; margin-top: 4px; }
    .fg-msg { font-size: 11px; color: var(--color-success-fill,#3a3); min-height: 14px; }
  `,
    $: { body: "#body", save: "#save", reload: "#reload", newfile: "#newfile", msg: "#msg" },
    _packs: null, // IapPacks đang sửa
    ready() {
        this.reloadFromDisk();
        this.$.reload.addEventListener("confirm", () => { this.reloadFromDisk(); this.setMsg("Reloaded."); });
        this.$.newfile.addEventListener("confirm", () => {
            this._packs = store.emptyPacks();
            this.doSave();
            this.render();
            this.setMsg("Tạo iap_packs.json rỗng.");
        });
        this.$.save.addEventListener("confirm", () => { this.collect(); this.doSave(); this.setMsg("Saved → assets/resources/iap_packs.json"); });
    },
    methods: {
        projectRoot() { return Editor.Project.path; },
        setMsg(m) { if (this.$.msg)
            this.$.msg.innerText = m; },
        reloadFromDisk() {
            this._packs = store.loadPacks(this.projectRoot());
            this.render();
        },
        doSave() {
            store.savePacks(this.projectRoot(), this._packs);
            // refresh asset-db để editor thấy thay đổi.
            Editor.Message.request("asset-db", "refresh-asset", "db://assets/resources/iap_packs.json").catch(() => { });
        },
        // đọc value từ mọi ô input trở lại _packs (gọi trước khi save).
        collect() {
            for (const sec of SECTIONS) {
                const inputs = this.$.body.querySelectorAll(`ui-input[data-sec="${sec.key}"]`);
                const list = [];
                inputs.forEach((el) => list.push((el.value || "").trim()));
                this._packs[sec.key] = list.filter((s) => s.length > 0);
            }
        },
        render() {
            const body = this.$.body;
            body.innerHTML = "";
            for (const sec of SECTIONS) {
                const ids = this._packs[sec.key] || [];
                const box = document.createElement("div");
                box.className = "fg-sec";
                const h = document.createElement("h3");
                h.innerText = sec.label;
                box.appendChild(h);
                if (ids.length === 0) {
                    const empty = document.createElement("div");
                    empty.className = "fg-empty";
                    empty.innerText = "List is Empty";
                    box.appendChild(empty);
                }
                else {
                    ids.forEach((id, i) => box.appendChild(this.makeRow(sec.key, id, i)));
                }
                const addWrap = document.createElement("div");
                addWrap.className = "fg-add";
                const addBtn = document.createElement("ui-button");
                addBtn.innerText = "+";
                addBtn.addEventListener("confirm", () => {
                    this.collect();
                    this._packs[sec.key].push("");
                    this.render();
                });
                addWrap.appendChild(addBtn);
                box.appendChild(addWrap);
                body.appendChild(box);
            }
        },
        makeRow(secKey, id, index) {
            const row = document.createElement("div");
            row.className = "fg-row";
            const input = document.createElement("ui-input");
            input.value = id;
            input.setAttribute("data-sec", secKey);
            input.setAttribute("placeholder", "com.your.product.id");
            const del = document.createElement("ui-button");
            del.innerText = "−";
            del.addEventListener("confirm", () => {
                this.collect();
                this._packs[secKey].splice(index, 1);
                this.render();
            });
            row.appendChild(input);
            row.appendChild(del);
            return row;
        },
    },
});
module.exports = panel;
//# sourceMappingURL=iap.js.map