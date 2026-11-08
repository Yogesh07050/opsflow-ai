import { Composition } from "remotion";

import { Showcase, TOTAL_FRAMES } from "./Showcase";
import { VIDEO } from "./theme";

export function RemotionRoot() {
  return (
    <Composition
      id="Showcase"
      component={Showcase}
      durationInFrames={TOTAL_FRAMES}
      fps={VIDEO.fps}
      width={VIDEO.width}
      height={VIDEO.height}
    />
  );
}
