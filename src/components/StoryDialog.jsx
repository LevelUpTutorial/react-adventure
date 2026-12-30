/* Narrative & Tutorial modal dialog. Renders trusted static story/tutorial HTML strings. */
import PropTypes from 'prop-types';

export default function StoryDialog({ title, content, buttonLabel = 'Continue', onClose }) {
  return (
    <div className="rpg-modal-backdrop">
      <div className="rpg-modal story-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="rpg-modal-header story-header">
          <h3 className="rpg-modal-title">{title}</h3>
        </div>
        <div className="rpg-modal-body story-body">
          {content.filter(Boolean).map((paragraph, index) => (
            <p
              className="story-paragraph"
              key={index}
              dangerouslySetInnerHTML={{ __html: paragraph }}
            />
          ))}
        </div>
        <div className="rpg-modal-footer">
          <button type="button" className="rpg-btn rpg-btn-primary" onClick={onClose}>
            {buttonLabel || 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}

StoryDialog.propTypes = {
  title: PropTypes.string.isRequired,
  content: PropTypes.arrayOf(PropTypes.string).isRequired,
  buttonLabel: PropTypes.string,
  onClose: PropTypes.func.isRequired,
};
