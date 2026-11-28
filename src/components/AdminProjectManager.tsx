import { useState } from 'react';
import { Project, User } from '../types';
import { Building2, UserCheck, ShieldCheck, UserPlus, HardHat, AlertCircle, Plus, Mail, KeyRound } from 'lucide-react';
import SiteManagerCredentialsDialog, { CredentialsDialogData } from './SiteManagerCredentialsDialog';

interface AdminProjectManagerProps {
  projects: Project[];
  users: User[];
  onAssignManager: (projectId: string, managerUser: User) => void;
  onOpenAddProject: () => void;
  onOpenAddSiteManager: () => void;
}

export default function AdminProjectManager({
  projects,
  users,
  onAssignManager,
  onOpenAddProject,
  onOpenAddSiteManager,
}: AdminProjectManagerProps) {
  // Confirmation pop-up (details + confirm button); the login details are then emailed to the site manager
  const [confirmData, setConfirmData] = useState<CredentialsDialogData | null>(null);

  const siteManagers = users.filter((u) => u.role === 'site_manager');

  // Assign a site manager to a site: confirm first, then save and email their login details
  const handleManagerSelectChange = (projectId: string, managerUserId: string) => {
    const managerUser = siteManagers.find((u) => u.id === managerUserId);
    const targetProject = projects.find((p) => p.id === projectId);
    if (!managerUser || !targetProject) return;
    setConfirmData({
      title: `Assign site manager to ${targetProject.name}`,
      managerName: managerUser.name,
      managerEmail: managerUser.email,
      password: managerUser.password || '',
      sites: [{ name: targetProject.name, location: targetProject.location, startDate: targetProject.startDate, status: targetProject.status }],
      confirmLabel: 'Assign',
      onConfirm: () => onAssignManager(projectId, managerUser),
    });
  };

  // Send a site manager their login details again (e.g. they lost the email)
  const handleResendCredentials = (m: User) => {
    const assignedProjects = projects.filter((p) => p.managerId === m.id);
    setConfirmData({
      title: `Email login details to ${m.name}`,
      managerName: m.name,
      managerEmail: m.email,
      password: m.password || '',
      sites: assignedProjects.map((p) => ({ name: p.name, location: p.location, startDate: p.startDate, status: p.status })),
      confirmLabel: 'Send email',
    });
  };

  const assignedCount = projects.filter((p) => p.managerId || siteManagers.some((u) => u.name === p.manager)).length;

  return (
    <div className="space-y-5 animate-in fade-in duration-200" id="admin-project-manager-container">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Site Operations &amp; Manager Assignments</h1>
            <p className="text-xs text-slate-500">
              Assign site managers to construction sites. Assigned site managers get exclusive access to log stock for their site.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            id="btn-admin-add-sm"
            onClick={onOpenAddSiteManager}
            className="px-4 py-2.5 rounded-lg border border-[#23408e] text-[#23408e] bg-white hover:bg-[#f5f8fd] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <UserPlus size={16} />
            Register Site Manager
          </button>
          <button
            id="btn-admin-add-project"
            onClick={onOpenAddProject}
            className="px-4 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plus size={16} />
            Mobilize New Project
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Project Sites', value: projects.length, hint: 'Registered sites', cls: 'text-slate-900' },
          { label: 'Site Managers', value: siteManagers.length, hint: 'With login credentials', cls: 'text-slate-900' },
          { label: 'Assigned Sites', value: assignedCount, hint: 'Exclusive access active', cls: 'text-emerald-700' },
          { label: 'Unassigned Sites', value: projects.length - assignedCount, hint: 'Need a site manager', cls: projects.length - assignedCount ? 'text-amber-700' : 'text-slate-900' },
        ].map((k) => (
          <div key={k.label} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{k.label}</span>
            <p className={`text-2xl font-bold mt-1 ${k.cls}`}>{k.value}</p>
            <span className="text-[11px] text-slate-500">{k.hint}</span>
          </div>
        ))}
      </div>

      {/* Projects Assignment Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
            <Building2 size={16} className="text-[#23408e]" /> Site - Manager Binding Matrix ({projects.length} Sites)
          </h3>
          <span className="text-xs text-slate-500">{siteManagers.length} registered site managers</span>
        </div>

        <div className="overflow-auto max-h-[480px] relative">
          <table className="w-full text-left text-sm min-w-[700px]">
            <thead className="sticky top-0 z-20 bg-[#23408e]">
              <tr className="bg-[#23408e] text-white text-xs font-semibold uppercase tracking-wide">
                <th className="py-3 px-4 sticky top-0 bg-[#23408e] z-20">Project Site</th>
                <th className="py-3 px-4 sticky top-0 bg-[#23408e] z-20">Location</th>
                <th className="py-3 px-4 sticky top-0 bg-[#23408e] z-20">Status</th>
                <th className="py-3 px-4 sticky top-0 bg-[#23408e] z-20">Assigned Site Manager</th>
                <th className="py-3 px-4 text-right sticky top-0 bg-[#23408e] z-20">Access Status</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((proj) => {
                const assignedUserId = proj.managerId || siteManagers.find((u) => u.name === proj.manager)?.id || '';

                return (
                  <tr key={proj.id} className="border-b border-slate-100 last:border-0 hover:bg-[#f5f8fd] transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-900">{proj.name}</td>
                    <td className="py-3 px-4 text-slate-600">{proj.location}</td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${
                        proj.status === 'ongoing' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                        proj.status === 'completed' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                        'bg-[#eaf0fb] text-[#23408e] border-[#c9d6f2]'
                      }`}>
                        {proj.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        id={`select-manager-${proj.id}`}
                        value={assignedUserId}
                        onChange={(e) => handleManagerSelectChange(proj.id, e.target.value)}
                        aria-label={`Site manager for ${proj.name}`}
                        className="bg-white border border-slate-300 text-slate-800 text-sm rounded-lg px-3 py-1.5 cursor-pointer focus:outline-hidden focus:border-[#23408e] focus:ring-1 focus:ring-[#23408e]/20"
                      >
                        <option value="" disabled>-- Assign Site Manager --</option>
                        {siteManagers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.title || 'Site Manager'})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {assignedUserId ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200 whitespace-nowrap">
                          <UserCheck size={12} /> Exclusive Access Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
                          <AlertCircle size={12} /> Unassigned
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* List of Registered Site Managers */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
            <HardHat size={16} className="text-[#23408e]" /> Registered Site Managers Directory
          </h3>
          <span className="text-xs text-slate-500">Site managers can log in to view and edit their assigned sites</span>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {siteManagers.map((m) => {
            const assignedProjects = projects.filter((p) => p.managerId === m.id || p.manager === m.name);
            const pass = m.password || '—';

            return (
              <div key={m.id} className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-3 hover:border-[#c9d6f2] transition-colors">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#eaf0fb] text-[#23408e] font-bold text-sm flex items-center justify-center shrink-0">
                      {m.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-semibold text-slate-900 truncate">{m.name}</h4>
                      <p className="text-[11px] text-slate-500 truncate">{m.title || 'Site Engineer'}</p>
                    </div>
                  </div>

                  <dl className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500 inline-flex items-center gap-1"><Mail size={12} /> Email</dt>
                      <dd className="font-medium text-slate-900 truncate">{m.email}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500 inline-flex items-center gap-1"><KeyRound size={12} /> Password</dt>
                      <dd className="font-mono font-medium text-slate-900">{pass}</dd>
                    </div>
                  </dl>

                  <div className="text-xs">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">Assigned Projects ({assignedProjects.length})</p>
                    {assignedProjects.length === 0 ? (
                      <span className="text-amber-700">No project currently assigned</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {assignedProjects.map((p) => (
                          <span key={p.id} className="inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold bg-[#eaf0fb] text-[#23408e] border-[#c9d6f2]">
                            {p.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  id={`btn-resend-email-${m.id}`}
                  onClick={() => handleResendCredentials(m)}
                  className="w-full py-2 rounded-lg border border-[#23408e] text-[#23408e] bg-white hover:bg-[#f5f8fd] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Mail size={13} />
                  Email Login Details
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {confirmData && <SiteManagerCredentialsDialog data={confirmData} onClose={() => setConfirmData(null)} />}
    </div>
  );
}
