import test from 'node:test';
import assert from 'node:assert/strict';
import { hasProjectAccess, isOwner, projectProgress, scopedTaskFilters, taskFilters } from '../src/domain.js';

test('task filters search titles and descriptions and apply exact filters', () => {
  const filter = taskFilters({ search: '  release.*plan ', status: 'In Progress', priority: 'High', projectId: 'p1' });
  assert.equal(filter.$or[0].title.$regex, 'release\\.\\*plan');
  assert.deepEqual(filter.$or.map((part) => Object.keys(part)[0]), ['title', 'description']);
  assert.equal(filter.status, 'In Progress');
  assert.equal(filter.priority, 'High');
  assert.equal(filter.project, 'p1');
});

test('task filters ignore invalid enum values and blank searches', () => {
  assert.deepEqual(taskFilters({ search: ' ', status: 'Unknown', priority: 'Urgent' }), {});
});

test('project progress handles empty, partial, and complete projects', () => {
  assert.equal(projectProgress(0, 0), 0);
  assert.equal(projectProgress(3, 1), 33);
  assert.equal(projectProgress(4, 4), 100);
});

test('ownership compares database IDs and strings consistently', () => {
  assert.equal(isOwner({ toString: () => 'abc' }, 'abc'), true);
  assert.equal(isOwner('abc', 'xyz'), false);
});

test('task project filters cannot escape the authenticated user project scope', () => {
  assert.equal(scopedTaskFilters({ projectId: 'other-user-project' }, ['owned-project']), null);
  assert.deepEqual(scopedTaskFilters({ projectId: 'owned-project' }, ['owned-project']).project, 'owned-project');
  assert.deepEqual(scopedTaskFilters({}, ['first', 'second']).project, { $in: ['first', 'second'] });
});

test('project access includes the owner and current members only', () => {
  const project = { owner: 'owner-1', members: ['member-1'] };
  assert.equal(hasProjectAccess(project, 'owner-1'), true);
  assert.equal(hasProjectAccess(project, 'member-1'), true);
  assert.equal(hasProjectAccess(project, 'other-user'), false);
});
