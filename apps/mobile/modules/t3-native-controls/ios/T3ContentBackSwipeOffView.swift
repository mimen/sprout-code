import ExpoModulesCore
import UIKit

/// Fork: while this is in a window, the navigation controller around it does not start its back
/// swipe from the content, which iOS 26 added. The back swipe from the screen edge stays.
final class T3ContentBackSwipeOffView: ExpoView {
  private weak var navigation: UINavigationController?
  /// The page that turned it off last. A page leaving after another came in leaves it off.
  private static weak var holder: T3ContentBackSwipeOffView?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard #available(iOS 26.0, *) else { return }
    if window == nil {
      guard Self.holder === self else { return }
      Self.holder = nil
      navigation?.interactiveContentPopGestureRecognizer?.isEnabled = true
      navigation = nil
      return
    }
    var responder = next
    while let current = responder, !(current is UINavigationController) { responder = current.next }
    guard let found = responder as? UINavigationController else { return }
    Self.holder = self
    navigation = found
    found.interactiveContentPopGestureRecognizer?.isEnabled = false
  }
}
