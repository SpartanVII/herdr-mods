# image-paste

A herdr-app mod: Ctrl+V with an image on the clipboard saves it as a PNG and pastes its quoted path
into the focused terminal, so agents can read it. Text and copied files paste as before.

- Images go to `%LOCALAPPDATA%\herdr-image-paste\clipboard\` (removed after 7 days).
- After an image paste, the clipboard holds the quoted path instead of the image.

## Install

```bash
cargo build --release
M=~/.config/herdr-app/mods/image-paste
mkdir -p $M && cp mod/main.js mod/mod.json target/release/herdr-image-paste.exe $M/
herdr-app check $M
```

Then in `~/.config/herdr-app/keys.json`, section `terminal`, set
`"ctrl-v": "image-paste.paste"` (the app default is `"terminal.paste_image"`), and start the
listener once (it reopens on its own on every start):

```bash
herdr-app do mod.open --name image-paste
```

The listener is a hidden 2x2 px window. If Ctrl+V ever does nothing, run that command again.

The listener is kept per layout: switching layouts closes it, and it only reopens in the layouts
where it was opened. In a layout without it, Ctrl+V fails with
`unknown command 'image-paste.paste'`. Run the `mod.open` command above once in each layout you
use.

Derived from the `paste` crate of
[jeg-herdr-toolkit](https://github.com/Jorgeescribanogarcia/jeg-herdr-toolkit) (MIT).
