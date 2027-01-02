import { expect } from 'chai';
import sinon from 'sinon';
import { getConversationRepository } from '../../../../src/libs/repositories/conversation';
import {
  listAttachments,
  type AttachmentsDeps,
} from '../../../../src/modules/enterprise_search/controller/own-attachments.controller';

const res = () => {
  const r: { statusCode?: number; body?: any; status: sinon.SinonStub; json: sinon.SinonStub } = {
    status: sinon.stub(), json: sinon.stub(),
  };
  r.status.callsFake((c: number) => { r.statusCode = c; return r; });
  r.json.callsFake((b: unknown) => { r.body = b; return r; });
  return r;
};
const file = (id: string, name: string, over: object = {}) => ({ recordId: id, recordName: name, ...over });
const chats = [{ sessionId: 's1', title: 'Pricing review', archived: false }];
const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ sessionId: 's1', seq: i + 1, createdAt: 1000 + i, attachments: [file(`r${i}`, `file-${i}.pdf`)] }));
const caller = { user: { userId: 'u1', orgId: 'o1' }, headers: { authorization: 'Bearer t' } };
const noDeps = (): AttachmentsDeps => ({
  sharedChats: sinon.stub().rejects(new Error('not asked')),
  readable: sinon.stub().rejects(new Error('not asked')),
});

