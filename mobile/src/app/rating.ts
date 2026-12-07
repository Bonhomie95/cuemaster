import AsyncStorage from "@react-native-async-storage/async-storage";
import * as StoreReview from "expo-store-review";

/**
 * After the third win on this phone, ask once for a store rating: a happy moment, after the
 * fanfare, never in the middle of a rack. The store decides whether its sheet actually shows.
 */
export async function afterWin() {
  try {
    const wins = Number((await AsyncStorage.getItem("cm.wins")) || 0) + 1;
    await AsyncStorage.setItem("cm.wins", String(wins));
    if (wins !== 3 || !(await StoreReview.isAvailableAsync())) return;
    await new Promise((r) => setTimeout(r, 2500));
    await StoreReview.requestReview();
  } catch {}
}
