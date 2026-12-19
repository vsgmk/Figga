import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Project from '../src/models/Project.js';
import Task from '../src/models/Task.js';
import User from '../src/models/User.js';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../.env') });

const seedPrefix = 'two-user-demo-v1';
const projects = [
  { group: 'primary-personal', title: 'Portfolio Case Study Refresh', description: 'Polish selected case studies and make the portfolio ready for review.', tasks: ['Select the strongest case studies', 'Gather project screenshots', 'Draft a concise project story', 'Update the portfolio layout', 'Check mobile presentation', 'Review final copy'] },
  { group: 'primary-personal', title: 'Weekly Engineering Planner', description: 'Plan weekly engineering priorities and track follow-up work.', tasks: ['Collect this week’s priorities', 'Break work into deliverable tasks', 'Review dependency risks', 'Schedule a midweek check-in', 'Capture carryover work', 'Summarize the sprint outcome'] },
  { group: 'primary-personal', title: 'API Reliability Review', description: 'Review API health, error handling, and operational readiness.', tasks: ['Map the busiest API routes', 'Review recent error patterns', 'Document health checks', 'Define alert thresholds', 'Test recovery instructions', 'Share reliability recommendations'] },
  { group: 'second-personal', title: 'Customer Research Notes', description: 'Organize interview findings into clear product opportunities.', tasks: ['Prepare the interview guide', 'Schedule participant sessions', 'Tag interview observations', 'Group repeated pain points', 'Draft opportunity statements', 'Share a research readout'] },
  { group: 'second-personal', title: 'Product Learning Hub', description: 'Create practical learning material for new product contributors.', tasks: ['Outline core product concepts', 'Write a getting-started guide', 'Add examples and screenshots', 'Review terminology for clarity', 'Test the learning path', 'Publish the updated guide'] },
  { group: 'second-personal', title: 'Quarterly Metrics Review', description: 'Validate product measures and prepare the quarterly review.', tasks: ['Confirm metric definitions', 'Check event data coverage', 'Compare quarter-over-quarter trends', 'Explain significant changes', 'Draft review charts', 'Prepare discussion notes'] },
  { group: 'shared', title: 'Mobile Onboarding Improvements', description: 'Improve the first-run experience through clear steps and shared feedback.', tasks: ['Review onboarding feedback', 'Agree on the first-run goals', 'Sketch the setup flow', 'Write concise guidance text', 'Test the mobile interaction', 'Review completion metrics'] },
  { group: 'shared', title: 'Design System Foundations', description: 'Align on reusable design patterns, tokens, and accessibility checks.', tasks: ['Audit current components', 'Agree on spacing and color tokens', 'Document form patterns', 'Build button examples', 'Check keyboard focus states', 'Publish component guidance'] },
  { group: 'shared', title: 'Release Readiness Checklist', description: 'Coordinate quality checks, release communication, and post-release monitoring.', tasks: ['Confirm the release scope', 'Review open issues', 'Validate deployment steps', 'Draft release notes', 'Plan post-release monitoring', 'Share the launch summary'] },
  { group: 'shared', title: 'Customer Feedback Portal', description: 'Create a consistent workflow for collecting and acting on customer feedback.', tasks: ['Define feedback categories', 'Review intake questions', 'Agree on triage ownership', 'Prototype status updates', 'Test the response workflow', 'Prepare the launch checklist'] }
];
const statuses = ['Todo', 'In Progress', 'Review', 'Done', 'Todo', 'In Progress'];
const priorities = ['High', 'Medium', 'Low', 'Medium', 'High', 'Low'];
const dueOffsets = [-2, 1, 4, 7, 11, 16];

function option(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? '' : process.argv[index + 1] || '';
}

async function resolvePrimary() {
  const explicitEmail = (option('--primary-email') || process.env.PRIMARY_ACCOUNT_EMAIL || '').trim().toLowerCase();
  if (explicitEmail) return User.findOne({ email: explicitEmail }).select('_id name email');
  const ownerIds = await Project.distinct('owner', { demoSeedKey: { $regex: `^devtrack-demo-v1-project-` } });
  if (ownerIds.length !== 1) throw new Error('Could not resolve one primary account from the existing demo seed; provide --primary-email.');
  return User.findById(ownerIds[0]).select('_id name email');
}

function toDueDate(offset) {
  const date = new Date();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offset);
  return date;
}

