import type { CSSProperties } from "react";

type WipeProps = {
  text: string;
  /** 0 to 1: how much of the text is filled. Ignored when `once` is set. */
  progress?: number;
  /** Play the fill once when the text appears, like a line being sung. */
  once?: boolean;
  delay?: number;
  duration?: number;
  /** Keep to one line and cut long text with an ellipsis. */
  truncate?: boolean;
  className?: string;
};

/**
 * Karaoke lyric lettering: outlined words that fill with yellow from the left. Driven by
 * `progress` it doubles as the progress bar for the song that's playing.
 */
export function Wipe({
  text,
  progress = 0,
  once,
  delay = 0,
  duration = 1.8,
  truncate,
  className,
}: WipeProps) {
  const variables: Record<string, string | number> = once
    ? { "--wipe-delay": `${delay}s`, "--wipe-duration": `${duration}s` }
    : { "--wipe": Math.min(1, Math.max(0, progress)) };
  const style = variables as CSSProperties;

  const classes = ["lyric", "wipe", once && "wipe-once", truncate && "wipe-truncate", className]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes} style={style}>
      <span>{text}</span>
      <span className="wipe-fill" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}
