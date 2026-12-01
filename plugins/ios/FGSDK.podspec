#
# FGSDK.podspec — source pod cho phần native iOS của Funtap Global SDK.
# Cách dùng: trong Podfile của project Cocos iOS (native/engine/ios hoặc Xcode project):
#     pod 'FGSDK', :path => 'FGSDK'   (extension tự chép pod vào ios/proj/FGSDK/ lúc Build và ghi :subspecs theo providers.ios)
# rồi `pod install`. CocoaPods tự kéo mọi dependency bên dưới.
# Bỏ mạng quảng cáo không dùng (Phase 21) — chọn subspec, mặc định = đủ cả 3:
#     pod 'FGSDK', :path => 'FGSDK', :subspecs => ['Core', 'MAX', 'AdMob']   # đủ (= không ghi :subspecs)
#     pod 'FGSDK', :path => 'FGSDK', :subspecs => ['Core', 'MAX']            # chỉ AppLovin MAX
#     pod 'FGSDK', :path => 'FGSDK', :subspecs => ['Core', 'AdMob']          # chỉ AdMob
#     pod 'FGSDK', :path => 'FGSDK', :subspecs => ['Core']                   # không mạng ads nào
#
# ⚠️ File này CHỈ gói SDK (thư mục FGSDK/). Glue bridge `bridge/FGBridge.{h,mm}` KHÔNG nằm trong
#    pod vì nó cần header `JsbBridgeWrapper.h` của engine Cocos (không phải pod) — thêm 2 file đó
#    thẳng vào native target của app (xem ../README.md §iOS).
#
Pod::Spec.new do |s|
  s.name             = 'FGSDK'
  s.version          = '1.0.0'
  s.summary          = 'Funtap Global SDK — native iOS (Objective-C++), port 1:1 từ Unity fg-sdk 4.1.0.'
  s.homepage         = 'https://funtap.vn'
  s.license          = { :type => 'Proprietary' }
  s.author           = { 'Funtap' => 'ducta@funtap.vn' }
  s.source           = { :path => '.' }

  s.platform              = :ios, '15.0'      # Firebase 12.10.0 (= Unity 4.1.0) khai minTargetSdk 15.0 — = IOS_MIN fg-build-defaults.js
  s.requires_arc          = true
  # Podfile do extension sinh có `use_frameworks!` — build static để `resources` dưới đây được chép
  # vào APP bundle (framework động thì nằm trong FGSDK.framework → mainBundle không thấy).
  s.static_framework      = true

  # ObjC++ C++17 (SDK dùng std::function / std::optional / inline variable)
  s.pod_target_xcconfig = {
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'CLANG_CXX_LIBRARY'           => 'libc++',
  }

  # Framework hệ thống
  s.frameworks = 'StoreKit', 'AppTrackingTransparency', 'AdSupport', 'Network', 'UIKit', 'Foundation', 'Security', 'AdServices', 'UserNotifications' # Security: Keychain giữ user_id (FGIdentity, 4.1.0)
  # Unity FGIOSPostProcessBuild @4.1.0 gắn vào target app: AdServices, UserNotifications, CoreTelephony (weak), -lxml2
  # (danh sách = fg-build-defaults.js; sync-sdk --check đối chiếu cả 3 podspec).
  s.weak_frameworks = 'CoreTelephony'
  s.libraries = 'xml2'

  # ── Subspec (Phase 21): mạng quảng cáo không dùng thì pod của nó không được link vào app ──────────────────────
  # Core = toàn bộ source + consent UMP (luôn kèm, QD21.6) + tracking/RC/IAP. MAX / AdMob chỉ thêm pod SDK + define
  # FGSDK_HAS_MAX / FGSDK_HAS_ADMOB (CocoaPods gộp GCC_PREPROCESSOR_DEFINITIONS của mọi subspec vào target FGSDK);
  # code bọc #if theo define đó (util/FGSDKDefines.h). Mặc định = đủ → Podfile cũ không ghi :subspecs vẫn như trước.
  # Biến block cố ý đặt `s` (che `s` gốc): tooling 3 engine, sync-sdk và app Setup đọc bản ghim bằng regex dòng
  # `s.dependency 'Pod', 'bản'`. Dependency nội bộ viết có ngoặc để các regex đó không coi nó là pod third-party.
  s.default_subspecs = 'Core', 'MAX', 'AdMob'

  s.subspec 'Core' do |s|
    s.source_files        = 'FGSDK/**/*.{h,mm}'
    s.public_header_files = 'FGSDK/**/*.h'
    # Giữ cây thư mục trong Headers/ của framework: header lõi import tương đối ("../util/X.h") — phẳng hoá thì
    # dựng module FGSDK (CLANG_ENABLE_MODULES) vỡ "file not found" (AUD-ios §3-1).
    s.header_mappings_dir = 'FGSDK'

    # Config do iosutils.ts chép vào <ios/proj>/FGSDK/config/ (fg_main_config / fg_ads_config /
    # iap_packs / GoogleService-Info.plist). SDK đọc bằng [NSBundle mainBundle] — thiếu là bỏ init im lặng.
    s.resources = 'config/*.{json,plist}'

    # Có cờ này = build qua subspec: thiếu FGSDK_HAS_MAX / _ADMOB nghĩa là KHÔNG chọn, dù header có lọt vào search path.
    s.pod_target_xcconfig = { 'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) FGSDK_PODSPEC_SUBSPECS=1' }

    # Third-party (baseline spec §17 — pin lại nếu project dùng version khác)
    s.dependency 'GoogleUserMessagingPlatform', '3.1.0'        # consent UMP §6.1 — = Unity 4.1.0
    s.dependency 'FirebaseAnalytics', '12.10.0'                # tracking §9 — = Unity 4.1.0 (Firebase iOS 12.10.0)
    s.dependency 'FirebaseRemoteConfig', '12.10.0'             # remote config §10 — = Unity 4.1.0
    # AppsFlyer GHIM đúng bản Unity (AppsFlyerDependencies.xml): để trống CocoaPods kéo 7.x — major mới, code
    # ObjC++ viết cho 6.x, và Android đã dính cặp lệch làm connector chết lặng (mất af_purchase).
    s.dependency 'AppsFlyerFramework', '6.17.8'   # tracking §9.4
    s.dependency 'PurchaseConnector', '6.17.8'    # ROI360 af_purchase §11 (StoreKit 1)
  end

  s.subspec 'MAX' do |s|
    s.dependency('FGSDK/Core')
    s.dependency 'AppLovinSDK', '13.6.0'                       # ads MAX §7 — = Unity 4.1.0
    s.pod_target_xcconfig = { 'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) FGSDK_HAS_MAX=1' }
  end

  # Kèm subspec này thì Info.plist BẮT BUỘC có GADApplicationIdentifier — GMA dừng app ngay lúc mở nếu thiếu.
  s.subspec 'AdMob' do |s|
    s.dependency('FGSDK/Core')
    s.dependency 'Google-Mobile-Ads-SDK', '~> 13.0'            # AdMob §8 — = Unity 4.1.0
    s.pod_target_xcconfig = { 'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) FGSDK_HAS_ADMOB=1' }
  end
end
