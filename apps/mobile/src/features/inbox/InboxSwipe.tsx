import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  FORK_INBOX_SWIPE_ARRIVE,
  FORK_INBOX_SWIPE_EDGE,
  FORK_INBOX_SWIPE_SECONDS,
  FORK_INBOX_SWIPE_START,
  forkInboxSwipeEnd,
  forkInboxSwipeOffset,
  type ForkInboxSwipeWay,
} from "@t3tools/client-runtime/state/fork-inbox-swipe";
import {
  createContext,
  type ReactNode,
  use,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Platform, View, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, {
  type AnimatedStyle,
  ReduceMotion,
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { ContentBackSwipeOff } from "../../native/ContentBackSwipeOff";
import { warmForkInboxItem } from "../../state/fork-inbox-list";

const MOVE = { duration: FORK_INBOX_SWIPE_SECONDS * 1_000, reduceMotion: ReduceMotion.System };

interface Swipe {
  readonly gesture: ReturnType<typeof Gesture.Pan>;
  readonly style: AnimatedStyle<ViewStyle>;
  readonly width: SharedValue<number>;
}
const InboxSwipeContext = createContext<Swipe | null>(null);

/**
 * Turns the page of an item to the one before or after it, under the finger. One page moves, and the
 * next one is only read while it does, so a slow phone draws one item at a time.
 */
export function InboxSwipe(props: {
  /** The entry on the page. When it changes, the new one comes in from where it was pulled. */
  readonly id: string;
  readonly previous: ForkInboxEntry | undefined;
  readonly next: ForkInboxEntry | undefined;
  readonly onOpen: (entry: ForkInboxEntry) => void;
  readonly children: ReactNode;
}) {
  const { id, previous, next } = props;
  const keyboard = useKeyboardState((state) => state.isVisible);
  const x = useSharedValue(0);
  const opacity = useSharedValue(1);
  const width = useSharedValue(0);
  const start = useSharedValue(0);
  /** The page is on its way out, and the finger has nothing to move until the next one is in. */
  const leaving = useSharedValue(false);
  const room = useSharedValue({ next: false, previous: false, open: false });
  const arriving = useRef<ForkInboxSwipeWay | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the gesture runs on the UI thread and reads what lies on each side from there
  useLayoutEffect(() => {
    room.set({ next: next !== undefined, previous: previous !== undefined, open: !keyboard });
  }, [room, next, previous, keyboard]);

  const arrive = useEffectEvent(() => {
    const way = arriving.current;
    if (!way) return;
    arriving.current = null;
    leaving.set(false);
    x.set((way === "next" ? 1 : -1) * width.get() * FORK_INBOX_SWIPE_ARRIVE);
    opacity.set(0);
    x.set(withTiming(0, MOVE));
    opacity.set(withTiming(1, MOVE));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- brings the page in once React has drawn the next item on it
  useLayoutEffect(() => {
    arrive();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each item that opens
  }, [id]);

  const warm = useEffectEvent(() => {
    for (const entry of [next, previous]) if (entry) warmForkInboxItem(entry);
  });
  const open = useEffectEvent((way: ForkInboxSwipeWay) => {
    const entry = way === "next" ? next : previous;
    if (entry) {
      arriving.current = way;
      props.onOpen(entry);
      return;
    }
    // It closed while the page was on its way.
    leaving.set(false);
    x.set(withTiming(0, MOVE));
  });

  const [gesture] = useState(() =>
    Gesture.Pan()
      .enabled(Platform.OS === "ios")
      .maxPointers(1)
      .activeOffsetX([-FORK_INBOX_SWIPE_START, FORK_INBOX_SWIPE_START])
      .failOffsetY([-FORK_INBOX_SWIPE_START, FORK_INBOX_SWIPE_START])
      .hitSlop({ left: -FORK_INBOX_SWIPE_EDGE })
      .onTouchesDown((_event, manager) => {
        if (leaving.get() || !room.get().open) manager.fail();
      })
      .onStart((event) => {
        start.set(event.translationX - x.get());
        runOnJS(warm)();
      })
      .onUpdate((event) => {
        const { next, previous } = room.get();
        x.set(
          forkInboxSwipeOffset(event.translationX - start.get(), {
            width: width.get(),
            next,
            previous,
          }),
        );
      })
      .onEnd((event, finished) => {
        const { next, previous } = room.get();
        const way = finished
          ? forkInboxSwipeEnd(event.translationX - start.get(), event.velocityX, {
              width: width.get(),
              next,
              previous,
            })
          : null;
        if (!way) {
          x.set(withTiming(0, MOVE));
          return;
        }
        leaving.set(true);
        x.set(
          withTiming(way === "next" ? -width.get() : width.get(), MOVE, () => {
            runOnJS(open)(way);
          }),
        );
      }),
  );
  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: x.get() }],
  }));
  return <InboxSwipeContext value={{ gesture, style, width }}>{props.children}</InboxSwipeContext>;
}

/** What moves under the finger: everything below the bar. On a page with no neighbors, nothing. */
export function InboxSwipedPage({ children }: { readonly children: ReactNode }) {
  const swipe = use(InboxSwipeContext);
  if (!swipe) return children;
  return (
    <Animated.View
      className="flex-1"
      style={swipe.style}
      onLayout={({ nativeEvent }) => swipe.width.set(nativeEvent.layout.width)}
    >
      <ContentBackSwipeOff />
      {children}
    </Animated.View>
  );
}

/** Where a swipe can begin. The reply box and what is pinned above it are left out. */
export function InboxSwipeArea({ children }: { readonly children: ReactNode }) {
  const swipe = use(InboxSwipeContext);
  if (!swipe) return children;
  return (
    <GestureDetector gesture={swipe.gesture}>
      <View className="flex-1" collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
}
