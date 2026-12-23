/* Formats total run time (ms) as HH:MM:SS. */
import PropTypes from 'prop-types';

function formatPlaytime(milliseconds) {
  const totalSeconds = Math.floor((milliseconds || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function PlaytimeDisplay({ playtime }) {
  return <span className="playtime-badge">⏱ {formatPlaytime(playtime)}</span>;
}

PlaytimeDisplay.propTypes = {
  playtime: PropTypes.number.isRequired,
};
