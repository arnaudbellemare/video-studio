// The film: a GPU shader background under SVG scenes (intro, cards, outro), all a pure
// function of time. Props come from the studio's template plan (templates/shader-launch.ts);
// scene times are planned there, so this file only draws.
use fframes::{
    AudioMap, BreakLinesOpts, Color, FFramesContext, FontQuery, Frame, Shader, ShaderUniforms,
    Svgr, TextAlign, Video, svgr,
};
use serde::Deserialize;
use std::f32::consts::PI;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Props {
    pub format: Format,
    pub shader: ShaderProps,
    pub palette: Palette,
    pub brand: String,
    /// A file in the media folder (PNG, JPEG or SVG); None draws the brand initial.
    pub logo: Option<String>,
    pub scenes: Vec<SceneProps>,
    /// The free-trial line drawn inside the video (as the Remotion films do).
    pub watermark: Option<String>,
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Landscape,
    Portrait,
    Square,
}

#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ShaderId {
    Aurora,
    Mesh,
    Rays,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShaderProps {
    pub id: ShaderId,
    pub speed: f32,
    pub grain: f32,
}

/// Colours as #rrggbb (validated before rendering).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Palette {
    pub base: String,
    pub a: String,
    pub b: String,
    pub ink: String,
    pub accent: String,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Intro,
    Card,
    Outro,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SceneProps {
    pub kind: Kind,
    pub start: f32,
    pub seconds: f32,
    pub title: String,
    pub body: Option<String>,
    /// "01 / 03" above a card's title.
    pub kicker: Option<String>,
}

const COMMON_SKSL: &str = include_str!("shaders/common.sksl");

/// The allow-listed shader library: customers pick an id and numbers, never shader code.
pub fn shader_for(id: ShaderId) -> Shader {
    let body = match id {
        ShaderId::Aurora => include_str!("shaders/aurora.sksl"),
        ShaderId::Mesh => include_str!("shaders/mesh.sksl"),
        ShaderId::Rays => include_str!("shaders/rays.sksl"),
    };
    Shader::sksl(format!("{COMMON_SKSL}\n{body}"))
}

pub fn valid_hex(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].chars().all(|c| c.is_ascii_hexdigit())
}

impl Props {
    /// Checks what serde cannot: colours, numbers and scene times.
    pub fn check(&self) -> Result<(), String> {
        let p = &self.palette;
        for (name, value) in [("base", &p.base), ("a", &p.a), ("b", &p.b), ("ink", &p.ink), ("accent", &p.accent)] {
            if !valid_hex(value) {
                return Err(format!("palette.{name} must be #rrggbb, got {value:?}"));
            }
        }
        if !(0.0..=4.0).contains(&self.shader.speed) || !(0.0..=1.0).contains(&self.shader.grain) {
            return Err("shader.speed must be 0..4 and shader.grain 0..1".into());
        }
        if self.scenes.is_empty() {
            return Err("at least one scene".into());
        }
        let mut end = 0.0_f32;
        for (i, scene) in self.scenes.iter().enumerate() {
            if !(scene.seconds > 0.2 && scene.seconds < 60.0) || (scene.start - end).abs() > 0.001 {
                return Err(format!("scene {i} must start where the previous ends ({end}s) and last 0.2..60 s"));
            }
            end = scene.start + scene.seconds;
        }
        Ok(())
    }

    pub fn seconds(&self) -> f32 {
        self.scenes.last().map(|s| s.start + s.seconds).unwrap_or(0.0)
    }
}

const FONT: &str = "Inter 24pt";

pub struct Film<'p, const W: usize, const H: usize> {
    pub props: &'p Props,
    shader: Shader,
    base: Color,
    a: Color,
    b: Color,
    accent: Color,
    /// The logo's name in the media folder and its aspect ratio (width / height).
    logo: Option<(String, f32)>,
}

impl<'p, const W: usize, const H: usize> Film<'p, W, H> {
    pub fn new(props: &'p Props, logo: Option<(String, f32)>) -> Self {
        let p = &props.palette;
        Self {
            props,
            shader: shader_for(props.shader.id),
            base: Color::hex(&p.base),
            a: Color::hex(&p.a),
            b: Color::hex(&p.b),
            accent: Color::hex(&p.accent),
            logo,
        }
    }
}

impl<const W: usize, const H: usize> std::fmt::Debug for Film<'_, W, H> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Film").field("width", &W).field("height", &H).finish()
    }
}

/* ------------------------------ timing ------------------------------ */

fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}
fn ease_out(x: f32) -> f32 {
    1.0 - (1.0 - clamp01(x)).powi(3)
}
fn ease_in_out(x: f32) -> f32 {
    let k = clamp01(x);
    if k < 0.5 { 4.0 * k * k * k } else { 1.0 - (-2.0 * k + 2.0).powi(3) / 2.0 }
}
/// Damped spring step response (as src/takes/kit.tsx): 0 before t = 0, settling at 1.
fn spring01(t: f32, freq: f32, damping: f32) -> f32 {
    if t <= 0.0 {
        return 0.0;
    }
    let w = 2.0 * PI * freq;
    let wd = w * (1.0 - damping * damping).sqrt();
    1.0 - (-damping * w * t).exp() * ((wd * t).cos() + (damping / (1.0 - damping * damping).sqrt()) * (wd * t).sin())
}

/// Opacity of a scene `s` seconds in: in over 0.45 s, out over its last 0.35 s (the last scene holds).
fn presence(s: f32, d: f32, last: bool) -> f32 {
    let enter = ease_out(s / 0.45);
    let exit = if last { 1.0 } else { 1.0 - ease_in_out((s - (d - 0.35)) / 0.35) };
    enter.min(exit)
}

/* ------------------------------ drawing ------------------------------ */

impl<'p, const W: usize, const H: usize> Film<'p, W, H> {
    fn unit() -> f32 {
        W.min(H) as f32 / 1080.0
    }
    fn tall() -> bool {
        H as f32 / W as f32 >= 1.7
    }

    /// A ring that draws itself on (stroke-dashoffset), with tick marks appearing around it.
    fn ring<'a>(&self, cx: f32, cy: f32, r: f32, draw: f32, ticks: f32) -> Svgr<'a> {
        let u = Self::unit();
        let circumference = 2.0 * PI * r;
        let outer = r * 1.32;
        let outer_circ = 2.0 * PI * outer;
        let tick_marks: Vec<Svgr<'a>> = (0..36)
            .map(|i| {
                let k = clamp01(ticks * 36.0 - i as f32);
                let angle = i as f32 / 36.0 * 2.0 * PI - PI / 2.0;
                let (r0, r1) = (r * 1.12, r * 1.12 + 14.0 * u * k);
                svgr!(<line x1={cx + r0 * angle.cos()} y1={cy + r0 * angle.sin()} x2={cx + r1 * angle.cos()} y2={cy + r1 * angle.sin()}
                    stroke="#ffffff" stroke-opacity={0.45 * k} stroke-width={2.0 * u} stroke-linecap="round" />)
            })
            .collect();
        svgr!(
            <g>
                <circle cx={cx} cy={cy} r={r} fill="none" stroke={self.accent} stroke-width={5.0 * u} stroke-linecap="round"
                    stroke-dasharray={circumference} stroke-dashoffset={circumference * (1.0 - draw)}
                    transform={format!("rotate(-90 {cx} {cy})")} />
                <circle cx={cx} cy={cy} r={outer} fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width={1.5 * u}
                    stroke-dasharray={outer_circ} stroke-dashoffset={-outer_circ * (1.0 - clamp01(draw * 1.2 - 0.2))}
                    transform={format!("rotate(90 {cx} {cy})")} />
                {tick_marks}
            </g>
        )
    }

