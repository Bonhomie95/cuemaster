const {
  AndroidConfig: { Manifest },
  withAndroidManifest,
} = require("expo/config-plugins");

// From target SDK 36 Android ignores "landscape only" on tablets and unfolded phones, except for
// apps that say they are games.
module.exports = (config) =>
  withAndroidManifest(config, (config) => {
    Manifest.getMainApplicationOrThrow(config.modResults).$[
      "android:appCategory"
    ] = "game";
    return config;
  });
