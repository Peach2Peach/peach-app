import { useEffect } from "react";
import { StyleProp, StyleSheet, TextStyle, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { PeachText } from "./PeachText";

const ROLL_MS = 600;
const DIGITS = 10;
const DIGIT_COLUMN = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9";
const FALLBACK_LINE_HEIGHT_RATIO = 1.3;
const DEFAULT_FONT_SIZE = 14;
// Every digit gets the same width, so a column doesn't change size while it
// rolls. Baloo 2 supports this (OpenType `tnum`).
const tabularNums: TextStyle = { fontVariant: ["tabular-nums"] };

function RollingDigit({
  digit,
  lineHeight,
  style,
}: {
  digit: number;
  lineHeight: number;
  style: StyleProp<TextStyle>;
}) {
  const position = useSharedValue(digit);
  useEffect(() => {
    position.value = withTiming(digit, {
      duration: ROLL_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [digit, position]);

  const columnStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -position.value * lineHeight }],
  }));

  return (
    <View style={{ height: lineHeight, overflow: "hidden" }}>
      {/* sized explicitly: otherwise the column shrinks to the window's
          height, keeping only its first line */}
      <Animated.View style={[{ height: lineHeight * DIGITS }, columnStyle]}>
        <PeachText
          style={[
            style,
            tabularNums,
            { lineHeight, height: lineHeight * DIGITS },
          ]}
        >
          {DIGIT_COLUMN}
        </PeachText>
      </Animated.View>
    </View>
  );
}

/**
 * Shows `value` (an already formatted number, like "51 234.50") and, when it
 * changes, rolls each digit from its old value to its new one. Characters are
 * matched from the right, so units stay units when the number gains a digit.
 */
export function RollingNumber({
  value,
  style,
}: {
  value: string;
  style?: StyleProp<TextStyle>;
}) {
  const flat = StyleSheet.flatten(style) ?? {};
  const lineHeight =
    flat.lineHeight ??
    (flat.fontSize ?? DEFAULT_FONT_SIZE) * FALLBACK_LINE_HEIGHT_RATIO;
  const chars = value.split("");

  return (
    <View
      style={{ flexDirection: "row" }}
      accessible
      accessibilityRole="text"
      accessibilityLabel={value}
    >
      {chars.map((char, i) => {
        const fromRight = chars.length - i;
        const isDigit = char >= "0" && char <= "9";
        return isDigit ? (
          <RollingDigit
            key={`${fromRight}-digit`}
            digit={Number(char)}
            lineHeight={lineHeight}
            style={style}
          />
        ) : (
          <PeachText
            key={`${fromRight}-${char}`}
            style={[style, { lineHeight }]}
          >
            {/* a plain space can collapse on its own, keep it non-breaking */}
            {char === " " ? " " : char}
          </PeachText>
        );
      })}
    </View>
  );
}
