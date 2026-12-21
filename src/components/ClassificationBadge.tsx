import React from 'react';
import type { CoachClassification } from '../lib/chess/types';
import { CLASSIFICATION_STYLE } from '../lib/coach/classificationStyle';

interface ClassificationBadgeProps {
  cls: CoachClassification;
  /** Diameter in px */
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Round, Chess.com-style move grade badge (teal !!, blue !, green star, yellow ?!, red ??, ...).
 * Pure SVG so it stays crisp at any size and matches the badges drawn on the board canvas.
 */
export const ClassificationBadge: React.FC<ClassificationBadgeProps> = ({
  cls,
  size = 20,
  className,
  title,
}) => {
  const style = CLASSIFICATION_STYLE[cls];
  const fg = style.onColor;

  let glyph: React.ReactNode;
  switch (style.glyph) {
    case 'star':
      glyph = (
        <path
          d="M12 5.2l1.9 4.1 4.5.5-3.3 3.1.9 4.4L12 14.9l-4 2.4.9-4.4-3.3-3.1 4.5-.5z"
          fill={fg}
        />
      );
      break;
    case 'check':
      glyph = (
        <path
          d="M7 12.6l3.2 3.2L17 8.6"
          fill="none"
          stroke={fg}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
      break;
    case 'cross':
      glyph = (
        <path
          d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6"
          fill="none"
          stroke={fg}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      );
      break;
    case 'book':
      glyph = (
        <path
          d="M12 8.2v8.6M12 8.2c-1.3-1-3.2-1.2-5-.6v8.4c1.8-.6 3.7-.4 5 .6 1.3-1 3.2-1.2 5-.6V7.6c-1.8-.6-3.7-.4-5 .6z"
          fill="none"
          stroke={fg}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
      break;
    default:
      glyph = (
        <text
          x="12"
          y="12.4"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={style.symbol.length > 1 ? 11.5 : 14}
          fontWeight={800}
          fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
          fill={fg}
        >
          {style.symbol}
        </text>
      );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role="img"
      aria-label={title ?? style.label}
      className={className}
    >
      <title>{title ?? style.label}</title>
      <circle cx="12" cy="12" r="11" fill={style.color} />
      {glyph}
    </svg>
  );
};
