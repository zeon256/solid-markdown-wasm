//! Renders math to SVG with Typst, in place of comrak's default markup.

use std::borrow::Cow;
use std::fmt::{self, Display, Write};
use std::path::PathBuf;
use std::sync::LazyLock;

use comrak::html::{Context, write_opening_tag};
use comrak::nodes::{Node, NodeMath};
use typst::diag::{FileError, FileResult};
use typst::foundations::{Binding, Bytes, Datetime, Module, Scope};
use typst::layout::PagedDocument;
use typst::syntax::{FileId, Source, SyntaxKind, SyntaxNode, parse};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_svg::svg_frame;

/// Renders `$...$`, `$$...$$` and `` $`...`$ ``.
pub fn render_math(context: &mut Context, node: Node<'_>, math: &NodeMath) -> fmt::Result {
    match render_math_to_svg(&math.literal, math.display_math) {
        Ok(svg) => {
            let (tag, class) = if math.display_math {
                ("div", "math-display text-center block my-4")
            } else {
                ("span", "math-inline inline-block align-middle")
            };

            write!(context, "<{tag} class=\"{class}\">{svg}</{tag}>")
        }
        Err(error) => {
            let tag = if math.dollar_math { "span" } else { "code" };
            let style = if math.display_math {
                "display"
            } else {
                "inline"
            };

            let mut attributes: Vec<(&str, Cow<str>)> = vec![
                ("data-math-style", style.into()),
                ("class", "math-error".into()),
                ("title", format!("Typst error: {error}").into()),
            ];
            attributes.extend(sourcepos_attribute(context, node));

            write_opening_tag(context, tag, attributes)?;
            context.escape(&math.literal)?;
            write!(context, "</{tag}>")
        }
    }
}

/// Renders ```` ```math ```` code blocks.
pub fn render_math_code_block(context: &mut Context, node: Node<'_>, literal: &str) -> fmt::Result {
    let sourcepos = sourcepos_attribute(context, node);

    context.cr()?;

    match render_math_to_svg(literal, true) {
        Ok(svg) => {
            let class = ("class", "math-code-block text-center block my-4".into());

            write_opening_tag(context, "div", [class].into_iter().chain(sourcepos))?;
            context.write_str(&svg)?;
            context.write_str("</div>")?;
        }
        Err(error) => {
            write_opening_tag(context, "pre", sourcepos)?;
            write_opening_tag(
                context,
                "code",
                [
                    ("class", "language-math math-error"),
                    ("title", &format!("Typst error: {error}")),
                ],
            )?;
            context.escape(literal)?;
            context.write_str("</code></pre>")?;
        }
    }

    context.lf()
}

fn sourcepos_attribute(
    context: &Context,
    node: Node<'_>,
) -> Option<(&'static str, Cow<'static, str>)> {
    context
        .options
        .render
        .sourcepos
        .then(|| ("data-sourcepos", node.data().sourcepos.to_string().into()))
}

fn render_math_to_svg(math: &str, display: bool) -> Result<String, TypstMathError> {
    // Typst sets math as a display equation when it is padded inside the dollars.
    let (size, padding) = if display { ("16pt", " ") } else { ("14pt", "") };
    let equation = format!("${padding}{math}{padding}$");

    if !is_plain_equation(&equation) {
        return Err(TypstMathError::Code);
    }

    let world = MathWorld {
        source: Source::detached(format!(
            r#"
#set page(width: auto, height: auto, margin: 0pt)
#set text(font: "New Computer Modern Math", size: {size})

{equation}
"#
        )),
    };

    let document = typst::compile::<PagedDocument>(&world)
        .output
        .map_err(|_| TypstMathError::Invalid)?;
    let page = document.pages.first().ok_or(TypstMathError::Invalid)?;

    Ok(svg_frame(&page.frame)
        .replace("fill=\"#000000\"", "fill=\"currentColor\"")
        .replace("stroke=\"#000000\"", "stroke=\"currentColor\"")
        .replace("<svg", "<svg style=\"display: block; margin: 0 auto;\""))
}

