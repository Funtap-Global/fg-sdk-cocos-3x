//
//  FGBridge.h — Glue Objective-C++ nối FGSDK iOS vào kênh string Cocos (JsbBridgeWrapper).
//
//  ⚠️ KHÔNG build trong repo này. File scaffold giao hàng — copy vào project native iOS của
//     Cocos Creator (thư mục `native/engine/ios/...`) nơi có sẵn Cocos engine cung cấp
//     `JsbBridgeWrapper` (kênh string tương đương JsbBridge Android).
//
//  Protocol JSON GIỮ Y HỆT FGBridgeCore.kt / FGBridgeAndroid:
//     JS→native : namespace "fgsdk", chuỗi { m, args, cb? }
//     native→JS : dispatchEventToScript(@"fgsdk", json) với { e:"ret"|... }
//
//  Đã wire vào native iOS impl (FGSDKIOS) — mirror FGBridgeCore.kt 100%.
//

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface FGBridge : NSObject

/// Gọi 1 lần khi app khởi động (AppDelegate didFinishLaunching, sau khi engine sẵn sàng).
+ (void)install;

/// Emit 1 chuỗi JSON event về script Cocos (namespace "fgsdk"). Dùng nội bộ + FGSDKIOS gọi.
+ (void)emit:(NSString *)json;

/// Xử lý deeplink (Universal Link / custom scheme) — nối vào FGSDKIOS ở Phase 11.
+ (void)handleOpenURL:(NSURL *)url;

@end

NS_ASSUME_NONNULL_END
