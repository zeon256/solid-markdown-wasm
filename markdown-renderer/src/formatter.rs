//! comrak's HTML formatter, with our own output for math, code blocks and headings.

use std::fmt::Write;

use comrak::create_formatter;
use comrak::html::format_node_default;
use comrak::nodes::{NodeHeading, NodeValue};

use crate::math::{render_math, render_math_code_block};

create_formatter!(Formatter, {
    NodeValue::Math(ref math) => |context, node, entering| {
        if entering {
            render_math(context, node, math)?;
        }
    },
    NodeValue::Heading(NodeHeading { level, .. }) => |context, node, entering| {
        if entering {
            return format_node_default(context, node, entering);
        }

        // comrak's closing step would first append an empty link to the heading,
        // which is an extra tab stop without a purpose.
        write!(context, "</h{level}>")?;
        context.lf()?;
    },
    NodeValue::CodeBlock(ref block) => |context, node, entering| {
        let language = block.info.split([' ', '\t', '\r', '\n']).next();

        if language != Some("math") {
            let children = format_node_default(context, node, entering)?;

            let plugins = &context.plugins.render;
            let has_renderer =
                language.is_some_and(|name| plugins.codefence_renderers.contains_key(name));

            // The highlighter opens a wrapper before `<pre>`, but comrak gives it no
            // hook to close it.
            if entering && !has_renderer && plugins.codefence_syntax_highlighter.is_some() {
                context.write_str("</div>\n")?;
            }

            return Ok(children);
        }

        if entering {
            render_math_code_block(context, node, &block.literal)?;
        }
    },
});