describe('GET /conversations/attachments', () => {
  afterEach(() => sinon.restore());

  describe('owner=mine', () => {
    it("answers the caller's files, paged, newest first, asking the store for the caller only", async () => {
      const list = sinon.stub(getConversationRepository(), 'listOwnAttachmentRows').resolves({ chats, rows: rows(5) });
      const r = res(); const next = sinon.stub();
      await listAttachments(noDeps())({ ...caller, query: { page: '2', limit: '2' } } as any, r as any, next);
      expect(next.called).to.equal(false);
      expect(list.firstCall.args.slice(0, 2)).to.deep.equal(['o1', 'u1']);
      expect(r.body.items.map((i: any) => i.recordId)).to.deep.equal(['r2', 'r1']);
      expect(r.body.pagination).to.deep.equal({ page: 2, limit: 2, totalCount: 5, totalPages: 3 });
    });

    it('searches the file name or the chat title, any case, and passes archived on', async () => {
      const list = sinon.stub(getConversationRepository(), 'listOwnAttachmentRows').resolves({ chats, rows: rows(3) });
      const byName = res();
      await listAttachments(noDeps())({ ...caller, query: { search: 'FILE-1', archived: 'true' } } as any, byName as any, sinon.stub());
      expect(byName.body.items.map((i: any) => i.recordId)).to.deep.equal(['r1']);
      expect(list.firstCall.args[2]).to.include({ archived: true });
      const byTitle = res();
      await listAttachments(noDeps())({ ...caller, query: { search: 'pricing' } } as any, byTitle as any, sinon.stub());
      expect(byTitle.body.pagination.totalCount).to.equal(3);
    });

    it('never sends the internal content id to a client', async () => {
      sinon.stub(getConversationRepository(), 'listOwnAttachmentRows').resolves({
        chats, rows: [{ sessionId: 's1', seq: 1, createdAt: 1, attachments: [file('r1', 'a.pdf', { virtualRecordId: 'v-secret' })] }],
      });
      const r = res();
      await listAttachments(noDeps())({ ...caller, query: {} } as any, r as any, sinon.stub());
      expect(r.body.items[0]).to.not.have.property('virtualRecordId');
    });

    it('an empty library is one empty page, and a caller with no identity is refused', async () => {
      sinon.stub(getConversationRepository(), 'listOwnAttachmentRows').resolves({ chats: [], rows: [] });
      const r = res();
      await listAttachments(noDeps())({ ...caller, query: {} } as any, r as any, sinon.stub());
      expect(r.body).to.deep.equal({ items: [], pagination: { page: 1, limit: 20, totalCount: 0, totalPages: 1 } });
      const next = sinon.stub();
      await listAttachments(noDeps())({ user: {}, query: {} } as any, res() as any, next);
      expect(next.firstCall.args[0]).to.be.instanceOf(Error);
    });

    it('a store failure goes to the error middleware', async () => {
      sinon.stub(getConversationRepository(), 'listOwnAttachmentRows').rejects(new Error('down'));
      const next = sinon.stub();
      await listAttachments(noDeps())({ ...caller, query: {} } as any, res() as any, next);
      expect(next.firstCall.args[0].message).to.equal('down');
    });
  });

  describe('owner=shared', () => {
    const shared = [{ sessionId: 's9', ownerId: 'u-owner', title: 'Their chat', archived: false }];
    const theirRows = [
      { sessionId: 's9', seq: 1, createdAt: 10, authorUserId: 'u-owner', attachments: [file('ok', 'ok.pdf', { virtualRecordId: 'v-ok' }), file('denied', 'denied.pdf')] },
      { sessionId: 's9', seq: 2, createdAt: 20, authorUserId: 'u-other', attachments: [file('by-other', 'other.pdf')] },
    ];

    it('lists only what the record authorization says the caller may open, with the caller\'s own credential', async () => {
      sinon.stub(getConversationRepository(), 'listAttachmentRowsIn').resolves(theirRows as any);
      const readable = sinon.stub().resolves(new Set(['ok']));
      const deps: AttachmentsDeps = { sharedChats: sinon.stub().resolves(shared), readable };
      const r = res();
      await listAttachments(deps)({ ...caller, query: { owner: 'shared' } } as any, r as any, sinon.stub());
      expect(r.body.items.map((i: any) => i.recordId)).to.deep.equal(['ok']);
      expect(r.body.items[0]).to.include({ shared: true, conversationId: 's9', conversationTitle: 'Their chat' });
      expect(readable.firstCall.args[0]).to.equal('Bearer t');
      // a collaborator's file is not even asked about
      expect(readable.firstCall.args[1].map((f: any) => f.recordId)).to.deep.equal(['ok', 'denied']);
      expect(readable.firstCall.args[1][0].virtualRecordId).to.equal('v-ok');
    });

    it('an authorization outage is a 503, never an empty list', async () => {
      sinon.stub(getConversationRepository(), 'listAttachmentRowsIn').resolves(theirRows as any);
      const deps: AttachmentsDeps = { sharedChats: sinon.stub().resolves(shared), readable: sinon.stub().rejects(new Error('x')) };
      const next = sinon.stub(); const r = res();
      await listAttachments(deps)({ ...caller, query: { owner: 'shared' } } as any, r as any, next);
      expect(r.json.called).to.equal(false);
      expect(next.firstCall.args[0].statusCode).to.equal(503);
    });

    it('no shared chats, or archived asked, lists nothing and asks nobody', async () => {
      const rowsIn = sinon.stub(getConversationRepository(), 'listAttachmentRowsIn').resolves([]);
      const noChats: AttachmentsDeps = { sharedChats: sinon.stub().resolves([]), readable: sinon.stub().rejects(new Error('not asked')) };
      const a = res();
      await listAttachments(noChats)({ ...caller, query: { owner: 'shared' } } as any, a as any, sinon.stub());
      expect(a.body.items).to.deep.equal([]);
      const archivedDeps = noDeps();
      const b = res();
      await listAttachments(archivedDeps)({ ...caller, query: { owner: 'shared', archived: 'true' } } as any, b as any, sinon.stub());
      expect(b.body.items).to.deep.equal([]);
      expect((archivedDeps.sharedChats as sinon.SinonStub).called).to.equal(false);
      expect(rowsIn.called).to.equal(false);
    });

    it('a request without a credential is refused before any check', async () => {
      sinon.stub(getConversationRepository(), 'listAttachmentRowsIn').resolves(theirRows as any);
      const readable = sinon.stub().resolves(new Set(['ok']));
      const next = sinon.stub();
      await listAttachments({ sharedChats: sinon.stub().resolves(shared), readable })(
        { user: caller.user, headers: {}, query: { owner: 'shared' } } as any, res() as any, next);
      expect(next.firstCall.args[0]).to.be.instanceOf(Error);
      expect(readable.called).to.equal(false);
    });
  });
});
