import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const base = (__ENV.DEVTRACK_BASE_URL || 'http://127.0.0.1:5100/api').replace(/\/$/, '');
const errors = new Counter('devtrack_workflow_errors');
const profile = Number(__ENV.LOAD_TEST_VUS || 100);
const duration = __ENV.LOAD_TEST_HOLD || '1m';
const stages = [
  { target: Math.min(profile, 100), duration: '30s' },
  { target: Math.min(profile, 100), duration },
  ...(profile > 100 ? [{ target: 250, duration: '45s' }, { target: 250, duration }, ...(profile > 250 ? [{ target: 500, duration: '60s' }, { target: 500, duration }, ...(profile > 500 ? [{ target: 1000, duration: '90s' }, { target: 1000, duration }] : [])] : [])] : []),
  { target: 0, duration: '20s' },
];

export const options = {
  stages,
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.02', abortOnFail: true, delayAbortEval: '30s' }],
    http_req_duration: [{ threshold: 'p(95)<2000', abortOnFail: true, delayAbortEval: '60s' }],
  },
};

function request(method, path, token, body, name) {
  const response = http.request(method, `${base}${path}`, body ? JSON.stringify(body) : null, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    tags: { name }, timeout: '10s',
  });
  if (!check(response, { [`${name} status is successful`]: (r) => r.status >= 200 && r.status < 300 })) errors.add(1, { endpoint: name });
  return response;
}

export function setup() {
  for (const key of ['LOAD_TEST_PRIMARY_EMAIL', 'LOAD_TEST_PRIMARY_PASSWORD', 'LOAD_TEST_SECOND_EMAIL', 'LOAD_TEST_SECOND_PASSWORD']) {
    if (!__ENV[key]) throw new Error(`Required environment variable ${key} is missing.`);
  }
  return { startedAt: new Date().toISOString() };
}

export default function () {
  const useSecond = __VU % 2 === 0;
  const email = __ENV[useSecond ? 'LOAD_TEST_SECOND_EMAIL' : 'LOAD_TEST_PRIMARY_EMAIL'];
  const password = __ENV[useSecond ? 'LOAD_TEST_SECOND_PASSWORD' : 'LOAD_TEST_PRIMARY_PASSWORD'];
  const login = http.post(`${base}/auth/login`, JSON.stringify({ email, password }), {
    headers: { 'Content-Type': 'application/json' }, tags: { name: 'auth_login' }, timeout: '10s',
  });
  if (!check(login, { 'login succeeds': (r) => r.status === 200 && Boolean(r.json('token')) })) {
    errors.add(1, { endpoint: 'auth_login' });
    sleep(2);
    return;
  }
  const token = login.json('token');
  sleep(0.5 + Math.random());
  request('GET', '/auth/me', token, null, 'auth_me');
  sleep(0.5 + Math.random());
  const projectsResponse = request('GET', '/projects', token, null, 'projects_list');
  const projects = projectsResponse.json('projects') || [];
  if (projects.length) {
    const project = projects[__VU % projects.length];
    sleep(0.5 + Math.random());
    request('GET', `/projects/${project._id}`, token, null, 'project_detail');
    request('GET', `/projects/${project._id}/tasks`, token, null, 'project_tasks');
    sleep(0.5 + Math.random());
    request('GET', `/tasks?projectId=${encodeURIComponent(project._id)}`, token, null, 'tasks_list');
    request('GET', `/tasks?search=review&priority=Medium`, token, null, 'tasks_search_filter');
    const tasksResponse = request('GET', `/tasks?projectId=${encodeURIComponent(project._id)}`, token, null, 'tasks_for_update');
    const tasks = tasksResponse.json('tasks') || [];
    if (tasks.length && String(project.owner?._id || project.owner) === String(login.json('user.id'))) {
      const task = tasks[__VU % tasks.length];
      const next = task.status === 'In Progress' ? 'Review' : 'In Progress';
      request('PUT', `/tasks/${task._id}`, token, { status: next }, 'task_status_update');
    }
  }
  sleep(1 + Math.random() * 2);
}
