import { useIsFocused } from "@react-navigation/native";
import { ReactNode, useState } from "react";
import { View } from "react-native";
import Animated, {
  SharedValue,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import tw from "../styles/tailwind";

const NUMBER_OF_DOTS = 38;
const NUMBER_OF_CRYSTALS = 23;
const CRYSTAL_SCALE = 2;
const NUMBER_OF_LARGE_CRYSTALS = 12;
const LARGE_CRYSTAL_SCALE = 4;
// always fully opaque: transparent white disappears on the light theme's beige
const SNOW_COLOR = "#FFFFFF";
const CRYSTAL_STROKE = 1.6;

const createFlake = (scale = 1) => ({
  x: Math.random(),
  startY: Math.random(),
  size: (3 + Math.random() * 5) * scale,
  speed: 20 + Math.random() * 30, // px per second
  sway: 5 + Math.random() * 15,
  phase: Math.random() * Math.PI * 2,
});
type Flake = ReturnType<typeof createFlake>;

const DOTS = Array.from({ length: NUMBER_OF_DOTS }, () => createFlake());
// ordered from small to large, so that larger crystals are drawn in front
const CRYSTALS = [
  ...Array.from({ length: NUMBER_OF_CRYSTALS }, () =>
    createFlake(CRYSTAL_SCALE),
  ),
  ...Array.from({ length: NUMBER_OF_LARGE_CRYSTALS }, () =>
    createFlake(LARGE_CRYSTAL_SCALE),
  ),
];

/** One arm of the crystal, pointing up from the center: a stem with two pairs
 *  of side branches. Each entry is a line from one point to another. */
const CRYSTAL_ARM = [
  [0, 0, 0, -11],
  [0, -4, -3, -7],
  [0, -4, 3, -7],
  [0, -7.5, -2.2, -9.7],
  [0, -7.5, 2.2, -9.7],
];
const NUMBER_OF_ARMS = 6;
/** The arm repeated around the center, for a viewBox of -12 to 12. */
const CRYSTAL_PATH = Array.from({ length: NUMBER_OF_ARMS }, (_, arm) => {
  const angle = (arm * 2 * Math.PI) / NUMBER_OF_ARMS;
  const rotate = (x: number, y: number) =>
    [
      x * Math.cos(angle) - y * Math.sin(angle),
      x * Math.sin(angle) + y * Math.cos(angle),
    ]
      .map((n) => n.toFixed(2))
      .join(" ");
  return CRYSTAL_ARM.map(
    ([x1, y1, x2, y2]) => `M${rotate(x1, y1)}L${rotate(x2, y2)}`,
  ).join("");
}).join("");

/** 1 December to 6 January */
const isSnowSeason = (date = new Date()) =>
  date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);

/** Seasonal background decoration: fills its parent and ignores touches. */
export function Snowfall() {
  const isFocused = useIsFocused();
  const reduceMotion = useReducedMotion();
  if (!isFocused || reduceMotion || !isSnowSeason()) return null;
  return <Snow />;
}

function Snow() {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const time = useSharedValue(0);
  useFrameCallback(({ timeSinceFirstFrame }) => {
    time.value = timeSinceFirstFrame / 1000;
  });

  return (
    <View
      pointerEvents="none"
      style={tw`absolute inset-0 overflow-hidden`}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
    >
      {height > 0 && (
        <>
          {DOTS.map((flake, i) => (
            <FallingFlake key={i} {...{ flake, time, width, height }}>
              <View
                style={[
                  tw`flex-1 rounded-full`,
                  { backgroundColor: SNOW_COLOR },
                ]}
              />
            </FallingFlake>
          ))}
          {/* rendered after the dots, so they are always in front of them */}
          {CRYSTALS.map((flake, i) => (
            <FallingFlake key={i} {...{ flake, time, width, height }}>
              <Svg width="100%" height="100%" viewBox="-12 -12 24 24">
                <Path
                  d={CRYSTAL_PATH}
                  stroke={SNOW_COLOR}
                  strokeWidth={CRYSTAL_STROKE}
                  strokeLinecap="round"
                />
              </Svg>
            </FallingFlake>
          ))}
        </>
      )}
    </View>
  );
}

type FallingFlakeProps = {
  flake: Flake;
  time: SharedValue<number>;
  width: number;
  height: number;
  children: ReactNode;
};
function FallingFlake({
  flake,
  time,
  width,
  height,
  children,
}: FallingFlakeProps) {
  const { x, startY, size, speed, sway, phase } = flake;
  const animatedStyle = useAnimatedStyle(() => {
    const travel = height + size;
    return {
      transform: [
        { translateX: x * width + Math.sin(time.value + phase) * sway },
        {
          translateY: ((startY * travel + time.value * speed) % travel) - size,
        },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        tw`absolute top-0 left-0`,
        { width: size, height: size },
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}
