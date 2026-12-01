"use strict";
// builder.ts — entry của contributions.builder (package.json → dist/builder.js).
// Khai báo build options hiện trên panel Build của Cocos (mục "FGSDK") + trỏ hooks './hooks'.
// PORT cấu trúc từ global-sdk/source/builder.ts (configs['*'].hooks + options render ui-*).
//
// Ghi chú thiết kế: KHÔNG dùng custom panel (panel: './panel') như bản cũ — dùng render option
// built-in (ui-checkbox / ui-input) cho gọn & ít điểm hỏng (extension chưa build-test được).
// Nguồn cấu hình CHÍNH là assets/resources/fg_main_config.json + fg_ads_config.json (menu Fetch
// Config kéo về). Option panel chỉ để tiện chỉnh build-time; hooks đọc qua options.packages[PACKAGE_NAME].
Object.defineProperty(exports, "__esModule", { value: true });
exports.configs = exports.unload = exports.load = void 0;
const global_1 = require("./global");
const load = function () {
    console.debug(`${global_1.PACKAGE_NAME} builder load`);
};
exports.load = load;
const unload = function () {
    console.debug(`${global_1.PACKAGE_NAME} builder unload`);
};
exports.unload = unload;
exports.configs = {
    "*": {
        hooks: "./hooks",
        doc: "editor/publish/custom-build-plugin.html",
        options: {
            // QD12 — thay define FG_TEST_ADS của Unity. Mặc định TẮT: là ý định của người đang build,
            // không suy ra từ đâu được, bật nhầm ở bản phát hành là AdMob không ra tiền.
            // hooks ghi meta-data com.funtap.global.sdk.FG_TEST_ADS (Android) / key FG_TEST_ADS (Info.plist).
            testAds: {
                label: "Dùng ad TEST của AdMob (FG_TEST_ADS)",
                description: "Thay MỌI ad unit AdMob (kể cả native) bằng test id của Google. App id và MAX giữ nguyên. " +
                    "CHỈ để test — TẮT trước khi build bản phát hành.",
                default: false,
                render: { ui: "ui-checkbox" },
            },
            // QD12 — thay define DISABLE_SDK_DEBUGGER. Chỉ có hiệu lực khi build KHÔNG tick Debug của Cocos:
            // bản debug luôn giữ log để dev đọc được, bản release mặc định tắt log FGSDK + verbose MAX.
            disableSdkLogInRelease: {
                label: "Tắt log SDK ở bản release (DISABLE_SDK_DEBUGGER)",
                description: "Bật (mặc định): build release (không tick Debug) sẽ tắt log FGSDK + verbose AppLovin MAX. " +
                    "Build Debug luôn giữ log. Bỏ tick nếu cần đọc log SDK trên bản release.",
                default: true,
                render: { ui: "ui-checkbox" },
            },
            // Không còn 3 ô Facebook (App ID / Client Token / Display Name): Facebook đã gỡ khỏi SDK (2026-10-08).
            // Giá trị cũ còn lưu trong build profile của game không được đọc nữa.
        },
    },
};
//# sourceMappingURL=builder.js.map