import { useOutletContext } from 'react-router';
import type { Project } from '@devtrack/shared';

/** The project whose page is open. */
export const useProject = () => useOutletContext<Project>();
