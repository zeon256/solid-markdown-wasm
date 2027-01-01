use comrak::{Arena, Options, options::Plugins, parse_document};
use std::{collections::HashMap, sync::LazyLock};
use syntect::{dumps::from_binary, highlighting::ThemeSet, parsing::SyntaxSet};
use wasm_bindgen::prelude::*;

use crate::formatter::Formatter;
use crate::mermaid::{MermaidOptions, MermaidRenderer};
use crate::syntect_plugin::{SyntectAdapterCached, SyntectAdapterCachedBuilder};

mod formatter;
mod math;
mod mermaid;
mod syntect_plugin;

#[wasm_bindgen]
pub enum Themes {
    OneTreeTreeSeven = "1337",
    OneHalfDark = "OneHalfDark",
    OneHalfLight = "OneHalfLight",
    Tomorrow = "Tomorrow",
    AgolaDark = "agola-dark",
    AsceticWhite = "ascetic-white",
    Axar = "axar",
    AyuDark = "ayu-dark",
    AyuLight = "ayu-light",
    AyuMirage = "ayu-mirage",
    Base16AtelierDuneLight = "base16-atelierdune-light",
    Base16OceanDark = "base16-ocean-dark",
    Base16OceanLight = "base16-ocean-light",
    BBEdit = "bbedit",
    Boron = "boron",
    Charcoal = "charcoal",
    CheerfullyLight = "cheerfully-light",
    ClassicModified = "classic-modified",
    Demain = "demain",
    DimmedFluid = "dimmed-fluid",
    Dracula = "dracula",
    GrayMatterDark = "gray-matter-dark",
    Green = "green",
    GruvboxDark = "gruvbox-dark",
    GruvboxLight = "gruvbox-light",
    Idle = "idle",
    InspiredGithub = "inspired-github",
    IrWhite = "ir-white",
    Kronuz = "kronuz",
    MaterialDark = "material-dark",
    MaterialLight = "material-light",
    Monokai = "monokai",
    Nord = "nord",
    NyxBold = "nyx-bold",
    OneDark = "one-dark",
    RailsBase16GreenScreenDark = "railsbase16-green-screen-dark",
    SolarizedDark = "solarized-dark",
    SolarizedLight = "solarized-light",
    SubwayMadrid = "subway-madrid",
    SubwayMoscow = "subway-moscow",
    TwoDark = "two-dark",
    VisualStudioDark = "visual-studio-dark",
    Zenburn = "zenburn",
}

const THEMES: [&str; 43] = [
    "1337",
    "OneHalfDark",
    "OneHalfLight",
    "Tomorrow",
    "agola-dark",
    "ascetic-white",
    "axar",
    "ayu-dark",
    "ayu-light",
    "ayu-mirage",
    "base16-atelierdune-light",
    "base16-ocean-dark",
    "base16-ocean-light",
    "bbedit",
    "boron",
    "charcoal",
    "cheerfully-light",
    "classic-modified",
    "demain",
    "dimmed-fluid",
    "dracula",
    "gray-matter-dark",
    "green",
    "gruvbox-dark",
    "gruvbox-light",
    "idle",
    "inspired-github",
    "ir-white",
    "kronuz",
    "material-dark",
    "material-light",
    "monokai",
    "nord",
    "nyx-bold",
    "one-dark",
    "railsbase16-green-screen-dark",
    "solarized-dark",
    "solarized-light",
    "subway-madrid",
    "subway-moscow",
    "two-dark",
    "visual-studio-dark",
    "zenburn",
];

pub static SYNTAX_SET: LazyLock<SyntaxSet> =
    LazyLock::new(|| from_binary(include_bytes!("../sublime/syntaxes/newlines.packdump")));

pub static THEME_SET: LazyLock<ThemeSet> =
    LazyLock::new(|| from_binary(include_bytes!("../sublime/themes/all.themedump")));

/// Keeps heading IDs from clashing with IDs of the host page.
const HEADING_ID_PREFIX: &str = "user-content-";

