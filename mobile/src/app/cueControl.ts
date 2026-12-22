import AsyncStorage from "@react-native-async-storage/async-storage";
import { session } from "../game/session";
const key = "cuemaster.directCue";
let changed = false;
void AsyncStorage.getItem(key)
  .then((value) => {
    if (!changed && value === "off") {
      session.directCue = false;
      session.notify();
    }
  })
  .catch(() => {});
export function setDirectCue(enabled: boolean) {
  changed = true;
  session.directCue = enabled;
  session.notify();
  void AsyncStorage.setItem(key, enabled ? "on" : "off").catch(() => {});
}
