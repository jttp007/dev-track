import type { Consumer } from './platform/broker.ts';
import { consumer as notifications } from './modules/notifications/service.ts';
import { consumer as spans } from './modules/insights/service.ts';
import { consumer as index } from './modules/assistant/indexer.ts';
import { cacheConsumer } from './modules/overview/service.ts';
import { consumer as reports } from './modules/reports/service.ts';

/** Everyone who listens to domain events. Each has its own queue, so a slow or broken one does not hold up the others. */
export const consumers: Consumer[] = [notifications, cacheConsumer, reports, spans, index];