/// Whether `source` is a single equation without embedded code. Typst code can loop
/// forever and feed raw data to its file parsers, so formulas must not run any.
fn is_plain_equation(source: &str) -> bool {
    // `#` is the only way to enter code from math. Math functions also need it for
    // plain values, as in `mat(delim: #none, ..)`.
    fn has_code(node: &SyntaxNode) -> bool {
        let children = node.children().as_slice();

        children.iter().enumerate().any(|(index, child)| {
            let is_code = child.kind() == SyntaxKind::Hash
                && !children
                    .get(index + 1)
                    .is_some_and(|value| is_literal(value.kind()));

            is_code || has_code(child)
        })
    }

    fn is_literal(kind: SyntaxKind) -> bool {
        matches!(
            kind,
            SyntaxKind::None
                | SyntaxKind::Auto
                | SyntaxKind::Bool
                | SyntaxKind::Int
                | SyntaxKind::Float
                | SyntaxKind::Numeric
                | SyntaxKind::Str
        )
    }

    // A `$` inside the formula would end the equation and continue as markup.
    let root = parse(source);
    matches!(root.children().as_slice(), [node] if node.kind() == SyntaxKind::Equation)
        && !has_code(&root)
}

#[derive(Debug)]
enum TypstMathError {
    Code,
    Invalid,
}

impl Display for TypstMathError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Code => "code is not allowed in math",
            Self::Invalid => "TypstMathError",
        })
    }
}

static FONTS: LazyLock<Vec<Font>> = LazyLock::new(|| {
    let font = include_bytes!("../fonts/NewCMMath-Regular.otf");
    Font::iter(Bytes::new(font)).collect()
});

static FONT_BOOK: LazyLock<LazyHash<FontBook>> =
    LazyLock::new(|| LazyHash::new(FontBook::from_fonts(FONTS.iter())));

static LIBRARY: LazyLock<LazyHash<Library>> = LazyLock::new(|| {
    let mut library = Library::default();
    // Math can name `std` without a `#`, and reach every Typst function through it.
    library.std = Binding::detached(Module::new("std", Scope::new()));
    LazyHash::new(library)
});

/// A Typst environment with a single source, one math font and no file access.
struct MathWorld {
    source: Source,
}

impl World for MathWorld {
    fn library(&self) -> &LazyHash<Library> {
        &LIBRARY
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &FONT_BOOK
    }

    fn main(&self) -> FileId {
        self.source.id()
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.source.id() {
            Ok(self.source.clone())
        } else {
            Err(FileError::NotFound(PathBuf::new()))
        }
    }

