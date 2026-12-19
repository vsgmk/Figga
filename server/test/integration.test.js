import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../.env') });

test('MongoDB API workflows and seed idempotency', { skip: !process.env.MONGODB_URI && 'MONGODB_URI is not configured', timeout: 120000 }, async (t) => {
  process.env.JWT_SECRET = 'devtrack-integration-test-signing-key';
  process.env.SMTP_HOST = '';
  process.env.EMAIL_FROM = '';
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = '';
  process.env.SMTP_PASSWORD = '';
  const databaseName = `devtrack_test_${Date.now()}_${process.pid}`;
  const databaseUrl = new URL(process.env.MONGODB_URI);
  databaseUrl.pathname = `/${databaseName}`;
  const testUri = databaseUrl.toString();
  const { default: mongoose } = await import('mongoose');
  const [{ default: app }, { default: User }, { default: Project }, { default: Task }] = await Promise.all([
    import('../src/app.js'), import('../src/models/User.js'), import('../src/models/Project.js'), import('../src/models/Task.js')
  ]);
  await mongoose.connect(testUri);
  await Promise.all([User.init(), Project.init(), Task.init()]);
  const server = app.listen(0);
  await new Promise((resolveListen) => server.once('listening', resolveListen));
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const request = async (path, { token, method = 'GET', body } = {}) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) })
    });
    return { status: response.status, data: await response.json() };
  };
  t.after(async () => {
    await new Promise((resolveClose, rejectClose) => server.close(error => error ? rejectClose(error) : resolveClose()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const ownerRegistration = await request('/auth/register', { method: 'POST', body: { name: 'Demo Owner', email: 'owner@example.test', password: 'owner-password-123' } });
  const memberRegistration = await request('/auth/register', { method: 'POST', body: { name: 'Demo Member', email: 'member@example.test', password: 'member-password-123' } });
  assert.equal(ownerRegistration.status, 201);
  assert.equal(memberRegistration.status, 201);
  const ownerId = ownerRegistration.data.user.id;
  const ownerLogin = await request('/auth/login', { method: 'POST', body: { email: 'owner@example.test', password: 'owner-password-123' } });
  const memberLogin = await request('/auth/login', { method: 'POST', body: { email: 'member@example.test', password: 'member-password-123' } });
  assert.equal(ownerLogin.status, 200);
  assert.equal(memberLogin.status, 200);
  const ownerToken = ownerLogin.data.token;
  const memberToken = memberLogin.data.token;
  assert.equal((await request('/auth/me', { token: ownerToken })).data.user.email, 'owner@example.test');

  const projectCreate = await request('/projects', { token: ownerToken, method: 'POST', body: { title: 'Release Planning', description: 'Plan and validate the release.' } });
  assert.equal(projectCreate.status, 201);
  const projectId = projectCreate.data.project._id;
  const privateProject = await request('/projects', { token: memberToken, method: 'POST', body: { title: 'Member Private Work' } });
  assert.equal(privateProject.status, 201);
  assert.equal((await request(`/projects/${projectId}`, { token: memberToken })).status, 404);
  assert.equal((await request(`/projects/${privateProject.data.project._id}`, { token: ownerToken })).status, 404);
  assert.deepEqual((await request(`/tasks?projectId=${privateProject.data.project._id}`, { token: ownerToken })).data.tasks, []);

  assert.equal((await request(`/projects/${projectId}`, { token: ownerToken, method: 'PUT', body: { title: 'Release Planning Updated' } })).status, 200);
  assert.equal((await request(`/projects/${projectId}/members`, { token: ownerToken, method: 'POST', body: { email: 'missing@example.test' } })).status, 404);
  const invitation = await request(`/projects/${projectId}/members`, { token: ownerToken, method: 'POST', body: { email: 'MEMBER@example.test' } });
  assert.equal(invitation.status, 201);
  assert.equal(invitation.data.email.sent, false);
  assert.equal(invitation.data.email.reason, 'email_not_configured');
  assert.equal((await request(`/projects/${projectId}/members`, { token: ownerToken, method: 'POST', body: { email: 'member@example.test' } })).status, 409);
  assert.equal((await request(`/projects/${projectId}`, { token: memberToken })).status, 200);
  assert.equal((await request(`/projects/${projectId}/members`, { token: memberToken })).data.members.length, 1);
  assert.equal((await request(`/projects/${projectId}/members`, { token: memberToken, method: 'POST', body: { email: 'owner@example.test' } })).status, 403);
  assert.equal((await request(`/projects/${projectId}`, { token: memberToken, method: 'PUT', body: { title: 'forbidden' } })).status, 403);

  const taskCreate = await request(`/projects/${projectId}/tasks`, { token: ownerToken, method: 'POST', body: { title: 'Validate release checklist', description: 'Confirm release requirements and readiness.', priority: 'High', dueDate: '2026-12-28' } });
  assert.equal(taskCreate.status, 201);
  const taskId = taskCreate.data.task._id;
  assert.equal((await request(`/tasks/${taskId}`, { token: memberToken, method: 'PUT', body: { assignee: ownerId } })).status, 403);
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1';
  process.env.EMAIL_FROM = 'DevTrack test <no-reply@example.test>';
  const assignment = await request(`/tasks/${taskId}`, { token: ownerToken, method: 'PUT', body: { assignee: memberRegistration.data.user.id } });
  assert.equal(assignment.status, 200);
  assert.equal(assignment.data.task.assignee.name, 'Demo Member');
  assert.equal(assignment.data.email.at(-1).reason, 'delivery_failed');
  process.env.SMTP_HOST = '';
  process.env.EMAIL_FROM = '';
  assert.equal((await request(`/tasks/${taskId}`, { token: memberToken, method: 'PUT', body: { status: 'In Progress' } })).status, 200);
  const filtered = await request('/tasks?search=release%20checklist&status=In%20Progress&priority=High', { token: memberToken });
  assert.equal(filtered.data.tasks.length, 1);
  assert.equal(filtered.data.tasks[0].assignee.name, 'Demo Member');
  const reassignment = await request(`/tasks/${taskId}`, { token: ownerToken, method: 'PUT', body: { assignee: ownerId } });
  assert.equal(reassignment.status, 200);
  assert.equal(reassignment.data.email.length, 2);
  assert.ok(reassignment.data.email.every(result => result.sent === false));
  assert.equal((await request(`/tasks/${taskId}`, { token: ownerToken, method: 'PUT', body: { assignee: '507f1f77bcf86cd799439011' } })).status, 400);
  assert.equal((await request(`/tasks/${taskId}`, { token: ownerToken, method: 'PUT', body: { assignee: memberRegistration.data.user.id } })).status, 200);
  const projectAfterTask = await request(`/projects/${projectId}`, { token: ownerToken });
  assert.equal(projectAfterTask.data.project.taskCount, 1);
  assert.equal(projectAfterTask.data.project.progress, 0);

  const secondTask = await request(`/projects/${projectId}/tasks`, { token: ownerToken, method: 'POST', body: { title: 'Prepare release announcement', assignee: memberRegistration.data.user.id } });
  assert.equal(secondTask.status, 201);
  assert.equal(secondTask.data.email.reason, 'email_not_configured');
  assert.equal((await request(`/projects/${projectId}/members/${memberRegistration.data.user.id}`, { token: memberToken, method: 'DELETE' })).status, 403);
  const removal = await request(`/projects/${projectId}/members/${memberRegistration.data.user.id}`, { token: ownerToken, method: 'DELETE' });
  assert.equal(removal.status, 200);
  assert.equal(removal.data.email.reason, 'email_not_configured');
  const unassigned = await Task.findById(secondTask.data.task._id);
  assert.equal(unassigned.assignee, null);
  assert.equal((await request(`/projects/${projectId}`, { token: memberToken })).status, 404);
  assert.equal((await request(`/tasks/${secondTask.data.task._id}`, { token: ownerToken, method: 'DELETE' })).status, 200);

  const deletion = await request(`/projects/${projectId}`, { token: ownerToken, method: 'DELETE' });
  assert.equal(deletion.status, 200);
  assert.equal(await Task.countDocuments({ project: projectId }), 0);

  const seedEnv = { ...process.env, MONGODB_URI: testUri, SMTP_HOST: '', EMAIL_FROM: '' };
  const seedScript = fileURLToPath(new URL('../scripts/seed-demo.js', import.meta.url));
  const runSeed = () => JSON.parse(execFileSync(process.execPath, [seedScript, '--email', 'owner@example.test'], { env: seedEnv, encoding: 'utf8' }));
  assert.deepEqual(runSeed(), { seededProjects: 10, seededTasks: 60, taskRecordsChecked: 60 });
  assert.deepEqual(runSeed(), { seededProjects: 10, seededTasks: 60, taskRecordsChecked: 60 });
  assert.equal(await Project.countDocuments({ owner: ownerId, demoSeedKey: { $regex: '^devtrack-demo-v1-project-' } }), 10);
  assert.equal(await Task.countDocuments({ demoSeedKey: { $regex: '^devtrack-demo-v1-task-' } }), 60);
  const seededDashboard = await request('/projects', { token: ownerToken });
  assert.equal(seededDashboard.data.projects.length, 10);
  assert.ok(seededDashboard.data.projects.every(project => project.taskCount === 6));
  const seededDetail = await request(`/projects/${seededDashboard.data.projects[0]._id}`, { token: ownerToken });
  assert.equal(seededDetail.data.tasks.length, 6);
  assert.equal(seededDetail.data.project.progress, 33);
  const seededSearch = await request('/tasks?search=developer%20documentation&priority=High', { token: ownerToken });
  assert.ok(seededSearch.data.tasks.length > 0);

  const collaborationSeed = fileURLToPath(new URL('../scripts/seed-two-user-demo.js', import.meta.url));
  const runCollaborationSeed = (...args) => JSON.parse(execFileSync(process.execPath, [collaborationSeed, '--second-email', 'member@example.test', ...args], { env: seedEnv, encoding: 'utf8' }));
  const collaborationCounts = { demoProjects: 10, demoTasks: 60, sharedProjects: 4, sharedAssignees: 2, sharedTaskAssignments: 24 };
  assert.deepEqual(runCollaborationSeed(), collaborationCounts);
  assert.deepEqual(runCollaborationSeed(), collaborationCounts);
  const primaryPrivate = await Project.findOne({ owner: ownerId, demoSeedKey: { $regex: '^two-user-demo-v1-primary-personal-' } });
  const secondPrivate = await Project.findOne({ owner: memberRegistration.data.user.id, demoSeedKey: { $regex: '^two-user-demo-v1-second-personal-' } });
  const sharedProject = await Project.findOne({ owner: ownerId, members: memberRegistration.data.user.id, demoSeedKey: { $regex: '^two-user-demo-v1-shared-' } });
  assert.equal((await request(`/projects/${sharedProject._id}`, { token: ownerToken })).status, 200);
  assert.equal((await request(`/projects/${sharedProject._id}`, { token: memberToken })).status, 200);
  assert.equal((await request(`/projects/${primaryPrivate._id}`, { token: memberToken })).status, 404);
  assert.equal((await request(`/projects/${secondPrivate._id}`, { token: ownerToken })).status, 404);
  assert.deepEqual((await request(`/tasks?projectId=${secondPrivate._id}`, { token: ownerToken })).data.tasks, []);
  const sharedTask = await Task.findOne({ project: sharedProject._id });
  assert.ok([ownerId, memberRegistration.data.user.id].includes(String(sharedTask.assignee)));
  assert.equal((await request(`/tasks/${sharedTask._id}`, { token: memberToken, method: 'PUT', body: { status: 'Review' } })).status, 200);
  const primaryProjects = await request('/projects', { token: ownerToken });
  const memberProjects = await request('/projects', { token: memberToken });
  assert.ok(primaryProjects.data.projects.some(project => project._id === sharedProject._id.toString()));
  assert.ok(memberProjects.data.projects.some(project => project._id === sharedProject._id.toString()));

  const cleanupResult = runCollaborationSeed('--cleanup');
  assert.deepEqual(cleanupResult, { removedProjects: 10, removedTasks: 60, retainedProjects: 0 });
  assert.equal(await Project.countDocuments({ owner: ownerId, demoSeedKey: { $regex: '^devtrack-demo-v1-project-' } }), 10);
  assert.equal(await Project.countDocuments({ demoSeedKey: { $regex: '^two-user-demo-v1-' } }), 0);
  assert.equal(await User.countDocuments(), 2);
});
