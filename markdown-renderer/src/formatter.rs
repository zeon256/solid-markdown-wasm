//! comrak's HTML formatter, with our own output for math and code blocks.

use std::fmt::Write;

use comrak::create_formatter;
use comrak::html::format_node_default;
use comrak::nodes::NodeValue;

use crate::math::{render_math, render_math_code_block};

create_formatter!(Formatter, {
    NodeValue::Math(ref math) => |context, node, entering| {
        if entering {
            render_math(context, node, math)?;
        }
    },
    NodeValue::CodeBlock(ref block) => |context, node, entering| {
        let language = block.info.split([' ', '\t', '\r', '\n']).next();

        if language != Some("math") {
            let children = format_node_default(context, node, entering)?;

            // The highlighter opens a wrapper before `<pre>`, but comrak gives it no
            // hook to close it.
            if entering && context.plugins.render.codefence_syntax_highlighter.is_some() {
                context.write_str("</div>\n")?;
            }

            return Ok(children);
        }

        if entering {
            render_math_code_block(context, node, &block.literal)?;
        }
    },
});
