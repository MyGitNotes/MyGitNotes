import { MessageSquare } from 'lucide-react';
import type { DocumentFeedback } from '../../../lib/pi-agent/document-feedback.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import './documents.css';

/** The person's comments on a document, as their message shows them: each passage with its comment, then the overall note. */
export function FeedbackMessage({ feedback }: { feedback: DocumentFeedback; }) {
  const { t } = useTranslation();
  const { title, comments, overall } = feedback;
  return (
    <div className='agent-document-feedback'>
      <p className='agent-document-feedback-title'>
        <MessageSquare aria-hidden='true' />
        {comments.length ? t(comments.length === 1 ? 'agentDocument.feedbackOne' : 'agentDocument.feedback', { title, count: comments.length }) : t('agentDocument.feedbackOverall', { title })}
      </p>
      {comments.map(comment => (
        <div key={comment.id}>
          {comment.quote && <p className='agent-document-quote'>{comment.quote}</p>}
          <p>{comment.text}</p>
        </div>
      ))}
      {overall && <p>{overall}</p>}
    </div>
  );
}
