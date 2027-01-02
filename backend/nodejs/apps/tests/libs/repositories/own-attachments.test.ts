import { expect } from 'chai';
import {
  ownAttachments,
  type OwnAttachmentChat,
  type OwnAttachmentRow,
} from '../../../src/libs/repositories/conversation/chat-files';

const ME = 'u-me';
const chat = (over: Partial<OwnAttachmentChat> = {}): OwnAttachmentChat => ({ sessionId: 's1', title: 'A chat', archived: false, ...over });
const row = (over: Partial<OwnAttachmentRow> = {}): OwnAttachmentRow => ({
  sessionId: 's1', seq: 5, createdAt: 1000, attachments: [{ recordId: 'r1', recordName: 'a.pdf' }], ...over,
});

describe('ownAttachments', () => {
  it('lists the files of a plain chat of the caller, newest first', () => {
    const out = ownAttachments(ME, [chat()], [
      row({ createdAt: 1, attachments: [{ recordId: 'old', recordName: 'old.txt' }] }),
      row({ createdAt: 2, attachments: [{ recordId: 'new', recordName: 'new.txt' }] }),
    ]);
    expect(out.map((f) => f.recordId)).to.deep.equal(['new', 'old']);
    expect(out[0]).to.include({ conversationId: 's1', conversationTitle: 'A chat', archived: false, shared: false });
  });

  it('skips a chat that ever changed hands, even a row that looks like the caller\'s', () => {
    const handed = chat({ metadata: { handedOver: [{ from: 'u-before', seq: 3 }] } });
    expect(ownAttachments(ME, [handed], [row()])).to.deep.equal([]);
  });

  it('skips a row copied in from another chat, by its flag or by the fork point', () => {
    expect(ownAttachments(ME, [chat()], [row({ copied: true })])).to.deep.equal([]);
    const fork = chat({ metadata: { forkedFromConversationId: 'x', forkedMessageCount: 6 } });
    expect(ownAttachments(ME, [fork], [row({ seq: 5 })])).to.deep.equal([]);
    expect(ownAttachments(ME, [fork], [row({ seq: 7 })])).to.have.length(1);
  });

  it('skips a row someone else wrote, and keeps one that names the caller or no one', () => {
    expect(ownAttachments(ME, [chat()], [row({ authorUserId: 'u-other' })])).to.deep.equal([]);
    expect(ownAttachments(ME, [chat()], [row({ authorUserId: ME })])).to.have.length(1);
    expect(ownAttachments(ME, [chat()], [row({ senderId: 'u-other' })])).to.deep.equal([]);
  });

  it('skips an erased file and one with no id, and lists a file sent twice once, at its latest', () => {
    const out = ownAttachments(ME, [chat()], [
      row({ createdAt: 1, attachments: [{ recordId: 'a', recordName: 'a' }, { recordId: 'b', removed: true }, { recordName: 'no id' }] }),
      row({ createdAt: 9, attachments: [{ recordId: 'a', recordName: 'a' }] }),
    ]);
    expect(out.map((f) => [f.recordId, f.createdAt])).to.deep.equal([['a', 9]]);
  });

  it('in a chat shared with the caller lists the owner\'s files, marked shared, and not a collaborator\'s', () => {
    const shared = chat({ ownerId: 'u-owner' });
    const out = ownAttachments(ME, [shared], [
      row({ createdAt: 2, authorUserId: 'u-owner', attachments: [{ recordId: 'o1', recordName: 'o.pdf', virtualRecordId: 'v1' }] }),
      row({ createdAt: 3, authorUserId: ME, attachments: [{ recordId: 'mine-in-theirs', recordName: 'x' }] }),
      row({ createdAt: 4, senderId: 'u-third', attachments: [{ recordId: 'third', recordName: 'y' }] }),
      row({ createdAt: 1, attachments: [{ recordId: 'unnamed', recordName: 'z' }] }),
    ]);
    expect(out.map((f) => f.recordId)).to.deep.equal(['o1', 'unnamed']);
    expect(out[0]).to.include({ shared: true, virtualRecordId: 'v1' });
  });

  it('a chat that changed hands is skipped in a shared list too', () => {
    const handed = chat({ ownerId: 'u-owner', metadata: { handedOver: [{ from: 'u-before', seq: 3 }] } });
    expect(ownAttachments(ME, [handed], [row({ authorUserId: 'u-owner' })])).to.deep.equal([]);
  });

  it('skips a row whose chat was not read, and carries agent and project through', () => {
    expect(ownAttachments(ME, [], [row()])).to.deep.equal([]);
    const [f] = ownAttachments(ME, [chat({ agentKey: 'ag', projectId: 'p1', archived: true })], [row()]);
    expect(f).to.include({ agentKey: 'ag', projectId: 'p1', archived: true });
  });
});
