import React, { useState, useEffect, useMemo } from 'react';
import Card from '@shared/components/ui/Card';
import Button from '@shared/components/ui/Button';
import Badge from '@shared/components/ui/Badge';
import Pagination from '@shared/components/ui/Pagination';
import { adminApi } from '../services/adminApi';
import { useAuth } from '@core/context/AuthContext';
import { toast } from 'sonner';
import {
  HiOutlineUserAdd,
  HiOutlineTrash,
  HiOutlinePencil,
  HiOutlineLockClosed,
  HiOutlineCheck,
  HiOutlineX,
  HiOutlineEye,
  HiOutlineEyeOff,
  HiOutlinePlus,
  HiOutlineUserGroup,
  HiOutlineShieldCheck,
  HiOutlineChevronDown,
  HiOutlineChevronRight,
  HiOutlineClock,
  HiOutlineArrowRight,
  HiOutlineBriefcase,
  HiOutlineCalculator,
} from 'react-icons/hi';
import { motion, AnimatePresence } from 'framer-motion';
import {
  PERMISSION_TREE,
  ALL_PERMISSION_KEYS,
  getChildKeys,
  normalizePermissions,
} from '../constants/permissions';

// Shared tree picker rendered inside both the role modal (for a role's
// default permissions) and the staff modal (per-staff overrides).
const PermissionTreePicker = ({ selected, onChange }) => {
  const [expanded, setExpanded] = React.useState(() => new Set());
  const selectedSet = React.useMemo(() => new Set(selected || []), [selected]);

  const toggleExpand = (key) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyChange = (nextSet) => {
    onChange(normalizePermissions(Array.from(nextSet)));
  };

  const toggleKey = (key) => {
    const next = new Set(selectedSet);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    applyChange(next);
  };

  const toggleParentWithChildren = (node) => {
    const next = new Set(selectedSet);
    const childKeys = getChildKeys(node.key);
    const parentOn = next.has(node.key);
    const allChildrenOn = childKeys.every((k) => next.has(k));
    const fullyOn = parentOn && (childKeys.length === 0 || allChildrenOn);
    if (fullyOn) {
      next.delete(node.key);
      childKeys.forEach((k) => next.delete(k));
    } else {
      next.add(node.key);
      childKeys.forEach((k) => next.add(k));
    }
    applyChange(next);
  };

  const nodeState = (node) => {
    const childKeys = getChildKeys(node.key);
    const parentOn = selectedSet.has(node.key);
    const checkedChildren = childKeys.filter((k) => selectedSet.has(k)).length;
    if (!childKeys.length) {
      return { checked: parentOn, indeterminate: false };
    }
    if (parentOn && checkedChildren === childKeys.length) {
      return { checked: true, indeterminate: false };
    }
    if (parentOn || checkedChildren > 0) {
      return { checked: false, indeterminate: true };
    }
    return { checked: false, indeterminate: false };
  };

  return (
    <div className="space-y-2">
      {PERMISSION_TREE.map((node) => {
        const hasChildren = (node.children?.length || 0) > 0;
        const isOpen = expanded.has(node.key);
        const { checked, indeterminate } = nodeState(node);
        return (
          <div
            key={node.key}
            className={`rounded-2xl border-2 transition-all ${
              checked || indeterminate
                ? 'border-indigo-500 bg-indigo-50/40'
                : 'border-slate-100 bg-white'
            }`}
          >
            <div className="flex items-start gap-3 p-3.5">
              <button
                type="button"
                onClick={() => toggleParentWithChildren(node)}
                className={`mt-0.5 w-5 h-5 rounded-lg border-2 flex items-center justify-center transition-all shrink-0 ${
                  checked
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : indeterminate
                    ? 'bg-indigo-100 border-indigo-500 text-indigo-700'
                    : 'border-slate-300 bg-white'
                }`}
                title={checked ? 'Deselect all' : 'Select all'}
              >
                {checked && <HiOutlineCheck className="w-3.5 h-3.5 stroke-[3]" />}
                {!checked && indeterminate && (
                  <span className="block w-2.5 h-0.5 bg-indigo-700 rounded" />
                )}
              </button>
              <div
                className="flex-1 min-w-0 cursor-pointer"
                onClick={() => toggleParentWithChildren(node)}
              >
                <span className="text-xs font-black uppercase tracking-wider block text-slate-800">
                  {node.label}
                </span>
                <span className="text-[10px] text-slate-400 font-medium block mt-0.5 leading-tight">
                  {node.desc}
                </span>
              </div>
              {hasChildren && (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.key)}
                  className="p-1 text-slate-400 hover:text-indigo-600 rounded-lg shrink-0"
                  title={isOpen ? 'Collapse' : 'Expand sub-items'}
                >
                  {isOpen ? (
                    <HiOutlineChevronDown className="h-4 w-4" />
                  ) : (
                    <HiOutlineChevronRight className="h-4 w-4" />
                  )}
                  <span className="sr-only">{isOpen ? 'Collapse' : 'Expand'}</span>
                </button>
              )}
            </div>
            {hasChildren && isOpen && (
              <div className="pl-9 pr-3.5 pb-3 space-y-1.5">
                {node.children.map((child) => {
                  const isChecked = selectedSet.has(child.key);
                  return (
                    <div
                      key={child.key}
                      onClick={() => toggleKey(child.key)}
                      className={`flex items-start gap-3 p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                        isChecked
                          ? 'border-indigo-400 bg-white text-indigo-900'
                          : 'border-slate-100 bg-slate-50/40 hover:border-slate-200 text-slate-700'
                      }`}
                    >
                      <div
                        className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center transition-all shrink-0 ${
                          isChecked
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <HiOutlineCheck className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div>
                        <span className="text-[11px] font-black uppercase tracking-wider block">
                          {child.label}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium block mt-0.5 leading-tight">
                          {child.desc}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const formatRoleLabel = (role, rolesLookup) => {
  if (!role) return 'Staff';
  const found = rolesLookup?.[role];
  if (found?.label) return found.label;
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const AUDIT_ACTION_LABELS = {
  'staff.created': 'Staff member added',
  'staff.updated': 'Staff details updated',
  'staff.access_changed': 'Staff role/permissions changed',
  'staff.deleted': 'Staff member removed',
  'role.created': 'Custom role created',
  'role.updated': 'Custom role updated',
  'role.deleted': 'Custom role deleted',
};

const formatAuditAction = (action) =>
  AUDIT_ACTION_LABELS[action] || String(action || '').replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const formatAuditDate = (value) => {
  if (!value) return '';
  try {
    return new Date(value).toLocaleString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return '';
  }
};

const permKey = (p) => String(p || '').replace(/_/g, ' ');

// Turns one audit entry's before/after snapshots into a short, readable list
// of what actually changed — "role changed", added/removed permission chips —
// rather than dumping raw JSON at the admin reading the log.
const describeAuditChanges = (entry) => {
  const before = entry.before || {};
  const after = entry.after || {};
  const lines = [];

  if (!entry.before && entry.after) {
    return { lines, isCreate: true };
  }
  if (entry.before && !entry.after) {
    return { lines, isDelete: true };
  }

  if (before.role !== undefined && after.role !== undefined && before.role !== after.role) {
    lines.push({ label: 'Role', from: formatRoleLabel(before.role), to: formatRoleLabel(after.role) });
  }
  if (before.name !== undefined && after.name !== undefined && before.name !== after.name) {
    lines.push({ label: 'Name', from: before.name, to: after.name });
  }
  if (before.email !== undefined && after.email !== undefined && before.email !== after.email) {
    lines.push({ label: 'Email', from: before.email, to: after.email });
  }
  if (before.label !== undefined && after.label !== undefined && before.label !== after.label) {
    lines.push({ label: 'Label', from: before.label, to: after.label });
  }
  if (
    before.moneyLimit !== undefined && after.moneyLimit !== undefined &&
    Number(before.moneyLimit) !== Number(after.moneyLimit)
  ) {
    lines.push({
      label: 'Money Limit',
      from: before.moneyLimit == null ? 'Unlimited' : `₹${before.moneyLimit}`,
      to: after.moneyLimit == null ? 'Unlimited' : `₹${after.moneyLimit}`,
    });
  }

  const beforePerms = new Set(before.permissions || before.allowedPermissions || []);
  const afterPerms = new Set(after.permissions || after.allowedPermissions || []);
  const added = [...afterPerms].filter((p) => !beforePerms.has(p));
  const removed = [...beforePerms].filter((p) => !afterPerms.has(p));

  return { lines, added, removed };
};

const emptyStaffForm = {
  name: '',
  email: '',
  password: '',
  customRoleId: '',
  allowedPermissions: [],
  requestOnlyPermissions: [],
  moneyLimitPerOrder: '',
  moneyLimitPerDay: '',
  accessExpiresAt: '',
  cityScope: '',
};

// YYYY-MM-DD for a <input type="date">, local to avoid a UTC day-shift.
const toDateInputValue = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const tzOffsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffsetMs).toISOString().slice(0, 10);
};

// Mirrors the 4 operator tiers seeded on boot as system AdminRoles
// (backend/app/dbConfig/dbConfig.js — operator_l1..l4) so "Add Operator"
// can hand the admin a one-click level picker instead of the generic
// role dropdown, which is the only thing actually missing for this flow —
// the roles, permissions and money-limit escalation already exist.
const OPERATOR_LEVELS = [
  {
    level: 1,
    roleName: 'operator_l1',
    label: 'L1 · Operations Executive',
    desc: 'Monitor orders, coordinate, escalate. Mostly read-only, data masked.',
    limit: 'No credit/refund access',
  },
  {
    level: 2,
    roleName: 'operator_l2',
    label: 'L2 · Senior Operations Executive',
    desc: 'Reroute, reschedule, partial cancel, edit items.',
    limit: 'Credit/refund up to ₹500',
  },
  {
    level: 3,
    roleName: 'operator_l3',
    label: 'L3 · Operations Manager',
    desc: 'Shop & seller controls, approves L2 requests.',
    limit: 'Credit/refund up to ₹2,000',
  },
  {
    level: 4,
    roleName: 'operator_l4',
    label: 'L4 · Operations Controller',
    desc: 'Payment/settlement status, Maker-Checker approvals. Requires 2FA.',
    limit: 'Credit/refund up to ₹15,000',
  },
];

const emptyRoleForm = {
  name: '',
  label: '',
  description: '',
  permissions: [],
  moneyLimit: '',
  requiresTwoFactor: false,
};

const UserManagement = () => {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('staff');

  // --- Staff state ---
  const [staffList, setStaffList] = useState([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [isStaffOpen, setIsStaffOpen] = useState(false);
  const [editStaffId, setEditStaffId] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [staffForm, setStaffForm] = useState(emptyStaffForm);
  const [isOperatorPickerOpen, setIsOperatorPickerOpen] = useState(false);
  const [seedingOperatorRoles, setSeedingOperatorRoles] = useState(false);
  const [isSeedingAccountantRole, setIsSeedingAccountantRole] = useState(false);

  // --- Role state ---
  const [roles, setRoles] = useState([]);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [isRoleOpen, setIsRoleOpen] = useState(false);
  const [editRoleId, setEditRoleId] = useState(null);
  const [roleForm, setRoleForm] = useState(emptyRoleForm);

  // --- Access log state ---
  const [auditLogs, setAuditLogs] = useState([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [hasLoadedAuditLogs, setHasLoadedAuditLogs] = useState(false);

  const rolesLookup = useMemo(() => {
    const map = {};
    roles.forEach((r) => {
      map[r.name] = r;
    });
    return map;
  }, [roles]);

  const assignableRoles = useMemo(
    () => roles.filter((r) => !['admin', 'superadmin'].includes(r.name)),
    [roles],
  );

  // ===== Fetchers =====
  const fetchStaff = async () => {
    setLoadingStaff(true);
    try {
      const res = await adminApi.getStaffList();
      if (res?.data?.success) setStaffList(res.data.results || res.data.result || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to fetch staff members');
    } finally {
      setLoadingStaff(false);
    }
  };

  const fetchRoles = async () => {
    setLoadingRoles(true);
    try {
      const res = await adminApi.getAdminRoles();
      if (res?.data?.success) setRoles(res.data.results || res.data.result || []);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to fetch roles');
    } finally {
      setLoadingRoles(false);
    }
  };

  const fetchAuditLogs = async (page = 1) => {
    setLoadingAuditLogs(true);
    try {
      const res = await adminApi.getRoleAccessAuditLogs({ page, limit: 20 });
      const payload = res?.data?.result || {};
      setAuditLogs(Array.isArray(payload.items) ? payload.items : []);
      setAuditPage(payload.page || page);
      setAuditTotal(payload.total || 0);
      setAuditTotalPages(payload.totalPages || 1);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to fetch access logs');
    } finally {
      setLoadingAuditLogs(false);
      setHasLoadedAuditLogs(true);
    }
  };

  useEffect(() => {
    fetchStaff();
    fetchRoles();
  }, []);

  // The operator_l1..l4 system roles are normally seeded once at server
  // boot (backend/app/services/admin/systemRoleSeedService.js) — an
  // environment that's been running since before they existed just never
  // gets them without a restart. Rather than tell the admin to go restart
  // a server, self-heal: if the picker opens and any tier is missing,
  // ensure them on demand and refresh the role list.
  useEffect(() => {
    if (!isOperatorPickerOpen) return;
    const missing = OPERATOR_LEVELS.some((o) => !roles.some((r) => r.name === o.roleName));
    if (!missing) return;

    setSeedingOperatorRoles(true);
    adminApi
      .ensureSystemRoles()
      .then(() => fetchRoles())
      .catch((error) => {
        toast.error(error?.response?.data?.message || 'Failed to set up operator roles');
      })
      .finally(() => setSeedingOperatorRoles(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOperatorPickerOpen]);

  // Lazy-load the access log the first time that tab is opened, not on
  // every page mount — it's the least-used tab of the three.
  useEffect(() => {
    if (activeTab === 'access_logs' && !hasLoadedAuditLogs) {
      fetchAuditLogs(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    document.body.style.overflow = isStaffOpen || isRoleOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isStaffOpen, isRoleOpen]);

  // ===== Staff handlers =====
  const openCreateStaff = () => {
    if (assignableRoles.length === 0) {
      toast.error('Create a custom role first before adding staff.');
      setActiveTab('roles');
      return;
    }
    setEditStaffId(null);
    setShowPassword(false);
    const defaultRole = assignableRoles[0];
    setStaffForm({
      ...emptyStaffForm,
      customRoleId: defaultRole._id,
      allowedPermissions: [...(defaultRole.permissions || [])],
    });
    setIsStaffOpen(true);
  };

  // Shared by every "quick add <role>" shortcut below: jump straight to the
  // staff form with a specific system role pre-selected, instead of making
  // the admin find it in the generic role dropdown. Returns whether it
  // actually found the role (so callers can fall back to seeding it).
  const openCreateStaffForRole = (roleName) => {
    const role = roles.find((r) => r.name === roleName);
    if (!role) return false;
    setEditStaffId(null);
    setShowPassword(false);
    setStaffForm({
      ...emptyStaffForm,
      customRoleId: role._id,
      allowedPermissions: [...(role.permissions || [])],
    });
    setIsStaffOpen(true);
    return true;
  };

  const openCreateOperator = (level) => {
    const target = OPERATOR_LEVELS.find((o) => o.level === level);
    if (openCreateStaffForRole(target?.roleName)) {
      setIsOperatorPickerOpen(false);
    } else {
      toast.error(`${target?.label || 'Operator'} role isn't set up yet — reopen "Add Operator" to try again.`);
    }
  };

  // Accountant is a single system role (no tiers), so this skips the
  // level-picker step the operator flow needs and goes straight to the
  // staff form — self-healing the same way if the role was never seeded
  // on this environment (see the operator picker's effect for why).
  const openCreateAccountant = async () => {
    if (openCreateStaffForRole('accountant')) return;

    setIsSeedingAccountantRole(true);
    try {
      await adminApi.ensureSystemRoles();
      const res = await adminApi.getAdminRoles();
      const freshRoles = res?.data?.success ? (res.data.results || res.data.result || []) : [];
      setRoles(freshRoles);
      const role = freshRoles.find((r) => r.name === 'accountant');
      if (!role) {
        toast.error("Couldn't set up the Accountant role — try again.");
        return;
      }
      setEditStaffId(null);
      setShowPassword(false);
      setStaffForm({ ...emptyStaffForm, customRoleId: role._id, allowedPermissions: [...(role.permissions || [])] });
      setIsStaffOpen(true);
    } catch (error) {
      toast.error(error?.response?.data?.message || "Couldn't set up the Accountant role");
    } finally {
      setIsSeedingAccountantRole(false);
    }
  };

  const openEditStaff = (staff) => {
    setEditStaffId(staff._id);
    setShowPassword(false);
    const resolvedRoleId =
      staff.customRoleId?._id ||
      staff.customRoleId ||
      roles.find((r) => r.name === staff.role)?._id ||
      '';
    setStaffForm({
      name: staff.name || '',
      email: staff.email || '',
      password: '',
      customRoleId: resolvedRoleId,
      allowedPermissions: staff.allowedPermissions || [],
      requestOnlyPermissions: staff.requestOnlyPermissions || [],
      moneyLimitPerOrder: staff.moneyLimitPerOrder == null ? '' : String(staff.moneyLimitPerOrder),
      moneyLimitPerDay: staff.moneyLimitPerDay == null ? '' : String(staff.moneyLimitPerDay),
      accessExpiresAt: toDateInputValue(staff.accessExpiresAt),
      cityScope: (staff.cityScope || []).join(', '),
    });
    setIsStaffOpen(true);
  };

  const isStaffDisabled = (staff) =>
    Boolean(staff.accessExpiresAt && new Date(staff.accessExpiresAt) <= new Date());

  const handleStaffDisableNow = async (staff) => {
    if (!window.confirm(`Disable ${staff.name}? They'll be logged out and blocked from logging back in immediately.`)) return;
    try {
      const res = await adminApi.disableStaff(staff._id);
      if (res?.data?.success) {
        toast.success('Staff member disabled');
        fetchStaff();
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to disable staff member');
    }
  };

  const handleStaffRoleChange = (roleId) => {
    const role = roles.find((r) => r._id === roleId);
    setStaffForm((prev) => ({
      ...prev,
      customRoleId: roleId,
      // Reset permissions to the role's default when the role changes. The
      // user can still toggle individual permissions below for per-staff
      // overrides.
      allowedPermissions: role ? [...(role.permissions || [])] : prev.allowedPermissions,
    }));
  };

  const handleStaffSubmit = async (e) => {
    e.preventDefault();
    if (!staffForm.name.trim() || !staffForm.email.trim() || !staffForm.customRoleId) {
      toast.error('Please fill name, email, and role');
      return;
    }
    if (!editStaffId && (!staffForm.password || staffForm.password.length < 6)) {
      toast.error('Password is required and must be at least 6 characters');
      return;
    }
    if (editStaffId && staffForm.password && staffForm.password.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }

    try {
      const payload = {
        name: staffForm.name,
        email: staffForm.email,
        customRoleId: staffForm.customRoleId,
        allowedPermissions: staffForm.allowedPermissions,
        requestOnlyPermissions: staffForm.requestOnlyPermissions,
        moneyLimitPerOrder: staffForm.moneyLimitPerOrder === '' ? null : Number(staffForm.moneyLimitPerOrder),
        moneyLimitPerDay: staffForm.moneyLimitPerDay === '' ? null : Number(staffForm.moneyLimitPerDay),
        accessExpiresAt: staffForm.accessExpiresAt || null,
        cityScope: staffForm.cityScope
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
      };
      if (staffForm.password) payload.password = staffForm.password;

      const res = editStaffId
        ? await adminApi.updateStaff(editStaffId, payload)
        : await adminApi.createStaff(payload);

      if (res?.data?.success) {
        toast.success(`Staff member ${editStaffId ? 'updated' : 'created'} successfully`);
        setIsStaffOpen(false);
        fetchStaff();
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Operation failed');
    }
  };

  const handleStaffDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this staff member?')) return;
    try {
      const res = await adminApi.deleteStaff(id);
      if (res?.data?.success) {
        toast.success('Staff member deleted successfully');
        fetchStaff();
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Delete failed');
    }
  };

  // ===== Role handlers =====
  const openCreateRole = () => {
    setEditRoleId(null);
    setRoleForm(emptyRoleForm);
    setIsRoleOpen(true);
  };

  const openEditRole = (role) => {
    setEditRoleId(role._id);
    setRoleForm({
      name: role.name || '',
      label: role.label || '',
      description: role.description || '',
      permissions: role.permissions || [],
      moneyLimit: role.moneyLimit === null || role.moneyLimit === undefined ? '' : String(role.moneyLimit),
      requiresTwoFactor: Boolean(role.requiresTwoFactor),
    });
    setIsRoleOpen(true);
  };

  const handleRoleSubmit = async (e) => {
    e.preventDefault();
    if (!roleForm.name.trim()) {
      toast.error('Role name is required');
      return;
    }
    try {
      const payload = {
        ...roleForm,
        moneyLimit: roleForm.moneyLimit === '' ? null : Number(roleForm.moneyLimit),
      };
      const res = editRoleId
        ? await adminApi.updateAdminRole(editRoleId, payload)
        : await adminApi.createAdminRole(payload);
      if (res?.data?.success) {
        toast.success(`Role ${editRoleId ? 'updated' : 'created'} successfully`);
        setIsRoleOpen(false);
        fetchRoles();
        if (editRoleId) fetchStaff(); // staff rows show the role label
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Role save failed');
    }
  };

  const handleRoleDelete = async (role) => {
    if (role.isSystem) {
      toast.error('System roles cannot be deleted');
      return;
    }
    if (!window.confirm(`Delete role "${role.label || role.name}"?`)) return;
    try {
      const res = await adminApi.deleteAdminRole(role._id);
      if (res?.data?.success) {
        toast.success('Role deleted successfully');
        fetchRoles();
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Role delete failed');
    }
  };

  const getRoleBadgeVariant = (role) => {
    if (['superadmin', 'admin'].includes(role)) return 'danger';
    if (role === 'accountant') return 'success';
    if (role === 'assistant') return 'warning';
    return 'neutral';
  };

  const inputBase =
    'w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:bg-white focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all';

  return (
    <div className="space-y-6 font-['Outfit',_sans-serif]">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tight">Staff Management</h2>
          <p className="text-slate-500 text-sm mt-1">
            Define custom roles with scoped permissions and delegate workspace duties to staff accounts.
          </p>
        </div>
        {activeTab === 'staff' ? (
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              onClick={openCreateAccountant}
              disabled={isSeedingAccountantRole}
              className="w-fit flex items-center gap-2 bg-white border-2 border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-xl py-3 px-5 text-sm font-black disabled:opacity-60"
            >
              <HiOutlineCalculator className="h-5 w-5" /> {isSeedingAccountantRole ? 'Setting up…' : 'Add Accountant'}
            </Button>
            <Button
              onClick={() => setIsOperatorPickerOpen(true)}
              className="w-fit flex items-center gap-2 bg-white border-2 border-indigo-200 text-indigo-700 hover:bg-indigo-50 rounded-xl py-3 px-5 text-sm font-black"
            >
              <HiOutlineBriefcase className="h-5 w-5" /> Add Operator
            </Button>
            <Button
              onClick={openCreateStaff}
              className="w-fit flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-3 px-5 text-sm font-black shadow-lg shadow-indigo-100"
            >
              <HiOutlineUserAdd className="h-5 w-5" /> Add Staff Member
            </Button>
          </div>
        ) : activeTab === 'roles' ? (
          <Button
            onClick={openCreateRole}
            className="w-fit flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-3 px-5 text-sm font-black shadow-lg shadow-indigo-100"
          >
            <HiOutlinePlus className="h-5 w-5" /> Create Custom Role
          </Button>
        ) : (
          <Button
            onClick={() => fetchAuditLogs(auditPage)}
            disabled={loadingAuditLogs}
            className="w-fit flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl py-3 px-5 text-sm font-black shadow-lg shadow-slate-100 disabled:opacity-60"
          >
            <HiOutlineClock className="h-5 w-5" /> Refresh
          </Button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-100">
        {[
          { key: 'staff', label: 'Staff Members', icon: HiOutlineUserGroup, count: staffList.length },
          { key: 'roles', label: 'Custom Roles', icon: HiOutlineShieldCheck, count: roles.length },
          { key: 'access_logs', label: 'Access Logs', icon: HiOutlineClock, count: hasLoadedAuditLogs ? auditTotal : null },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-black uppercase tracking-wider transition-all border-b-2 ${
                active
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              {tab.count != null && (
                <span
                  className={`ml-1 text-[10px] px-2 py-0.5 rounded-full ${
                    active ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ======= Staff Tab ======= */}
      {activeTab === 'staff' && (
        <Card className="overflow-hidden border border-slate-100 shadow-sm rounded-3xl">
          {loadingStaff && staffList.length === 0 ? (
            <div className="p-12 text-center text-slate-500 font-medium">Loading staff registry...</div>
          ) : staffList.length === 0 ? (
            <div className="p-16 text-center">
              <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <HiOutlineLockClosed className="h-8 w-8 text-slate-400" />
              </div>
              <h3 className="text-lg font-black text-slate-800">No staff members created yet</h3>
              <p className="text-slate-500 text-sm max-w-sm mx-auto mt-1">
                Add staff profiles and assign them to any of your custom roles.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-100">
                    <th className="px-6 py-4 text-xs font-black uppercase tracking-wider text-slate-400">User / Details</th>
                    <th className="px-6 py-4 text-xs font-black uppercase tracking-wider text-slate-400">Role</th>
                    <th className="px-6 py-4 text-xs font-black uppercase tracking-wider text-slate-400">Allowed Sections</th>
                    <th className="px-6 py-4 text-xs font-black uppercase tracking-wider text-slate-400 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffList.map((staff) => {
                    const isSelf = staff._id === currentUser?._id;
                    const isOriginalAdmin = ['superadmin', 'admin'].includes(staff.role);
                    return (
                      <tr key={staff._id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-6 py-5">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-black text-slate-700 uppercase">
                              {staff.name?.charAt(0)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-black text-slate-900 text-sm">{staff.name}</span>
                                {isSelf && (
                                  <span className="bg-indigo-50 text-indigo-600 text-[10px] px-2 py-0.5 rounded-full font-bold">You</span>
                                )}
                                {isStaffDisabled(staff) && (
                                  <span className="bg-red-50 text-red-600 text-[10px] px-2 py-0.5 rounded-full font-bold uppercase">Disabled</span>
                                )}
                              </div>
                              <span className="text-xs text-slate-400 font-medium block">{staff.email}</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          <Badge variant={getRoleBadgeVariant(staff.role)}>
                            <span className="uppercase font-black text-[10px] tracking-wider">
                              {formatRoleLabel(staff.role, rolesLookup)}
                            </span>
                          </Badge>
                        </td>
                        <td className="px-6 py-5 max-w-[400px]">
                          {isOriginalAdmin ? (
                            <span className="text-xs font-black text-red-500 bg-red-50 px-2.5 py-1 rounded-full uppercase tracking-wider">All Access</span>
                          ) : (staff.allowedPermissions || []).length === 0 ? (
                            <span className="text-xs font-bold text-slate-400 italic">No modules allowed</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {staff.allowedPermissions.map((perm) => (
                                <span key={perm} className="text-[10px] font-black uppercase bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                                  {perm.replace(/_/g, ' ')}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!isOriginalAdmin && (
                              <button onClick={() => openEditStaff(staff)} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all" title="Edit Permissions">
                                <HiOutlinePencil className="h-5 w-5" />
                              </button>
                            )}
                            {!isSelf && !isOriginalAdmin && !isStaffDisabled(staff) && (
                              <button onClick={() => handleStaffDisableNow(staff)} className="p-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition-all" title="Disable now (instant logout, blocks login)">
                                <HiOutlineLockClosed className="h-5 w-5" />
                              </button>
                            )}
                            {!isSelf && !isOriginalAdmin && (
                              <button onClick={() => handleStaffDelete(staff._id)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all" title="Delete">
                                <HiOutlineTrash className="h-5 w-5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* ======= Roles Tab ======= */}
      {activeTab === 'roles' && (
        <Card className="overflow-hidden border border-slate-100 shadow-sm rounded-3xl">
          {loadingRoles && roles.length === 0 ? (
            <div className="p-12 text-center text-slate-500 font-medium">Loading roles...</div>
          ) : roles.length === 0 ? (
            <div className="p-16 text-center">
              <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <HiOutlineShieldCheck className="h-8 w-8 text-slate-400" />
              </div>
              <h3 className="text-lg font-black text-slate-800">No custom roles yet</h3>
              <p className="text-slate-500 text-sm max-w-sm mx-auto mt-1">
                Create a role with scoped permissions so staff accounts can inherit them.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-6">
              {roles.map((role) => (
                <div key={role._id} className="border-2 border-slate-100 rounded-2xl p-5 hover:border-indigo-200 transition-all bg-white">
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-black text-slate-900 text-base tracking-tight">
                          {role.label || formatRoleLabel(role.name)}
                        </h4>
                        {role.isSystem && (
                          <span className="text-[9px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">System</span>
                        )}
                        {OPERATOR_LEVELS.some((o) => o.roleName === role.name) && (
                          <span className="text-[9px] font-black uppercase tracking-wider bg-violet-50 text-violet-600 px-2 py-0.5 rounded-full">
                            Operator L{OPERATOR_LEVELS.find((o) => o.roleName === role.name).level}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 font-mono mt-0.5 truncate">{role.name}</p>
                      {role.description && (
                        <p className="text-xs text-slate-500 mt-1.5 leading-snug">{role.description}</p>
                      )}
                      {role.moneyLimit != null && (
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-600 mt-1">
                          Credit/refund limit ₹{Number(role.moneyLimit).toLocaleString('en-IN')}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => openEditRole(role)} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all" title="Edit role">
                        <HiOutlinePencil className="h-4 w-4" />
                      </button>
                      {!role.isSystem && (
                        <button onClick={() => handleRoleDelete(role)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all" title="Delete role">
                          <HiOutlineTrash className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-3 border-t border-slate-100">
                    {(role.permissions || []).length === 0 ? (
                      <span className="text-[10px] font-bold text-slate-400 italic">No permissions</span>
                    ) : (
                      role.permissions.map((p) => (
                        <span key={p} className="text-[10px] font-black uppercase bg-slate-50 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                          {p.replace(/_/g, ' ')}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ======= Access Logs Tab ======= */}
      {activeTab === 'access_logs' && (
        <Card className="overflow-hidden border border-slate-100 shadow-sm rounded-3xl">
          <div className="px-6 pt-5 pb-1">
            <p className="text-xs text-slate-500">
              Every time a staff account or custom role's access was created, changed, or removed — who did it, to whom, and exactly what changed.
            </p>
          </div>
          {loadingAuditLogs && auditLogs.length === 0 ? (
            <div className="p-12 text-center text-slate-500 font-medium">Loading access logs...</div>
          ) : auditLogs.length === 0 ? (
            <div className="p-16 text-center">
              <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <HiOutlineClock className="h-8 w-8 text-slate-400" />
              </div>
              <h3 className="text-lg font-black text-slate-800">No access changes logged yet</h3>
              <p className="text-slate-500 text-sm max-w-sm mx-auto mt-1">
                Staff/role creations, edits, and deletions will appear here as they happen.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 mt-3">
              {auditLogs.map((entry) => {
                const { lines, added, removed, isCreate, isDelete } = describeAuditChanges(entry);
                const snapshot = entry.after || entry.before || {};
                const targetLabel =
                  entry.targetType === 'AdminRole'
                    ? (snapshot.label || snapshot.name || 'Custom role')
                    : (snapshot.name || snapshot.email || 'Staff account');
                const actorLabel = entry.actorId?.name || entry.actorId?.email || 'Admin';

                return (
                  <div key={entry._id} className="p-5 hover:bg-slate-50/60 transition-colors">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          variant={entry.action?.includes('deleted') ? 'error' : entry.action?.includes('created') ? 'success' : 'warning'}
                          className="text-[9px] font-black uppercase tracking-wider"
                        >
                          {formatAuditAction(entry.action)}
                        </Badge>
                        <span className="text-sm font-black text-slate-900">{targetLabel}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          ({entry.targetType === 'AdminRole' ? 'Role' : 'Staff'})
                        </span>
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">
                        {formatAuditDate(entry.createdAt)}
                      </p>
                    </div>

                    <p className="text-[11px] font-bold text-slate-500 mt-1.5">
                      By <span className="text-slate-700">{actorLabel}</span>
                    </p>

                    {!isCreate && !isDelete && (lines.length > 0 || added.length > 0 || removed.length > 0) && (
                      <div className="mt-3 space-y-1.5 bg-slate-50 rounded-xl p-3">
                        {lines.map((line) => (
                          <div key={line.label} className="flex items-center gap-2 text-xs font-semibold text-slate-600 flex-wrap">
                            <span className="text-slate-400 font-black uppercase text-[10px] tracking-wider w-24 shrink-0">{line.label}</span>
                            <span className="text-rose-600">{line.from || '—'}</span>
                            <HiOutlineArrowRight className="h-3 w-3 text-slate-300 shrink-0" />
                            <span className="text-emerald-700">{line.to || '—'}</span>
                          </div>
                        ))}
                        {(added.length > 0 || removed.length > 0) && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {added.map((p) => (
                              <span key={`add-${p}`} className="text-[10px] font-black uppercase bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded border border-emerald-200">
                                + {permKey(p)}
                              </span>
                            ))}
                            {removed.map((p) => (
                              <span key={`rem-${p}`} className="text-[10px] font-black uppercase bg-rose-50 text-rose-700 px-2 py-0.5 rounded border border-rose-200 line-through decoration-rose-400">
                                {permKey(p)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="px-6 py-4 border-t border-slate-100">
            <Pagination
              page={auditPage}
              totalPages={auditTotalPages}
              total={auditTotal}
              pageSize={20}
              onPageChange={(p) => fetchAuditLogs(p)}
              loading={loadingAuditLogs}
            />
          </div>
        </Card>
      )}

      {/* ======= Operator Level Picker ======= */}
      <AnimatePresence>
        {isOperatorPickerOpen && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" onClick={() => setIsOperatorPickerOpen(false)}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-[2rem] w-full max-w-2xl max-h-[85vh] overflow-y-auto shadow-2xl border border-slate-100"
            >
              <div className="p-6 md:p-8 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-2xl font-black text-slate-900 tracking-tight">Add an Operator</h3>
                  <p className="text-slate-500 text-xs mt-0.5">
                    Choose a tier — order-ops access and the credit/refund limit escalate from L1 to L4. Each is a pre-built role; you can still fine-tune permissions after picking one.
                  </p>
                </div>
                <button onClick={() => setIsOperatorPickerOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-full transition-all shrink-0">
                  <HiOutlineX className="h-6 w-6" />
                </button>
              </div>
              <div className="p-6 md:p-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {OPERATOR_LEVELS.map((o) => {
                  const roleExists = roles.some((r) => r.name === o.roleName);
                  const disabled = !roleExists || seedingOperatorRoles;
                  return (
                    <button
                      key={o.level}
                      type="button"
                      onClick={() => openCreateOperator(o.level)}
                      disabled={disabled}
                      className="text-left border-2 border-slate-100 rounded-2xl p-5 hover:border-indigo-300 hover:bg-indigo-50/40 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-slate-100 disabled:hover:bg-transparent"
                    >
                      <p className="font-black text-slate-900 text-sm tracking-tight">{o.label}</p>
                      <p className="text-xs text-slate-500 mt-1.5 leading-snug">{o.desc}</p>
                      <p className="text-[10px] font-black uppercase tracking-wider text-indigo-600 mt-3">{o.limit}</p>
                      {seedingOperatorRoles && !roleExists && (
                        <p className="text-[10px] font-bold text-slate-400 mt-1.5">Setting up this role…</p>
                      )}
                      {!seedingOperatorRoles && !roleExists && (
                        <p className="text-[10px] font-bold text-red-500 mt-1.5">Couldn't set up this role — try reopening this picker</p>
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ======= Staff Modal ======= */}
      <AnimatePresence>
        {isStaffOpen && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-[2.5rem] w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl border border-slate-100"
            >
              <div className="p-6 md:p-8 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                    {editStaffId ? 'Modify Staff Member' : 'Onboard New Staff Member'}
                  </h3>
                  <p className="text-slate-500 text-xs mt-0.5">
                    {editStaffId ? 'Change credentials, role, and section permissions.' : 'Set login, assign a custom role, and tune permissions.'}
                  </p>
                </div>
                <button onClick={() => setIsStaffOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-full transition-all">
                  <HiOutlineX className="h-6 w-6" />
                </button>
              </div>

              <form onSubmit={handleStaffSubmit} autoComplete="off" className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Full Name *</label>
                    <input type="text" required autoComplete="off" placeholder="e.g. Rahul Sharma"
                      value={staffForm.name}
                      onChange={(e) => setStaffForm((p) => ({ ...p, name: e.target.value }))}
                      className={inputBase} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Email Address *</label>
                    <input type="email" required autoComplete="off" placeholder="e.g. rahul@zinto.com"
                      value={staffForm.email}
                      onChange={(e) => setStaffForm((p) => ({ ...p, email: e.target.value }))}
                      className={inputBase} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">
                      Password {editStaffId ? '(Leave blank to keep current)' : '*'}
                    </label>
                    <div className="relative">
                      <input type={showPassword ? 'text' : 'password'} required={!editStaffId} autoComplete="new-password"
                        placeholder={editStaffId ? '••••••••' : 'Minimum 6 characters'}
                        value={staffForm.password}
                        onChange={(e) => setStaffForm((p) => ({ ...p, password: e.target.value }))}
                        className={`${inputBase} pr-11`} />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-lg">
                        {showPassword ? <HiOutlineEyeOff className="h-5 w-5" /> : <HiOutlineEye className="h-5 w-5" />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Role *</label>
                    <select value={staffForm.customRoleId} onChange={(e) => handleStaffRoleChange(e.target.value)} className={inputBase}>
                      <option value="" disabled>Select a role...</option>
                      {assignableRoles.map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.label || formatRoleLabel(r.name)}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Need a new role? Add one from the <button type="button" onClick={() => { setIsStaffOpen(false); setActiveTab('roles'); }} className="text-indigo-600 font-bold underline">Custom Roles</button> tab.
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider">Module Permissions</h4>
                      <p className="text-slate-400 text-[11px] mt-0.5">Inherited from the selected role — expand any section to allow or deny individual sub-pages.</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setStaffForm((p) => ({ ...p, allowedPermissions: [...ALL_PERMISSION_KEYS] }))} className="text-xs text-indigo-600 hover:text-indigo-800 font-black uppercase tracking-wider">Select All</button>
                      <span className="text-slate-200 text-xs">|</span>
                      <button type="button" onClick={() => setStaffForm((p) => ({ ...p, allowedPermissions: [] }))} className="text-xs text-slate-400 hover:text-slate-600 font-black uppercase tracking-wider">Clear</button>
                    </div>
                  </div>
                  <PermissionTreePicker
                    selected={staffForm.allowedPermissions}
                    onChange={(next) => setStaffForm((p) => ({ ...p, allowedPermissions: next }))}
                  />
                </div>

                <div className="border-t border-slate-100 pt-6">
                  <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider">Request-Only Permissions</h4>
                  <p className="text-slate-400 text-[11px] mt-0.5 mb-3">
                    A key picked here isn't granted directly — using it sends a request for Admin approval instead of running immediately. Ignored for anything also checked above (that wins as "on").
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_PERMISSION_KEYS.map((key) => {
                      const on = staffForm.requestOnlyPermissions.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setStaffForm((p) => ({
                              ...p,
                              requestOnlyPermissions: on
                                ? p.requestOnlyPermissions.filter((k) => k !== key)
                                : [...p.requestOnlyPermissions, key],
                            }))
                          }
                          className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border transition-all ${
                            on
                              ? 'bg-amber-50 text-amber-700 border-amber-300'
                              : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {key.replace(/_/g, ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6">
                  <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider">Access &amp; Limits</h4>
                  <p className="text-slate-400 text-[11px] mt-0.5 mb-3">Per-operator overrides — leave blank to fall back to the role's defaults.</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-1.5">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-400">Credit/Refund Limit Per Order (₹)</label>
                      <input type="number" min="0" placeholder="Role default"
                        value={staffForm.moneyLimitPerOrder}
                        onChange={(e) => setStaffForm((p) => ({ ...p, moneyLimitPerOrder: e.target.value }))}
                        className={inputBase} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-400">Credit/Refund Limit Per Day (₹)</label>
                      <input type="number" min="0" placeholder="No daily cap"
                        value={staffForm.moneyLimitPerDay}
                        onChange={(e) => setStaffForm((p) => ({ ...p, moneyLimitPerDay: e.target.value }))}
                        className={inputBase} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-400">Access Expires On</label>
                      <input type="date"
                        value={staffForm.accessExpiresAt}
                        onChange={(e) => setStaffForm((p) => ({ ...p, accessExpiresAt: e.target.value }))}
                        className={inputBase} />
                      <p className="text-[10px] text-slate-400">For temporary/contract staff. Blank = no expiry.</p>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-400">City Scope</label>
                      <input type="text" placeholder="e.g. Bengaluru, Mysuru (blank = all cities)"
                        value={staffForm.cityScope}
                        onChange={(e) => setStaffForm((p) => ({ ...p, cityScope: e.target.value }))}
                        className={inputBase} />
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6 flex items-center justify-end gap-3 shrink-0">
                  <button type="button" onClick={() => setIsStaffOpen(false)} className="px-6 py-3.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition-colors text-sm">Cancel</button>
                  <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-3.5 px-8 text-sm font-black shadow-lg shadow-indigo-100">
                    {editStaffId ? 'Save Changes' : 'Create Staff'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ======= Role Modal ======= */}
      <AnimatePresence>
        {isRoleOpen && (
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white rounded-[2.5rem] w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl border border-slate-100"
            >
              <div className="p-6 md:p-8 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                    {editRoleId ? 'Edit Custom Role' : 'Create Custom Role'}
                  </h3>
                  <p className="text-slate-500 text-xs mt-0.5">Define a role name, description, and which modules it unlocks by default.</p>
                </div>
                <button onClick={() => setIsRoleOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-full transition-all">
                  <HiOutlineX className="h-6 w-6" />
                </button>
              </div>

              <form onSubmit={handleRoleSubmit} className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Role Key *</label>
                    <input type="text" required placeholder="e.g. finance_manager"
                      value={roleForm.name}
                      onChange={(e) => setRoleForm((p) => ({ ...p, name: e.target.value }))}
                      className={inputBase}
                      disabled={editRoleId && roles.find((r) => r._id === editRoleId)?.isSystem}
                    />
                    <p className="text-[10px] text-slate-400">Lowercase, underscores allowed. Used internally.</p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Display Label</label>
                    <input type="text" placeholder="e.g. Finance Manager"
                      value={roleForm.label}
                      onChange={(e) => setRoleForm((p) => ({ ...p, label: e.target.value }))}
                      className={inputBase} />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Description</label>
                    <textarea rows={2} placeholder="What this role is responsible for..."
                      value={roleForm.description}
                      onChange={(e) => setRoleForm((p) => ({ ...p, description: e.target.value }))}
                      className={inputBase} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-400">Money Limit (₹)</label>
                    <input type="number" min="0" placeholder="Leave blank for unlimited"
                      value={roleForm.moneyLimit}
                      onChange={(e) => setRoleForm((p) => ({ ...p, moneyLimit: e.target.value }))}
                      className={inputBase} />
                    <p className="text-[10px] text-slate-400">Max credit/refund this role can issue without escalating to the next tier.</p>
                  </div>
                  <div className="space-y-1.5 flex items-end">
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer select-none">
                      <input type="checkbox"
                        checked={roleForm.requiresTwoFactor}
                        onChange={(e) => setRoleForm((p) => ({ ...p, requiresTwoFactor: e.target.checked }))}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                      Require 2FA at login
                    </label>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-6">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider">Default Permissions</h4>
                      <p className="text-slate-400 text-[11px] mt-0.5">Expand a section to allow specific sub-pages, or tick the parent to grant the whole module.</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setRoleForm((p) => ({ ...p, permissions: [...ALL_PERMISSION_KEYS] }))} className="text-xs text-indigo-600 hover:text-indigo-800 font-black uppercase tracking-wider">Select All</button>
                      <span className="text-slate-200 text-xs">|</span>
                      <button type="button" onClick={() => setRoleForm((p) => ({ ...p, permissions: [] }))} className="text-xs text-slate-400 hover:text-slate-600 font-black uppercase tracking-wider">Clear</button>
                    </div>
                  </div>
                  <PermissionTreePicker
                    selected={roleForm.permissions}
                    onChange={(next) => setRoleForm((p) => ({ ...p, permissions: next }))}
                  />
                </div>

                <div className="border-t border-slate-100 pt-6 flex items-center justify-end gap-3 shrink-0">
                  <button type="button" onClick={() => setIsRoleOpen(false)} className="px-6 py-3.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition-colors text-sm">Cancel</button>
                  <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-3.5 px-8 text-sm font-black shadow-lg shadow-indigo-100">
                    {editRoleId ? 'Save Role' : 'Create Role'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default UserManagement;
