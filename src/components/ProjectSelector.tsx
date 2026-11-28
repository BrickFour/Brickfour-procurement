import { useState, FormEvent, useMemo } from 'react';
import { Project, User as UserType, Material, ContractorRecord, InventoryTransaction } from '../types';
import { Briefcase, MapPin, User, Calendar, Plus, X, CheckCircle, DollarSign, UserCheck, UserPlus, Mail, KeyRound, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import SiteManagerCredentialsDialog, { CredentialsDialogData } from './SiteManagerCredentialsDialog';
import { generateSitePassword, isValidLoginEmail } from '../lib/siteManagerCredentials';

interface ProjectSelectorProps {
  projects: Project[];
  selectedProjectId: string;
  currentUser?: UserType;
  users?: UserType[];
  materials?: Material[];
  contractors?: ContractorRecord[];
  transactions?: InventoryTransaction[];
  onSelectProject: (id: string) => void;
  onAddProject: (newProject: Omit<Project, 'id'> & { managerEmail?: string; managerPassword?: string }) => void;
}

type FormErrors = Partial<Record<'projectName' | 'location' | 'manager' | 'managerEmail' | 'managerPassword', string>>;

const fieldCls =
  'w-full bg-white border border-slate-300 text-slate-900 text-sm rounded-lg px-3 py-2.5 focus:outline-hidden focus:border-[#23408e] focus:ring-2 focus:ring-[#23408e]/20';
const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';

export default function ProjectSelector({
  projects,
  selectedProjectId,
  currentUser,
  users = [],
  materials = [],
  contractors = [],
  transactions = [],
  onSelectProject,
  onAddProject,
}: ProjectSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [location, setLocation] = useState('');

  // Site Manager state
  const siteManagers = users.filter((u) => u.role === 'site_manager');
  const [smSelectionMode, setSmSelectionMode] = useState<'select' | 'new'>('select');
  const [selectedManagerId, setSelectedManagerId] = useState<string>('');
  const [manager, setManager] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [status, setStatus] = useState<Project['status']>('ongoing');
  const [errors, setErrors] = useState<FormErrors>({});
  // Confirmation pop-up (project + login details, "Register"); the login details are then emailed automatically
  const [confirmData, setConfirmData] = useState<CredentialsDialogData | null>(null);

  const pickExisting = (m: UserType) => {
    setSmSelectionMode('select');
    setSelectedManagerId(m.id);
    setManager(m.name);
    setManagerEmail(m.email);
    setManagerPassword(m.password || generateSitePassword());
  };
  const startNewManager = () => {
    setSmSelectionMode('new');
    setSelectedManagerId('new');
    setManager('');
    setManagerEmail('');
    setManagerPassword(generateSitePassword());
  };

  // Open the form: pick the first registered site manager, or start registering a new one
  const handleOpenModal = () => {
    if (siteManagers.length > 0) pickExisting(siteManagers[0]);
    else startNewManager();
    setErrors({});
    setIsOpen(true);
  };

  const [showCostBreakdown, setShowCostBreakdown] = useState(false);

  const isAdmin = currentUser?.role === 'admin';
  const selectedProject = projects.find(p => p.id === selectedProjectId);

  // Estimation cost calculation for selected project
  const projectEstimationCost = useMemo(() => {
    if (!selectedProjectId) return { total: 0, materialsVal: 0, contractsVal: 0, materialRows: [], contractRows: [] };

    const projMaterials = selectedProjectId === 'all'
      ? materials
      : materials.filter(m => m.projectId === selectedProjectId);

    const projTransactions = selectedProjectId === 'all'
      ? transactions
      : transactions.filter(t => t.projectId === selectedProjectId);

    const projContractors = selectedProjectId === 'all'
      ? contractors
      : contractors.filter(c => c.projectId === selectedProjectId);

    // Per material: (current stock + quantity already used on site) x unit cost
    const materialRows = projMaterials
      .map((mat) => {
        const consumedQty = projTransactions
          .filter(t => t.materialId === mat.id && t.type === 'consumption')
          .reduce((sumTx, tx) => sumTx + tx.quantity, 0);
        const effectiveTotalStock = mat.currentStock + consumedQty;
        return {
          id: mat.id,
          name: mat.name,
          projectId: mat.projectId,
          unit: mat.unit,
          currentStock: mat.currentStock,
          consumedQty,
          quantity: effectiveTotalStock,
          unitCost: mat.unitCost,
          value: effectiveTotalStock * mat.unitCost,
        };
      })
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
    const materialsVal = materialRows.reduce((sum, r) => sum + r.value, 0);

    const contractRows = projContractors
      .map((c) => ({ id: c.id, firmName: c.firmName, category: c.category, projectName: c.projectName, value: c.totalEstimatedBilling || 0 }))
      .sort((a, b) => b.value - a.value);
    const contractsVal = contractRows.reduce((sum, c) => sum + c.value, 0);

    return {
      total: materialsVal + contractsVal,
      materialsVal,
      contractsVal,
      materialRows,
      contractRows,
    };
  }, [selectedProjectId, materials, contractors, transactions]);

  // Check the form, then show the confirmation pop-up; the project is saved only when "Register" is clicked
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const email = managerEmail.trim().toLowerCase();
    const errs: FormErrors = {};
    if (!projectName.trim()) errs.projectName = 'Project / site name is required.';
    else if (projects.some((p) => p.name.trim().toLowerCase() === projectName.trim().toLowerCase())) errs.projectName = 'A project with this name already exists.';
    if (!location.trim()) errs.location = 'Site location is required.';
    if (!manager.trim()) errs.manager = 'Site manager name is required.';
    if (!email) errs.managerEmail = 'Login email is required.';
    else if (!isValidLoginEmail(email)) errs.managerEmail = 'Enter a valid email address.';
    else {
      const owner = users.find((u) => (u.email || '').trim().toLowerCase() === email);
      if (owner && owner.role !== 'site_manager') errs.managerEmail = `This email is already used by ${owner.name}'s login. Use the site manager's own email.`;
      else if (owner && smSelectionMode === 'new') errs.managerEmail = `${owner.name} is already registered with this email. Choose them under "Select Existing Manager".`;
    }
    if (managerPassword.trim().length < 6) errs.managerPassword = 'Password must be at least 6 characters.';
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const details = {
      name: projectName.trim(),
      location: location.trim(),
      manager: manager.trim(),
      managerEmail: email,
      managerPassword: managerPassword.trim(),
      startDate,
      status,
    };
    setConfirmData({
      title: smSelectionMode === 'new' ? 'Register project & site manager' : 'Register project',
      managerName: details.manager,
      managerEmail: details.managerEmail,
      password: details.managerPassword,
      sites: [{ name: details.name, location: details.location, startDate: details.startDate, status: details.status }],
      confirmLabel: 'Register',
      onConfirm: () => {
        onAddProject(details);
        setIsOpen(false);
        setProjectName('');
        setLocation('');
        setStartDate(new Date().toISOString().split('T')[0]);
        setStatus('ongoing');
      },
    });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden" id="project-selector-container">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 border-b border-slate-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0">
            <Briefcase size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Active Project Workspace</h2>
              {!isAdmin && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200">
                  Assigned Site
                </span>
              )}
            </div>
            <select
              id="project-select-dropdown"
              value={selectedProjectId}
              onChange={(e) => onSelectProject(e.target.value)}
              aria-label="Active project"
              className="max-w-full text-lg font-bold text-slate-900 bg-transparent border-0 focus:ring-0 cursor-pointer pr-8 pl-0 hover:text-[#23408e] transition-colors py-0 outline-hidden"
            >
              {projects.length === 0 ? (
                <option value="none">No Projects Registered Yet (0 Sites)</option>
              ) : isAdmin ? (
                <option value="all">All Projects Combined ({projects.length} Sites)</option>
              ) : projects.length > 1 ? (
                <option value="all">My Assigned Projects Combined ({projects.length} Sites)</option>
              ) : null}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Create Project button is ONLY rendered for Admin */}
        {isAdmin && (
          <button
            id="btn-add-new-project"
            onClick={handleOpenModal}
            className="px-4 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer self-start sm:self-center whitespace-nowrap"
          >
            <Plus size={16} />
            Create Project & Assign Credentials
          </button>
        )}
      </div>

      {/* Selected Project Details Info Strip */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isAdmin ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4 px-5 py-4`}>
        {projects.length === 0 ? (
          <div className="col-span-full py-4 px-4 bg-[#f5f8fd] border border-[#d9e3f5] rounded-lg text-slate-800 text-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-[#23408e] text-white rounded-lg flex items-center justify-center shrink-0">
                <Briefcase size={18} />
              </div>
              <div>
                <p className="font-semibold text-slate-900">Workspace Ready &bull; No Construction Projects Yet</p>
                <p className="text-slate-600 text-xs mt-0.5">
                  As an Administrator, you can create new site projects and issue login credentials for your Site Managers.
                </p>
              </div>
            </div>
            {isAdmin && (
              <button
                type="button"
                id="btn-empty-create-project"
                onClick={handleOpenModal}
                className="px-4 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Plus size={15} /> Create First Project
              </button>
            )}
          </div>
        ) : selectedProjectId === 'all' ? (
          <div className="col-span-full text-slate-700 text-sm flex flex-wrap items-center justify-between gap-2 bg-[#f5f8fd] px-4 py-3 rounded-lg border border-[#d9e3f5]">
            <div className="flex items-center gap-2">
              <CheckCircle size={15} className="text-[#23408e]" />
              Showing resource levels and activity logs consolidated across all {projects.length} sites.
            </div>
            {isAdmin && (
              <div className="text-sm text-slate-600">
                Total consolidated project estimation cost:{' '}
                <button
                  type="button"
                  id="btn-estimation-breakdown-all"
                  onClick={() => setShowCostBreakdown(true)}
                  className="font-bold text-[#23408e] hover:underline cursor-pointer"
                  title="View how the estimation cost is calculated"
                >
                  Rs. {projectEstimationCost.total.toLocaleString('en-IN')}
                </button>
              </div>
            )}
          </div>
        ) : (
          selectedProject && (
            <>
              {[
                { icon: MapPin, label: 'Site Location', value: <span className="line-clamp-1" title={selectedProject.location}>{selectedProject.location}</span> },
                { icon: User, label: 'Site Manager / PM', value: selectedProject.manager },
                { icon: Calendar, label: 'Mobilization Date', value: selectedProject.startDate },
                ...(isAdmin
                  ? [{
                      icon: DollarSign,
                      label: 'Project Estimation Cost',
                      value: (
                        <button
                          type="button"
                          id="btn-estimation-breakdown"
                          onClick={() => setShowCostBreakdown(true)}
                          className="text-[#23408e] hover:underline cursor-pointer text-left"
                          title="View how the estimation cost is calculated"
                        >
                          Rs. {projectEstimationCost.total.toLocaleString('en-IN')}
                        </button>
                      ),
                    }]
                  : []),
                {
                  icon: Briefcase,
                  label: 'Project Status',
                  value: (
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize ${
                      selectedProject.status === 'ongoing' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                      selectedProject.status === 'completed' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                      selectedProject.status === 'planning' ? 'bg-[#eaf0fb] text-[#23408e] border-[#c9d6f2]' :
                      'bg-slate-100 text-slate-700 border-slate-200'
                    }`}>
                      {selectedProject.status.replace('_', ' ')}
                    </span>
                  ),
                },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#eaf0fb] text-[#23408e] flex items-center justify-center shrink-0">
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 uppercase font-semibold tracking-wide">{label}</p>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">{value}</div>
                  </div>
                </div>
              ))}
            </>
          )
        )}
      </div>

      {/* Project Estimation Cost calculation */}
      <AnimatePresence>
        {showCostBreakdown && (
          <motion.div
            key="estimation-breakdown-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center z-50 p-4"
            onClick={() => setShowCostBreakdown(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Project estimation cost calculation"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white w-full max-w-3xl rounded-xl shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="bg-[#23408e] text-white px-5 py-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-blue-100 font-medium">
                    {selectedProjectId === 'all' ? `All ${projects.length} sites combined` : selectedProject?.name}
                  </p>
                  <h3 className="text-lg font-bold mt-0.5">Project Estimation Cost Calculation</h3>
                </div>
                <button
                  id="close-estimation-breakdown"
                  onClick={() => setShowCostBreakdown(false)}
                  aria-label="Close"
                  className="p-1 rounded-lg text-blue-100 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-5">
                {/* Formula summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Materials</p>
                    <p className="text-lg font-bold text-slate-900 mt-0.5">Rs. {Math.round(projectEstimationCost.materialsVal).toLocaleString('en-IN')}</p>
                    <p className="text-[11px] text-slate-500">{projectEstimationCost.materialRows.length} materials</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">+ Contracts</p>
                    <p className="text-lg font-bold text-slate-900 mt-0.5">Rs. {Math.round(projectEstimationCost.contractsVal).toLocaleString('en-IN')}</p>
                    <p className="text-[11px] text-slate-500">{projectEstimationCost.contractRows.length} contracting firms</p>
                  </div>
                  <div className="rounded-lg border border-[#c9d6f2] bg-[#f5f8fd] p-3">
                    <p className="text-[11px] font-semibold text-[#23408e] uppercase tracking-wide">= Estimation Cost</p>
                    <p className="text-lg font-bold text-[#23408e] mt-0.5">Rs. {Math.round(projectEstimationCost.total).toLocaleString('en-IN')}</p>
                    <p className="text-[11px] text-slate-500">Materials + contracts</p>
                  </div>
                </div>

                {/* Materials */}
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Materials</h4>
                  <p className="text-xs text-slate-500 mt-0.5 mb-2">
                    Value = (current stock + quantity already used on site) Ã— unit cost. Material used on site stays in the estimate because it is built into the project.
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm text-left">
                      <thead>
                        <tr className="bg-[#23408e] text-white text-xs font-semibold uppercase tracking-wide">
                          <th className="px-3 py-2.5">Material</th>
                          <th className="px-3 py-2.5 text-right">In Stock</th>
                          <th className="px-3 py-2.5 text-right">+ Used</th>
                          <th className="px-3 py-2.5 text-right">= Qty</th>
                          <th className="px-3 py-2.5 text-right">Ã— Unit Cost</th>
                          <th className="px-3 py-2.5 text-right">= Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {projectEstimationCost.materialRows.length === 0 ? (
                          <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">No material stock recorded.</td></tr>
                        ) : (
                          projectEstimationCost.materialRows.map((r) => (
                            <tr key={r.id} className="border-t border-slate-100 hover:bg-[#f5f8fd]">
                              <td className="px-3 py-2 font-medium text-slate-900">
                                {r.name}
                                {selectedProjectId === 'all' && (
                                  <span className="block text-[11px] font-normal text-slate-500">{projects.find((p) => p.id === r.projectId)?.name}</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right text-slate-700 whitespace-nowrap">{r.currentStock.toLocaleString('en-IN')} {r.unit}</td>
                              <td className="px-3 py-2 text-right text-slate-700 whitespace-nowrap">{r.consumedQty ? r.consumedQty.toLocaleString('en-IN') : 'â€”'}</td>
                              <td className="px-3 py-2 text-right text-slate-700 whitespace-nowrap">{r.quantity.toLocaleString('en-IN')}</td>
                              <td className="px-3 py-2 text-right text-slate-700 whitespace-nowrap">Rs. {r.unitCost.toLocaleString('en-IN')}</td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">Rs. {Math.round(r.value).toLocaleString('en-IN')}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50">
                          <td colSpan={5} className="px-3 py-2.5 font-semibold text-slate-700">Materials total</td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">Rs. {Math.round(projectEstimationCost.materialsVal).toLocaleString('en-IN')}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Contracts */}
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Contracts</h4>
                  <p className="text-xs text-slate-500 mt-0.5 mb-2">Value = total estimated billing of each contracting firm.</p>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm text-left">
                      <thead>
                        <tr className="bg-[#23408e] text-white text-xs font-semibold uppercase tracking-wide">
                          <th className="px-3 py-2.5">Contracting Firm</th>
                          <th className="px-3 py-2.5">Category</th>
                          <th className="px-3 py-2.5 text-right">Total Estimated Billing</th>
                        </tr>
                      </thead>
                      <tbody>
                        {projectEstimationCost.contractRows.length === 0 ? (
                          <tr><td colSpan={3} className="px-3 py-6 text-center text-slate-500">No contracts recorded.</td></tr>
                        ) : (
                          projectEstimationCost.contractRows.map((c) => (
                            <tr key={c.id} className="border-t border-slate-100 hover:bg-[#f5f8fd]">
                              <td className="px-3 py-2 font-medium text-slate-900">
                                {c.firmName}
                                {selectedProjectId === 'all' && <span className="block text-[11px] font-normal text-slate-500">{c.projectName}</span>}
                              </td>
                              <td className="px-3 py-2 text-slate-600">{c.category}</td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">Rs. {Math.round(c.value).toLocaleString('en-IN')}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50">
                          <td colSpan={2} className="px-3 py-2.5 font-semibold text-slate-700">Contracts total</td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">Rs. {Math.round(projectEstimationCost.contractsVal).toLocaleString('en-IN')}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Rs. {Math.round(projectEstimationCost.materialsVal).toLocaleString('en-IN')} + Rs. {Math.round(projectEstimationCost.contractsVal).toLocaleString('en-IN')} ={' '}
                  <strong className="text-slate-900">Rs. {Math.round(projectEstimationCost.total).toLocaleString('en-IN')}</strong>
                </p>
                <button
                  onClick={() => setShowCostBreakdown(false)}
                  className="px-4 py-2 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create project + site manager login */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="add-project-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4"
            id="add-project-modal"
            onClick={(e) => e.target === e.currentTarget && setIsOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="add-project-title"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="bg-white w-full max-w-xl rounded-2xl shadow-2xl border border-slate-200 max-h-[calc(100dvh-1.5rem)] sm:max-h-[90vh] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0">
                    <Briefcase size={18} />
                  </span>
                  <div className="min-w-0">
                    <h3 id="add-project-title" className="text-base font-bold text-slate-900">Create Project</h3>
                    <p className="text-xs text-slate-500">Register the site and its site manager. Login details are emailed to the site manager automatically.</p>
                  </div>
                </div>
                <button
                  id="close-add-project-modal"
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              <form id="add-project-form" noValidate onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
                {/* Body (scrolls) */}
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5 space-y-5">
                  <section className="space-y-3">
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#23408e]">Project details</h4>
                    <div>
                      <label htmlFor="proj-name" className={labelCls}>Project / site name <span className="text-rose-600">*</span></label>
                      <input id="proj-name" type="text" value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. Saint Gobain (MIDC Area)" maxLength={120} aria-invalid={errors.projectName ? true : undefined} className={fieldCls} />
                      {errors.projectName && <p role="alert" className="mt-1 text-xs text-rose-700">{errors.projectName}</p>}
                    </div>
                    <div>
                      <label htmlFor="proj-location" className={labelCls}>Site location <span className="text-rose-600">*</span></label>
                      <input id="proj-location" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Plot No. C-1, MIDC Area, Kodoli, Satara" maxLength={200} aria-invalid={errors.location ? true : undefined} className={fieldCls} />
                      {errors.location && <p role="alert" className="mt-1 text-xs text-rose-700">{errors.location}</p>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="proj-date" className={labelCls}>Start date</label>
                        <input id="proj-date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={fieldCls} />
                      </div>
                      <div>
                        <label htmlFor="proj-status" className={labelCls}>Status</label>
                        <select id="proj-status" value={status} onChange={(e) => setStatus(e.target.value as Project['status'])} className={`${fieldCls} cursor-pointer`}>
                          <option value="planning">Planning</option>
                          <option value="ongoing">Ongoing</option>
                          <option value="on_hold">On Hold</option>
                        </select>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-3">
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#23408e]">Site manager</h4>
                    <div role="tablist" aria-label="Site manager" className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100">
                      <button
                        type="button"
                        role="tab"
                        id="btn-sm-mode-select"
                        aria-selected={smSelectionMode === 'select'}
                        disabled={siteManagers.length === 0}
                        onClick={() => siteManagers[0] && pickExisting(siteManagers[0])}
                        className={`py-2 text-xs sm:text-sm font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                          smSelectionMode === 'select' ? 'bg-white text-[#23408e] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <UserCheck size={14} /> Existing manager
                      </button>
                      <button
                        type="button"
                        role="tab"
                        id="btn-sm-mode-new"
                        aria-selected={smSelectionMode === 'new'}
                        onClick={startNewManager}
                        className={`py-2 text-xs sm:text-sm font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                          smSelectionMode === 'new' ? 'bg-white text-[#23408e] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <UserPlus size={14} /> New site manager
                      </button>
                    </div>

                    {smSelectionMode === 'select' && siteManagers.length > 0 ? (
                      <div className="space-y-3">
                        <div>
                          <label htmlFor="select-existing-sm" className={labelCls}>Registered site manager <span className="text-rose-600">*</span></label>
                          <select
                            id="select-existing-sm"
                            value={selectedManagerId}
                            onChange={(e) => {
                              const found = siteManagers.find((m) => m.id === e.target.value);
                              if (found) pickExisting(found);
                            }}
                            className={`${fieldCls} cursor-pointer`}
                          >
                            {siteManagers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.email})
                              </option>
                            ))}
                          </select>
                        </div>
                        <dl className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="min-w-0">
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 inline-flex items-center gap-1"><Mail size={11} /> Login email</dt>
                            <dd className="font-medium text-slate-900 truncate">{managerEmail}</dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 inline-flex items-center gap-1"><KeyRound size={11} /> Password</dt>
                            <dd className="font-mono font-medium text-slate-900">{managerPassword}</dd>
                          </div>
                        </dl>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label htmlFor="proj-manager-name" className={labelCls}>Full name <span className="text-rose-600">*</span></label>
                          <input id="proj-manager-name" type="text" value={manager} onChange={(e) => setManager(e.target.value)} placeholder="e.g. Ganesh Nagargoje" maxLength={80} aria-invalid={errors.manager ? true : undefined} className={fieldCls} />
                          {errors.manager && <p role="alert" className="mt-1 text-xs text-rose-700">{errors.manager}</p>}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="proj-manager-email" className={labelCls}>Login email <span className="text-rose-600">*</span></label>
                            <input id="proj-manager-email" type="email" value={managerEmail} onChange={(e) => setManagerEmail(e.target.value)} placeholder="name@company.com" maxLength={120} aria-invalid={errors.managerEmail ? true : undefined} className={fieldCls} />
                            {errors.managerEmail && <p role="alert" className="mt-1 text-xs text-rose-700">{errors.managerEmail}</p>}
                          </div>
                          <div>
                            <label htmlFor="proj-manager-password" className={labelCls}>Password <span className="text-rose-600">*</span></label>
                            <div className="flex gap-1.5">
                              <input id="proj-manager-password" type="text" value={managerPassword} onChange={(e) => setManagerPassword(e.target.value)} maxLength={40} aria-invalid={errors.managerPassword ? true : undefined} className={`${fieldCls} font-mono`} />
                              <button type="button" onClick={() => setManagerPassword(generateSitePassword())} title="Generate a new password" aria-label="Generate a new password" className="px-2.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0">
                                <RefreshCw size={14} />
                              </button>
                            </div>
                            {errors.managerPassword && <p role="alert" className="mt-1 text-xs text-rose-700">{errors.managerPassword}</p>}
                          </div>
                        </div>
                      </div>
                    )}
                    {errors.managerEmail && smSelectionMode === 'select' && <p role="alert" className="text-xs text-rose-700">{errors.managerEmail}</p>}
                    <p className="text-xs text-slate-500 inline-flex items-start gap-1.5">
                      <Mail size={13} className="mt-0.5 shrink-0 text-[#23408e]" />
                      After you confirm, the site manager receives the project and login details by email.
                    </p>
                  </section>
                </div>

                {/* Footer (stays visible) */}
                <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-6 py-3 border-t border-slate-200 bg-white">
                  <button
                    id="btn-cancel-add-project"
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    id="btn-submit-add-project"
                    type="submit"
                    className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold cursor-pointer"
                  >
                    Continue
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {confirmData && <SiteManagerCredentialsDialog data={confirmData} onClose={() => setConfirmData(null)} />}
    </div>
  );
}
