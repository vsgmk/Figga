import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Project from '../src/models/Project.js';
import Task from '../src/models/Task.js';
import User from '../src/models/User.js';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../.env') });

const seedPrefix = 'devtrack-demo-v1';
const projects = [
  { title: 'Personal Portfolio Refresh', description: 'Refresh the portfolio narrative, case studies, and responsive presentation for upcoming opportunities.', tasks: ['Audit current portfolio content', 'Select three case studies', 'Draft project summaries', 'Build responsive project grid', 'Review accessibility and metadata', 'Publish portfolio update'] },
  { title: 'Sprint Planner', description: 'Shape a lightweight planning workflow for weekly engineering goals and team check-ins.', tasks: ['Map the weekly planning flow', 'Define sprint goal fields', 'Create planning board layout', 'Add carryover task handling', 'Test a sample sprint', 'Document team workflow'] },
  { title: 'API Observability', description: 'Improve service visibility with structured logs, useful health checks, and actionable alerts.', tasks: ['Inventory key API routes', 'Define request log fields', 'Add health endpoint checks', 'Review error response patterns', 'Create alert thresholds', 'Write incident runbook'] },
  { title: 'Mobile Onboarding', description: 'Reduce friction in first-run setup with clear guidance and a focused mobile experience.', tasks: ['Review onboarding drop-off notes', 'Sketch first-run screens', 'Write welcome and help copy', 'Implement responsive setup steps', 'Test on small screens', 'Review onboarding analytics'] },
  { title: 'Design System Library', description: 'Consolidate reusable interface patterns, tokens, and guidance for consistent product screens.', tasks: ['Inventory existing UI patterns', 'Agree on color and spacing tokens', 'Document form controls', 'Build button variants', 'Review contrast and focus states', 'Publish component guidance'] },
  { title: 'Customer Feedback Portal', description: 'Create a clear path for collecting, triaging, and responding to customer product feedback.', tasks: ['Define feedback categories', 'Design submission experience', 'Add triage ownership rules', 'Prototype status updates', 'Run feedback workflow review', 'Prepare launch checklist'] },
  { title: 'Release Readiness', description: 'Coordinate final checks, release notes, and follow-up monitoring for the next product launch.', tasks: ['Confirm release scope', 'Review open defects', 'Prepare release notes', 'Verify deployment checklist', 'Plan post-release monitoring', 'Share launch summary'] },
  { title: 'Data Insights Workspace', description: 'Make key product signals easier to explore with a compact, trusted analytics workspace.', tasks: ['Select core product metrics', 'Document metric definitions', 'Sketch insights overview', 'Validate event data quality', 'Build trend comparisons', 'Review dashboard with stakeholders'] },
  { title: 'Developer Documentation', description: 'Help engineers get started faster with practical setup, API, and troubleshooting documentation.', tasks: ['Audit developer setup steps', 'Document local environment', 'Add API request examples', 'Review configuration reference', 'Test a fresh setup', 'Publish troubleshooting guide'] },
  { title: 'Accessibility Improvements', description: 'Improve keyboard access, semantic structure, and assistive technology support across core flows.', tasks: ['Audit keyboard navigation', 'Review screen reader labels', 'Fix focus visibility gaps', 'Check color contrast', 'Test authentication flows', 'Record accessibility follow-ups'] }
];
const statusCycle = ['Done', 'In Progress', 'Review', 'Todo', 'Todo', 'Done'];
const priorityCycle = ['Medium', 'High', 'Medium', 'Low', 'High', 'Low'];
const dueOffsets = [-4, -1, 2, 5, 9, 14];

function targetEmail() {
  const args = process.argv.slice(2);
  const index = args.indexOf('--email');
  return (index >= 0 ? args[index + 1] : process.env.DEMO_USER_EMAIL)?.trim().toLowerCase();
}

async function main() {
  const email = targetEmail();
  if (!email) throw new Error('Provide --email <registered-user-email> or DEMO_USER_EMAIL.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured.');
  const user = await User.findOne({ email }).select('_id');
  if (!user) throw new Error('The requested demo account is not registered.');
  let taskCount = 0;
  for (let projectIndex = 0; projectIndex < projects.length; projectIndex += 1) {
    const definition = projects[projectIndex];
    const projectKey = `${seedPrefix}-project-${String(projectIndex + 1).padStart(2, '0')}`;
    const project = await Project.findOneAndUpdate(
      { owner: user._id, demoSeedKey: projectKey },
      { $setOnInsert: { owner: user._id, title: definition.title, description: definition.description, demoSeedKey: projectKey, members: [] } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    const base = new Date();
    base.setUTCHours(12, 0, 0, 0);
    for (let taskIndex = 0; taskIndex < definition.tasks.length; taskIndex += 1) {
      const dueDate = new Date(base);
      dueDate.setUTCDate(dueDate.getUTCDate() + dueOffsets[taskIndex]);
      await Task.updateOne(
        { project: project._id, demoSeedKey: `${seedPrefix}-task-${String(taskIndex + 1).padStart(2, '0')}` },
        { $setOnInsert: {
          project: project._id,
          demoSeedKey: `${seedPrefix}-task-${String(taskIndex + 1).padStart(2, '0')}`,
          title: definition.tasks[taskIndex],
          description: `Complete this step as part of ${definition.title.toLowerCase()}. Capture decisions and follow-ups in the project notes.`,
          status: statusCycle[taskIndex],
          priority: priorityCycle[taskIndex],
          dueDate
        } },
        { upsert: true, setDefaultsOnInsert: true }
      );
      taskCount += 1;
    }
  }
  const createdProjects = await Project.countDocuments({ owner: user._id, demoSeedKey: { $regex: `^${seedPrefix}-project-` } });
  const createdTasks = await Task.countDocuments({ project: { $in: await Project.find({ owner: user._id, demoSeedKey: { $regex: `^${seedPrefix}-project-` } }).distinct('_id') }, demoSeedKey: { $regex: `^${seedPrefix}-task-` } });
  console.log(JSON.stringify({ seededProjects: createdProjects, seededTasks: createdTasks, taskRecordsChecked: taskCount }));
}

try {
  await mongoose.connect(process.env.MONGODB_URI);
  await main();
} catch (error) {
  console.error('Demo seed failed:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
