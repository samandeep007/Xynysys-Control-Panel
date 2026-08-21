# Xynysys Control — Production RBAC Matrix

RBAC is enforced by backend queries and mutation checks. Navigation visibility is convenience only and is never the authorization boundary.

| Area | Admin | Project Manager | Lead | Member | Intern | Auditor |
|---|---|---|---|---|---|---|
| Projects | All | Owned/member projects; settings only owned | Member projects | Member projects | Member projects | Read all |
| Work | Full | Managed-project/team authority | Team authority | Own assignments | Own assignments | Read-only |
| People | Full | Employees in teams they manage | Team visibility | Scoped/self | Scoped/self | Read-only |
| Employee edits | Full | Managed Lead/Member/Intern only | No | No | No | No |
| Performance/KPI | All | Managed teams | Own team | Self updates | Self updates | Read-only |
| Attendance | All | Managed teams + adjustment | Team visibility; own clock | Own clock/history | Own clock/history | Read-only |
| Time off | Approve all | Approve managed teams | Team visibility | Own requests | Own requests | Read-only |
| Calendar | All | Managed teams / own events | Own team / own events | Own private events | Own private events | Read-only |
| Files | All | Authorized projects | Authorized projects | Own items in authorized projects | Authorized project access | Read-only |
| Knowledge | Full | Authorized categories/projects | Draft-authoring in allowed project scope | Published accessible | Published accessible | Read all/drafts |
| Careers | Full CRUD/review | Browse/apply | Browse/apply | Browse/apply | Browse/apply | Read-only |
| Payroll setup/runs | Full | No | No | No | No | No |
| Payslips | Own + all payroll administration | Own finalized/paid | Own finalized/paid | Own finalized/paid | Own finalized/paid | Own finalized/paid only |
| Salary/PTO entitlement fields | Admin payroll APIs only | Hidden | Hidden | Hidden | Hidden | Hidden |
| Audit log | Global | Authorized projects | Authorized projects | No | No | Global read-only |

## Sensitive-data guarantees

- `baseHourlyPay`, `ptoAnnualHours`, and `ptoOpeningBalanceHours` are `select:false` in the User model.
- Employee payroll APIs return only the signed-in employee's line and employee-level totals; organization totals/settings are removed.
- Project Manager workforce scope is derived from active teams whose `manager` is the signed-in Project Manager, not from the target role alone.
- Auditor mutation paths are blocked across calendar, files, messages, attendance, employee profile/KPI and careers workflows.
- Artifact uploads and project settings changes verify project access and owning-manager authority on the server.
