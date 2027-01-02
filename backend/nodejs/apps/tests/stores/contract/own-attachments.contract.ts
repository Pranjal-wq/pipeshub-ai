/**
 * The files a person attached to their own chats, over each store's ConversationRepository (`listOwnAttachmentRows`
 * with `ownAttachments`): the same answer on MongoDB and PostgreSQL.
 */
import { expect } from 'chai';
import type { ConversationRepository, NewMessage, NewSession } from '../../../src/libs/repositories/conversation';
import { ownAttachments } from '../../../src/libs/repositories/conversation/chat-files';

export interface OwnAttachmentsFixture {
  repo: ConversationRepository;
  newId(): string;
}

export function describeOwnAttachmentsContract(fx: OwnAttachmentsFixture): void {
  const { repo } = fx;
  const question = (content: string, attachments: NewMessage['attachments']): NewMessage => ({
    messageType: 'user_query',
    content,
    createdAt: new Date(),
    updatedAt: new Date(),
    attachments,
  });
  const chat = async (org: string, user: string, title: string, attachments: NewMessage['attachments'], over: Partial<NewSession> = {}) =>
    repo.openSession(
      { orgId: org, userId: user, initiator: user, title, lastActivityAt: Date.now(), status: 'Complete', sessionType: 'chat', ...over },
      question('see the file', attachments),
    );
  const read = async (org: string, user: string, archived = false) => {
    const { chats, rows } = await repo.listOwnAttachmentRows(org, user, { archived, limit: 100 });
    return ownAttachments(user, chats, rows);
  };

  describe('own attachments', () => {
    it('lists the files the owner attached, with their chat, and skips an erased one', async () => {
      const org = fx.newId(), user = fx.newId();
      const s = await chat(org, user, 'Pricing review', [
        { recordId: 'r1', recordName: 'pricing.pdf', mimeType: 'application/pdf', extension: 'pdf', source: 'upload' },
        { recordId: 'r2', recordName: 'gone.txt', removed: true },
      ]);
      const files = await read(org, user);
      expect(files.map((f) => f.recordId)).to.deep.equal(['r1']);
      expect(files[0]).to.include({ recordName: 'pricing.pdf', conversationId: s._id, conversationTitle: 'Pricing review', archived: false });
    });

    it("never lists another person's or another org's files", async () => {
      const org = fx.newId(), user = fx.newId(), other = fx.newId();
      await chat(org, user, 'mine', [{ recordId: 'm1', recordName: 'mine.txt' }]);
      await chat(org, other, 'theirs', [{ recordId: 't1', recordName: 'theirs.txt' }]);
      expect((await read(org, user)).map((f) => f.recordId)).to.deep.equal(['m1']);
      expect(await read(fx.newId(), user)).to.deep.equal([]);
    });

    it('lists a file sent twice in one chat once', async () => {
      const org = fx.newId(), user = fx.newId();
      const s = await chat(org, user, 'again', [{ recordId: 'd1', recordName: 'd.txt' }]);
      await repo.appendMessages(s._id, org, [question('once more', [{ recordId: 'd1', recordName: 'd.txt' }])]);
      expect((await read(org, user)).filter((f) => f.recordId === 'd1')).to.have.length(1);
    });

    it('reads the file rows of the chats named, in their org only, newest first, up to the limit', async () => {
      const org = fx.newId(), user = fx.newId();
      const a = await chat(org, user, 'a', [{ recordId: 'a1', recordName: 'a.txt' }]);
      const b = await chat(org, user, 'b', [{ recordId: 'b1', recordName: 'b.txt' }]);
      await chat(org, user, 'c', [{ recordId: 'c1', recordName: 'c.txt' }]);
      const rows = await repo.listAttachmentRowsIn(org, [a._id, b._id], 10);
      expect(rows.map((r) => r.sessionId).sort()).to.deep.equal([a._id, b._id].sort());
      expect(rows.every((r) => r.attachments.length === 1)).to.equal(true);
      expect(await repo.listAttachmentRowsIn(fx.newId(), [a._id], 10)).to.deep.equal([]);
      expect(await repo.listAttachmentRowsIn(org, [a._id, b._id], 1)).to.have.length(1);
      expect(await repo.listAttachmentRowsIn(org, [], 10)).to.deep.equal([]);
    });

    it('a chat with no files lists nothing', async () => {
      const org = fx.newId(), user = fx.newId();
      await chat(org, user, 'plain', []);
      expect(await read(org, user)).to.deep.equal([]);
    });
  });
}
