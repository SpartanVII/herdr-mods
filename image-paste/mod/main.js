// Ctrl+V for images in herdr-app.
//
// keys.json binds "ctrl-v": "image-paste.paste", which is delivered to nextCommand() of a shown
// copy of this mod. That copy is a hidden 2x2 px window overlay (1 or less would mean a share of
// the whole window and block every click) (kind "window" does not dim the app,
// unlike a dialog), kept open across restarts with `keep`.
//
// Opening the mod any other way (`herdr-app do mod.open --name image-paste`) only starts that
// listener window and closes itself.
//
// On "paste":
//   text on the clipboard -> the app's own Ctrl+V (terminal.paste_image), no helper run.
//   otherwise the helper next to this file:
//     exit 0: only an image; saved as a PNG, the clipboard now holds its quoted path -> terminal.paste
//     exit 2: copied files or nothing usable -> the app's own Ctrl+V
//     else:   error notification

import { View, div } from "gpui-kit";
import { appHome, checking, closeOverlay, exec, nextCommand, notify, openOverlay, props, run } from "herdr";

const NAME = "image-paste";
const HELPER = `${appHome()}/mods/${NAME}/herdr-image-paste.exe`;

export default class ImagePaste extends View {
  init(_props, cx) {
    if (checking()) return;
    const p = props() ?? {};
    if (p.role !== "listener") {
      openOverlay({
        mod: NAME,
        props: { role: "listener" },
        kind: "window",
        key: NAME,
        keep: true,
        frame: "none",
        width: 2,
        height: 2,
        at: { x: 0, y: 0 },
      });
      if (p.overlay) closeOverlay(p.overlay);
      return;
    }
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "paste") await this.paste(cx);
      }
    });
  }

  async paste(cx) {
    const text = cx.read_from_clipboard();
    if (text !== undefined && text !== "") {
      run("terminal.paste_image");
      return;
    }
    let result;
    try {
      result = await exec(HELPER, [], { timeout: 10000 });
    } catch (e) {
      result = { code: 1, stdout: "", stderr: String(e) };
    }
    if (result.code === 0) run("terminal.paste");
    else if (result.code === 2) run("terminal.paste_image");
    else notify({ title: "Image paste failed", body: result.stderr.trim() || `exit code ${result.code}`, level: "error" });
  }

  render() {
    return div().size_full();
  }
}
