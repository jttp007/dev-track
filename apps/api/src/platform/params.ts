import { z } from 'zod';
import { Id } from '@devtrack/shared';

const workspaceId = Id;
export const InWorkspace = z.object({ workspaceId });
export const WithId = z.object({ workspaceId, id: Id });