    /// The logo (fitted into a `size` square, scaled by `scale`) or the brand initial.
    fn mark<'a>(&'a self, ctx: &FFramesContext<'a, '_>, cx: f32, cy: f32, size: f32, scale: f32) -> Svgr<'a> {
        let transform = format!("translate({cx} {cy}) scale({})", scale.max(0.001));
        if let Some((name, aspect)) = &self.logo {
            if let Some(image) = ctx.get_image(name) {
                let (w, h) = if *aspect >= 1.0 { (size, size / aspect) } else { (size * aspect, size) };
                return svgr!(<g transform={transform}>
                    <image href={image.href()} x={-w / 2.0} y={-h / 2.0} width={w} height={h} />
                </g>);
            }
        }
        let initial: String = self.props.brand.chars().next().map(|c| c.to_uppercase().collect()).unwrap_or_default();
        svgr!(<g transform={transform}>
            <text x="0" y={size * 0.34} text-anchor="middle" font-family={FONT} font-weight="700" font-size={size} fill={self.props.palette.ink.as_str()}>
                {initial}
            </text>
        </g>)
    }

    /// Wrapped text and its line count. Lines are measured by fframes; the <text> is written
    /// here so the weight is explicit and centred lines centre on `x` (fframes offsets them
    /// from a left edge).
    fn wrapped<'a>(&'a self, frame: &mut Frame, ctx: &FFramesContext<'a, '_>, text: &str, size: usize, weight: u16, width: usize, x: usize, y: usize, center: bool, fill: &'a str) -> (Svgr<'a>, usize) {
        let opts = BreakLinesOpts {
            font: FontQuery { family: FONT, size, weight, ..Default::default() },
            width,
            line_height: 1.12,
            x,
            y,
            align: TextAlign::Left,
            fill,
            dominant_baseline: "hanging",
            text_anchor: "start",
            opacity: 1.0,
        };
        let Some(structure) = frame.text_break_lines_structure(ctx, text, opts) else { return (Svgr::empty(), 1) };
        let lines: Vec<Svgr<'a>> = structure
            .lines
            .iter()
            .map(|line| {
                let line_x = if center { x as f32 - line.width as f32 / 2.0 } else { x as f32 };
                svgr!(<tspan x={line_x} y={(y + line.dy) as f32}>{line.words.join(" ")}</tspan>)
            })
            .collect();
        let count = lines.len().max(1);
        (
            svgr!(<text font-family={FONT} font-size={size} font-weight={weight.to_string()} fill={fill} dominant-baseline="hanging">{lines}</text>),
            count,
        )
    }

    fn intro<'a>(&'a self, frame: &mut Frame, ctx: &FFramesContext<'a, '_>, scene: &'a SceneProps, s: f32, last: bool) -> Svgr<'a> {
        let (w, h, u) = (W as f32, H as f32, Self::unit());
        let (cx, cy, r) = (w / 2.0, h * 0.44, 150.0 * u);
        let ring = self.ring(cx, cy, r, ease_in_out(s / 1.2), ease_out((s - 0.3) / 1.0));
        let mark = self.mark(ctx, cx, cy, r * 1.15, spring01(s - 0.35, 2.4, 0.62));
        let name_k = ease_out((s - 0.6) / 0.6);
        let (name, _) = self.wrapped(frame, ctx, &scene.title, (72.0 * u) as usize, 700, (w * 0.8) as usize, cx as usize, (cy + r * 1.32 + 70.0 * u) as usize, true, self.props.palette.ink.as_str());
        let body = match &scene.body {
            Some(text) => self.wrapped(frame, ctx, text, (36.0 * u) as usize, 400, (w * 0.7) as usize, cx as usize, (cy + r * 1.32 + 170.0 * u) as usize, true, self.props.palette.ink.as_str()).0,
            None => Svgr::empty(),
        };
        svgr!(<g opacity={presence(s, scene.seconds, last)}>
            {ring}
            {mark}
            <g opacity={name_k} transform={format!("translate(0 {})", 30.0 * u * (1.0 - name_k))}>{name}</g>
            <g opacity={ease_out((s - 0.9) / 0.6) * 0.8}>{body}</g>
        </g>)
    }

    fn card<'a>(&'a self, frame: &mut Frame, ctx: &FFramesContext<'a, '_>, scene: &'a SceneProps, s: f32, last: bool) -> Svgr<'a> {
        let (w, h, u) = (W as f32, H as f32, Self::unit());
        let x = w * 0.09;
        let size = if Self::tall() { 92.0 } else { 104.0 } * u;
        let top = h * if Self::tall() { 0.34 } else { 0.30 };
        let ink = self.props.palette.ink.as_str();
        let (title, lines) = self.wrapped(frame, ctx, &scene.title, size as usize, 700, (w * 0.82) as usize, x as usize, top as usize, false, ink);
        let body_y = top + lines as f32 * size * 1.12 + 56.0 * u;
        let body = match &scene.body {
            Some(text) => self.wrapped(frame, ctx, text, (44.0 * u) as usize, 400, (w * 0.74) as usize, x as usize, body_y as usize, false, ink).0,
            None => Svgr::empty(),
        };
        let kicker = scene.kicker.clone().unwrap_or_default();
        let e = ease_out(s / 0.55);
        let bar = 160.0 * u * ease_out((s - 0.2) / 0.6);
        svgr!(<g opacity={presence(s, scene.seconds, last)}>
            <text x={x} y={top - 64.0 * u} font-family={FONT} font-weight="700" font-size={30.0 * u} letter-spacing={3.0 * u} fill={self.accent} opacity={e}>
                {kicker}
            </text>
            <rect x={x} y={top - 34.0 * u} width={bar.max(0.5)} height={6.0 * u} rx={3.0 * u} fill={self.accent} />
            <g opacity={e} transform={format!("translate(0 {})", 44.0 * u * (1.0 - e))}>{title}</g>
            <g opacity={ease_out((s - 0.3) / 0.6) * 0.82}>{body}</g>
        </g>)
    }

    fn outro<'a>(&'a self, frame: &mut Frame, ctx: &FFramesContext<'a, '_>, scene: &'a SceneProps, s: f32, last: bool) -> Svgr<'a> {
        let (w, h, u) = (W as f32, H as f32, Self::unit());
        let (cx, cy, r) = (w / 2.0, h * 0.34, 96.0 * u);
        let ring = self.ring(cx, cy, r, ease_in_out(s / 0.9), ease_out(s / 0.8));
        let mark = self.mark(ctx, cx, cy, r * 1.15, spring01(s - 0.1, 2.4, 0.7));
        let k = ease_out((s - 0.35) / 0.6);
        let ink = self.props.palette.ink.as_str();
        let size = 84.0 * u;
        let top = cy + r * 1.32 + 90.0 * u;
        let (title, lines) = self.wrapped(frame, ctx, &scene.title, size as usize, 700, (w * 0.8) as usize, cx as usize, top as usize, true, ink);
        let body = match &scene.body {
            Some(text) => self.wrapped(frame, ctx, text, (40.0 * u) as usize, 600, (w * 0.8) as usize, cx as usize, (top + lines as f32 * size * 1.12 + 40.0 * u) as usize, true, self.props.palette.accent.as_str()).0,
            None => Svgr::empty(),
        };
        svgr!(<g opacity={presence(s, scene.seconds, last)}>
            {ring}
            {mark}
            <g opacity={k} transform={format!("translate(0 {})", 36.0 * u * (1.0 - k))}>{title}</g>
            <g opacity={ease_out((s - 0.7) / 0.6)}>{body}</g>
        </g>)
    }

    fn watermark<'a>(&'a self) -> Svgr<'a> {
        let Some(text) = self.props.watermark.as_deref() else { return Svgr::empty() };
        let (w, h, u) = (W as f32, H as f32, Self::unit());
        let size = 22.0 * u;
        // Approximate pill width: Inter at 600 averages ~0.56 em per character.
        let pill_w = text.chars().count() as f32 * size * 0.56 + 36.0 * u;
        let pill_h = size + 20.0 * u;
        let margin = 28.0 * u;
        let (x, y) = if Self::tall() { ((w - pill_w) / 2.0, h * 0.65 + margin) } else { (w - margin - pill_w, h - margin - pill_h) };
        svgr!(<g>
            <rect x={x} y={y} width={pill_w} height={pill_h} rx={pill_h / 2.0} fill="#0c0c0e" fill-opacity="0.62" stroke="#ffffff" stroke-opacity="0.18" />
            <text x={x + pill_w / 2.0} y={y + pill_h / 2.0} text-anchor="middle" dominant-baseline="central" font-family={FONT} font-weight="700" font-size={size} fill="#ffffff" fill-opacity="0.92">
                {text}
            </text>
        </g>)
    }
}

