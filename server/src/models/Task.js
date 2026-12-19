import mongoose from 'mongoose';
import { STATUSES, PRIORITIES } from '../domain.js';

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 3000, default: '' },
  status: { type: String, enum: STATUSES, default: 'Todo' },
  priority: { type: String, enum: PRIORITIES, default: 'Medium' },
  dueDate: { type: Date, default: null },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  demoSeedKey: { type: String, default: undefined, select: false }
}, { timestamps: true });

taskSchema.index({ project: 1, demoSeedKey: 1 }, { unique: true, partialFilterExpression: { demoSeedKey: { $type: 'string' } } });

export default mongoose.model('Task', taskSchema);
