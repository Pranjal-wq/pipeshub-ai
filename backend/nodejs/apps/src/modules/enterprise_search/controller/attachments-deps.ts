import type { AppConfig } from '../../tokens_manager/config/config';
import { HarnessRecordReadAccess } from '../adapters/harness-record-access';
import { sourceKey } from '../../agent-harness/projection/citation-source';
import type { CheckedSource } from '../../agent-harness/projection/citation-source';
import type { AttachmentsDeps } from './own-attachments.controller';
import { sharedChatsForAttachments } from './es_controller';

/** How long one check of what the caller may open may take. */
const READABLE_TIMEOUT_MS = 8000;

/** The attachments list's outside reads: shared chats by the list rules, and files by the record authorization. */
export const attachmentsDeps = (appConfig: AppConfig): AttachmentsDeps => {
  const access = new HarnessRecordReadAccess(() => appConfig.aiBackend);
  return {
    sharedChats: sharedChatsForAttachments,
    async readable(authorization, files) {
      const sources: CheckedSource[] = files.map((f) => ({
        kind: 'attachment',
        recordId: f.recordId,
        ...(f.virtualRecordId !== undefined && {
          virtualRecordId: f.virtualRecordId,
        }),
      }));
      const decided = await access.decide({
        authorization,
        sources,
        timeoutMs: READABLE_TIMEOUT_MS,
      });
      return new Set(
        files
          .filter((_, i) => decided.get(sourceKey(sources[i]!)) === 'readable')
          .map((f) => f.recordId),
      );
    },
  };
};