export async function seedTwoUserDemo({ primaryEmail, secondEmail, cleanup = false }) {
  const primary = primaryEmail
    ? await User.findOne({ email: primaryEmail.trim().toLowerCase() }).select('_id name email')
    : await resolvePrimary();
  const second = await User.findOne({ email: secondEmail.trim().toLowerCase() }).select('_id name email');
  if (!primary) throw new Error('Primary registered account was not found.');
  if (!second) throw new Error('Second registered account was not found.');
  if (String(primary._id) === String(second._id)) throw new Error('Primary and second account must be different users.');

  const scope = { $or: [{ owner: primary._id }, { owner: second._id }] };
  const seededProjects = await Project.find({ ...scope, demoSeedKey: { $regex: `^${seedPrefix}-` } }).select('_id owner demoSeedKey');
  const projectIds = seededProjects.map((project) => project._id);

  if (cleanup) {
    const taskResult = await Task.deleteMany({ project: { $in: projectIds }, demoSeedKey: { $regex: `^${seedPrefix}-task-` } });
    let removedProjects = 0;
    let retainedProjects = 0;
    for (const project of seededProjects) {
      const remainingTasks = await Task.countDocuments({ project: project._id });
      if (remainingTasks === 0) {
        const result = await Project.deleteOne({ _id: project._id, demoSeedKey: project.demoSeedKey });
        removedProjects += result.deletedCount;
      } else retainedProjects += 1;
    }
    return { removedProjects, removedTasks: taskResult.deletedCount, retainedProjects };
  }

  for (let index = 0; index < projects.length; index += 1) {
    const definition = projects[index];
    const isSecondPersonal = definition.group === 'second-personal';
    const owner = isSecondPersonal ? second : primary;
    const key = `${seedPrefix}-${definition.group}-${String(projects.filter((item, itemIndex) => item.group === definition.group && itemIndex <= index).length).padStart(2, '0')}`;
    const project = await Project.findOneAndUpdate(
      { owner: owner._id, demoSeedKey: key },
      { $setOnInsert: { owner: owner._id, title: `[Two-user Demo] ${definition.title}`, description: definition.description, demoSeedKey: key, members: [] } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    if (definition.group === 'shared') await Project.updateOne({ _id: project._id, owner: primary._id }, { $addToSet: { members: second._id } });

    for (let taskIndex = 0; taskIndex < definition.tasks.length; taskIndex += 1) {
      const sharedAssignee = taskIndex % 2 === 0 ? primary : second;
      const assignee = definition.group === 'shared' ? sharedAssignee : owner;
      const taskKey = `${seedPrefix}-task-${definition.group}-${String(index + 1).padStart(2, '0')}-${String(taskIndex + 1).padStart(2, '0')}`;
      await Task.updateOne(
        { project: project._id, demoSeedKey: taskKey },
        { $setOnInsert: {
          project: project._id,
          demoSeedKey: taskKey,
          title: definition.tasks[taskIndex],
          description: `Work through this step for ${definition.title.toLowerCase()}. Record decisions, evidence, and follow-up actions.`,
          status: statuses[(taskIndex + index) % statuses.length],
          priority: priorities[(taskIndex + index) % priorities.length],
          dueDate: toDueDate(dueOffsets[taskIndex]),
          assignee: assignee._id
        } },
        { upsert: true, setDefaultsOnInsert: true }
      );
    }
  }

  const ownedSeedProjectCount = await Project.countDocuments({ ...scope, demoSeedKey: { $regex: `^${seedPrefix}-` } });
  const seededIds = await Project.find({ ...scope, demoSeedKey: { $regex: `^${seedPrefix}-` } }).distinct('_id');
  const seededTaskCount = await Task.countDocuments({ project: { $in: seededIds }, demoSeedKey: { $regex: `^${seedPrefix}-task-` } });
  const sharedIds = await Project.find({ owner: primary._id, members: second._id, demoSeedKey: { $regex: `^${seedPrefix}-shared-` } }).distinct('_id');
  const sharedAssignmentCounts = await Task.aggregate([
    { $match: { project: { $in: sharedIds } } },
    { $group: { _id: '$assignee', count: { $sum: 1 } } }
  ]);
  return { demoProjects: ownedSeedProjectCount, demoTasks: seededTaskCount, sharedProjects: sharedIds.length, sharedAssignees: sharedAssignmentCounts.length, sharedTaskAssignments: sharedAssignmentCounts.reduce((total, item) => total + item.count, 0) };
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured.');
  const secondEmail = (option('--second-email') || process.env.SECOND_ACCOUNT_EMAIL || '').trim().toLowerCase();
  if (!secondEmail) throw new Error('Provide --second-email <registered-user-email> or SECOND_ACCOUNT_EMAIL.');
  const primaryEmail = (option('--primary-email') || process.env.PRIMARY_ACCOUNT_EMAIL || '').trim().toLowerCase();
  const result = await seedTwoUserDemo({ primaryEmail, secondEmail, cleanup: process.argv.includes('--cleanup') });
  console.log(JSON.stringify(result));
}

try {
  await mongoose.connect(process.env.MONGODB_URI);
  await main();
} catch (error) {
  console.error('Two-user demo operation failed:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
