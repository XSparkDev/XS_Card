#import <RCTAppDelegate.h>
#import <UIKit/UIKit.h>
#import <Expo/Expo.h>

@interface AppDelegate : EXAppDelegateWrapper

#if DEBUG && TARGET_OS_SIMULATOR
// React Native reads application.delegate.window; without it the app crashes.
@property (nonatomic, strong) UIWindow *window;
#endif

@end
