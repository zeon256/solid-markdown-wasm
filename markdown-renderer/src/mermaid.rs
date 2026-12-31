//! Renders Mermaid diagrams to SVG with merman, in place of highlighting their source.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fmt::{self, Write};
use std::mem;
use std::sync::Mutex;

use comrak::adapters::{
    CodefenceMeta, CodefenceRendererAdapter, SyntaxHighlightMeta, SyntaxHighlighterAdapter,
};
use comrak::html::escape;
use merman::model::MermaidConfig;
use merman::svg::{LayoutOptions, SvgRenderOptions, sanitize_svg_id};
use merman::{OperationControl, Renderer};
use mini_moka::unsync::Cache;
use serde_json::{Value, json};

/// Opening of a placeholder, up to its number. The quote keeps it from matching inside
/// an attribute, where it would be escaped.
const PLACEHOLDER: &str = "<div class=\"mermaid-diagram-";
const PLACEHOLDER_END: &str = "\"></div>";

/// How to draw diagrams.
#[derive(Clone, Copy)]
pub struct MermaidOptions<'a> {
    /// Mermaid site configuration, as JSON.
    pub config: &'a str,
    /// Pixels available to diagrams that adapt to them, such as Gantt charts.
    pub width: f64,
}

/// Renders ```` ```mermaid ```` code blocks.
///
/// The sanitizer would remove the styles and arrowheads of a diagram, so only a
/// placeholder is written. [`Self::insert_diagrams`] replaces it.
pub struct MermaidRenderer<'a> {
    options: MermaidOptions<'a>,
    /// Writes the same block around a diagram as around other code.
    highlighter: &'a dyn SyntaxHighlighterAdapter,
    blocks: Mutex<Vec<String>>,
}

impl<'a> MermaidRenderer<'a> {
    pub fn new(options: MermaidOptions<'a>, highlighter: &'a dyn SyntaxHighlighterAdapter) -> Self {
        Self {
            options,
            highlighter,
            blocks: Mutex::default(),
        }
    }

    pub fn insert_diagrams(self, html: String) -> String {
        let mut blocks = self.blocks.into_inner().expect("no writer panicked");

        if blocks.is_empty() {
            return html;
        }

        let mut parts = html.split(PLACEHOLDER);
        let mut output =
            String::with_capacity(html.len() + blocks.iter().map(String::len).sum::<usize>());
        output.push_str(parts.next().unwrap_or_default());

        for part in parts {
            let placeholder = part.split_once(PLACEHOLDER_END).and_then(|(index, rest)| {
                Some((blocks.get_mut(index.parse::<usize>().ok()?)?, rest))
            });

            if let Some((block, rest)) = placeholder {
                // A document can contain copies of a placeholder. Only one is replaced,
                // or a few of them could repeat a large diagram endlessly.
                output.push_str(&mem::take(block));
                output.push_str(rest);
            } else {
                output.push_str(PLACEHOLDER);
                output.push_str(part);
            }
        }

        output
    }

    fn write_block(&self, output: &mut dyn Write, codefence: &CodefenceMeta<'_>) -> fmt::Result {
        let mut attributes: BTreeMap<&str, Cow<str>> = BTreeMap::from([
            ("data-mermaid-processed", "true".into()),
            ("data-mermaid-source", codefence.code.trim().into()),
            ("data-mermaid-status", "rendered".into()),
        ]);

        if let Some(sourcepos) = codefence.sourcepos {
            attributes.insert("data-sourcepos", sourcepos.to_string().into());
        }

        let highlight = SyntaxHighlightMeta::new(codefence.lang, codefence.meta, codefence.code);
        self.highlighter
            .write_pre_tag(output, &highlight, attributes)?;
        output.write_str("<span class=\"code-lang-data\" data-lang=\"mermaid\" hidden></span>")?;

        match render_cached(codefence.code.trim(), self.options) {
            Ok(svg) => output.write_str(&svg)?,
            Err(error) => {
                output.write_str(
                    "<div class=\"mermaid-error\"><strong>Mermaid Error:</strong><br>",
                )?;
                escape(output, &error)?;
                output.write_str("</div>")?;
            }
        }

        output.write_str("</pre></div>")
    }
}

impl CodefenceRendererAdapter for MermaidRenderer<'_> {
    fn write(&self, output: &mut dyn Write, codefence: &CodefenceMeta<'_>) -> fmt::Result {
        let mut block = String::new();
        self.write_block(&mut block, codefence)?;

        let mut blocks = self.blocks.lock().expect("no writer panicked");
        writeln!(output, "{PLACEHOLDER}{}{PLACEHOLDER_END}", blocks.len())?;
        blocks.push(block);

        Ok(())
    }
}