static OPTIONS: LazyLock<Options> = LazyLock::new(|| {
    let mut options = Options::default();
    options.extension.table = true;
    options.extension.tasklist = true;
    options.extension.alerts = true;
    options.extension.underline = true;
    options.extension.strikethrough = true;
    options.extension.spoiler = true;
    options.extension.superscript = true;
    options.extension.math_code = true;
    options.extension.math_dollars = true;
    options.extension.front_matter_delimiter = Some("---".into());
    options.extension.header_id_prefix = Some(HEADING_ID_PREFIX.into());
    options.render.r#unsafe = true;
    // `data-sourcepos` lets the preview map scroll positions back to source lines.
    options.render.sourcepos = true;

    options
});

static ADAPTERS: LazyLock<HashMap<&'static str, SyntectAdapterCached>> = LazyLock::new(|| {
    let mut map = HashMap::with_capacity(THEMES.len());

    for theme in THEMES.iter() {
        let adapter = SyntectAdapterCachedBuilder::new()
            .theme(theme)
            .syntax_set(&SYNTAX_SET)
            .theme_set(&THEME_SET)
            .build();
        map.insert(*theme, adapter);
    }

    map
});

static PLUGINS: LazyLock<HashMap<&'static str, Plugins<'static>>> = LazyLock::new(|| {
    let mut map = HashMap::with_capacity(THEMES.len());

    for (theme, adapter) in ADAPTERS.iter() {
        let mut plugins = Plugins::default();
        plugins.render.codefence_syntax_highlighter = Some(adapter);
        map.insert(*theme, plugins);
    }

    map
});

