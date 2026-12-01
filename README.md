# Funtap Global SDK — Cocos Creator 3.x

Phiên bản: **4.1.5** · Cocos Creator **3.8** trở lên · Android + iOS

---

## Mục lục

- [1. Cài](#1-cài)
- [2. Đưa config vào project](#2-đưa-config-vào-project)
- [3. Build](#3-build)
- [4. Sử dụng SDK](#4-sử-dụng-sdk)
  - [4.1 Khởi động](#41-khởi-động)
  - [4.2 Người chơi](#42-người-chơi)
  - [4.3 Quảng cáo](#43-quảng-cáo)
  - [4.4 Tracking](#44-tracking)
  - [4.5 Mua hàng (IAP)](#45-mua-hàng-iap)
  - [4.6 Remote Config](#46-remote-config)
  - [4.7 Deeplink](#47-deeplink)
  - [4.8 Quyền riêng tư (GDPR)](#48-quyền-riêng-tư-gdpr)
  - [4.9 Kiểm tra quảng cáo khi test](#49-kiểm-tra-quảng-cáo-khi-test)
- [5. Native ads (Android, không bắt buộc)](#5-native-ads-android-không-bắt-buộc)
- [6. Cập nhật SDK](#6-cập-nhật-sdk)
- [Báo lỗi](#báo-lỗi)

---

## 1. Cài

Mở terminal ở thư mục gốc project (thư mục có `assets/`), chạy:

```bash
git clone --depth 1 --branch 4.1.5 https://github.com/Funtap-Global/fg-sdk-cocos-3x.git extensions/fgsdk
```

Ví dụ: project nằm ở `D:\Games\MyGame`, cài version `4.1.4`:

```bash
cd D:\Games\MyGame
git clone --depth 1 --branch 4.1.4 https://github.com/Funtap-Global/fg-sdk-cocos-3x.git extensions/fgsdk
```

Xong sẽ có:

- `--branch 4.1.4`: version SDK muốn cài, ghi đúng số version, không có chữ `v` (danh sách version ở mục **Tags** của repo).
- `extensions/fgsdk`: đường dẫn, **giữ nguyên** — Cocos chỉ nhận extension nằm trong thư mục `extensions/` của project.

Không dùng git: tải zip của tag `4.1.5` trên trang repo, giải nén vào `extensions/fgsdk/`.

Mở project bằng Cocos Creator → **Extension → Extension Manager** → bật **FGSDK**. Extension tự:

- chép wrapper vào `assets/fgsdk/fgsdk.ts`;
- tạo thư mục `fgsdk-config/` ở gốc project và thêm nó vào `.gitignore`.

## 2. Đưa config vào project

Đưa **TOÀN BỘ** file config được cung cấp vào `fgsdk-config/`:

```
<project>/fgsdk-config/
  fg_main_config.json
  fg_ads_config.json
  google-services.json
  GoogleService-Info.plist
  <tên-game>.keystore
  keystore_info.txt
  iap_packs.json            (nếu game có IAP)
```

- Không cần đổi tên: file có đuôi ` (1)` do trình duyệt thêm vẫn dùng được.
- Không cần mở `keystore_info.txt` hay điền mật khẩu ở đâu: build Android tự ký bằng keystore trong thư mục này.
- Đổi config: chép đè file mới vào `fgsdk-config/` rồi build lại.

⚠️ Thư mục này chứa keystore và mật khẩu. **Không commit** lên git.

## 3. Build

**Build panel** → chọn Android hoặc iOS → **Build**. Mọi thứ SDK cần trong project native (gradle, manifest, Info.plist, Podfile, thư viện quảng cáo) được thêm tự động mỗi lần build.

- **iOS:** đặt Target iOS Version **15.0** trở lên. Build xong chạy lệnh `pod install` in ở dòng cuối log Build, rồi mở file `.xcworkspace`.
- **Cờ build** (mục FGSDK trong Build panel):
  - *Dùng ad TEST của AdMob*: chỉ bật khi test. **Tắt khi build phát hành.**
  - *Tắt log SDK ở bản release*: để bật cho bản phát hành.

## 4. Sử dụng SDK

SDK **tự khởi tạo** khi mở app. Không cần gọi init.

```ts
import { FGSDK } from '../fgsdk/fgsdk';   // đường dẫn tương đối từ file script tới assets/fgsdk/fgsdk.ts
```

import { FGSDK } from '../fgsdk/fgsdk';   // đường dẫn tương đối từ file script tới assets/fgsdk/fgsdk.tsNOTE

Quy ước chung:

- Hàm lấy dữ liệu (`get*`, `is*`), `show*`, `buy*` trả **Promise**.
- Hàm `on*` nhận callback và trả về **hàm huỷ đăng ký**.
- Chạy trong editor / web (không có native): hàm không làm gì, getter trả giá trị mặc định, `show*` xong ngay.

Tham số `placement`, `playMode`, `level` có ở hầu hết hàm quảng cáo: chỉ để ghi tracking, không ảnh hưởng ad nào hiện.

### 4.1 Khởi động

```ts
FGSDK.onSDKReady(() => {
  console.log('SDK sẵn sàng');            // gọi đúng 1 lần, đăng ký muộn vẫn được gọi
});

const version = await FGSDK.getSdkVersion();   // "4.1.5"
```

SDK hỏi consent (form GDPR, iOS thêm popup ATT) rồi mới khởi tạo quảng cáo và tracking. Chậm nhất 20 giây sau khi người chơi trả lời consent, SDK báo sẵn sàng.

### 4.2 Người chơi

```ts
const userId = await FGSDK.getUserId();          // id SDK tự sinh, dùng chung cho AppsFlyer / Firebase / MAX
const source = await FGSDK.getUserSource();      // "Unknown" | "Organic" | "Campaign"
const media = await FGSDK.getMediaSource();      // nguồn cài (vd "googleadwords_int")
const campaign = await FGSDK.getCampaignName();

FGSDK.onUserSourceResolved((s) => console.log('nguồn người chơi:', s));
```

Lần cài đầu, AppsFlyer trả nguồn sau vài giây nên gọi sớm sẽ ra `"Unknown"`. Cần chính xác thì nghe `onUserSourceResolved`.

### 4.3 Quảng cáo

**Interstitial** — Promise luôn xong đúng 1 lần (khi đóng ad, hoặc ngay nếu không có ad):

```ts
await FGSDK.showInterstitial('level_clear', 'classic', 12);
// tiếp tục game
```

**Rewarded** — Promise **chỉ xong khi người chơi được thưởng**:

```ts
FGSDK.showRewarded('double_coin', 'classic', 12, undefined, (reason) => {
  console.log('không được thưởng:', reason);   // not_ready | user_closed | display_failed | sdk_not_ready | disabled
}).then(() => {
  giveReward();
});
```

**Banner / MRec / App Open:**

```ts
FGSDK.loadBanner();
FGSDK.showBanner('home', 'classic', 12);
FGSDK.hideBanner();

FGSDK.loadMRec();
FGSDK.showMRec('shop', 'classic', 12);
FGSDK.hideMRec();

FGSDK.showAppOpen('resume', 'classic', 12);
```

**Kiểm tra / mua gỡ quảng cáo:**

```ts
const ready = await FGSDK.isRewardedReady();   // ẩn nút "Xem quảng cáo" khi chưa có ad
FGSDK.removeAds();                             // sau khi người chơi mua gói Remove Ads
const removed = await FGSDK.isRemoveAds();
```

Thứ tự mạng quảng cáo (MAX / AdMob), bật tắt từng loại ad, vị trí banner… đều lấy từ `fg_ads_config.json`, không cần sửa code.

### 4.4 Tracking

Hàm có sẵn, tên event và tham số đã đúng chuẩn dashboard:

```ts
FGSDK.logLevelStart(12, 3, 1, 'classic');                    // level, playCount, loseCount, playMode
FGSDK.logLevelEnd(12, 3, 1, 'classic', 45, true, 'clear');   // ... playDuration (giây), success, reason

FGSDK.logEarnResource('classic', 12, 'coin', 'gold', 50, 'reward', 'chest', '', 200);
FGSDK.logSpendResource('classic', 12, 'booster', 'gold', 30, 'shop', 'buy', 'sword', 'booster', 170);

FGSDK.logTutorial('success', 'step_3');
FGSDK.logLoadingStart('home');
FGSDK.logLoadingEnd('home', true, 1.8);
FGSDK.logShopEnter();
```

Event tuỳ ý và user property:

```ts
FGSDK.logEvent('open_daily_gift', { day: 3 });          // gửi Firebase
FGSDK.logEvent('af_tutorial', {}, ['AppsFlyer']);       // chỉ định nơi nhận: 'Firebase' | 'AppsFlyer'
FGSDK.setUserProperties({ vip_level: 3 });
```

Quảng cáo, mua hàng, mở app… SDK **tự log**, không cần gọi.

### 4.5 Mua hàng (IAP)

Khai các gói trong `iap_packs.json` (đặt trong `fgsdk-config/`).

```ts
import { FGSDK } from '../fgsdk/fgsdk';   // đường dẫn tương đối từ file script tới assets/fgsdk/fgsdk.tsIAP

FGSDK.purchase('com.game.pack1', 'shop', 'classic', 12, (status, message) => {
  switch (status) {
    case FGPurchaseStatus.Success:
      givePack('com.game.pack1');
      saveGame();
      break;
    case FGPurchaseStatus.Pending:
      showWaiting();        // chờ thanh toán, callback sẽ được gọi lại khi có kết quả
      break;
    case FGPurchaseStatus.Cancelled:
      break;                // người chơi huỷ, không cần báo
    default:
      showError(status);    // PaymentDeclined, AlreadyOwned, ProductNotFound, StoreUnavailable, NotInitialized, Failed
  }
});
```

**Đơn về ngoài lượt mua** (app tắt ngay sau khi trả tiền, đơn chờ vừa có tiền…). Gọi **một lần lúc khởi động**, sau khi load save:

```ts
FGSDK.setPurchaseHandler((productId, orderId) => {
  givePack(productId);
  saveGame();
  return true;              // true = đã giao đồ
});
```

Hiện giá:

```ts
const price = await FGSDK.getProductPrice('com.game.pack1');   // "$1.99", "29.000 ₫"… theo quốc gia người chơi

const info = await FGSDK.getProductInfo('com.game.pack1');     // giá gốc + giá ưu đãi
if (info && info.hasDiscount) {
  showPrice(info.price, info.originalPrice, info.discountPercent);
}
```

Khác:

```ts
const owned = await FGSDK.productIsPurchased('remove_ads');   // gói không tiêu hao / subscription còn hạn
await FGSDK.restorePurchases();                               // iOS bắt buộc có nút Restore
```

### 4.6 Remote Config

```ts
const maxRetry = await FGSDK.getRemoteConfigInt('max_retry', 3);      // tham số 2 = giá trị mặc định
const showPromo = await FGSDK.getRemoteConfigBool('show_promo', false);
const title = await FGSDK.getRemoteConfigString('promo_title', '');
const layout = await FGSDK.getRemoteConfigValue('shop_layout', { rows: 2 });   // giá trị JSON

FGSDK.onRemoteConfigFetched(() => {
  // có giá trị mới
});
```

### 4.7 Deeplink

```ts
const link = await FGSDK.getDeeplinkResult();
if (link) {
  const [action, value] = link;
  // vd action = "open_shop", value = 2
}
```

### 4.8 Quyền riêng tư (GDPR)

```ts
if (await FGSDK.isConsentFormAvailable()) {
  // hiện nút "Privacy settings" trong màn Cài đặt
}
await FGSDK.showPrivacyOptionsForm();
```

### 4.9 Kiểm tra quảng cáo khi test

```ts
FGSDK.showMediationDebugger();   // AppLovin MAX
FGSDK.openAdInspector();         // AdMob, Android, chỉ trên test device
```

Chỉ dùng khi test, đừng để trong bản phát hành.

Toàn bộ hàm và chú thích: `assets/fgsdk/fgsdk.d.ts`.

## 5. Native ads (Android, không bắt buộc)

```bash
git clone --depth 1 --branch <version> https://github.com/Funtap-Global/fg-sdk-native-advance.git fgsdk-modules/native-advance
```

Xem README của repo [fg-sdk-native-advance](https://github.com/Funtap-Global/fg-sdk-native-advance).

## 6. Cập nhật SDK

```bash
cd extensions/fgsdk
git fetch --depth 1 origin tag <version-mới>
git checkout <version-mới>
```

Mở lại Cocos Creator rồi build lại.

## Báo lỗi

Mỗi lần build, SDK sinh file `*_BUILD_INFO.txt` trong thư mục build. **Gửi kèm file này** khi báo lỗi.
