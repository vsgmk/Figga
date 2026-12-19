import { useState } from 'react';
import { Trash2, UserPlus, Users } from 'lucide-react';

const api = async (path, options = {}) => {
  const token = localStorage.getItem('devtrack_token');
  const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
  return data;
};

export default function ProjectMembers({ project, ownerCanManage, onUpdated, onNotice }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const addMember = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api(`/projects/${project._id}/members`, { method: 'POST', body: JSON.stringify({ email }) });
      setEmail('');
      onNotice(result.email?.sent ? 'Member invited and email sent.' : 'Member added. Email was not sent.');
      await onUpdated();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const removeMember = async (member) => {
    if (!window.confirm(`Remove ${member.name} from this project? Their task assignments will be cleared.`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await api(`/projects/${project._id}/members/${member._id}`, { method: 'DELETE' });
      onNotice(result.email?.sent ? 'Member removed and email sent.' : 'Member removed. Email was not sent.');
      await onUpdated();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <section className="panel member-panel">
    <div className="panel-heading"><div><h2><Users size={16} />Project members</h2><p>People who can access this project and its tasks</p></div><span className="toolbar-count">{(project.members?.length || 0) + 1} members</span></div>
    <div className="member-list">
      {project.owner && <div className="member-row"><span className="member-avatar">{project.owner.name?.slice(0, 1).toUpperCase() || 'O'}</span><span className="member-text"><b>{project.owner.name || 'Project owner'}</b><small>{project.owner.email || ''}</small></span><span className="owner-pill">Owner</span></div>}
      {(project.members || []).map(member => <div className="member-row" key={member._id}><span className="member-avatar member-color">{member.name?.slice(0, 1).toUpperCase() || 'M'}</span><span className="member-text"><b>{member.name}</b><small>{member.email}</small></span>{ownerCanManage && <button className="icon-button danger-hover" disabled={busy} title={`Remove ${member.name}`} onClick={() => removeMember(member)}><Trash2 size={15} /></button>}</div>)}
    </div>
    {ownerCanManage && <form className="member-invite" onSubmit={addMember}><div className="search-box"><input type="email" required placeholder="Invite a registered user by email" value={email} onChange={e => setEmail(e.target.value)} /></div><button className="button secondary" disabled={busy}><UserPlus size={15} />{busy ? 'Working…' : 'Add member'}</button></form>}
    {error && <div className="error-box member-error">{error}</div>}
  </section>;
}