#[cfg(feature = "sanitize")]
static SANITIZER: LazyLock<ammonia::Builder<'static>> = LazyLock::new(|| {
    use std::collections::HashSet;

    const HEADING_TAGS: [&str; 6] = ["h1", "h2", "h3", "h4", "h5", "h6"];

    let mut builder = ammonia::Builder::default();

    // Get default tags and add iframe + SVG elements
    let mut tags = HashSet::with_capacity(100);

    // Standard HTML tags from ammonia defaults
    for tag in [
        "a",
        "abbr",
        "acronym",
        "area",
        "article",
        "aside",
        "b",
        "bdi",
        "bdo",
        "blockquote",
        "br",
        "caption",
        "center",
        "cite",
        "code",
        "col",
        "colgroup",
        "data",
        "dd",
        "del",
        "details",
        "dfn",
        "div",
        "dl",
        "dt",
        "em",
        "figcaption",
        "figure",
        "footer",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "header",
        "hgroup",
        "hr",
        "i",
        "img",
        "ins",
        "kbd",
        "li",
        "map",
        "mark",
        "menu",
        "nav",
        "ol",
        "p",
        "pre",
        "q",
        "rp",
        "rt",
        "rtc",
        "ruby",
        "s",
        "samp",
        "small",
        "span",
        "strike",
        "strong",
        "sub",
        "summary",
        "sup",
        "table",
        "tbody",
        "td",
        "tfoot",
        "th",
        "thead",
        "time",
        "tr",
        "tt",
        "u",
        "ul",
        "var",
        "wbr",
        // Additional tags for our use case
        "iframe",
        "input",
        // SVG elements
        "svg",
        "g",
        "path",
        "use",
        "defs",
        "symbol",
        "circle",
        "ellipse",
        "line",
        "polygon",
        "polyline",
        "rect",
        "text",
        "tspan",
        "clipPath",
        "mask",
        "linearGradient",
        "radialGradient",
        "stop",
        "filter",
        "feGaussianBlur",
        "feOffset",
        "feBlend",
        "feMerge",
        "feMergeNode",
        "image",
        "foreignObject",
        "title",
        "desc",
    ] {
        tags.insert(tag);
    }
    builder.tags(tags);

    // Allow necessary attributes for various elements
    let mut tag_attributes: HashMap<&str, HashSet<&str>> = HashMap::new();

    // iframe attributes
    let iframe_attrs = [
        "src",
        "width",
        "height",
        "frameborder",
        "allow",
        "allowfullscreen",
        "loading",
        "title",
        "sandbox",
        "referrerpolicy",
    ]
    .into_iter()
    .collect::<HashSet<&str>>();

    tag_attributes.insert("iframe", iframe_attrs);

    // SVG attributes - common attributes used across many SVG elements
    let svg_common_attrs = [
        "id",
        "class",
        "style",
        "transform",
        "fill",
        "fill-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-opacity",
        "stroke-dasharray",
        "stroke-dashoffset",
        "opacity",
        "clip-path",
        "clip-rule",
        "mask",
        "filter",
        "x",
        "y",
        "width",
        "height",
        "rx",
        "ry",
        "cx",
        "cy",
        "r",
        "d",
        "points",
        "x1",
        "y1",
        "x2",
        "y2",
        "href",
        "xlink:href",
        "overflow",
        "viewBox",
        "preserveAspectRatio",
        "xmlns",
        "xmlns:xlink",
        "xmlns:h5",
        "version",
        "dx",
        "dy",
        "text-anchor",
        "dominant-baseline",
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "offset",
        "stop-color",
        "stop-opacity",
        "gradientUnits",
        "gradientTransform",
        "spreadMethod",
        "fx",
        "fy",
        "stdDeviation",
        "result",
        "in",
        "in2",
        "mode",
        "requiredFeatures",
        "systemLanguage",
    ]
    .into_iter()
    .collect::<HashSet<&str>>();

    // Apply common SVG attributes to all SVG elements
    for svg_tag in [
        "svg",
        "g",
        "path",
        "use",
        "defs",
        "symbol",
        "circle",
        "ellipse",
        "line",
        "polygon",
        "polyline",
        "rect",
        "text",
        "tspan",
        "clipPath",
        "mask",
        "linearGradient",
        "radialGradient",
        "stop",
        "filter",
        "feGaussianBlur",
        "feOffset",
        "feBlend",
        "feMerge",
        "feMergeNode",
        "image",
        "foreignObject",
    ] {
        tag_attributes.insert(svg_tag, svg_common_attrs.clone());
    }

    // Input attributes (for tasklists)
    let input_attrs = ["type", "checked", "disabled"]
        .into_iter()
        .collect::<HashSet<&str>>();
    tag_attributes.insert("input", input_attrs);

    // Span attributes (for code block language labels)
    let span_attrs = ["data-lang", "hidden"]
        .into_iter()
        .collect::<HashSet<&str>>();
    tag_attributes.insert("span", span_attrs);

    // Image attributes
    let img_attrs = ["src", "alt", "title", "width", "height"]
        .into_iter()
        .collect::<HashSet<&str>>();

    tag_attributes.insert("img", img_attrs);

    // Link attributes (note: 'rel' is managed by ammonia automatically)
    let a_attrs = ["href", "title"].into_iter().collect::<HashSet<&str>>();
    tag_attributes.insert("a", a_attrs);

    // Table alignment
    let td_attrs = ["align"].into_iter().collect::<HashSet<&str>>();
    tag_attributes.insert("td", td_attrs.clone());
    tag_attributes.insert("th", td_attrs);

    let heading_attrs = ["id"].into_iter().collect::<HashSet<&str>>();
    for heading_tag in HEADING_TAGS {
        tag_attributes.insert(heading_tag, heading_attrs.clone());
    }

    builder.tag_attributes(tag_attributes);

    // Allow style and class on all elements; data-sourcepos drives scroll sync
    builder.add_generic_attributes(["style", "class", "data-sourcepos"]);

    // Allow certain URL schemes
    let url_schemes = ["https", "http", "mailto", "data"]
        .into_iter()
        .collect::<HashSet<&str>>();

    builder.url_schemes(url_schemes);

    // Raw HTML must not give a heading an ID that belongs to the host page
    builder.attribute_filter(|element, attribute, value| {
        let foreign_id = attribute == "id"
            && HEADING_TAGS.contains(&element)
            && !value.starts_with(HEADING_ID_PREFIX);

        (!foreign_id).then_some(value.into())
    });

    builder
});

