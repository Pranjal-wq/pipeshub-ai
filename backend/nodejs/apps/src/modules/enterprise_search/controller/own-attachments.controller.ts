import { NextFunction, Response } from 'express';
import { AuthenticatedUserRequest } from '../../../libs/middlewares/types';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '../../../libs/errors/http.errors';
import { getConversationRepository } from '../../../libs/repositories/conversation';
import {
  OWN_ATTACHMENT_ROWS,
  ownAttachments,
  type OwnAttachmentChat,
  type OwnAttachmentDto,
} from '../../../libs/repositories/conversation/chat-files';

/** What the shared half of the list needs from outside the repository: who may be read, and what may be opened. */
export interface AttachmentsDeps {
  /** The chats shared with the caller that their read rules show, newest first, each with its owner. */
  sharedChats(req: AuthenticatedUserRequest): Promise<OwnAttachmentChat[]>;
  /** Of `files`, the record ids the caller may read now, by the caller's own credential. Throws when it cannot say. */
  readable(
    authorization: string,
    files: ReadonlyArray<{ recordId: string; virtualRecordId?: string }>,
  ): Promise<ReadonlySet<string>>;
}

/**
 * GET /api/v1/conversations/attachments: the files the caller attached to their own chats (`owner=mine`, the default),
 * or the chat owner's files in chats shared with them that they may open (`owner=shared`), newest first.
 */
export const listAttachments =
  (deps: AttachmentsDeps) =>
  async (
    req: AuthenticatedUserRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      const orgId = req.user?.orgId;
      if (!userId || !orgId) {
        throw new BadRequestError('User ID and Organization ID are required');
      }
      const q = req.query as {
        page?: string;
        limit?: string;
        search?: string;
        archived?: string;
        owner?: string;
      };
      const page = Math.max(1, Number(q.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(q.limit) || 20));
      const archived = q.archived === 'true' || q.archived === '1';
      const repo = getConversationRepository();

      let files: OwnAttachmentDto[];
      if (q.owner === 'shared') {
        // A chat shared on is never an archived one, so there is nothing to list.
        files = archived ? [] : await sharedFiles(req, deps, userId, orgId);
      } else {
        const { chats, rows } = await repo.listOwnAttachmentRows(orgId, userId, {
          archived,
          limit: OWN_ATTACHMENT_ROWS,
        });
        files = ownAttachments(userId, chats, rows);
      }

      const needle = q.search?.trim().toLowerCase();
      const all = files.filter(
        (a) =>
          !needle ||
          a.recordName.toLowerCase().includes(needle) ||
          a.conversationTitle.toLowerCase().includes(needle),
      );
      res.status(200).json({
        items: all
          .slice((page - 1) * limit, page * limit)
          .map(({ virtualRecordId: _internal, ...item }) => item),
        pagination: {
          page,
          limit,
          totalCount: all.length,
          totalPages: Math.max(1, Math.ceil(all.length / limit)),
        },
      });
    } catch (error) {
      next(error);
    }
  };

async function sharedFiles(
  req: AuthenticatedUserRequest,
  deps: AttachmentsDeps,
  userId: string,
  orgId: string,
): Promise<OwnAttachmentDto[]> {
  const chats = await deps.sharedChats(req);
  if (chats.length === 0) return [];
  const rows = await getConversationRepository().listAttachmentRowsIn(
    orgId,
    chats.map((c) => c.sessionId),
    OWN_ATTACHMENT_ROWS,
  );
  const candidates = ownAttachments(userId, chats, rows);
  if (candidates.length === 0) return [];
  const authorization = req.headers.authorization;
  if (!authorization) {
    throw new BadRequestError('Authorization is required');
  }
  let readable: ReadonlySet<string>;
  try {
    readable = await deps.readable(authorization, candidates);
  } catch {
    // An outage is not "no files": the list says it could not be made.
    throw new ServiceUnavailableError(
      'Shared attachments could not be checked right now. Try again.',
    );
  }
  return candidates.filter((f) => readable.has(f.recordId));
}
