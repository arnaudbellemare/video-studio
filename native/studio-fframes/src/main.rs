// studio-fframes: renders video-studio's fframes templates from a JSON props file.
//
//   studio-fframes --props props.json --media DIR render -o video.mp4
//   studio-fframes --props props.json --media DIR --json frame 120,300 -o stills/
//
// Every fframes CLI command works (render, frame, strip, inspect, timeline, svg). Shaders
// run on the Skia GPU backend (Metal on macOS, Vulkan elsewhere). Without a GPU, or with
// STUDIO_FFRAMES_BACKEND=cpu, frames are drawn on the CPU and shader layers are left out
// (the SVG gradient under them shows instead).
mod film;

use film::{Film, Format, Props};
use fframes::cli::{self, Cli, clap};
use fframes::{EncoderOptions, MediaDirectory, MediaProvider, RenderOptions, StaticMediaProvider, include_media_dir};
use fframes_skia_renderer::{SkiaFFramesRenderer, SkiaPipelineConfig};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

include_media_dir!(pub struct Fonts, "media");

/// Given before the command (`--props p.json --media DIR render`).
#[derive(Debug, clap::Args)]
struct Args {
    /// The film's props (written by the studio's template plan).
    #[arg(long)]
    props: PathBuf,
    /// Folder holding the props' media files (the logo).
    #[arg(long)]
    media: PathBuf,
}

/// A plain file name inside the media folder; anything with a path in it is refused.
fn media_path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.contains(['/', '\\']) || name.starts_with('.') {
        return Err(format!("media name {name:?} must be a plain file name"));
    }
    Ok(dir.join(name))
}

/// The logo as fframes can draw it (PNG or JPEG) and its aspect ratio. An SVG logo is
/// rasterized here, with every external reference refused (only embedded data: images load).
fn prepare_logo(dir: &Path, name: &str) -> Result<(String, f32), String> {
    let path = media_path(dir, name)?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" => {
            let size = imagesize::size(&path).map_err(|e| format!("logo {name}: {e}"))?;
            Ok((name.to_owned(), size.width as f32 / size.height.max(1) as f32))
        }
        "svg" => {
            let data = std::fs::read(&path).map_err(|e| format!("logo {name}: {e}"))?;
            let mut options = resvg::usvg::Options::default();
            options.image_href_resolver.resolve_string = Box::new(|_, _| None);
            options.fontdb_mut().load_system_fonts();
            let tree = resvg::usvg::Tree::from_data(&data, &options).map_err(|e| format!("logo {name} is not a valid SVG: {e}"))?;
            let size = tree.size();
            let scale = 1024.0 / size.width().max(size.height());
            let (w, h) = ((size.width() * scale).ceil() as u32, (size.height() * scale).ceil() as u32);
            let mut pixmap = resvg::tiny_skia::Pixmap::new(w.max(1), h.max(1)).ok_or("logo is too large")?;
            resvg::render(&tree, resvg::tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
            let raster = format!("{}-raster.png", path.file_stem().and_then(|s| s.to_str()).unwrap_or("logo"));
            pixmap.save_png(dir.join(&raster)).map_err(|e| format!("logo {name}: {e}"))?;
            Ok((raster, size.width() / size.height().max(1e-3)))
        }
        _ => Err(format!("logo {name} must be PNG, JPEG or SVG")),
    }
}

fn run_film<'m, const W: usize, const H: usize>(args: Cli<Args>, props: &Props, logo: Option<(String, f32)>, media: &'m dyn MediaProvider<'m>) -> ExitCode {
    let film = Film::<W, H>::new(props, logo);
    let options = RenderOptions {
        media: Some(media),
        video_encoder_options: EncoderOptions {
            preferred_encoder: Some("libx264"),
            codec_params: Some(&[("crf", "16"), ("preset", "medium"), ("tune", "animation")]),
            ..Default::default()
        },
        ..Default::default()
    };
    let runner = cli::new(&film, options).args(args);
    if std::env::var("STUDIO_FFRAMES_BACKEND").as_deref() == Ok("cpu") {
        return runner.run();
    }
    let config = SkiaPipelineConfig::default();
    #[cfg(target_os = "macos")]
    let gpu = fframes_skia_renderer::metal::SkiaMetalCtx::new(W, H);
    #[cfg(not(target_os = "macos"))]
    let gpu = fframes_skia_renderer::vulkan::SkiaVulkanCtx::new(W, H);
    match gpu {
        Ok(gpu) => {
            #[cfg(target_os = "macos")]
            let backend = SkiaFFramesRenderer::new_metal(&gpu, config);
            #[cfg(not(target_os = "macos"))]
            let backend = SkiaFFramesRenderer::new_vulkan(&gpu, config);
            match backend {
                Ok(backend) => runner.backend(backend).run(),
                Err(error) => {
                    eprintln!("studio-fframes: Skia renderer unavailable ({error:?}); drawing on the CPU without shader layers");
                    runner.run()
                }
            }
        }
        Err(error) => {
            eprintln!("studio-fframes: no GPU context ({error:?}); drawing on the CPU without shader layers");
            runner.run()
        }
    }
}

fn main() -> ExitCode {
    let args = cli::parse::<Args>();
    let props: Props = match std::fs::read(&args.app.props).map_err(|e| e.to_string()).and_then(|bytes| serde_json::from_slice(&bytes).map_err(|e| e.to_string())) {
        Ok(props) => props,
        Err(error) => {
            eprintln!("studio-fframes: cannot read props {}: {error}", args.app.props.display());
            return ExitCode::from(2);
        }
    };
    if let Err(error) = props.check() {
        eprintln!("studio-fframes: invalid props: {error}");
        return ExitCode::from(2);
    }
    let logo = match props.logo.as_deref().map(|name| prepare_logo(&args.app.media, name)).transpose() {
        Ok(logo) => logo,
        Err(error) => {
            eprintln!("studio-fframes: {error}");
            return ExitCode::from(2);
        }
    };
    let fonts = match Fonts::prepare() {
        Ok(fonts) => fonts,
        Err(error) => {
            eprintln!("studio-fframes: fonts: {error:?}");
            return ExitCode::FAILURE;
        }
    };
    let folder = match MediaDirectory::read_folder(&args.app.media) {
        Ok(folder) => folder,
        Err(error) => {
            eprintln!("studio-fframes: media folder {}: {error:?}", args.app.media.display());
            return ExitCode::from(2);
        }
    };
    let dynamic = match folder.process_media_source() {
        Ok(dynamic) => dynamic,
        Err(error) => {
            eprintln!("studio-fframes: media: {error:?}");
            return ExitCode::from(2);
        }
    };
    let media = fframes::CombinedMediaProvider::from([&fonts as &dyn MediaProvider, &dynamic]);
    match props.format {
        Format::Landscape => run_film::<1920, 1080>(args, &props, logo, &media),
        Format::Portrait => run_film::<1080, 1920>(args, &props, logo, &media),
        Format::Square => run_film::<1080, 1080>(args, &props, logo, &media),
    }
}