#[cfg(feature = "sanitize")]
fn sanitize_html(html: String) -> String {
    SANITIZER.clean(&html).to_string()
}

#[cfg(not(feature = "sanitize"))]
fn sanitize_html(html: String) -> String {
    html
}

fn markdown_to_html(markdown: &str, plugins: &Plugins<'_>) -> String {
    let arena = Arena::new();
    let root = parse_document(&arena, markdown, &OPTIONS);
    let mut html = String::new();
    Formatter::format_document_with_plugins(root, &OPTIONS, &mut html, plugins)
        .expect("writing to a String cannot fail");

    // Typst caches every formula it compiles; drop those the last 10 renders didn't use.
    typst::comemo::evict(10);

    html
}

/// Render Markdown to HTML. Mermaid diagrams are shown as code.
#[wasm_bindgen]
pub fn render_md(markdown: &str, theme: Themes) -> String {
    sanitize_html(markdown_to_html(markdown, &PLUGINS[theme.to_str()]))
}

/// Render Markdown to HTML with its Mermaid diagrams drawn.
///
/// `mermaid_config` is a Mermaid configuration as JSON. Diagrams that adapt to the
/// space they have, such as Gantt charts, are laid out for `width` pixels.
#[wasm_bindgen]
pub fn render_md_with_diagrams(
    markdown: &str,
    theme: Themes,
    mermaid_config: &str,
    width: f64,
) -> String {
    let theme = theme.to_str();

    let options = MermaidOptions {
        config: mermaid_config,
        width,
    };

    let mermaid = MermaidRenderer::new(options, &ADAPTERS[theme]);
    let mut plugins = PLUGINS[theme].clone();
    plugins
        .render
        .codefence_renderers
        .insert("mermaid".into(), &mermaid);

    let html = sanitize_html(markdown_to_html(markdown, &plugins));
    drop(plugins);

    mermaid.insert_diagrams(html)
}

/// Draw a single Mermaid diagram. See `render_md_with_diagrams` for the options.
#[wasm_bindgen]
pub fn render_mermaid(source: &str, config: &str, width: f64) -> Result<String, JsError> {
    mermaid::render_cached(source, MermaidOptions { config, width })
        .map_err(|error| JsError::new(&error))
}

#[cfg(test)]
mod test {
    use std::{io::Write, sync::LazyLock};

    use super::*;
    use crate::syntect_plugin::{SyntectAdapterUncached, SyntectAdapterUncachedBuilder};

    /// Uncached adapters for generating deterministic ground truth test data.
    static UNCACHED_ADAPTERS: LazyLock<HashMap<&'static str, SyntectAdapterUncached>> =
        LazyLock::new(|| {
            let mut map = HashMap::with_capacity(THEMES.len());

            for theme in THEMES.iter() {
                let adapter = SyntectAdapterUncachedBuilder::new()
                    .theme(theme)
                    .syntax_set(&SYNTAX_SET)
                    .theme_set(&THEME_SET)
                    .build();
                map.insert(*theme, adapter);
            }

            map
        });

    static UNCACHED_PLUGINS: LazyLock<HashMap<&'static str, Plugins<'static>>> =
        LazyLock::new(|| {
            let mut map = HashMap::with_capacity(THEMES.len());

            for (theme, adapter) in UNCACHED_ADAPTERS.iter() {
                let mut plugins = Plugins::default();
                plugins.render.codefence_syntax_highlighter = Some(adapter);
                map.insert(*theme, plugins);
            }

            map
        });

    /// Render markdown without caching - used for generating ground truth test data.
    fn render_md_uncached(markdown: &str, theme: &str) -> String {
        markdown_to_html(markdown, &UNCACHED_PLUGINS[theme])
    }

