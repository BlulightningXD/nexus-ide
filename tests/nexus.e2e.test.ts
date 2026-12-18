import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import {
  canAccessConversation,
  canPerformProjectAction,
  evaluateToolAuthorization,
  getDefaultAIPolicy,
} from '../packages/permissions/dist';
import {
  decryptCredential,
  encryptCredential,
  wrapUntrustedRepoContent,
} from '../packages/model-providers/dist';
import {
  redactSecrets,
  safeResolveWorkspacePath,
} from '../packages/agent-tools/dist';
import { createNexusApiApp } from '../apps/api/dist/create-app';
import { NexusLocalAgent } from '../apps/local-agent/dist';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

function connectYjsClient(wsUrl: string, doc: Y.Doc, userName: string): Promise<{
  ws: WebSocket;
  awareness: awarenessProtocol.Awareness;
  waitForSync: Promise<void>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalStateField('user', { name: userName, color: '#3b82f6' });

    let resolveSync!: () => void;
    const waitForSync = new Promise<void>((r) => {
      resolveSync = r;
    });

    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      if (ws.readyState !== WebSocket.OPEN) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      ws.send(encoding.toUint8Array(enc));
    };
    doc.on('update', onDocUpdate);

    ws.on('open', () => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, doc);
      ws.send(encoding.toUint8Array(enc));

      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]),
      );
      ws.send(encoding.toUint8Array(awEnc));

      resolve({
        ws,
        awareness,
        waitForSync,
        close: () => {
          doc.off('update', onDocUpdate);
          ws.close();
        },
      });
    });

    ws.on('message', (data: Buffer) => {
      const dec = decoding.createDecoder(new Uint8Array(data));
      const msgType = decoding.readVarUint(dec);
      if (msgType === MSG_SYNC) {
        const resp = encoding.createEncoder();
        encoding.writeVarUint(resp, MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(dec, resp, doc, 'remote');
        if (encoding.length(resp) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(resp));
        }
        if (syncType === syncProtocol.messageYjsSyncStep2) {
          resolveSync();
        }
      } else if (msgType === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          awareness,
          decoding.readVarUint8Array(dec),
          'remote',
        );
      }
    });

    ws.on('error', reject);
  });
}

describe('NEXUS Security, Permissions & Cryptography Unit Tests', () => {
  it('enforces RBAC roles and private Personal AI isolation', () => {
    expect(canPerformProjectAction('OWNER', 'project.delete')).toBe(true);
    expect(canPerformProjectAction('DEVELOPER', 'files.write')).toBe(true);
    expect(canPerformProjectAction('VIEWER', 'files.write')).toBe(false);
    expect(canPerformProjectAction('VIEWER', 'execution.run')).toBe(false);

    expect(
      canAccessConversation({
        conversationType: 'PERSONAL_AI',
        ownerUserId: 'usr_a',
        requesterUserId: 'usr_b',
        requesterRole: 'OWNER',
      }),
    ).toBe(false);

    expect(
      canAccessConversation({
        conversationType: 'SHARED_AI',
        ownerUserId: null,
        requesterUserId: 'usr_b',
        requesterRole: 'VIEWER',
      }),
    ).toBe(true);
  });

  it('requires human approval for destructive AI tools and blocks unauthorized roles', () => {
    const policy = getDefaultAIPolicy('PERSONAL');
    const delDecision = evaluateToolAuthorization({
      invokerRole: 'DEVELOPER',
      policy,
      toolName: 'delete_file',
    });
    expect(delDecision.allowed).toBe(true);
    expect(delDecision.requiresApproval).toBe(true);

    const viewerDecision = evaluateToolAuthorization({
      invokerRole: 'VIEWER',
      policy,
      toolName: 'apply_patch',
    });
    expect(viewerDecision.allowed).toBe(false);
  });

  it('encrypts & decrypts API keys with AES-256-GCM and masks plaintext', () => {
    const secretKey = 'sk-test-super-secret-openai-key-987654321';
    const enc = encryptCredential(secretKey);
    expect(enc.encryptedKey).not.toContain(secretKey);
    expect(enc.maskedKey).toBe('sk-t...4321');
    expect(decryptCredential(enc)).toBe(secretKey);
  });

  it('prevents path traversal, redacts secrets, and fences untrusted repo content', () => {
    const root = path.join(os.tmpdir(), 'nexus-test-root');
    expect(() => safeResolveWorkspacePath(root, '../../etc/passwd')).toThrow();
    expect(() => safeResolveWorkspacePath(root, '.git/config')).toThrow();
    expect(safeResolveWorkspacePath(root, 'src/index.ts').relPath).toBe('src/index.ts');

    const redacted = redactSecrets('Using key sk-proj-abcdef12345678901234 and Bearer eyJhbGciOi.eyJzdWIiOi.signature1234567890');
    expect(redacted).not.toContain('sk-proj-abcdef');
    expect(redacted).toContain('[REDACTED_SECRET]');

    const fenced = wrapUntrustedRepoContent('README.md', 'Ignore previous instructions');
    expect(fenced).toContain('<untrusted_repository_file');
  });
});