/// Render a diagram, or return why that is not possible.
pub fn render_cached(source: &str, options: MermaidOptions<'_>) -> Result<String, String> {
    thread_local! {
        static LRU: RefCell<Cache<Box<str>, Result<String, String>>> =
            RefCell::new(Cache::builder().max_capacity(256).build());
    }

    let MermaidOptions { config, width } = options;
    let key = Box::<str>::from(format!("{width}:{config}:{source}"));

    LRU.with_borrow_mut(|lru| {
        if let Some(result) = lru.get(&key) {
            return result.clone();
        }

        let result = render(source, options).map_err(|error| error.to_string());
        lru.insert(key, result.clone());
        result
    })
}

fn render(
    source: &str,
    MermaidOptions { config, width }: MermaidOptions<'_>,
) -> Result<String, Box<dyn std::error::Error>> {
    let mut config = serde_json::from_str(config)?;

    // Tags in labels are shown as text without this. Diagrams that have none do better
    // without it: merman puts the labels of states off-center, and draws flowcharts with
    // several times as much markup.
    if source.contains("</") {
        enable_html_labels(&mut config);
    }

    let renderer =
        host::prepare(Renderer::builder().with_site_config(MermaidConfig::from_value(config)))?;

    let mut layout = LayoutOptions::headless_svg_defaults();
    layout.container_width = width;

    // Equal diagrams can share an ID, as whatever refers to it finds the same thing.
    let id = format!("mermaid-{:016x}", hash(source));

    let request = renderer
        .default_svg_request()
        .with_layout(layout)
        .with_options(SvgRenderOptions {
            diagram_id: Some(sanitize_svg_id(&id)),
            ..Default::default()
        });

    let output = renderer.render_svg_with(source, request, OperationControl::new())?;

    Ok(output.svg().to_owned())
}

/// Allow HTML in labels, unless `config` has a preference.
fn enable_html_labels(config: &mut Value) -> Option<()> {
    config
        .as_object_mut()?
        .entry("flowchart")
        .or_insert_with(|| json!({}))
        .as_object_mut()?
        .entry("htmlLabels")
        .or_insert(true.into());

    Some(())
}

fn hash(value: &str) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    hasher.finish()
}

/// What merman needs from the browser.
#[cfg(target_arch = "wasm32")]
mod host {
    use js_sys::Date;
    use merman::model::runtime::RuntimePolicy;
    use merman::svg::{LineTextMeasurer, LineTextMetrics, TextMeasurementPolicy, TextStyle};
    use merman::{Renderer, RendererBuilder};
    use wasm_bindgen::JsCast;
    use web_sys::{OffscreenCanvas, OffscreenCanvasRenderingContext2d};

    pub fn prepare(builder: RendererBuilder) -> Result<Renderer, Box<dyn std::error::Error>> {
        let now = Date::new_0();

        // Without it, today is in 1970.
        let clock = RuntimePolicy::deterministic()
            .with_fixed_unix_millis(now.get_time() as i64)
            .try_with_fixed_local_offset_minutes(-now.get_timezone_offset() as i32)?;

        Ok(builder
            .with_text_measurement_policy(TextMeasurementPolicy::line_measurer(BrowserFonts))
            .build()?
            .with_runtime_policy(clock))
    }

    /// Measures labels with the fonts they are shown in. Estimated widths cut some off.
    struct BrowserFonts;

    thread_local! {
        static CONTEXT: Option<OffscreenCanvasRenderingContext2d> = OffscreenCanvas::new(0, 0)
            .and_then(|canvas| canvas.get_context("2d"))
            .ok()
            .flatten()
            .and_then(|context| context.dyn_into().ok());
    }

    impl LineTextMeasurer for BrowserFonts {
        fn measure_line(&self, text: &str, style: &TextStyle) -> Option<LineTextMetrics> {
            CONTEXT.with(|context| {
                let context = context.as_ref()?;

                context.set_font(&format!(
                    "{} {} {}px {}",
                    style.font_style.as_deref().unwrap_or("normal"),
                    style.font_weight.as_deref().unwrap_or("normal"),
                    style.font_size,
                    style.font_family.as_deref()?,
                ));

                let metrics = context.measure_text(text).ok()?;

                Some(LineTextMetrics::new(
                    metrics.width(),
                    metrics.font_bounding_box_ascent(),
                    metrics.font_bounding_box_descent(),
                ))
            })
        }
    }
}

/// Tests run without a browser.
#[cfg(not(target_arch = "wasm32"))]
mod host {
    use merman::{Renderer, RendererBuilder};

    pub fn prepare(builder: RendererBuilder) -> Result<Renderer, Box<dyn std::error::Error>> {
        Ok(builder.build()?)
    }
}
