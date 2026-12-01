//
//  FGBridge.mm — glue MỎNG nối FGBridgeCoreIOS vào kênh string của Cocos iOS (JsbBridgeWrapper).
//
//  ⚠️ Từ bản có Flutter: toàn bộ dispatch ~45 method + wiring event đã chuyển sang
//     `FGSDK/bridge/FGBridgeCoreIOS.{h,mm}` (engine-agnostic, mirror FGBridgeCore.kt) để
//     dùng chung cho Cocos lẫn Flutter. File này CHỈ còn nối kênh — hành vi Cocos KHÔNG đổi.
//
//  ⚠️ KHÔNG build trong repo này. File giao hàng — copy vào project native iOS của Cocos Creator
//     (thư mục `native/engine/ios/...`) nơi có sẵn:
//       - Cocos engine → `JsbBridgeWrapper` (kênh string; đường dẫn header có thể lệch theo version
//         engine, VD "cocos/platform/ios/JsbBridgeWrapper.h" — chỉnh khi tích hợp).
//       - FGSDK iOS    → FGSDKIOS + FGBridgeCoreIOS.
//
//  Protocol (y hệt FGBridgeCore):
//    JS→native : addScriptEventListener:@"fgsdk" → FGBridgeCoreIOS.handle(json) { m, args, cb? }
//    native→JS : dispatchEventToScript:@"fgsdk" arg1:json
//

#import "FGBridge.h"
#import "FGSDKIOS.h"
#import "bridge/FGBridgeCoreIOS.h"

// Cocos engine header — chỉ tồn tại trong project Cocos (xem ghi chú đầu file).
#import "JsbBridgeWrapper.h"

@implementation FGBridge

+ (void)install {
    static BOOL installed = NO;
    if (installed) return;
    installed = YES;

    // 1) Khởi tạo SDK (mirror FGBridgeAndroid gọi FGSDK.init).
    [FGSDKIOS initSDK];

    // 2) native → JS: lõi bridge đẩy chuỗi JSON event ra kênh script.
    FGBridgeCoreIOS.emit = ^(NSString *json) { [FGBridge emit:json]; };

    // 3) JS → native: nghe namespace "fgsdk" trên kênh string.
    JsbBridgeWrapper *w = [JsbBridgeWrapper sharedInstance];
    [w addScriptEventListener:@"fgsdk" listener:^(NSString *arg1) {
        [FGBridgeCoreIOS handle:arg1];
    }];

    // 4) Đăng ký forward mọi public event/callback → emit.
    [FGBridgeCoreIOS start];
}

+ (void)emit:(NSString *)json {
    if (!json) return;
    JsbBridgeWrapper *w = [JsbBridgeWrapper sharedInstance];
    [w dispatchEventToScript:@"fgsdk" arg1:json];
}

+ (void)handleOpenURL:(NSURL *)url {
    [FGSDKIOS handleOpenURL:url]; // mirror FGBridgeAndroid.onNewIntent
}

@end