    #[ignore = "Run manually to see all themes: cargo test print_all_themes -- --ignored"]
    #[test]
    fn print_all_themes() {
        static THEME_SET: LazyLock<ThemeSet> =
            LazyLock::new(|| from_binary(include_bytes!("../sublime/themes/all.themedump")));

        println!("Available themes:");
        for theme in THEME_SET.themes.keys() {
            println!("- `{}`", theme);
        }
    }

    #[ignore = "Run manually to see all default themes: cargo test print_default_themes -- --ignored"]
    #[test]
    fn print_default_themes() {
        let themes = ThemeSet::load_defaults();
        println!("Default themes:");
        for theme in themes.themes.keys() {
            println!("- {}", theme);
        }
    }

    #[ignore = "Run manually to see all default syntaxes: cargo test print_default_syntaxes -- --ignored"]
    #[test]
    fn print_default_syntaxes() {
        let syntaxes = SyntaxSet::load_defaults_newlines();
        println!("Default syntaxes:");
        for syntax in syntaxes.syntaxes().iter() {
            println!("- {}", syntax.name);
        }
    }

    #[ignore = "Run manually to see all syntaxes and their file extensions: cargo test print_all_syntaxes -- --ignored"]
    #[test]
    fn print_all_syntaxes() {
        let syntaxes: SyntaxSet =
            from_binary(include_bytes!("../sublime/syntaxes/newlines.packdump"));
        println!("All syntaxes:");
        for syntax in syntaxes.syntaxes().iter() {
            let extensions = syntax
                .file_extensions
                .iter()
                .map(|ext| format!("`{}`", ext))
                .collect::<Vec<String>>()
                .join(", ");
            println!("- **{}**: {}", syntax.name, extensions);
        }
    }

    #[ignore = "Run manually to regenerate ground truth: cargo test generate_ground_truth_test_data -- --ignored"]
    #[test]
    fn generate_ground_truth_test_data() {
        let md0 = include_str!("../sample-data/md0.md");
        let md1 = include_str!("../sample-data/md1.md");
        let md2 = include_str!("../sample-data/md2.md");

        use std::fs::File;
        let mut file0 = File::create("test-data/md0.html").unwrap();
        let mut file1 = File::create("test-data/md1.html").unwrap();
        let mut file2 = File::create("test-data/md2.html").unwrap();

        // Use uncached rendering for deterministic output
        let _ = file0.write(render_md_uncached(md0, "OneHalfDark").as_bytes());
        let _ = file1.write(render_md_uncached(md1, "OneHalfDark").as_bytes());
        let _ = file2.write(render_md_uncached(md2, "OneHalfDark").as_bytes());
    }

