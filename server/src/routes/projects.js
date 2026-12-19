import { Router } from 'express';
import mongoose from 'mongoose';
import Project from '../models/Project.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { hasProjectAccess, isOwner, projectProgress } from '../domain.js';
import { projectUrl, sendNotification } from '../services/email.js';

const router = Router();
const validId = (id) => mongoose.isValidObjectId(id);
const accessScope = (userId) => ({ $or: [{ owner: userId }, { members: userId }] });
const accessibleProject = (id, userId) => Project.findOne({ _id: id, ...accessScope(userId) });
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value || '');

router.get('/', async (req, res) => {
  const projects = await Project.find(accessScope(req.user._id)).populate('owner', 'name email').populate('members', 'name email').sort({ updatedAt: -1 });
  const ids = projects.map((project) => project._id);
  const stats = await Task.aggregate([
    { $match: { project: { $in: ids } } },
    { $group: { _id: '$project', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'Done'] }, 1, 0] } } } }
  ]);
  const byId = new Map(stats.map((item) => [String(item._id), item]));
  res.json({ projects: projects.map((project) => {
    const stat = byId.get(String(project._id)) || { total: 0, done: 0 };
    return { ...project.toObject(), taskCount: stat.total, completedCount: stat.done, progress: projectProgress(stat.total, stat.done) };
  }) });
});

router.post('/', async (req, res) => {
  if (!req.body.title?.trim()) return res.status(400).json({ message: 'Project title is required.' });
  const project = await Project.create({ title: req.body.title, description: req.body.description || '', owner: req.user._id });
  res.status(201).json({ project: { ...project.toObject(), taskCount: 0, completedCount: 0, progress: 0 } });
});

router.get('/:id/members', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.id, req.user._id).populate('owner', 'name email').populate('members', 'name email');
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ owner: project.owner, members: project.members });
});

router.post('/:id/members', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.id, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can invite members.' });
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ message: 'Enter a valid email address.' });
  const member = await User.findOne({ email }).select('_id name email');
  if (!member) return res.status(404).json({ message: 'No registered user has that email.' });
  if (isOwner(project.owner, member._id)) return res.status(400).json({ message: 'The project owner is already a member.' });
  const updatedProject = await Project.findOneAndUpdate(
    { _id: project._id, owner: req.user._id, members: { $ne: member._id } },
    { $addToSet: { members: member._id } },
    { returnDocument: 'after' }
  );
  if (!updatedProject) return res.status(409).json({ message: 'That user is already a project member.' });
  const emailResult = await sendNotification({
    to: member.email,
    subject: `Project invitation: ${project.title}`,
    text: `${req.user.name} added you to “${project.title}”. Open the project: ${projectUrl(project._id)}`
  });
  res.status(201).json({ member, members: await User.find({ _id: { $in: updatedProject.members } }).select('_id name email'), email: emailResult });
});

router.delete('/:id/members/:memberId', async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.memberId)) return res.status(400).json({ message: 'Invalid project or member ID.' });
  const project = await accessibleProject(req.params.id, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can remove members.' });
  const member = await User.findById(req.params.memberId).select('_id name email');
  if (!member || !project.members.some((id) => isOwner(id, member._id))) return res.status(404).json({ message: 'Project member not found.' });
  const removal = await Project.updateOne({ _id: project._id, owner: req.user._id, members: member._id }, { $pull: { members: member._id } });
  if (!removal.modifiedCount) return res.status(404).json({ message: 'Project member not found.' });
  await Task.updateMany({ project: project._id, assignee: member._id }, { $set: { assignee: null } });
  const emailResult = await sendNotification({
    to: member.email,
    subject: `Removed from project: ${project.title}`,
    text: `You have been removed from “${project.title}”.`
  });
  const latestProject = await Project.findById(project._id).select('members');
  res.json({ message: 'Member removed and their task assignments cleared.', members: await User.find({ _id: { $in: latestProject?.members || [] } }).select('_id name email'), email: emailResult });
});

router.get('/:projectId/tasks', async (req, res) => {
  if (!validId(req.params.projectId)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.projectId, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ tasks: await Task.find({ project: project._id }).populate('assignee', 'name email').sort({ updatedAt: -1 }) });
});

router.post('/:projectId/tasks', async (req, res) => {
  if (!validId(req.params.projectId)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.projectId, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!req.body.title?.trim()) return res.status(400).json({ message: 'Task title is required.' });
  let assignee = null;
  if (req.body.assignee) {
    if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can assign tasks.' });
    if (!validId(req.body.assignee)) return res.status(400).json({ message: 'Invalid assignee ID.' });
    if (!hasProjectAccess(project, req.body.assignee)) return res.status(400).json({ message: 'Assignee must be a project member.' });
    assignee = req.body.assignee;
  }
  const task = await Task.create({ title: req.body.title, description: req.body.description || '', status: req.body.status, priority: req.body.priority, dueDate: req.body.dueDate || null, project: project._id, assignee });
  await task.populate('assignee', 'name email');
  let email = { sent: false, reason: 'not_applicable' };
  if (assignee) email = await sendNotification({ to: task.assignee.email, subject: `Task assigned: ${task.title}`, text: `${req.user.name} assigned you “${task.title}” in ${project.title}. ${projectUrl(project._id)}` });
  res.status(201).json({ task, email });
});

router.get('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.id, req.user._id).populate('owner', 'name email').populate('members', 'name email');
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  const tasks = await Task.find({ project: project._id }).populate('assignee', 'name email').sort({ updatedAt: -1 });
  const done = tasks.filter((task) => task.status === 'Done').length;
  res.json({ project: { ...project.toObject(), taskCount: tasks.length, completedCount: done, progress: projectProgress(tasks.length, done) }, tasks });
});

router.put('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.id, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can edit this project.' });
  if (req.body.title !== undefined && !req.body.title.trim()) return res.status(400).json({ message: 'Project title is required.' });
  if (req.body.title !== undefined) project.title = req.body.title;
  if (req.body.description !== undefined) project.description = req.body.description;
  await project.save();
  res.json({ project });
});

router.delete('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid project ID.' });
  const project = await accessibleProject(req.params.id, req.user._id);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  if (!isOwner(project.owner, req.user._id)) return res.status(403).json({ message: 'Only the project owner can delete this project.' });
  await Project.deleteOne({ _id: project._id, owner: req.user._id });
  await Task.deleteMany({ project: project._id });
  res.json({ message: 'Project and its tasks deleted.' });
});

export default router;
