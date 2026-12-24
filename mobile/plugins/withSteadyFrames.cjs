const {
  withMainActivity,
  withMainApplication,
} = require("expo/config-plugins");

// Two ways Android halves the game's frame rate in the middle of a shot.

// 1. Three seconds after the last touch it lowers the screen's rate for an app that has not asked
// for one, while the balls of a break are still rolling. Asking for 60 keeps it even from start to
// finish. Not the fastest rate on offer: at 120 every frame would have half the time and the phone
// would draw twice as much.
const RATE = `
    val mode = windowManager.defaultDisplay.mode
    window.attributes = window.attributes.also { attributes ->
      attributes.preferredRefreshRate = windowManager.defaultDisplay.supportedModes
        .filter { it.physicalWidth == mode.physicalWidth && it.physicalHeight == mode.physicalHeight }
        .minByOrNull { kotlin.math.abs(it.refreshRate - 60f) }?.refreshRate ?: 0f
    }`;

// 2. After one overloaded moment Android 16 and later report every frame's time a whole frame late
// ("buffer stuffing recovery") for as long as things keep moving. React Native compares that time
// with when the next frame was asked for, decides it is not due and skips every other one. A time
// that stale is replaced by the clock.
const CLOCK = `
    com.facebook.react.modules.core.ReactChoreographer.initialize(object : com.facebook.react.internal.ChoreographerProvider {
      override fun getChoreographer() = object : com.facebook.react.internal.ChoreographerProvider.Choreographer {
        private val screen = android.view.Choreographer.getInstance()
        @Volatile private var next: android.view.Choreographer.FrameCallback? = null
        private val onFrame = android.view.Choreographer.FrameCallback { frameTime ->
          val now = System.nanoTime()
          next?.doFrame(if (now - frameTime > 12_000_000) now else frameTime)
        }
        override fun postFrameCallback(callback: android.view.Choreographer.FrameCallback) {
          next = callback
          screen.postFrameCallback(onFrame)
        }
        override fun removeFrameCallback(callback: android.view.Choreographer.FrameCallback) =
          screen.removeFrameCallback(onFrame)
      }
    })`;

const after = (file, line, code, mark) => {
  if (file.contents.includes(mark)) return;
  const next = file.contents.replace(line, (found) => found + code);
  if (next === file.contents)
    throw Error("Steady frames: " + line + " not found in " + file.path);
  file.contents = next;
};
module.exports = (config) =>
  withMainApplication(
    withMainActivity(config, (config) => {
      after(
        config.modResults,
        /super\.onCreate\([^)]*\)/,
        RATE,
        "preferredRefreshRate",
      );
      return config;
    }),
    (config) => {
      after(
        config.modResults,
        /loadReactNative\(this\)/,
        CLOCK,
        "ReactChoreographer",
      );
      return config;
    },
  );