    /// Normalize SVG glyph IDs to make them deterministic for testing.
    /// SVG glyph IDs contain random hashes that differ between runs.
    fn normalize_svg_ids(html: &str) -> String {
        use std::collections::HashMap;
        let mut id_map = HashMap::new();
        let mut counter = 0;

        // Replace all glyph IDs with normalized ones
        // IDs can have variable length hex strings (typically 31-32 chars)
        let id_regex = regex::Regex::new(r#"(id|xlink:href)="(#?)g[A-F0-9]+""#).unwrap();

        id_regex
            .replace_all(html, |caps: &regex::Captures| {
                let attr = &caps[1];
                let hash = &caps[2];
                let full_id = &caps[0];

                // Extract the actual ID (without # if present)
                let id = if hash == "#" {
                    &full_id[full_id.find("#g").unwrap() + 1..full_id.len() - 1]
                } else {
                    &full_id[full_id.find("g").unwrap()..full_id.len() - 1]
                };

                let normalized = id_map.entry(id.to_string()).or_insert_with(|| {
                    let new_id = format!("gNORM{:04}", counter);
                    counter += 1;
                    new_id
                });

                format!(r#"{}="{}{}""#, attr, hash, normalized)
            })
            .to_string()
    }

    /// Test that XSS attacks are blocked when sanitize feature is enabled
    #[test]
    #[cfg(feature = "sanitize")]
    fn test_xss_protection() {
        // Test onerror XSS
        let xss_input = r#"<img src="x" onerror="alert('XSS via onerror')">"#;
        let result = render_md(xss_input, Themes::OneHalfDark);
        assert!(
            !result.contains("onerror"),
            "onerror attribute should be stripped: {}",
            result
        );
        assert!(
            !result.contains("alert"),
            "alert should be stripped: {}",
            result
        );

        // Test onclick XSS
        let xss_input2 = r#"<div onclick="alert('XSS')">Click me</div>"#;
        let result2 = render_md(xss_input2, Themes::OneHalfDark);
        assert!(
            !result2.contains("onclick"),
            "onclick attribute should be stripped: {}",
            result2
        );

        // Test javascript: URL
        let xss_input3 = r#"<a href="javascript:alert('XSS')">Click</a>"#;
        let result3 = render_md(xss_input3, Themes::OneHalfDark);
        assert!(
            !result3.contains("javascript:"),
            "javascript: URL should be stripped: {}",
            result3
        );

        // Test script tag
        let xss_input4 = r#"<script>alert('XSS')</script>"#;
        let result4 = render_md(xss_input4, Themes::OneHalfDark);
        assert!(
            !result4.contains("<script>"),
            "script tag should be stripped: {}",
            result4
        );

        // Verify iframe is still allowed
        let iframe_input = r#"<iframe src="https://www.youtube.com/embed/test" width="560" height="315"></iframe>"#;
        let result5 = render_md(iframe_input, Themes::OneHalfDark);
        assert!(
            result5.contains("<iframe"),
            "iframe should be preserved: {}",
            result5
        );
        assert!(
            result5.contains("https://www.youtube.com/embed/test"),
            "iframe src should be preserved: {}",
            result5
        );
    }

    /// Test that SVG math content is preserved when sanitize feature is enabled
    #[test]
    #[cfg(feature = "sanitize")]
    fn test_svg_math_preserved() {
        let math_markdown = r#"$$x = 3y + 2$$"#;
        let result = render_md(math_markdown, Themes::OneHalfDark);

        // SVG element should be preserved
        assert!(
            result.contains("<svg"),
            "SVG element should be preserved: {}",
            result
        );

        // SVG should have viewBox attribute
        assert!(
            result.contains("viewBox"),
            "SVG viewBox should be preserved: {}",
            result
        );

        // Path elements should be preserved (used for glyphs)
        assert!(
            result.contains("<path") || result.contains("<symbol"),
            "SVG path/symbol elements should be preserved: {}",
            result
        );

        // Use elements with xlink:href should be preserved
        assert!(
            result.contains("<use") || result.contains("xlink:href"),
            "SVG use/xlink:href should be preserved: {}",
            result
        );

        // Defs section should be preserved
        assert!(
            result.contains("<defs"),
            "SVG defs should be preserved: {}",
            result
        );
    }

    #[test]
    #[cfg(feature = "sanitize")]
    fn test_code_fences_escape_html_like_text() {
        let markdown = concat!(
            "```\n",
            "<HTA:APplication applicationname=\"System\" />\n",
            "<script>moveTo(-16906,-10134)</script>\n",
            "<sCRipT laNguAgE='vBsCRIPT'>MsgBox \"hello\"</sCRipT>\n",
            "```\n",
        );
        let result = render_md(markdown, Themes::OneHalfDark);

        assert!(
            result.contains("&lt;HTA:APplication applicationname=\"System\" /&gt;"),
            "HTA-like tag should remain escaped inside code fences: {}",
            result
        );
        assert!(
            result.contains("&lt;script&gt;moveTo(-16906,-10134)&lt;/script&gt;"),
            "script tag text should remain escaped inside code fences: {}",
            result
        );
        assert!(
            result.contains(
                "&lt;sCRipT laNguAgE='vBsCRIPT'&gt;MsgBox \"hello\"&lt;/sCRipT&gt;",
            ),
            "mixed-case script tag text should remain escaped inside code fences: {}",
            result
        );
        assert!(
            !result.contains("<script>"),
            "script tag should not survive as markup inside code fences: {}",
            result
        );
        assert!(
            !result.contains("<HTA:APplication"),
            "HTA-like tag should not survive as markup inside code fences: {}",
            result
        );
        assert!(
            !result.contains("<sCRipT"),
            "mixed-case script tag should not survive as markup inside code fences: {}",
            result
        );
        assert!(
            result.contains("</code></pre>\n</div>"),
            "code fence wrapper should remain structurally intact: {}",
            result
        );
    }

    #[test]
    #[cfg(feature = "sanitize")]
    fn test_mermaid_code_fences_escape_html_like_text() {
        let markdown = concat!(
            "```mermaid\n",
            "<script>graph TD; A-->B;</script>\n",
            "<HTA:APplication applicationname=\"Mermaid\" />\n",
            "```\n",
        );
        let result = render_md(markdown, Themes::OneHalfDark);

        assert!(
            result.contains("data-lang=\"mermaid\""),
            "mermaid code fence metadata should be preserved: {}",
            result
        );
        assert!(
            result.contains("&lt;script&gt;graph TD; A--&gt;B;&lt;/script&gt;"),
            "mermaid source should keep script text escaped: {}",
            result
        );
        assert!(
            result.contains("&lt;HTA:APplication applicationname=\"Mermaid\" /&gt;"),
            "mermaid source should keep HTA-like text escaped: {}",
            result
        );
        assert!(
            !result.contains("<script>"),
            "mermaid source should not render script tags as markup: {}",
            result
        );
        assert!(
            !result.contains("<HTA:APplication"),
            "mermaid source should not render HTA-like tags as markup: {}",
            result
        );
    }

    /// Only highlighted code blocks have a wrapper to close.
    #[test]
    fn test_unwrapped_code_does_not_close_its_parent() {
        for code in [
            "> ```math\n> frac(1\n> ```",
            "> <pre>\n> <code>x</code></pre>\n>",
        ] {
            let result = render_md(
                &format!("> [!NOTE]\n{code}\n> after\n"),
                Themes::OneHalfDark,
            );

            assert!(
                result.contains("<code"),
                "code should be rendered: {}",
                result
            );
            assert!(
                result.ends_with("after</p>\n</div>\n"),
                "text after the code should stay inside the alert: {}",
                result
            );
            assert_eq!(
                result.matches("<div").count(),
                result.matches("</div>").count(),
                "divs should be balanced: {}",
                result
            );
        }
    }

    /// Scroll sync in the component relies on block sourcepos surviving sanitization,
    /// with code fences reporting their lines on the outer wrapper.
    #[test]
    #[cfg(feature = "sanitize")]
    fn test_sourcepos_survives_sanitization() {
        let markdown = "# Title\n\n```mermaid\ngraph TD; A-->B;\n```\n\ntext\n";
        let result = render_md(markdown, Themes::OneHalfDark);

        assert!(
            result.contains(r#"<h1 id="user-content-title" data-sourcepos="1:1-1:7">"#),
            "heading sourcepos should be preserved: {}",
            result
        );
        assert!(
            result.contains(r#"<div class="code-block-wrapper" data-sourcepos="3:1-5:3">"#),
            "code fence sourcepos should be on the wrapper: {}",
            result
        );
        assert!(
            result.contains(r#"<p data-sourcepos="7:1-7:4">"#),
            "paragraph sourcepos should be preserved: {}",
            result
        );
    }

    #[test]
    fn test_headings_have_unique_ids_and_no_links() {
        let result = render_md("# Über uns\n\n## Über uns\n", Themes::OneHalfDark);

        assert_eq!(
            result,
            concat!(
                "<h1 id=\"user-content-über-uns\" data-sourcepos=\"1:1-1:11\">Über uns</h1>\n",
                "<h2 id=\"user-content-über-uns-1\" data-sourcepos=\"3:1-3:12\">Über uns</h2>\n",
            )
        );
    }

    #[test]
    #[cfg(feature = "sanitize")]
    fn test_raw_html_cannot_set_other_ids() {
        let result = render_md(
            "<a id=\"root\">a</a>\n<h2 id=\"root\">b</h2>\n<h3 id=\"user-content-c\">c</h3>\n",
            Themes::OneHalfDark,
        );

        assert!(!result.contains(r#"id="root""#), "{result}");
        assert!(result.contains(r#"<h3 id="user-content-c">"#), "{result}");
    }

    #[test]
    #[cfg_attr(feature = "sanitize", ignore = "Sanitization modifies HTML output")]
    fn test_cached_syntax_highlighting() {
        let expected_md0 = include_str!("../test-data/md0.html");
        let expected_md1 = include_str!("../test-data/md1.html");
        let expected_md2 = include_str!("../test-data/md2.html");

        let md0 = include_str!("../sample-data/md0.md");
        let md1 = include_str!("../sample-data/md1.md");
        let md2 = include_str!("../sample-data/md2.md");

        assert_eq!(
            normalize_svg_ids(expected_md0),
            normalize_svg_ids(&render_md(md0, Themes::OneHalfDark))
        );
        assert_eq!(
            normalize_svg_ids(expected_md1),
            normalize_svg_ids(&render_md(md1, Themes::OneHalfDark))
        );
        assert_eq!(
            normalize_svg_ids(expected_md2),
            normalize_svg_ids(&render_md(md2, Themes::OneHalfDark))
        );
    }

    const FLOWCHART: &str = "```mermaid\nflowchart LR\nA[Plan] --> B[Ship]\n```\n";

    fn render_with_diagrams(markdown: &str) -> String {
        render_md_with_diagrams(markdown, Themes::OneHalfDark, "{}", 800.0)
    }

    #[test]
    fn test_mermaid_diagrams_replace_their_code() {
        let result = render_with_diagrams(&format!("before\n\n{FLOWCHART}\nafter\n"));

        assert!(result.contains("<marker"), "arrowheads are kept: {result}");
        assert!(result.contains("Plan"), "labels are drawn: {result}");
        assert!(result.contains("data-sourcepos=\"3:1-6:3\""), "{result}");
        assert!(!result.contains("language-mermaid"), "{result}");
        assert!(!result.contains("mermaid-diagram-"), "{result}");
        assert_eq!(
            result.matches("<div").count(),
            result.matches("</div>").count()
        );
        assert!(result.trim_end().ends_with("after</p>"), "{result}");
    }

    #[test]
    fn test_mermaid_labels_can_contain_html() {
        for kind in [
            "flowchart LR\nA[\"<b>bold</b>\"] --> B",
            "stateDiagram-v2\n[*] --> A\nA: <b>bold</b>",
        ] {
            let result = render_with_diagrams(&format!("```mermaid\n{kind}\n```\n"));

            assert!(result.contains("<b>bold</b>"), "{result}");
        }
    }

    #[test]
    fn test_broken_mermaid_diagrams_show_an_escaped_error() {
        let result =
            render_with_diagrams("```mermaid\n<img src=x onerror=alert(1)>\n```\n");

        assert!(result.contains("mermaid-error"), "{result}");
        assert!(!result.contains("<img"), "{result}");
    }

    #[test]
    #[cfg(feature = "sanitize")]
    fn test_mermaid_placeholders_in_a_document_are_harmless() {
        let forged = "<div class=\"mermaid-diagram-0\"></div>";
        let outside = "<div class=\"mermaid-diagram-9\"></div>";
        let attribute = "<div class='<div class=\"mermaid-diagram-0\"></div>'></div>";

        let result = render_with_diagrams(&format!(
            "{attribute}\n\n{forged}\n\n{outside}\n\n{FLOWCHART}"
        ));

        assert_eq!(result.matches("<svg").count(), 1, "{result}");
        assert!(result.contains("&quot;mermaid-diagram-0&quot;"), "{result}");
        assert!(result.contains(outside), "{result}");
    }
}
