import * as stylex from "@stylexjs/stylex";
import type { Component } from "solid-js";
import { color } from "../tokens.stylex";

const styles = stylex.create({
  // A 1px line; `::before` widens the area that can be grabbed.
  separator: {
    position: "relative",
    zIndex: 1,
    backgroundColor: {
      default: color.border,
      ":hover": color.focus,
      ":active": color.focus,
      ":focus-visible": color.focus,
    },
    boxShadow: {
      default: "none",
      ":hover": `0 0 0 1px ${color.focus}`,
      ":active": `0 0 0 1px ${color.focus}`,
      ":focus-visible": `0 0 0 1px ${color.focus}`,
    },
    outline: "none",
    cursor: "col-resize",
    touchAction: "none",
    userSelect: "none",
    "::before": {
      content: "''",
      position: "absolute",
      insetBlock: 0,
      insetInline: -4,
    },
  },
});

interface ResizerProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Change per arrow key press. */
  step: number;
  /** Restored by a double click. */
  defaultValue: number;
  /** The value that would put the separator's left edge at `clientX`. */
  valueAt: (clientX: number) => number;
  /** Called with a value within `min` and `max`. */
  onResize: (value: number) => void;
  xstyle?: stylex.StyleXStyles;
}

/** Vertical separator that resizes its neighbours by pointer or keyboard. */
export const Resizer: Component<ResizerProps> = (props) => {
  // Where the separator was grabbed, so it doesn't jump to the pointer.
  let grabOffset = 0;

  const resize = (value: number) =>
    props.onResize(Math.min(props.max, Math.max(props.min, value)));

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft") {
      resize(props.value - props.step);
    } else if (event.key === "ArrowRight") {
      resize(props.value + props.step);
    } else if (event.key === "Home") {
      resize(props.min);
    } else if (event.key === "End") {
      resize(props.max);
    } else {
      return;
    }

    event.preventDefault();
  };

  return (
    <div
      // A focusable separator is a widget; `<hr>` is only the static kind.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="separator"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabindex={0}
      aria-label={props.label}
      aria-orientation="vertical"
      aria-valuenow={Math.round(props.value)}
      aria-valuemin={props.min}
      aria-valuemax={props.max}
      {...stylex.attrs(styles.separator, props.xstyle)}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }

        const separator = event.currentTarget;

        grabOffset = event.clientX - separator.getBoundingClientRect().left;
        // Keeps the drag alive over Monaco and the preview's iframes.
        separator.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          resize(props.valueAt(event.clientX - grabOffset));
        }
      }}
      onDblClick={() => resize(props.defaultValue)}
      onKeyDown={handleKeyDown}
    />
  );
};