    fn file(&self, _id: FileId) -> FileResult<Bytes> {
        Err(FileError::NotFound(PathBuf::new()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        FONTS.get(index).cloned()
    }

    fn today(&self, _offset: Option<i64>) -> Option<Datetime> {
        None
    }
}

#[cfg(test)]
mod test {
    use comrak::options::Plugins;

    use crate::markdown_to_html;

    fn render(markdown: &str) -> String {
        markdown_to_html(markdown, &Plugins::default())
    }

    /// Replaces the SVG, which is Typst's output rather than ours.
    fn render_without_svg(markdown: &str) -> String {
        let svg = regex::Regex::new(r"(?s)<svg.*?</svg>\n").unwrap();
        svg.replace_all(&render(markdown), "SVG").into_owned()
    }

    #[test]
    fn renders_every_math_syntax_to_svg() {
        for (markdown, expected) in [
            (
                "$x^2$",
                "<p data-sourcepos=\"1:1-1:5\"><span class=\"math-inline inline-block align-middle\">SVG</span></p>\n",
            ),
            (
                "$`x^2`$",
                "<p data-sourcepos=\"1:1-1:7\"><span class=\"math-inline inline-block align-middle\">SVG</span></p>\n",
            ),
            (
                "$$x^2$$",
                "<p data-sourcepos=\"1:1-1:7\"><div class=\"math-display text-center block my-4\">SVG</div></p>\n",
            ),
            (
                "$$\nx^2\n$$",
                "<p data-sourcepos=\"1:1-3:2\"><div class=\"math-display text-center block my-4\">SVG</div></p>\n",
            ),
            (
                "```math\nx^2\n```",
                "<div class=\"math-code-block text-center block my-4\" data-sourcepos=\"1:1-3:3\">SVG</div>\n",
            ),
            (
                "```math numbered\nx^2\n```",
                "<div class=\"math-code-block text-center block my-4\" data-sourcepos=\"1:1-3:3\">SVG</div>\n",
            ),
        ] {
            assert_eq!(render_without_svg(markdown), expected, "{markdown}");
        }
    }

    #[test]
    fn svg_follows_the_text_color() {
        let html = render("$x^2$");

        assert!(html.contains("fill=\"currentColor\""), "{html}");
        assert!(!html.contains("#000000"), "{html}");
    }

    #[test]
    fn invalid_math_falls_back_to_escaped_source() {
        for (markdown, expected) in [
            (
                "$<b>nope$",
                "<p data-sourcepos=\"1:1-1:9\"><span data-math-style=\"inline\" class=\"math-error\" title=\"Typst error: TypstMathError\" data-sourcepos=\"1:1-1:9\">&lt;b&gt;nope</span></p>\n",
            ),
            (
                "$$<b>nope$$",
                "<p data-sourcepos=\"1:1-1:11\"><span data-math-style=\"display\" class=\"math-error\" title=\"Typst error: TypstMathError\" data-sourcepos=\"1:1-1:11\">&lt;b&gt;nope</span></p>\n",
            ),
            (
                "$`<b>nope`$",
                "<p data-sourcepos=\"1:1-1:11\"><code data-math-style=\"inline\" class=\"math-error\" title=\"Typst error: TypstMathError\" data-sourcepos=\"1:1-1:11\">&lt;b&gt;nope</code></p>\n",
            ),
            (
                "```math\n<b>nope\n```",
                "<pre data-sourcepos=\"1:1-3:3\"><code class=\"language-math math-error\" title=\"Typst error: TypstMathError\">&lt;b&gt;nope\n</code></pre>\n",
            ),
        ] {
            assert_eq!(render(markdown), expected, "{markdown}");
        }
    }

    #[test]
    fn code_in_math_is_not_run() {
        for math in [
            "#text(fill: red)[x]",
            "x #for i in range(2) {}",
            "text(fill: #red, x)",
            "x #1.to-bytes()",
            "x #\"a\".len()",
            "x #(1)",
            "x # y",
            "a $ #emph[b] $ c",
            "a $ `b` $ c",
        ] {
            let html = render(&format!("```math\n{math}\n```"));

            assert!(!html.contains("<svg"), "{math}: {html}");
            assert!(
                html.contains("title=\"Typst error: code is not allowed in math\""),
                "{math}: {html}"
            );
        }

        // Without a `#`, Typst itself rejects the name.
        let html = render("```math\nstd.raw(\"x\")\n```");
        assert!(!html.contains("<svg"), "{html}");
        assert!(html.contains("math-error"), "{html}");
    }

    #[test]
    fn math_without_code_still_renders() {
        for math in [
            "text(\"a # b\") \\# \\$",
            "mat(1, 2; 3, 4) arrow.r cases(x &\"if\" y, z)",
            "x // note #1\n+ y",
            "op(\"lim\", limits: #true)_(x -> 0) x",
            "mat(delim: #none, gap: #1em, 1, 2)",
            "lr(size: #150%, [x])",
            "bold(x) + cal(A) / sqrt(2)",
        ] {
            let html = render(&format!("```math\n{math}\n```"));

            assert!(html.contains("<svg"), "{math}: {html}");
        }
    }

    #[test]
    fn other_code_blocks_are_not_math() {
        assert_eq!(
            render("```mathematica\nx^2\n```"),
            "<pre data-sourcepos=\"1:1-3:3\"><code class=\"language-mathematica\">x^2\n</code></pre>\n"
        );
    }
}
