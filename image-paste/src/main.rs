//! Helper for the herdr-app `image-paste` mod.
//!
//! If the clipboard holds only an image, it is saved as a PNG, the clipboard is replaced with the
//! quoted path (so the app's paste types it) and the path is printed; exit code 0.
//! If the clipboard holds text or copied files, nothing is touched; exit code 2, and the mod falls
//! back to the app's normal Ctrl+V. Any error: exit code 1, message on stderr.
//!
//! Derived from the `paste` crate of jeg-herdr-toolkit (MIT, Jorge Escribano García).

mod text;

use std::env;
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, SystemTime};

use arboard::{Clipboard, ImageData};

type AppResult<T> = Result<T, Box<dyn std::error::Error>>;

/// Saved images older than this are removed on the next paste.
const KEEP_IMAGES: Duration = Duration::from_secs(7 * 24 * 3600);

/// Exit code meaning "not an image: use the normal paste".
const NOT_AN_IMAGE: u8 = 2;

fn main() -> ExitCode {
    match paste() {
        Ok(Some(typed)) => {
            print!("{typed}");
            ExitCode::SUCCESS
        }
        Ok(None) => ExitCode::from(NOT_AN_IMAGE),
        Err(e) => {
            eprintln!("herdr-image-paste: {e}");
            ExitCode::FAILURE
        }
    }
}

/// The text placed on the clipboard, or `None` when the clipboard is not an image alone.
fn paste() -> AppResult<Option<String>> {
    let mut clipboard = Clipboard::new()?;

    // Text wins: apps such as Excel or browsers put a picture next to the copied text.
    if clipboard.get_text().is_ok_and(|t| !t.is_empty()) {
        return Ok(None);
    }
    // Copying a file in Explorer can also put its icon on the clipboard as an image.
    if clipboard.get().file_list().is_ok_and(|f| !f.is_empty()) {
        return Ok(None);
    }
    let Ok(image) = clipboard.get_image() else {
        return Ok(None);
    };

    let typed = text::path_to_type(&save_image(&image)?);
    clipboard.set_text(typed.clone())?;
    Ok(Some(typed))
}

/// `%LOCALAPPDATA%\herdr-image-paste\clipboard` (the temp folder if that is not set).
fn images_dir() -> PathBuf {
    env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("herdr-image-paste"))
        .unwrap_or_else(|| env::temp_dir().join("herdr-image-paste"))
        .join("clipboard")
}

fn save_image(image: &ImageData) -> AppResult<PathBuf> {
    let dir = images_dir();
    fs::create_dir_all(&dir)?;
    let now = SystemTime::now();
    // Housekeeping must not stop the paste: at worst old images stay until the next time.
    let _ = text::remove_old_images(&dir, KEEP_IMAGES, now);
    let path = dir.join(text::image_name(now));
    write_png(&path, image)?;
    Ok(path)
}

fn write_png(path: &Path, image: &ImageData) -> AppResult<()> {
    let mut encoder = png::Encoder::new(BufWriter::new(File::create(path)?), image.width as u32, image.height as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header()?.write_image_data(&image.bytes)?;
    Ok(())
}
