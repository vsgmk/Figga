import { Router } from 'express';
import mongoose from 'mongoose';
import Project from '../models/Project.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { hasProjectAccess, isOwner, scopedTaskFilters, taskFilters } from '../domain.js';
import { projectUrl, sendNotification } from '../services/email.js';

const router = Router();
const validId = (id) => mongoose.isValidObjectId(id);
const fields = (body) => ({
  ...(body.title !== undefined && { title: body.title }),
  ...(body.description !== undefined && { description: body.description }),
  ...(body.status !== undefined && { status: body.status }),
  ...(body.priority !== undefined && { priority: body.priority }),
  ...(body.dueDate !== undefined && { dueDate: body.dueDate || null }),
  ...(body.assignee !== undefined && { assignee: body.assignee || null })
});

router.get('/', async (req, res) => {
  const projects = await Project.find({ $or: [{ owner: req.user._id }, { members: req.user._id }] }).select('_id');
  const ownedProjectIds = projects.map((project) => project._id);
  const filter = scopedTaskFilters(req.query, ownedProjectIds);
  if (!filter) return res.json({ tasks: [] });
  const tasks = await Task.find(filter).populate('project', 'title owner members').populate('assignee', 'name email').sort({ updatedAt: -1 });
  res.json({ tasks });
});

router.get('/project/:projectId', async (req, res) => {
  if (!validId(req.params.projectId)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await Project.findOne({ _id: req.params.projectId, $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ tasks: await Task.find({ project: project._id }).populate('assignee', 'name email').sort({ updatedAt: -1 }) });
});

router.post('/project/:projectId', async (req, res) => {
  if (!validId(req.params.projectId)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await Project.findOne({ _id: req.params.projectId, $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!req.body.title?.trim()) return res.status(400).json({ message: 'Task title is required.' });
  let assignee = null;
  if (req.body.assignee) {
    if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can assign tasks.' });
    if (!validId(req.body.assignee) || !hasProjectAccess(project, req.body.assignee)) return res.status(400).json({ message: 'Assignee must be a project member.' });
    assignee = req.body.assignee;
  }
  const task = await Task.create({ ...fields(req.body), project: project._id, assignee });
  await task.populate('assignee', 'name email');
  const email = assignee ? await sendNotification({ to: task.assignee.email, subject: `Task assigned: ${task.title}`, text: `${req.user.name} assigned you “${task.title}” in ${project.title}. ${projectUrl(project._id)}` }) : { sent: false, reason: 'not_applicable' };
  res.status(201).json({ task, email });
});

router.put('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid task ID.' });
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  const project = await Project.findOne({ _id: task.project, $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project) return res.status(404).json({ message: 'Task not found.' });
  if (req.body.project) return res.status(400).json({ message: 'A task cannot be moved to another project.' });
  if (req.body.title !== undefined && !req.body.title.trim()) return res.status(400).json({ message: 'Task title is required.' });
  const previousAssignee = task.assignee ? String(task.assignee) : null;
  if (req.body.assignee !== undefined && String(req.body.assignee || '') !== (previousAssignee || '')) {
    if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can assign tasks.' });
    if (req.body.assignee && (!validId(req.body.assignee) || !hasProjectAccess(project, req.body.assignee))) return res.status(400).json({ message: 'Assignee must be a project member.' });
  }
  Object.assign(task, fields(req.body));
  await task.save();
  await task.populate('assignee', 'name email');
  const email = [];
  if (previousAssignee && previousAssignee !== (task.assignee ? String(task.assignee._id) : null)) {
    const previous = await User.findById(previousAssignee).select('email');
    if (previous) email.push(await sendNotification({ to: previous.email, subject: `Task reassigned: ${task.title}`, text: `The task “${task.title}” is no longer assigned to you. ${projectUrl(project._id)}` }));
  }
  const nextAssignee = task.assignee;
  if (nextAssignee && previousAssignee !== String(nextAssignee._id)) email.push(await sendNotification({ to: nextAssignee.email, subject: `${previousAssignee ? 'Task reassigned' : 'Task assigned'}: ${task.title}`, text: `${req.user.name} assigned you “${task.title}” in ${project.title}. ${projectUrl(project._id)}` }));
  res.json({ task, email });
});

router.delete('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid task ID.' });
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  const project = await Project.findOne({ _id: task.project, $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project) return res.status(404).json({ message: 'Task not found.' });
  await task.deleteOne();
  res.json({ message: 'Task deleted.' });
});

export default router;
