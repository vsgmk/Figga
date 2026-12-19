export const STATUSES = ['Todo', 'In Progress', 'Review', 'Done'];
export const PRIORITIES = ['Low', 'Medium', 'High'];

export function taskFilters(query = {}) {
  const filter = {};
  if (query.status && STATUSES.includes(query.status)) filter.status = query.status;
  if (query.priority && PRIORITIES.includes(query.priority)) filter.priority = query.priority;
  if (query.projectId) filter.project = query.projectId;
  if (query.search?.trim()) {
    const term = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ title: { $regex: term, $options: 'i' } }, { description: { $regex: term, $options: 'i' } }];
  }
  return filter;
}

export function scopedTaskFilters(query = {}, ownedProjectIds = []) {
  const filter = taskFilters(query);
  delete filter.project;
  if (query.projectId) {
    const ownedProject = ownedProjectIds.find((id) => String(id) === String(query.projectId));
    if (!ownedProject) return null;
    filter.project = ownedProject;
  } else {
    filter.project = { $in: ownedProjectIds };
  }
  return filter;
}

export function projectProgress(total, done) {
  return total ? Math.round((done / total) * 100) : 0;
}

export function isOwner(ownerId, userId) {
  return String(ownerId) === String(userId);
}

export function hasProjectAccess(project, userId) {
  return isOwner(project.owner?._id || project.owner, userId)
    || (project.members || []).some((member) => isOwner(member?._id || member, userId));
}