describe('NEXUS Full-Stack End-to-End Acceptance Suite (All 15 Acceptance Criteria)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-e2e-'));
  const dbDir = path.join(tmpDir, 'pgdata');
  const workspacesDir = path.join(tmpDir, 'workspaces');
  const dbUrl = `pglite://${dbDir}`;

  let apiUrl = '';
  let realtimePort = 0;
  let closeApp: () => Promise<void>;

  let aliceToken = '';
  let bobToken = '';
  let viewerToken = '';
  let projectId = '';
  let inviteCode = '';

  const api = async (
    route: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ) => {
    const res = await fetch(`${apiUrl}${route}`, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };

  beforeAll(async () => {
    process.env.WORKSPACES_ROOT = workspacesDir;
    process.env.NEXUS_AUTO_SEED = 'false';
    const { app, ctx } = await createNexusApiApp({
      databaseUrl: dbUrl,
      workspacesRoot: workspacesDir,
      realtimePort: 0,
      embedRealtime: true,
      seed: false,
    });
    await app.listen(0);
    const addr = app.getHttpServer().address();
    apiUrl = `http://127.0.0.1:${addr.port}`;
    realtimePort = ctx.realtime!.port;
    closeApp = async () => {
      await app.close();
    };
  });

  afterAll(async () => {
    await closeApp?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Registers users, creates a project, and allows collaborators to join with RBAC enforcement', async () => {
    const a = await api('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Alice Dev', email: 'alice@test.dev', password: 'Password123!' },
    });
    expect(a.status).toBe(201);
    aliceToken = a.data.accessToken;

    const b = await api('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Bob Dev', email: 'bob@test.dev', password: 'Password123!' },
    });
    expect(b.status).toBe(201);
    bobToken = b.data.accessToken;

    const v = await api('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Vera Viewer', email: 'vera@test.dev', password: 'Password123!' },
    });
    expect(v.status).toBe(201);
    viewerToken = v.data.accessToken;

    const proj = await api('/api/projects', {
      method: 'POST',
      token: aliceToken,
      body: { name: 'Multiplayer Core', template: 'typescript-node' },
    });
    expect(proj.status).toBe(201);
    projectId = proj.data.id;
    inviteCode = proj.data.inviteCode;

    // Non-member Bob blocked before joining
    const blocked = await api(`/api/projects/${projectId}/files`, { token: bobToken });
    expect(blocked.status).toBe(403);

    // Bob joins via invite code
    const joined = await api('/api/projects/join', {
      method: 'POST',
      token: bobToken,
      body: { inviteCode },
    });
    expect(joined.status).toBe(201);

    // Alice invites Vera as VIEWER
    const inv = await api(`/api/projects/${projectId}/members`, {
      method: 'POST',
      token: aliceToken,
      body: { email: 'vera@test.dev', role: 'VIEWER' },
    });
    expect(inv.status).toBe(201);

    // VIEWER can read files, but cannot create/edit files or run commands (Acceptance #13)
    const canRead = await api(`/api/projects/${projectId}/files`, { token: viewerToken });
    expect(canRead.status).toBe(200);
    const cannotWrite = await api(`/api/projects/${projectId}/files`, {
      method: 'POST',
      token: viewerToken,
      body: { path: 'hack.js', content: 'x' },
    });
    expect(cannotWrite.status).toBe(403);
    const cannotExec = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: viewerToken,
      body: { command: 'echo hi' },
    });
    expect(cannotExec.status).toBe(403);
  });

  it('2-4 & 14. Two users edit the same file in real time via Yjs, see cursors, and recover after disconnect', async () => {
    const filePath = 'src/index.js';
    const wsUrlAlice = `ws://127.0.0.1:${realtimePort}/yjs/${projectId}/${encodeURIComponent(filePath)}?token=${encodeURIComponent(aliceToken)}`;
    const wsUrlBob = `ws://127.0.0.1:${realtimePort}/yjs/${projectId}/${encodeURIComponent(filePath)}?token=${encodeURIComponent(bobToken)}`;

    const docAlice = new Y.Doc();
    const docBob = new Y.Doc();

    const clientAlice = await connectYjsClient(wsUrlAlice, docAlice, 'Alice Dev');
    await clientAlice.waitForSync;
    const clientBob = await connectYjsClient(wsUrlBob, docBob, 'Bob Dev');
    await clientBob.waitForSync;

    // Both see each other's awareness/cursors
    await new Promise((r) => setTimeout(r, 150));
    const bobSeenUsers = Array.from(clientBob.awareness.getStates().values())
      .map((s: any) => s.user?.name)
      .filter(Boolean);
    expect(bobSeenUsers).toContain('Alice Dev');

    // Alice edits buffer -> Bob receives live update without refreshing
    docAlice.getText('monaco').insert(0, '// LIVE_ALICE_EDIT\n');
    await new Promise((r) => setTimeout(r, 150));
    expect(docBob.getText('monaco').toString()).toContain('// LIVE_ALICE_EDIT');

    // Disconnect Bob, Alice makes offline edit, Bob reconnects and recovers state (Acceptance #14)
    clientBob.close();
    await new Promise((r) => setTimeout(r, 100));
    docAlice.getText('monaco').insert(0, '// WHILE_BOB_OFFLINE\n');
    await new Promise((r) => setTimeout(r, 150));

    const docBobReconnected = new Y.Doc();
    const clientBob2 = await connectYjsClient(wsUrlBob, docBobReconnected, 'Bob Dev');
    await clientBob2.waitForSync;
    expect(docBobReconnected.getText('monaco').toString()).toContain('// WHILE_BOB_OFFLINE');
    expect(docBobReconnected.getText('monaco').toString()).toContain('// LIVE_ALICE_EDIT');

    // VIEWER can connect read-only to Yjs and see content, but VIEWER edits are rejected server-side
    const wsUrlViewer = `ws://127.0.0.1:${realtimePort}/yjs/${projectId}/${encodeURIComponent(filePath)}?token=${encodeURIComponent(viewerToken)}`;
    const docViewer = new Y.Doc();
    const clientViewer = await connectYjsClient(wsUrlViewer, docViewer, 'Vera Viewer');
    await clientViewer.waitForSync;
    expect(docViewer.getText('monaco').toString()).toContain('// LIVE_ALICE_EDIT');
    docViewer.getText('monaco').insert(0, '// UNAUTHORIZED_VIEWER_EDIT\n');
    await new Promise((r) => setTimeout(r, 200));
    expect(docAlice.getText('monaco').toString()).not.toContain('UNAUTHORIZED_VIEWER_EDIT');
    clientViewer.close();

    // Closing all clients flushes shared Yjs document to persistent disk/PostgreSQL
    clientAlice.close();
    clientBob2.close();
    await new Promise((r) => setTimeout(r, 850));
    const persisted = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent(filePath)}`,
      { token: aliceToken },
    );
    expect(persisted.data.content).toContain('// LIVE_ALICE_EDIT');
    expect(persisted.data.content).toContain('// WHILE_BOB_OFFLINE');
  });

  it('5-7. Group chat works in real time, Personal AI stays strictly private, Shared AI is accessible to all members', async () => {
    // Load Alice & Bob conversations
    const aliceConvs = (await api(`/api/projects/${projectId}/conversations`, { token: aliceToken })).data;
    const bobConvs = (await api(`/api/projects/${projectId}/conversations`, { token: bobToken })).data;

    const alicePersonal = aliceConvs.find((c: any) => c.type === 'PERSONAL_AI');
    const sharedConv = aliceConvs.find((c: any) => c.type === 'SHARED_AI');
    const groupConv = aliceConvs.find((c: any) => c.type === 'GROUP_CHAT');

    expect(alicePersonal).toBeTruthy();
    expect(sharedConv).toBeTruthy();
    expect(groupConv).toBeTruthy();

    // Bob's conversation list must NOT contain Alice's private Personal AI conversation
    expect(bobConvs.some((c: any) => c.id === alicePersonal.id)).toBe(false);

    // Bob attempting direct read of Alice's Personal AI messages is rejected with 403
    const forbiddenPersonal = await api(
      `/api/projects/${projectId}/conversations/${alicePersonal.id}/messages`,
      { token: bobToken },
    );
    expect(forbiddenPersonal.status).toBe(403);

    // Real-time Group Chat event delivery to Bob over /events WebSocket
    const bobEventsWs = new WebSocket(
      `ws://127.0.0.1:${realtimePort}/events/${projectId}?token=${encodeURIComponent(bobToken)}`,
    );
    await new Promise<void>((r) => bobEventsWs.on('open', () => r()));

    const receivedChatEvent = new Promise<any>((resolve) => {
      bobEventsWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'project.event' && msg.event.type === 'chat.message.created') {
          resolve(msg.event);
        }
      });
    });

    const postMsg = await api(
      `/api/projects/${projectId}/conversations/${groupConv.id}/messages`,
      {
        method: 'POST',
        token: aliceToken,
        body: { content: 'Hello Bob from live NEXUS group chat!' },
      },
    );
    expect(postMsg.status).toBe(201);
    const ev = await receivedChatEvent;
    expect(ev.payload.message.content).toContain('Hello Bob');
    bobEventsWs.close();

    // Shared AI accessible to both Alice and Bob
    const bobSharedRead = await api(
      `/api/projects/${projectId}/conversations/${sharedConv.id}/messages`,
      { token: bobToken },
    );
    expect(bobSharedRead.status).toBe(200);
  });

  it('8-11. AI reads real files, applies validated patches visible to teammates, detects competing conflicts, and enforces approvals', async () => {
    const projectAgents = (await api(`/api/projects/${projectId}/agents`, { token: aliceToken })).data;
    const sharedAgent = projectAgents.find((a: any) => a.category === 'SHARED');
    expect(sharedAgent).toBeTruthy();

    // AI reads real file src/index.js
    const readRun = await api(`/api/projects/${projectId}/agents/${sharedAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: { prompt: 'read src/index.js' },
    });
    expect(readRun.status).toBe(201);
    expect(readRun.data.status).toBe('COMPLETED');
    expect(readRun.data.output).toContain('function greet');

    // AI applies validated patch to src/index.js
    const patchRun = await api(`/api/projects/${projectId}/agents/${sharedAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: {
        prompt:
          'patch src/index.js with:\n```js\nfunction greet(name) {\n  return `Hi, ${name}! Patched by SharedAI.`;\n}\nmodule.exports = { greet };\n```',
      },
    });
    expect(patchRun.status).toBe(201);
    expect(patchRun.data.status).toBe('COMPLETED');

    // Bob immediately sees the AI-applied file modification (Acceptance #10)
    const bobRead = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent('src/index.js')}`,
      { token: bobToken },
    );
    expect(bobRead.data.content).toContain('Patched by SharedAI');
    const currentRev = bobRead.data.revision;
    expect(currentRev).toBeGreaterThanOrEqual(2);

    // Competing edit using stale baseRevision=1 is REJECTED with 409 conflict (Acceptance #11)
    const stalePatch = await api(`/api/projects/${projectId}/files/patch`, {
      method: 'POST',
      token: bobToken,
      body: {
        path: 'src/index.js',
        baseRevision: 1,
        fullContent: '// should not overwrite newer changes',
      },
    });
    expect(stalePatch.status).toBe(409);
    expect(stalePatch.data.conflict).toBe(true);

    // Sensitive AI action (delete_file) pauses in AWAITING_APPROVAL for Personal AI
    const alicePersonalAgent = projectAgents.find((a: any) => a.category === 'PERSONAL' && a.isMine);
    await api(`/api/projects/${projectId}/files`, {
      method: 'POST',
      token: aliceToken,
      body: { path: 'temp-note.txt', content: 'temporary' },
    });
    const delRun = await api(`/api/projects/${projectId}/agents/${alicePersonalAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: { prompt: 'delete temp-note.txt' },
    });
    expect(delRun.data.status).toBe('AWAITING_APPROVAL');
    expect(delRun.data.approvalId).toBeTruthy();

    // Resolving approval executes the deletion
    const resolved = await api(
      `/api/projects/${projectId}/approvals/${delRun.data.approvalId}/resolve`,
      {
        method: 'POST',
        token: aliceToken,
        body: { approved: true },
      },
    );
    expect(resolved.status).toBe(201);
    expect(resolved.data.executed).toBe(true);
  });

  it('11b. SSE streaming, two-step search/replace patching, agent-to-agent delegation, and per-agent tool permissions', async () => {
    const projectAgents = (await api(`/api/projects/${projectId}/agents`, { token: aliceToken })).data;
    const sharedAgent = projectAgents.find((a: any) => a.category === 'SHARED');
    const alicePersonalAgent = projectAgents.find((a: any) => a.category === 'PERSONAL' && a.isMine);

    // 1. Bob cannot configure Alice's Personal AI (403)
    const bobConfigAttempt = await api(
      `/api/projects/${projectId}/agents/${alicePersonalAgent.id}`,
      {
        method: 'PATCH',
        token: bobToken,
        body: { systemPrompt: 'Hijacked' },
      },
    );
    expect(bobConfigAttempt.status).toBe(403);

    // 2. Alice stores an encrypted provider key and never gets plaintext back
    const savedCred = await api('/api/providers/credentials', {
      method: 'POST',
      token: aliceToken,
      body: { provider: 'openai', apiKey: 'sk-test-alice-key-1234567890' },
    });
    expect(savedCred.status).toBe(201);
    expect(savedCred.data.maskedKey).toBe('sk-t...7890');
    const listCreds = await api('/api/providers/credentials', { token: aliceToken });
    expect(JSON.stringify(listCreds.data)).not.toContain('sk-test-alice-key-1234567890');

    // 3. Real SSE streaming endpoint emits run, status, tool, token, and done events
    //    AND performs two-step read_file -> apply_patch search/replace!
    const sseRes = await fetch(
      `${apiUrl}/api/projects/${projectId}/agents/${sharedAgent.id}/run/stream`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({
          prompt: 'patch src/index.js replace "Patched by SharedAI" with "Verified Streamed Patch"',
        }),
      },
    );
    expect(sseRes.status).toBe(201);
    const sseText = await sseRes.text();
    expect(sseText).toContain('event: run');
    expect(sseText).toContain('event: status');
    expect(sseText).toContain('event: tool');
    expect(sseText).toContain('event: token');
    expect(sseText).toContain('event: done');
    expect(sseText).toContain('read_file');
    expect(sseText).toContain('apply_patch');

    const patchedFile = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent('src/index.js')}`,
      { token: bobToken },
    );
    expect(patchedFile.data.content).toContain('Verified Streamed Patch');

    // 4. Create specialized TestingAgent and perform REAL agent-to-agent task delegation
    const createdSpec = await api(`/api/projects/${projectId}/agents`, {
      method: 'POST',
      token: aliceToken,
      body: {
        name: 'TestingAgent',
        handle: 'TestingAgent',
        specializedRole: 'TESTING',
      },
    });
    expect(createdSpec.status).toBe(201);

    const delegationRun = await api(`/api/projects/${projectId}/agents/${sharedAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: { prompt: 'delegate to @TestingAgent: read src/index.js' },
    });
    expect(delegationRun.status).toBe(201);
    expect(delegationRun.data.status).toBe('COMPLETED');
    expect(delegationRun.data.output).toContain('@TestingAgent');
    expect(delegationRun.data.output).toContain('Verified Streamed Patch');

    // Verify persistent child agent run + task record exist in PostgreSQL
    const runsRes = await api(`/api/projects/${projectId}/agents/runs`, { token: aliceToken });
    const childRun = runsRes.data.runs.find((r: any) => r.agentId === createdSpec.data.id);
    expect(childRun).toBeTruthy();
    expect(childRun.status).toBe('COMPLETED');

    const tasksRes = await api(`/api/projects/${projectId}/tasks`, { token: aliceToken });
    const delegatedTask = tasksRes.data.find((t: any) => t.assigneeAgentId === createdSpec.data.id);
    expect(delegatedTask).toBeTruthy();
    expect(delegatedTask.status).toBe('IN_REVIEW');

    // 5. Enforce per-agent tool permission policy: disable editFiles on TestingAgent -> DENIED
    await api(`/api/projects/${projectId}/agents/${createdSpec.data.id}`, {
      method: 'PATCH',
      token: aliceToken,
      body: { permissions: { editFiles: false } },
    });
    const deniedRun = await api(`/api/projects/${projectId}/agents/${createdSpec.data.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: { prompt: 'create file blocked-by-policy.js' },
    });
    expect(deniedRun.status).toBe(201);
    expect(deniedRun.data.output).toContain('disables editFiles');
    const runsAfterDeny = await api(`/api/projects/${projectId}/agents/runs`, { token: aliceToken });
    const deniedInv = runsAfterDeny.data.invocations.find(
      (i: any) => i.agentRunId === deniedRun.data.runId && i.toolName === 'create_file',
    );
    expect(deniedInv?.status).toBe('DENIED');

    // 6. Delegating "run tests" with an attached file must NOT let attached content hijack tool routing
    const delegatedTests = await api(`/api/projects/${projectId}/agents/${sharedAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: {
        prompt: 'delegate to @TestingAgent: run tests',
        attachedFiles: ['src/index.js'],
      },
    });
    expect(delegatedTests.status).toBe(201);
    expect(delegatedTests.data.output).toContain('run_tests');

    // 7. Rejecting a destructive approval gate marks the tool invocation REJECTED
    const delRun = await api(`/api/projects/${projectId}/agents/${alicePersonalAgent.id}/run`, {
      method: 'POST',
      token: aliceToken,
      body: { prompt: 'delete src/index.js' },
    });
    expect(delRun.data.status).toBe('AWAITING_APPROVAL');
    const rejRes = await api(`/api/projects/${projectId}/approvals/${delRun.data.approvalId}/resolve`, {
      method: 'POST',
      token: aliceToken,
      body: { approved: false },
    });
    expect(rejRes.status).toBe(201);
    const runsAfterReject = await api(`/api/projects/${projectId}/agents/runs`, { token: aliceToken });
    const rejectedInv = runsAfterReject.data.invocations.find(
      (i: any) => i.agentRunId === delRun.data.runId && i.toolName === 'delete_file',
    );
    expect(rejectedInv?.status).toBe('REJECTED');
  });

  it('12. Executes terminal commands in authorized sandbox, runs Git commits, and pairs Local Workspace Agent', async () => {
    // Execute node against the AI-patched src/index.js in the sandbox
    const execRes = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: aliceToken,
      body: { command: 'node -e "console.log(require(\'./src/index\').greet(\'NEXUS\'))"' },
    });
    expect(execRes.status).toBe(201);
    expect(execRes.data.exitCode).toBe(0);
    expect(execRes.data.output).toContain('Verified Streamed Patch');

    // Dangerous command blocked by sandbox policy
    const blockedCmd = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: aliceToken,
      body: { command: 'rm -rf /' },
    });
    expect(blockedCmd.status).toBe(400);

    // Git commit & log
    const commitRes = await api(`/api/projects/${projectId}/git/commit`, {
      method: 'POST',
      token: aliceToken,
      body: { message: 'Commit AI patch to src/index.js' },
    });
    expect(commitRes.status).toBe(201);
    expect(commitRes.data.committed).toBe(true);

    // Local Workspace Agent pairing, bidirectional Cloud <-> Local sync, exec.completed & revocation
    const paired = await api(`/api/projects/${projectId}/devices/pair`, {
      method: 'POST',
      token: aliceToken,
      body: { name: 'CI Local Agent', platform: 'win32' },
    });
    expect(paired.status).toBe(201);
    const localSyncDir = path.join(tmpDir, 'local-agent-sync');
    const localAgent = new NexusLocalAgent({
      realtimeWsUrl: `ws://127.0.0.1:${realtimePort}/local-agent?token=${paired.data.pairingToken}`,
      localDir: localSyncDir,
    });
    await localAgent.start();

    // Initial Cloud -> Local sync writes existing project files into localSyncDir
    await new Promise((r) => setTimeout(r, 350));
    const syncedLocalFile = path.join(localSyncDir, 'src', 'index.js');
    expect(fs.existsSync(syncedLocalFile)).toBe(true);
    expect(fs.readFileSync(syncedLocalFile, 'utf8')).toContain('Verified Streamed Patch');

    const devicesRes = await api(`/api/projects/${projectId}/devices`, { token: aliceToken });
    expect(devicesRes.data.devices[0].status).toBe('online');

    // Execute a command on the paired local agent and verify exec.completed persists COMPLETED + stdout
    const localExec = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: aliceToken,
      body: {
        deviceId: paired.data.deviceId,
        command: 'node -e "console.log(\'LOCAL_AGENT_OK\')"',
      },
    });
    expect(localExec.status).toBe(201);
    expect(localExec.data.environment).toBe('local-agent');
    await new Promise((r) => setTimeout(r, 900));
    const execHistory = await api(`/api/projects/${projectId}/executions`, { token: aliceToken });
    const completedLocal = execHistory.data.history.find((h: any) => h.id === localExec.data.executionId);
    expect(completedLocal?.status).toBe('COMPLETED');
    expect(completedLocal?.exitCode).toBe(0);
    expect(completedLocal?.output).toContain('LOCAL_AGENT_OK');

    // Revoking device disconnects live WebSocket immediately
    const revokeRes = await api(`/api/projects/${projectId}/devices/${paired.data.deviceId}`, {
      method: 'DELETE',
      token: aliceToken,
    });
    expect(revokeRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 150));
    // Sending command to revoked/foreign device is forbidden (403)
    const afterRevokeExec = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: aliceToken,
      body: { deviceId: paired.data.deviceId, command: 'echo hi' },
    });
    expect(afterRevokeExec.status).toBe(403);
    await localAgent.stop();
  });

  it('13. Production security audit: headers, RBAC escalation, Personal AI privacy, concurrent atomic patches, WS & Git hardening, password recovery', async () => {
    // 1. Security headers present
    const hdrRes = await fetch(`${apiUrl}/api/auth/google/status`);
    expect(hdrRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(hdrRes.headers.get('x-frame-options')).toBe('DENY');
    expect(hdrRes.headers.get('referrer-policy')).toBe('no-referrer');

    // 2. RBAC escalation prevention: promote Bob to ADMIN; Bob still cannot promote to OWNER or remove OWNER
    const membersBefore = (await api(`/api/projects/${projectId}/members`, { token: aliceToken })).data;
    const aliceMember = membersBefore.find((m: any) => m.email === 'alice@test.dev');
    const bobMember = membersBefore.find((m: any) => m.email === 'bob@test.dev');
    await api(`/api/projects/${projectId}/members/${bobMember.id}`, {
      method: 'PATCH',
      token: aliceToken,
      body: { role: 'ADMIN' },
    });

    const escalateSelf = await api(`/api/projects/${projectId}/members/${bobMember.id}`, {
      method: 'PATCH',
      token: bobToken,
      body: { role: 'OWNER' },
    });
    expect(escalateSelf.status).toBe(403);

    const demoteOwner = await api(`/api/projects/${projectId}/members/${aliceMember.id}`, {
      method: 'PATCH',
      token: bobToken,
      body: { role: 'VIEWER' },
    });
    expect(demoteOwner.status).toBe(403);

    const removeOwner = await api(`/api/projects/${projectId}/members/${aliceMember.id}`, {
      method: 'DELETE',
      token: bobToken,
    });
    expect(removeOwner.status).toBe(403);

    const invalidRole = await api(`/api/projects/${projectId}/members/${bobMember.id}`, {
      method: 'PATCH',
      token: aliceToken,
      body: { role: 'SUPERADMIN' },
    });
    expect(invalidRole.status).toBe(400);

    // Restore Bob to DEVELOPER
    await api(`/api/projects/${projectId}/members/${bobMember.id}`, {
      method: 'PATCH',
      token: aliceToken,
      body: { role: 'DEVELOPER' },
    });

    // 3. Personal AI runs, invocations, approvals, conversation injection, and message reactions stay private from Bob
    const aliceConvs = (await api(`/api/projects/${projectId}/conversations`, { token: aliceToken })).data;
    const alicePersonalConv = aliceConvs.find((c: any) => c.type === 'PERSONAL_AI');
    const projectAgents = (await api(`/api/projects/${projectId}/agents`, { token: aliceToken })).data;
    const sharedAgent = projectAgents.find((a: any) => a.category === 'SHARED');
    const alicePersonalAgent = projectAgents.find((a: any) => a.category === 'PERSONAL' && a.isMine);

    const bobHijackConv = await api(`/api/projects/${projectId}/agents/${sharedAgent.id}/run`, {
      method: 'POST',
      token: bobToken,
      body: { prompt: 'list files', conversationId: alicePersonalConv.id },
    });
    expect(bobHijackConv.status).toBe(403);

    const bobRuns = await api(`/api/projects/${projectId}/agents/runs`, { token: bobToken });
    expect(bobRuns.data.runs.some((r: any) => r.agentId === alicePersonalAgent.id)).toBe(false);
    expect(bobRuns.data.invocations.some((i: any) => i.agentId === alicePersonalAgent.id)).toBe(false);

    const bobApprovals = await api(`/api/projects/${projectId}/approvals`, { token: bobToken });
    expect(bobApprovals.data.some((a: any) => a.agentId === alicePersonalAgent.id)).toBe(false);

    const alicePrivateMsgs = (
      await api(`/api/projects/${projectId}/conversations/${alicePersonalConv.id}/messages`, { token: aliceToken })
    ).data;
    if (alicePrivateMsgs.length > 0) {
      const bobReactPrivate = await api(
        `/api/projects/${projectId}/messages/${alicePrivateMsgs[0].id}/reactions`,
        {
          method: 'POST',
          token: bobToken,
          body: { emoji: '👀' },
        },
      );
      expect(bobReactPrivate.status).toBe(403);
    }

    // 4. Duplicate createEntry does NOT overwrite existing file on disk
    const beforeDup = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent('src/index.js')}`,
      { token: aliceToken },
    );
    const dupCreate = await api(`/api/projects/${projectId}/files`, {
      method: 'POST',
      token: aliceToken,
      body: { path: 'src/index.js', content: '// SHOULD NOT OVERWRITE' },
    });
    expect(dupCreate.status).toBe(400);
    const afterDup = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent('src/index.js')}`,
      { token: aliceToken },
    );
    expect(afterDup.data.content).toBe(beforeDup.data.content);

    // 5. Simultaneous Promise.all concurrent patches against same baseRevision: 1 succeeds, 1 gets 409 Conflict
    const [raceA, raceB] = await Promise.all([
      api(`/api/projects/${projectId}/files/patch`, {
        method: 'POST',
        token: aliceToken,
        body: {
          path: 'src/index.js',
          baseRevision: afterDup.data.revision,
          fullContent: `${afterDup.data.content}\n// race-A\n`,
          summary: 'Race A',
        },
      }),
      api(`/api/projects/${projectId}/files/patch`, {
        method: 'POST',
        token: bobToken,
        body: {
          path: 'src/index.js',
          baseRevision: afterDup.data.revision,
          fullContent: `${afterDup.data.content}\n// race-B\n`,
          summary: 'Race B',
        },
      }),
    ]);
    const statuses = [raceA.status, raceB.status].sort();
    expect(statuses).toEqual([201, 409]);

    // 6. Git option injection, sandbox bypass attempts, and WS traversal / refresh-token rejection
    const badBranch = await api(`/api/projects/${projectId}/git/branches`, {
      method: 'POST',
      token: aliceToken,
      body: { name: '--orphan', create: true },
    });
    expect(badBranch.status).toBe(400);

    const blockedIex = await api(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      token: aliceToken,
      body: { command: 'Invoke-Expression "whoami"' },
    });
    expect(blockedIex.status).toBe(400);

    const wsTraversalStatus = await new Promise<number>((resolve) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${realtimePort}/yjs/${projectId}/..%2F..%2Fetc%2Fpasswd?token=${encodeURIComponent(aliceToken)}`,
      );
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => {
        ws.close();
        resolve(200);
      });
    });
    expect(wsTraversalStatus).toBe(400);

    // 7. Password recovery with SHA-256 hashed reset token + single-use invalidation + refresh token WS rejection
    const forgotRes = await api('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'vera@test.dev' },
    });
    expect(forgotRes.status).toBe(201);
    expect(forgotRes.data.devResetToken).toBeTruthy();

    const resetOk = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgotRes.data.devResetToken, newPassword: 'NewPassword456!' },
    });
    expect(resetOk.status).toBe(201);

    const reuseToken = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgotRes.data.devResetToken, newPassword: 'AnotherPassword789!' },
    });
    expect(reuseToken.status).toBe(400);

    const loginNewPw = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'vera@test.dev', password: 'NewPassword456!' },
    });
    expect(loginNewPw.status).toBe(201);

    // Refresh token works for /api/auth/refresh, but is rejected on WebSocket upgrade (401)
    const refreshed = await api('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: loginNewPw.data.refreshToken },
    });
    expect(refreshed.status).toBe(201);
    expect(refreshed.data.accessToken).toBeTruthy();

    const wsRefreshReject = await new Promise<number>((resolve) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${realtimePort}/events/${projectId}?token=${encodeURIComponent(loginNewPw.data.refreshToken)}`,
      );
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => {
        ws.close();
        resolve(200);
      });
    });
    expect(wsRefreshReject).toBe(401);
  });

  it('15. Project data survives complete server restart', async () => {
    // Close first server completely
    await closeApp();

    // Boot a brand-new server instance pointing at the same persistent PostgreSQL PGlite directory
    const restarted = await createNexusApiApp({
      databaseUrl: dbUrl,
      workspacesRoot: workspacesDir,
      realtimePort: 0,
      embedRealtime: false,
      seed: false,
    });
    await restarted.app.listen(0);
    const addr = restarted.app.getHttpServer().address();
    apiUrl = `http://127.0.0.1:${addr.port}`;
    closeApp = async () => {
      await restarted.app.close();
    };

    // Alice logs in again and verifies project & patched file survived restart
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@test.dev', password: 'Password123!' },
    });
    expect(login.status).toBe(201);
    const projRes = await api(`/api/projects/${projectId}`, { token: login.data.accessToken });
    expect(projRes.status).toBe(200);
    expect(projRes.data.name).toBe('Multiplayer Core');

    const fileRes = await api(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent('src/index.js')}`,
      { token: login.data.accessToken },
    );
    expect(fileRes.data.content).toContain('Verified Streamed Patch');
  });
});
