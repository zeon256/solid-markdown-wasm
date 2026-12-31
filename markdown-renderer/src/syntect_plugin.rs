//! Adapter for the Syntect syntax highlighter plugin.

use comrak::adapters::{SyntaxHighlightMeta, SyntaxHighlighterAdapter};
use comrak::html;
use mini_moka::unsync::Cache;
use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fmt::{self, Write};
use std::marker::PhantomData;
use syntect::Error;
use syntect::easy::HighlightLines;
use syntect::highlighting::{Color, ThemeSet};
use syntect::html::{
    ClassStyle, ClassedHTMLGenerator, IncludeBackground, append_highlighted_html_for_styled_line,
};
use syntect::parsing::{SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;

/// Strategy for highlighting code - either cached or uncached.
pub trait HighlightStrategy: Send + Sync {
    fn highlight(
        theme: Option<&String>,
        theme_set: &ThemeSet,
        syntax_set: &SyntaxSet,
        code: &str,
        syntax: &SyntaxReference,
    ) -> Result<String, Error>;
}

/// Uncached highlighting strategy - computes highlighting every time.
#[cfg(test)]
#[derive(Debug)]
pub struct Uncached;

/// Cached highlighting strategy - uses an LRU cache to memoize results.
#[derive(Debug)]
pub struct Cached;

fn do_highlight(
    theme: Option<&String>,
    theme_set: &ThemeSet,
    syntax_set: &SyntaxSet,
    code: &str,
    syntax: &SyntaxReference,
) -> Result<String, Error> {
    match theme {
        Some(theme_name) => {
            let theme = &theme_set.themes[theme_name];
            let mut highlighter = HighlightLines::new(syntax, theme);
            let bg = theme.settings.background.unwrap_or(Color::WHITE);

            let mut output = String::new();
            for line in LinesWithEndings::from(code) {
                let regions = highlighter.highlight_line(line, syntax_set)?;
                append_highlighted_html_for_styled_line(
                    &regions[..],
                    IncludeBackground::IfDifferent(bg),
                    &mut output,
                )?;
            }
            Ok(output)
        }
        None => {
            let mut html_generator =
                ClassedHTMLGenerator::new_with_class_style(syntax, syntax_set, ClassStyle::Spaced);
            for line in LinesWithEndings::from(code) {
                html_generator.parse_html_for_line_which_includes_newline(line)?;
            }
            Ok(html_generator.finalize())
        }
    }
}

fn write_escaped_text(output: &mut dyn Write, text: &str) -> Result<(), fmt::Error> {
    for c in text.chars() {
        match c {
            '&' => output.write_str("&amp;")?,
            '<' => output.write_str("&lt;")?,
            '>' => output.write_str("&gt;")?,
            _ => output.write_char(c)?,
        }
    }

    Ok(())
}

#[cfg(test)]
impl HighlightStrategy for Uncached {
    fn highlight(
        theme: Option<&String>,
        theme_set: &ThemeSet,
        syntax_set: &SyntaxSet,
        code: &str,
        syntax: &SyntaxReference,
    ) -> Result<String, Error> {
        // ignore mermaid, just return as is
        if syntax.name == "mermaid" {
            return Ok(code.to_string());
        }

        do_highlight(theme, theme_set, syntax_set, code, syntax)
    }
}

impl HighlightStrategy for Cached {
    fn highlight(
        theme: Option<&String>,
        theme_set: &ThemeSet,
        syntax_set: &SyntaxSet,
        code: &str,
        syntax: &SyntaxReference,
    ) -> Result<String, Error> {
        thread_local! {
            static LRU: RefCell<Cache<Box<str>, String>> =
                RefCell::new(Cache::builder().max_capacity(1024).build());
        }

        // ignore mermaid, just return as is
        if syntax.name == "mermaid" {
            return Ok(code.to_string());
        }

        LRU.with_borrow_mut(|lru| {
            // Include theme and syntax name in cache key to avoid returning
            // cached results from different themes or syntaxes
            let theme_str = theme.map(|s| s.as_str()).unwrap_or("");
            let key = Box::<str>::from(format!("{}:{}:{}", theme_str, syntax.name, code));

            if let Some(html) = lru.get(&key) {
                return Ok(html.clone());
            }

            let result = do_highlight(theme, theme_set, syntax_set, code, syntax)?;
            lru.insert(key, result.clone());
            Ok(result)
        })
    }
}

#[derive(Debug)]
/// Generic Syntect syntax highlighter plugin parameterized by caching strategy.
pub struct SyntectAdapter<S: HighlightStrategy> {
    theme: Option<String>,
    syntax_set: &'static SyntaxSet,
    theme_set: &'static ThemeSet,
    _strategy: PhantomData<S>,
}

/// Type alias for the cached adapter (used in production).
pub type SyntectAdapterCached = SyntectAdapter<Cached>;

/// Type alias for the uncached adapter (used for generating ground truth in tests).
#[cfg(test)]
pub type SyntectAdapterUncached = SyntectAdapter<Uncached>;

impl<S: HighlightStrategy> SyntectAdapter<S> {
    fn highlight_html(&self, code: &str, syntax: &SyntaxReference) -> Result<String, Error> {
        S::highlight(
            self.theme.as_ref(),
            self.theme_set,
            self.syntax_set,
            code,
            syntax,
        )
    }
}

impl<S: HighlightStrategy + Send + Sync> SyntaxHighlighterAdapter for SyntectAdapter<S> {
    fn write_highlighted(
        &self,
        output: &mut dyn Write,
        highlight: &SyntaxHighlightMeta<'_>,
    ) -> fmt::Result {
        let code = highlight.code;
        let fallback_syntax = "Plain Text";

        let (lang_label, lang) = match highlight.lang {
            "" => ("Code", fallback_syntax),
            lang => (lang, lang),
        };

        // Write a hidden span with data-lang attribute for JavaScript to pick up
        // This survives HTML sanitization unlike script tags
        output.write_str("<span class=\"code-lang-data\" data-lang=\"")?;
        // HTML-escape the lang label for safety in attribute context
        for c in lang_label.chars() {
            match c {
                '"' => output.write_str("&quot;")?,
                '&' => output.write_str("&amp;")?,
                '<' => output.write_str("&lt;")?,
                '>' => output.write_str("&gt;")?,
                _ => output.write_char(c)?,
            }
        }
        output.write_str("\" hidden></span>")?;

        if lang == fallback_syntax || lang == "mermaid" {
            return write_escaped_text(output, code);
        }

        let syntax = self
            .syntax_set
            .find_syntax_by_token(lang)
            .unwrap_or_else(|| {
                self.syntax_set
                    .find_syntax_by_first_line(code)
                    .unwrap_or_else(|| self.syntax_set.find_syntax_plain_text())
            });

        match self.highlight_html(code, syntax) {
            Ok(highlighted_code) => output.write_str(&highlighted_code),
            Err(_) => write_escaped_text(output, code),
        }
    }

    fn write_pre_tag(
        &self,
        output: &mut dyn Write,
        _highlight: &SyntaxHighlightMeta<'_>,
        mut attributes: BTreeMap<&str, Cow<'_, str>>,
    ) -> fmt::Result {
        // The wrapper (header + pre) is the block that occupies the fence's source
        // lines, so it carries the sourcepos instead of the inner <pre>.
        output.write_str(r#"<div class="code-block-wrapper""#)?;

        if let Some(sourcepos) = attributes.remove("data-sourcepos") {
            // Sourcepos is `L:C-L:C`; digits, ':' and '-' need no escaping.
            write!(output, r#" data-sourcepos="{sourcepos}""#)?;
        }

        output.write_str(concat!(
            r#">"#,
            r#"<div class="code-block-header">"#,
            r#"<span class="code-block-language">Code</span>"#,
            r#"</div>"#,
        ))?;

        match &self.theme {
            Some(theme) => {
                let theme = &self.theme_set.themes[theme];
                let colour = theme.settings.background.unwrap_or(Color::WHITE);

                let style = format!(
                    "background-color:#{:02x}{:02x}{:02x};",
                    colour.r, colour.g, colour.b
                );

                attributes
                    .entry("style")
                    .or_default()
                    .to_mut()
                    .insert_str(0, &style);
                html::write_opening_tag(output, "pre", attributes)
            }
            None => html::write_opening_tag(output, "pre", [("class", "syntax-highlighting")]),
        }
    }

    fn write_code_tag(
        &self,
        output: &mut dyn Write,
        _highlight: &SyntaxHighlightMeta<'_>,
        attributes: BTreeMap<&str, Cow<'_, str>>,
    ) -> fmt::Result {
        html::write_opening_tag(output, "code", attributes)
    }
}

#[derive(Debug)]
/// A builder for [`SyntectAdapter`].
///
/// Allows customization of `Theme`, [`ThemeSet`], and [`SyntaxSet`].
pub struct SyntectAdapterBuilder<S: HighlightStrategy> {
    theme: Option<String>,
    syntax_set: Option<&'static SyntaxSet>,
    theme_set: Option<&'static ThemeSet>,
    _strategy: PhantomData<S>,
}

/// Type alias for the cached adapter builder.
pub type SyntectAdapterCachedBuilder = SyntectAdapterBuilder<Cached>;

/// Type alias for the uncached adapter builder.
#[cfg(test)]
pub type SyntectAdapterUncachedBuilder = SyntectAdapterBuilder<Uncached>;

impl<S: HighlightStrategy> Default for SyntectAdapterBuilder<S> {
    fn default() -> Self {
        SyntectAdapterBuilder {
            theme: Some("InspiredGitHub".into()),
            syntax_set: None,
            theme_set: None,
            _strategy: PhantomData,
        }
    }
}

impl<S: HighlightStrategy> SyntectAdapterBuilder<S> {
    /// Create a new empty [`SyntectAdapterBuilder`].
    pub fn new() -> Self {
        Default::default()
    }

    /// Set the theme.
    pub fn theme(mut self, s: &str) -> Self {
        self.theme.replace(s.into());
        self
    }

    /// Set the syntax set.
    pub fn syntax_set(mut self, s: &'static SyntaxSet) -> Self {
        self.syntax_set.replace(s);
        self
    }

    /// Set the theme set.
    pub fn theme_set(mut self, s: &'static ThemeSet) -> Self {
        self.theme_set.replace(s);
        self
    }

    /// Builds the [`SyntectAdapter`]. Default values:
    /// - `theme`: `InspiredGitHub`
    /// - `syntax_set`: [`SyntaxSet::load_defaults_newlines()`]
    /// - `theme_set`: [`ThemeSet::load_defaults()`]
    pub fn build(self) -> SyntectAdapter<S> {
        SyntectAdapter {
            theme: self.theme,
            syntax_set: self
                .syntax_set
                .unwrap_or_else(|| Box::leak(Box::new(SyntaxSet::load_defaults_newlines()))),
            theme_set: self
                .theme_set
                .unwrap_or_else(|| Box::leak(Box::new(ThemeSet::load_defaults()))),
            _strategy: PhantomData,
        }
    }
}
