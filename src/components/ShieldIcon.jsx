/* Crisp inline SVG heraldic shield icons for unified HP+Shield bars,
 * identically styled blue armor status badges, and the Counter button. */
import PropTypes from 'prop-types';

export default function ShieldIcon({ className = '', variant = 'blue' }) {
  if (variant === 'classic') {
    return (
      <svg
        className={`shield-svg shield-svg-classic ${className}`.trim()}
        viewBox="0 0 20 22"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M10 1.4L2.4 4.3v5.4c0 5 3.2 9.4 7.6 10.9 4.4-1.5 7.6-5.9 7.6-10.9V4.3L10 1.4z"
          fill="#e2e8f0"
          stroke="#94a3b8"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M10 3.1v15.6c-3.4-1.3-5.8-4.8-5.8-8.9V5.4L10 3.1z"
          fill="#ef4444"
        />
        <path
          d="M10 3.1v15.6c3.4-1.3 5.8-4.8 5.8-8.9V5.4L10 3.1z"
          fill="#f8fafc"
          fillOpacity="0.92"
        />
      </svg>
    );
  }

  return (
    <svg
      className={`shield-svg shield-svg-blue ${className}`.trim()}
      viewBox="0 0 20 22"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M10 1.4L2.4 4.3v5.4c0 5 3.2 9.4 7.6 10.9 4.4-1.5 7.6-5.9 7.6-10.9V4.3L10 1.4z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M10 3.3v15.1c-3.1-1.2-5.4-4.5-5.4-8.5V5.5L10 3.3z"
        fill="currentColor"
        fillOpacity="0.72"
      />
    </svg>
  );
}

ShieldIcon.propTypes = {
  className: PropTypes.string,
  variant: PropTypes.oneOf(['blue', 'classic']),
};
