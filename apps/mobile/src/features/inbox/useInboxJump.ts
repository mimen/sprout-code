import { useRef, useState } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  useWindowDimensions,
} from "react-native";

import { useBarOverlap } from "../../components/ui/useBarInset";

/** From where the reply box starts to the end of the screen, and one line of what is over it. */
const COVERED = 142;

/** Whether a place on the page is still below what is on screen, and the way down to it. */
export function useInboxJump() {
  const ref = useRef<ScrollViewInstance>(null);
  const bar = useBarOverlap();
  const { height } = useWindowDimensions();
  // UIKit starts the page a bar's height above zero.
  const offset = useRef(-bar);
  const place = useRef<{ readonly top: number; readonly seenAt: number } | null>(null);
  const [below, setBelow] = useState(false);
  const look = () => {
    if (place.current) setBelow(place.current.seenAt > offset.current + height - COVERED);
  };
  const scrollTo = (top: number) => ref.current?.scrollTo({ y: top - bar - 12, animated: true });
  return {
    ref,
    below,
    scrollTo,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = nativeEvent.contentOffset.y;
      look();
    },
    /** Where it is, as laid out. It counts as seen once `lead` of it is on screen. */
    setPlace: (top: number, lead = 0) => {
      place.current = { top, seenAt: top + lead };
      look();
    },
    show: () => {
      if (place.current) scrollTo(place.current.top);
    },
  };
}
