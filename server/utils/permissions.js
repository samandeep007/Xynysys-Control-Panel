export const PERMISSIONS = Object.freeze({
  Admin: [
    'dashboard:view',
    'projects:view','projects:create','projects:update','projects:delete',
    'tasks:view','tasks:create','tasks:update','tasks:assign',
    'people:view','people:create:any','people:update:any',
    'teams:view','teams:create','teams:update',
    'org:view:master',
    'performance:view:any','kpi:create:any','kpi:update:any',
    'risks:manage','decisions:manage','artifacts:manage','signoffs:manage',
    'audit:view',
    'attendance:view:any','attendance:adjust:any','timeoff:review:any',
    'payroll:manage','payroll:view:self'
  ],
  'Project Manager': [
    'dashboard:view',
    'projects:view','projects:create','projects:update',
    'tasks:view','tasks:create','tasks:update','tasks:assign:team',
    'people:view:team','people:create:member','people:create:lead','people:create:intern','people:update:team',
    'teams:view:managed','teams:create','teams:update:managed',
    'org:view:own-team',
    'performance:view:team','kpi:create:team','kpi:update:team',
    'risks:manage','decisions:manage','artifacts:manage','signoffs:manage',
    'attendance:view:managed','attendance:adjust:managed','timeoff:review:managed','payroll:view:self'
  ],
  Lead: [
    'dashboard:view',
    'projects:view',
    'tasks:view','tasks:create','tasks:update','tasks:assign:team',
    'people:view:team',
    'teams:view:own',
    'org:view:own-team',
    'performance:view:team','kpi:update:team',
    'risks:manage','decisions:manage','artifacts:manage',
    'attendance:view:team','attendance:update:self','timeoff:request:self','payroll:view:self'
  ],
  Member: [
    'dashboard:view',
    'projects:view',
    'tasks:view','tasks:update:self',
    'people:view:self',
    'teams:view:own',
    'org:view:own-team',
    'performance:view:self','kpi:update:self',
    'artifacts:view',
    'attendance:view:self','attendance:update:self','timeoff:request:self','payroll:view:self'
  ],
  Intern: [
    'dashboard:view','projects:view','tasks:view','tasks:update:self',
    'people:view:self','teams:view:own','org:view:own-team',
    'performance:view:self','kpi:update:self','artifacts:view',
    'attendance:view:self','attendance:update:self','timeoff:request:self','payroll:view:self'
  ],
  Auditor: [
    'dashboard:view',
    'projects:view',
    'tasks:view',
    'people:view',
    'teams:view',
    'org:view:master',
    'performance:view:any',
    'risks:view','decisions:view','artifacts:view','signoffs:view',
    'audit:view',
    'attendance:view:any','payroll:view:self'
  ]
});

export function permissionsFor(role) {
  return PERMISSIONS[role] || [];
}

export function hasPermission(role, permission) {
  return permissionsFor(role).includes(permission);
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user || !hasPermission(req.user.role, permission)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

export function canCreateRole(actorRole, targetRole) {
  if (actorRole === 'Admin') {
    return ['Admin','Project Manager','Lead','Member','Intern','Auditor'].includes(targetRole);
  }
  if (actorRole === 'Project Manager') return ['Lead','Member','Intern'].includes(targetRole);
  return false;
}

export function canCreateTeam(actorRole) {
  return ['Admin','Project Manager'].includes(actorRole);
}

export function isOwnTeamMember(actor, employee) {
  if (!actor || !employee) return false;
  if (actor.role !== 'Project Manager' && actor.role !== 'Lead') return false;
  if (actor.role === 'Project Manager') return ['Lead','Member','Intern'].includes(employee.role);
  if (actor.role === 'Lead') return ['Member','Intern'].includes(employee.role) && String(employee.team || '') === String(actor.team || '');
  return false;
}
