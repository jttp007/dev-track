import { z } from 'zod';
import { DateOnly, Email, Id, Name, Password, Person, Timestamp, TimeZone, Version } from './common.ts';
import { ProjectStatus, Role } from './enums.ts';

export const SignUp = z.strictObject({ name: Name, email: Email, password: Password });
export const SignIn = z.strictObject({ email: Email, password: z.string().min(1, 'Enter your password').max(200) });
export const UpdateMe = z.strictObject({ name: Name });
export const ChangePassword = z.strictObject({ currentPassword: z.string().min(1, 'Enter your current password').max(200), newPassword: Password });

export const Workspace = z.strictObject({
  id: Id, slug: z.string(), name: z.string(), timeZone: z.string(), isDemo: z.boolean(), role: Role,
});
export type Workspace = z.infer<typeof Workspace>;
export const Me = z.strictObject({ id: Id, name: z.string(), email: z.string(), workspaces: z.array(Workspace) });
export type Me = z.infer<typeof Me>;

export const CreateWorkspace = z.strictObject({ name: Name, timeZone: TimeZone.default('UTC') });
export const UpdateWorkspace = z.strictObject({ name: Name.optional(), timeZone: TimeZone.optional() });

export const Member = z.strictObject({ id: Id, name: z.string(), email: z.string(), role: Role, joinedAt: Timestamp });
export type Member = z.infer<typeof Member>;
export const UpdateMember = z.strictObject({ role: Role });

export const Invitation = z.strictObject({ id: Id, email: z.string(), role: Role, expiresAt: Timestamp, invitedBy: z.string() });
export type Invitation = z.infer<typeof Invitation>;
export const CreateInvitation = z.strictObject({ email: Email, role: Role.exclude(['OWNER']) });
/** The link is shown once: only a hash of its token is stored. */
export const CreatedInvitation = Invitation.extend({ link: z.url() });
export const AcceptInvitation = z.strictObject({ token: z.string().min(20).max(100) });
export const InvitationPreview = z.strictObject({ workspaceName: z.string(), email: z.string(), role: Role });

export const Team = z.strictObject({
  id: Id, name: z.string(), description: z.string(), version: Version, archivedAt: Timestamp.nullable(),
  members: z.array(Person), projectCount: z.int(), openTaskCount: z.int(),
});
export type Team = z.infer<typeof Team>;
export const TeamDetail = Team.extend({
  projects: z.array(z.strictObject({ id: Id, key: z.string(), name: z.string(), status: ProjectStatus, targetDate: DateOnly.nullable() })),
  /** Open tasks assigned to each member in this team's projects. */
  workload: z.array(z.strictObject({ person: Person, open: z.int(), overdue: z.int() })),
});
export type TeamDetail = z.infer<typeof TeamDetail>;
export const CreateTeam = z.strictObject({ name: Name, description: z.string().trim().max(500).default('') });
export const UpdateTeam = z.strictObject({ name: Name.optional(), description: z.string().trim().max(500).optional(), version: Version });
export const AddTeamMember = z.strictObject({ userId: Id });