impl<'p, const W: usize, const H: usize> Video for Film<'p, W, H> {
    const FPS: usize = 60;
    const WIDTH: usize = W;
    const HEIGHT: usize = H;

    fn duration(&self) -> fframes::Duration<'_> {
        fframes::Duration::Seconds(self.props.seconds())
    }

    // The soundtrack is mixed and mastered by the studio's sound stage and muxed afterwards.
    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }

    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let mut frame = frame;
        let t = frame.seconds();
        let background = self.shader.draw(
            &frame,
            ShaderUniforms::new()
                .color("uBase", self.base)
                .color("uColorA", self.a)
                .color("uColorB", self.b)
                .float("uSpeed", self.props.shader.speed)
                .float("uGrain", self.props.shader.grain),
        );
        let count = self.props.scenes.len();
        let mut scenes: Vec<Svgr<'a>> = Vec::new();
        for (i, scene) in self.props.scenes.iter().enumerate() {
            let s = t - scene.start;
            if s < 0.0 || s >= scene.seconds {
                continue;
            }
            let last = i + 1 == count;
            scenes.push(match scene.kind {
                Kind::Intro => self.intro(&mut frame, ctx, scene, s, last),
                Kind::Card => self.card(&mut frame, ctx, scene, s, last),
                Kind::Outro => self.outro(&mut frame, ctx, scene, s, last),
            });
        }
        let watermark = self.watermark();
        svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" viewBox={format!("0 0 {W} {H}")} width={W} height={H}>
                <defs>
                    // Drawn under the shader layer: what shows if the GPU layer is unavailable.
                    <linearGradient id="fallback" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stop-color={self.base} />
                        <stop offset="0.6" stop-color={self.a} />
                        <stop offset="1" stop-color={self.b} />
                    </linearGradient>
                    <radialGradient id="scrim" cx="0.5" cy="0.5" r="0.75">
                        <stop offset="0" stop-color="#000000" stop-opacity="0" />
                        <stop offset="1" stop-color="#000000" stop-opacity="0.38" />
                    </radialGradient>
                </defs>
                <rect x="0" y="0" width={W} height={H} fill="url(#fallback)" />
                <image href={background.href()} x="0" y="0" width={W} height={H} />
                <rect x="0" y="0" width={W} height={H} fill="url(#scrim)" />
                {scenes}
                {watermark}
            </svg>
        )
    }
}
